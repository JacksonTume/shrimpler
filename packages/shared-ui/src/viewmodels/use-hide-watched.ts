// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0027 — whether titles watched to the end are left out of the home rows and
// catalogs. Off until someone turns it on; stored on the device.

import type { Core, MetaPreview } from "@shrimpler/core";
import { useStoredFlag } from "./use-stored-flag";

const HIDE_WATCHED_STORAGE_KEY = "settings:hideWatched";

/** `items` as they should be shown: without the watched ones, if so set. */
export async function visibleItems<T extends MetaPreview>(
  { adapters, library }: Core,
  items: readonly T[],
): Promise<T[]> {
  try {
    const hide = await adapters.storage.get<boolean>(HIDE_WATCHED_STORAGE_KEY);
    if (hide === true) return await library.withoutWatched(items);
  } catch {
    // Showing too much beats showing nothing.
  }
  return [...items];
}

export interface UseHideWatchedResult {
  hideWatched: boolean;
  setHideWatched(hide: boolean): void;
}

export function useHideWatched(): UseHideWatchedResult {
  const [hideWatched, setHideWatched] = useStoredFlag(
    HIDE_WATCHED_STORAGE_KEY,
    false,
  );
  return { hideWatched, setHideWatched };
}
