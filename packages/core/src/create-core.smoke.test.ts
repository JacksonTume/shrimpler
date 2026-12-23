// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §2.2 litmus test: the entire core must run in plain Node with no UI.
// The adapters built here are test fixtures — real implementations live in shells.

import { describe, expect, it } from "vitest";
import { createCore } from "./create-core";
import type { HttpAdapter, HttpResponse } from "./adapters/http";
import type { StorageAdapter } from "./adapters/storage";

function createMemoryStorage(): StorageAdapter {
  const store = new Map<string, unknown>();
  return {
    get: <T>(key: string) =>
      Promise.resolve((store.get(key) as T | undefined) ?? null),
    set: <T>(key: string, value: T) => {
      store.set(key, value);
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

function createStubHttp(): HttpAdapter {
  const response: HttpResponse = {
    status: 200,
    ok: true,
    text: () => Promise.resolve(""),
    json: <T>() => Promise.resolve(null as T),
  };
  return {
    get: () => Promise.resolve(response),
    post: () => Promise.resolve(response),
  };
}

describe("createCore (§2.2 core-purity smoke test)", () => {
  it("runs in plain Node — no DOM globals present", () => {
    expect(typeof globalThis.window).toBe("undefined");
    expect(typeof globalThis.document).toBe("undefined");
  });

  it("wires injected adapters and exposes the composition surface", async () => {
    const storage = createMemoryStorage();
    const core = await createCore({ storage, http: createStubHttp() });

    expect(core.adapters.storage).toBe(storage);
    expect(core.adapters.http).toBeDefined();
    expect(core.providers).toEqual([]);
    expect(core.createPlayer).toBeUndefined();
    // Addon engine is ready with persisted state loaded (empty on a fresh store).
    expect(core.addons.list()).toEqual([]);

    await core.adapters.storage.set("library:watchlist", ["tt1234567"]);
    await expect(
      core.adapters.storage.get<string[]>("library:watchlist"),
    ).resolves.toEqual(["tt1234567"]);
    await expect(core.adapters.storage.keys("library:")).resolves.toEqual([
      "library:watchlist",
    ]);
  });

  it("hands canPlayCodec to the stream service (ADR-0023)", async () => {
    const core = await createCore({
      storage: createMemoryStorage(),
      http: createStubHttp(),
      canPlayCodec: (codec) => codec !== "dts",
    });
    expect(
      core.streams.playbackIssue({ id: "a", kind: "vod", title: "DTS" }),
    ).toBe("audio");
  });

  it("applies the stored source preferences (ADR-0030)", async () => {
    const storage = createMemoryStorage();
    await storage.set("addons/installed", [
      {
        manifestUrl: "https://addon.example/manifest.json",
        manifest: {
          id: "a",
          version: "1.0.0",
          name: "A",
          types: ["movie"],
          resources: ["stream"],
          catalogs: [],
        },
        enabled: true,
        addedAt: 1,
      },
    ]);
    await storage.set("settings:sources", {
      quality: null,
      hiddenWords: ["cam"],
    });
    const streams = ["CAM", "WEB"].map((name) => ({
      name,
      url: `https://cdn.example/${name}`,
    }));
    const http = createStubHttp();
    http.get = () =>
      Promise.resolve({
        status: 200,
        ok: true,
        text: () => Promise.resolve(""),
        json: <T>() => Promise.resolve({ streams } as T),
      });
    const core = await createCore({ storage, http });
    const found = await core.streams.getRankedStreams("tt1", "movie");
    expect(found.sources.map((s) => s.title)).toEqual(["WEB"]);
    expect(found.hidden.map((s) => s.title)).toEqual(["CAM"]);
  });
});

declare global {
  // Allow the DOM-absence assertions above without pulling "DOM" into core's lib.
  var window: unknown;
  var document: unknown;
}
