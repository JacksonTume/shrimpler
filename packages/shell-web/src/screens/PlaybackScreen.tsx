// SPDX-License-Identifier: AGPL-3.0-or-later
// Playback screen (§7.1, §10 step 4): mounts a real Html5VideoPlayerAdapter,
// renders its <video> element full-bleed, and drives it with transport controls
// (play/pause, seek, back) styled in the Reef palette (coral tide seek bar). The
// player is web-specific, so the screen constructs the concrete adapter directly
// to reach its `element` (the core PlayerAdapter contract is DOM-less by design,
// ADR-0001/0008). It receives an already-resolved source (a playable url from the
// stream picker → debrid), so no resolution happens here.
//
// Controls: play/pause, seek, volume/mute (remembered across sessions), addon
// and embedded subtitles (ADR-0020), audio tracks where the browser exposes
// them, full screen, and "Next episode" near the end of an episode. Keyboard:
// Space/K play-pause, M mute, F full screen (arrows stay with spatial nav).

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { labels, useSubtitles, useWatchProgress } from "@shrimpler/shared-ui";
import type {
  ContentId,
  MediaType,
  PlayableSource,
  PlayerState,
  SubtitleTrack,
  TrackInfo,
} from "@shrimpler/core";
import { FocusContext, setFocus, useBackHandler, useFocusable } from "../focus";
import { BackButton } from "../components/BackButton";
import { Badge, Button, Callout } from "../ui";
import { Html5VideoPlayerAdapter } from "../players/html5-video";
import type { ExternalSubtitle } from "../players/html5-video";
import { isEditableTarget } from "../focus/engine";
import type { Route } from "../navigation";

const SCREEN_FOCUS_KEY = "PLAYER";
const PLAYPAUSE_FOCUS_KEY = "PLAYER_PLAYPAUSE";
const BACK_FOCUS_KEY = "PLAYER_BACK";
const MENU_FOCUS_KEY = "PLAYER_MENU";
const VOLUME_STORAGE_KEY = "shrimpler:player:volume";
/** Show "Next episode" this many seconds before the end. */
const NEXT_EPISODE_LEAD_SEC = 90;

function readVolume(): { volume: number; muted: boolean } {
  try {
    const raw = window.localStorage.getItem(VOLUME_STORAGE_KEY);
    if (raw !== null) {
      const parsed = JSON.parse(raw) as { volume?: unknown; muted?: unknown };
      const volume =
        typeof parsed.volume === "number"
          ? Math.min(1, Math.max(0, parsed.volume))
          : 1;
      return { volume, muted: parsed.muted === true };
    }
  } catch {
    // Unreadable: defaults.
  }
  return { volume: 1, muted: false };
}

function writeVolume(volume: number, muted: boolean): void {
  try {
    window.localStorage.setItem(
      VOLUME_STORAGE_KEY,
      JSON.stringify({ volume, muted }),
    );
  } catch {
    // Storage full or blocked: not worth surfacing.
  }
}

