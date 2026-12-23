// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §3, §10 step 8 — Library: continue-watching (ADR-0014) and watch history
// (ADR-0024); watchlist later. Persists via the injected StorageAdapter.
// Pure TS: the clock is injectable (like the TTL cache) so eviction is testable
// and defaults to Date.now(). Records are keyed by *detail* id — a series folds
// to one entry pointing at the latest-watched episode, not one per episode.

import type { StorageAdapter } from "../adapters/storage";
import type { ContentId, MediaType } from "../types/ids";
import { parseId } from "../metadata/parse-id";
import { createWatchedStore } from "./watched";
import type { WatchedStoreDeps, WatchedTarget, WatchedTitle } from "./watched";

/** A continue-watching record. `id` is the detail id (show id for a series) used
 *  to open detail; `playableId` is the exact movie/episode last watched, used to
 *  resume that specific item. */
export interface ProgressEntry {
  id: ContentId;
  playableId: ContentId;
  type: MediaType;
  positionSec: number;
  durationSec: number;
  updatedAt: number; // epoch ms
  name?: string; // display snapshot for the home row
  poster?: string;
  season?: number; // series only
  episode?: number;
}

/** What a caller reports on a `timeupdate`; the library stamps updatedAt. */
export interface ProgressInput {
  /** The playable content id (movie id, or episode id "show:S:E"). */
  id: ContentId;
  /** The id its detail screen opens with. Without it, an episode's show is
   *  guessed from the episode id, which only works for "show:S:E" ids. */
  titleId?: ContentId;
  type: MediaType;
  positionSec: number;
  durationSec: number;
  name?: string;
  poster?: string;
}

export interface Library {
  /**
   * Record progress for a playable item. A near-complete item (≥ 95%) is
   * added to the watch history and leaves continue-watching; trivially small
   * progress (< 15s) is ignored so a brief open doesn't create an entry, and
   * so is anything under a minute long, which is a clip and not the title.
   */
  recordProgress(input: ProgressInput): Promise<void>;
  /** The continue-watching entry for a content id (playable or detail id), or
   *  null. Strips :S:E so an episode id finds its show entry. */
  getEntry(id: ContentId): Promise<ProgressEntry | null>;
  /** All continue-watching entries, most-recently-updated first. */
  listContinueWatching(): Promise<ProgressEntry[]>;
  /** Drop a continue-watching entry (id is a playable or detail id). */
  remove(id: ContentId): Promise<void>;
  /** Which of a title's playable ids (the movie, or episodes) were watched. */
  getWatchedIds(titleId: ContentId, type: MediaType): Promise<ContentId[]>;
  /** Mark a movie or episodes as watched or not. Marking as watched also takes
   *  them out of continue-watching. */
  setWatched(
    title: WatchedTarget,
    ids: readonly ContentId[],
    watched: boolean,
  ): Promise<void>;
  /** The watch history, one entry per title, most recent first. */
  listWatched(): Promise<WatchedTitle[]>;
}

export interface LibraryDeps {
  storage: StorageAdapter;
  /** Injectable clock (default Date.now) so eviction timing is testable. */
  now?: () => number;
  /** Files one title's history under one id (see watched.ts). */
  resolveTitleId?: WatchedStoreDeps["resolveTitleId"];
}

const KEY_PREFIX = "library/cw/";
/** At/above this watched fraction, the item counts as finished and is evicted. */
const COMPLETE_RATIO = 0.95;
/** Below this many seconds, progress is too small to be worth resuming. */
const MIN_POSITION_SEC = 15;
/** Shorter than this is a clip shown in place of the title ("still
 *  downloading"), not the title. */
const MIN_DURATION_SEC = 60;

/** The detail id for a content id: a series episode ("show:S:E") folds to its
 *  show id; a movie id is unchanged. */
function detailIdOf(id: ContentId): ContentId {
  const { season, episode } = parseId(id);
  if (season !== undefined && episode !== undefined) {
    const segments = id.split(":");
    return segments.slice(0, segments.length - 2).join(":");
  }
  return id;
}

