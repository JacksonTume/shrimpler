// SPDX-License-Identifier: AGPL-3.0-or-later
// Owns the web player for the playback screen: creates the adapter, mounts its
// <video>, mirrors its events into React state, and ties in continue-watching,
// addon subtitles and the remembered volume and subtitle language. The screen
// is left with input and drawing.

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { RefObject } from "react";
import {
  findPreferredTrack,
  isSameLanguage,
  languageCode,
  languageName,
  useSubtitles,
  useWatchProgress,
} from "@shrimpler/shared-ui";
import type {
  ContentId,
  MediaType,
  PlayableSource,
  PlayerState,
  TrackInfo,
} from "@shrimpler/core";
import { Html5VideoPlayerAdapter } from "./html5-video";
import {
  readAudioLanguages,
  readSubtitleLook,
  readSubtitlePreference,
  readVolume,
  rememberAudio,
  rememberSubtitles,
  rememberSubtitlesOn,
  writeSubtitleLook,
  writeVolume,
} from "./player-prefs";
import type { SubtitleLook } from "./player-prefs";

export interface PlaybackTarget {
  source: PlayableSource;
  contentId: ContentId;
  type: MediaType;
  /** The movie or show it belongs to, for continue-watching and history. */
  titleId?: ContentId;
  titleName?: string;
  poster?: string;
}

export interface Playback {
  /** Mount point for the <video> element. */
  containerRef: RefObject<HTMLDivElement | null>;
  isLive: boolean;
  status: PlayerState["status"];
  positionSec: number;
  durationSec: number;
  bufferedSec: number;
  /** The source can't be played (retry, or pick another). */
  failed: boolean;
  /** A live stream is recovering from a transient error. */
  reconnecting: boolean;
  volume: number;
  muted: boolean;
  /** Muted by the browser's autoplay policy, not by the user. */
  silenced: boolean;
  rate: number;
  subtitleTracks: TrackInfo[];
  audioTracks: TrackInfo[];
  activeSubtitle: string | null;
  activeAudio: string | undefined;
  /** Shift of the active subtitles in seconds; null when it can't be shifted. */
  subtitleDelay: number | null;
  /** How subtitles are drawn; remembered. */
  subtitleLook: SubtitleLook;
  /** Where the subtitles showing now are: only addon files can be moved. */
  subtitlePosition: SubtitleLook["position"];
  /** Addons are still being asked for subtitles. */
  subtitlesLoading: boolean;
  /** The last subtitle pick could not be loaded. */
  subtitleFailed: boolean;
  /** Where playback was resumed from, or null when it started at the top. */
  resumedAt: number | null;
  /** Toggle playback; returns whether it is now meant to be playing. */
  togglePlay(): boolean;
  /** Pause, or don't start once the source has loaded. */
  pause(): void;
  seek(sec: number): void;
  setVolume(volume: number, muted?: boolean): void;
  setRate(rate: number): void;
  /** Null turns them off. `isChoice` is false for turning them back on, which
   *  says nothing new about the language. */
  pickSubtitle(track: TrackInfo | null, isChoice?: boolean): void;
  pickAudio(track: TrackInfo): void;
  setSubtitleDelay(sec: number): void;
  setSubtitleLook(look: SubtitleLook): void;
  /** Count this as watched to the end, e.g. when leaving during the credits. */
  finish(): void;
  /** Load the source again, from where it stopped. */
  retry(): void;
}

/** Only addon files (listed with this prefix or "sub:") can be time-shifted. */
const isFile = (id: string): boolean => /^(addon|sub):/.test(id);

