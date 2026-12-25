// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it, vi } from "vitest";
import type { HttpResponse } from "../adapters/http";
import { createTtlCache } from "../cache";
import { createSegmentService } from "./segment-service";

function setup(body: unknown, status = 200, baseUrl?: string | null) {
  const store = new Map<string, unknown>();
  let now = 0;
  const get = vi.fn((_url: string) =>
    Promise.resolve({
      status,
      ok: status === 200,
      json: () => Promise.resolve(body),
    } as unknown as HttpResponse),
  );
  const service = createSegmentService({
    http: { get },
    baseUrl,
    cache: createTtlCache({
      now: () => now,
      storage: {
        get: <T>(key: string) =>
          Promise.resolve((store.get(key) as T | undefined) ?? null),
        set: (key, value) => Promise.resolve(void store.set(key, value)),
        delete: (key) => Promise.resolve(void store.delete(key)),
        keys: () => Promise.resolve([...store.keys()]),
      },
    }),
    metadata: {
      resolveStreamId: (id) => Promise.resolve(id.replace("tmdb:7", "tt7")),
    },
  });
  return { service, get, passDays: (days: number) => (now += days * 864e5) };
}

const INTRO = { start_ms: 61_500, end_ms: 90_000, confidence: 1 };

describe("SegmentService (ADR-0032)", () => {
  it("asks for an episode by its IMDb id, once", async () => {
    const { service, get } = setup({ intro: INTRO, recap: null, outro: null });
    const segments = await service.getSegments("tmdb:7:2:5");
    expect(segments).toEqual({ intro: { startSec: 61.5, endSec: 90 } });
    await service.getSegments("tt7:2:5");
    expect(get).toHaveBeenCalledOnce();
    expect(get.mock.calls[0]![0]).toMatch(
      /\/segments\?imdb_id=tt7&season=2&episode=5$/,
    );
  });

  it("asks a relay instead, or nobody", async () => {
    const relayed = setup({ intro: INTRO }, 200, "https://relay.example");
    await relayed.service.getSegments("tt7:2:5");
    expect(relayed.get.mock.calls[0]![0]).toBe(
      "https://relay.example/segments?imdb_id=tt7&season=2&episode=5",
    );
    const none = setup({ intro: INTRO }, 200, null);
    expect(await none.service.getSegments("tt7:2:5")).toEqual({});
    expect(none.get).not.toHaveBeenCalled();
  });

  it("asks again soon about an episode without times", async () => {
    const { service, get, passDays } = setup({ intro: null });
    expect(await service.getSegments("tt7:1:1")).toEqual({});
    passDays(1);
    await service.getSegments("tt7:1:1");
    expect(get).toHaveBeenCalledTimes(2);
  });

  it("doesn't ask about films, specials or ids from elsewhere", async () => {
    const { service, get } = setup({});
    for (const id of ["tt7", "tt7:0:1", "kitsu:12:1:5"]) {
      expect(await service.getSegments(id)).toEqual({});
    }
    expect(get).not.toHaveBeenCalled();
  });

  it("leaves out times that make no sense", async () => {
    const { service } = setup({
      intro: { start_ms: 9000, end_ms: 9000 },
      recap: { start_ms: "0", end_ms: 5 },
      outro: "soon",
    });
    expect(await service.getSegments("tt7:1:1")).toEqual({});
  });

  it("goes without when the service fails, and doesn't remember that", async () => {
    const { service, get } = setup({}, 500);
    expect(await service.getSegments("tt7:1:1")).toEqual({});
    await service.getSegments("tt7:1:1");
    expect(get).toHaveBeenCalledTimes(2);
  });
});
