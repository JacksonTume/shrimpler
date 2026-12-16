// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §11 Phase 0 — spatial-navigation focus model for the web shell.
// This module is the seam around the engine: screens import from ../focus
// only, never from @noriginmedia/* directly, so the engine can be swapped
// without touching screens.
//
// The engine's default key map already covers browser keyboards and TV
// remotes (ArrowLeft/Up/Right/Down + Enter and their keyCodes); Back keys are
// NOT part of the engine — see ./back.ts.

import {
  destroy,
  getCurrentFocusKey,
  init,
  pause,
  resume,
  setFocus,
  updateAllLayouts,
} from "@noriginmedia/norigin-spatial-navigation";

export {
  FocusContext,
  useFocusable,
} from "@noriginmedia/norigin-spatial-navigation";
export type {
  UseFocusableConfig,
  UseFocusableResult,
  FocusableComponentLayout,
  FocusDetails,
  KeyPressDetails,
  Direction,
} from "@noriginmedia/norigin-spatial-navigation";

export { getCurrentFocusKey, setFocus, updateAllLayouts };
export { pause as pauseFocus, resume as resumeFocus };

export interface FocusEngineOptions {
  /** Console logging of focus decisions. */
  debug?: boolean;
  /** On-screen layout overlays. */
  visualDebug?: boolean;
}

let initialized = false;

/** Keys the engine maps by default (arrows + Enter, ./engine header note). */
const NAV_KEYS: ReadonlySet<string> = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Enter",
]);

/** Input types that take typed text (and so own the caret and Enter). */
const TEXT_INPUT_TYPES: ReadonlySet<string> = new Set([
  "text",
  "search",
  "url",
  "password",
  "email",
  "tel",
  "number",
]);

/** True for an element that accepts typed text: a text input or textarea. */
export function isEditableTarget(target: EventTarget | null): boolean {
  if (target instanceof HTMLTextAreaElement) {
    return true;
  }
  return (
    target instanceof HTMLInputElement && TEXT_INPUT_TYPES.has(target.type)
  );
}

/**
 * Stand-in for the engine's own preventDefault. Left to itself the engine
 * (with shouldUseNativeEvents off) cancels every mapped key, which stops Enter
 * submitting a form and Left/Right moving the caret. We run the engine with
 * native events on and cancel here instead, except inside a text field:
 * - Enter and Left/Right keep their native meaning there (submit, caret).
 * - Up/Down are still cancelled so the page doesn't scroll as focus moves.
 * Everywhere else all mapped keys are cancelled, as before; that also stops a
 * DOM-focused <button> from turning Enter into a second click after the
 * engine's own onEnterPress.
 */
export function guardNavKey(event: KeyboardEvent): void {
  if (!NAV_KEYS.has(event.key)) {
    return;
  }
  if (
    isEditableTarget(event.target) &&
    (event.key === "Enter" ||
      event.key === "ArrowLeft" ||
      event.key === "ArrowRight")
  ) {
    return;
  }
  event.preventDefault();
}

/** Idempotent engine start-up; call once from the composition root (main.tsx). */
export function initFocusEngine(options: FocusEngineOptions = {}): void {
  if (initialized) {
    return;
  }
  init({
    debug: options.debug ?? false,
    visualDebug: options.visualDebug ?? false,
    // We cancel keys ourselves so text fields keep Enter and the caret.
    shouldUseNativeEvents: true,
  });
  window.addEventListener("keydown", guardNavKey, true);
  initialized = true;
}

/** Tear the engine down (tests only — the app never destroys it). */
export function destroyFocusEngine(): void {
  destroy();
  window.removeEventListener("keydown", guardNavKey, true);
  initialized = false;
}
