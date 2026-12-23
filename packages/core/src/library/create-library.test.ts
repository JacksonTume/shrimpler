// SPDX-License-Identifier: AGPL-3.0-or-later
// Library tests: an in-memory StorageAdapter + an injected clock. Covers the
// record/evict/threshold rules, series episode→show folding, and the
// most-recent-first listing. Plain Node, no network (§2.2).

import { describe, expect, it, vi } from "vitest";
import type { StorageAdapter } from "../adapters/storage";
import type { EpisodeRef } from "../types/meta";
import { createLibrary, isUpNext } from "./create-library";
import type { ProgressInput } from "./create-library";

function memoryStorage(): StorageAdapter {
  const store = new Map<string, unknown>();
  return {
    get: <T>(key: string) =>
      Promise.resolve((store.get(key) as T | undefined) ?? null),
    set: <T>(key: string, value: T) => {
      store.set(key, JSON.parse(JSON.stringify(value)));
      return Promise.resolve();
    },
    delete: (key: string) => {
      store.delete(key);
      return Promise.resolve();
    },
    keys: (prefix = "") =>
      Promise.resolve([...store.keys()].filter((k) => k.startsWith(prefix))),
  };
}

/** A library whose clock returns successive integers, so updatedAt is testable. */
function libraryWithClock() {
  let tick = 0;
  const storage = memoryStorage();
  const library = createLibrary({ storage, now: () => ++tick });
  return { library, storage };
}

const episode = (
  id: string,
  over: Partial<ProgressInput> = {},
): ProgressInput => ({
  id,
  type: "series",
  positionSec: 300,
  durationSec: 3000,
  ...over,
});

const movie = (over: Partial<ProgressInput> = {}): ProgressInput => ({
  id: "tt1",
  type: "movie",
  positionSec: 600,
  durationSec: 6000,
  ...over,
});

describe("Library.recordProgress", () => {
  it("records progress and reads it back for a movie", async () => {
    const { library } = libraryWithClock();
    await library.recordProgress(movie({ name: "A Film", poster: "p.jpg" }));

    const entry = await library.getEntry("tt1");
    expect(entry).toMatchObject({
      id: "tt1",
      playableId: "tt1",
      type: "movie",
      positionSec: 600,
      durationSec: 6000,
      name: "A Film",
      poster: "p.jpg",
    });
  });

  it("ignores progress below the resume threshold (< 15s)", async () => {
    const { library } = libraryWithClock();
    await library.recordProgress(movie({ positionSec: 5 }));
    expect(await library.getEntry("tt1")).toBeNull();
  });

  it("evicts a near-complete item (≥ 95%) instead of storing it", async () => {
    const { library } = libraryWithClock();
    await library.recordProgress(movie({ positionSec: 600 }));
    expect(await library.getEntry("tt1")).not.toBeNull();

    await library.recordProgress(movie({ positionSec: 5800 })); // 96.7%
    expect(await library.getEntry("tt1")).toBeNull();
  });

  it("folds a series episode to one show entry pointing at the episode", async () => {
    const { library } = libraryWithClock();
    await library.recordProgress({
      id: "tt9:1:5",
      type: "series",
      positionSec: 300,
      durationSec: 3000,
      name: "A Show",
    });

    // The show entry is keyed by the show id, but carries the episode details.
    const entry = await library.getEntry("tt9:1:5");
    expect(entry).toMatchObject({
      id: "tt9",
      playableId: "tt9:1:5",
      season: 1,
      episode: 5,
    });
    // Looking up by the show id finds the same entry.
    expect(await library.getEntry("tt9")).toMatchObject({
      playableId: "tt9:1:5",
    });
  });

  it("updates the show entry to the latest-watched episode", async () => {
    const { library } = libraryWithClock();
    await library.recordProgress({
      id: "tt9:1:5",
      type: "series",
      positionSec: 300,
      durationSec: 3000,
    });
    await library.recordProgress({
      id: "tt9:1:6",
      type: "series",
      positionSec: 120,
      durationSec: 3000,
    });

    const list = await library.listContinueWatching();
    expect(list).toHaveLength(1); // one entry per show, not per episode
    expect(list[0]).toMatchObject({ playableId: "tt9:1:6", episode: 6 });
  });
});

