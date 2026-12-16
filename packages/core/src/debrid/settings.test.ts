// SPDX-License-Identifier: AGPL-3.0-or-later
// Debrid settings: reading/writing the provider-neutral setting, migrating the
// legacy Real-Debrid token, and building the matching provider.

import { describe, expect, it } from "vitest";
import type { HttpAdapter } from "../adapters/http";
import type { StorageAdapter } from "../adapters/storage";
import { RealDebridProvider } from "./real-debrid";
import {
  DEBRID_SETTINGS_STORAGE_KEY,
  LEGACY_REAL_DEBRID_TOKEN_STORAGE_KEY,
  createDebridProvider,
  loadDebridSettings,
  saveDebridSettings,
} from "./settings";
import { TorBoxProvider } from "./torbox";

function memoryStorage(initial: Record<string, unknown> = {}) {
  const data = new Map<string, unknown>(Object.entries(initial));
  const storage: StorageAdapter = {
    get: <T>(key: string) =>
      Promise.resolve((data.has(key) ? data.get(key) : null) as T | null),
    set: (key, value) => {
      data.set(key, value);
      return Promise.resolve();
    },
    delete: (key) => {
      data.delete(key);
      return Promise.resolve();
    },
    keys: () => Promise.resolve([...data.keys()]),
  };
  return { storage, data };
}

const http = {} as HttpAdapter;

describe("loadDebridSettings", () => {
  it("returns null when nothing is stored", async () => {
    const { storage } = memoryStorage();
    expect(await loadDebridSettings(storage)).toBeNull();
  });

  it("reads a stored setting", async () => {
    const { storage } = memoryStorage({
      [DEBRID_SETTINGS_STORAGE_KEY]: { provider: "torbox", token: "k" },
    });
    expect(await loadDebridSettings(storage)).toEqual({
      provider: "torbox",
      token: "k",
    });
  });

  it("migrates a legacy Real-Debrid token and removes the old key", async () => {
    const { storage, data } = memoryStorage({
      [LEGACY_REAL_DEBRID_TOKEN_STORAGE_KEY]: " rd ",
    });

    expect(await loadDebridSettings(storage)).toEqual({
      provider: "real-debrid",
      token: "rd",
    });
    expect(data.get(DEBRID_SETTINGS_STORAGE_KEY)).toEqual({
      provider: "real-debrid",
      token: "rd",
    });
    expect(data.has(LEGACY_REAL_DEBRID_TOKEN_STORAGE_KEY)).toBe(false);
  });

  it("ignores an unknown provider or blank token", async () => {
    const { storage } = memoryStorage({
      [DEBRID_SETTINGS_STORAGE_KEY]: { provider: "nope", token: "k" },
    });
    expect(await loadDebridSettings(storage)).toBeNull();
    await saveDebridSettings(storage, { provider: "torbox", token: "  " });
    expect(await loadDebridSettings(storage)).toBeNull();
  });

  it("uses the fallback only when nothing is stored, without saving it", async () => {
    const { storage, data } = memoryStorage();
    expect(
      await loadDebridSettings(storage, { provider: "torbox", token: "env" }),
    ).toEqual({ provider: "torbox", token: "env" });
    expect(data.size).toBe(0);
  });
});

describe("saveDebridSettings", () => {
  it("stores a trimmed setting and clears with null", async () => {
    const { storage, data } = memoryStorage({
      [LEGACY_REAL_DEBRID_TOKEN_STORAGE_KEY]: "old",
    });
    await saveDebridSettings(storage, { provider: "torbox", token: " k " });
    expect(data.get(DEBRID_SETTINGS_STORAGE_KEY)).toEqual({
      provider: "torbox",
      token: "k",
    });
    expect(data.has(LEGACY_REAL_DEBRID_TOKEN_STORAGE_KEY)).toBe(false);

    await saveDebridSettings(storage, null);
    expect(data.has(DEBRID_SETTINGS_STORAGE_KEY)).toBe(false);
  });
});

describe("createDebridProvider", () => {
  it("builds the provider for each id, or none", () => {
    expect(createDebridProvider(null, http)).toBeUndefined();
    expect(
      createDebridProvider({ provider: "real-debrid", token: "t" }, http),
    ).toBeInstanceOf(RealDebridProvider);
    expect(
      createDebridProvider({ provider: "torbox", token: "t" }, http),
    ).toBeInstanceOf(TorBoxProvider);
  });
});
