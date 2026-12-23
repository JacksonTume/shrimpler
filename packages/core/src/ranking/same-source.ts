// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0031 — which source of the next episode carries on with this one's.

import type { PlayableSource } from "../types/sources";

/** Whether another episode can be matched to this source at all. */
export function canCarryOn(source: PlayableSource): boolean {
  return (source.behaviorHints?.bingeGroup ?? "") !== "";
}

/** The first of `sources` that its add-on puts in the same binge group as
 *  `previous`, or null. A group's name means something only to its add-on. */
export function findSameSource(
  sources: readonly PlayableSource[],
  previous: PlayableSource,
): PlayableSource | null {
  if (!canCarryOn(previous)) return null;
  return (
    sources.find(
      ({ source, behaviorHints }) =>
        source === previous.source &&
        behaviorHints?.bingeGroup === previous.behaviorHints?.bingeGroup,
    ) ?? null
  );
}