describe("Library.listContinueWatching", () => {
  it("returns entries most-recently-updated first", async () => {
    const { library } = libraryWithClock();
    await library.recordProgress(movie({ id: "tt1" }));
    await library.recordProgress(movie({ id: "tt2" }));
    await library.recordProgress(movie({ id: "tt3" }));
    // Touch tt1 again so it becomes the most recent.
    await library.recordProgress(movie({ id: "tt1", positionSec: 700 }));

    const ids = (await library.listContinueWatching()).map((e) => e.id);
    expect(ids).toEqual(["tt1", "tt3", "tt2"]);
  });

  it("is empty on a fresh store", async () => {
    const { library } = libraryWithClock();
    expect(await library.listContinueWatching()).toEqual([]);
  });
});

describe("Library.remove", () => {
  it("drops an entry by playable or detail id", async () => {
    const { library } = libraryWithClock();
    await library.recordProgress({
      id: "tt9:2:3",
      type: "series",
      positionSec: 300,
      durationSec: 3000,
    });
    await library.remove("tt9:2:3"); // playable id → folds to show id
    expect(await library.getEntry("tt9")).toBeNull();
  });
});

describe("Library continue-watching for ids that aren't show:S:E", () => {
  it("files an episode under the title it was opened from", async () => {
    const { library } = libraryWithClock();
    await library.recordProgress(
      episode("kitsu:12:5", { titleId: "kitsu:12" }),
    );
    expect(await library.getEntry("kitsu:12")).toMatchObject({
      id: "kitsu:12",
      playableId: "kitsu:12:5",
    });
    await library.remove("kitsu:12");
    expect(await library.listContinueWatching()).toEqual([]);
  });
});

