// SPDX-License-Identifier: AGPL-3.0-or-later
// Media keys, headset buttons and the system's own media controls, through the
// Media Session API. Browsers without it, or without one of the actions, are
// left as they are.

import { useEffect, useRef } from "react";

export interface MediaSessionTarget {
  title: string | undefined;
  poster: string | undefined;
  isPlaying: boolean;
  /** 0 when unknown, or for a live channel. */
  durationSec: number;
  positionSec: number;
  rate: number;
  onPlay: () => void;
  onPause: () => void;
  /** Undefined where there is nothing to seek in. */
  onSkip: ((direction: -1 | 1) => void) | undefined;
  onSeek: ((sec: number) => void) | undefined;
  onNext: (() => void) | undefined;
}

/** The system moves the position along by itself; correct it this often. */
const POSITION_STEP_SEC = 5;

function setHandler(
  action: MediaSessionAction,
  handler: MediaSessionActionHandler | null,
): void {
  try {
    navigator.mediaSession.setActionHandler(action, handler);
  } catch {
    // This browser doesn't know the action.
  }
}

function describe(title: string, poster: string | undefined): MediaMetadata {
  if (poster !== undefined) {
    try {
      return new MediaMetadata({ title, artwork: [{ src: poster }] });
    } catch {
      // Not an address a browser accepts; add-ons send all sorts.
    }
  }
  return new MediaMetadata({ title });
}

export function useMediaSession(target: MediaSessionTarget): void {
  const isSupported = "mediaSession" in navigator;
  const latest = useRef(target);
  useEffect(() => {
    latest.current = target;
  });

  const { title, poster, isPlaying, durationSec, positionSec, rate } = target;

  useEffect(() => {
    if (!isSupported || typeof MediaMetadata === "undefined") return undefined;
    const { mediaSession } = navigator;
    mediaSession.metadata = describe(title ?? "", poster);
    return () => {
      mediaSession.metadata = null;
    };
  }, [isSupported, title, poster]);

  useEffect(() => {
    if (!isSupported) return undefined;
    navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
    return () => {
      navigator.mediaSession.playbackState = "none";
    };
  }, [isSupported, isPlaying]);

  const step = Math.floor(positionSec / POSITION_STEP_SEC);
  useEffect(() => {
    if (!isSupported) return;
    const { positionSec: position } = latest.current;
    try {
      navigator.mediaSession.setPositionState?.(
        durationSec > 0 && Number.isFinite(durationSec)
          ? {
              duration: durationSec,
              playbackRate: rate,
              position: Math.min(Math.max(0, position), durationSec),
            }
          : undefined,
      );
    } catch {
      // Only what the system shows; playback doesn't depend on it.
    }
  }, [isSupported, durationSec, rate, isPlaying, step]);

  const canSeek = target.onSeek !== undefined;
  const hasNext = target.onNext !== undefined;
  useEffect(() => {
    if (!isSupported) return undefined;
    const handlers: [MediaSessionAction, MediaSessionActionHandler | null][] = [
      ["play", () => latest.current.onPlay()],
      ["pause", () => latest.current.onPause()],
      ["seekbackward", canSeek ? () => latest.current.onSkip?.(-1) : null],
      ["seekforward", canSeek ? () => latest.current.onSkip?.(1) : null],
      [
        "seekto",
        canSeek
          ? ({ seekTime }) => {
              if (seekTime !== undefined) latest.current.onSeek?.(seekTime);
            }
          : null,
      ],
      ["nexttrack", hasNext ? () => latest.current.onNext?.() : null],
    ];
    for (const [action, handler] of handlers) setHandler(action, handler);
    return () => {
      for (const [action] of handlers) setHandler(action, null);
    };
  }, [isSupported, canSeek, hasNext]);
}
