// SPDX-License-Identifier: AGPL-3.0-or-later
// The addon catalog browse screen against a fake DiscoveryService: grid,
// genre filters, paging, opening detail with a Back route, and a catalog that
// no longer exists.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoreProvider, labels } from "@shrimpler/shared-ui";
import type {
  AddonCatalogRef,
  Core,
  DiscoveryService,
  MetaPreview,
} from "@shrimpler/core";
import {
  destroyFocusEngine,
  initBackHandling,
  initFocusEngine,
} from "../focus";
import { AddonCatalogScreen } from "./AddonCatalogScreen";

const URL = "https://addon.example/manifest.json";
const REF: AddonCatalogRef = {
  manifestUrl: URL,
  addonName: "My Addon",
  type: "movie",
  id: "top",
  name: "Top Movies",
  genres: ["Drama", "Comedy"],
};

function renderScreen(
  discovery: Partial<DiscoveryService>,
  onNavigate = vi.fn(),
  genre?: string,
) {
  const core = {
    discovery,
    adapters: { storage: { get: () => Promise.resolve(null) } },
  } as unknown as Core;
  render(
    <CoreProvider core={core}>
      <AddonCatalogScreen
        onNavigate={onNavigate}
        manifestUrl={URL}
        catalogType="movie"
        catalogId="top"
        genre={genre}
      />
    </CoreProvider>,
  );
  return onNavigate;
}

const HEAT: MetaPreview = { id: "tt1", type: "movie", name: "Heat" };

describe("AddonCatalogScreen", () => {
  let disposeBack: () => void;
  beforeEach(() => {
    initFocusEngine();
    disposeBack = initBackHandling();
  });
  afterEach(() => {
    cleanup();
    disposeBack();
    destroyFocusEngine();
  });

  it("shows the catalog, filters by genre, and opens detail", async () => {
    const onNavigate = renderScreen({
      findCatalog: () => REF,
      getPage: () => Promise.resolve([HEAT]),
    });

    await screen.findByText("Heat");
    expect(screen.getByText("Top Movies")).toBeDefined();
    expect(screen.getByText("My Addon")).toBeDefined();

    fireEvent.click(screen.getByRole("button", { name: "Drama" }));
    expect(onNavigate).toHaveBeenLastCalledWith(
      {
        screen: "browse",
        manifestUrl: URL,
        catalogType: "movie",
        catalogId: "top",
        genre: "Drama",
      },
      { replace: true },
    );

    fireEvent.click(screen.getByText("Heat"));
    expect(onNavigate).toHaveBeenLastCalledWith({
      screen: "detail",
      id: "tt1",
      type: "movie",
      back: {
        screen: "browse",
        manifestUrl: URL,
        catalogType: "movie",
        catalogId: "top",
        genre: undefined,
      },
    });
  });

  it("loads more on request", async () => {
    const getPage = vi
      .fn()
      .mockResolvedValueOnce([HEAT])
      .mockResolvedValueOnce([{ id: "tt2", type: "movie", name: "Ronin" }]);
    renderScreen({ findCatalog: () => REF, getPage });

    fireEvent.click(
      await screen.findByRole("button", { name: labels.loadMore }),
    );
    await screen.findByText("Ronin");
    expect(getPage).toHaveBeenLastCalledWith(REF, {
      skip: 1,
      genre: undefined,
    });
  });

  it("says when a page can't be loaded, and tries it again", async () => {
    const getPage = vi
      .fn()
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce([HEAT])
      .mockRejectedValueOnce(new Error("down"))
      .mockResolvedValueOnce([{ id: "tt2", type: "movie", name: "Ronin" }]);
    renderScreen({ findCatalog: () => REF, getPage });
    const press = (name: string) =>
      fireEvent.click(screen.getByRole("button", { name }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      labels.browseError,
    );
    expect(screen.queryByText(labels.browseEmpty)).toBeNull();
    press(labels.tryAgain);
    await screen.findByText("Heat");
    expect(screen.queryByRole("alert")).toBeNull();

    press(labels.loadMore);
    await screen.findByRole("alert");
    expect(screen.getByText("Heat")).toBeDefined();
    press(labels.tryAgain);
    await screen.findByText("Ronin");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(getPage).toHaveBeenLastCalledWith(REF, {
      skip: 1,
      genre: undefined,
    });
  });

  it("explains when the catalog is gone", async () => {
    renderScreen({ findCatalog: () => undefined, getPage: vi.fn() });
    await screen.findByText(labels.browseNotFound);
  });
});