describe("Library watch history", () => {
  const show = { id: "tt9", type: "series", name: "A Show" };

  it("records a finished movie", async () => {
    const { library } = libraryWithClock();
    await library.recordProgress(movie({ name: "A Film", positionSec: 5800 }));
    expect(await library.getWatchedIds("tt1", "movie")).toEqual(["tt1"]);
    expect(await library.listWatched()).toEqual([
      { id: "tt1", type: "movie", name: "A Film", items: { tt1: 1 } },
    ]);
  });

  it("does not record an unfinished one, nor one of unknown length", async () => {
    const { library } = libraryWithClock();
    await library.recordProgress(movie());
    await library.recordProgress(movie({ durationSec: 0 }));
    expect(await library.listWatched()).toEqual([]);
  });

  it("ignores a short clip shown in place of the title", async () => {
    const { library } = libraryWithClock();
    await library.recordProgress(movie());
    await library.recordProgress(movie({ positionSec: 20, durationSec: 40 }));
    await library.recordProgress(movie({ positionSec: 40, durationSec: 40 }));
    expect(await library.listWatched()).toEqual([]);
    expect(await library.getEntry("tt1")).toMatchObject({ positionSec: 600 });
  });

  it("keeps a watched mark when the title is started again", async () => {
    const { library } = libraryWithClock();
    await library.recordProgress(movie({ positionSec: 5800 }));
    await library.recordProgress(movie({ positionSec: 600 }));
    expect(await library.getWatchedIds("tt1", "movie")).toEqual(["tt1"]);
    expect(await library.getEntry("tt1")).not.toBeNull();
  });

  it("collects a show's episodes in one entry, most recent title first", async () => {
    const { library } = libraryWithClock();
    await library.recordProgress(episode("tt9:1:1", { positionSec: 2900 }));
    await library.recordProgress(movie({ positionSec: 5800 }));
    await library.recordProgress(episode("tt9:1:2", { positionSec: 2900 }));
    const list = await library.listWatched();
    expect(list.map((t) => t.id)).toEqual(["tt9", "tt1"]);
    expect(list[0]!.items).toEqual({ "tt9:1:1": 1, "tt9:1:2": 3 });
  });

  it("marks a season without changing when its episodes were watched", async () => {
    const { library } = libraryWithClock();
    await library.recordProgress(episode("tt9:1:1", { positionSec: 2900 }));
    await library.setWatched(show, ["tt9:1:1", "tt9:1:2"], true);
    expect((await library.listWatched())[0]!.items).toEqual({
      "tt9:1:1": 1,
      "tt9:1:2": 2,
    });
  });

  it("takes only the marked episode out of continue watching", async () => {
    const { library } = libraryWithClock();
    await library.recordProgress(episode("tt9:1:2"));
    await library.setWatched(show, ["tt9:1:1"], true);
    expect(await library.getEntry("tt9")).not.toBeNull();
    await library.setWatched(show, ["tt9:1:2"], true);
    expect(await library.getEntry("tt9")).toBeNull();
  });

  it("drops a title once nothing in it is watched", async () => {
    const { library, storage } = libraryWithClock();
    await library.setWatched(show, ["tt9:1:1", "tt9:1:2"], true);
    await library.setWatched(show, ["tt9:1:1"], false);
    expect(await library.getWatchedIds("tt9", "series")).toEqual(["tt9:1:2"]);
    await library.setWatched(show, ["tt9:1:2"], false);
    expect(await storage.keys()).toEqual([]);
  });

  it("loses nothing when several changes are made at once", async () => {
    const { library } = libraryWithClock();
    await Promise.all(
      ["tt9:1:1", "tt9:1:2", "tt9:1:3"].map((id) =>
        library.setWatched(show, [id], true),
      ),
    );
    expect(await library.getWatchedIds("tt9", "series")).toHaveLength(3);
  });

  describe("with a title known by two ids", () => {
    const viaTmdb = { id: "tmdb:7", type: "series", name: "A Show" };

    function libraryWithIds() {
      const lookup = { online: true };
      const library = createLibrary({
        storage: memoryStorage(),
        now: () => 1,
        resolveTitleId: (id) =>
          !lookup.online
            ? Promise.reject(new Error("offline"))
            : Promise.resolve(id === "tmdb:7" ? "tt9" : id),
      });
      return { library, lookup };
    }

    it("shows the same marks whichever id it is opened with", async () => {
      const { library } = libraryWithIds();
      await library.setWatched(viaTmdb, ["tmdb:7:1:1"], true);
      await library.setWatched(show, ["tt9:1:2"], true);
      expect(await library.getWatchedIds("tt9", "series")).toEqual([
        "tt9:1:1",
        "tt9:1:2",
      ]);
      expect(await library.getWatchedIds("tmdb:7", "series")).toEqual([
        "tmdb:7:1:1",
        "tmdb:7:1:2",
        // For a "tmdb:" show whose episodes have IMDb ids.
        "tt9:1:1",
        "tt9:1:2",
      ]);
      expect(await library.listWatched()).toHaveLength(1);
    });

    it("clears continue watching filed under the other id", async () => {
      const { library } = libraryWithIds();
      await library.recordProgress(
        episode("tmdb:7:1:1", { titleId: "tmdb:7" }),
      );
      await library.setWatched(show, ["tt9:1:2"], true);
      expect(await library.listContinueWatching()).toHaveLength(1);
      await library.setWatched(show, ["tt9:1:1"], true);
      expect(await library.listContinueWatching()).toEqual([]);
    });

    it("clears it when the episode is finished under the other id", async () => {
      const { library } = libraryWithIds();
      await library.recordProgress(
        episode("tmdb:7:1:1", { titleId: "tmdb:7" }),
      );
      await library.recordProgress(
        episode("tt9:1:1", { titleId: "tt9", positionSec: 2900 }),
      );
      expect(await library.listContinueWatching()).toEqual([]);
    });

    it("keeps a new resume point made while the ids are looked up", async () => {
      let answer = (_id: string): void => {};
      const slow = new Promise<string>((resolve) => (answer = resolve));
      let tick = 0;
      const library = createLibrary({
        storage: memoryStorage(),
        now: () => ++tick,
        resolveTitleId: () => slow,
      });
      const first = episode("tmdb:7:1:1", { titleId: "tmdb:7" });
      await library.recordProgress(first);
      const finish = library.recordProgress({ ...first, positionSec: 2900 });
      await Promise.resolve();
      await library.recordProgress({ ...first, positionSec: 60 }); // again
      answer("tt9");
      await finish;
      expect(await library.getEntry("tmdb:7")).toMatchObject({
        positionSec: 60,
      });
    });

    it("lets other titles through while one is being looked up", async () => {
      let answer = (_id: string): void => {};
      const slow = new Promise<string>((resolve) => (answer = resolve));
      const library = createLibrary({
        storage: memoryStorage(),
        now: () => 1,
        resolveTitleId: (id) => (id === "tmdb:7" ? slow : Promise.resolve(id)),
      });
      const mark = library.setWatched(viaTmdb, ["tmdb:7:1:1"], true);
      const read = library.getWatchedIds("tmdb:7", "series");

      await library.setWatched({ id: "tt1", type: "movie" }, ["tt1"], true);
      expect((await library.listWatched()).map((t) => t.id)).toEqual(["tt1"]);

      answer("tt9");
      await mark;
      // Asked for after the mark, so it includes it.
      expect(await read).toEqual(["tmdb:7:1:1", "tt9:1:1"]);
    });

    it("keeps a movie and a show with the same TMDB number apart", async () => {
      const { library, lookup } = libraryWithIds();
      lookup.online = false;
      await library.setWatched(
        { id: "tmdb:7", type: "movie" },
        ["tmdb:7"],
        true,
      );
      lookup.online = true;
      await library.setWatched(viaTmdb, ["tmdb:7:1:1"], true);
      expect((await library.listWatched()).map((t) => t.type).sort()).toEqual([
        "movie",
        "series",
      ]);
    });

    it("joins up marks made while the ids could not be matched", async () => {
      const { library, lookup } = libraryWithIds();
      lookup.online = false;
      await library.setWatched(viaTmdb, ["tmdb:7:1:1"], true);
      expect(await library.getWatchedIds("tmdb:7", "series")).toEqual([
        "tmdb:7:1:1",
      ]);
      lookup.online = true;
      await library.setWatched(viaTmdb, ["tmdb:7:1:2"], true);
      const list = await library.listWatched();
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({
        id: "tt9",
        items: { "tt9:1:1": 1, "tt9:1:2": 1 },
      });
    });
  });
});

