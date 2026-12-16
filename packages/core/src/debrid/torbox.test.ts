// SPDX-License-Identifier: AGPL-3.0-or-later
// TorBoxProvider tests: a route-table HttpAdapter returns canned TorBox
// envelopes and records requests, so we can assert the Bearer header, the
// query-token on requestdl, file selection, polling and cache checks. Plain
// Node, no network (§2.2).

import { describe, expect, it } from "vitest";
import type { HttpAdapter, HttpOpts, HttpResponse } from "../adapters/http";
import { TorBoxProvider } from "./torbox";

interface RecordedCall {
  method: "GET" | "POST";
  url: string;
  body?: unknown;
  opts?: HttpOpts;
}

/** Routes match on the URL without its query string; an array answers one
 *  element per call (the last repeats). */
function mockHttp(routes: Record<string, unknown>): HttpAdapter & {
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const cursors: Record<string, number> = {};
  const respond = (url: string): Promise<HttpResponse> => {
    const path = url.split("?")[0]!;
    const hit = Object.prototype.hasOwnProperty.call(routes, path);
    let body = routes[path];
    if (Array.isArray(body)) {
      const seq = body;
      const i = Math.min(cursors[path] ?? 0, seq.length - 1);
      cursors[path] = (cursors[path] ?? 0) + 1;
      body = seq[i];
    }
    return Promise.resolve({
      status: hit ? 200 : 404,
      ok: hit,
      text: () => Promise.resolve(JSON.stringify(body)),
      json: <T>() => Promise.resolve(body as T),
    });
  };
  return {
    calls,
    get: (url, opts) => {
      calls.push({ method: "GET", url, opts });
      return respond(url);
    },
    post: (url, body, opts) => {
      calls.push({ method: "POST", url, body, opts });
      return respond(url);
    },
  };
}

const TOKEN = "tb-key";
const BASE = "https://api.torbox.app/v1/api";
const HASH = "abcdef0123456789abcdef0123456789abcdef01";
const noWait = (): Promise<void> => Promise.resolve();

function ok<T>(data: T) {
  return { success: true, error: null, detail: "", data };
}

const READY = ok({
  id: 7,
  download_finished: true,
  download_present: true,
  files: [
    { id: 0, short_name: "sample.mkv", size: 10 },
    { id: 1, short_name: "Movie.mkv", size: 1000 },
    { id: 2, short_name: "Movie.nfo", size: 5000 },
  ],
});

