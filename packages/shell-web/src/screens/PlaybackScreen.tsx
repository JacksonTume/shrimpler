// SPDX-License-Identifier: AGPL-3.0-or-later
// Playback screen (§7.1, §10 step 4), laid out and driven per ADR-0022: the
// picture fills the window and the controls float over it, appearing on any
// input and leaving while it plays. It receives an already-resolved source (from
// the stream picker → debrid), so no resolution happens here. usePlayback owns
// the player; this file owns input and layout.
//
//   Mouse     click = play/pause, double-click = full screen, bar = seek
//   Touch     tap = show/hide controls, double-tap a side = skip 10 s
//   Keys/TV   Left/Right = skip, Enter = play/pause, Up/Down = the buttons
//   Keyboard  Space/K play, J/L skip, M mute, -/+ volume, C subtitles, S skip intro,
//             F full screen, P picture-in-picture, Z crop to fill

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { MouseEvent, PointerEvent } from "react";
import {
  SKIP_SEC,
  formatTime,
  groupSubtitles,
  labels,
  languageCode,
  sourceText,
  useAutoNext,
  useControlsVisibility,
  useSeeker,
  useSegments,
} from "@shrimpler/shared-ui";
import { isStandInClip } from "@shrimpler/core";
import type {
  ContentId,
  MediaType,
  PlayableSource,
  Segment,
} from "@shrimpler/core";
import { FocusContext, setFocus, useBackHandler, useFocusable } from "../focus";
import { isEditableTarget } from "../focus/engine";
import { BackButton } from "../components/BackButton";
import { ExternalPlayerPanel } from "../components/ExternalPlayerPanel";
import { ControlButton } from "../components/player/ControlButton";
import {
  MenuOption,
  MenuSection,
  PlayerMenu,
} from "../components/player/PlayerMenu";
import { Timeline } from "../components/player/Timeline";
import { Icon } from "../components/player/icons";
import type { IconName } from "../components/player/icons";
import { readSubtitlePreference, SUBTITLE_LOOK } from "../players/player-prefs";
import type { SubtitleLook } from "../players/player-prefs";
import { useMediaSession } from "../players/use-media-session";
import { usePicture } from "../players/use-picture";
import { usePlayback } from "../players/use-playback";
import type { Playback } from "../players/use-playback";
import { Badge, Button, Spinner } from "../ui";
import { isPageFullscreen, leaveFullscreen } from "../fullscreen";
import type { Route } from "../navigation";

const SCREEN_FOCUS_KEY = "PLAYER";
const BACK_FOCUS_KEY = "PLAYER_BACK";
const TIMELINE_FOCUS_KEY = "PLAYER_TIMELINE";
const PLAY_FOCUS_KEY = "PLAYER_PLAYPAUSE";
const CARD_FOCUS_KEY = "PLAYER_CARD";
const SLOW_FOCUS_KEY = "PLAYER_SLOW";
const MENU_BUTTON_KEY = {
  tracks: "PLAYER_TRACKS",
  speed: "PLAYER_SPEED",
  external: "PLAYER_EXTERNAL",
} as const;
/** "look" opens from "tracks", and goes back to it. */
type Menu = keyof typeof MENU_BUTTON_KEY | "look";

/** Offer the next episode this many seconds before the end. */
const NEXT_EPISODE_LEAD_SEC = 90;
/** Then it starts by itself (ADR-0031). */
const NEXT_EPISODE_COUNTDOWN_SEC = 10;
const RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const;
const VOLUME_STEP = 0.05;
const DELAY_STEP_SEC = 0.5;
/** How long the "Resumed at" and subtitle-failure notes stay. */
const NOTE_MS = 8000;
/** The bar's height until it is measured, and how much of its transparent top
 *  the notes may reach over. The row of buttons wraps on a narrow screen. */
const BAR_HEIGHT_PX = 136;
const BAR_FADE_PX = 20;
const DOUBLE_TAP_MS = 300;
/** Stalls shorter than this pass without a spinner. */
const SPINNER_DELAY_MS = 400;
/** After this long a stall is probably the source: offer another one. */
const SLOW_SOURCE_MS = 12000;

const MODIFIER_KEYS = new Set(["Shift", "Control", "Alt", "Meta"]);

/** True on touch-first devices, which get large centre controls. */
function isTouchFirst(): boolean {
  return window.matchMedia?.("(pointer: coarse)").matches === true;
}

/** Whether a click on the picture is where the title or control bar sits. */
function isOverHiddenControls({ clientX: x, clientY: y }: MouseEvent): boolean {
  const areas = document.querySelectorAll(".reef-player .reef-player-chrome");
  return [...areas].some((area) => {
    const box = area.getBoundingClientRect();
    return x > box.left && x < box.right && y > box.top && y < box.bottom;
  });
}

interface Flash {
  id: number;
  icon: IconName;
  text?: string;
}

/** The height of an element, which `ref` goes on. */
function useHeight(initial: number) {
  const [height, setHeight] = useState(initial);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((element: HTMLElement | null) => {
    observer.current?.disconnect();
    observer.current = null;
    if (element === null || typeof ResizeObserver === "undefined") return;
    observer.current = new ResizeObserver(() =>
      setHeight(element.offsetHeight),
    );
    observer.current.observe(element);
  }, []);
  return [height, ref] as const;
}

/** `active`, but only for `ms` after it turns true or `what` changes. */
function useBriefly(active: boolean, ms: number, what?: string): boolean {
  const [expired, setExpired] = useState(false);
  useEffect(() => {
    setExpired(false);
    if (!active) return undefined;
    const timer = setTimeout(() => setExpired(true), ms);
    return () => clearTimeout(timer);
  }, [active, ms, what]);
  return active && !expired;
}