describe("Library moving on to the next episode", () => {
  const show = { id: "tt9", type: "series", name: "A Show" };
  const DAY = 24 * 60 * 60 * 1000;

  function ep(season: number, number: number, released?: string): EpisodeRef {
    return {
      id: `tt9:${season}:${number}`,
      season,
      episode: number,
      released,
    };
  }

  function showLibrary(
    listEpisodes: () => Promise<EpisodeRef[]> = () =>
      // Out of order, as add-ons may send them.
      Promise.resolve([ep(2, 1), ep(1, 2), ep(1, 1), ep(0, 1)]),
  ) {
    const clock = { now: Date.parse("2026-01-10") };
    const library = createLibrary({
      storage: memoryStorage(),
      now: () => clock.now,
      resolveTitleId: (id) => Promise.resolve(id === "tmdb:7" ? "tt9" : id),
      listEpisodes,
    });
    const finish = (id: string, titleId?: string) =>
      library.recordProgress(
        episode(id, { titleId, positionSec: 2900, name: "A Show" }),
      );
    const listed = async () =>
      (await library.listContinueWatching()).map((e) => e.playableId);
    return { library, clock, finish, listed };
  }

  it("lists the next episode, not started", async () => {
    const { library, finish } = showLibrary();
    await library.recordProgress(episode("tt9:1:1"));
    await finish("tt9:1:1");
    const [entry] = await library.listContinueWatching();
    expect(entry).toMatchObject({
      id: "tt9",
      playableId: "tt9:1:2",
      name: "A Show",
      season: 1,
      episode: 2,
      positionSec: 0,
    });
    expect(isUpNext(entry!)).toBe(true);
  });

  it("goes on to the next season and stops after the last episode", async () => {
    const { finish, listed } = showLibrary();
    await finish("tt9:1:2");
    expect(await listed()).toEqual(["tt9:2:1"]);
    await finish("tt9:2:1");
    expect(await listed()).toEqual([]);
  });

  it("does not go on from a special to the first season", async () => {
    const { finish, listed } = showLibrary();
    await finish("tt9:0:1");
    expect(await listed()).toEqual([]);
  });

  it("skips episodes that were already watched", async () => {
    const { library, finish, listed } = showLibrary();
    await library.setWatched(show, ["tt9:1:2"], true);
    await finish("tt9:1:1");
    expect(await listed()).toEqual(["tt9:2:1"]);
  });

  it("moves on by hand only where the show was already listed", async () => {
    const { library, finish, listed } = showLibrary();
    await library.setWatched(show, ["tt9:1:1"], true);
    expect(await listed()).toEqual([]);
    await finish("tt9:1:1");
    await library.setWatched(show, ["tt9:1:1", "tt9:1:2"], true);
    expect(await listed()).toEqual(["tt9:2:1"]);
  });

  it("holds back an episode until it is out, then lists it on top", async () => {
    const { library, clock, finish, listed } = showLibrary(() =>
      Promise.resolve([ep(1, 1), ep(1, 2, "2026-01-12")]),
    );
    await finish("tt9:1:1");
    expect(await listed()).toEqual([]);
    clock.now += DAY;
    await library.recordProgress(movie());
    clock.now += DAY;
    expect(await listed()).toEqual(["tt9:1:2", "tt1"]);
  });

  it("stays removed until another episode is finished", async () => {
    const { library, finish, listed } = showLibrary();
    await finish("tt9:1:1");
    await library.remove("tt9");
    expect(await listed()).toEqual([]);
    await finish("tt9:1:2");
    expect(await listed()).toEqual(["tt9:2:1"]);
  });

  it("keeps what happened while the episodes were looked up", async () => {
    let answer = (_episodes: EpisodeRef[]): void => {};
    const slow = new Promise<EpisodeRef[]>((resolve) => (answer = resolve));
    const { library, finish, listed } = showLibrary(() => slow);
    const finishing = finish("tt9:1:1");
    await library.getWatchedIds("tt9", "series");
    await library.recordProgress(episode("tt9:2:1"));
    answer([ep(1, 1), ep(1, 2), ep(2, 1)]);
    await finishing;
    expect(await listed()).toEqual(["tt9:2:1"]);
  });

  it("skips what was marked while the episodes were looked up", async () => {
    let answer = (_episodes: EpisodeRef[]): void => {};
    const slow = new Promise<EpisodeRef[]>((resolve) => (answer = resolve));
    const { library, finish, listed } = showLibrary(() => slow);
    const finishing = finish("tt9:1:1");
    await library.setWatched(show, ["tt9:1:2"], true);
    answer([ep(1, 1), ep(1, 2), ep(2, 1)]);
    await finishing;
    expect(await listed()).toEqual(["tt9:2:1"]);
  });

  it("keeps the next episode when finishing is reported again", async () => {
    let online = true;
    const { finish, listed } = showLibrary(() =>
      online
        ? Promise.resolve([ep(1, 1), ep(1, 2)])
        : Promise.reject(new Error("offline")),
    );
    await finish("tt9:1:1");
    online = false;
    await finish("tt9:1:1"); // the credits play on
    expect(await listed()).toEqual(["tt9:1:2"]);
  });

  it("drops the next episode listed under the other id when finishing", async () => {
    const { finish, listed } = showLibrary();
    await finish("tt9:1:1");
    await finish("tt9:2:1", "tmdb:7");
    expect(await listed()).toEqual([]);
  });

  it("just takes the show out when its episodes can't be found", async () => {
    const { finish, listed } = showLibrary(() =>
      Promise.reject(new Error("offline")),
    );
    await finish("tt9:1:1");
    expect(await listed()).toEqual([]);
  });

  it("lists a show once when it goes on under its other id", async () => {
    const { library, finish, listed } = showLibrary();
    await finish("tt9:1:1");
    await library.recordProgress(episode("tmdb:7:1:2", { titleId: "tmdb:7" }));
    expect(await listed()).toEqual(["tmdb:7:1:2"]);
  });

  it("gives a saved show no progress for an episode not started", async () => {
    const { library, finish } = showLibrary();
    await library.setSaved(show, true);
    await finish("tt9:1:1");
    const [title] = await library.listSaved();
    expect(title).toMatchObject({ resumeId: "tt9", watchedCount: 1 });
    expect(title!.progress).toBeUndefined();
  });
});

