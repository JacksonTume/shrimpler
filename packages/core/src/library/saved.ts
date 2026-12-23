// SPDX-License-Identifier: AGPL-3.0-or-later
// The titles someone saved to their library (ADR-0025), one record each. Like
// the watch history (watched.ts), a title is filed under one id however it was
// opened. Matching the ids may use the network, so a title is stored under the
// id at hand first and moved afterwards: it is in the library at once.

import type { StorageAdapter } from "../adapters/storage";
import type { ContentId, MediaType } from "../types/ids";
import { createQueue } from "./queue";

type TitleRef = { id: ContentId; type: MediaType };

/** The title being saved, with a display snapshot for the library screen. */
export interface SaveTarget extends TitleRef {
  name?: string;
  poster?: string;
  /** Year of (first) release, to sort by. */
  year?: number;
}

export interface SavedTitle extends SaveTarget {
  addedAt: number; // epoch ms
}

export interface SavedStoreDeps {
  storage: StorageAdapter;
  now: () => number;
  /** The id a title is filed under; its own id when that can't be told. */
  filedId: (title: TitleRef) => Promise<ContentId>;
}

export interface SavedStore {
  has(title: TitleRef): Promise<boolean>;
  /** Saving a title again keeps the date it was first added. */
  add(title: SaveTarget): Promise<void>;
  remove(title: TitleRef): Promise<void>;
  /** Every saved title, last added first. */
  list(): Promise<SavedTitle[]>;
}

const KEY_PREFIX = "library/saved/";

export function createSavedStore(deps: SavedStoreDeps): SavedStore {
  const { storage, now, filedId } = deps;
  const enqueue = createQueue();
  // The type is part of the key: "tmdb:1" is both a movie and a show.
  const keyOf = (id: ContentId, type: MediaType): string =>
    `${KEY_PREFIX}${type}/${id}`;
  const read = (id: ContentId, type: MediaType): Promise<SavedTitle | null> =>
    storage.get<SavedTitle>(keyOf(id, type));

  return {
    async has({ id, type }) {
      if ((await enqueue(() => read(id, type))) !== null) return true;
      const filed = await filedId({ id, type });
      return filed !== id && (await enqueue(() => read(filed, type))) !== null;
    },

    async add({ id, type, name, poster, year }) {
      await enqueue(async () => {
        const addedAt = (await read(id, type))?.addedAt ?? now();
        const title: SavedTitle = { id, type, name, poster, year, addedAt };
        await storage.set(keyOf(id, type), title);
      });
      const filed = await filedId({ id, type });
      if (filed === id) return;
      await enqueue(async () => {
        const title = await read(id, type);
        if (title === null) return; // removed again meanwhile
        const before = await read(filed, type);
        await storage.set(keyOf(filed, type), {
          ...title,
          id: filed,
          addedAt: Math.min(title.addedAt, before?.addedAt ?? Infinity),
        });
        await storage.delete(keyOf(id, type));
      });
    },

    async remove({ id, type }) {
      await enqueue(() => storage.delete(keyOf(id, type)));
      const filed = await filedId({ id, type });
      if (filed !== id) {
        await enqueue(() => storage.delete(keyOf(filed, type)));
      }
    },

    list: () =>
      enqueue(async () => {
        const keys = await storage.keys(KEY_PREFIX);
        const titles = await Promise.all(
          keys.map((key) => storage.get<SavedTitle>(key)),
        );
        return titles
          .filter((title): title is SavedTitle => title !== null)
          .sort((a, b) => b.addedAt - a.addedAt);
      }),
  };
}
