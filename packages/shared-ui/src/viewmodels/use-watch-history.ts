// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0024 — view-model for the history screen: watched titles, most recent
// first, each with when it was last watched and how many episodes.

import { useEffect, useState } from "react";
import { lastWatchedAt } from "@shrimpler/core";
import type { ContentId, MediaType } from "@shrimpler/core";
import { useCore } from "../context/core-context";

export interface WatchHistoryEntry {
  id: ContentId;
  type: MediaType;
  name: string;
  poster?: string;
  /** Epoch ms. */
  watchedAt: number;
  /** Watched episodes; 0 for a movie. */
  episodeCount: number;
}

export interface UseWatchHistoryResult {
  entries: readonly WatchHistoryEntry[];
  isLoading: boolean;
}

export function useWatchHistory(): UseWatchHistoryResult {
  const library = useCore().library;
  const [entries, setEntries] = useState<readonly WatchHistoryEntry[] | null>(
    null,
  );

  useEffect(() => {
    let ignore = false;
    void library.listWatched().then((titles) => {
      if (ignore) return;
      setEntries(
        titles.map((title) => ({
          id: title.id,
          type: title.type,
          name: title.name ?? title.id,
          poster: title.poster,
          watchedAt: lastWatchedAt(title),
          episodeCount: Object.keys(title.items).filter((i) => i !== title.id)
            .length,
        })),
      );
    });
    return () => {
      ignore = true;
    };
  }, [library]);

  return { entries: entries ?? [], isLoading: entries === null };
}
