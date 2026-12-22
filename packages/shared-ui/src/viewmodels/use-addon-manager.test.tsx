// SPDX-License-Identifier: AGPL-3.0-or-later
// useAddonManager over the real addon engine, with an in-memory store and a
// table of manifests standing in for the network. The engine's own rules are
// tested in core; this covers list syncing, questions, notices, error labels
// and the double-submit guard.

import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { createAddonEngine } from "@shrimpler/core";
import type { Core, HttpAdapter, StorageAdapter } from "@shrimpler/core";
import { CoreProvider } from "../context/core-context";
import { labels } from "../labels/index";
import { useAddonManager } from "./use-addon-manager";

const A = "https://a.example/manifest.json";
const A2 = "https://a.example/cfg/manifest.json";
const B = "https://b.example/manifest.json";

const manifest = (id: string, extra: object = {}) => ({
  id,
  name: id.toUpperCase(),
  version: "1.0.0",
  resources: ["stream"],
  types: ["movie"],
  ...extra,
});

function memoryStorage(): StorageAdapter {
  const store = new Map<string, unknown>();
  return {
    get: <T,>(key: string) => Promise.resolve((store.get(key) ?? null) as T),
    set: (key, value) => {
      store.set(key, structuredClone(value));
      return Promise.resolve();
    },
    delete: (key) => {
      store.delete(key);
      return Promise.resolve();
    },
    keys: () => Promise.resolve([...store.keys()]),
  };
}

async function setup(preinstalled: string[] = []) {
  const table: Record<string, unknown> = {
    [A]: manifest("a"),
    [A2]: manifest("a"),
    [B]: manifest("b"),
  };
  const calls: string[] = [];
  const get: HttpAdapter["get"] = (url) => {
    calls.push(url);
    if (url.startsWith("https://down.example")) {
      return Promise.reject(new TypeError("Failed to fetch"));
    }
    const ok = url in table;
    return Promise.resolve({
      ok,
      status: ok ? 200 : 404,
      text: () => Promise.resolve(""),
      json: <T,>() => Promise.resolve(table[url] as T),
    });
  };
  const engine = await createAddonEngine({
    http: { get, post: get },
    storage: memoryStorage(),
  });
  for (const url of preinstalled) {
    await engine.install(url);
  }
  calls.length = 0;
  const core = { addons: engine } as unknown as Core;
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(CoreProvider, { core, children });
  const { result } = renderHook(() => useAddonManager(), { wrapper });
  const urls = () => result.current.addons.map((a) => a.manifestUrl);
  return { result, table, calls, urls };
}

