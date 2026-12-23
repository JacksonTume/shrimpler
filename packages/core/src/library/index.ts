// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §3 — Library/state: continue-watching (ADR-0014) and watch history
// (ADR-0024); watchlist later. Persisted via the injected StorageAdapter.
export { createLibrary } from "./create-library";
export type {
  Library,
  LibraryDeps,
  ProgressEntry,
  ProgressInput,
} from "./create-library";
export { lastWatchedAt } from "./watched";
export type { WatchedTarget, WatchedTitle } from "./watched";
