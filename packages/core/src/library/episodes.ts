// SPDX-License-Identifier: AGPL-3.0-or-later
// What a show's episode list says about watching it: which episode comes after
// a finished one (ADR-0026), and whether all of it was watched (ADR-0027).

import type { ContentId } from "../types/ids";
import type { EpisodeRef } from "../types/meta";

/** Whether an episode is out by `now`. One without a (readable) date counts, so
 *  that nothing that can be watched is skipped. */
export function isOut({ released }: EpisodeRef, now: number): boolean {
  return !(released !== undefined && Date.parse(released) > now);
}

/** Whether every episode that is out by `now` was watched, leaving aside the
 *  specials (season 0) of a show that also has regular seasons. */
export function isShowWatched(
  episodes: readonly EpisodeRef[],
  watched: readonly ContentId[],
  now: number,
): boolean {
  const regular = episodes.filter(({ season }) => season !== 0);
  const out = (regular.length > 0 ? regular : episodes).filter((episode) =>
    isOut(episode, now),
  );
  const seen = new Set(watched);
  return out.length > 0 && out.every(({ id }) => seen.has(id));
}

/**
 * The first episode after `finished` that isn't in `watched`, or null. It may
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
