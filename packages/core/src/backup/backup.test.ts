// SPDX-License-Identifier: AGPL-3.0-or-later
// Backup files: what goes in, what is refused, and that a restore either
// replaces everything or changes nothing.

import { describe, expect, it } from "vitest";
import type { StorageAdapter } from "../adapters/storage";
import {
  BackupError,
  createBackup,
  parseBackup,
  restoreBackup,
  summarizeBackup,
} from "./backup";

/** `room` is how many records fit. */
function memoryStorage(seed: Record<string, unknown> = {}, room = Infinity) {
  const store = new Map(Object.entries(seed));
  const storage: StorageAdapter = {
    get: <T>(key: string) =>
      Promise.resolve((store.get(key) as T | undefined) ?? null),
    set: (key, value) => {
      // Throws at once, as localStorage does.
      if (!store.has(key) && store.size >= room) throw new Error("full");
      store.set(key, value);
      return Promise.resolve();
    },
    delete: (key) => {
      store.delete(key);
      return Promise.resolve();
    },
    keys: (prefix = "") =>
      Promise.resolve([...store.keys()].filter((k) => k.startsWith(prefix))),
  };
  return { storage, all: () => Object.fromEntries(store) };
}

const ADDON = {
  manifestUrl: "https://addon.example/manifest.json",
  manifest: {
    id: "a",
    name: "A",
    version: "1",
    resources: ["meta"],
    types: ["movie"],
    catalogs: [],
  },
  enabled: true,
  addedAt: 1,
};
const MINE = {
  "addons/installed": [ADDON],
  "library/cw/tt9": {
    id: "tt9",
    playableId: "tt9:1:2",
    type: "series",
    positionSec: 0,
    durationSec: 0,
    updatedAt: 1,
  },
  "library/watched/movie/tt1": { id: "tt1", type: "movie", items: { tt1: 1 } },
  "library/saved/movie/tt2": { id: "tt2", type: "movie", addedAt: 1 },
  "settings:tmdbApiKey": "key",
  "settings:hideWatched": true,
  "player:volume": { volume: 1, muted: false },
};

const reasonOf = (run: () => unknown): string | undefined => {
  try {
    run();
  } catch (error) {
    return error instanceof BackupError ? error.reason : String(error);
  }
  return undefined;
};

/** A backup file with these records, whatever is in them. */
const fileWith = (data: Record<string, unknown>) =>
  JSON.stringify({
    format: "shrimpler-backup",
    version: 1,
    createdAt: "2026-01-10T12:00:00Z",
    data,
  });

describe("backup", () => {
  it("brings everything but caches to another device", async () => {
    const from = memoryStorage({ ...MINE, "cache/meta/x": 1, other: 2 });
    const { text } = await createBackup(
      from.storage,
      Date.parse("2026-01-10T12:00:00Z"),
    );
    const backup = parseBackup(text);
    expect(summarizeBackup(backup)).toEqual({
      createdAt: Date.parse("2026-01-10T12:00:00Z"),
      addons: 1,
      saved: 1,
      watched: 1,
    });

    const to = memoryStorage({
      "library/saved/movie/tt5": { id: "tt5", type: "movie", addedAt: 1 },
      "cache/meta/y": 1,
      other: 3,
    });
    await restoreBackup(to.storage, backup);
    expect(to.all()).toEqual({ ...MINE, other: 3 });
  });

  it("refuses a file that isn't a backup, or from a newer version", () => {
    expect(reasonOf(() => parseBackup("nonsense"))).toBe("invalid");
    expect(reasonOf(() => parseBackup("[]"))).toBe("invalid");
    expect(reasonOf(() => parseBackup('{"version":1,"data":{}}'))).toBe(
      "invalid",
    );
    expect(
      reasonOf(() => parseBackup('{"format":"shrimpler-backup","version":2}')),
    ).toBe("too-new");
  });

  it.each([
    ["an add-on without a manifest", "addons/installed", [{ enabled: true }]],
    ["add-ons that aren't a list", "addons/installed", {}],
    ["a key that isn't text", "settings:tmdbApiKey", {}],
  ])("refuses %s, and to make such a file", async (_what, key, value) => {
    const text = fileWith({ [key]: value });
    expect(reasonOf(() => parseBackup(text))).toBe("invalid");
    const { storage } = memoryStorage({ [key]: value });
    await expect(createBackup(storage)).rejects.toMatchObject({
      reason: "invalid",
    });
  });

  it("keeps titles with odd details from an add-on", async () => {
    const odd = { name: {}, poster: null };
    const { storage } = memoryStorage({
      "library/cw/tt9": {
        ...MINE["library/cw/tt9"],
        ...odd,
        season: "1",
        episode: "x",
        durationSec: null, // how JSON stores NaN and Infinity
      },
      "library/watched/movie/tt1": {
        ...MINE["library/watched/movie/tt1"],
        ...odd,
      },
      "library/saved/movie/tt2": {
        ...MINE["library/saved/movie/tt2"],
        ...odd,
        year: null,
      },
    });
    const { text } = await createBackup(storage);
    expect(parseBackup(text).data).toEqual({
      "library/cw/tt9": { ...MINE["library/cw/tt9"], season: 1 },
      "library/watched/movie/tt1": MINE["library/watched/movie/tt1"],
      "library/saved/movie/tt2": MINE["library/saved/movie/tt2"],
    });
  });

  it("saves the rest when a title can't be used, but refuses it in a file", async () => {
    const broken = {
      "library/saved/movie/tt3": MINE["library/saved/movie/tt2"],
      "library/cw/tt8": { ...MINE["library/cw/tt9"], id: "tt8", playableId: 1 },
    };
    const { storage } = memoryStorage({
      ...MINE,
      ...broken,
      "library/watched/series/tt8": {}, // the same title again
    });
    const { text, leftOut } = await createBackup(storage);
    expect(parseBackup(text).data).toEqual(MINE);
    expect(leftOut).toBe(2);
    for (const [key, value] of Object.entries(broken)) {
      expect(reasonOf(() => parseBackup(fileWith({ [key]: value })))).toBe(
        "invalid",
      );
    }
  });

  it("restores an add-on as if it was just added", () => {
    const manifest = { ...ADDON.manifest, resources: [null, "meta"] };
    const text = fileWith({ "addons/installed": [{ ...ADDON, manifest }] });
    expect(parseBackup(text).data["addons/installed"]).toEqual([ADDON]);
  });

  it("leaves out records it doesn't know", () => {
    expect(parseBackup(fileWith({ unknown: 1 })).data).toEqual({});
  });

  it("puts everything back when there is no room", async () => {
    const mine = { "settings:hideWatched": true, "player:volume": 1 };
    const { storage, all } = memoryStorage(mine, 3);
    const backup = parseBackup(fileWith(MINE));
    await expect(restoreBackup(storage, backup)).rejects.toMatchObject({
      reason: "not-stored",
    });
    expect(all()).toEqual(mine);
  });
});
