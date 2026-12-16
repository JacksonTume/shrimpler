// SPDX-License-Identifier: AGPL-3.0-or-later
// Unit test for the useDebridSettings view-model against a fake StorageAdapter
// and an injected reloadCore: seeding (incl. the legacy Real-Debrid token),
// provider choice, save, clear, the none/blank delete path, and the active
// provider — no real storage or core.

import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Core, DebridProvider, StorageAdapter } from "@shrimpler/core";
import { CoreProvider } from "../context/core-context";
import {
  DEBRID_SETTINGS_STORAGE_KEY,
  LEGACY_REAL_DEBRID_TOKEN_STORAGE_KEY,
} from "@shrimpler/core";
import { DEBRID_CHOICES, useDebridSettings } from "./use-debrid-settings";

function memoryStorage(seed: Record<string, unknown> = {}): StorageAdapter {
  const map = new Map<string, string>(
    Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)]),
  );
  return {
    get: <T,>(key: string) =>
      Promise.resolve(
        map.has(key) ? (JSON.parse(map.get(key) as string) as T) : null,
      ),
    set: (key: string, value: unknown) => {
      map.set(key, JSON.stringify(value));
      return Promise.resolve();
    },
    delete: (key: string) => {
      map.delete(key);
      return Promise.resolve();
    },
    keys: (prefix = "") =>
      Promise.resolve([...map.keys()].filter((k) => k.startsWith(prefix))),
  };
}

function fakeDebrid(id = "torbox"): DebridProvider {
  return { id } as unknown as DebridProvider;
}

function renderSettings(options: {
  storage: StorageAdapter;
  debrid?: DebridProvider;
  reloadCore?: () => Promise<void>;
}) {
  const reloadCore = options.reloadCore ?? vi.fn(() => Promise.resolve());
  const core = {
    adapters: { storage: options.storage },
    debrid: options.debrid,
  } as unknown as Core;
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(CoreProvider, { core, children });
  const view = renderHook(() => useDebridSettings(reloadCore), { wrapper });
  return { ...view, reloadCore };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("useDebridSettings", () => {
  it("offers none plus every provider", () => {
    expect(DEBRID_CHOICES).toEqual(["none", "real-debrid", "torbox"]);
  });

  it("seeds provider and key from the stored setting", async () => {
    const { result } = renderSettings({
      storage: memoryStorage({
        [DEBRID_SETTINGS_STORAGE_KEY]: { provider: "torbox", token: "tb" },
      }),
    });
    await waitFor(() => expect(result.current.token).toBe("tb"));
    expect(result.current.provider).toBe("torbox");
  });

  it("seeds from a legacy Real-Debrid token", async () => {
    const { result } = renderSettings({
      storage: memoryStorage({ [LEGACY_REAL_DEBRID_TOKEN_STORAGE_KEY]: "rd" }),
    });
    await waitFor(() => expect(result.current.token).toBe("rd"));
    expect(result.current.provider).toBe("real-debrid");
  });

  it("reports the active provider from the core", () => {
    const withDebrid = renderSettings({
      storage: memoryStorage(),
      debrid: fakeDebrid("torbox"),
    });
    expect(withDebrid.result.current.hasDebrid).toBe(true);
    expect(withDebrid.result.current.activeProvider).toBe("torbox");

    const without = renderSettings({ storage: memoryStorage() });
    expect(without.result.current.hasDebrid).toBe(false);
    expect(without.result.current.activeProvider).toBeUndefined();
  });

  it("saves the chosen provider and trimmed key, then reloads", async () => {
    const storage = memoryStorage();
    const { result, reloadCore } = renderSettings({ storage });

    act(() => {
      result.current.setProvider("torbox");
      result.current.setToken("  key  ");
    });
    await act(async () => {
      await result.current.save();
    });

    await expect(storage.get(DEBRID_SETTINGS_STORAGE_KEY)).resolves.toEqual({
      provider: "torbox",
      token: "key",
    });
    expect(reloadCore).toHaveBeenCalledTimes(1);
    expect(result.current.justSaved).toBe(true);
  });

  it("saving with none or a blank key removes the setting", async () => {
    const storage = memoryStorage({
      [DEBRID_SETTINGS_STORAGE_KEY]: { provider: "torbox", token: "tb" },
    });
    const { result } = renderSettings({ storage });
    await waitFor(() => expect(result.current.provider).toBe("torbox"));

    act(() => result.current.setProvider("none"));
    await act(async () => {
      await result.current.save();
    });
    await expect(storage.get(DEBRID_SETTINGS_STORAGE_KEY)).resolves.toBeNull();
  });

  it("clear removes the setting, resets the fields, and reloads", async () => {
    const storage = memoryStorage({
      [DEBRID_SETTINGS_STORAGE_KEY]: { provider: "torbox", token: "tb" },
    });
    const { result, reloadCore } = renderSettings({ storage });
    await waitFor(() => expect(result.current.token).toBe("tb"));

    await act(async () => {
      await result.current.clear();
    });

    await expect(storage.get(DEBRID_SETTINGS_STORAGE_KEY)).resolves.toBeNull();
    expect(result.current.provider).toBe("none");
    expect(result.current.token).toBe("");
    expect(reloadCore).toHaveBeenCalledTimes(1);
    expect(result.current.justSaved).toBe(false);
  });
});
