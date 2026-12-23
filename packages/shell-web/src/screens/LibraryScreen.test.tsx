// SPDX-License-Identifier: AGPL-3.0-or-later
// Library screen against a real Library in memory, with the real focus engine:
// filtering through the route, the remembered sort order, and the empty states.

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLibrary } from "@shrimpler/core";
import type { Core, StorageAdapter } from "@shrimpler/core";
import { CoreProvider, labels } from "@shrimpler/shared-ui";
import { destroyFocusEngine, initFocusEngine, setFocus } from "../focus";
import type { Route } from "../navigation";
import { LibraryScreen } from "./LibraryScreen";

function memoryStorage(): StorageAdapter {
  const store = new Map<string, unknown>();
  return {
    get: <T,>(key: string) =>
      Promise.resolve((store.get(key) as T | undefined) ?? null),
    set: (key, value) => Promise.resolve(void store.set(key, value)),
    delete: (key) => Promise.resolve(void store.delete(key)),
    keys: (prefix = "") =>
      Promise.resolve([...store.keys()].filter((k) => k.startsWith(prefix))),
  };
}

function coreWith(storage: StorageAdapter): Core {
  let tick = 0;
  const library = createLibrary({ storage, now: () => ++tick });
  return { library, adapters: { storage } } as unknown as Core;
}

/** Holds the route, as App does. */
function Host({ onLeave }: { onLeave: (route: Route) => void }) {
  const [route, setRoute] = useState<Route>({ screen: "library" });
  return (
    <LibraryScreen
      view={route.screen === "library" ? route.view : undefined}
      onNavigate={(next) =>
        next.screen === "library" ? setRoute(next) : onLeave(next)
      }
    />
  );
}

function renderLibrary(core: Core) {
  const onLeave = vi.fn();
  render(
    <CoreProvider core={core}>
      <Host onLeave={onLeave} />
    </CoreProvider>,
  );
  return onLeave;
}

const shown = () =>
  [...document.querySelectorAll("[data-item]")].map((el) =>
    el.getAttribute("data-item"),
  );
const press = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name }));

async function filledCore(): Promise<Core> {
  const core = coreWith(memoryStorage());
  const { library } = core;
  await library.setSaved({ id: "tt1", type: "movie", name: "Beta" }, true);
  await library.setSaved({ id: "tt2", type: "movie", name: "Alpha" }, true);
  await library.setSaved({ id: "tt9", type: "series", name: "Gamma" }, true);
  await library.setWatched({ id: "tt9", type: "series" }, ["tt9:1:1"], true);
  return core;
}

describe("LibraryScreen", () => {
  beforeEach(() => initFocusEngine());
  afterEach(() => {
    cleanup();
    destroyFocusEngine();
  });

  it("filters, and brings the filters back from a title", async () => {
    const onLeave = renderLibrary(await filledCore());
    await waitFor(() => expect(shown()).toEqual(["tt9", "tt2", "tt1"]));
    expect(screen.getByText(`✓ 1 ${labels.episodeWatched}`)).toBeTruthy();

    press(labels.libraryStatusUnstarted);
    expect(shown()).toEqual(["tt2", "tt1"]);
    fireEvent.change(screen.getByLabelText(labels.librarySearch), {
      target: { value: "bet" },
    });
    expect(shown()).toEqual(["tt1"]);

    press("Beta");
    expect(onLeave).toHaveBeenCalledWith({
      screen: "detail",
      id: "tt1",
      type: "movie",
      back: {
        screen: "library",
        view: { type: "all", status: "unstarted", query: "bet" },
      },
    });

    press(labels.libraryTypeShows);
    expect(screen.getByText(labels.libraryNoMatches)).toBeTruthy();
    press(labels.libraryClearFilters);
    expect(shown()).toHaveLength(3);
  });

  it("enters a row of filters at the one that is on", async () => {
    renderLibrary(await filledCore());
    await waitFor(() => expect(shown()).toHaveLength(3));
    press(labels.libraryStatusUnstarted);
    void setFocus(`LIBRARY_${labels.libraryStatusGroup}`);
    await waitFor(() =>
      expect(document.querySelector("[data-focused='true']")?.textContent).toBe(
        labels.libraryStatusUnstarted,
      ),
    );
  });

  it("opens a title by the id it can be resumed with", async () => {
    const storage = memoryStorage();
    const library = createLibrary({
      storage,
      resolveTitleId: (id) => Promise.resolve(id === "tmdb:7" ? "tt1" : id),
    });
    const film = { id: "tmdb:7", type: "movie", name: "Beta" };
    await library.setSaved(film, true);
    await library.recordProgress({
      ...film,
      positionSec: 300,
      durationSec: 3000,
    });
    const onLeave = renderLibrary({
      library,
      adapters: { storage },
    } as unknown as Core);
    fireEvent.click(await screen.findByRole("button", { name: "Beta" }));
    expect(onLeave).toHaveBeenCalledWith(
      expect.objectContaining({ screen: "detail", id: "tmdb:7" }),
    );
  });

  it("remembers the sort order", async () => {
    const core = await filledCore();
    renderLibrary(core);
    await waitFor(() => expect(shown()).toHaveLength(3));
    press(labels.librarySortName);
    expect(shown()).toEqual(["tt2", "tt1", "tt9"]);

    cleanup();
    renderLibrary(core);
    await waitFor(() => expect(shown()).toEqual(["tt2", "tt1", "tt9"]));
  });

  it("says how to fill it when it is empty", async () => {
    const onLeave = renderLibrary(coreWith(memoryStorage()));
    await screen.findByText(labels.libraryEmpty);
    expect(screen.queryByLabelText(labels.librarySearch)).toBeNull();
    press(labels.searchTitle);
    expect(onLeave).toHaveBeenCalledWith({ screen: "search" });
  });
});