/** A language name for a subtitle code ("en"/"eng" → "English"). */
function languageName(code: string): string {
  try {
    const names = new Intl.DisplayNames([navigator.language, "en"], {
      type: "language",
    });
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

/** Label addon subtitle files by language, numbering repeats ("English 2"). */
function toExternal(tracks: readonly SubtitleTrack[]): ExternalSubtitle[] {
  const seen = new Map<string, number>();
  return tracks.map((track) => {
    const name = languageName(track.lang);
    const n = (seen.get(name) ?? 0) + 1;
    seen.set(name, n);
    return {
      id: `addon:${track.id}`,
      label: n === 1 ? name : `${name} ${n}`,
      lang: track.lang,
      url: track.url,
    };
  });
}

/** A focusable round icon button for the transport bar. */
function ControlButton({
  label,
  onPress,
  children,
  focusKey,
  pressed,
  primary,
}: {
  label: string;
  onPress: () => void;
  children: ReactNode;
  focusKey?: string;
  pressed?: boolean;
  primary?: boolean;
}) {
  const { ref, focused } = useFocusable<object, HTMLButtonElement>({
    focusKey,
    onEnterPress: onPress,
  });
  return (
    <button
      ref={ref}
      type="button"
      data-focused={focused}
      onClick={onPress}
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      style={{
        width: primary === true ? 48 : 40,
        height: primary === true ? 48 : 40,
        flexShrink: 0,
        borderRadius: "50%",
        background:
          primary === true
            ? "linear-gradient(180deg, var(--coral), var(--coral-deep))"
            : "rgba(255,255,255,0.08)",
        color: primary === true ? "var(--bg)" : "var(--sand)",
        fontSize: primary === true ? "1.1rem" : "0.85rem",
        fontWeight: 700,
        display: "inline-flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      <span aria-hidden>{children}</span>
    </button>
  );
}

/** A pick-one list (subtitles / audio) shown above the transport bar. */
function TrackMenu({
  title,
  options,
  activeId,
  onPick,
  onClose,
}: {
  title: string;
  options: Array<{ id: string | null; label: string }>;
  activeId: string | null | undefined;
  onPick: (id: string | null) => void;
  onClose: () => void;
}) {
  const { ref, focusKey } = useFocusable<object, HTMLDivElement>({
    focusKey: MENU_FOCUS_KEY,
    isFocusBoundary: true,
  });
  useEffect(() => {
    void setFocus(MENU_FOCUS_KEY);
  }, []);
  return (
    <FocusContext.Provider value={focusKey}>
      <div
        ref={ref}
        role="dialog"
        aria-label={title}
        style={{
          position: "absolute",
          right: "1.25rem",
          bottom: "6rem",
          zIndex: 3,
          maxHeight: "50vh",
          overflowY: "auto",
          minWidth: 220,
          padding: "0.75rem",
          borderRadius: "var(--r-md)",
          background: "var(--surface)",
          border: "1px solid var(--line)",
          boxShadow: "var(--shadow)",
          display: "flex",
          flexDirection: "column",
          gap: "0.35rem",
        }}
      >
        <strong style={{ padding: "0 0.25rem 0.25rem" }}>{title}</strong>
        {options.map((option) => (
          <Button
            key={option.id ?? "off"}
            size="sm"
            variant={option.id === (activeId ?? null) ? "primary" : "subtle"}
            aria-pressed={option.id === (activeId ?? null)}
            onPress={() => onPick(option.id)}
            style={{ justifyContent: "flex-start" }}
          >
            {option.label}
          </Button>
        ))}
        <Button size="sm" variant="ghost" onPress={onClose}>
          {labels.closeMenu}
        </Button>
      </div>
    </FocusContext.Provider>
  );
}

/** Seconds → m:ss (or h:mm:ss) for the transport readout. */
function formatTime(totalSec: number): string {
  if (!Number.isFinite(totalSec) || totalSec < 0) {
    return "0:00";
  }
  const total = Math.floor(totalSec);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = total % 60;
  const mm = hours > 0 ? String(minutes).padStart(2, "0") : String(minutes);
  const ss = String(seconds).padStart(2, "0");
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`;
}

interface PlaybackScreenProps {
  source: PlayableSource;
  /** The content identity being played — drives continue-watching progress. */
  contentId: ContentId;
  type: MediaType;
  /** Display snapshot for the continue-watching row. */
  title?: string;
  poster?: string;
  /** Where Back returns to (the detail it launched from). */
  back: Route;
  /** Where "Next episode" goes, when there is one. */
  next?: Route;
  onNavigate: (route: Route) => void;
}

const timeReadout: CSSProperties = {
  fontVariantNumeric: "tabular-nums",
  fontSize: "var(--fs-small)",
  color: "var(--sand-dim)",
  minWidth: 52,
  textAlign: "center",
};

export function PlaybackScreen({
  source,
  contentId,
  type,
  title,
  poster,
  back,
  next,
  onNavigate,
}: PlaybackScreenProps) {
  // Live streams (IPTV channels) have no fixed duration: no seek bar, no resume,
  // and continue-watching must not record a channel as "in progress".
  const isLive = source.kind === "live";

  const playerRef = useRef<Html5VideoPlayerAdapter | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [status, setStatus] = useState<PlayerState["status"]>("loading");
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  // True while hls.js recovers from a transient live-stream error.
  const [reconnecting, setReconnecting] = useState(false);
  const [volume, setVolume] = useState(() => readVolume().volume);
  const [muted, setMuted] = useState(() => readVolume().muted);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [subtitleTracks, setSubtitleTracks] = useState<TrackInfo[]>([]);
  const [audioTracks, setAudioTracks] = useState<TrackInfo[]>([]);
  const [activeSubtitle, setActiveSubtitle] = useState<string | null>(null);
  const [activeAudio, setActiveAudio] = useState<string | undefined>();
  const [menu, setMenu] = useState<"subtitles" | "audio" | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const rootRef = useRef<HTMLElement | null>(null);

  // Addon subtitle files for this title (VOD only), handed to the player.
  const addonSubtitles = useSubtitles(contentId, type, !isLive);
  const externalSubtitles = useMemo(
    () => toExternal(addonSubtitles),
    [addonSubtitles],
  );

  // Continue-watching: record progress on timeupdate (throttled) + on
  // pause/ended/unmount (flush); resume from the saved position once loaded.
  const { resumePositionSec, record, flush } = useWatchProgress({
    id: contentId,
    type,
    name: title,
    poster,
  });
  const recordRef = useRef(record);
  recordRef.current = record;
  const flushRef = useRef(flush);
  flushRef.current = flush;
  const positionRef = useRef(0);
  const durationRef = useRef(0);
  const resumedRef = useRef(false);

  const goBack = useCallback(() => onNavigate(back), [onNavigate, back]);

  // Own the player for the screen's lifetime: create → mount element → load →
  // play; unsubscribe + destroy on unmount. Keyed on the source so a different
  // source (e.g. next episode) rebuilds cleanly.
  useEffect(() => {
    const player = new Html5VideoPlayerAdapter();
    playerRef.current = player;
    const element = player.element;
    element.controls = false;
    element.style.width = "100%";
    element.style.height = "100%";
    element.style.objectFit = "contain";
    element.style.background = "#000";
    const saved = readVolume();
    element.volume = saved.volume;
    element.muted = saved.muted;
    containerRef.current?.appendChild(element);

    // The muted-autoplay fallback flips `muted` behind our back; follow it.
    const onVolume = (): void => {
      setVolume(element.volume);
      setMuted(element.muted);
    };
    element.addEventListener("volumechange", onVolume);

    const trackPosition = (positionSec?: number): void => {
      if (positionSec !== undefined) {
        positionRef.current = positionSec;
        setPosition(positionSec);
      }
    };

    const live = source.kind === "live";

    const unsubscribe = [
      player.on("statuschange", (p) => {
        if (p.status !== undefined) setStatus(p.status);
        if (p.durationSec !== undefined) {
          durationRef.current = p.durationSec;
          setDuration(p.durationSec);
        }
        trackPosition(p.positionSec);
        if (p.status === "playing") {
          setReconnecting(false);
        }
        if (!live && p.status === "paused") {
          flushRef.current(positionRef.current, durationRef.current);
        }
      }),
      player.on("timeupdate", (p) => {
        trackPosition(p.positionSec);
        if (!live) {
          recordRef.current(positionRef.current, durationRef.current);
        }
      }),
      player.on("reconnecting", () => setReconnecting(true)),
      player.on("tracks", (p) => {
        if (p.subtitleTracks !== undefined) setSubtitleTracks(p.subtitleTracks);
        if (p.audioTracks !== undefined) setAudioTracks(p.audioTracks);
        if (p.activeSubtitleTrackId !== undefined) {
          setActiveSubtitle(p.activeSubtitleTrackId);
        }
        if (p.activeAudioTrackId !== undefined) {
          setActiveAudio(p.activeAudioTrackId);
        }
      }),
      player.on("ended", () => {
        setStatus("ended");
        if (!live) {
          flushRef.current(durationRef.current, durationRef.current);
        }
      }),
      player.on("error", (p) => {
        if (p.error?.code === "SUBTITLE_LOAD") {
          setNotice(labels.subtitleLoadError);
        }
        if (p.error?.fatal === true) {
          if (import.meta.env.DEV) {
            console.warn("[playback] fatal", p.error?.code, p.error?.message, {
              url: source.url,
              kind: source.kind,
            });
          }
          setError(labels.playbackError);
        }
      }),
    ];

    void player
      .load(source)
      .then(() => player.play())
      .catch(() => setError(labels.playbackError));

    return () => {
      for (const dispose of unsubscribe) {
        dispose();
      }
      element.removeEventListener("volumechange", onVolume);
      if (!live) {
        flushRef.current(positionRef.current, durationRef.current);
      }
      player.destroy();
      // Take the element out too, or a remount (StrictMode, a new source)
      // leaves a dead <video> stacked beside the live one.
      element.remove();
      playerRef.current = null;
    };
  }, [source]);

  // Resume once both the saved position and the media duration are known; seek a
  // single time so it doesn't fight the user scrubbing.
  useEffect(() => {
    if (
      !isLive &&
      !resumedRef.current &&
      resumePositionSec > 0 &&
      duration > 0 &&
      resumePositionSec < duration
    ) {
      playerRef.current?.seek(resumePositionSec);
      positionRef.current = resumePositionSec;
      setPosition(resumePositionSec);
      resumedRef.current = true;
    }
  }, [resumePositionSec, duration, isLive]);

  // Hand addon subtitles to the player as they arrive (it fetches on pick).
  useEffect(() => {
    if (externalSubtitles.length > 0) {
      playerRef.current?.addExternalSubtitles(externalSubtitles);
    }
  }, [externalSubtitles, source]);

  const applyVolume = useCallback((nextVolume: number, nextMuted: boolean) => {
    const element = playerRef.current?.element;
    if (element !== undefined) {
      element.volume = nextVolume;
      element.muted = nextMuted;
    }
    setVolume(nextVolume);
    setMuted(nextMuted);
    writeVolume(nextVolume, nextMuted);
  }, []);

  const toggleMute = useCallback(() => {
    // Unmuting at zero volume would stay silent: bring it back up.
    const nextMuted = !muted;
    applyVolume(!nextMuted && volume === 0 ? 0.5 : volume, nextMuted);
  }, [applyVolume, muted, volume]);

  useEffect(() => {
    const onChange = () =>
      setIsFullscreen(document.fullscreenElement === rootRef.current);
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const toggleFullscreen = useCallback(() => {
    if (document.fullscreenElement !== null) {
      void document.exitFullscreen?.().catch(() => {});
    } else {
      void rootRef.current?.requestFullscreen?.().catch(() => {});
    }
  }, []);

  const pickSubtitle = useCallback((id: string | null) => {
    setNotice(null);
    playerRef.current?.selectSubtitle(id);
    setMenu(null);
  }, []);

  const pickAudio = useCallback((id: string | null) => {
    if (id !== null) playerRef.current?.selectAudioTrack(id);
    setMenu(null);
  }, []);

  const closeMenu = useCallback(() => {
    setMenu(null);
    void setFocus(PLAYPAUSE_FOCUS_KEY);
  }, []);

  const togglePlay = useCallback(() => {
    const player = playerRef.current;
    if (player === null) {
      return;
    }
    if (status === "playing") {
      player.pause();
    } else {
      player.play();
    }
  }, [status]);

  const onSeek = useCallback((value: number) => {
    playerRef.current?.seek(value);
    setPosition(value);
  }, []);

  // Keyboard shortcuts. Arrows/Enter stay with spatial nav; these keys are
  // unmapped there. Ignored while typing.
  useEffect(() => {
    const onKey = (event: KeyboardEvent): void => {
      if (isEditableTarget(event.target) || event.ctrlKey || event.metaKey) {
        return;
      }
      const key = event.key.toLowerCase();
      if (key === " " || key === "k") {
        event.preventDefault(); // stop a focused button also "clicking"
        togglePlay();
      } else if (key === "m") {
        toggleMute();
      } else if (key === "f") {
        toggleFullscreen();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [togglePlay, toggleMute, toggleFullscreen]);

  // Back closes an open menu before it leaves the player.
  const backOrCloseMenu = useCallback(() => {
    if (menu !== null) closeMenu();
    else goBack();
  }, [menu, closeMenu, goBack]);

  const seekBar = useFocusable<object, HTMLInputElement>({
    onFocus: () => seekBar.ref.current?.focus(),
  });
  const volumeBar = useFocusable<object, HTMLInputElement>({
    onFocus: () => volumeBar.ref.current?.focus(),
  });
  const { ref, focusKey } = useFocusable<object, HTMLElement>({
    focusKey: SCREEN_FOCUS_KEY,
    saveLastFocusedChild: true,
  });

  useBackHandler(backOrCloseMenu);

  useEffect(() => {
    void setFocus(PLAYPAUSE_FOCUS_KEY);
  }, []);

  const showNext =
    next !== undefined &&
    !isLive &&
    (status === "ended" ||
      (duration > 0 && duration - position <= NEXT_EPISODE_LEAD_SEC));
  const goNext = useCallback(() => {
    if (next !== undefined) onNavigate(next);
  }, [next, onNavigate]);

  const isPlaying = status === "playing";
  const seekable = Number.isFinite(duration) && duration > 0;

  return (
    <FocusContext.Provider value={focusKey}>
      <main
        ref={(node) => {
          // Shared by the focus engine and the full-screen target.
          (ref as { current: HTMLElement | null }).current = node;
          rootRef.current = node;
        }}
        style={{
          minHeight: "100%",
          display: "flex",
          flexDirection: "column",
          background: "#000",
        }}
      >
        <header
          style={{
            position: "absolute",
            top: 0,
            left: 0,
            right: 0,
            zIndex: 2,
            display: "flex",
            gap: "1rem",
            alignItems: "center",
            padding: "1rem",
            background: "linear-gradient(180deg, rgba(0,0,0,0.6), transparent)",
          }}
        >
          <BackButton onBack={goBack} focusKey={BACK_FOCUS_KEY} />
          {(title ?? source.title) !== undefined && (
            <h1 style={{ fontSize: "var(--fs-h2)", fontWeight: 700 }}>
              {title ?? source.title}
            </h1>
          )}
          {isLive && <Badge tone="live">{labels.live}</Badge>}
        </header>

        <div
          ref={containerRef}
          style={{ flex: 1, minHeight: 0, display: "flex" }}
        />

        <div
          style={{
            padding: "1rem 1.25rem 1.5rem",
            background: "linear-gradient(0deg, rgba(0,0,0,0.75), transparent)",
          }}
        >
          {error !== null ? (
            <Callout tone="error" role="alert" style={{ margin: 0 }}>
              {error}
            </Callout>
          ) : (
            <div
              style={{
                display: "flex",
                gap: "0.75rem",
                alignItems: "center",
                flexWrap: "wrap",
              }}
            >
              <ControlButton
                primary
                focusKey={PLAYPAUSE_FOCUS_KEY}
                label={isPlaying ? labels.pause : labels.play}
                onPress={togglePlay}
              >
                {isPlaying ? "❚❚" : "▶"}
              </ControlButton>
              <span style={timeReadout}>{formatTime(position)}</span>
              <input
                ref={seekBar.ref}
                className="reef-seek"
                type="range"
                min={0}
                max={seekable ? duration : 0}
                step={1}
                value={Math.min(position, seekable ? duration : 0)}
                data-focused={seekBar.focused}
                disabled={!seekable}
                onChange={(e) => onSeek(Number(e.target.value))}
                style={{ flex: "1 1 240px" }}
                aria-label={labels.seek}
              />
              <span style={timeReadout}>
                {seekable ? formatTime(duration) : "--:--"}
              </span>
              <ControlButton
                label={muted ? labels.unmute : labels.mute}
                pressed={muted}
                onPress={toggleMute}
              >
                {muted || volume === 0 ? "🔇" : "🔊"}
              </ControlButton>
              <input
                ref={volumeBar.ref}
                className="reef-seek"
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={muted ? 0 : volume}
                data-focused={volumeBar.focused}
                onChange={(e) => {
                  const v = Number(e.target.value);
                  applyVolume(v, v === 0);
                }}
                style={{ width: 96 }}
                aria-label={labels.volume}
              />
              {subtitleTracks.length > 0 && (
                <ControlButton
                  label={labels.subtitles}
                  pressed={activeSubtitle !== null}
                  onPress={() =>
                    setMenu((m) => (m === "subtitles" ? null : "subtitles"))
                  }
                >
                  CC
                </ControlButton>
              )}
              {audioTracks.length > 1 && (
                <ControlButton
                  label={labels.audioTrack}
                  onPress={() =>
                    setMenu((m) => (m === "audio" ? null : "audio"))
                  }
                >
                  ♪
                </ControlButton>
              )}
              <ControlButton
                label={isFullscreen ? labels.exitFullscreen : labels.fullscreen}
                pressed={isFullscreen}
                onPress={toggleFullscreen}
              >
                {isFullscreen ? "⤡" : "⤢"}
              </ControlButton>
              {showNext && (
                <Button size="sm" onPress={goNext} data-next-episode>
                  {labels.nextEpisode} ▸
                </Button>
              )}
            </div>
          )}

          {notice !== null && error === null && (
            <Callout tone="status" role="status" style={{ marginBottom: 0 }}>
              {notice}
            </Callout>
          )}
          {status === "loading" && error === null && (
            <Callout tone="status" role="status" style={{ marginBottom: 0 }}>
              {labels.playbackLoading}
            </Callout>
          )}
          {reconnecting && error === null && (
            <Callout tone="status" role="status" style={{ marginBottom: 0 }}>
              {labels.reconnecting}
            </Callout>
          )}
        </div>
        {menu === "subtitles" && (
          <TrackMenu
            title={labels.subtitles}
            options={[
              { id: null, label: labels.subtitlesOff },
              ...subtitleTracks.map((t) => ({ id: t.id, label: t.label })),
            ]}
            activeId={activeSubtitle}
            onPick={pickSubtitle}
            onClose={closeMenu}
          />
        )}
        {menu === "audio" && (
          <TrackMenu
            title={labels.audioTrack}
            options={audioTracks.map((t) => ({ id: t.id, label: t.label }))}
            activeId={activeAudio}
            onPick={pickAudio}
            onClose={closeMenu}
          />
        )}
      </main>
    </FocusContext.Provider>
  );
}
