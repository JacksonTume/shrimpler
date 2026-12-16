// SPDX-License-Identifier: AGPL-3.0-or-later
// useAddonBoard + useAddonCatalog against a fake DiscoveryService.

import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type {
  AddonCatalogRef,
  Core,
  DiscoveryService,
  MetaPreview,
} from "@shrimpler/core";
import { CoreProvider } from "../context/core-context";
import { labels } from "../labels/index";
import { useAddonBoard } from "./use-addon-board";
import { useAddonCatalog } from "./use-addon-catalog";

const REF: AddonCatalogRef = {
  manifestUrl: "a",
  addonName: "A",
  type: "movie",
  id: "top",
  name: "Top",
  genres: [],
};

function meta(id: string): MetaPreview {
  return { id, type: "movie", name: id };
}

function wrap(discovery: Partial<DiscoveryService>) {
  const core = { discovery } as unknown as Core;
  return ({ children }: { children: ReactNode }) =>
    createElement(CoreProvider, { core, children });
}

describe("useAddonBoard", () => {
  it("loads the board rows", async () => {
    const wrapper = wrap({
      loadBoard: () =>
        Promise.resolve([{ catalog: REF, items: [meta("tt1")] }]),
    });
    const { result } = renderHook(() => useAddonBoard(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.rows).toHaveLength(1);
  });

  it("surfaces a neutral error", async () => {
    const wrapper = wrap({ loadBoard: () => Promise.reject(new Error("x")) });
    const { result } = renderHook(() => useAddonBoard(), { wrapper });
    await waitFor(() => expect(result.current.error).toBe(labels.browseError));
  });
});

describe("useAddonCatalog", () => {
  it("pages with skip = items shown and stops on an empty page", async () => {
    const pages = [[meta("tt1"), meta("tt2")], [meta("tt2"), meta("tt3")], []];
    const getPage = vi.fn(() => Promise.resolve(pages.shift() ?? []));
    const wrapper = wrap({ findCatalog: () => REF, getPage });
    const { result } = renderHook(
      () => useAddonCatalog("a", "movie", "top", "Drama"),
      { wrapper },
    );

    await waitFor(() => expect(result.current.items).toHaveLength(2));
    expect(result.current.catalog).toEqual(REF);
    expect(getPage).toHaveBeenLastCalledWith(REF, { skip: 0, genre: "Drama" });

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.items).toHaveLength(3));
    expect(getPage).toHaveBeenLastCalledWith(REF, { skip: 2, genre: "Drama" });
    expect(result.current.hasMore).toBe(true);

    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.hasMore).toBe(false));
    expect(result.current.items.map((m) => m.id)).toEqual([
      "tt1",
      "tt2",
      "tt3",
    ]);
  });

  it("reports a missing catalog without fetching", async () => {
    const getPage = vi.fn();
    const wrapper = wrap({ findCatalog: () => undefined, getPage });
    const { result } = renderHook(
      () => useAddonCatalog("gone", "movie", "top"),
      { wrapper },
    );
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.catalog).toBeNull();
    expect(getPage).not.toHaveBeenCalled();
  });
});