export function createLibrary(deps: LibraryDeps): Library {
  const { storage } = deps;
  const now = deps.now ?? (() => Date.now());
  const keyOf = (detailId: ContentId): string => `${KEY_PREFIX}${detailId}`;
  const watched = createWatchedStore({
    storage,
    now,
    resolveTitleId: deps.resolveTitleId,
  });

  /** An entry by its own detail id, else by the show an episode id names. */
  async function find(id: ContentId): Promise<ProgressEntry | null> {
    return (
      (await storage.get<ProgressEntry>(keyOf(id))) ??
      (await storage.get<ProgressEntry>(keyOf(detailIdOf(id))))
    );
  }

  async function listContinueWatching(): Promise<ProgressEntry[]> {
    const keys = await storage.keys(KEY_PREFIX);
    const entries = await Promise.all(
      keys.map((key) => storage.get<ProgressEntry>(key)),
    );
    return entries
      .filter((entry): entry is ProgressEntry => entry !== null)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** Take watched items out of continue watching, also where the title was
   *  opened with its other id ("tmdb:1" and "tt1"). `entries` is the list from
   *  when they were watched: the id lookup can take a while, and an item started
   *  again meanwhile keeps its new entry. */
  async function clearWatched(
    title: Pick<WatchedTarget, "id" | "type">,
    ids: readonly ContentId[],
    entries: readonly ProgressEntry[],
  ): Promise<void> {
    const filed = await Promise.all(
      ids.map((id) => watched.filedId(title, id)),
    );
    await Promise.all(
      entries
        .filter((entry) => entry.type === title.type)
        .map(async (entry) => {
          if (!filed.includes(await watched.filedId(entry, entry.playableId))) {
            return;
          }
          const current = await storage.get<ProgressEntry>(keyOf(entry.id));
          if (current?.updatedAt === entry.updatedAt) {
            await storage.delete(keyOf(entry.id));
          }
        }),
    );
  }

  return {
    async recordProgress(input: ProgressInput): Promise<void> {
      if (input.durationSec > 0 && input.durationSec < MIN_DURATION_SEC) return;
      const detailId = input.titleId ?? detailIdOf(input.id);
      const key = keyOf(detailId);

      // Finished → into the history, and out of continue-watching.
      if (
        input.durationSec > 0 &&
        input.positionSec / input.durationSec >= COMPLETE_RATIO
      ) {
        const { type, name, poster } = input;
        const title = { id: detailId, type, name, poster };
        const [entries] = await Promise.all([
          listContinueWatching(),
          storage.delete(key),
          watched.add(title, [input.id], true),
        ]);
        await clearWatched(title, [input.id], entries);
        return;
      }
      // Too early to be a meaningful resume point.
      if (input.positionSec < MIN_POSITION_SEC) {
        return;
      }

      const { season, episode } = parseId(input.id);
      const entry: ProgressEntry = {
        id: detailId,
        playableId: input.id,
        type: input.type,
        positionSec: input.positionSec,
        durationSec: input.durationSec,
        updatedAt: now(),
        name: input.name,
        poster: input.poster,
        season,
        episode,
      };
      await storage.set(key, entry);
    },

    getEntry: find,

    listContinueWatching,

    async remove(id: ContentId): Promise<void> {
      const entry = await find(id);
      if (entry !== null) await storage.delete(keyOf(entry.id));
    },

    getWatchedIds: (titleId, type) => watched.ids({ id: titleId, type }),

    async setWatched(title, ids, isWatched): Promise<void> {
      if (!isWatched) {
        await watched.remove(title, ids);
        return;
      }
      // Marking a season keeps the dates of the episodes already watched.
      const [entries] = await Promise.all([
        listContinueWatching(),
        watched.add(title, ids, false),
      ]);
      await clearWatched(title, ids, entries);
    },

    listWatched: () => watched.list(),
  };
}