describe("useAddonManager", () => {
  it("seeds the list synchronously from the engine", async () => {
    const { result, urls } = await setup([A]);
    expect(urls()).toEqual([A]);
    expect(result.current.installError).toBeNull();
    expect(result.current.isInstalling).toBe(false);
  });

  it("adds a link in one step, fetching once, and says so", async () => {
    const { result, urls, calls } = await setup();
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.submitLink("a.example");
    });
    expect(ok).toBe(true);
    expect(urls()).toEqual([A]);
    expect(calls).toEqual([A]);
    expect(result.current.notice?.kind).toBe("added");
  });

  it("reports a link that is already installed as refreshed, not added", async () => {
    const { result, urls } = await setup([A]);
    await act(async () => void (await result.current.submitLink(A)));
    expect(urls()).toEqual([A]);
    expect(result.current.question).toBeNull();
    expect(result.current.notice?.kind).toBe("refreshed");
  });

  it.each([
    ["nonsense", labels.addonErrorInvalidLink],
    ["https://down.example/manifest.json", labels.addonErrorUnreachable],
    ["https://gone.example/manifest.json", labels.addonErrorNotAnAddon],
    ["https://page.example/manifest.json", labels.addonErrorNotAnAddon],
  ])("explains why %s failed", async (link, message) => {
    const { result, table, urls } = await setup();
    table["https://page.example/manifest.json"] = { hello: true };
    let ok: boolean | undefined;
    await act(async () => {
      ok = await result.current.submitLink(link);
    });
    expect(ok).toBe(false);
    expect(result.current.installError).toBe(message);
    expect(urls()).toEqual([]);
    act(() => result.current.clearError());
    expect(result.current.installError).toBeNull();
  });

  it("asks before adding a second copy, and can update the first instead", async () => {
    const { result, urls } = await setup([A, B]);
    await act(async () => void (await result.current.submitLink(A2)));
    expect(result.current.question).toMatchObject({ kind: "similar" });
    expect(urls()).toEqual([A, B]);
    await act(() => result.current.updateExisting(A));
    expect(urls()).toEqual([A2, B]);
    expect(result.current.question).toBeNull();
    expect(result.current.notice?.kind).toBe("replaced");
  });

  const unconfigured = manifest("a", {
    behaviorHints: { configurationRequired: true },
  });

  it("never offers to update a working copy to a link that isn't set up", async () => {
    const { result, table, urls } = await setup([A2]);
    table[A] = unconfigured;
    await act(async () => void (await result.current.submitLink(A)));
    expect(result.current.question).toMatchObject({ kind: "setup" });
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.changeLink(A2, A);
    });
    expect(outcome).toEqual({ ok: false, error: labels.addonErrorNeedsSetup });
    expect(urls()).toEqual([A2]);
  });

  it("still offers an update when the addon always asks for setup", async () => {
    const { result, table } = await setup();
    table[A] = table[A2] = unconfigured;
    await act(async () => void (await result.current.addByUrl(A)));
    await act(async () => void (await result.current.submitLink(A2)));
    expect(result.current.question).toMatchObject({ kind: "similar" });
  });

  it("undoes a link change, keeping choices made since", async () => {
    const { result, urls } = await setup([A, B]);
    await act(async () => void (await result.current.changeLink(A, A2)));
    expect(urls()).toEqual([A2, B]);
    await act(() => result.current.update(A2, { customName: "Mine" }));
    await act(() => result.current.move(A2, 1));
    await act(() => result.current.undo());
    expect(urls()).toEqual([B, A]);
    expect(result.current.addons[1]?.customName).toBe("Mine");
  });

  it("undoes a swap to a different addon with the original's settings", async () => {
    const { result, urls } = await setup([A]);
    await act(() => result.current.update(A, { customName: "Mine" }));
    await act(async () => void (await result.current.changeLink(A, B)));
    expect(result.current.addons[0]?.customName).toBeUndefined();
    await act(() => result.current.undo());
    expect(urls()).toEqual([A]);
    expect(result.current.addons[0]?.customName).toBe("Mine");
  });

  it("asks when setup is required, and can add anyway", async () => {
    const { result, table, urls } = await setup();
    table[A] = manifest("a", {
      behaviorHints: { configurationRequired: true },
    });
    await act(async () => void (await result.current.submitLink(A)));
    expect(result.current.question).toMatchObject({ kind: "setup" });
    expect(urls()).toEqual([]);
    await act(() => result.current.addAnyway());
    expect(urls()).toEqual([A]);
  });

  it("removes with undo, back in the same place", async () => {
    const { result, urls } = await setup([A, B]);
    await act(() => result.current.remove(A));
    expect(urls()).toEqual([B]);
    expect(result.current.notice?.kind).toBe("removed");
    await act(() => result.current.undo());
    expect(urls()).toEqual([A, B]);
    expect(result.current.notice).toBeNull();
  });

  it("syncs the list after toggling, updating and moving", async () => {
    const { result, urls } = await setup([A, B]);
    await act(() => result.current.setEnabled(A, false));
    expect(result.current.addons[0]?.enabled).toBe(false);
    await act(() => result.current.update(A, { customName: "Mine" }));
    expect(result.current.addons[0]?.customName).toBe("Mine");
    await act(() => result.current.move(A, 1));
    expect(urls()).toEqual([B, A]);
  });

  it("returns a label when a new link can't be used", async () => {
    const { result } = await setup([A, B]);
    let outcome: unknown;
    await act(async () => {
      outcome = await result.current.changeLink(A, B);
    });
    expect(outcome).toEqual({ ok: false, error: labels.addonErrorDuplicate });
  });

  it("checks every addon independently", async () => {
    const { result, table } = await setup([A, B]);
    delete table[B];
    await act(() => result.current.check());
    expect(result.current.checks).toEqual({ [A]: "ok", [B]: "failed" });
  });

  it("ignores a second add while one is running", async () => {
    const { result, calls, urls } = await setup();
    let outcomes: boolean[] = [];
    act(() => {
      void Promise.all([
        result.current.addByUrl(A),
        result.current.addByUrl(B),
      ]).then((r) => (outcomes = r));
    });
    expect(result.current.isInstalling).toBe(true);
    await waitFor(() => expect(outcomes).toEqual([true, false]));
    expect(calls).toEqual([A]);
    expect(urls()).toEqual([A]);
    expect(result.current.isInstalling).toBe(false);
  });
});
