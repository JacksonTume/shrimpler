// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §3, §10 step 8 — Library: continue-watching (ADR-0014), watch history
// (ADR-0024) and saved titles (ADR-0025). Persists via the injected StorageAdapter.
// Pure TS: the clock is injectable (like the TTL cache) so eviction is testable
// and defaults to Date.now(). Records are keyed by *detail* id — a series folds
// to one entry pointing at the latest-watched episode, not one per episode.

import type { StorageAdapter } from "../adapters/storage";
import type { ContentId, MediaType } from "../types/ids";
import { withTimeout } from "../addon/timeout";
import { parseId } from "../metadata/parse-id";
import type { EpisodeRef } from "../types/meta";
import { isShowWatched, nextEpisode } from "./episodes";
import { createSavedStore } from "./saved";
import type { SavedTitle, SaveTarget } from "./saved";
import { createWatchedStore, lastWatchedAt } from "./watched";
import type { WatchedStoreDeps, WatchedTarget, WatchedTitle } from "./watched";

/** A continue-watching record. `id` is the detail id (show id for a series) used
 *  to open detail; `playableId` is the exact movie/episode to resume. That is
 *  the one last watched or, once that was finished, the next episode: then
 *  `positionSec` and `durationSec` are 0 (ADR-0026). */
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
  /** When an episode that isn't out yet comes out (epoch ms). Until then the
   *  entry is not listed. */
  availableAt?: number;
}

