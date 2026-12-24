// SPDX-License-Identifier: AGPL-3.0-or-later
// Integration test for the detail screen against a fake MetadataResolver, with
// the real focus + back engines initialized. Covers a movie render, a series
// episode list with season switching, and the empty + no-provider-hint state.

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoreProvider, labels } from "@shrimpler/shared-ui";
import type {
  Core,
  EpisodeRef,
  Library,
  MediaType,
  MetaDetail,
  MetadataProvider,
  MetadataResolver,
  PlayableSource,
  PlaybackIssue,
  StorageAdapter,
} from "@shrimpler/core";
import { createLibrary } from "@shrimpler/core";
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

function renderDetail(options: {
  resolver: MetadataResolver;
  id?: string;
  type?: MediaType;
  providers?: readonly MetadataProvider[];
  onNavigate?: (route: Route) => void;
  back?: Route;
  autoPlay?: string;
  getRankedStreams?: (id: string, type: string) => Promise<unknown[]>;
  follow?: PlayableSource;
  hiddenStreams?: unknown[];
  resolveStream?: () => Promise<unknown>;
  playbackIssue?: () => PlaybackIssue | null;
  library?: Library;
}) {
  const core = {
    metadata: options.resolver,
    library: options.library ?? createLibrary({ storage: memoryStorage() }),
    providers: options.providers ?? [],
    streams: {
      getRankedStreams: async (id: string, type: string) => ({
        sources: (await options.getRankedStreams?.(id, type)) ?? [],
        hidden: options.hiddenStreams ?? [],
      }),
      playbackIssue: options.playbackIssue ?? (() => null),
      resolveStream:
        options.resolveStream ??
        ((source: { url?: string }) =>
          Promise.resolve(source.url === undefined ? null : source)),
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
        follow={options.follow}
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

  it("says how many sources are hidden, and shows them on request", async () => {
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
      hiddenStreams: [{ id: "s", kind: "vod", title: "1080p CAM" }],
    });
    await screen.findByText(labels.streamsAllHidden);
    expect(screen.getByText(`1 ${labels.sourceHidden}`)).toBeTruthy();
    expect(screen.queryByText("1080p CAM")).toBeNull();
    fireEvent.click(
      screen.getByRole("button", { name: labels.showHiddenSources }),
    );
    expect(screen.getByText("1080p CAM")).toBeTruthy();
  });

  describe("carrying on with the last episode's source", () => {
    const source = (id: string, bingeGroup: string, url?: string) => ({
      id,
      kind: "vod" as const,
      title: id,
      url,
      source: "addon",
      behaviorHints: { bingeGroup },
    });
    const episode = (n: number, released?: string): EpisodeRef => ({
      id: `tt1:1:${n}`,
      season: 1,
      episode: n,
      released,
    });
    function renderSecondEpisode(
      sources: unknown[],
      more: Partial<Parameters<typeof renderDetail>[0]> = {},
    ) {
      const onNavigate = vi.fn();
      renderDetail({
        resolver: createResolver({
          resolveDetail: () =>
            Promise.resolve({ id: "tt1", type: "series", name: "A Show" }),
          resolveEpisodes: () =>
            Promise.resolve([1, 2, 3].map((n) => episode(n))),
        }),
        type: "series",
        onNavigate,
        autoPlay: "tt1:1:2",
        follow: source("last", "hd", "https://cdn.example/1"),
        getRankedStreams: () => Promise.resolve(sources),
        ...more,
      });
      return onNavigate;
    }

    it("plays it without asking, and passes it on", async () => {
      const match = source("match", "hd", "https://cdn.example/2");
      const onNavigate = renderSecondEpisode([
        source("better", "uhd", "https://cdn.example/3"),
        match,
      ]);
      await waitFor(() => expect(onNavigate).toHaveBeenCalledOnce());
      expect(onNavigate.mock.calls[0]![0]).toMatchObject({
        screen: "player",
        source: match,
        contentId: "tt1:1:2",
        isSameSource: true,
        next: { autoPlay: "tt1:1:3", follow: match },
      });
      expect(screen.queryByText("better")).toBeNull();
    });

    it.each([
      ["the following one, in the order of the show", "tt1:1:2", "tt1:2:1"],
      ["it also when it was watched", "tt1:1:1", "tt1:1:2"],
      ["none after the last, not even a special", "tt1:2:1", undefined],
    ])("offers next: %s", async (_what, playing, next) => {
      const library = createLibrary({ storage: memoryStorage() });
      await library.setWatched(
        { id: "tt1", type: "series" },
        ["tt1:1:2"],
        true,
      );
      const at = (season: number, n: number): EpisodeRef => ({
        id: `tt1:${season}:${n}`,
        season,
        episode: n,
      });
      const onNavigate = renderSecondEpisode(
        [source("match", "hd", "https://cdn.example/2")],
        {
          autoPlay: playing,
          library,
          resolver: createResolver({
            resolveDetail: () =>
              Promise.resolve({ id: "tt1", type: "series", name: "A Show" }),
            resolveEpisodes: () =>
              Promise.resolve([at(2, 1), at(0, 1), at(1, 2), at(1, 1)]),
          }),
        },
      );
      await waitFor(() => expect(onNavigate).toHaveBeenCalledOnce());
      const route = onNavigate.mock.calls[0]![0] as {
        next?: { autoPlay?: string };
      };
      expect(route.next?.autoPlay).toBe(next);
    });

    it("asks when it doesn't have this episode", async () => {
      const onNavigate = renderSecondEpisode([
        source("better", "uhd", "https://cdn.example/3"),
      ]);
      await screen.findByText(labels.sameSourceMissing);
      fireEvent.click(screen.getByText("better"));
      await waitFor(() =>
        expect(onNavigate).toHaveBeenCalledWith(
          expect.objectContaining({ isSameSource: false }),
        ),
      );
    });

    it("says so when it is hidden, and shows it", async () => {
      renderSecondEpisode([], { hiddenStreams: [source("match", "hd")] });
      await screen.findByText(labels.sameSourceHidden);
      expect(screen.getByText("match")).toBeTruthy();
    });

    it("doesn't start it once the list was closed", async () => {
      let open: ((source: unknown) => void) | undefined;
      const resolveStream = vi.fn(
        () => new Promise((resolve) => (open = resolve)),
      );
      const match = source("match", "hd", "https://cdn.example/2");
      const onNavigate = renderSecondEpisode([match], { resolveStream });
      await waitFor(() => expect(resolveStream).toHaveBeenCalled());
      act(() => void handleBack());
      expect(screen.queryByRole("dialog")).toBeNull();
      await act(async () => open?.(match));
      expect(onNavigate).not.toHaveBeenCalled();
    });

    it("asks when it can't be opened", async () => {
      const onNavigate = renderSecondEpisode([source("match", "hd")]);
      await screen.findByText(labels.sameSourceFailed);
      expect(screen.getByText("match")).toBeTruthy();
      expect(onNavigate).not.toHaveBeenCalled();
    });
  });

  it("offers a source to another player, and returns to the list", async () => {
    const writeText = vi.fn(() => Promise.resolve());
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    const onNavigate = vi.fn();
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
      onNavigate,
      autoPlay: "tt1",
      getRankedStreams: () =>
        Promise.resolve([
          {
            id: "s",
            kind: "vod",
            title: "1080p",
            url: "https://cdn.example/a.mkv",
          },
        ]),
    });
    fireEvent.click(
      await screen.findByRole("button", {
        name: `${labels.externalPlayer}: 1080p`,
      }),
    );
    await screen.findByText(labels.externalPlayerFileHint);
    fireEvent.click(screen.getByRole("button", { name: labels.copyLink }));
    await screen.findByText(labels.linkCopied);
    expect(writeText).toHaveBeenCalledWith("https://cdn.example/a.mkv");
    expect(screen.queryByText("https://cdn.example/a.mkv")).toBeNull();

    // Refused: the link itself is there to select.
    writeText.mockRejectedValueOnce(new Error("NotAllowedError"));
    fireEvent.click(screen.getByRole("button", { name: labels.copyLink }));
    await screen.findByText("https://cdn.example/a.mkv");

    const dialog = screen.getByRole("dialog", { name: labels.externalPlayer });
    fireEvent.click(
      within(dialog).getByRole("button", { name: `‹ ${labels.back}` }),
    );
    await screen.findByText("1080p");
    expect(onNavigate).not.toHaveBeenCalled();
    Reflect.deleteProperty(navigator, "clipboard");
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

  it("marks a movie as watched and back", async () => {
    const library = createLibrary({ storage: memoryStorage() });
    renderDetail({
      library,
      resolver: createResolver({
        resolveDetail: () =>
          Promise.resolve({ id: "tt1", type: "movie", name: "A Film" }),
      }),
    });
    fireEvent.click(
      await screen.findByRole("button", { name: labels.markWatched }),
    );
    const undo = await screen.findByRole("button", {
      name: labels.markUnwatched,
    });
    expect(await library.listWatched()).toMatchObject([
      { id: "tt1", name: "A Film" },
    ]);
    fireEvent.click(undo);
    await screen.findByRole("button", { name: labels.markWatched });
    expect(await library.listWatched()).toEqual([]);
  });

  it("adds a show to the library and takes it out", async () => {
    const library = createLibrary({ storage: memoryStorage() });
    renderDetail({
      library,
      id: "tt9",
      type: "series",
      resolver: createResolver({
        resolveDetail: () =>
          Promise.resolve({
            id: "tt9",
            type: "series",
            name: "A Show",
            releaseInfo: "2019–2022",
          }),
      }),
    });
    fireEvent.click(
      await screen.findByRole("button", { name: labels.addToLibrary }),
    );
    const undo = await screen.findByRole("button", {
      name: labels.removeFromLibrary,
    });
    expect(await library.listSaved()).toMatchObject([
      { id: "tt9", name: "A Show", year: 2019 },
    ]);
    fireEvent.click(undo);
    await screen.findByRole("button", { name: labels.addToLibrary });
    expect(await library.listSaved()).toEqual([]);
  });

  it("can take out a title that has no details any more", async () => {
    const library = createLibrary({ storage: memoryStorage() });
    await library.setSaved({ id: "tt1", type: "movie" }, true);
    renderDetail({ library, resolver: createResolver() });
    fireEvent.click(
      await screen.findByRole("button", { name: labels.removeFromLibrary }),
    );
    await waitFor(async () => expect(await library.listSaved()).toEqual([]));
  });

  it("marks an episode, then the rest of the season that is out", async () => {
    const library = createLibrary({ storage: memoryStorage() });
    renderDetail({
      library,
      id: "tt9",
      type: "series",
      resolver: createResolver({
        resolveDetail: () =>
          Promise.resolve({ id: "tt9", type: "series", name: "A Show" }),
        resolveEpisodes: () =>
          Promise.resolve([
            { id: "tt9:1:1", season: 1, episode: 1, name: "Pilot" },
            { id: "tt9:1:2", season: 1, episode: 2, released: "2001-01-01" },
            { id: "tt9:1:3", season: 1, episode: 3, released: "2999-01-01" },
            { id: "tt9:2:1", season: 2, episode: 1 },
          ]),
      }),
    });
    const toggle = await screen.findByRole("button", {
      name: `${labels.watched}: 1. Pilot`,
    });
    await waitFor(() => expect(toggle).toHaveProperty("disabled", false));
    fireEvent.click(toggle);
    await waitFor(() =>
      expect(toggle.getAttribute("aria-pressed")).toBe("true"),
    );

    fireEvent.click(
      screen.getByRole("button", { name: labels.markSeasonWatched }),
    );
    await screen.findByRole("button", { name: labels.markSeasonUnwatched });
    expect(await library.getWatchedIds("tt9", "series")).toEqual([
      "tt9:1:1",
      "tt9:1:2",
    ]);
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
