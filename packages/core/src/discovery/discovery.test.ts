// SPDX-License-Identifier: AGPL-3.0-or-later
// DiscoveryService against a fake engine: which catalogs make the board, per-
// addon paging with skip/genre, and merged addon search.

import { describe, expect, it, vi } from "vitest";
import type { AddonEngine } from "../addon/engine";
import type {
  AddonManifest,
  CatalogExtra,
  InstalledAddon,
  MediaType,
  MetaPreview,
} from "../types/index";
import { HttpStatusError } from "../addon/resource-client";
import { createDiscoveryService } from "./discovery";

function addon(
  manifestUrl: string,
  manifest: Partial<AddonManifest>,
  enabled = true,
): InstalledAddon {
  return {
    manifestUrl,
    enabled,
    addedAt: 0,
    manifest: {
      id: manifestUrl,
      version: "1",
      name: manifestUrl,
      resources: ["catalog"],
      types: ["movie"],
      catalogs: [],
      ...manifest,
    },
  };
}

function meta(id: string): MetaPreview {
  return { id, type: "movie", name: id };
}

type CatalogFn = (
  manifestUrl: string,
  type: MediaType,
  id: string,
  extra?: CatalogExtra,
) => Promise<MetaPreview[]>;

function fakeEngine(installed: InstalledAddon[], getCatalogFrom: CatalogFn) {
  const spy = vi.fn(getCatalogFrom);
  const engine = {
    list: () => installed,
    getCatalogFrom: spy,
  } as unknown as AddonEngine;
  return { engine, spy };
}

const A = addon("a", {
  name: "Addon A",
  catalogs: [
    { type: "movie", id: "top", name: "Top" },
    {
      type: "movie",
      id: "search-only",
      extra: [{ name: "search", isRequired: true }],
    },
    {
      type: "series",
      id: "top",
      extra: [
        { name: "genre", options: ["Drama", "Comedy"] },
        { name: "search" },
      ],
    },
  ],
});
const B = addon("b", {
  catalogs: [{ type: "movie", id: "top", name: "Top" }],
});
const OFF = addon("off", { catalogs: [{ type: "movie", id: "x" }] }, false);

describe("DiscoveryService", () => {
  it("respects the user's hidden rows, switched-off browsing and names", () => {
    const { engine } = fakeEngine(
      [
        { ...A, customName: "Mine", hiddenCatalogs: ["movie/top"] },
        { ...B, disabledResources: ["catalog"] },
      ],
      () => Promise.resolve([]),
    );
    const discovery = createDiscoveryService({ addons: engine });
    expect(
      discovery.boardCatalogs().map((c) => `${c.addonName}/${c.type}/${c.id}`),
    ).toEqual(["Mine/series/top"]);
    // A hidden row is only off the home screen; it can still be opened.
    expect(discovery.findCatalog("a", "movie", "top")).toBeDefined();
    expect(discovery.findCatalog("b", "movie", "top")).toBeUndefined();
  });

  it("lists board catalogs: enabled addons, no required extras", () => {
    const { engine } = fakeEngine([A, B, OFF], () => Promise.resolve([]));
    const board = createDiscoveryService({ addons: engine }).boardCatalogs();

    expect(board.map((c) => `${c.manifestUrl}/${c.type}/${c.id}`)).toEqual([
      "a/movie/top",
      "a/series/top",
      "b/movie/top",
    ]);
    expect(board[0]!.addonName).toBe("Addon A");
    expect(board[1]!.name).toBe("top"); // falls back to the id
    expect(board[1]!.genres).toEqual(["Drama", "Comedy"]);
  });

  it("loads the board per addon and drops empty or failed rows", async () => {
    const { engine, spy } = fakeEngine([A, B], (url, type) => {
      if (url === "b") return Promise.reject(new Error("down"));
      return Promise.resolve(type === "movie" ? [meta("tt1")] : []);
    });
    const rows = await createDiscoveryService({ addons: engine }).loadBoard();

    expect(rows).toHaveLength(1);
    expect(rows[0]!.catalog.manifestUrl).toBe("a");
    expect(rows[0]!.items.map((m) => m.id)).toEqual(["tt1"]);
    expect(spy).toHaveBeenCalledTimes(3);
  });

  it("pages a catalog with skip and genre", async () => {
    const { engine, spy } = fakeEngine([A], () => Promise.resolve([]));
    const discovery = createDiscoveryService({ addons: engine });
    const catalog = discovery.findCatalog("a", "series", "top")!;

    await discovery.getPage(catalog);
    await discovery.getPage(catalog, { skip: 100, genre: "Drama" });

    expect(spy.mock.calls[0]).toEqual(["a", "series", "top", undefined]);
    expect(spy.mock.calls[1]).toEqual([
      "a",
      "series",
      "top",
      { genre: "Drama", skip: 100 },
    ]);
    expect(discovery.findCatalog("a", "movie", "missing")).toBeUndefined();
  });

  it("tells a page that failed from the end of a catalog", async () => {
    const paged = addon("p", {
      catalogs: [{ type: "movie", id: "top", extra: [{ name: "skip" }] }],
    });
    const load = (url: string, error: Error, skip?: number) => {
      const { engine } = fakeEngine([B, paged], () => Promise.reject(error));
      const discovery = createDiscoveryService({ addons: engine });
      const catalog = discovery.findCatalog(url, "movie", "top")!;
      return discovery.getPage(catalog, { skip });
    };
    const down = new Error("down");
    const missing = new HttpStatusError("u", 404);
    await expect(load("p", down)).rejects.toBe(down);
    await expect(load("p", missing)).rejects.toBe(missing);
    await expect(load("p", down, 20)).rejects.toBe(down);
    expect(await load("p", missing, 20)).toEqual([]);
    // Doesn't offer paging, so it can't be expected to answer.
    await expect(load("b", down)).rejects.toBe(down);
    expect(await load("b", down, 20)).toEqual([]);
  });

  it("searches every search-capable catalog and de-duplicates", async () => {
    const { engine, spy } = fakeEngine([A, B], (_url, type) =>
      Promise.resolve(
        type === "movie" ? [meta("tt1"), meta("tt2")] : [meta("tt2")],
      ),
    );
    const discovery = createDiscoveryService({ addons: engine });

    expect(discovery.canSearch()).toBe(true);
    const results = await discovery.search("  heat ");

    expect(results.map((m) => m.id)).toEqual(["tt1", "tt2"]);
    expect(spy).toHaveBeenCalledTimes(2); // a/movie/search-only, a/series/top
    expect(spy.mock.calls[0]![3]).toEqual({ search: "heat" });
    expect(await discovery.search("  ")).toEqual([]);
  });

  it("reports no search when no addon declares it", () => {
    const { engine } = fakeEngine([B], () => Promise.resolve([]));
    expect(createDiscoveryService({ addons: engine }).canSearch()).toBe(false);
  });
});
