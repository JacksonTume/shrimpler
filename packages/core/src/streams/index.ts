// SPDX-License-Identifier: AGPL-3.0-or-later
// Stream orchestration surface (§6.3–§6.4).
export { createStreamService } from "./stream-service";
export type {
  RankedStreams,
  StreamService,
  StreamServiceDeps,
} from "./stream-service";
export {
  loadSourcePreferences,
  parseHiddenWords,
  QUALITY_CHOICES,
  saveSourcePreferences,
} from "./preferences";
export type { QualityChoice, SourcePreferences } from "./preferences";