/** `active`, once it has lasted `ms`. */
function useDelayed(active: boolean, ms: number): boolean {
  const [due, setDue] = useState(false);
  useEffect(() => {
    if (!active) {
      setDue(false);
      return undefined;
    }
    const timer = setTimeout(() => setDue(true), ms);
    return () => clearTimeout(timer);
  }, [active, ms]);
  return active && due;
}

interface PlaybackScreenProps {
  source: PlayableSource;
  /** The content identity being played — drives continue-watching progress. */
  contentId: ContentId;
  type: MediaType;
  /** What the player shows, e.g. "A Show · S1E2". */
  title?: string;
  /** The movie or show itself, for continue-watching and history. */
  titleId?: ContentId;
  titleName?: string;
  poster?: string;
  /** Where Back returns to (the detail it launched from). */
  back: Route;
  /** The app picked the source, to carry on from the last episode. */
  isSameSource?: boolean;
  /** Where "Next episode" goes, when there is one. */
  next?: Route;
  onNavigate: (route: Route) => void;
}

export function PlaybackScreen({
  source,
  contentId,
  type,
  title,
  titleId,
  titleName,
  poster,
  back,
  isSameSource = false,
  next,
  onNavigate,
}: PlaybackScreenProps) {
  const playback = usePlayback({
    source,
    contentId,
    type,
    titleId,
    titleName,
    poster,
  });
  const { isLive, status, positionSec, durationSec, failed, volume, muted } =
    playback;

  const picture = usePicture(playback.containerRef);

  const [menu, setMenu] = useState<Menu | null>(null);
  const [flash, setFlash] = useState<Flash | null>(null);
  const [input, setInput] = useState<"keys" | "pointer">(() =>
    isTouchFirst() ? "pointer" : "keys",
  );
  const [isFullscreen, setIsFullscreen] = useState(() => isPageFullscreen());
  const [touchFirst] = useState(isTouchFirst);
  const { autoNext } = useAutoNext();
  const [countdownCancelled, setCountdownCancelled] = useState(false);
  const [resumeDismissed, setResumeDismissed] = useState(false);

  const isPlaying = status === "playing" || status === "buffering";
  const isEnded = status === "ended" && !failed;
  const showCard = failed || isEnded;
  const seekable =
    !isLive && Number.isFinite(durationSec) && durationSec > 0 && !failed;
  const homeFocusKey = isLive ? PLAY_FOCUS_KEY : TIMELINE_FOCUS_KEY;

  const [barHeight, barRef] = useHeight(BAR_HEIGHT_PX);
  const seeker = useSeeker(
    positionSec,
    seekable ? durationSec : 0,
    playback.seek,
  );
  const { visible, reveal, hide } = useControlsVisibility(
    !isPlaying || failed || menu !== null || seeker.targetSec !== null,
  );

  // The bar goes away with a failed source, and a drag on it goes unfinished.
  const { cancel: cancelSeek } = seeker;
  useEffect(() => {
    if (failed) cancelSeek();
  }, [failed, cancelSeek]);

  const showFlash = useCallback(
    (icon: IconName, text?: string) =>
      setFlash((f) => ({ id: (f?.id ?? 0) + 1, icon, text })),
    [],
  );

  // ---- Actions -----------------------------------------------------------

  const { togglePlay: toggle, setVolume, pickSubtitle } = playback;
  const togglePlay = useCallback(() => {
    if (failed) return;
    showFlash(toggle() ? "play" : "pause");
  }, [failed, toggle, showFlash]);

  const { nudge } = seeker;
  const skip = useCallback(
    (direction: -1 | 1) => {
      if (!seekable) return;
      nudge(direction * SKIP_SEC);
      showFlash(direction < 0 ? "back10" : "forward10");
    },
    [seekable, nudge, showFlash],
  );

  const changeVolume = useCallback(
    (delta: number) => {
      const level =
        Math.round(Math.min(1, Math.max(0, volume + delta)) * 100) / 100;
      const stayMuted = muted && delta < 0; // only turning it up unmutes
      setVolume(level, stayMuted);
      showFlash(
        stayMuted || level === 0 ? "muted" : "volume",
        `${Math.round(level * 100)}%`,
      );
    },
    [muted, volume, setVolume, showFlash],
  );

  // The recap or intro that is playing, up to where skipping it still helps.
  // One that ends past the end isn't about this file: skipping it would end it.
  const segments = useSegments(contentId, type);
  const isInside = (segment: Segment | undefined): segment is Segment =>
    segment !== undefined &&
    seekable &&
    status !== "ended" &&
    positionSec >= segment.startSec &&
    segment.endSec < durationSec &&
    positionSec < segment.endSec - 1;
  const skippable = isInside(segments.recap)
    ? { label: labels.skipRecap, toSec: segments.recap.endSec }
    : isInside(segments.intro)
      ? { label: labels.skipIntro, toSec: segments.intro.endSec }
      : null;
  const skipToSec = skippable?.toSec;
  const { seek } = playback;
  const skipSegment = useCallback(() => {
    if (skipToSec === undefined) return;
    cancelSeek();
    seek(skipToSec);
    showFlash("next");
  }, [skipToSec, cancelSeek, seek, showFlash]);

  const toggleMute = useCallback(() => {
    // Unmuting at zero volume would stay silent: bring it back up.
    if (muted || volume === 0) setVolume(volume === 0 ? 0.5 : volume);
    else setVolume(volume, true);
  }, [muted, volume, setVolume]);

  useEffect(() => {
    const onChange = () => setIsFullscreen(isPageFullscreen());
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  // The whole page goes full screen, not the player, so it survives the trip
  // through the source picker to the next episode.
  const toggleFullscreen = useCallback(() => {
    if (isPageFullscreen()) {
      leaveFullscreen();
      return;
    }
    const page = document.documentElement;
    if (typeof page.requestFullscreen === "function") {
      void page.requestFullscreen().catch(() => {});
      return;
    }
    // iPhone Safari can only do this for the <video> itself.
    const video = playback.containerRef.current?.querySelector("video") as
      | (HTMLVideoElement & { webkitEnterFullscreen?: () => void })
      | null
      | undefined;
    video?.webkitEnterFullscreen?.();
  }, [playback.containerRef]);

  const { canCrop, toggleCrop: flipCrop, isPip, togglePip: flipPip } = picture;
  const toggleCrop = useCallback(() => {
    if (showCard || !canCrop) return;
    showFlash("crop", flipCrop() ? labels.cropOn : labels.cropOff);
  }, [showCard, canCrop, flipCrop, showFlash]);
  const togglePip = useCallback(() => {
    if (!showCard || isPip) flipPip(); // nothing to show but the end, or no video
  }, [showCard, isPip, flipPip]);

  const goBack = useCallback(() => {
    leaveFullscreen();
    onNavigate(back);
  }, [onNavigate, back]);

  const goNext = useCallback(() => {
    if (next !== undefined) onNavigate(next);
  }, [next, onNavigate]);

  // The detail screen opens its source picker for the same movie or episode.
  const chooseSource = useCallback(
    () =>
      onNavigate(
        back.screen === "detail" ? { ...back, autoPlay: contentId } : back,
      ),
    [onNavigate, back, contentId],
  );

  const closeMenu = useCallback(() => {
    if (menu !== null) {
      const button = MENU_BUTTON_KEY[menu === "look" ? "tracks" : menu];
      // A mouse leaves no focus behind: the arrow keys go back to skipping.
      void setFocus(input === "keys" ? button : homeFocusKey);
    }
    setMenu(null);
  }, [menu, input, homeFocusKey]);
  const toggleMenu = (which: keyof typeof MENU_BUTTON_KEY): void => {
    if (menu === which) closeMenu();
    else setMenu(which);
  };

  const { subtitleTracks, activeSubtitle } = playback;
  // A channel usually has neither; anything else may still get subtitles.
  const hasTracksMenu =
    !isLive || subtitleTracks.length > 0 || playback.audioTracks.length > 1;
  const toggleSubtitles = useCallback(() => {
    if (showCard || !hasTracksMenu) return; // nothing is playing, and a menu would cover the card
    if (activeSubtitle !== null) {
      pickSubtitle(null);
      showFlash("subtitles", labels.subtitlesOff);
      return;
    }
    const preferred = readSubtitlePreference().languages;
    const groups = groupSubtitles(
      subtitleTracks,
      preferred,
      navigator.language,
    );
    // The preferred ones lead, if there are any.
    const group = groups[0];
    if (group !== undefined && preferred.includes(group.code)) {
      pickSubtitle(group.tracks[0]!, false);
      showFlash("subtitles", group.name);
    } else {
      setMenu("tracks"); // no language known yet: let them choose
    }
  }, [
    showCard,
    hasTracksMenu,
    activeSubtitle,
    subtitleTracks,
    pickSubtitle,
    showFlash,
  ]);

  // Back closes an open menu before it leaves the player.
  useBackHandler(
    menu === "look"
      ? () => setMenu("tracks")
      : menu !== null
        ? closeMenu
        : goBack,
  );

  // ---- Focus -------------------------------------------------------------

  const { ref, focusKey } = useFocusable<object, HTMLElement>({
    focusKey: SCREEN_FOCUS_KEY,
    saveLastFocusedChild: true,
    // Where focus lands when the focused control goes away (a note timing out).
    preferredChildFocusKey: homeFocusKey,
  });

  // Focus rests on the timeline: at the start, and whenever the controls leave,
  // so the arrow keys always begin from the same place.
  useEffect(() => {
    // The card replaces an open menu, or Back would close one nobody can see.
    if (showCard) setMenu(null);
    void setFocus(showCard ? CARD_FOCUS_KEY : homeFocusKey);
  }, [showCard, homeFocusKey]);
  useEffect(() => {
    if (visible) return;
    void setFocus(homeFocusKey);
    // Reached with Tab, the volume slider would go on taking Left/Right.
    if (document.activeElement instanceof HTMLInputElement) {
      document.activeElement.blur();
    }
  }, [visible, homeFocusKey]);

  // ---- Keyboard ----------------------------------------------------------

  // Whether the controls were showing when the current key went down: the focus
  // engine handles the key after this listener has already revealed them.
  const wasVisible = useRef(visible);
  const visibleRef = useRef(visible);
  visibleRef.current = visible;

  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (
        isEditableTarget(event.target) ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        MODIFIER_KEYS.has(event.key)
      ) {
        return;
      }
      wasVisible.current = visibleRef.current;
      setInput("keys");
      reveal();
      const shortcuts: Record<string, () => void> = {
        " ": togglePlay,
        k: togglePlay,
        j: () => skip(-1),
        l: () => skip(1),
        m: toggleMute,
        f: toggleFullscreen,
        p: togglePip,
        z: toggleCrop,
        c: toggleSubtitles,
        s: skipSegment,
        "-": () => changeVolume(-VOLUME_STEP),
        "+": () => changeVolume(VOLUME_STEP),
        "=": () => changeVolume(VOLUME_STEP),
      };
      // Space presses the control that has the focus, like any page.
      const { target } = event;
      if (
        event.key === " " &&
        target instanceof HTMLButtonElement &&
        target.dataset["focused"] === "true"
      ) {
        return;
      }
      const key = event.key.toLowerCase();
      const run = shortcuts[key];
      if (run === undefined) return;
      event.preventDefault();
      // Holding a key repeats skips and volume, never a toggle.
      if (!event.repeat || "jl-+=".includes(key)) run();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [
    reveal,
    togglePlay,
    skip,
    toggleMute,
    toggleFullscreen,
    togglePip,
    toggleCrop,
    toggleSubtitles,
    skipSegment,
    changeVolume,
  ]);

  const onTimelineVertical = (direction: string): boolean => {
    if (!wasVisible.current) return false; // that press only showed the controls
    if (direction === "down" && !touchFirst) {
      // Start at the left of the row; the engine would pick the button nearest
      // the middle of this very wide bar.
      void setFocus(PLAY_FOCUS_KEY);
      return false;
    }
    if (direction === "up" && isSlow) {
      void setFocus(SLOW_FOCUS_KEY); // the way out of a stall comes first
      return false;
    }
    if (direction === "up" && isEnded) {
      void setFocus(CARD_FOCUS_KEY); // back to what the card offers
      return false;
    }
    return true;
  };

  // ---- Mouse and touch on the picture --------------------------------------

  const lastMouse = useRef<{ x: number; y: number } | null>(null);
  const onPointerMove = (event: PointerEvent): void => {
    if (event.pointerType !== "mouse") return;
    // Browsers also send a move when the page changes under a still mouse.
    const { clientX: x, clientY: y } = event;
    const last = lastMouse.current;
    lastMouse.current = { x, y };
    if (last !== null && last.x === x && last.y === y) return;
    setInput("pointer");
    reveal();
  };

  const pointerType = useRef("mouse");
  const lastTap = useRef<{ at: number; side: -1 | 0 | 1 } | null>(null);
  const onPictureTap = (event: MouseEvent): void => {
    setInput("pointer");
    if (menu !== null) {
      closeMenu();
      return;
    }
    if (pointerType.current !== "touch") {
      // A still mouse can outlast the button it was pressing. Bring the
      // controls back rather than pausing the video instead.
      if (!visible && isOverHiddenControls(event)) reveal();
      else togglePlay();
      return;
    }
    const third = event.clientX / window.innerWidth;
    const side = third < 1 / 3 ? -1 : third > 2 / 3 ? 1 : 0;
    const previous = lastTap.current;
    lastTap.current = { at: event.timeStamp, side };
    if (
      side !== 0 &&
      previous?.side === side &&
      event.timeStamp - previous.at < DOUBLE_TAP_MS
    ) {
      reveal();
      skip(side);
    } else if (visible) {
      hide();
    } else {
      reveal();
    }
  };

  // ---- Notes that come and go ----------------------------------------------

  // Only when it can go on without asking for a source, and not after a clip
  // that says the episode is still being fetched (ADR-0031).
  const countsDown =
    autoNext &&
    !countdownCancelled &&
    !isStandInClip(durationSec) &&
    next?.screen === "detail" &&
    next.follow !== undefined;
  // From the credits where they are known. Times that can't be right for this
  // file (another cut, say) are left aside.
  const creditsSec = segments.outro?.startSec ?? 0;
  const nextFromSec =
    creditsSec > durationSec / 2 && creditsSec < durationSec
      ? creditsSec
      : durationSec - NEXT_EPISODE_LEAD_SEC;
  const nearEnd = seekable && !isEnded && positionSec >= nextFromSec;
  const showNext = next !== undefined && nearEnd;
  // Offered during the credits: this episode is done, even when a short one
  // hasn't reached the watched threshold.
  const finishAndGoNext = (): void => {
    if (nearEnd) playback.finish();
    goNext();
  };
  // For a while, and after that along with the controls.
  const skipIsNew = useBriefly(skippable !== null, NOTE_MS, skippable?.label);
  const showSkip = skippable !== null && (skipIsNew || visible);
  const showResumed =
    useBriefly(playback.resumedAt !== null, NOTE_MS) && !resumeDismissed;
  // From when it starts to play: a slow source would use the time up.
  const showSameSource = useBriefly(
    isSameSource && status !== "loading",
    NOTE_MS,
  );
  const showSubtitleFailure = useBriefly(playback.subtitleFailed, NOTE_MS);
  const isBusy =
    !failed &&
    (status === "loading" || status === "buffering" || playback.reconnecting);
  const showSpinner = useDelayed(isBusy, SPINNER_DELAY_MS);
  const isSlow = useDelayed(isBusy && !isLive, SLOW_SOURCE_MS);

  const volumeIcon: IconName = muted || volume === 0 ? "muted" : "volume";
  const playLabel = isPlaying ? labels.pause : labels.play;
  const shownTitle = title ?? source.title;

  useMediaSession({
    title: shownTitle,
    poster,
    isPlaying,
    durationSec: seekable ? durationSec : 0,
    positionSec,
    rate: playback.rate,
    // The system may be a step behind: do what it asks, not the opposite.
    onPlay: () => {
      if (!isPlaying) togglePlay();
    },
    onPause: () => {
      if (isPlaying) togglePlay();
    },
    onSkip: seekable ? skip : undefined,
    onSeek: seekable
      ? (sec) => {
          cancelSeek();
          seek(sec);
        }
      : undefined,
    onNext: next !== undefined ? finishAndGoNext : undefined,
  });

  const playButton = (size: number, backed = false) => (
    <ControlButton
      icon={isPlaying ? "pause" : "play"}
      label={playLabel}
      hint={labels.spaceKey}
      focusKey={PLAY_FOCUS_KEY}
      size={size}
      backed={backed}
      onPress={togglePlay}
    />
  );
  const transport = (big: boolean) => (
    <>
      {big && seekable && (
        <ControlButton
          icon="back10"
          label={labels.skipBack}
          size={64}
          backed
          onPress={() => skip(-1)}
        />
      )}
      {playButton(big ? 84 : 52, big)}
      {!big && seekable && (
        <ControlButton
          icon="back10"
          label={labels.skipBack}
          hint="←"
          onPress={() => skip(-1)}
        />
      )}
      {seekable && (
        <ControlButton
          icon="forward10"
          label={labels.skipForward}
          hint="→"
          size={big ? 64 : undefined}
          backed={big}
          onPress={() => skip(1)}
        />
      )}
    </>
  );

  return (
    <FocusContext.Provider value={focusKey}>
      <main
        ref={ref}
        className="reef-player"
        data-controls={visible}
        data-input={input}
        data-crop={picture.canCrop && picture.crop}
        data-subtitle-size={playback.subtitleLook.size}
        data-subtitle-colour={playback.subtitleLook.colour}
        data-subtitle-position={playback.subtitlePosition}
        onPointerMove={onPointerMove}
        onPointerDownCapture={(event) => {
          pointerType.current = event.pointerType;
          setInput("pointer");
        }}
        onClickCapture={(event) => {
          // Using a control keeps the controls up, even from a still mouse.
          // The picture decides for itself (a tap there can hide them).
          const onPicture =
            event.target instanceof Element &&
            event.target.closest("[data-player-picture]") !== null;
          if (!onPicture) reveal();
        }}
      >
        <div ref={playback.containerRef} />

        {/* The picture as a click target. Keys and assistive tech use the
            labelled controls, which do the same things. */}
        <div
          data-player-picture
          aria-hidden
          onClick={onPictureTap}
          onDoubleClick={() => {
            if (pointerType.current !== "touch") toggleFullscreen();
          }}
          style={{
            position: "absolute",
            inset: 0,
            background: showCard ? "var(--scrim)" : undefined,
          }}
        />

        <header
          className="reef-player-chrome"
          style={{
            position: "absolute",
            inset: "0 0 auto",
            display: "flex",
            gap: "1rem",
            alignItems: "center",
            padding: "1.25rem 1.25rem 3rem",
            background:
              "linear-gradient(180deg, rgba(0,0,0,0.75), rgba(0,0,0,0.55) 50%, transparent)",
          }}
        >
          <BackButton onBack={goBack} focusKey={BACK_FOCUS_KEY} />
          {shownTitle !== undefined && (
            <h1
              style={{
                fontSize: "var(--fs-h2)",
                fontWeight: 700,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {shownTitle}
            </h1>
          )}
          {isLive && <Badge tone="live">{labels.live}</Badge>}
        </header>

        <Centre>
          {showCard ? (
            <Card
              failed={failed}
              onRetry={playback.retry}
              onChooseSource={chooseSource}
              onNext={next !== undefined ? goNext : undefined}
              countsDown={countsDown}
              onCancelCountdown={() => {
                setCountdownCancelled(true);
                void setFocus(CARD_FOCUS_KEY); // its button is going away
              }}
              onReplay={() => playback.seek(0)}
              onExternal={() => toggleMenu("external")}
            />
          ) : showSpinner ? (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                gap: "0.75rem",
              }}
            >
              <Spinner size={56} />
              <span role="status">
                {playback.reconnecting
                  ? labels.reconnecting
                  : isSlow
                    ? labels.playbackSlow
                    : labels.playbackLoading}
              </span>
              {isSlow && (
                <Button
                  focusKey={SLOW_FOCUS_KEY}
                  variant="subtle"
                  style={{ pointerEvents: "auto" }}
                  onPress={chooseSource}
                >
                  {labels.chooseAnotherSource}
                </Button>
              )}
            </div>
          ) : touchFirst && status !== "loading" ? (
            <div
              className="reef-player-chrome"
              style={{ display: "flex", alignItems: "center", gap: "2rem" }}
            >
              {transport(true)}
            </div>
          ) : (
            flash !== null && (
              <div
                key={flash.id}
                aria-hidden
                className="reef-player-flash"
                style={{
                  minWidth: 88,
                  height: 88,
                  padding: "0 1.4rem",
                  borderRadius: "var(--r-pill)",
                  background: "rgba(0, 0, 0, 0.55)",
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: "0.6rem",
                  fontSize: "var(--fs-h2)",
                  fontWeight: 600,
                }}
              >
                <Icon name={flash.icon} size={44} />
                {flash.text}
              </div>
            )
          )}
        </Centre>

        {/* Notes sit above the bar and drop down when it leaves. */}
        {!showCard && menu === null && (
          <div
            style={{
              position: "absolute",
              left: "1.25rem",
              right: "1.25rem",
              bottom: visible ? barHeight - BAR_FADE_PX : "1.5rem",
              transition: "bottom 180ms ease",
              // Above the bar, whose transparent top edge reaches over them.
              zIndex: 1,
              pointerEvents: "none",
              display: "flex",
              alignItems: "flex-end",
              justifyContent: "space-between",
              gap: "0.75rem",
            }}
          >
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "flex-start",
                gap: "0.5rem",
              }}
            >
              {playback.silenced && (
                <Button
                  size="sm"
                  variant="subtle"
                  style={{ pointerEvents: "auto" }}
                  onPress={() => setVolume(volume === 0 ? 0.5 : volume)}
                >
                  <Icon name="muted" size={18} />
                  {labels.soundOff}
                </Button>
              )}
              {showSubtitleFailure && (
                <span role="status" className="reef-player-note">
                  {labels.subtitleLoadError}
                </span>
              )}
              {showSameSource && (
                <span role="status" className="reef-player-note">
                  {`${labels.sameSourcePicked}: ${sourceText(source).title}`}
                  <Button size="sm" variant="ghost" onPress={chooseSource}>
                    {labels.changeSource}
                  </Button>
                </span>
              )}
              {showResumed && (
                <span role="status" className="reef-player-note">
                  {`${labels.resumedAt} ${formatTime(playback.resumedAt ?? 0)}`}
                  <Button
                    size="sm"
                    variant="ghost"
                    onPress={() => {
                      seeker.cancel();
                      playback.seek(0);
                      setResumeDismissed(true);
                    }}
                  >
                    {labels.startOver}
                  </Button>
                </span>
              )}
            </div>
            {showSkip && (
              <Button
                variant="subtle"
                onPress={skipSegment}
                style={{ pointerEvents: "auto", boxShadow: "var(--shadow)" }}
              >
                {skippable.label}
                <Icon name="next" size={18} />
              </Button>
            )}
            {showNext && (
              <Button
                onPress={finishAndGoNext}
                data-next-episode
                style={{ pointerEvents: "auto", boxShadow: "var(--shadow)" }}
              >
                {labels.nextEpisode}
                <Icon name="next" size={18} />
              </Button>
            )}
          </div>
        )}

        {!failed && (
          <div
            ref={barRef}
            className="reef-player-chrome"
            style={{
              position: "absolute",
              inset: "auto 0 0",
              padding: "2.5rem 1.25rem 1rem",
              background:
                "linear-gradient(0deg, rgba(0,0,0,0.85), rgba(0,0,0,0.65) 65%, transparent)",
            }}
          >
            {!isLive && (
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "0.9rem",
                  fontSize: "var(--fs-small)",
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {/* As wide as it will ever get: a bar that shifted as the
                    digits change would move under a drag. */}
                <span
                  style={{
                    minWidth: `${formatTime(durationSec).length}ch`,
                    textAlign: "right",
                  }}
                >
                  {formatTime(seeker.shownSec)}
                </span>
                <div style={{ flex: 1 }}>
                  <Timeline
                    focusKey={TIMELINE_FOCUS_KEY}
                    durationSec={seekable ? durationSec : 0}
                    bufferedSec={playback.bufferedSec}
                    seeker={seeker}
                    onTogglePlay={togglePlay}
                    onVertical={onTimelineVertical}
                  />
                </div>
                <span style={{ color: "var(--sand-dim)" }}>
                  {seekable ? formatTime(durationSec) : "--:--"}
                </span>
              </div>
            )}
            <div
              style={{
                display: "flex",
                alignItems: "center",
                flexWrap: "wrap", // rather than lose buttons on a phone
                gap: "0.35rem",
                marginTop: "0.25rem",
              }}
            >
              {!touchFirst
                ? transport(false)
                : // The spinner takes the place of the centre buttons.
                  showSpinner && playButton(52)}
              <ControlButton
                icon={volumeIcon}
                label={muted ? labels.unmute : labels.mute}
                hint="M"
                onPress={toggleMute}
              />
              {/* Touch devices set volume in hardware. */}
              {!touchFirst && (
                <input
                  className="reef-seek"
                  type="range"
                  min={0}
                  max={1}
                  step={VOLUME_STEP}
                  value={muted ? 0 : volume}
                  onChange={(event) => setVolume(Number(event.target.value))}
                  onKeyDown={(event) => {
                    // Reached with Tab; its arrows change the volume instead
                    // of moving the focus.
                    if (
                      event.key === "ArrowLeft" ||
                      event.key === "ArrowRight"
                    ) {
                      event.stopPropagation();
                      changeVolume(
                        event.key === "ArrowLeft" ? -VOLUME_STEP : VOLUME_STEP,
                      );
                    }
                  }}
                  // Leave the keyboard to the player after a mouse drag.
                  onPointerUp={(event) => event.currentTarget.blur()}
                  style={{
                    width: 96,
                    background: `linear-gradient(90deg, var(--sand) ${muted ? 0 : volume * 100}%, var(--surface-2) 0)`,
                  }}
                  aria-label={labels.volume}
                />
              )}
              <span style={{ flex: 1 }} />
              {next !== undefined && !showNext && !isEnded && (
                <ControlButton
                  icon="next"
                  label={labels.nextEpisode}
                  onPress={goNext}
                />
              )}
              {!isEnded && hasTracksMenu && (
                <ControlButton
                  icon="subtitles"
                  label={labels.subtitlesAndAudio}
                  hint="C"
                  focusKey={MENU_BUTTON_KEY.tracks}
                  pressed={activeSubtitle !== null}
                  expanded={menu === "tracks" || menu === "look"}
                  onPress={() => toggleMenu("tracks")}
                />
              )}
              {!isLive && !isEnded && (
                <ControlButton
                  icon="speed"
                  label={labels.playbackSpeed}
                  value={playback.rate !== 1 ? `${playback.rate}×` : undefined}
                  focusKey={MENU_BUTTON_KEY.speed}
                  expanded={menu === "speed"}
                  onPress={() => toggleMenu("speed")}
                />
              )}
              {!isLive && !isEnded && (
                <ControlButton
                  icon="sources"
                  label={labels.chooseAnotherSource}
                  onPress={chooseSource}
                />
              )}
              {!isEnded && (
                <ControlButton
                  icon="external"
                  label={labels.externalPlayer}
                  focusKey={MENU_BUTTON_KEY.external}
                  expanded={menu === "external"}
                  onPress={() => toggleMenu("external")}
                />
              )}
              {!isEnded && picture.canCrop && (
                <ControlButton
                  icon="crop"
                  label={
                    picture.crop ? labels.wholePicture : labels.cropPicture
                  }
                  hint="Z"
                  pressed={picture.crop}
                  onPress={toggleCrop}
                />
              )}
              {(!isEnded || isPip) && picture.canPip && (
                <ControlButton
                  icon="pip"
                  label={
                    picture.isPip
                      ? labels.exitPictureInPicture
                      : labels.pictureInPicture
                  }
                  hint="P"
                  pressed={picture.isPip}
                  onPress={togglePip}
                />
              )}
              <ControlButton
                icon={isFullscreen ? "exitFullscreen" : "fullscreen"}
                label={isFullscreen ? labels.exitFullscreen : labels.fullscreen}
                hint="F"
                alignEnd
                onPress={toggleFullscreen}
              />
            </div>
          </div>
        )}

        {menu === "tracks" && (
          <TracksMenu playback={playback} onLook={() => setMenu("look")} />
        )}
        {menu === "look" && <LookMenu playback={playback} />}
        {menu === "external" && source.url !== undefined && (
          <PlayerMenu title={labels.externalPlayer}>
            <div style={{ padding: "0.75rem" }}>
              <ExternalPlayerPanel
                url={source.url}
                title={title ?? sourceText(source).title}
                onOpen={playback.pause}
              />
            </div>
          </PlayerMenu>
        )}
        {menu === "speed" && (
          <PlayerMenu title={labels.playbackSpeed}>
            <MenuSection title={labels.playbackSpeed}>
              {RATES.map((rate) => (
                <MenuOption
                  key={rate}
                  id={`rate-${rate}`}
                  label={rate === 1 ? labels.playbackSpeedNormal : `${rate}×`}
                  selected={rate === playback.rate}
                  onPick={() => playback.setRate(rate)}
                />
              ))}
            </MenuSection>
          </PlayerMenu>
        )}
      </main>
    </FocusContext.Provider>
  );
}

