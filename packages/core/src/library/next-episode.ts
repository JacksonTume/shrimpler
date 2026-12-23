// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0026 — which episode comes after one that was just finished.

import type { ContentId } from "../types/ids";
import type { EpisodeRef } from "../types/meta";

/**
 * The first episode after `finished` that isn't watched yet, or null. It may
 * not be out yet: see `EpisodeRef.released`. Specials (season 0) follow only
 * specials, so a show doesn't go on to them after its last season, or from
 * them to its first.
 */
export function nextEpisode(
  episodes: readonly EpisodeRef[],
  finished: ContentId,
  watched: readonly ContentId[],
): EpisodeRef | null {
  // Add-ons may list episodes in any order.
  const sorted = [...episodes].sort(
    (a, b) => a.season - b.season || a.episode - b.episode,
  );
  const index = sorted.findIndex(({ id }) => id === finished);
  if (index < 0) return null;
  const isSpecial = sorted[index]!.season === 0;
  const seen = new Set(watched);
  return (
    sorted
      .slice(index + 1)
      .find(
        ({ id, season }) => !seen.has(id) && (season === 0) === isSpecial,
      ) ?? null
  );
}
