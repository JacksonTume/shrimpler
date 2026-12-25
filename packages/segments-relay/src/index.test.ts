// SPDX-License-Identifier: AGPL-3.0-or-later
// The relay passes on one kind of lookup, for the listed websites only.

import { afterEach, describe, expect, it, vi } from "vitest";
import relay from "./index";

const APP = "https://player.example";
const LOOKUP = "/segments?imdb_id=tt7&season=2&episode=5";

function ask(
  path: string,
  { origin = APP as string | null, method = "GET" } = {},
  allowed: string | undefined = `https://other.example, ${APP}/`,
) {
  const headers: Record<string, string> = { cookie: "secret=1" };
  if (origin !== null) headers["origin"] = origin;
  return relay.fetch(
    new Request(`https://relay.example${path}`, { method, headers }),
    { ALLOWED_ORIGINS: allowed },
  );
}

function stubUpstream(answer: () => Promise<Response>) {
  const upstream = vi.fn((_url: string, _init?: RequestInit) => answer());
  vi.stubGlobal("fetch", upstream);
  return upstream;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("segments relay (ADR-0035)", () => {
  it("passes the lookup on, and lets the app read the answer", async () => {
    const upstream = stubUpstream(() =>
      Promise.resolve(Response.json({ intro: null })),
    );
    const response = await ask(`${LOOKUP}&extra=1`);
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(APP);
    expect(response.headers.get("vary")).toBe("Origin");
    expect(await response.json()).toEqual({ intro: null });

    expect(upstream).toHaveBeenCalledOnce();
    const [url, init] = upstream.mock.calls[0]!;
    expect(url).toMatch(/\/segments\?imdb_id=tt7&season=2&episode=5$/);
    expect(init?.headers).toBeUndefined();
  });

  it.each([
    ["another website", "https://evil.example", undefined],
    ["a request without a website", null, undefined],
    ["every website when none is listed", APP, ""],
  ])("refuses %s", async (_who, origin, allowed) => {
    const upstream = stubUpstream(() => Promise.resolve(Response.json({})));
    const response = await ask(LOOKUP, { origin }, allowed);
    expect(response.status).toBe(403);
    expect(response.headers.has("access-control-allow-origin")).toBe(false);
    expect(upstream).not.toHaveBeenCalled();
  });

  it.each([
    ["/", 404],
    ["/submit", 404],
    ["/segments", 400],
    ["/segments?imdb_id=tt7%26x&season=2&episode=5", 400],
    ["/segments?imdb_id=tt7&season=0&episode=5", 400],
    ["/segments?imdb_id=tt7&season=2&episode=-1", 400],
  ])("doesn't pass on %s", async (path, status) => {
    const upstream = stubUpstream(() => Promise.resolve(Response.json({})));
    expect((await ask(path)).status).toBe(status);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("only reads", async () => {
    const upstream = stubUpstream(() => Promise.resolve(Response.json({})));
    expect((await ask(LOOKUP, { method: "POST" })).status).toBe(405);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("says when IntroDB fails, in a way the app can read", async () => {
    for (const answer of [
      () => Promise.resolve(new Response("", { status: 500 })),
      () => Promise.reject(new TypeError("down")),
    ]) {
      stubUpstream(answer);
      const response = await ask(LOOKUP);
      expect(response.status).toBe(502);
      expect(response.headers.get("access-control-allow-origin")).toBe(APP);
      expect(response.headers.has("cache-control")).toBe(false);
    }
  });
});
