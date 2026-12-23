// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0024 — view-model for a title's watched state: which of its episodes (or
// the movie itself) are watched, and marking them by hand. Core via useCore()
// (ADR-0011).

import { useCallback, useEffect, useRef, useState } from "react";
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
  // Bumped once every change is saved, to read the list again.
  const [version, setVersion] = useState(0);
  const changes = useRef({ made: 0, saving: 0 });

  useEffect(() => {
    let ignore = false;
    const madeBefore = changes.current.made;
    void library.getWatchedIds(id, type).then((ids) => {
      // Something was marked since: this answer may lack it, and another read
      // follows once that is saved.
      if (changes.current.made !== madeBefore) return;
      if (!ignore) setLoaded({ id, ids: new Set(ids) });
    });
    return () => {
      ignore = true;
    };
  }, [library, id, type, version]);

  const setWatched = useCallback(
    async (ids: readonly ContentId[], watched: boolean): Promise<void> => {
      changes.current.made += 1;
      changes.current.saving += 1;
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
        changes.current.saving -= 1;
        if (changes.current.saving === 0) setVersion((v) => v + 1);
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
