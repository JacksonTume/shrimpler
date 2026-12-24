// SPDX-License-Identifier: AGPL-3.0-or-later
// Engine tests run against an in-memory StorageAdapter and a route-table
// HttpAdapter — no network, plain Node (§2.2).

import { describe, expect, it, vi } from "vitest";
import type { HttpAdapter, HttpResponse } from "../adapters/http";
import type { StorageAdapter } from "../adapters/storage";
import { createAddonEngine } from "./create-engine";
import type { AddonEngineError } from "./create-engine";
import type { InternalAddon } from "./internal-addon";
import {
  AddonInstallError,
  addonConfigureUrl,
  parseManifest,
  resolveAddonLink,
} from "./manifest";
import { AddonTimeoutError } from "./timeout";
import { createIptvAddon } from "../iptv/iptv-addon";

function memoryStorage(): StorageAdapter {
  const store = new Map<string, unknown>();
  return {
    get: <T>(key: string) =>
      Promise.resolve((store.get(key) as T | undefined) ?? null),
    set: <T>(key: string, value: T) => {
      // Structured clone so the engine's in-memory state and "persisted"
      // state cannot alias each other.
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

interface Route {
  body?: unknown;
  /** The request itself fails, its body isn't JSON, or the adapter stops it. */
  fails?: "request" | "json" | "abort";
  status?: number;
  delayMs?: number;
}

/** Route-table HttpAdapter that records every requested URL. */
function mockHttp(
  routes: Record<string, Route>,
): HttpAdapter & { calls: string[] } {
  const calls: string[] = [];
  const respond = (route: Route | undefined): Promise<HttpResponse> => {
    const status = route === undefined ? 404 : (route.status ?? 200);
    const body = route?.body;
    const response: HttpResponse = {
      status,
      ok: status >= 200 && status < 300,
      text: () => Promise.resolve(JSON.stringify(body)),
      json: <T>() =>
        route?.fails === "json"
          ? Promise.reject(new SyntaxError("Unexpected token '<'"))
          : Promise.resolve(body as T),
    };
    if (route?.fails === "request") {
      return Promise.reject(new TypeError("Failed to fetch"));
    }
    if (route?.fails === "abort") {
      const aborted = Object.assign(new Error(), { name: "AbortError" });
      return Promise.reject(aborted);
    }
    if (route?.delayMs !== undefined) {
      const delayMs = route.delayMs;
      return new Promise((resolve) => {
        setTimeout(() => resolve(response), delayMs);
      });
    }
    return Promise.resolve(response);
  };
  return {
    calls,
    get: (url) => {
      calls.push(url);
      return respond(routes[url]);
    },
    post: (url) => {
      calls.push(url);
      return respond(routes[url]);
    },
  };
}

const MOVIES_URL = "https://movies.example/manifest.json";
const MOVIES_MANIFEST = {
  id: "org.movies",
  version: "1.0.0",
  name: "Movies",
  resources: ["catalog", "meta", "stream"],
  types: ["movie"],
  catalogs: [{ type: "movie", id: "popular" }],
};

const EXTRAS_URL = "https://extras.example/manifest.json";
const EXTRAS_MANIFEST = {
  id: "org.extras",
  version: "2.0.0",
  name: "Extras",
  resources: ["catalog", "meta", "stream"],
  types: ["movie"],
  catalogs: [{ type: "movie", id: "popular" }],
};

const KITSU_URL = "https://kitsu.example/manifest.json";
const KITSU_MANIFEST = {
  id: "org.kitsu",
  version: "1.0.0",
  name: "Kitsu",
  resources: [{ name: "stream", idPrefixes: ["kitsu"] }],
  types: ["movie"],
};

async function engineWith(
  routes: Record<string, Route>,
  options?: {
    storage?: StorageAdapter;
    timeouts?: { streamMs?: number; catalogMs?: number; subtitlesMs?: number };
    onError?: (error: AddonEngineError) => void;
    internalAddons?: InternalAddon[];
  },
) {
  const http = mockHttp(routes);
  const storage = options?.storage ?? memoryStorage();
  const engine = await createAddonEngine({
    http,
    storage,
    timeouts: options?.timeouts,
    onError: options?.onError,
    internalAddons: options?.internalAddons,
  });
  return { engine, http, storage };
}

describe("install / manage / persist", () => {
  it("installs, normalizes stremio:// URLs, and persists across recreation", async () => {
    const routes = { [MOVIES_URL]: { body: MOVIES_MANIFEST } };
    const { engine, http, storage } = await engineWith(routes);

    const installed = await engine.install(
      "stremio://movies.example/manifest.json",
    );
    expect(http.calls).toEqual([MOVIES_URL]);
    expect(installed.manifestUrl).toBe(MOVIES_URL);
    expect(installed.manifest.id).toBe("org.movies");
    expect(installed.enabled).toBe(true);

    // A new engine over the same storage sees the same state.
    const { engine: reloaded } = await engineWith(routes, { storage });
    expect(reloaded.list().map((a) => a.manifestUrl)).toEqual([MOVIES_URL]);
  });

  it("re-installing the same URL refreshes the manifest in place", async () => {
    const routes: Record<string, Route> = {
      [MOVIES_URL]: { body: MOVIES_MANIFEST },
    };
    const { engine } = await engineWith(routes);
    await engine.install(MOVIES_URL);
    await engine.setEnabled(MOVIES_URL, false);

    routes[MOVIES_URL] = { body: { ...MOVIES_MANIFEST, version: "1.1.0" } };
    await engine.install(MOVIES_URL);

    const list = engine.list();
    expect(list).toHaveLength(1);
    expect(list[0]?.manifest.version).toBe("1.1.0");
    expect(list[0]?.enabled).toBe(false); // enabled state survives refresh
  });

  it("rejects invalid URLs, unreachable hosts, and unusable manifests", async () => {
    const { engine } = await engineWith({
      "https://bad.example/manifest.json": { body: { name: "no id" } },
      "https://down.example/manifest.json": { status: 500, body: {} },
    });
    await expect(engine.install("ftp://nope")).rejects.toBeInstanceOf(
      AddonInstallError,
    );
    await expect(
      engine.install("https://bad.example/manifest.json"),
    ).rejects.toThrow(/required field "id"/);
    await expect(
      engine.install("https://down.example/manifest.json"),
    ).rejects.toThrow(/Could not fetch manifest/);
    expect(engine.list()).toEqual([]);
  });

  it("remove is a no-op for unknown URLs; setEnabled throws for them", async () => {
    const { engine } = await engineWith({
      [MOVIES_URL]: { body: MOVIES_MANIFEST },
    });
    await engine.install(MOVIES_URL);
    await engine.remove("https://unknown.example/manifest.json");
    expect(engine.list()).toHaveLength(1);
    await expect(
      engine.setEnabled("https://unknown.example/manifest.json", true),
    ).rejects.toThrow(/not installed/);

    await engine.remove(MOVIES_URL);
    expect(engine.list()).toEqual([]);
  });
});

describe("catalog fan-out & merge", () => {
  const CATALOG_A = "https://movies.example/catalog/movie/popular.json";
  const CATALOG_B = "https://extras.example/catalog/movie/popular.json";

  it("merges in install order, dedups by id keeping the first occurrence", async () => {
    const { engine } = await engineWith({
      [MOVIES_URL]: { body: MOVIES_MANIFEST },
      [EXTRAS_URL]: { body: EXTRAS_MANIFEST },
      [CATALOG_A]: {
        body: {
          metas: [
            { id: "tt1", type: "movie", name: "One", poster: "a" },
            { id: "tt2", type: "movie", name: "Two" },
          ],
        },
      },
      [CATALOG_B]: {
        body: {
          metas: [
            { id: "tt2", type: "movie", name: "Two (dupe)" },
            { id: "tt3", type: "movie", name: "Three" },
          ],
        },
      },
    });
    await engine.install(MOVIES_URL);
    await engine.install(EXTRAS_URL);

    const items = await engine.getCatalog("movie", "popular");
    expect(items.map((m) => m.id)).toEqual(["tt1", "tt2", "tt3"]);
    expect(items[1]?.name).toBe("Two"); // first-wins
  });

  it("skips disabled addons and addons without the requested catalog", async () => {
    const { engine, http } = await engineWith({
      [MOVIES_URL]: { body: MOVIES_MANIFEST },
      [EXTRAS_URL]: { body: EXTRAS_MANIFEST },
      [CATALOG_A]: {
        body: { metas: [{ id: "tt1", type: "movie", name: "One" }] },
      },
    });
    await engine.install(MOVIES_URL);
    await engine.install(EXTRAS_URL);
    await engine.setEnabled(EXTRAS_URL, false);

    const items = await engine.getCatalog("movie", "popular");
    expect(items.map((m) => m.id)).toEqual(["tt1"]);
    expect(http.calls).not.toContain(CATALOG_B);

    expect(await engine.getCatalog("movie", "nonexistent")).toEqual([]);
  });

  it("getCatalogFrom asks only the named addon", async () => {
    const { engine, http } = await engineWith({
      [MOVIES_URL]: { body: MOVIES_MANIFEST },
      [EXTRAS_URL]: { body: EXTRAS_MANIFEST },
      [CATALOG_A]: {
        body: { metas: [{ id: "tt1", type: "movie", name: "One" }] },
      },
      [CATALOG_B]: {
        body: { metas: [{ id: "tt3", type: "movie", name: "Three" }] },
      },
    });
    await engine.install(MOVIES_URL);
    await engine.install(EXTRAS_URL);

    const items = await engine.getCatalogFrom(EXTRAS_URL, "movie", "popular");
    expect(items.map((m) => m.id)).toEqual(["tt3"]);
    expect(http.calls).not.toContain(CATALOG_A);

    await engine.setEnabled(EXTRAS_URL, false);
    expect(await engine.getCatalogFrom(EXTRAS_URL, "movie", "popular")).toEqual(
      [],
    );
    expect(
      await engine.getCatalogFrom(
        "https://nope/manifest.json",
        "movie",
        "popular",
      ),
    ).toEqual([]);
  });

  it("getCatalogFrom rejects when the addon fails, and reports it", async () => {
    const onError = vi.fn();
    const { engine } = await engineWith(
      {
        [MOVIES_URL]: { body: MOVIES_MANIFEST },
        [CATALOG_A]: { status: 500 },
      },
      { onError },
    );
    await engine.install(MOVIES_URL);
    await expect(
      engine.getCatalogFrom(MOVIES_URL, "movie", "popular"),
    ).rejects.toMatchObject({ status: 500 });
    expect(onError).toHaveBeenCalledOnce();
  });

  it("isolates failures: a broken addon never blocks the others", async () => {
    const errors: AddonEngineError[] = [];
    const { engine } = await engineWith(
      {
        [MOVIES_URL]: { body: MOVIES_MANIFEST },
        [EXTRAS_URL]: { body: EXTRAS_MANIFEST },
        [CATALOG_A]: { status: 500, body: {} },
        [CATALOG_B]: {
          body: { metas: [{ id: "tt9", type: "movie", name: "Nine" }] },
        },
      },
      { onError: (e) => errors.push(e) },
    );
    await engine.install(MOVIES_URL);
    await engine.install(EXTRAS_URL);

    const items = await engine.getCatalog("movie", "popular");
    expect(items.map((m) => m.id)).toEqual(["tt9"]);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.addonId).toBe("org.movies");
    expect(errors[0]?.resource).toBe("catalog");
  });

  it("encodes extra props deterministically in the request path", async () => {
    const url =
      "https://movies.example/catalog/movie/popular/search=bat%20man&skip=100.json";
    const { engine, http } = await engineWith({
      [MOVIES_URL]: { body: MOVIES_MANIFEST },
      [url]: { body: { metas: [] } },
    });
    await engine.install(MOVIES_URL);
    await engine.getCatalog("movie", "popular", {
      search: "bat man",
      skip: 100,
    });
    expect(http.calls).toContain(url);
  });
});

describe("timeouts", () => {
  it("drops an addon that exceeds its budget and reports a timeout error", async () => {
    const errors: AddonEngineError[] = [];
    const { engine } = await engineWith(
      {
        [MOVIES_URL]: { body: MOVIES_MANIFEST },
        [EXTRAS_URL]: { body: EXTRAS_MANIFEST },
        "https://movies.example/stream/movie/tt1.json": {
          body: { streams: [{ url: "https://cdn/slow.mp4" }] },
          delayMs: 120,
        },
        "https://extras.example/stream/movie/tt1.json": {
          body: { streams: [{ url: "https://cdn/fast.mp4" }] },
        },
      },
      { timeouts: { streamMs: 40 }, onError: (e) => errors.push(e) },
    );
    await engine.install(MOVIES_URL);
    await engine.install(EXTRAS_URL);

    const streams = await engine.getStreams("tt1", "movie");
    expect(streams.map((s) => s.url)).toEqual(["https://cdn/fast.mp4"]);
    expect(errors).toHaveLength(1);
    expect(errors[0]?.error).toBeInstanceOf(AddonTimeoutError);
  });

  it("drops an addon whose answer never finishes", async () => {
    const errors: AddonEngineError[] = [];
    const { engine, http } = await engineWith(
      { [MOVIES_URL]: { body: MOVIES_MANIFEST } },
      { timeouts: { streamMs: 40 }, onError: (e) => errors.push(e) },
    );
    await engine.install(MOVIES_URL);
    http.get = () =>
      Promise.resolve({
        status: 200,
        ok: true,
        text: () => new Promise(() => {}),
        json: () => new Promise(() => {}),
      });
    expect(await engine.getStreams("tt1", "movie")).toEqual([]);
    expect(errors[0]?.error).toBeInstanceOf(AddonTimeoutError);
  });
});

describe("meta", () => {
  it("returns the first non-null meta in install order", async () => {
    const { engine } = await engineWith({
      [MOVIES_URL]: { body: MOVIES_MANIFEST },
      [EXTRAS_URL]: { body: EXTRAS_MANIFEST },
      "https://movies.example/meta/movie/tt1.json": { body: { meta: null } },
      "https://extras.example/meta/movie/tt1.json": {
        body: { meta: { id: "tt1", type: "movie", name: "From extras" } },
      },
    });
    await engine.install(MOVIES_URL);
    await engine.install(EXTRAS_URL);

    const meta = await engine.getMeta("tt1", "movie");
    expect(meta?.name).toBe("From extras");
  });

  it("reads an episode's name from `title`, or else from `name`", async () => {
    const video = (episode: number, names: object) => ({
      id: `tt1:1:${episode}`,
      season: 1,
      episode,
      ...names,
    });
    const { engine } = await engineWith({
      [MOVIES_URL]: { body: { ...MOVIES_MANIFEST, types: ["series"] } },
      "https://movies.example/meta/series/tt1.json": {
        body: {
          meta: {
            id: "tt1",
            type: "series",
            name: "A Show",
            videos: [
              video(1, { title: "Pilot" }),
              video(2, { name: "Second" }),
              video(3, { title: "Third", name: "Other" }),
              video(4, { title: " " }),
              null,
            ],
          },
        },
      },
    });
    await engine.install(MOVIES_URL);
    const meta = await engine.getMeta("tt1", "series");
    expect(meta?.videos).toEqual([
      video(1, { name: "Pilot" }),
      video(2, { name: "Second" }),
      video(3, { name: "Third" }),
      video(4, {}),
    ]);
  });

  it("respects idPrefixes: non-matching addons are never called", async () => {
    const { engine, http } = await engineWith({
      [MOVIES_URL]: { body: MOVIES_MANIFEST },
      [KITSU_URL]: { body: KITSU_MANIFEST },
      "https://movies.example/stream/movie/tt1.json": { body: { streams: [] } },
    });
    await engine.install(MOVIES_URL);
    await engine.install(KITSU_URL);

    await engine.getStreams("tt1", "movie");
    expect(http.calls).not.toContain(
      "https://kitsu.example/stream/movie/tt1.json",
    );

    // Episode ids keep their colons unencoded in the path.
    await engine.getStreams("tt1:1:5", "movie");
    expect(http.calls).toContain(
      "https://movies.example/stream/movie/tt1:1:5.json",
    );
  });
});

describe("streams", () => {
  it("dedups by infoHash/url, maps protocol fields, ranks per ADR-0004", async () => {
    const { engine } = await engineWith({
      [MOVIES_URL]: { body: MOVIES_MANIFEST },
      [EXTRAS_URL]: { body: EXTRAS_MANIFEST },
      "https://movies.example/stream/movie/tt1.json": {
        body: {
          streams: [
            { title: "720p", url: "https://cdn/a.mp4" },
            { title: "1080p", infoHash: "abc", fileIdx: 2 },
            { externalUrl: "https://elsewhere.example" }, // unplayable → dropped
          ],
        },
      },
      "https://extras.example/stream/movie/tt1.json": {
        body: {
          streams: [
            { title: "1080p dupe", infoHash: "abc", fileIdx: 2 }, // dedup: first wins
            { name: "2160p", url: "magnet:?xt=urn:btih:def" },
            {
              title: "480p",
              url: "https://cdn/b.mp4",
              behaviorHints: { notWebReady: true, bingeGroup: "g1" },
              subtitles: [{ id: "s1", lang: "en", url: "https://subs/en.srt" }],
            },
          ],
        },
      },
    });
    await engine.install(MOVIES_URL);
    await engine.install(EXTRAS_URL);

    const streams = await engine.getStreams("tt1", "movie");
    expect(streams.map((s) => s.title)).toEqual([
      "2160p",
      "1080p",
      "720p",
      "480p",
    ]);

    const magnet = streams[0];
    expect(magnet?.magnet).toBe("magnet:?xt=urn:btih:def");
    expect(magnet?.url).toBeUndefined();

    const hash = streams[1];
    expect(hash?.id).toBe("abc:2");
    expect(hash?.source).toBe("org.movies"); // dedup kept the first addon's entry

    const sd = streams[3];
    expect(sd?.behaviorHints?.notWebReady).toBe(true);
    expect(sd?.subtitles).toEqual([
      { id: "s1", lang: "en", url: "https://subs/en.srt" },
    ]);
  });

  it("keeps the name and the details, from description or the older title", async () => {
    const { engine } = await engineWith({
      [MOVIES_URL]: { body: MOVIES_MANIFEST },
      "https://movies.example/stream/movie/tt1.json": {
        body: {
          streams: [
            {
              name: "Addon",
              description: "A.Film.2160p.DTS\n8 GB",
              title: "old",
              url: "https://cdn/a.mkv",
              behaviorHints: { filename: "A.Film.mkv" },
            },
            { name: "Addon", title: "1080p", url: "https://cdn/b.mkv" },
            { name: "720p", url: "https://cdn/c.mkv" },
          ],
        },
      },
    });
    await engine.install(MOVIES_URL);
    const streams = await engine.getStreams("tt1", "movie");
    expect(streams.map((s) => s.title)).toEqual([
      "Addon\nA.Film.2160p.DTS\n8 GB",
      "Addon\n1080p",
      "720p",
    ]);
    expect(streams[0]?.behaviorHints?.filename).toBe("A.Film.mkv");
  });

  it("marks tv/channel streams as live", async () => {
    const tvManifest = {
      id: "org.tv",
      version: "1.0.0",
      name: "TV",
      resources: ["stream"],
      types: ["tv"],
    };
    const { engine } = await engineWith({
      "https://tv.example/manifest.json": { body: tvManifest },
      "https://tv.example/stream/tv/chan1.json": {
        body: { streams: [{ url: "https://live/stream.m3u8" }] },
      },
    });
    await engine.install("https://tv.example/manifest.json");
    const streams = await engine.getStreams("chan1", "tv");
    expect(streams[0]?.kind).toBe("live");
  });
});

describe("subtitles", () => {
  it("merges subtitle tracks across addons, deduped by url", async () => {
    const subsManifest = (id: string) => ({
      id,
      version: "1.0.0",
      name: id,
      resources: ["subtitles"],
      types: ["movie"],
    });
    const { engine } = await engineWith({
      "https://s1.example/manifest.json": { body: subsManifest("org.s1") },
      "https://s2.example/manifest.json": { body: subsManifest("org.s2") },
      "https://s1.example/subtitles/movie/tt1.json": {
        body: {
          subtitles: [{ id: "en", lang: "en", url: "https://subs/en.srt" }],
        },
      },
      "https://s2.example/subtitles/movie/tt1.json": {
        body: {
          subtitles: [
            { id: "en-dupe", lang: "en", url: "https://subs/en.srt" },
            { id: "de", lang: "de", url: "https://subs/de.srt" },
          ],
        },
      },
    });
    await engine.install("https://s1.example/manifest.json");
    await engine.install("https://s2.example/manifest.json");

    const tracks = await engine.getSubtitles("tt1", "movie");
    expect(tracks.map((t) => t.url)).toEqual([
      "https://subs/en.srt",
      "https://subs/de.srt",
    ]);
  });
});

describe("subtitles for the file being played", () => {
  const manifest = {
    id: "org.subs",
    version: "1.0.0",
    name: "Subs",
    resources: ["subtitles"],
    types: ["movie"],
  };
  const PLAIN = "https://subs.example/subtitles/movie/tt1.json";
  const FOR_FILE =
    "https://subs.example/subtitles/movie/tt1/videoHash=8e245d9679d31e12&videoSize=700&filename=A%20Film%20%26%20more.mkv.json";
  const file = {
    filename: "A Film & more.mkv",
    videoHash: "8e245d9679d31e12",
    videoSize: 700,
  };
  const body = (id: string) => ({
    subtitles: [{ id, lang: "en", url: `https://subs/${id}.srt` }],
  });
  async function ask(routes: Record<string, Route>, about?: typeof file) {
    const { engine, http } = await engineWith(
      {
        "https://subs.example/manifest.json": { body: manifest },
        ...routes,
      },
      { timeouts: { subtitlesMs: 50 } },
    );
    await engine.install("https://subs.example/manifest.json");
    http.calls.length = 0;
    const tracks = await engine.getSubtitles("tt1", "movie", about);
    return { ids: tracks.map(({ id }) => id), calls: http.calls };
  }

  it("tells the addon which file it is", async () => {
    const routes = {
      [FOR_FILE]: { body: body("exact") },
      [PLAIN]: { body: body("any") },
    };
    expect(await ask(routes, file)).toEqual({
      ids: ["exact"],
      calls: [FOR_FILE],
    });
    expect((await ask(routes)).calls).toEqual([PLAIN]);
  });

  it.each<[string, Route]>([
    ["is missing", { status: 404 }],
    ["can't be read", { fails: "request" }],
    ["gives a web page", { fails: "json" }],
  ])("asks again without it when that address %s", async (_what, route) => {
    const routes = { [FOR_FILE]: route, [PLAIN]: { body: body("any") } };
    expect(await ask(routes, file)).toEqual({
      ids: ["any"],
      calls: [FOR_FILE, PLAIN],
    });
  });

  it.each<[string, Route]>([
    ["the engine", { body: body("exact"), delayMs: 100 }],
    ["the adapter", { fails: "abort" }],
  ])("doesn't ask again when %s ran out of time", async (_who, route) => {
    const routes = { [FOR_FILE]: route, [PLAIN]: { body: body("any") } };
    expect(await ask(routes, file)).toEqual({ ids: [], calls: [FOR_FILE] });
  });
});

describe("onError hook", () => {
  it("a throwing observer never breaks the pipeline", async () => {
    const onError = vi.fn(() => {
      throw new Error("observer bug");
    });
    const { engine } = await engineWith(
      {
        [MOVIES_URL]: { body: MOVIES_MANIFEST },
        "https://movies.example/catalog/movie/popular.json": {
          status: 500,
          body: {},
        },
      },
      { onError },
    );
    await engine.install(MOVIES_URL);
    await expect(engine.getCatalog("movie", "popular")).resolves.toEqual([]);
    expect(onError).toHaveBeenCalledTimes(1);
  });
});

describe("internal addons (ADR-0006)", () => {
  const iptv = (): InternalAddon =>
    createIptvAddon({
      channels: [
        {
          id: "x",
          name: "Channel X",
          url: "https://live/x.m3u8",
          group: "News",
        },
      ],
      movies: [],
      series: [],
    });

  it("fans catalog/meta/stream out to an internal addon (no HTTP addons)", async () => {
    const { engine, http } = await engineWith({}, { internalAddons: [iptv()] });

    const catalog = await engine.getCatalog("tv", "iptv:live");
    expect(catalog.map((c) => c.id)).toEqual(["iptv:live:x"]);

    const meta = await engine.getMeta("iptv:live:x", "tv");
    expect(meta?.name).toBe("Channel X");

    const streams = await engine.getStreams("iptv:live:x", "tv");
    expect(streams).toEqual([
      {
        id: "iptv:live:x#live",
        kind: "live",
        url: "https://live/x.m3u8",
        title: "Channel X",
        source: "org.shrimpler.iptv",
      },
    ]);

    // Internal addons are code-provided: not persisted, not in list().
    expect(engine.list()).toEqual([]);
    expect(http.calls).toEqual([]);
  });

  it("sum-merges catalog genres across internal addons, alpha-sorted", async () => {
    const a = createIptvAddon(
      {
        channels: [
          { id: "a1", name: "A1", url: "https://l/a1", group: "News" },
          { id: "a2", name: "A2", url: "https://l/a2", group: "News" },
          { id: "a3", name: "A3", url: "https://l/a3", group: "Sports" },
        ],
        movies: [],
        series: [],
      },
      { id: "org.shrimpler.iptv.a" },
    );
    const b = createIptvAddon(
      {
        channels: [
          { id: "b1", name: "B1", url: "https://l/b1", group: "News" },
          { id: "b2", name: "B2", url: "https://l/b2", group: "Kids" },
        ],
        movies: [],
        series: [],
      },
      { id: "org.shrimpler.iptv.b" },
    );
    const { engine } = await engineWith({}, { internalAddons: [a, b] });

    // News: 2 (a) + 1 (b) = 3; Kids: 3? no — Kids has one. Alpha order.
    expect(await engine.getCatalogGenres("tv", "iptv:live")).toEqual([
      { name: "Kids", count: 1 },
      { name: "News", count: 3 },
      { name: "Sports", count: 1 },
    ]);
    // HTTP-only / mismatched catalogs contribute nothing.
    expect(await engine.getCatalogGenres("movie", "iptv:movies")).toEqual([]);
  });

  it("gates by type/idPrefix across mixed HTTP + internal addons", async () => {
    const { engine, http } = await engineWith(
      {
        [MOVIES_URL]: { body: MOVIES_MANIFEST },
        "https://movies.example/stream/movie/tt1.json": {
          body: { streams: [{ url: "https://cdn/movie.mp4" }] },
        },
      },
      { internalAddons: [iptv()] },
    );
    await engine.install(MOVIES_URL);

    // A tv id reaches only the internal addon — the movie addon serves 'movie'.
    const live = await engine.getStreams("iptv:live:x", "tv");
    expect(live.map((s) => s.url)).toEqual(["https://live/x.m3u8"]);
    expect(http.calls).not.toContain(
      "https://movies.example/stream/tv/iptv:live:x.json",
    );

    // A movie id reaches only the HTTP addon — the internal addon's iptv:
    // idPrefix excludes it, so it is never asked for tt1.
    const movie = await engine.getStreams("tt1", "movie");
    expect(movie.map((s) => s.url)).toEqual(["https://cdn/movie.mp4"]);
  });
});

describe("link forms (ADR-0021)", () => {
  it.each([
    ["https://a.example/manifest.json", "https://a.example/manifest.json"],
    [
      "  stremio://a.example/x/manifest.json ",
      "https://a.example/x/manifest.json",
    ],
    ["a.example", "https://a.example/manifest.json"],
    ["a.example/cfg/", "https://a.example/cfg/manifest.json"],
    ["https://a.example/cfg/configure", "https://a.example/cfg/manifest.json"],
    ["https://a.example/#/setup", "https://a.example/manifest.json"],
    ["https://a.example/configure?k=1", "https://a.example/manifest.json?k=1"],
    ["https://a.example/other.json?k=1", "https://a.example/other.json?k=1"],
    ["https://a.example/manifest.json/", "https://a.example/manifest.json"],
    ["localhost:7000", "http://localhost:7000/manifest.json"],
    ["192.168.1.5:7000/", "http://192.168.1.5:7000/manifest.json"],
  ])("resolves %s", (input, expected) => {
    expect(resolveAddonLink(input)).toBe(expected);
  });

  it.each([
    "",
    "hello",
    "two words.example",
    "ftp://a.example",
    "magnet:?xt=x",
  ])("rejects %j as not a link", (input) => {
    expect(() => resolveAddonLink(input)).toThrow(
      expect.objectContaining({ reason: "invalid-link" }),
    );
  });

  it("offers a setup page only when the manifest declares one", () => {
    const manifestUrl = "https://a.example/cfg/manifest.json?k=1";
    const base = parseManifest(MOVIES_MANIFEST, manifestUrl);
    expect(addonConfigureUrl({ manifestUrl, manifest: base })).toBeNull();
    const manifest = parseManifest(
      { ...MOVIES_MANIFEST, behaviorHints: { configurable: true } },
      manifestUrl,
    );
    expect(addonConfigureUrl({ manifestUrl, manifest })).toBe(
      "https://a.example/cfg/configure",
    );
  });

  it("drops presentation fields of the wrong shape", () => {
    const manifest = parseManifest(
      { ...MOVIES_MANIFEST, logo: "javascript:x", description: 3 },
      MOVIES_URL,
    );
    expect(manifest.logo).toBeUndefined();
    expect(manifest.description).toBeUndefined();
  });
});

describe("managing installed addons (ADR-0021)", () => {
  const routes = (): Record<string, Route> => ({
    [MOVIES_URL]: { body: MOVIES_MANIFEST },
    [EXTRAS_URL]: { body: EXTRAS_MANIFEST },
    [KITSU_URL]: { body: KITSU_MANIFEST },
  });
  async function threeInstalled(table = routes()) {
    const setup = await engineWith(table);
    for (const url of [MOVIES_URL, EXTRAS_URL, KITSU_URL]) {
      await setup.engine.install(url);
    }
    const urls = () => setup.engine.list().map((a) => a.manifestUrl);
    return { ...setup, table, urls };
  }

  it("previews without installing, and installs a preview without refetching", async () => {
    const { engine, http } = await engineWith(routes());
    const preview = await engine.preview("movies.example");
    expect(preview.manifest.name).toBe("Movies");
    expect(engine.list()).toEqual([]);
    await engine.install(preview);
    expect(engine.list()).toHaveLength(1);
    expect(http.calls).toEqual([MOVIES_URL]);
  });

  it("says why an install failed", async () => {
    const { engine } = await engineWith({
      [MOVIES_URL]: { body: { a: 1 } },
      [EXTRAS_URL]: { status: 503 },
    });
    await expect(engine.install(MOVIES_URL)).rejects.toMatchObject({
      reason: "not-an-addon",
    });
    await expect(engine.install(KITSU_URL)).rejects.toMatchObject({
      reason: "not-an-addon", // 404
    });
    await expect(engine.install(EXTRAS_URL)).rejects.toMatchObject({
      reason: "unreachable",
    });
  });

  it("moves an addon, clamping the target, and persists the order", async () => {
    const { engine, urls, storage, table } = await threeInstalled();
    await engine.move(KITSU_URL, 0);
    expect(urls()).toEqual([KITSU_URL, MOVIES_URL, EXTRAS_URL]);
    await engine.move(KITSU_URL, 99);
    expect(urls()).toEqual([MOVIES_URL, EXTRAS_URL, KITSU_URL]);
    await engine.move(EXTRAS_URL, -1);
    expect(urls()).toEqual([EXTRAS_URL, MOVIES_URL, KITSU_URL]);
    const { engine: reloaded } = await engineWith(table, { storage });
    expect(reloaded.list().map((a) => a.manifestUrl)).toEqual(urls());
  });

  it("never asks an addon for a resource the user switched off", async () => {
    const { engine, http } = await engineWith({
      ...routes(),
      "https://movies.example/stream/movie/tt1.json": { body: { streams: [] } },
      "https://movies.example/meta/movie/tt1.json": { body: { meta: null } },
    });
    await engine.install(MOVIES_URL);
    await engine.update(MOVIES_URL, { disabledResources: ["stream"] });
    http.calls.length = 0;
    await engine.getStreams("tt1", "movie");
    await engine.getMeta("tt1", "movie");
    expect(http.calls).toEqual(["https://movies.example/meta/movie/tt1.json"]);
  });

  it("treats a blank or unchanged custom name as none", async () => {
    const { engine } = await engineWith(routes());
    await engine.install(MOVIES_URL);
    const name = () => engine.list()[0]?.customName;
    await engine.update(MOVIES_URL, { customName: "  Mine " });
    expect(name()).toBe("Mine");
    await engine.update(MOVIES_URL, { enabled: false });
    expect(name()).toBe("Mine");
    await engine.update(MOVIES_URL, { customName: " " });
    expect(name()).toBeUndefined();
    await engine.update(MOVIES_URL, { customName: "Movies" });
    expect(name()).toBeUndefined();
  });

  it("refreshes the manifest, and keeps the old one when that fails", async () => {
    const { engine, table } = await threeInstalled();
    table[MOVIES_URL] = { body: { ...MOVIES_MANIFEST, version: "9.0.0" } };
    await engine.refresh(MOVIES_URL);
    expect(engine.list()[0]?.manifest.version).toBe("9.0.0");
    table[MOVIES_URL] = { status: 503 };
    await expect(engine.refresh(MOVIES_URL)).rejects.toMatchObject({
      reason: "unreachable",
    });
    expect(engine.list()[0]?.manifest.version).toBe("9.0.0");
  });

  it("replaces a link in place, keeping settings for the same addon", async () => {
    const { engine, table, urls } = await threeInstalled();
    const next = "https://movies.example/cfg/manifest.json";
    table[next] = { body: MOVIES_MANIFEST };
    await engine.update(MOVIES_URL, {
      customName: "Mine",
      enabled: false,
      hiddenCatalogs: ["movie/popular"],
    });
    await engine.replace(
      MOVIES_URL,
      `${next.replace("manifest.json", "configure")}`,
    );
    expect(urls()).toEqual([next, EXTRAS_URL, KITSU_URL]);
    expect(engine.list()[0]).toMatchObject({
      customName: "Mine",
      enabled: false,
      hiddenCatalogs: ["movie/popular"],
    });
  });

  it("drops addon-specific settings when the new link is another addon", async () => {
    const { engine } = await engineWith(routes());
    await engine.install(MOVIES_URL);
    await engine.update(MOVIES_URL, {
      customName: "Mine",
      disabledResources: ["stream"],
    });
    await engine.replace(MOVIES_URL, KITSU_URL);
    const [addon] = engine.list();
    expect(addon?.manifest.id).toBe("org.kitsu");
    expect(addon?.customName).toBeUndefined();
    expect(addon?.disabledResources).toBeUndefined();
  });

  it("refuses to replace a link with one another addon uses", async () => {
    const { engine, urls } = await threeInstalled();
    await expect(engine.replace(MOVIES_URL, EXTRAS_URL)).rejects.toMatchObject({
      reason: "duplicate",
    });
    expect(urls()).toEqual([MOVIES_URL, EXTRAS_URL, KITSU_URL]);
  });

  it("restores a removed addon to its place with its settings", async () => {
    const { engine, urls } = await threeInstalled();
    await engine.update(EXTRAS_URL, { customName: "Mine" });
    const removed = engine.list()[1]!;
    await engine.remove(EXTRAS_URL);
    await engine.restore(removed, 1);
    await engine.restore(removed, 1); // already back: no duplicate
    expect(urls()).toEqual([MOVIES_URL, EXTRAS_URL, KITSU_URL]);
    expect(engine.list()[1]?.customName).toBe("Mine");
  });
});
