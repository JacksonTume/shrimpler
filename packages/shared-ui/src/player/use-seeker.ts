// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0022 — seeking that shows where you'll land before going there. Skips add
// up (three presses = 30 s) and the player seeks once, when the presses stop;
// a drag previews and seeks on release. Over a network stream every seek is a
// new request and a rebuffer, so one seek beats one per step.

import { useCallback, useEffect, useRef, useState } from "react";

/** One press of a skip control. */
export const SKIP_SEC = 10;
/**
 * Quiet time after the last skip before the player actually seeks. Longer than
 * the usual 500 ms before a held key starts repeating, so a hold is one seek.
 */
export const SKIP_SETTLE_MS = 600;

/**
 * Seconds per step for the nth consecutive repeat of a held key (0 = the first
 * press): 10 s at first, then faster so a two-hour film is crossable.
 */
export function skipStep(repeat: number): number {
  if (repeat < 5) return SKIP_SEC;
  if (repeat < 20) return 30;
  return 60;
}

export interface UseSeekerResult {
  /** Where the timeline should point: the pending target, else the position. */
  shownSec: number;
  /** The pending target, or null when not seeking. */
  targetSec: number | null;
  /** Move the target by a signed number of seconds; seeks once settled. */
  nudge(deltaSec: number): void;
  /** Move the target without seeking (a drag in progress). */
  preview(sec: number): void;
  /** Seek to the pending target now (a drag released). */
  commit(): void;
  /** Drop the pending target. */
  cancel(): void;
}

export function useSeeker(
  positionSec: number,
  durationSec: number,
  onSeek: (sec: number) => void,
): UseSeekerResult {
  const [targetSec, setTargetSec] = useState<number | null>(null);
  const targetRef = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const latest = useRef({ positionSec, durationSec, onSeek });
  latest.current = { positionSec, durationSec, onSeek };

  const setTarget = useCallback((sec: number | null) => {
    targetRef.current = sec;
    setTargetSec(sec);
  }, []);

  const cancel = useCallback(() => {
    clearTimeout(timerRef.current);
    setTarget(null);
  }, [setTarget]);

  const commit = useCallback(() => {
    clearTimeout(timerRef.current);
    const target = targetRef.current;
    if (target !== null) {
      setTarget(null);
      latest.current.onSeek(target);
    }
  }, [setTarget]);

  const preview = useCallback(
    (sec: number) => {
      clearTimeout(timerRef.current);
      const { durationSec: end } = latest.current;
      if (!Number.isFinite(end) || end <= 0) return; // live, or not loaded
      setTarget(Math.min(end, Math.max(0, sec)));
    },
    [setTarget],
  );

  const nudge = useCallback(
    (deltaSec: number) => {
      preview((targetRef.current ?? latest.current.positionSec) + deltaSec);
      timerRef.current = setTimeout(commit, SKIP_SETTLE_MS);
    },
    [preview, commit],
  );

  useEffect(() => () => clearTimeout(timerRef.current), []);

  return {
    shownSec: targetSec ?? positionSec,
    targetSec,
    nudge,
    preview,
    commit,
    cancel,
  };
}