/** Whether an entry is a next episode that hasn't been started. */
export function isUpNext(entry: ProgressEntry): boolean {
  return entry.positionSec === 0;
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

/** A saved title, with how far along it is. */
export interface LibraryTitle extends SavedTitle {
  /** Watched episodes of a show; 1 for a watched movie. */
  watchedCount: number;
  /** 0..1 through the movie or episode that can be resumed, if any. */
  progress?: number;
  /** The id to open it with to resume: a resume point belongs to the id the
   *  title was played under, which may be its other one (ADR-0024). */
  resumeId?: ContentId;
  /** When any of it was last played or marked as watched (epoch ms). */
  lastWatchedAt?: number;
}

export interface Library {
  /**
   * Record progress for a playable item. A near-complete item (≥ 95%) is
   * added to the watch history and leaves continue-watching, where a show's
   * next unwatched episode takes its place (ADR-0026); trivially small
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
   *  them out of continue-watching; a show that was there moves on to its next
   *  unwatched episode. */
  setWatched(
    title: WatchedTarget,
    ids: readonly ContentId[],
    watched: boolean,
  ): Promise<void>;
  /** The watch history, one entry per title, most recent first. */
  listWatched(): Promise<WatchedTitle[]>;
  /** The given titles without the ones watched to the end (ADR-0027). A show
   *  whose episodes can't be listed soon enough stays in. */
  withoutWatched<T extends { id: ContentId; type: MediaType }>(
    titles: readonly T[],
  ): Promise<T[]>;
  /** Whether a title is in the library, whichever of its ids is given. */
  isSaved(id: ContentId, type: MediaType): Promise<boolean>;
  /** Add a title to the library or take it out. Its watch state stays. */
  setSaved(title: SaveTarget, saved: boolean): Promise<void>;
  /** The library, last added first. */
  listSaved(): Promise<LibraryTitle[]>;
}

export interface LibraryDeps {
  storage: StorageAdapter;
  /** Injectable clock (default Date.now) so eviction timing is testable. */
  now?: () => number;
  /** Files one title's history under one id (see watched.ts). */
  resolveTitleId?: WatchedStoreDeps["resolveTitleId"];
  /** The id a title is filed under if that is already known, without a lookup.
   *  For lists too long to look every title up. */
  knownTitleId?: WatchedStoreDeps["resolveTitleId"];
  /** A show's episodes, to move on to the next one. Without it, a show leaves
   *  continue-watching when an episode is finished. */
  listEpisodes?: (showId: ContentId) => Promise<readonly EpisodeRef[]>;
}

const KEY_PREFIX = "library/cw/";
/** At/above this watched fraction, the item counts as finished and is evicted. */
const COMPLETE_RATIO = 0.95;
/** Below this many seconds, progress is too small to be worth resuming. */
const MIN_POSITION_SEC = 15;
const MIN_DURATION_SEC = 60;

/** Whether a video is too short to be the title: a clip shown in its place
 *  ("still downloading"). Not when its duration is unknown (0). */
export function isStandInClip(durationSec: number): boolean {
  return durationSec > 0 && durationSec < MIN_DURATION_SEC;
}

/** How long showing a list may wait to look one of its titles up. */
const LOOKUP_WAIT_MS = 1000;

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
  type TitleRef = Pick<WatchedTarget, "id" | "type">;
  const filedId = (title: TitleRef) => watched.filedId(title, title.id);
  /** For reads. The lookup goes on, so a later read has the answer. */
  const filedIdSoon = (title: TitleRef) =>
    withTimeout(filedId(title), LOOKUP_WAIT_MS, "id lookup").catch(
      () => title.id,
    );
  const saved = createSavedStore({ storage, now, filedId, filedIdSoon });

  /** An entry by its own detail id, else by the show an episode id names. */
  async function find(id: ContentId): Promise<ProgressEntry | null> {
    return (
      (await storage.get<ProgressEntry>(keyOf(id))) ??
      (await storage.get<ProgressEntry>(keyOf(detailIdOf(id))))
    );
  }

  // The number of the last change to each entry. Finding the next episode can
  // take a while, and must not undo what happened to the entry meanwhile.
  const lastChange = new Map<string, number>();
  let changes = 0;
  function startChange(id: ContentId): number {
    lastChange.set(keyOf(id), ++changes);
    return changes;
  }

  function putEntry(entry: ProgressEntry): Promise<void> {
    startChange(entry.id);
    return storage.set(keyOf(entry.id), entry);
  }

  function deleteEntry(id: ContentId): Promise<void> {
    startChange(id);
    return storage.delete(keyOf(id));
  }

  /** Every entry, also those of episodes that aren't out yet. */
  async function listEntries(): Promise<ProgressEntry[]> {
    const keys = await storage.keys(KEY_PREFIX);
    const entries = await Promise.all(
      keys.map((key) => storage.get<ProgressEntry>(key)),
    );
    return entries.filter((entry): entry is ProgressEntry => entry !== null);
  }

  async function listContinueWatching(): Promise<ProgressEntry[]> {
    // An episode that just came out goes on top, like one just watched.
    const since = ({ updatedAt, availableAt = 0 }: ProgressEntry) =>
      Math.max(updatedAt, availableAt);
    return (await listEntries())
      .filter(({ availableAt = 0 }) => availableAt <= now())
      .sort((a, b) => since(b) - since(a));
  }

  /** Put a show's next unwatched episode in continue watching, unless its entry
   *  was changed after `change`. Call it once `finished` is in the history. */
  async function moveOn(
    title: WatchedTarget,
    finished: ContentId,
    change: number,
  ): Promise<void> {
    if (title.type !== "series" || deps.listEpisodes === undefined) return;
    const episodes = await deps.listEpisodes(title.id).catch(() => []);
    // After the lookup, so that it has what was marked meanwhile.
    const next = nextEpisode(episodes, finished, await watched.ids(title));
    if (next === null || lastChange.get(keyOf(title.id)) !== change) return;
    const releasedAt = Date.parse(next.released ?? "");
    await putEntry({
      id: title.id,
      playableId: next.id,
      type: title.type,
      positionSec: 0,
      durationSec: 0,
      updatedAt: now(),
      name: title.name,
      poster: title.poster,
      season: next.season,
      episode: next.episode,
      availableAt: releasedAt > now() ? releasedAt : undefined,
    });
  }

  /** Drop a show's next episode where it is listed under its other id: it is
   *  being watched under this one. */
  async function clearUpNextElsewhere(title: TitleRef): Promise<void> {
    const others = (await listEntries()).filter(
      (entry) =>
        entry.type === title.type && entry.id !== title.id && isUpNext(entry),
    );
    if (others.length === 0) return;
    const filed = await filedId(title);
    await Promise.all(
      others.map(async (entry) => {
        const change = lastChange.get(keyOf(entry.id));
        if ((await filedId(entry)) !== filed) return;
        if (lastChange.get(keyOf(entry.id)) === change) {
          await deleteEntry(entry.id);
        }
      }),
    );
  }

  /** Take watched items out of continue watching, also where the title was
   *  opened with its other id ("tmdb:1" and "tt1"). `entries` is the list from
   *  when they were watched: the id lookup can take a while, and an item started
   *  again meanwhile keeps its new entry. Returns what was taken out, each with
   *  the number of that change. */
  async function clearWatched(
    title: Pick<WatchedTarget, "id" | "type">,
    ids: readonly ContentId[],
    entries: readonly ProgressEntry[],
  ): Promise<{ entry: ProgressEntry; change: number }[]> {
    const filed = await Promise.all(
      ids.map((id) => watched.filedId(title, id)),
    );
    const cleared = await Promise.all(
      entries
        .filter((entry) => entry.type === title.type)
        .map(async (entry) => {
          if (!filed.includes(await watched.filedId(entry, entry.playableId))) {
            return [];
          }
          const current = await storage.get<ProgressEntry>(keyOf(entry.id));
          if (
            current?.updatedAt !== entry.updatedAt ||
            current.playableId !== entry.playableId
          ) {
            return [];
          }
          const change = startChange(entry.id);
          await storage.delete(keyOf(entry.id));
          return [{ entry, change }];
        }),
    );
    return cleared.flat();
  }

  async function isWatched(title: TitleRef): Promise<boolean> {
    if (title.type !== "series") return true; // it is in the history
    const [episodes, watchedIds] = await Promise.all([
      deps.listEpisodes?.(title.id) ?? [],
      watched.ids(title),
    ]);
    return isShowWatched(episodes, watchedIds, now());
  }

  async function withoutWatched<T extends TitleRef>(
    titles: readonly T[],
  ): Promise<T[]> {
    const history = new Set(
      (await watched.list()).map(({ id, type }) => `${type}/${id}`),
    );
    if (history.size === 0) return [...titles];
    const hidden = await Promise.all(
      titles.map(async (title) => {
        const { id, type } = title;
        const known = (await deps.knownTitleId?.(id, type)) ?? id;
        if (!history.has(`${type}/${known}`) && !history.has(`${type}/${id}`)) {
          return false;
        }
        // The lookup goes on, so the next list has the answer.
        return withTimeout(
          isWatched(title),
          LOOKUP_WAIT_MS,
          "episode lookup",
        ).catch(() => false);
      }),
    );
    return titles.filter((_, i) => !hidden[i]);
  }

  async function listSaved(): Promise<LibraryTitle[]> {
    const [titles, storedHistory, entries] = await Promise.all([
      saved.list(),
      watched.list(),
      listContinueWatching(),
    ]);
    const refOf = ({ id, type }: TitleRef) => `${type}/${id}`;
    // All at once, so that they wait for slow lookups together. Continue
    // watching goes by the id a title was opened with, which may be the other one.
    const [filedIds, historyIds, entryIds] = await Promise.all([
      Promise.all(titles.map(filedIdSoon)),
      Promise.all(titles.length > 0 ? storedHistory.map(filedIdSoon) : []),
      Promise.all(titles.length > 0 ? entries.map(filedIdSoon) : []),
    ]);
    // A title saved while its ids couldn't be matched is still stored under the
    // id it was opened with. Show it as the title it is, and file it properly.
    const byRef = new Map<string, SavedTitle>();
    const refs = new Map<string, string>(); // as stored → as filed
    titles.forEach((title, i) => {
      const id = filedIds[i]!;
      const ref = refOf({ id, type: title.type });
      refs.set(refOf(title), ref);
      if (!byRef.has(ref)) byRef.set(ref, { ...title, id });
      if (id !== title.id) {
        saved.refile(title, id).catch(() => undefined); // tried again next time
      }
    });
    // The same goes for the history. It has to be moved before a title is opened
    // by its new id, or its marks would seem to be gone.
    const strays = storedHistory.flatMap((title, i) => {
      const id = historyIds[i] ?? title.id;
      return id === title.id ? [] : [watched.refile(title, id)];
    });
    await Promise.allSettled(strays);
    const history = strays.length > 0 ? await watched.list() : storedHistory;
    const watchedByRef = new Map(history.map((title) => [refOf(title), title]));
    const progressByRef = new Map<string, ProgressEntry>();
    // The list has the latest first, which is the one to keep.
    entries.forEach((entry, i) => {
      const id = entryIds[i] ?? entry.id;
      const ref = refs.get(refOf(entry)) ?? refOf({ id, type: entry.type });
      if (!progressByRef.has(ref)) progressByRef.set(ref, entry);
    });
    return [...byRef].map(([ref, title]) => {
      const seen = watchedByRef.get(ref);
      const entry = progressByRef.get(ref);
      const last = Math.max(
        seen === undefined ? 0 : lastWatchedAt(seen),
        entry?.updatedAt ?? 0,
      );
      return {
        ...title,
        watchedCount: Object.keys(seen?.items ?? {}).length,
        progress:
          entry === undefined || isUpNext(entry)
            ? undefined
            : entry.durationSec > 0
              ? Math.min(1, entry.positionSec / entry.durationSec)
              : 0,
        resumeId: entry?.id,
        lastWatchedAt: last > 0 ? last : undefined,
      };
    });
  }

  return {
    async recordProgress(input: ProgressInput): Promise<void> {
      if (isStandInClip(input.durationSec)) return;
      const detailId = input.titleId ?? detailIdOf(input.id);
      const previous = await storage.get<ProgressEntry>(keyOf(detailId));

      // Finished → into the history, and on to the next episode.
      if (
        input.durationSec > 0 &&
        input.positionSec / input.durationSec >= COMPLETE_RATIO
      ) {
        const { type, name, poster } = input;
        const title = { id: detailId, type, name, poster };
        const change = startChange(detailId);
        // This runs again as the credits play. Once the show has moved on, its
        // entry stays in place until the next one is known.
        const hasMovedOn =
          previous !== null &&
          isUpNext(previous) &&
          previous.playableId !== input.id;
        const [entries] = await Promise.all([
          listEntries(),
          hasMovedOn ? undefined : storage.delete(keyOf(detailId)),
          watched.add(title, [input.id], true),
        ]);
        await moveOn(title, input.id, change);
        await clearWatched(
          title,
          [input.id],
          entries.filter(({ id }) => id !== detailId),
        );
        await clearUpNextElsewhere(title);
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
      await putEntry(entry);
      if (previous === null) await clearUpNextElsewhere(entry);
    },

    getEntry: find,

    listContinueWatching,

    async remove(id: ContentId): Promise<void> {
      const entry = await find(id);
      if (entry !== null) await deleteEntry(entry.id);
    },

    getWatchedIds: (titleId, type) => watched.ids({ id: titleId, type }),

    async setWatched(title, ids, isWatched): Promise<void> {
      if (!isWatched) {
        await watched.remove(title, ids);
        return;
      }
      // Marking a season keeps the dates of the episodes already watched.
      const [entries] = await Promise.all([
        listEntries(),
        watched.add(title, ids, false),
      ]);
      const cleared = await clearWatched(title, ids, entries);
      await Promise.all(
        cleared.map(({ entry, change }) =>
          moveOn(entry, entry.playableId, change),
        ),
      );
    },

    listWatched: () => watched.list(),
    withoutWatched,

    isSaved: (id, type) => saved.has({ id, type }),
    setSaved: (title, isSaved) =>
      isSaved ? saved.add(title) : saved.remove(title),
    listSaved,
  };
}
