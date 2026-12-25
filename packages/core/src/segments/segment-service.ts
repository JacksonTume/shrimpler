// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0032 — where an episode's recap, intro and credits are, from IntroDB, a
// community database. It has times only: no content and no links to any.

import type { HttpAdapter } from "../adapters/http";
import type { TtlCache } from "../cache";
import { parseId } from "../metadata/parse-id";
import type { MetadataResolver } from "../metadata/resolver";
import type { ContentId } from "../types/ids";

const INTRODB_URL = "https://api.introdb.app";
const TIMEOUT_MS = 8000;
const DAY_MS = 24 * 60 * 60 * 1000;
/** Times hardly change once someone has entered them. */
const FOUND_TTL_MS = 30 * DAY_MS;
/** A new episode gets its times in the days after it is out. */
const EMPTY_TTL_MS = DAY_MS / 2;

export interface Segment {
  startSec: number;
  endSec: number;
}

export interface EpisodeSegments {
  recap?: Segment;
  intro?: Segment;
  /** The credits at the end. */
  outro?: Segment;
}

export interface SegmentService {
  /** What is known about an episode; empty for anything else, and when the
   *  service can't be reached. Tells that service which episode it is, so ask
   *  only if the user has turned it on. */
  getSegments(id: ContentId): Promise<EpisodeSegments>;
}

export interface SegmentServiceDeps {
  http: Pick<HttpAdapter, "get">;
  cache: Pick<TtlCache, "getOrCompute">;
  metadata: Pick<MetadataResolver, "resolveStreamId">;
  /** Where to ask, if not IntroDB itself: a relay that answers the same way
   *  (ADR-0035). Null when there is no way to ask, and nothing is sent. */
  baseUrl?: string | null;
}

function readSegment(value: unknown): Segment | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const { start_ms: start, end_ms: end } = value as Record<string, unknown>;
  if (typeof start !== "number" || typeof end !== "number") return undefined;
  return start >= 0 && end > start
    ? { startSec: start / 1000, endSec: end / 1000 }
    : undefined;
}

export function createSegmentService({
  http,
  cache,
  metadata,
  baseUrl = INTRODB_URL,
}: SegmentServiceDeps): SegmentService {
  async function fetchSegments(
    imdbId: string,
    season: number,
    episode: number,
  ): Promise<EpisodeSegments> {
    const response = await http.get(
      `${baseUrl}/segments?imdb_id=${imdbId}&season=${season}&episode=${episode}`,
      { timeoutMs: TIMEOUT_MS },
    );
    if (response.status === 404) return {}; // an episode it doesn't know
    if (!response.ok) throw new Error(`Segments: status ${response.status}`);
    const body = await response.json<Record<string, unknown> | null>();
    return {
      recap: readSegment(body?.["recap"]),
      intro: readSegment(body?.["intro"]),
      outro: readSegment(body?.["outro"]),
    };
  }

  return {
    async getSegments(id) {
      if (baseUrl === null) return {};
      try {
        const streamId = await metadata.resolveStreamId(id, "series");
        const { imdbId, season, episode } = parseId(streamId ?? id);
        // Specials (season 0) aren't in the database.
        if (imdbId === undefined || !season || !episode) return {};
        return await cache.getOrCompute(
          `segments/${imdbId}:${season}:${episode}`,
          ({ recap, intro, outro }) =>
            (recap ?? intro ?? outro) ? FOUND_TTL_MS : EMPTY_TTL_MS,
          () => fetchSegments(imdbId, season, episode),
        );
      } catch {
        return {}; // an extra: playback goes on without it
      }
    },
  };
}
