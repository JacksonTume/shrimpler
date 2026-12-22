// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0022 — when the player's controls are on screen. Any input reveals them;
// they leave after a few idle seconds, but only while the video is playing and
// nothing (a menu, an error, a drag) needs them: the screen passes that as
// `hold`. Shell-agnostic: the shell decides what counts as input.

import { useCallback, useEffect, useState } from "react";

/** Idle time before the controls leave. */
export const CONTROLS_IDLE_MS = 3500;

export interface UseControlsVisibilityResult {
  visible: boolean;
  /** Show the controls and restart the idle countdown. */
  reveal(): void;
  /** Hide them now (no effect while held). */
  hide(): void;
}

export function useControlsVisibility(
  hold: boolean,
  idleMs = CONTROLS_IDLE_MS,
): UseControlsVisibilityResult {
  // `activity` counts reveals, so each one restarts the countdown effect.
  const [state, setState] = useState({ awake: true, activity: 0 });

  const reveal = useCallback(
    () => setState((s) => ({ awake: true, activity: s.activity + 1 })),
    [],
  );
  const hide = useCallback(() => setState((s) => ({ ...s, awake: false })), []);

  // Coming off hold (e.g. pressing play) starts a fresh countdown rather than
  // hiding at once.
  useEffect(() => {
    if (hold) reveal();
  }, [hold, reveal]);

  useEffect(() => {
    if (hold || !state.awake) return undefined;
    const timer = setTimeout(hide, idleMs);
    return () => clearTimeout(timer);
  }, [hold, state, idleMs, hide]);

  return { visible: hold || state.awake, reveal, hide };
}
