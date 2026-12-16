// SPDX-License-Identifier: AGPL-3.0-or-later
// Playback screen controls against a fake core (jsdom can't play media, so the
// real adapter is mounted but never plays): labelled controls, volume/mute
// remembered across mounts, the M shortcut, and the addon subtitles menu.

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoreProvider, labels } from "@shrimpler/shared-ui";
import type { Core, PlayableSource } from "@shrimpler/core";
import {
  destroyFocusEngine,
  initBackHandling,
  initFocusEngine,
} from "../focus";
import type { Route } from "../navigation";
import { PlaybackScreen } from "./PlaybackScreen";

const SOURCE: PlayableSource = {
  id: "s1",
  kind: "vod",
  url: "https://cdn.example/movie.mp4",
};

function fakeCore(subtitles: unknown[] = []): Core {
  return {
    library: {
      getEntry: vi.fn(() => Promise.resolve(null)),
      recordProgress: vi.fn(() => Promise.resolve()),
      listContinueWatching: vi.fn(() => Promise.resolve([])),
      remove: vi.fn(() => Promise.resolve()),
    },
    metadata: { resolveStreamId: (id: string) => Promise.resolve(id) },
    addons: { getSubtitles: vi.fn(() => Promise.resolve(subtitles)) },
  } as unknown as Core;
}

function renderPlayer(core: Core, next?: Route, onNavigate = vi.fn()) {
  render(
    <CoreProvider core={core}>
      <PlaybackScreen
        source={SOURCE}
        contentId="tt1"
        type="movie"
        title="A Film"
        back={{ screen: "detail", id: "tt1", type: "movie" }}
        next={next}
        onNavigate={onNavigate}
      />
    </CoreProvider>,
  );
  return onNavigate;
}

describe("PlaybackScreen controls", () => {
  let disposeBack: () => void;
  beforeEach(() => {
    window.localStorage.clear();
    initFocusEngine();
    disposeBack = initBackHandling();
  });
  afterEach(() => {
    cleanup();
    disposeBack();
    destroyFocusEngine();
  });

  it("labels every control and shows the title", () => {
    renderPlayer(fakeCore());
    expect(screen.getByText("A Film")).toBeDefined();
    expect(screen.getByLabelText(labels.seek)).toBeDefined();
    expect(screen.getByLabelText(labels.volume)).toBeDefined();
    expect(screen.getByRole("button", { name: labels.mute })).toBeDefined();
    expect(
      screen.getByRole("button", { name: labels.fullscreen }),
    ).toBeDefined();
    // No next episode for a movie, no CC without any subtitles.
    expect(screen.queryByText(new RegExp(labels.nextEpisode))).toBeNull();
    expect(screen.queryByRole("button", { name: labels.subtitles })).toBeNull();
  });

  it("mutes with the M key and remembers it for the next mount", () => {
    renderPlayer(fakeCore());
    fireEvent.keyDown(window, { key: "m" });
    expect(screen.getByRole("button", { name: labels.unmute })).toBeDefined();

    cleanup();
    renderPlayer(fakeCore());
    expect(screen.getByRole("button", { name: labels.unmute })).toBeDefined();
    const video = document.querySelector("video")!;
    expect(video.muted).toBe(true);
  });

  it("offers addon subtitles by language name", async () => {
    renderPlayer(
      fakeCore([
        { id: "1", lang: "en", url: "https://subs.example/1.srt" },
        { id: "2", lang: "en", url: "https://subs.example/2.srt" },
      ]),
    );
    fireEvent.click(
      await screen.findByRole("button", { name: labels.subtitles }),
    );
    const menu = screen.getByRole("dialog", { name: labels.subtitles });
    expect(menu.textContent).toContain(labels.subtitlesOff);
    expect(menu.textContent).toContain("English");
    expect(menu.textContent).toContain("English 2");
  });

  it("shows Next episode once playback ends", async () => {
    const next: Route = {
      screen: "detail",
      id: "tt9",
      type: "series",
      autoPlay: "tt9:1:2",
    };
    const onNavigate = renderPlayer(fakeCore(), next);
    fireEvent(document.querySelector("video")!, new Event("ended"));
    fireEvent.click(
      await screen.findByRole("button", {
        name: new RegExp(labels.nextEpisode),
      }),
    );
    await waitFor(() => expect(onNavigate).toHaveBeenCalledWith(next));
  });
});
