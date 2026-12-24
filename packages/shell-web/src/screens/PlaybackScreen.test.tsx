// SPDX-License-Identifier: AGPL-3.0-or-later
// Playback screen controls against a fake core (jsdom can't play media, so the
// real adapter is mounted but never plays): labelled controls, volume/mute
// remembered across mounts, the M shortcut, and the addon subtitles menu.

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONTROLS_IDLE_MS,
  CoreProvider,
  SKIP_SETTLE_MS,
  labels,
} from "@shrimpler/shared-ui";
import type { Core, EpisodeSegments, PlayableSource } from "@shrimpler/core";
import {
  destroyFocusEngine,
  handleBack,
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

function fakeCore(
  subtitles: unknown[] = [],
  isOn = true,
  segments: EpisodeSegments = {},
): Core {
  return {
    adapters: {
      storage: { get: () => Promise.resolve(isOn) },
    },
    segments: { getSegments: vi.fn(() => Promise.resolve(segments)) },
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

function renderPlayer(
  core: Core,
  next?: Route,
  onNavigate = vi.fn(),
  type = "movie",
) {
  render(
    <CoreProvider core={core}>
      <PlaybackScreen
        source={SOURCE}
        contentId="tt1"
        type={type}
        title="A Film"
        back={{ screen: "detail", id: "tt1", type: "movie" }}
        next={next}
        onNavigate={onNavigate}
      />
    </CoreProvider>,
  );
  return onNavigate;
}

/** The focus engine queues its work as promises; let it finish. */
const settle = () => act(async () => {});

async function press(key: string): Promise<void> {
  // The focus engine reads the legacy keyCode.
  const keyCode = { ArrowLeft: 37, ArrowRight: 39 }[key];
  fireEvent.keyDown(window, { key, code: key, keyCode });
  fireEvent.keyUp(window, { key, code: key, keyCode });
  await settle();
}

/** Mount the player with its <video> posing as 100 s into a playing file. */
function playableVideo(core = fakeCore(), next?: Route, type?: string) {
  renderPlayer(core, next, undefined, type);
  const video = document.querySelector("video")!;
  const play = vi.fn(() => Promise.resolve());
  const pause = vi.fn();
  Object.defineProperties(video, {
    duration: { value: 1000, configurable: true },
    paused: { value: false, configurable: true },
    readyState: { value: 4, configurable: true },
    currentTime: { value: 100, writable: true, configurable: true },
    play: { value: play },
    pause: { value: pause },
  });
  fireEvent(video, new Event("loadedmetadata"));
  const root = document.querySelector<HTMLElement>("main")!;
  return { video, play, pause, root };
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
    vi.unstubAllGlobals();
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
    // No next episode for a movie.
    expect(
      screen.queryByRole("button", { name: labels.nextEpisode }),
    ).toBeNull();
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

  it("groups addon subtitles by language, then version", async () => {
    renderPlayer(
      fakeCore([
        { id: "1", lang: "en", url: "https://subs.example/1.srt" },
        { id: "2", lang: "en", url: "https://subs.example/2.srt" },
      ]),
    );
    fireEvent.click(
      screen.getByRole("button", { name: labels.subtitlesAndAudio }),
    );
    const english = await screen.findByRole("radio", { name: /English/ });
    expect(screen.getAllByRole("radio")).toHaveLength(2); // Off, English
    fireEvent.click(english);
    expect(
      screen.getByRole("radio", { name: `${labels.subtitleVersion} 2` }),
    ).toBeDefined();
  });

  it("turns subtitles on in the language used last time", async () => {
    const subtitles = [
      { id: "1", lang: "fra", url: "https://subs.example/1.srt" },
      { id: "2", lang: "eng", url: "https://subs.example/2.srt" },
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    renderPlayer(fakeCore(subtitles));
    const button = () =>
      screen.getByRole("button", { name: labels.subtitlesAndAudio });
    fireEvent.click(button());
    fireEvent.click(await screen.findByRole("radio", { name: /English/ }));

    cleanup();
    renderPlayer(fakeCore(subtitles));
    await waitFor(() =>
      expect(button().getAttribute("aria-pressed")).toBe("true"),
    );
    expect(fetch).toHaveBeenLastCalledWith("https://subs.example/2.srt");
  });

  it("falls back to the language used before the last one", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    const file = (lang: string) => ({
      id: lang,
      lang,
      url: `https://subs.example/${lang}.srt`,
    });
    const isPicked = (name: RegExp) =>
      screen.getByRole("radio", { name }).getAttribute("aria-checked");
    const open = async (...subtitles: unknown[]) => {
      cleanup();
      playableVideo(fakeCore(subtitles));
      await settle();
      fireEvent.click(
        screen.getByRole("button", { name: labels.subtitlesAndAudio }),
      );
    };
    await open(file("eng"), file("fra"));
    fireEvent.click(screen.getByRole("radio", { name: /English/ }));
    fireEvent.click(screen.getByRole("radio", { name: /French/ }));
    await open(file("eng"), file("fra"));
    expect(isPicked(/French/)).toBe("true");
    await open(file("deu"), file("eng"));
    expect(isPicked(/English/)).toBe("true");
    await open(file("deu"));
    expect(isPicked(new RegExp(labels.subtitlesOff))).toBe("true");
  });

  it("keeps the order of the languages when C turns subtitles off and on", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    const key = "shrimpler:player:subtitles";
    const stored = { languages: ["fr", "en"], on: true };
    window.localStorage.setItem(key, JSON.stringify(stored));
    playableVideo(
      fakeCore([{ id: "1", lang: "eng", url: "https://subs.example/1.srt" }]),
    );
    await settle();
    await press("c");
    expect(JSON.parse(window.localStorage.getItem(key)!)).toEqual({
      ...stored,
      on: false,
    });
    await press("c");
    expect(JSON.parse(window.localStorage.getItem(key)!)).toEqual(stored);
  });

  it("turns on another region's subtitles, also with C", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    window.localStorage.setItem(
      "shrimpler:player:subtitles",
      JSON.stringify({ languages: ["en"], on: true }),
    );
    playableVideo(
      fakeCore([
        { id: "1", lang: "en-US", url: "https://subs.example/1.srt" },
        { id: "2", lang: "en-AU", url: "https://subs.example/2.srt" },
      ]),
    );
    await settle();
    fireEvent.click(
      screen.getByRole("button", { name: labels.subtitlesAndAudio }),
    );
    const isAmerican = () =>
      screen
        .getByRole("radio", { name: /American English/ })
        .getAttribute("aria-checked");
    expect(isAmerican()).toBe("true");
    await press("c");
    expect(isAmerican()).toBe("false");
    await press("c");
    expect(isAmerican()).toBe("true");
  });

  it("waits for the file's own subtitles before the second choice", async () => {
    window.localStorage.setItem(
      "shrimpler:player:subtitles",
      JSON.stringify({ languages: ["fr", "en"], on: true }),
    );
    renderPlayer(
      fakeCore([{ id: "1", lang: "eng", url: "https://subs.example/1.srt" }]),
    );
    await settle(); // the add-ons have answered, the file has not
    const french = {
      id: "f",
      kind: "subtitles",
      language: "fr",
      label: "",
      mode: "disabled",
    };
    const video = document.querySelector("video")!;
    Object.defineProperty(video, "textTracks", { value: [french] });
    fireEvent(video, new Event("loadedmetadata"));
    await settle();
    expect(french.mode).toBe("showing");
  });

  describe("the language of the sound", () => {
    const KEY = "shrimpler:player:audio";
    const track = (id: string, language: string, enabled = false) => ({
      id,
      label: id,
      language,
      enabled,
    });
    async function playing(audioTracks: ReturnType<typeof track>[]) {
      renderPlayer(fakeCore());
      const video = document.querySelector("video")!;
      Object.defineProperties(video, {
        audioTracks: { value: audioTracks },
        duration: { value: 1000 },
        play: { value: () => Promise.resolve() },
      });
      fireEvent(video, new Event("loadedmetadata"));
      await settle();
      return () => audioTracks.find(({ enabled }) => enabled)?.id;
    }
    const remember = (...languages: string[]) =>
      window.localStorage.setItem(KEY, JSON.stringify({ languages }));

    it("is the one picked last, or the one before", async () => {
      remember("ja", "fr");
      const active = await playing([
        track("English", "eng", true),
        track("French", "fra"),
      ]);
      expect(active()).toBe("French");
    });

    it("stays on a track that is already in it", async () => {
      remember("en");
      const active = await playing([
        track("Commentary", "eng"),
        track("Main", "eng", true),
      ]);
      expect(active()).toBe("Main");
    });

    it("counts another region as the same language, after an exact one", async () => {
      remember("en");
      const tracks = [
        track("French", "fr", true),
        track("American", "en-US"),
        track("British", "en-GB"),
      ];
      expect((await playing(tracks))()).toBe("American");
      cleanup();
      const onBritish = tracks.map((t) => ({
        ...t,
        enabled: t.id === "British",
      }));
      expect((await playing(onBritish))()).toBe("British");
      cleanup();
      expect((await playing([...tracks, track("Exact", "eng")]))()).toBe(
        "Exact",
      );
      cleanup();
      remember("zh-Hant"); // how it is written makes no difference to the ear
      const chinese = [track("English", "en", true), track("Chinese", "zh")];
      expect((await playing(chinese))()).toBe("Chinese");
    });

    it("is remembered, unless the track has none", async () => {
      await playing([track("One", "", true), track("Two", "und")]);
      const pick = async (name: string) => {
        fireEvent.click(
          screen.getByRole("button", { name: labels.subtitlesAndAudio }),
        );
        fireEvent.click(await screen.findByRole("radio", { name }));
      };
      await pick("Two");
      expect(window.localStorage.getItem(KEY)).toBeNull();
      cleanup();
      await playing([track("One", "eng", true), track("Two", "jpn")]);
      await pick("Two");
      expect(window.localStorage.getItem(KEY)).toContain("ja");
    });
  });

  it("moves only addon subtitles to the top", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    window.localStorage.setItem(
      "shrimpler:player:subtitleLook",
      JSON.stringify({ position: "top" }),
    );
    renderPlayer(
      fakeCore([{ id: "1", lang: "eng", url: "https://subs.example/1.srt" }]),
    );
    const video = document.querySelector("video")!;
    Object.defineProperties(video, {
      duration: { value: 1000 },
      play: { value: () => Promise.resolve() },
      textTracks: {
        value: [{ id: "f", kind: "subtitles", language: "fr", label: "" }],
      },
    });
    fireEvent(video, new Event("loadedmetadata"));
    await settle();
    const { dataset } = document.querySelector("main")!;
    fireEvent.click(
      screen.getByRole("button", { name: labels.subtitlesAndAudio }),
    );
    fireEvent.click(screen.getByRole("radio", { name: /English/ }));
    expect(dataset["subtitlePosition"]).toBe("top");
    fireEvent.click(screen.getByRole("radio", { name: /French/ }));
    expect(dataset["subtitlePosition"]).toBe("bottom");
  });

  it("crops a picture that leaves bars, and remembers it", async () => {
    const shaped = (width: number) => {
      const { video } = playableVideo();
      Object.defineProperties(video, {
        videoWidth: { value: width, configurable: true },
        videoHeight: { value: window.innerHeight, configurable: true },
      });
      fireEvent(video, new Event("resize"));
      return document.querySelector("main")!.dataset;
    };
    const player = shaped(window.innerWidth * 1.5);
    expect(player["crop"]).toBe("false");
    await press("z");
    expect(player["crop"]).toBe("true");
    screen.getByRole("button", { name: labels.wholePicture });

    cleanup();
    // The same shape as the window: nothing to crop, and no button for it.
    expect(shaped(window.innerWidth)["crop"]).toBe("false");
    expect(screen.queryByRole("button", { name: labels.wholePicture })).toBe(
      null,
    );
    await press("z");
    cleanup();
    // Hardly anything would be left of it.
    expect(shaped(window.innerWidth * 3)["crop"]).toBe("false");
    cleanup();
    expect(shaped(window.innerWidth * 1.5)["crop"]).toBe("true");
  });

  it("does nothing to the picture on the end card", async () => {
    const { video } = playableVideo();
    Object.defineProperties(video, {
      videoWidth: { value: window.innerWidth * 1.5 },
      videoHeight: { value: window.innerHeight },
    });
    fireEvent(video, new Event("resize"));
    await settle();
    fireEvent(video, new Event("ended"));
    await press("z");
    expect(document.querySelector("main")!.dataset["crop"]).toBe("false");
  });

  it("puts the picture in a window of its own where the browser can", async () => {
    const { video } = playableVideo();
    const button = (name: string) => screen.queryByRole("button", { name });
    expect(button(labels.pictureInPicture)).toBeNull();
    const request = vi.fn(() => {
      Object.assign(document, { pictureInPictureElement: video });
      fireEvent(video, new Event("enterpictureinpicture", { bubbles: true }));
      return Promise.resolve();
    });
    const exit = vi.fn(() => Promise.resolve());
    Object.assign(document, {
      pictureInPictureEnabled: true,
      exitPictureInPicture: exit,
    });
    try {
      Object.defineProperties(video, {
        videoWidth: { value: 1920 },
        videoHeight: { value: 1080 },
        requestPictureInPicture: { value: request },
      });
      fireEvent(video, new Event("resize"));
      fireEvent.click(button(labels.pictureInPicture)!);
      expect(request).toHaveBeenCalledOnce();
      expect(button(labels.exitPictureInPicture)).not.toBeNull();
      await press("p");
      expect(exit).toHaveBeenCalledOnce();
    } finally {
      for (const name of [
        "pictureInPictureElement",
        "pictureInPictureEnabled",
        "exitPictureInPicture",
      ]) {
        Reflect.deleteProperty(document, name);
      }
    }
  });

  it("changes how subtitles look, remembers it, and goes back a menu", async () => {
    renderPlayer(fakeCore());
    fireEvent.click(
      screen.getByRole("button", { name: labels.subtitlesAndAudio }),
    );
    fireEvent.click(screen.getByRole("button", { name: labels.subtitleLook }));
    const { size, colour } = labels.subtitleLookOptions;
    fireEvent.click(screen.getByRole("radio", { name: size.large }));
    fireEvent.click(screen.getByRole("radio", { name: colour.yellow }));
    act(() => void handleBack());
    screen.getByRole("dialog", { name: labels.subtitlesAndAudio });
    // A click on the picture closes it altogether.
    fireEvent.click(screen.getByRole("button", { name: labels.subtitleLook }));
    fireEvent.click(document.querySelector("[data-player-picture]")!);
    expect(screen.queryByRole("dialog")).toBeNull();

    cleanup();
    renderPlayer(fakeCore());
    const { dataset } = document.querySelector("main")!;
    expect(dataset["subtitleSize"]).toBe("large");
    expect(dataset["subtitleColour"]).toBe("yellow");
  });

  it("plays and pauses from a click on the picture", () => {
    const { video, play, pause } = playableVideo();
    fireEvent.click(document.querySelector("[data-player-picture]")!);
    expect(pause).toHaveBeenCalledOnce();
    Object.defineProperty(video, "paused", { value: true, configurable: true });
    fireEvent.click(document.querySelector("[data-player-picture]")!);
    expect(play).toHaveBeenCalledOnce();
  });

  it("skips with Left/Right and hides the controls once idle", async () => {
    vi.useFakeTimers();
    try {
      const { video, root } = playableVideo();
      await settle();
      act(() => vi.advanceTimersByTime(CONTROLS_IDLE_MS));
      expect(root.dataset["controls"]).toBe("false");

      // The same key does the same thing with the controls hidden.
      await press("ArrowRight");
      await press("ArrowRight");
      expect(root.dataset["controls"]).toBe("true");
      expect(video.currentTime).toBe(100);
      act(() => vi.advanceTimersByTime(SKIP_SETTLE_MS));
      expect(video.currentTime).toBe(120);
    } finally {
      vi.useRealTimers();
    }
  });

  it("shows the controls, not pauses, for a click where they were", async () => {
    vi.useFakeTimers();
    try {
      const { pause, root } = playableVideo();
      await settle();
      const bar = [...root.querySelectorAll(".reef-player-chrome")].at(-1)!;
      bar.getBoundingClientRect = () => new DOMRect(0, 600, 1000, 120);
      act(() => vi.advanceTimersByTime(CONTROLS_IDLE_MS));
      const picture = root.querySelector("[data-player-picture]")!;
      fireEvent.click(picture, { clientX: 100, clientY: 660 });
      expect(root.dataset["controls"]).toBe("true");
      expect(pause).not.toHaveBeenCalled();

      act(() => vi.advanceTimersByTime(CONTROLS_IDLE_MS));
      fireEvent.click(picture, { clientX: 100, clientY: 300 });
      expect(pause).toHaveBeenCalledOnce();
    } finally {
      vi.useRealTimers();
    }
  });

  it("offers another source, for the same item, when one can't be played", async () => {
    const onNavigate = renderPlayer(fakeCore());
    fireEvent(document.querySelector("video")!, new Event("error"));
    expect((await screen.findByRole("alert")).textContent).toBe(
      labels.playbackError,
    );
    fireEvent.click(
      screen.getByRole("button", { name: labels.chooseAnotherSource }),
    );
    expect(onNavigate).toHaveBeenCalledWith({
      screen: "detail",
      id: "tt1",
      type: "movie",
      autoPlay: "tt1",
    });
  });

  it("pauses here when the source is opened in another player", async () => {
    const createObjectURL = vi.fn(() => "blob:playlist");
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = vi.fn();
    const { video, pause } = playableVideo();
    fireEvent(video, new Event("playing"));
    fireEvent.click(
      screen.getByRole("button", { name: labels.externalPlayer }),
    );
    expect(pause).not.toHaveBeenCalled();
    fireEvent.click(
      screen.getByRole("button", { name: labels.externalPlayerFile }),
    );
    expect(createObjectURL).toHaveBeenCalledOnce();
    expect(pause).toHaveBeenCalledOnce();
  });

  it("does not start here once opened elsewhere while still loading", async () => {
    URL.createObjectURL = vi.fn(() => "blob:playlist");
    URL.revokeObjectURL = vi.fn();
    renderPlayer(fakeCore());
    const video = document.querySelector("video")!;
    const play = vi.fn(() => Promise.resolve());
    Object.defineProperties(video, {
      play: { value: play },
      pause: { value: vi.fn() },
    });
    fireEvent.click(
      screen.getByRole("button", { name: labels.externalPlayer }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: labels.externalPlayerFile }),
    );
    fireEvent(video, new Event("loadedmetadata"));
    await settle();
    expect(play).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: labels.play }));
    expect(play).toHaveBeenCalledOnce();
  });

  it("opens the other player once for a held Enter key", async () => {
    const createObjectURL = vi.fn(() => "blob:playlist");
    URL.createObjectURL = createObjectURL;
    URL.revokeObjectURL = vi.fn();
    playableVideo();
    const enter = { key: "Enter", code: "Enter", keyCode: 13 };
    fireEvent.click(
      screen.getByRole("button", { name: labels.externalPlayer }),
    );
    await settle();
    const button = screen.getByRole("button", {
      name: labels.externalPlayerFile,
    });
    await waitFor(() => expect(button.dataset["focused"]).toBe("true"));
    for (let i = 0; i < 4; i++) {
      fireEvent.keyDown(window, { ...enter, repeat: i > 0 });
      await settle();
    }
    fireEvent.keyUp(window, enter);
    expect(createObjectURL).toHaveBeenCalledOnce();
  });

  it("keeps shifting subtitles while Enter is held", async () => {
    URL.createObjectURL = vi.fn(() => "blob:subtitles");
    URL.revokeObjectURL = vi.fn();
    vi.stubGlobal(
      "fetch",
      vi.fn(() =>
        Promise.resolve(
          new Response("1\n00:00:01,000 --> 00:00:02,000\nHello\n"),
        ),
      ),
    );
    renderPlayer(
      fakeCore([{ id: "1", lang: "en", url: "https://subs.example/1.srt" }]),
    );
    await settle();
    fireEvent.click(
      screen.getByRole("button", { name: labels.subtitlesAndAudio }),
    );
    fireEvent.click(await screen.findByRole("radio", { name: /English/ }));
    const later = await screen.findByRole("button", {
      name: labels.subtitlesLater,
    });
    await settle();
    act(() => later.focus());
    await waitFor(() => expect(later.dataset["focused"]).toBe("true"));
    const enter = { key: "Enter", code: "Enter", keyCode: 13 };
    for (let i = 0; i < 3; i++) {
      fireEvent.keyDown(window, { ...enter, repeat: i > 0 });
      await settle();
    }
    fireEvent.keyUp(window, enter);
    expect(screen.getByText(/1\.5/)).toBeDefined();
  });

  it("offers another player when the source can't be played here", async () => {
    renderPlayer(fakeCore());
    fireEvent(document.querySelector("video")!, new Event("error"));
    await screen.findByRole("alert");
    fireEvent.click(
      screen.getByRole("button", { name: labels.externalPlayer }),
    );
    expect(screen.getByText(labels.externalPlayerFileHint)).toBeDefined();
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(screen.queryByText(labels.externalPlayerFileHint)).toBeNull(),
    );
    expect(screen.getByRole("alert")).toBeDefined();
  });

  it("closes an open menu when the source fails, so Back leaves", async () => {
    const onNavigate = renderPlayer(fakeCore());
    fireEvent.click(screen.getByRole("button", { name: labels.playbackSpeed }));
    expect(screen.getByRole("dialog")).toBeDefined();
    fireEvent(document.querySelector("video")!, new Event("error"));
    await screen.findByRole("alert");
    expect(screen.queryByRole("dialog")).toBeNull();
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onNavigate).toHaveBeenCalledOnce();
  });

  it("keeps the subtitles menu off the error card", async () => {
    renderPlayer(
      fakeCore([{ id: "1", lang: "en", url: "https://subs.example/1.srt" }]),
    );
    fireEvent(document.querySelector("video")!, new Event("error"));
    await screen.findByRole("alert");
    await settle();
    fireEvent.keyDown(window, { key: "c" });
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("says in the menu when the picked subtitles can't be loaded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(() => Promise.reject(new Error("CORS"))),
    );
    renderPlayer(
      fakeCore([{ id: "1", lang: "en", url: "https://subs.example/1.srt" }]),
    );
    fireEvent.click(
      screen.getByRole("button", { name: labels.subtitlesAndAudio }),
    );
    fireEvent.click(await screen.findByRole("radio", { name: /English/ }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      labels.subtitleLoadError,
    );
  });

  it("turns the volume up from where it was when muted", () => {
    window.localStorage.setItem(
      "shrimpler:player:volume",
      JSON.stringify({ volume: 0.6, muted: true }),
    );
    renderPlayer(fakeCore());
    const video = document.querySelector("video")!;
    fireEvent.keyDown(window, { key: "-" });
    expect([video.volume, video.muted]).toEqual([0.55, true]);
    fireEvent.keyDown(window, { key: "+" });
    expect([video.volume, video.muted]).toEqual([0.6, false]);
  });

  it("lets a remote into a subtitles menu opened before they arrive", async () => {
    let arrive: (subs: unknown[]) => void = () => {};
    const core = fakeCore();
    core.addons.getSubtitles = vi.fn(
      () => new Promise<never>((resolve) => (arrive = resolve as never)),
    );
    renderPlayer(core);
    await settle();
    fireEvent.keyDown(window, { key: "c" });
    await settle();
    const off = screen.getByRole("radio", { name: labels.subtitlesOff });
    expect(off.dataset["focused"]).toBe("true");
    expect(screen.getByText(labels.subtitlesLoading)).toBeDefined();
    await act(async () => arrive([{ id: "1", lang: "en", url: "u" }]));
    expect(screen.getByRole("radio", { name: /English/ })).toBeDefined();
    expect(off.dataset["focused"]).toBe("true");
  });

  it("offers to turn the sound on when the browser starts it muted", () => {
    const { video } = playableVideo();
    act(() => {
      video.muted = true; // what the adapter's autoplay fallback does
      video.dispatchEvent(new Event("volumechange"));
    });
    fireEvent.click(screen.getByRole("button", { name: labels.soundOff }));
    expect(video.muted).toBe(false);
    expect(screen.queryByRole("button", { name: labels.soundOff })).toBeNull();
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

  describe("with the parts of an episode known", () => {
    const SEGMENTS: EpisodeSegments = {
      intro: { startSec: 90, endSec: 150 },
      outro: { startSec: 700, endSec: 990 },
    };
    const next: Route = { screen: "detail", id: "tt1", type: "series" };
    function at(video: HTMLVideoElement, sec: number) {
      video.currentTime = sec;
      fireEvent(video, new Event("timeupdate"));
    }

    it("skips the intro with a button or S, and only during it", async () => {
      const core = fakeCore([], true, SEGMENTS);
      const { video } = playableVideo(core, next, "series");
      await settle();
      at(video, 80);
      const button = () =>
        screen.queryByRole("button", { name: labels.skipIntro });
      expect(button()).toBeNull();
      await press("s");
      expect(video.currentTime).toBe(80);
      at(video, 100);
      fireEvent.click(button()!);
      expect(video.currentTime).toBe(150);
      expect(button()).toBeNull();
      at(video, 100);
      await press("s");
      expect(video.currentTime).toBe(150);
    });

    it("ignores an intro that ends past the end of the file", async () => {
      const core = fakeCore([], true, {
        intro: { startSec: 90, endSec: 5000 },
      });
      const { video } = playableVideo(core, next, "series");
      await settle();
      at(video, 100);
      await press("s");
      expect(video.currentTime).toBe(100);
      expect(
        screen.queryByRole("button", { name: labels.skipIntro }),
      ).toBeNull();
    });

    it("shows an intro's button for its own time after a recap", async () => {
      vi.useFakeTimers();
      try {
        const core = fakeCore([], true, {
          recap: { startSec: 0, endSec: 60 },
          intro: { startSec: 60, endSec: 150 },
        });
        const { video } = playableVideo(core, next, "series");
        await settle();
        const name = labels.skipIntro;
        at(video, 1);
        await act(() => vi.advanceTimersByTimeAsync(7000));
        fireEvent.click(screen.getByRole("button", { name: labels.skipRecap }));
        await act(() => vi.advanceTimersByTimeAsync(5000));
        expect(screen.queryByRole("button", { name })).not.toBeNull();
      } finally {
        vi.useRealTimers();
      }
    });

    it("offers the next episode from the start of the credits", async () => {
      const core = fakeCore([], true, SEGMENTS);
      const { video } = playableVideo(core, next, "series");
      await settle();
      at(video, 690);
      expect(document.querySelector("[data-next-episode]")).toBeNull();
      at(video, 701);
      expect(document.querySelector("[data-next-episode]")).not.toBeNull();
    });

    it("asks nobody while it is turned off, or for a film", async () => {
      const off = fakeCore([], false, SEGMENTS);
      playableVideo(off, next, "series");
      await settle();
      expect(off.segments.getSegments).not.toHaveBeenCalled();
      cleanup();
      const film = fakeCore([], true, SEGMENTS);
      playableVideo(film);
      await settle();
      expect(film.segments.getSegments).not.toHaveBeenCalled();
    });
  });

  describe("at the end of an episode", () => {
    const next: Route = {
      screen: "detail",
      id: "tt1",
      type: "series",
      autoPlay: "tt1:1:2",
      follow: SOURCE,
    };
    async function end(core: Core, route: Route, duration = 1200) {
      vi.useFakeTimers();
      const onNavigate = renderPlayer(core, route);
      await settle();
      const video = document.querySelector("video")!;
      Object.defineProperties(video, {
        duration: { value: duration },
        play: { value: () => Promise.resolve() },
      });
      fireEvent(video, new Event("loadedmetadata"));
      await settle(); // it starts to play
      fireEvent(video, new Event("ended"));
      return onNavigate;
    }
    // One timer starts the next, so go second by second.
    async function wait(seconds: number) {
      for (let i = 0; i < seconds; i++) {
        await act(() => vi.advanceTimersByTimeAsync(1000));
      }
    }
    afterEach(() => vi.useRealTimers());

    it("counts down to the next one, which then starts", async () => {
      const onNavigate = await end(fakeCore(), next);
      screen.getByRole("button", { name: `${labels.nextEpisodeIn} 10` });
      await wait(9);
      expect(onNavigate).not.toHaveBeenCalled();
      await wait(1);
      expect(onNavigate).toHaveBeenCalledExactlyOnceWith(next);
    });

    it("does not go on after a clip that stands in for the episode", async () => {
      const onNavigate = await end(fakeCore(), next, 8);
      await wait(20);
      expect(onNavigate).not.toHaveBeenCalled();
      screen.getByRole("button", { name: labels.nextEpisode });
    });

    it("stays when the countdown is cancelled", async () => {
      const onNavigate = await end(fakeCore(), next);
      fireEvent.click(screen.getByRole("button", { name: labels.cancel }));
      await wait(20);
      expect(onNavigate).not.toHaveBeenCalled();
      screen.getByRole("button", { name: labels.nextEpisode });
    });

    it("waits when that is turned off, or no source carries on", async () => {
      const off = await end(fakeCore([], false), next);
      await wait(20);
      expect(off).not.toHaveBeenCalled();
      cleanup();
      const none = await end(fakeCore(), { ...next, follow: undefined });
      await wait(20);
      expect(none).not.toHaveBeenCalled();
    });
  });

  it("counts an episode as finished when Next is taken near the end", async () => {
    const core = fakeCore();
    const { video } = playableVideo(core, { screen: "home" });
    act(() => {
      video.currentTime = 920; // 92%, below the watched threshold
      video.dispatchEvent(new Event("timeupdate"));
    });
    fireEvent.click(
      await screen.findByRole("button", {
        name: new RegExp(labels.nextEpisode),
      }),
    );
    cleanup();
    expect(core.library.recordProgress).toHaveBeenLastCalledWith(
      expect.objectContaining({ positionSec: 1000, durationSec: 1000 }),
    );
  });

  it("does what the system's media keys ask, and no more", () => {
    const handlers = new Map<string, () => void>();
    Object.defineProperty(navigator, "mediaSession", {
      configurable: true,
      value: {
        setActionHandler: (action: string, handler: () => void) =>
          handlers.set(action, handler),
      },
    });
    try {
      const core = fakeCore();
      const { video, play, pause } = playableVideo(core, { screen: "home" });
      act(() => {
        video.dispatchEvent(new Event("playing"));
        video.currentTime = 920; // the credits, below the watched threshold
        video.dispatchEvent(new Event("timeupdate"));
      });
      play.mockClear();
      act(() => handlers.get("play")!());
      expect([play, pause].map((f) => f.mock.calls.length)).toEqual([0, 0]);
      act(() => handlers.get("pause")!());
      expect(pause).toHaveBeenCalledOnce();
      act(() => handlers.get("nexttrack")!());
      cleanup();
      expect(core.library.recordProgress).toHaveBeenLastCalledWith(
        expect.objectContaining({ positionSec: 1000 }),
      );
    } finally {
      Reflect.deleteProperty(navigator, "mediaSession");
    }
  });

  it("does not when Next is taken earlier", () => {
    const core = fakeCore();
    const { video } = playableVideo(core, { screen: "home" });
    act(() => {
      video.currentTime = 500;
      video.dispatchEvent(new Event("timeupdate"));
    });
    fireEvent.click(screen.getByRole("button", { name: labels.nextEpisode }));
    cleanup();
    expect(core.library.recordProgress).toHaveBeenLastCalledWith(
      expect.objectContaining({ positionSec: 500 }),
    );
  });
});