describe("TorBoxProvider.resolve", () => {
  it("adds the magnet, picks the largest video, and requests its link", async () => {
    const http = mockHttp({
      [`${BASE}/torrents/createtorrent`]: ok({ torrent_id: 7, hash: HASH }),
      [`${BASE}/torrents/myitem`]: READY,
      [`${BASE}/torrents/requestdl`]: ok("https://cdn.example/movie.mkv"),
    });
    const provider = new TorBoxProvider({ http, token: TOKEN, wait: noWait });

    const result = await provider.resolve({ infoHash: HASH });

    expect(result).toEqual({
      url: "https://cdn.example/movie.mkv",
      cached: true,
    });
    const create = http.calls[0]!;
    expect(create.method).toBe("POST");
    expect(create.body).toEqual({ magnet: `magnet:?xt=urn:btih:${HASH}` });
    expect(create.opts?.form).toBe(true);
    expect(create.opts?.headers).toEqual({ authorization: `Bearer ${TOKEN}` });

    const item = http.calls[1]!;
    expect(item.url).toContain("id=7");
    expect(item.opts?.headers).toEqual({ authorization: `Bearer ${TOKEN}` });

    const dl = http.calls[2]!;
    expect(dl.url).toContain("torrent_id=7");
    expect(dl.url).toContain("file_id=1");
    expect(dl.url).toContain(`token=${TOKEN}`);
    expect(dl.opts?.headers).toBeUndefined();
  });

  it("honours fileIdx as an index into the file list", async () => {
    const http = mockHttp({
      [`${BASE}/torrents/createtorrent`]: ok({ torrent_id: 7 }),
      [`${BASE}/torrents/myitem`]: READY,
      [`${BASE}/torrents/requestdl`]: ok("https://cdn.example/x"),
    });
    const provider = new TorBoxProvider({ http, token: TOKEN, wait: noWait });

    await provider.resolve({ magnet: "magnet:?xt=urn:btih:x", fileIdx: 0 });

    expect(http.calls.at(-1)!.url).toContain("file_id=0");
  });

  it("polls until the files are ready", async () => {
    const pending = ok({ id: 7, download_finished: false, files: null });
    const http = mockHttp({
      [`${BASE}/torrents/createtorrent`]: ok({ torrent_id: 7 }),
      [`${BASE}/torrents/myitem`]: [pending, pending, READY],
      [`${BASE}/torrents/requestdl`]: ok("https://cdn.example/x"),
    });
    const provider = new TorBoxProvider({ http, token: TOKEN, wait: noWait });

    expect(await provider.resolve({ infoHash: HASH })).not.toBeNull();
    const polls = http.calls.filter((c) => c.url.includes("/myitem"));
    expect(polls).toHaveLength(3);
  });

  it("gives up after maxPolls when the torrent isn't cached", async () => {
    const pending = ok({ id: 7, download_finished: false, files: null });
    const http = mockHttp({
      [`${BASE}/torrents/createtorrent`]: ok({ torrent_id: 7 }),
      [`${BASE}/torrents/myitem`]: pending,
    });
    const provider = new TorBoxProvider({
      http,
      token: TOKEN,
      wait: noWait,
      maxPolls: 2,
    });

    expect(await provider.resolve({ infoHash: HASH })).toBeNull();
    expect(http.calls.filter((c) => c.url.includes("/myitem"))).toHaveLength(3);
  });

  it("returns null when TorBox refuses the torrent", async () => {
    const http = mockHttp({
      [`${BASE}/torrents/createtorrent`]: {
        success: false,
        error: "ACTIVE_LIMIT",
        detail: "",
        data: null,
      },
    });
    const provider = new TorBoxProvider({ http, token: TOKEN, wait: noWait });
    expect(await provider.resolve({ infoHash: HASH })).toBeNull();
  });

  it("returns null for a bare url (nothing for TorBox to resolve)", async () => {
    const http = mockHttp({});
    const provider = new TorBoxProvider({ http, token: TOKEN, wait: noWait });
    expect(await provider.resolve({ url: "https://host/file" })).toBeNull();
    expect(http.calls).toHaveLength(0);
  });
});

describe("TorBoxProvider.checkCached", () => {
  it("marks hashes present in an object-format reply", async () => {
    const other = "1111111111111111111111111111111111111111";
    const http = mockHttp({
      [`${BASE}/torrents/checkcached`]: ok({
        [HASH]: { name: "Movie", size: 1, hash: HASH },
      }),
    });
    const provider = new TorBoxProvider({ http, token: TOKEN });

    const result = await provider.checkCached([HASH.toUpperCase(), other]);

    expect(result).toEqual({ [HASH]: true, [other]: false });
    expect(http.calls[0]!.url).toContain("format=object");
  });

  it("accepts a list-format reply", async () => {
    const http = mockHttp({
      [`${BASE}/torrents/checkcached`]: ok([{ hash: HASH }]),
    });
    const provider = new TorBoxProvider({ http, token: TOKEN });
    expect(await provider.checkCached([HASH])).toEqual({ [HASH]: true });
  });

  it("splits large requests into batches of 100", async () => {
    const http = mockHttp({ [`${BASE}/torrents/checkcached`]: ok(null) });
    const provider = new TorBoxProvider({ http, token: TOKEN });
    const hashes = Array.from({ length: 150 }, (_, i) =>
      i.toString(16).padStart(40, "0"),
    );

    const result = await provider.checkCached(hashes);

    expect(http.calls).toHaveLength(2);
    expect(Object.values(result).every((v) => v === false)).toBe(true);
  });

  it("degrades to not-cached on failure", async () => {
    const http = mockHttp({});
    const provider = new TorBoxProvider({ http, token: TOKEN });
    expect(await provider.checkCached([HASH])).toEqual({ [HASH]: false });
  });
});