describe("Library.withoutWatched", () => {
  const show = { id: "tt9", type: "series" };
  const film = { id: "tt1", type: "movie" };
  const ep = (season: number, number: number, released?: string) => ({
    id: `tt9:${season}:${number}`,
    season,
    episode: number,
    released,
  });

  function watchedLibrary(
    listEpisodes: () => Promise<EpisodeRef[]> = () =>
      Promise.resolve([ep(0, 1), ep(1, 1), ep(1, 2), ep(1, 3, "2026-02-01")]),
  ) {
    const resolveTitleId = vi.fn((id: string) =>
      Promise.resolve(id === "tmdb:1" ? "tt1" : id),
    );
    const library = createLibrary({
      storage: memoryStorage(),
      now: () => Date.parse("2026-01-10"),
      resolveTitleId,
      knownTitleId: (id) => Promise.resolve(id === "tmdb:1" ? "tt1" : null),
      listEpisodes,
    });
    return { library, resolveTitleId };
  }

  it("leaves out watched movies and keeps the order", async () => {
    const { library } = watchedLibrary();
    await library.setWatched(film, ["tt1"], true);
    const titles = [
      { id: "tt2", type: "movie" },
      film,
      { id: "tt1", type: "series" },
    ];
    expect(await library.withoutWatched(titles)).toEqual([
      titles[0],
      titles[2],
    ]);
  });

  it("leaves out a show once all that is out was watched", async () => {
    const { library } = watchedLibrary();
    await library.setWatched(show, ["tt9:1:1"], true);
    expect(await library.withoutWatched([show])).toEqual([show]);
    await library.setWatched(show, ["tt9:1:2"], true);
    expect(await library.withoutWatched([show])).toEqual([]);
  });

  it("keeps a show whose episodes can't be found", async () => {
    for (const list of [
      () => Promise.resolve([]),
      () => Promise.reject(new Error("offline")),
    ]) {
      const { library } = watchedLibrary(list);
      await library.setWatched(show, ["tt9:1:1"], true);
      expect(await library.withoutWatched([show])).toEqual([show]);
    }
  });

  it("knows a title by its other id, without looking any up", async () => {
    const { library, resolveTitleId } = watchedLibrary();
    await library.setWatched(film, ["tt1"], true);
    resolveTitleId.mockClear();
    const other = { id: "tmdb:2", type: "movie" };
    expect(
      await library.withoutWatched([{ id: "tmdb:1", type: "movie" }, other]),
    ).toEqual([other]);
    expect(resolveTitleId).not.toHaveBeenCalled();
  });

  it("shows a show when its episodes take too long", async () => {
    const { library } = watchedLibrary(() => new Promise(() => {}));
    await library.setWatched(show, ["tt9:1:1"], true);
    expect(await library.withoutWatched([show])).toEqual([show]);
  });
});
