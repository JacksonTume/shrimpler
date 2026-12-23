// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0025 — view-model for whether a title is in the library, and adding it or
// taking it out. Core via useCore() (ADR-0011).

import { useCallback, useEffect, useRef, useState } from "react";
import type { SaveTarget } from "@shrimpler/core";
import { useCore } from "../context/core-context";

export interface UseSavedResult {
  isSaved: boolean;
  /** False until the first load, so a screen doesn't flash the wrong state. */
  isReady: boolean;
  setSaved(saved: boolean): Promise<void>;
}

export function useSaved({
  id,
  type,
  name,
  poster,
  year,
}: SaveTarget): UseSavedResult {
  const library = useCore().library;
  const key = `${type}/${id}`;
  const [loaded, setLoaded] = useState<{ key: string; saved: boolean } | null>(
    null,
  );
  const changes = useRef(0);

  useEffect(() => {
    let ignore = false;
    const changesBefore = changes.current;
    void library.isSaved(id, type).then((saved) => {
      // An answer from before a change is out of date.
      if (ignore || changes.current !== changesBefore) return;
      setLoaded({ key, saved });
    });
    return () => {
      ignore = true;
    };
  }, [library, id, type, key]);

  const setSaved = useCallback(
    async (saved: boolean): Promise<void> => {
      changes.current += 1;
      const change = changes.current;
      // Show it at once: saving may wait for a metadata lookup.
      setLoaded({ key, saved });
      try {
        await library.setSaved({ id, type, name, poster, year }, saved);
      } catch {
        // Not stored (e.g. storage is full): show what is.
        const stored = await library.isSaved(id, type);
        if (changes.current !== change) return;
        setLoaded((now) => (now?.key === key ? { key, saved: stored } : now));
      }
    },
    [library, id, type, name, poster, year, key],
  );

  const isReady = loaded?.key === key;
  return { isSaved: isReady && loaded.saved, isReady, setSaved };
}
