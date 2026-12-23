// SPDX-License-Identifier: AGPL-3.0-or-later
// Saved titles (ADR-0025) through the Library: adding, removing, watch state,
// and titles known by two ids.

import { describe, expect, it, vi } from "vitest";
import type { StorageAdapter } from "../adapters/storage";
import { createLibrary } from "./create-library";
import type { LibraryDeps } from "./create-library";

function memoryStorage(): StorageAdapter {
  const store = new Map<string, unknown>();
  return {
    get: <T>(key: string) =>
      Promise.resolve((store.get(key) as T | undefined) ?? null),
    set: (key, value) => Promise.resolve(void store.set(key, value)),
    delete: (key) => Promise.resolve(void store.delete(key)),
    keys: (prefix = "") =>
      Promise.resolve([...store.keys()].filter((k) => k.startsWith(prefix))),
  };
}

function setup(resolveTitleId?: LibraryDeps["resolveTitleId"]) {
  let tick = 0;
  return createLibrary({
    storage: memoryStorage(),
    now: () => ++tick,
    resolveTitleId,
  });
}

const film = { id: "tt1", type: "movie", name: "A Film", year: 2001 };
const show = { id: "tt9", type: "series", name: "A Show" };
const showViaTmdb = { ...show, id: "tmdb:7" };

