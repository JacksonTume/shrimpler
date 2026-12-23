// SPDX-License-Identifier: AGPL-3.0-or-later
// Watch history (ADR-0024): which movies and episodes were finished, and when.
// One record per title, so opening a show reads one key however long it is.
// A title found through a metadata provider ("tmdb:1") and through an addon
// ("tt1") is the same title: `resolveTitleId` maps both to one record.

import type { StorageAdapter } from "../adapters/storage";
import type { ContentId, MediaType } from "../types/ids";
import { createQueue } from "./queue";

/** The title being marked: a movie, or the show an episode belongs to. */
export interface WatchedTarget {
  id: ContentId;
  type: MediaType;
  /** Display snapshot for the history list. */
  name?: string;
  poster?: string;
}

/** One title in the watch history. */
export interface WatchedTitle extends WatchedTarget {
  /** When each movie/episode was last finished or marked (epoch ms), by id. */
  items: Record<ContentId, number>;
}

export interface WatchedStoreDeps {
  storage: StorageAdapter;
  now: () => number;
  /** The id a title is filed under, or null when it can't be told right now. */
  resolveTitleId?: (
    id: ContentId,
    type: MediaType,
  ) => Promise<ContentId | null>;
}

export interface WatchedStore {
  /** Watched movie/episode ids of a title. When the title has two ids, each
   *  item is listed under both: a "tmdb:1" show can have "tt1:2:3" episodes. */
  ids(title: Pick<WatchedTarget, "id" | "type">): Promise<ContentId[]>;
  /** Mark as watched. `restamp` moves already-watched items to now. */
  add(
    title: WatchedTarget,
    ids: readonly ContentId[],
    restamp: boolean,
  ): Promise<void>;
  remove(
    title: Pick<WatchedTarget, "id" | "type">,
    ids: readonly ContentId[],
  ): Promise<void>;
  /** The id an item is filed under, to compare items of titles that may have
   *  been opened with different ids. */
  filedId(
    title: Pick<WatchedTarget, "id" | "type">,
    item: ContentId,
  ): Promise<ContentId>;
  /** Move what is stored under the id at hand to the id it is filed under. */
  refile(
    title: Pick<WatchedTarget, "id" | "type">,
    filed: ContentId,
  ): Promise<void>;
  /** Every title with something watched, most recent first. */
  list(): Promise<WatchedTitle[]>;
}

const KEY_PREFIX = "library/watched/";

/** When a title was last watched (epoch ms). */
export function lastWatchedAt(title: Pick<WatchedTitle, "items">): number {
  return Math.max(0, ...Object.values(title.items));
}

/** Move an id from one title id to another: "tmdb:1:2:3" → "tt1:2:3". */
function rebase(id: ContentId, from: ContentId, to: ContentId): ContentId {
  if (id === from) return to;
  return id.startsWith(`${from}:`) ? to + id.slice(from.length) : id;
}

export function createWatchedStore(deps: WatchedStoreDeps): WatchedStore {
  const { storage, now, resolveTitleId } = deps;
  // The type is part of the key: "tmdb:1" is both a movie and a show.
  const keyOf = (id: ContentId, type: MediaType): string =>
    `${KEY_PREFIX}${type}/${id}`;

  // Lookups under way, by type and id. Sharing one keeps the changes and reads
  // of a title in the order they were asked for: they all wait for the same
  // answer, then join the queue below in turn.
  const lookups = new Map<string, Promise<ContentId>>();

  function resolve({
    id,
    type,
  }: Pick<WatchedTarget, "id" | "type">): Promise<ContentId> {
    if (resolveTitleId === undefined) return Promise.resolve(id);
    const key = `${type}/${id}`;
    let lookup = lookups.get(key);
    if (lookup === undefined) {
      lookup = resolveTitleId(id, type)
        .catch(() => null)
        .then((resolved) => {
          lookups.delete(key);
          return resolved ?? id;
        });
      lookups.set(key, lookup);
    }
    return lookup;
  }

  // Each change reads a record and writes it back, so they run one at a time.
  // Reads join the queue: a screen opened right after the player closes sees
  // what the player just wrote. The id lookup may use the network, so it comes
  // before the queue: a slow one holds up its own title only.
  // The full list doesn't wait for a title still being looked up.
  const enqueue = createQueue();

  async function enqueueFor<T>(
    title: Pick<WatchedTarget, "id" | "type">,
    task: (id: ContentId) => Promise<T>,
  ): Promise<T> {
    const id = await resolve(title);
    return enqueue(() => task(id));
  }

  /** The title's record, plus whatever was filed under its other id while the
   *  mapping between the two was unavailable. */
  async function load(
    title: Pick<WatchedTarget, "id" | "type">,
    id: ContentId,
  ) {
    const record = await storage.get<WatchedTitle>(keyOf(id, title.type));
    const stray =
      id === title.id
        ? null
        : await storage.get<WatchedTitle>(keyOf(title.id, title.type));
    const items: Record<ContentId, number> = { ...record?.items };
    for (const [item, at] of Object.entries(stray?.items ?? {})) {
      const key = rebase(item, title.id, id);
      items[key] = Math.max(items[key] ?? 0, at);
    }
    return { items, saved: record ?? stray };
  }

  async function save(title: WatchedTitle, usedId: ContentId): Promise<void> {
    if (Object.keys(title.items).length > 0) {
      await storage.set(keyOf(title.id, title.type), title);
    } else {
      await storage.delete(keyOf(title.id, title.type));
    }
    if (usedId !== title.id) {
      await storage.delete(keyOf(usedId, title.type));
    }
  }

  return {
    ids: (title) =>
      enqueueFor(title, async (id) => {
        const { items } = await load(title, id);
        const filed = Object.keys(items);
        const asOpened = filed.map((item) => rebase(item, id, title.id));
        return [...new Set([...asOpened, ...filed])];
      }),

    add: (title, ids, restamp) =>
      enqueueFor(title, async (id) => {
        const { items, saved } = await load(title, id);
        const at = now();
        for (const item of ids) {
          const key = rebase(item, title.id, id);
          if (restamp || items[key] === undefined) items[key] = at;
        }
        await save(
          {
            id,
            type: title.type,
            name: title.name ?? saved?.name,
            poster: title.poster ?? saved?.poster,
            items,
          },
          title.id,
        );
      }),

    remove: (title, ids) =>
      enqueueFor(title, async (id) => {
        const { items, saved } = await load(title, id);
        if (saved === null) return;
        for (const item of ids) delete items[rebase(item, title.id, id)];
        await save({ ...saved, id, items }, title.id);
      }),

    filedId: async (title, item) =>
      rebase(item, title.id, await resolve(title)),

    refile: (title, filed) =>
      enqueue(async () => {
        const { items, saved } = await load(title, filed);
        if (saved !== null) {
          await save({ ...saved, id: filed, items }, title.id);
        }
      }),

    list: () =>
      enqueue(async () => {
        const keys = await storage.keys(KEY_PREFIX);
        const titles = await Promise.all(
          keys.map((key) => storage.get<WatchedTitle>(key)),
        );
        return titles
          .filter((title): title is WatchedTitle => title !== null)
          .sort((a, b) => lastWatchedAt(b) - lastWatchedAt(a));
      }),
  };
}
