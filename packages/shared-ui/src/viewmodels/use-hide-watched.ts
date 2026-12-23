// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0027 — whether titles watched to the end are left out of the home rows and
// catalogs. Off until someone turns it on; stored on the device.

import { useCallback, useEffect, useRef, useState } from "react";
import type { Core, MetaPreview } from "@shrimpler/core";
import { useCore } from "../context/core-context";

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
  const storage = useCore().adapters.storage;
  const [hideWatched, setState] = useState(false);
  const hasChosen = useRef(false);

  useEffect(() => {
    let ignore = false;
    storage
      .get<boolean>(HIDE_WATCHED_STORAGE_KEY)
      .then((stored) => {
        if (!ignore && !hasChosen.current) setState(stored === true);
      })
      .catch(() => undefined); // unreadable counts as off, as in visibleItems
    return () => {
      ignore = true;
    };
  }, [storage]);

  const setHideWatched = useCallback(
    (hide: boolean) => {
      hasChosen.current = true;
      setState(hide);
      // Not stored (e.g. storage is full): show what is.
      storage.set(HIDE_WATCHED_STORAGE_KEY, hide).catch(() => setState(!hide));
    },
    [storage],
  );

  return { hideWatched, setHideWatched };
}
