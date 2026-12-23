// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0024 — view-model for a title's watched state: which of its episodes (or
// the movie itself) are watched, and marking them by hand. Core via useCore()
// (ADR-0011).

import { useCallback, useEffect, useState } from "react";
import type { ContentId, EpisodeRef, WatchedTarget } from "@shrimpler/core";
import { useCore } from "../context/core-context";

export interface UseWatchedResult {
  /** Watched movie/episode ids; empty until loaded. */
  watchedIds: ReadonlySet<ContentId>;
  /** False until the first load, so a screen doesn't flash "not watched". */
  isReady: boolean;
  setWatched(ids: readonly ContentId[], watched: boolean): Promise<void>;
}

const NONE: ReadonlySet<ContentId> = new Set();

export function useWatched({
  id,
  type,
  name,
  poster,
}: WatchedTarget): UseWatchedResult {
  const library = useCore().library;
  const [loaded, setLoaded] = useState<{
    id: ContentId;
    ids: ReadonlySet<ContentId>;
  } | null>(null);
  // Bumped after a change, to read the list again.
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let ignore = false;
    void library.getWatchedIds(id, type).then((ids) => {
      if (!ignore) setLoaded({ id, ids: new Set(ids) });
    });
    return () => {
      ignore = true;
    };
  }, [library, id, type, version]);

  const setWatched = useCallback(
    async (ids: readonly ContentId[], watched: boolean): Promise<void> => {
      // Show it at once: saving may wait for a metadata lookup.
      setLoaded((current) => {
        if (current?.id !== id) return current;
        const next = new Set(current.ids);
        for (const item of ids) {
          if (watched) next.add(item);
          else next.delete(item);
        }
        return { id, ids: next };
      });
      try {
        await library.setWatched({ id, type, name, poster }, ids, watched);
      } finally {
        setVersion((v) => v + 1);
      }
    },
    [library, id, type, name, poster],
  );

  const isReady = loaded?.id === id;
  return { watchedIds: isReady ? loaded.ids : NONE, isReady, setWatched };
}

/** The episodes that are out by `now`. One without a (readable) date counts,
 *  so marking a season never skips an episode that can be watched. */
export function airedEpisodes(
  episodes: readonly EpisodeRef[],
  now: number = Date.now(),
): EpisodeRef[] {
  return episodes.filter(
    ({ released }) => !(released !== undefined && Date.parse(released) > now),
  );
}
