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

/** A backup file with these records. */
const fileWith = (data: Record<string, unknown>) =>
  createBackup(memoryStorage(data).storage, 0);

describe("backup", () => {
  it("brings everything but caches to another device", async () => {
    const from = memoryStorage({ ...MINE, "cache/meta/x": 1, other: 2 });
    const text = await createBackup(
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
    [
      "a title under the wrong key",
      "library/saved/movie/tt3",
      MINE["library/saved/movie/tt2"],
    ],
    [
      "a name that isn't text",
      "library/saved/movie/tt2",
      { ...MINE["library/saved/movie/tt2"], name: {} },
    ],
    ["a key that isn't text", "settings:tmdbApiKey", {}],
  ])("refuses %s", async (_what, key, value) => {
    const text = await fileWith({ [key]: value });
    expect(reasonOf(() => parseBackup(text))).toBe("invalid");
  });

  it("leaves out records it doesn't know", async () => {
    const text = (await fileWith({ "player:volume": 1 })).replace(
      "player:volume",
      "unknown",
    );
    expect(parseBackup(text).data).toEqual({});
  });

  it("puts everything back when there is no room", async () => {
    const mine = { "settings:hideWatched": true, "player:volume": 1 };
    const { storage, all } = memoryStorage(mine, 3);
    const backup = parseBackup(await fileWith(MINE));
    await expect(restoreBackup(storage, backup)).rejects.toMatchObject({
      reason: "not-stored",
    });
    expect(all()).toEqual(mine);
  });
});
