// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §3 — Library/state: continue-watching (ADR-0014), watch history
// (ADR-0024) and saved titles (ADR-0025). Persisted via the injected StorageAdapter.
export { createLibrary, isStandInClip, isUpNext } from "./create-library";
export type {
  Library,
  LibraryDeps,
  LibraryTitle,
  ProgressEntry,
  ProgressInput,
} from "./create-library";
export { isOut, nextEpisode } from "./episodes";
export type { SavedTitle, SaveTarget } from "./saved";
export { lastWatchedAt } from "./watched";
export type { WatchedTarget, WatchedTitle } from "./watched";
