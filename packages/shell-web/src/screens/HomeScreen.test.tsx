// SPDX-License-Identifier: AGPL-3.0-or-later
// Integration test for the home screen's continue-watching row against a fake
// Library, with the real focus engine initialized. Verifies the row renders from
// stored progress and that selecting a card navigates to the detail screen, plus
// that the Live TV tiles follow the IPTV feature gate (features.ts).

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoreProvider, labels } from "@shrimpler/shared-ui";
import type {
  AddonCatalogRow,
  Core,
  Library,
  ProgressEntry,
} from "@shrimpler/core";
import { destroyFocusEngine, initFocusEngine } from "../focus";
import type { Route } from "../navigation";
import { HomeScreen } from "./HomeScreen";

function fakeLibrary(entries: ProgressEntry[]): Library {
  return {
    recordProgress: vi.fn(() => Promise.resolve()),
    getEntry: vi.fn(() => Promise.resolve(null)),
    listContinueWatching: vi.fn(() => Promise.resolve(entries)),
    remove: vi.fn(() => Promise.resolve()),
    getWatchedIds: vi.fn(() => Promise.resolve<string[]>([])),
    setWatched: vi.fn(() => Promise.resolve()),
    listWatched: vi.fn(() => Promise.resolve([])),
    withoutWatched: (titles) => Promise.resolve([...titles]),
    isSaved: vi.fn(() => Promise.resolve(false)),
    setSaved: vi.fn(() => Promise.resolve()),
    listSaved: vi.fn(() => Promise.resolve([])),
  };
}

function renderHome(
  entries: ProgressEntry[],
  onNavigate: (r: Route) => void,
  board: AddonCatalogRow[] = [],
) {
  const core = {
    library: fakeLibrary(entries),
    adapters: { storage: { get: () => Promise.resolve(null) } },
    discovery: { loadBoard: () => Promise.resolve(board) },
  } as unknown as Core;
  return render(
    <CoreProvider core={core}>
      <HomeScreen onNavigate={onNavigate} />
    </CoreProvider>,
  );
}

const entry = (over: Partial<ProgressEntry>): ProgressEntry => ({
  id: over.id ?? "tt1",
  playableId: over.playableId ?? over.id ?? "tt1",
  type: over.type ?? "movie",
  positionSec: 300,
  durationSec: 6000,
  updatedAt: 1,
  ...over,
});

describe("HomeScreen continue-watching", () => {
  beforeEach(() => {
    initFocusEngine();
  });
  afterEach(() => {
    cleanup();
    destroyFocusEngine();
    vi.restoreAllMocks();
  });

  it("renders a continue-watching card and navigates to detail on select", async () => {
    const onNavigate = vi.fn();
    renderHome([entry({ id: "tt1", name: "A Film" })], onNavigate);

    const card = await screen.findByRole("button", { name: /^A Film/ });
    fireEvent.click(card);
    expect(onNavigate).toHaveBeenCalledWith({
      screen: "detail",
      id: "tt1",
      type: "movie",
      autoPlay: "tt1",
    });
  });

  it("marks an episode that is next, without a progress bar", async () => {
    renderHome(
      [
        entry({ id: "tt1", name: "A Film" }),
        entry({ id: "tt2", type: "series", name: "A Show", positionSec: 0 }),
      ],
      vi.fn(),
    );
    const started = await screen.findByRole("button", { name: /^A Film/ });
    expect(started.textContent).not.toContain(labels.upNext);
    const next = screen.getByText("A Show").closest("button");
    expect(next?.textContent).toContain(labels.upNext);
  });

  it("resumes a series at its episode", async () => {
    const onNavigate = vi.fn();
    renderHome(
      [
        entry({
          id: "tt2",
          playableId: "tt2:1:3",
          type: "series",
          name: "A Show",
          season: 1,
          episode: 3,
        }),
      ],
      onNavigate,
    );
    fireEvent.click(await screen.findByRole("button", { name: /^A Show/ }));
    expect(onNavigate).toHaveBeenCalledWith({
      screen: "detail",
      id: "tt2",
      type: "series",
      autoPlay: "tt2:1:3",
    });
  });

  it("removes an entry", async () => {
    const library = fakeLibrary([entry({ id: "tt1", name: "A Film" })]);
    render(
      <CoreProvider
        core={
          {
            library,
            adapters: { storage: { get: () => Promise.resolve(null) } },
            discovery: { loadBoard: () => Promise.resolve([]) },
          } as unknown as Core
        }
      >
        <HomeScreen onNavigate={() => {}} />
      </CoreProvider>,
    );
    fireEvent.click(
      await screen.findByRole("button", {
        name: `${labels.removeFromContinue}: A Film`,
      }),
    );
    await waitFor(() => expect(library.remove).toHaveBeenCalledWith("tt1"));
  });

  it("omits the row when there is no progress", async () => {
    renderHome([], () => {});
    // The section heading never appears for an empty list.
    await waitFor(() =>
      expect(screen.queryByText(labels.continueWatching)).toBeNull(),
    );
  });
});

describe("HomeScreen IPTV gate", () => {
  beforeEach(() => {
    initFocusEngine();
  });
  afterEach(() => {
    cleanup();
    destroyFocusEngine();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("hides the Live TV tiles by default (subsystem gated off)", () => {
    renderHome([], () => {});
    // Assert on the hint, not the card title — the title and the tile share the
    // "Live TV" string, so a text match on it is ambiguous once rendered.
    expect(screen.queryByText(labels.homeLiveHint)).toBeNull();
    expect(screen.queryByRole("button", { name: labels.liveTv })).toBeNull();
    // Search stays reachable — the gate is IPTV-only.
    expect(
      screen.getByRole("button", { name: labels.searchTitle }),
    ).toBeDefined();
  });

  it("shows them when VITE_IPTV_ENABLED opts in", () => {
    vi.stubEnv("VITE_IPTV_ENABLED", "true");
    const onNavigate = vi.fn();
    renderHome([], onNavigate);

    expect(screen.getByText(labels.homeLiveHint)).toBeDefined();
    fireEvent.click(screen.getByRole("button", { name: labels.liveTv }));
    expect(onNavigate).toHaveBeenCalledWith({
      screen: "categories",
      catalogType: "tv",
      catalogId: "iptv:live",
      title: labels.liveTv,
    });
  });
});

describe("HomeScreen addon rows", () => {
  beforeEach(() => initFocusEngine());
  afterEach(() => {
    cleanup();
    destroyFocusEngine();
  });

  const row: AddonCatalogRow = {
    catalog: {
      manifestUrl: "https://addon.example/manifest.json",
      addonName: "My Addon",
      type: "movie",
      id: "top",
      name: "Top Movies",
      genres: [],
    },
    items: [{ id: "tt1", type: "movie", name: "Heat" }],
  };

  it("renders a row per catalog with See all and opens detail", async () => {
    const onNavigate = vi.fn();
    renderHome([], onNavigate, [row]);

    await screen.findByText("Top Movies");
    expect(screen.getByText("My Addon")).toBeDefined();

    fireEvent.click(screen.getByText("Heat"));
    expect(onNavigate).toHaveBeenLastCalledWith({
      screen: "detail",
      id: "tt1",
      type: "movie",
    });

    fireEvent.click(screen.getByRole("button", { name: labels.seeAll }));
    expect(onNavigate).toHaveBeenLastCalledWith({
      screen: "browse",
      manifestUrl: "https://addon.example/manifest.json",
      catalogType: "movie",
      catalogId: "top",
    });
  });
});
