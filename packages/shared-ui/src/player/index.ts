// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0022 — the player's interaction rules, shared by every shell: when the
// controls show, how seeking accumulates, how subtitles are grouped. Each shell
// brings only its own input events and drawing.
export { formatTime } from "./format-time";
export { playbackIssueText, sourceText } from "./source-text";
export type { SourceText } from "./source-text";
export {
  findLanguage,
  findPreferredTrack,
  groupSubtitles,
  isSameLanguage,
  languageCode,
  languageName,
} from "./subtitle-languages";
export type { SubtitleLanguage } from "./subtitle-languages";
export {
  CONTROLS_IDLE_MS,
  useControlsVisibility,
} from "./use-controls-visibility";
export type { UseControlsVisibilityResult } from "./use-controls-visibility";
export { SKIP_SEC, SKIP_SETTLE_MS, skipStep, useSeeker } from "./use-seeker";
export type { UseSeekerResult } from "./use-seeker";