/** Centres its child over the picture without blocking clicks around it. */
function Centre({ children }: { children: React.ReactNode }) {
  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        pointerEvents: "none",
      }}
    >
      {children}
    </div>
  );
}

/** "Next episode in 10", which then happens. */
function NextButton({
  countsDown,
  onNext,
}: {
  countsDown: boolean;
  onNext: () => void;
}) {
  const [left, setLeft] = useState(NEXT_EPISODE_COUNTDOWN_SEC);
  useEffect(() => {
    if (!countsDown) return undefined;
    if (left === 0) {
      onNext();
      return undefined;
    }
    const timer = setTimeout(() => setLeft(left - 1), 1000);
    return () => clearTimeout(timer);
  }, [countsDown, left, onNext]);
  return (
    <Button focusKey={CARD_FOCUS_KEY} onPress={onNext}>
      {countsDown ? `${labels.nextEpisodeIn} ${left}` : labels.nextEpisode}
      <Icon name="next" size={18} />
    </Button>
  );
}

/** What to do now that the video has ended, or can't be played. */
function Card({
  failed,
  onRetry,
  onChooseSource,
  onNext,
  countsDown,
  onCancelCountdown,
  onReplay,
  onExternal,
}: {
  failed: boolean;
  onRetry: () => void;
  onChooseSource: () => void;
  onNext?: () => void;
  countsDown: boolean;
  onCancelCountdown: () => void;
  onReplay: () => void;
  onExternal: () => void;
}) {
  return (
    <div
      style={{
        pointerEvents: "auto",
        padding: "1rem",
        textAlign: "center",
      }}
    >
      {failed && (
        <p role="alert" style={{ fontSize: "var(--fs-h2)", fontWeight: 600 }}>
          {labels.playbackError}
        </p>
      )}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: "0.75rem",
          marginTop: failed ? "1.25rem" : 0,
        }}
      >
        {failed ? (
          <>
            <Button focusKey={CARD_FOCUS_KEY} onPress={onRetry}>
              {labels.tryAgain}
            </Button>
            <Button variant="subtle" onPress={onChooseSource}>
              {labels.chooseAnotherSource}
            </Button>
            <Button
              variant="subtle"
              focusKey={MENU_BUTTON_KEY.external}
              onPress={onExternal}
            >
              {labels.externalPlayer}
            </Button>
          </>
        ) : (
          <>
            {onNext !== undefined && (
              <NextButton countsDown={countsDown} onNext={onNext} />
            )}
            {countsDown && (
              <Button variant="subtle" onPress={onCancelCountdown}>
                {labels.cancel}
              </Button>
            )}
            <Button
              focusKey={onNext === undefined ? CARD_FOCUS_KEY : undefined}
              variant={onNext === undefined ? "primary" : "subtle"}
              onPress={onReplay}
            >
              <Icon name="replay" size={18} />
              {labels.watchAgain}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}

/** Subtitles by language (then version), their timing, and audio tracks. */
function TracksMenu({
  playback,
  onLook,
}: {
  playback: Playback;
  onLook: () => void;
}) {
  const { subtitleTracks, activeSubtitle, audioTracks, activeAudio } = playback;
  // Fixed while the menu is open, so picking a language doesn't reorder it.
  const [preferred] = useState(() => readSubtitlePreference().languages);
  const languages = useMemo(
    () => groupSubtitles(subtitleTracks, preferred, navigator.language),
    [subtitleTracks, preferred],
  );
  const active = subtitleTracks.find((t) => t.id === activeSubtitle);
  const activeCode =
    active !== undefined ? languageCode(active.lang ?? active.label) : null;

  return (
    <PlayerMenu title={labels.subtitlesAndAudio}>
      {audioTracks.length > 1 && (
        <MenuSection title={labels.audioTrack}>
          {audioTracks.map((track) => (
            <MenuOption
              key={track.id}
              id={`audio-${track.id}`}
              label={track.label}
              selected={track.id === activeAudio}
              onPick={() => playback.pickAudio(track)}
            />
          ))}
        </MenuSection>
      )}
      <MenuSection title={labels.subtitles}>
        {playback.subtitleFailed && (
          <p
            role="alert"
            style={{
              padding: "0.2rem 0.75rem 0.5rem",
              color: "var(--danger)",
              fontSize: "var(--fs-small)",
            }}
          >
            {labels.subtitleLoadError}
          </p>
        )}
        {/* Always there, so a remote has somewhere to land before (or
            without) any subtitles. */}
        <MenuOption
          id="subtitles-off"
          label={labels.subtitlesOff}
          selected={activeSubtitle === null}
          onPick={() => playback.pickSubtitle(null)}
        />
        {languages.length === 0 && (
          <p
            role="status"
            style={{
              padding: "0.4rem 0.75rem 0.75rem",
              color: "var(--sand-dim)",
            }}
          >
            {playback.subtitlesLoading
              ? labels.subtitlesLoading
              : labels.subtitlesNone}
          </p>
        )}
        {languages.map((language) => {
          const isActive = language.code === activeCode;
          const versions = language.tracks.length;
          return (
            <div key={language.code}>
              <MenuOption
                id={`subtitles-${language.code}`}
                label={language.name}
                detail={versions > 1 ? String(versions) : undefined}
                selected={isActive}
                onPick={() => {
                  if (!isActive) playback.pickSubtitle(language.tracks[0]!);
                }}
              />
              {isActive &&
                versions > 1 &&
                language.tracks.map((track, i) => (
                  <MenuOption
                    key={track.id}
                    id={`subtitle-${track.id}`}
                    indent
                    label={`${labels.subtitleVersion} ${i + 1}`}
                    selected={track.id === activeSubtitle}
                    onPick={() => playback.pickSubtitle(track)}
                  />
                ))}
            </div>
          );
        })}
      </MenuSection>
      {/* After the list, so it doesn't push the options as it appears, and
          pinned so a long list doesn't hide it. */}
      <div
        style={{
          position: "sticky",
          bottom: "-0.5rem",
          margin: "0 -0.5rem -0.5rem",
          padding: "0.6rem 1.25rem",
          background: "var(--surface)",
          borderTop: "1px solid var(--line)",
          display: "flex",
          flexDirection: "column",
          gap: "0.6rem",
          fontSize: "var(--fs-small)",
        }}
      >
        {playback.subtitleDelay !== null && (
          <DelayRow
            delaySec={playback.subtitleDelay}
            onChange={playback.setSubtitleDelay}
          />
        )}
        <Button
          size="sm"
          variant="ghost"
          ignoreHeldEnter
          onPress={onLook}
          fullWidth
        >
          {labels.subtitleLook}
        </Button>
      </div>
    </PlayerMenu>
  );
}

/** Size, colour and position; the subtitles on screen change along. */
function LookMenu({ playback }: { playback: Playback }) {
  const { subtitleLook, setSubtitleLook } = playback;
  const section = <K extends keyof SubtitleLook>(part: K) => {
    const names: Record<string, string> = labels.subtitleLookOptions[part];
    return (
      <MenuSection title={labels.subtitleLookParts[part]}>
        {SUBTITLE_LOOK[part].map((option) => (
          <MenuOption
            key={option}
            id={`look-${part}-${option}`}
            label={names[option] ?? option}
            selected={option === subtitleLook[part]}
            onPick={() => setSubtitleLook({ ...subtitleLook, [part]: option })}
          />
        ))}
      </MenuSection>
    );
  };
  return (
    <PlayerMenu title={labels.subtitleLook}>
      {section("size")}
      {section("colour")}
      {section("position")}
    </PlayerMenu>
  );
}

function DelayRow({
  delaySec,
  onChange,
}: {
  delaySec: number;
  onChange: (sec: number) => void;
}) {
  return (
    <div
      role="group"
      aria-label={labels.subtitleTiming}
      style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}
    >
      <span style={{ flex: 1, color: "var(--sand-dim)" }}>
        {labels.subtitleTiming}
      </span>
      <Button
        size="sm"
        variant="ghost"
        onPress={() => onChange(delaySec - DELAY_STEP_SEC)}
      >
        {labels.subtitlesEarlier}
      </Button>
      <span
        role="status"
        style={{
          minWidth: 48,
          textAlign: "center",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {`${delaySec > 0 ? "+" : ""}${delaySec.toFixed(1)} s`}
      </span>
      <Button
        size="sm"
        variant="ghost"
        onPress={() => onChange(delaySec + DELAY_STEP_SEC)}
      >
        {labels.subtitlesLater}
      </Button>
    </div>
  );
}