export function usePlayback({
  source,
  contentId,
  type,
  titleId,
  titleName,
  poster,
}: PlaybackTarget): Playback {
  // Live streams have no fixed duration: no resume, and continue-watching must
  // not record a channel as "in progress".
  const isLive = source.kind === "live";

  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<Html5VideoPlayerAdapter | null>(null);
  const [attempt, setAttempt] = useState(0);

  const [status, setStatus] = useState<PlayerState["status"]>("loading");
  const [positionSec, setPosition] = useState(0);
  const [durationSec, setDuration] = useState(0);
  const [bufferedSec, setBuffered] = useState(0);
  const [failed, setFailed] = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [{ volume, muted }, setVolumeState] = useState(readVolume);
  const [silenced, setSilenced] = useState(false);
  const [rate, setRateState] = useState(1);
  const [subtitleTracks, setSubtitleTracks] = useState<TrackInfo[]>([]);
  const [audioTracks, setAudioTracks] = useState<TrackInfo[]>([]);
  const [activeSubtitle, setActiveSubtitle] = useState<string | null>(null);
  /** The file has listed its own tracks. */
  const [hasFileTracks, setHasFileTracks] = useState(false);
  const [activeAudio, setActiveAudio] = useState<string | undefined>();
  const [delays, setDelays] = useState<Record<string, number>>({});
  const [subtitleLook, setLook] = useState(readSubtitleLook);
  const [subtitleFailed, setSubtitleFailed] = useState(false);
  const [resumedAt, setResumedAt] = useState<number | null>(null);

  const { resumePositionSec, record, flush } = useWatchProgress({
    id: contentId,
    titleId,
    type,
    name: titleName,
    poster,
  });
  // The player effect must not re-run (and reload) when these change.
  const latest = useRef({ record, flush, rate, delays });
  latest.current = { record, flush, rate, delays };
  const positionRef = useRef(0);
  const durationRef = useRef(0);
  const wantsMuted = useRef(muted);
  /** Resume (or a retry's restart point) has been applied to this load. */
  const resumedRef = useRef(false);
  const restartAt = useRef(0);
  /** Paused before the source had loaded, so it must not start by itself. */
  const heldRef = useRef(false);
  /** The user, or their remembered language, has settled the subtitles. */
  const subtitlesSettled = useRef(false);
  /** The same for the sound. */
  const audioSettled = useRef(false);
  /** The exact file to go back to after a retry, before any language match. */
  const restoreSubtitle = useRef<string | null>(null);

  // Create → mount → load → play; torn down on unmount, a new source, or retry.
  useEffect(() => {
    const player = new Html5VideoPlayerAdapter();
    playerRef.current = player;
    const element = player.element;
    element.controls = false;
    const saved = readVolume();
    element.volume = saved.volume;
    element.muted = saved.muted;
    wantsMuted.current = saved.muted;
    setVolumeState(saved);
    setSilenced(false);
    containerRef.current?.appendChild(element);

    resumedRef.current = false;
    heldRef.current = false;
    subtitlesSettled.current = false;
    audioSettled.current = false;
    setHasFileTracks(false);
    setStatus("loading");
    setDuration(0);
    setBuffered(0);
    setFailed(false);
    setReconnecting(false);

    // The muted-autoplay fallback flips `muted` behind our back; follow it.
    const onVolume = (): void => {
      setVolumeState({ volume: element.volume, muted: element.muted });
      setSilenced(element.muted && !wantsMuted.current);
    };
    element.addEventListener("volumechange", onVolume);
    // After the player's own listener, which lists the tracks.
    const onMetadata = (): void => setHasFileTracks(true);
    element.addEventListener("loadedmetadata", onMetadata);

    const track = (p: Partial<PlayerState>): void => {
      if (p.positionSec !== undefined) {
        positionRef.current = p.positionSec;
        setPosition(p.positionSec);
      }
      if (p.durationSec !== undefined) {
        durationRef.current = p.durationSec;
        setDuration(p.durationSec);
      }
      if (p.bufferedSec !== undefined) setBuffered(p.bufferedSec);
    };
    const save = (): void => {
      if (!isLive) {
        latest.current.flush(positionRef.current, durationRef.current);
      }
    };
    const fail = (): void => setFailed(true);

    const unsubscribe = [
      player.on("statuschange", (p) => {
        if (p.status !== undefined) setStatus(p.status);
        track(p);
        if (p.status === "playing") setReconnecting(false);
        if (p.status === "paused") save();
      }),
      player.on("buffering", () => setStatus("buffering")),
      player.on("timeupdate", (p) => {
        track(p);
        if (!isLive) {
          latest.current.record(positionRef.current, durationRef.current);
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
        positionRef.current = durationRef.current;
        save();
      }),
      player.on("error", (p) => {
        if (p.error?.code === "SUBTITLE_LOAD") setSubtitleFailed(true);
        if (p.error?.fatal === true) {
          if (import.meta.env.DEV) {
            console.warn("[playback] fatal", p.error.code, p.error.message);
          }
          fail();
        }
      }),
    ];

    let disposed = false;
    void player
      .load(source)
      .then(() => {
        if (disposed) return;
        player.setPlaybackRate(latest.current.rate); // a load resets it
        if (heldRef.current) setStatus("paused");
        else player.play();
      })
      .catch(() => {
        if (!disposed) fail();
      });

    return () => {
      disposed = true;
      for (const dispose of unsubscribe) dispose();
      element.removeEventListener("volumechange", onVolume);
      element.removeEventListener("loadedmetadata", onMetadata);
      save();
      player.destroy();
      // Take the element out too, or a remount (StrictMode, a new source)
      // leaves a dead <video> stacked beside the live one.
      element.remove();
      playerRef.current = null;
    };
  }, [source, isLive, attempt]);

  // Go to the saved position (or where a retry left off) once the media's
  // duration is known; once per load, so it doesn't fight the user.
  useEffect(() => {
    if (isLive || resumedRef.current || durationSec <= 0) return;
    const retrying = restartAt.current > 0;
    const target = retrying ? restartAt.current : resumePositionSec;
    if (target <= 0 || target >= durationSec) return;
    resumedRef.current = true;
    playerRef.current?.seek(target);
    positionRef.current = target;
    setPosition(target);
    if (!retrying) setResumedAt(target);
  }, [resumePositionSec, durationSec, isLive]);

  // Offer addon subtitle files as they arrive (each is fetched when picked).
  const { tracks: addonSubtitles, isLoading: subtitlesLoading } = useSubtitles(
    contentId,
    type,
    !isLive,
    source.behaviorHints,
  );
  const files = useMemo(
    () =>
      addonSubtitles.map((sub) => ({
        id: `addon:${sub.id}`,
        label: languageName(sub.lang, navigator.language),
        lang: sub.lang,
        url: sub.url,
      })),
    [addonSubtitles],
  );
  useEffect(() => {
    const player = playerRef.current;
    if (files.length > 0) player?.addExternalSubtitles(files);
    // A retry has a new player: give it the shifts the menu still shows.
    for (const [id, sec] of Object.entries(latest.current.delays)) {
      player?.setSubtitleDelay(id, sec);
    }
  }, [files, source, attempt]);

  const { position } = subtitleLook;
  useEffect(() => {
    playerRef.current?.setSubtitlePosition(position);
  }, [position, source, attempt]);
  const setSubtitleLook = useCallback((look: SubtitleLook) => {
    setLook(look);
    writeSubtitleLook(look);
  }, []);

  // Play the sound in the language used last time, or the one before that.
  useEffect(() => {
    if (audioSettled.current || audioTracks.length < 2) return;
    audioSettled.current = true;
    const languages = readAudioLanguages();
    const found = findPreferredTrack(audioTracks, languages, isSameLanguage);
    const active = audioTracks.find(({ id }) => id === activeAudio);
    if (found === null) return;
    // Already right: another one in that language may be a commentary.
    const language = languages[found.choice]!;
    const isRight = found.isExact
      ? languageCode(active?.lang ?? "") === language
      : isSameLanguage(active?.lang ?? "", language);
    if (!isRight) playerRef.current?.selectAudioTrack(found.track.id);
  }, [audioTracks, activeAudio]);

  // Turn subtitles on by themselves in the language used last time, or the one
  // before that (or another region's) once it is clear that neither the file nor
  // the addons have the first.
  useEffect(() => {
    if (subtitlesSettled.current) return;
    if (restoreSubtitle.current !== null) {
      const id = restoreSubtitle.current;
      if (subtitleTracks.some((t) => t.id === id)) {
        subtitlesSettled.current = true;
        restoreSubtitle.current = null;
        playerRef.current?.selectSubtitle(id);
      }
      return;
    }
    const { languages, on } = readSubtitlePreference();
    if (!on) return;
    // `files` may not be among the tracks yet; the player lists them next.
    const found = findPreferredTrack([...subtitleTracks, ...files], languages);
    if (
      found === null ||
      !subtitleTracks.some(({ id }) => id === found.track.id) ||
      ((found.choice > 0 || !found.isExact) &&
        (subtitlesLoading || !hasFileTracks))
    ) {
      return;
    }
    subtitlesSettled.current = true;
    playerRef.current?.selectSubtitle(found.track.id);
  }, [subtitleTracks, files, subtitlesLoading, hasFileTracks]);

  const pickSubtitle = useCallback(
    (track: TrackInfo | null, isChoice = true) => {
      subtitlesSettled.current = true;
      restoreSubtitle.current = null;
      setSubtitleFailed(false);
      playerRef.current?.selectSubtitle(track?.id ?? null);
      if (track === null || !isChoice) rememberSubtitlesOn(track !== null);
      else rememberSubtitles(languageCode(track.lang ?? track.label));
    },
    [],
  );

  const pickAudio = useCallback((track: TrackInfo) => {
    audioSettled.current = true;
    playerRef.current?.selectAudioTrack(track.id);
    // "Audio 2" says nothing about the next file.
    if (track.lang !== undefined) rememberAudio(languageCode(track.lang));
  }, []);

  const setSubtitleDelay = useCallback(
    (sec: number) => {
      if (activeSubtitle === null) return;
      if (playerRef.current?.setSubtitleDelay(activeSubtitle, sec) === true) {
        setDelays((d) => ({ ...d, [activeSubtitle]: sec }));
      }
    },
    [activeSubtitle],
  );

  const setVolume = useCallback((next: number, nextMuted = false) => {
    const level = Math.min(1, Math.max(0, next));
    const element = playerRef.current?.element;
    wantsMuted.current = nextMuted;
    if (element !== undefined) {
      element.volume = level;
      element.muted = nextMuted;
    }
    setVolumeState({ volume: level, muted: nextMuted });
    setSilenced(false);
    writeVolume(level, nextMuted);
  }, []);

  const setRate = useCallback((next: number) => {
    playerRef.current?.setPlaybackRate(next);
    setRateState(next);
  }, []);

  const togglePlay = useCallback((): boolean => {
    const player = playerRef.current;
    if (player === null) return false;
    // Ask the element, not `status`: while buffering it is still "playing", and
    // pressing pause then has to pause.
    const play = player.element.paused;
    heldRef.current = !play;
    if (play) player.play();
    else player.pause();
    return play;
  }, []);

  const pause = useCallback(() => {
    heldRef.current = true;
    playerRef.current?.pause();
  }, []);

  const seek = useCallback((sec: number) => {
    const player = playerRef.current;
    if (player === null) return;
    const wasEnded = player.element.ended;
    player.seek(sec);
    positionRef.current = sec;
    setPosition(sec);
    if (wasEnded) player.play(); // going back from the end means "watch it"
  }, []);

  // Saved when the player closes, which is also what keeps that last save from
  // putting it back in continue watching.
  const finish = useCallback(() => {
    positionRef.current = durationRef.current;
  }, []);

  const retry = useCallback(() => {
    if (positionRef.current > 0) restartAt.current = positionRef.current;
    restoreSubtitle.current = activeSubtitle;
    setSubtitleTracks([]); // the new player lists them again
    setActiveSubtitle(null);
    setAttempt((n) => n + 1);
  }, [activeSubtitle]);

  return {
    containerRef,
    isLive,
    status,
    positionSec,
    durationSec,
    bufferedSec,
    failed,
    reconnecting,
    volume,
    muted,
    silenced,
    rate,
    subtitleTracks,
    audioTracks,
    activeSubtitle,
    activeAudio,
    subtitleDelay:
      activeSubtitle !== null && isFile(activeSubtitle)
        ? (delays[activeSubtitle] ?? 0)
        : null,
    subtitleLook,
    subtitlePosition:
      activeSubtitle !== null && isFile(activeSubtitle) ? position : "bottom",
    subtitlesLoading,
    subtitleFailed,
    resumedAt,
    togglePlay,
    pause,
    seek,
    setVolume,
    setRate,
    pickSubtitle,
    pickAudio,
    setSubtitleDelay,
    setSubtitleLook,
    finish,
    retry,
  };
}