describe("saved titles", () => {
  it("adds and removes, last added first", async () => {
    const library = setup();
    await library.setSaved(film, true);
    await library.setSaved(show, true);
    await library.setSaved(film, true); // again: keeps its date
    expect(await library.listSaved()).toMatchObject([
      { ...show, addedAt: 2, watchedCount: 0 },
      { ...film, addedAt: 1 },
    ]);
    expect(await library.isSaved("tt1", "movie")).toBe(true);
    expect(await library.isSaved("tt1", "series")).toBe(false);

    await library.setSaved(film, false);
    expect(await library.isSaved("tt1", "movie")).toBe(false);
    expect(await library.listSaved()).toHaveLength(1);
  });

  it("says how far along each title is", async () => {
    const library = setup();
    await library.setSaved(film, true); // 1
    await library.setSaved(show, true); // 2
    await library.setWatched(show, ["tt9:1:1", "tt9:1:2"], true); // 3
    await library.recordProgress({
      id: "tt9:1:3",
      titleId: "tt9",
      type: "series",
      positionSec: 300,
      durationSec: 3000,
    }); // 4
    const [first, second] = await library.listSaved();
    expect(first).toMatchObject({
      id: "tt9",
      watchedCount: 2,
      progress: 0.1,
      lastWatchedAt: 4,
    });
    expect(second).toMatchObject({ id: "tt1", watchedCount: 0 });
    expect(second!.progress).toBeUndefined();
    expect(second!.lastWatchedAt).toBeUndefined();
  });

  describe("with a title known by two ids", () => {
    const toImdb = (id: string) =>
      Promise.resolve(id === "tmdb:7" ? "tt9" : id);

    it("is one title whichever id it is opened with", async () => {
      const library = setup(toImdb);
      await library.setSaved(show, true);
      await library.setSaved(film, true);
      await library.setSaved(showViaTmdb, true);
      expect(await library.isSaved("tmdb:7", "series")).toBe(true);
      const list = await library.listSaved();
      expect(list.map(({ id, addedAt }) => [id, addedAt])).toEqual([
        ["tt1", 2],
        ["tt9", 1],
      ]);
      await library.setSaved(showViaTmdb, false);
      expect(await library.isSaved("tt9", "series")).toBe(false);
    });

    it("finds progress made under the other id", async () => {
      const library = setup(toImdb);
      await library.setSaved(show, true);
      await library.recordProgress({
        id: "tmdb:7:1:1",
        titleId: "tmdb:7",
        type: "series",
        positionSec: 1500,
        durationSec: 3000,
      });
      expect(await library.listSaved()).toMatchObject([
        { id: "tt9", progress: 0.5, resumeId: "tmdb:7" },
      ]);
    });

    it("is in the library before the ids are matched", async () => {
      let answer = (_id: string): void => {};
      const slow = new Promise<string>((resolve) => (answer = resolve));
      const library = setup(() => slow);
      const add = library.setSaved(showViaTmdb, true);
      expect(await library.listSaved()).toMatchObject([{ id: "tmdb:7" }]);
      expect(await library.isSaved("tmdb:7", "series")).toBe(true);
      answer("tt9");
      await add;
      expect(await library.listSaved()).toMatchObject([
        { id: "tt9", name: "A Show" },
      ]);
    });

    it("ends as asked when changed back and forth meanwhile", async () => {
      let answer = (_id: string): void => {};
      const slow = new Promise<string>((resolve) => (answer = resolve));
      const library = setup((id) =>
        id === "tmdb:7" ? slow : Promise.resolve(id),
      );
      const changes = [true, false, true, false].map((saved) =>
        library.setSaved(showViaTmdb, saved),
      );
      await library.setSaved(show, true); // the same show, by its other id
      changes.push(library.setSaved(showViaTmdb, false));
      answer("tt9");
      await Promise.all(changes);
      expect(await library.listSaved()).toEqual([]);

      await Promise.all([
        library.setSaved(showViaTmdb, false),
        library.setSaved(showViaTmdb, true),
      ]);
      expect(await library.listSaved()).toHaveLength(1);
    });

    it.each([
      [[true, false, true], 1],
      [[true, false], 0],
      [[false, true, false, true], 1],
    ])("ends as asked after %j during one lookup", async (steps, count) => {
      let answer = (_id: string): void => {};
      const slow = new Promise<string>((resolve) => (answer = resolve));
      const library = setup(() => slow);
      const changes = steps.map((saved) =>
        library.setSaved(showViaTmdb, saved),
      );
      answer("tt9");
      await Promise.all(changes);
      expect(await library.listSaved()).toHaveLength(count);
      expect(await library.isSaved("tmdb:7", "series")).toBe(count === 1);
    });

    it.each([true, false])(
      "lets a later change by the other id win (saved: %s)",
      async (last) => {
        let answer = (_id: string): void => {};
        const slow = new Promise<string>((resolve) => (answer = resolve));
        const library = setup((id) =>
          id === "tmdb:7" ? slow : Promise.resolve(id),
        );
        const first = library.setSaved(showViaTmdb, !last);
        await library.setSaved(show, last);
        answer("tt9");
        await first;
        expect(await library.listSaved()).toHaveLength(last ? 1 : 0);
      },
    );

    it("keeps marks made while the ids couldn't be matched", async () => {
      const lookup = { online: false };
      const library = setup((id) =>
        Promise.resolve(!lookup.online ? null : id.replace(/^tmdb:7/, "tt9")),
      );
      await library.setSaved(showViaTmdb, true);
      await library.setWatched(showViaTmdb, ["tmdb:7:1:1"], true);
      expect(await library.listSaved()).toMatchObject([
        { id: "tmdb:7", watchedCount: 1 },
      ]);
      lookup.online = true;
      expect(await library.listSaved()).toMatchObject([
        { id: "tt9", watchedCount: 1 },
      ]);
      expect(await library.getWatchedIds("tt9", "series")).toEqual(["tt9:1:1"]);
    });

    it("doesn't wait long for a lookup that isn't answered", async () => {
      vi.useFakeTimers();
      try {
        const library = setup((id) =>
          id.startsWith("tmdb:") ? new Promise(() => {}) : Promise.resolve(id),
        );
        await library.setSaved(film, true);
        await library.recordProgress({
          id: "tmdb:8",
          type: "movie",
          positionSec: 300,
          durationSec: 3000,
        });
        const list = library.listSaved();
        const isSaved = library.isSaved("tmdb:7", "series");
        await vi.advanceTimersByTimeAsync(1000);
        expect(await list).toMatchObject([{ id: "tt1" }]);
        expect(await isSaved).toBe(false);
      } finally {
        vi.useRealTimers();
      }
    });

    it("joins up a title saved while the ids couldn't be matched", async () => {
      const lookup = { online: false };
      const library = setup((id) =>
        lookup.online ? toImdb(id) : Promise.reject(new Error("offline")),
      );
      await library.setSaved(showViaTmdb, true); // 1
      await library.setSaved(show, true); // 2: the same show
      await library.setWatched(show, ["tt9:1:1"], true);
      expect(await library.listSaved()).toHaveLength(2);
      lookup.online = true;
      expect(await library.listSaved()).toMatchObject([
        { id: "tt9", watchedCount: 1 },
      ]);
      // Filed under its IMDb id by now, so it is found by that too.
      expect(await library.listSaved()).toMatchObject([
        { id: "tt9", addedAt: 1 },
      ]);
      expect(await library.isSaved("tt9", "series")).toBe(true);
    });

    it("keeps the id at hand when the ids can't be matched", async () => {
      const library = setup(() => Promise.reject(new Error("offline")));
      await library.setSaved(showViaTmdb, true);
      expect(await library.listSaved()).toMatchObject([{ id: "tmdb:7" }]);
    });
  });
});
