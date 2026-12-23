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

/** `watched` ids are to be hidden; without it, the setting is off. */
function wrap(discovery: Partial<DiscoveryService>, watched?: string[]) {
  const core = {
    discovery,
    adapters: {
      storage: { get: () => Promise.resolve(watched !== undefined) },
    },
    library: {
      withoutWatched: (items: MetaPreview[]) =>
        Promise.resolve(items.filter(({ id }) => !watched?.includes(id))),
    },
  } as unknown as Core;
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

  it("leaves out watched titles when set, and keeps an emptied row", async () => {
    const items = [meta("tt1"), meta("tt2")];
    const wrapper = wrap(
      {
        loadBoard: () =>
          Promise.resolve([
            { catalog: REF, items },
            { catalog: REF, items: [meta("tt1")] },
          ]),
      },
      ["tt1"],
    );
    const { result } = renderHook(() => useAddonBoard(), { wrapper });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.rows.map((row) => row.items)).toEqual([
      [meta("tt2")],
      [],
    ]);
  });

  it("surfaces a neutral error", async () => {
    const wrapper = wrap({ loadBoard: () => Promise.reject(new Error("x")) });
    const { result } = renderHook(() => useAddonBoard(), { wrapper });
    await waitFor(() => expect(result.current.error).toBe(labels.browseError));
  });
});

describe("useAddonCatalog", () => {
  it("stops after a few pages of watched titles, and goes on when asked", async () => {
    let page = 0;
    const getPage = vi.fn(() => Promise.resolve([meta(`tt${++page}`)]));
    const watched = ["tt1", "tt2", "tt3", "tt4", "tt5"];
    const wrapper = wrap({ findCatalog: () => REF, getPage }, watched);
    const { result } = renderHook(() => useAddonCatalog("a", "movie", "top"), {
      wrapper,
    });
    await waitFor(() => expect(result.current.hasMore).toBe(true));
    expect(getPage).toHaveBeenCalledTimes(5);
    expect(result.current.items).toEqual([]);
    act(() => result.current.loadMore());
    await waitFor(() => expect(result.current.items).toEqual([meta("tt6")]));
  });

  it("goes on past a page of watched titles", async () => {
    const pages = [[meta("tt1"), meta("tt2")], [meta("tt3")], []];
    const getPage = vi.fn(() => Promise.resolve(pages.shift() ?? []));
    const wrapper = wrap({ findCatalog: () => REF, getPage }, ["tt1", "tt2"]);
    const { result } = renderHook(() => useAddonCatalog("a", "movie", "top"), {
      wrapper,
    });
    await waitFor(() => expect(result.current.isLoading).toBe(false));
    expect(result.current.items).toEqual([meta("tt3")]);
    expect(result.current.hiddenCount).toBe(2);
    // What is hidden still counts as shown to the add-on.
    expect(getPage).toHaveBeenLastCalledWith(REF, { skip: 2 });
  });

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
