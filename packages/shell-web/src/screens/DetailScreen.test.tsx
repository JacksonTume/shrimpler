// SPDX-License-Identifier: AGPL-3.0-or-later
// Integration test for the detail screen against a fake MetadataResolver, with
// the real focus + back engines initialized. Covers a movie render, a series
// episode list with season switching, and the empty + no-provider-hint state.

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
  Core,
  EpisodeRef,
  MediaType,
  MetaDetail,
  MetadataProvider,
  MetadataResolver,
  PlaybackIssue,
} from "@shrimpler/core";
import {
  destroyFocusEngine,
  handleBack,
  initBackHandling,
  initFocusEngine,
} from "../focus";
import type { Route } from "../navigation";
import { DetailScreen } from "./DetailScreen";

function createResolver(
  overrides: Partial<MetadataResolver> = {},
): MetadataResolver {
  return {
    resolveDetail: vi.fn(() => Promise.resolve<MetaDetail | null>(null)),
    resolveEpisodes: vi.fn(() => Promise.resolve<EpisodeRef[]>([])),
    buildHomeFeeds: vi.fn(() => Promise.resolve([])),
    search: vi.fn(() => Promise.resolve([])),
    resolveStreamId: vi.fn(() => Promise.resolve<string | null>(null)),
    ...overrides,
  };
}

function renderDetail(options: {
  resolver: MetadataResolver;
  id?: string;
  type?: MediaType;
  providers?: readonly MetadataProvider[];
  onNavigate?: (route: Route) => void;
  back?: Route;
  autoPlay?: string;
  getRankedStreams?: (id: string) => Promise<unknown[]>;
  playbackIssue?: () => PlaybackIssue | null;
}) {
  const core = {
    metadata: options.resolver,
    providers: options.providers ?? [],
    streams: {
      getRankedStreams: options.getRankedStreams ?? (() => Promise.resolve([])),
      playbackIssue: options.playbackIssue ?? (() => null),
      resolveStream: () => Promise.resolve(null),
    },
  } as unknown as Core;
  return render(
    <CoreProvider core={core}>
      <DetailScreen
        onNavigate={options.onNavigate ?? (() => {})}
        id={options.id ?? "tt1"}
        type={options.type ?? "movie"}
        back={options.back}
        autoPlay={options.autoPlay}
      />
    </CoreProvider>,
  );
}

describe("DetailScreen", () => {
  let disposeBack: () => void;

  beforeEach(() => {
    initFocusEngine();
    disposeBack = initBackHandling();
  });

  afterEach(() => {
    cleanup();
    disposeBack();
    destroyFocusEngine();
    vi.restoreAllMocks();
  });

  it("goes Back to the route it came from, else Home", () => {
    const onNavigate = vi.fn();
    const back: Route = { screen: "search", query: "obs" };
    renderDetail({ resolver: createResolver(), onNavigate, back });
    handleBack();
    expect(onNavigate).toHaveBeenLastCalledWith(back);

    cleanup();
    const toHome = vi.fn();
    renderDetail({ resolver: createResolver(), onNavigate: toHome });
    handleBack();
    expect(toHome).toHaveBeenLastCalledWith({ screen: "home" });
  });

  it("opens the source picker for autoPlay once the detail loads", async () => {
    const getRankedStreams = vi.fn(() => Promise.resolve([]));
    renderDetail({
      resolver: createResolver({
        resolveDetail: vi.fn(() =>
          Promise.resolve<MetaDetail>({
            id: "tt1",
            type: "movie",
            name: "A Film",
          }),
        ),
      }),
      autoPlay: "tt1",
      getRankedStreams,
    });
    await screen.findByText(labels.streamsTitle);
    await waitFor(() =>
      expect(getRankedStreams).toHaveBeenCalledWith("tt1", "movie"),
    );
  });

  it("shows a source's details and warns when it may have no sound", async () => {
    renderDetail({
      resolver: createResolver({
        resolveDetail: vi.fn(() =>
          Promise.resolve<MetaDetail>({
            id: "tt1",
            type: "movie",
            name: "A Film",
          }),
        ),
      }),
      autoPlay: "tt1",
      getRankedStreams: () =>
        Promise.resolve([
          { id: "s", kind: "vod", title: "Addon 1080p\nA.Film.DTS\n8 GB" },
        ]),
      playbackIssue: () => "audio",
    });
    await screen.findByText("Addon 1080p");
    expect(screen.getByText(/A\.Film\.DTS/)).toBeTruthy();
    expect(screen.getByText(labels.sourceNoSound)).toBeTruthy();
  });

  it("renders a movie's metadata", async () => {
    const resolver = createResolver({
      resolveDetail: vi.fn(() =>
        Promise.resolve<MetaDetail>({
          id: "tt1",
          type: "movie",
          name: "A Film",
          description: "A quiet film.",
          cast: ["Alice", "Bob"],
          genres: ["Drama"],
        }),
      ),
    });
    renderDetail({ resolver });

    await waitFor(() => expect(screen.getByText("A Film")).toBeDefined());
    expect(screen.getByText("A quiet film.")).toBeDefined();
    expect(screen.getByText(`${labels.castTitle}: Alice, Bob`)).toBeDefined();
    expect(screen.getByText(labels.play)).toBeDefined();
    expect(resolver.resolveEpisodes).not.toHaveBeenCalled();
  });

  it("offers a Play button for a live channel (type tv)", async () => {
    const resolver = createResolver({
      resolveDetail: vi.fn(() =>
        Promise.resolve<MetaDetail>({
          id: "iptv:live:x",
          type: "tv",
          name: "Channel X",
          poster: "http://logo/x.png",
        }),
      ),
    });
    renderDetail({ resolver, id: "iptv:live:x", type: "tv" });

    // The logo renders, and — unlike before — so does a way to actually play it.
    await waitFor(() => expect(screen.getByText("Channel X")).toBeDefined());
    expect(screen.getByText(labels.play)).toBeDefined();
  });

  it("lists series episodes and switches season", async () => {
    const episodes: EpisodeRef[] = [
      { id: "tt9:1:1", season: 1, episode: 1, name: "Pilot" },
      { id: "tt9:2:1", season: 2, episode: 1, name: "Return" },
    ];
    const resolver = createResolver({
      resolveDetail: vi.fn(() =>
        Promise.resolve<MetaDetail>({
          id: "tt9",
          type: "series",
          name: "A Show",
        }),
      ),
      resolveEpisodes: vi.fn(() => Promise.resolve(episodes)),
    });
    renderDetail({ resolver, id: "tt9", type: "series" });

    // Season 1 shown by default.
    await waitFor(() => expect(screen.getByText(/Pilot/)).toBeDefined());
    expect(screen.queryByText(/Return/)).toBeNull();
    // A series plays per-episode, so there is no single Play button.
    expect(screen.queryByText(labels.play)).toBeNull();

    // Switch to season 2.
    fireEvent.click(
      screen.getByRole("button", { name: `${labels.seasonLabel} 2` }),
    );
    await waitFor(() => expect(screen.getByText(/Return/)).toBeDefined());
    expect(screen.queryByText(/Pilot/)).toBeNull();
  });

  it("shows the empty state and the no-provider hint", async () => {
    const resolver = createResolver({
      resolveDetail: vi.fn(() => Promise.resolve(null)),
    });
    renderDetail({ resolver });

    await waitFor(() =>
      expect(screen.getByText(labels.detailEmpty)).toBeDefined(),
    );
    expect(screen.getByText(labels.detailNoProviderHint)).toBeDefined();
  });
});
