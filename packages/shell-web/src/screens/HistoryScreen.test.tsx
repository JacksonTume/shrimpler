// SPDX-License-Identifier: AGPL-3.0-or-later
// History screen against a fake Library, with the real focus engine: what each
// row says, where it leads, and the empty state.

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoreProvider, labels } from "@shrimpler/shared-ui";
import type { Core, WatchedTitle } from "@shrimpler/core";
import { destroyFocusEngine, initFocusEngine } from "../focus";
import { HistoryScreen } from "./HistoryScreen";

function renderHistory(titles: WatchedTitle[], onNavigate = vi.fn()) {
  const core = {
    library: { listWatched: () => Promise.resolve(titles) },
  } as unknown as Core;
  render(
    <CoreProvider core={core}>
      <HistoryScreen onNavigate={onNavigate} />
    </CoreProvider>,
  );
  return onNavigate;
}

describe("HistoryScreen", () => {
  beforeEach(() => initFocusEngine());
  afterEach(() => {
    cleanup();
    destroyFocusEngine();
  });

  it("lists titles and opens one, coming back here", async () => {
    const onNavigate = renderHistory([
      {
        id: "tt9",
        type: "series",
        name: "A Show",
        items: { "tt9:1:1": 1, "tt9:1:2": 2 },
      },
      { id: "tt1", type: "movie", name: "A Film", items: { tt1: 1 } },
    ]);
    const show = await screen.findByRole("button", { name: /^A Show/ });
    expect(show.textContent).toContain(`2 ${labels.episodesWatched}`);
    const film = screen.getByRole("button", { name: /^A Film/ });
    expect(film.textContent).not.toContain(labels.episodesWatched);

    fireEvent.click(show);
    expect(onNavigate).toHaveBeenCalledWith({
      screen: "detail",
      id: "tt9",
      type: "series",
      back: { screen: "history" },
    });
  });

  it("says so when nothing was watched", async () => {
    renderHistory([]);
    await screen.findByText(labels.historyEmpty);
  });
});
