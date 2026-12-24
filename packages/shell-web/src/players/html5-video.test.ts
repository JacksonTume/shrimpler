// SPDX-License-Identifier: AGPL-3.0-or-later
// Html5VideoPlayerAdapter tests in jsdom: drive the wrapped <video> by defining
// media properties and dispatching native events, then assert the mapping to the
// PlayerAdapter contract (events, getState, unsubscribe). No real playback — the
// element's currentTime/duration/error are stubbed per-case.

import { afterEach, describe, expect, it, vi } from "vitest";
import type { PlayableSource } from "@shrimpler/core";
import { Html5VideoPlayerAdapter } from "./html5-video";
import type {
  HlsCallbacks,
  HlsEngine,
  HlsEngineOptions,
  HlsFactory,
} from "./hls-engine";
import type {
  StreamEngine,
  StreamEngineCallbacks,
  StreamEngineFactory,
  StreamEngineOptions,
} from "./stream-engine";
import { proxyStreamUrl } from "./hls-proxy";

function source(over: Partial<PlayableSource> = {}): PlayableSource {
  return { id: "s", kind: "vod", url: "https://dl/x.mp4", ...over };
}

/** Override a media element getter (currentTime, duration, error, …) for a case. */
function define(el: HTMLVideoElement, prop: string, value: unknown): void {
  Object.defineProperty(el, prop, { value, configurable: true });
}

/**
 * A fake HlsEngine that records how it was driven and exposes its callbacks so a
 * test can simulate manifest-parsed / reconnecting / fatal events. jsdom has no
 * MSE, so the real engine is never constructed.
 */
function fakeHls() {
  const engine = {
    loadedUrl: undefined as string | undefined,
    attachedTo: undefined as HTMLVideoElement | undefined,
    options: undefined as HlsEngineOptions | undefined,
    callbacks: undefined as HlsCallbacks | undefined,
    destroyed: false,
    load(url: string, video: HTMLVideoElement, callbacks: HlsCallbacks): void {
      engine.loadedUrl = url;
      engine.attachedTo = video;
      engine.callbacks = callbacks;
    },
    destroy(): void {
      engine.destroyed = true;
    },
  };
  const factory: HlsFactory = (options) => {
    engine.options = options;
    return engine as HlsEngine;
  };
  return { engine, factory };
}

/** Build an adapter that routes HLS through the fake engine (hls "supported"). */
function hlsAdapter(factory: HlsFactory): Html5VideoPlayerAdapter {
  return new Html5VideoPlayerAdapter({
    hlsFactory: factory,
    hlsSupported: () => true,
  });
}

/** Same fake, typed for the generic stream engine, for the MPEG-TS path. */
function fakeMpegts() {
  const engine = {
    loadedUrl: undefined as string | undefined,
    attachedTo: undefined as HTMLVideoElement | undefined,
    options: undefined as StreamEngineOptions | undefined,
    callbacks: undefined as StreamEngineCallbacks | undefined,
    destroyed: false,
    load(
      url: string,
      video: HTMLVideoElement,
      callbacks: StreamEngineCallbacks,
    ): void {
      engine.loadedUrl = url;
      engine.attachedTo = video;
      engine.callbacks = callbacks;
    },
    destroy(): void {
      engine.destroyed = true;
    },
  };
  const factory: StreamEngineFactory = (options) => {
    engine.options = options;
    return engine as StreamEngine;
  };
  return { engine, factory };
}

/** Build an adapter that routes MPEG-TS through the fake engine ("supported"). */
function mpegtsAdapter(factory: StreamEngineFactory): Html5VideoPlayerAdapter {
  return new Html5VideoPlayerAdapter({
    mpegtsFactory: factory,
    mpegtsSupported: () => true,
  });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Html5VideoPlayerAdapter", () => {
  it("reports idle state before any source is loaded", () => {
    const adapter = new Html5VideoPlayerAdapter();
    expect(adapter.getState().status).toBe("idle");
  });

  it("rejects load() when the source has no resolved url", async () => {
    const adapter = new Html5VideoPlayerAdapter();
    await expect(adapter.load(source({ url: undefined }))).rejects.toThrow();
  });

  it("resolves load() on loadedmetadata and sets the element src", async () => {
    const adapter = new Html5VideoPlayerAdapter();
    const pending = adapter.load(source({ url: "https://dl/movie.mp4" }));
    expect(adapter.element.getAttribute("src")).toBe("https://dl/movie.mp4");
    adapter.element.dispatchEvent(new Event("loadedmetadata"));
    await expect(pending).resolves.toBeUndefined();
  });

  it("rejects load() on a media error event", async () => {
    const adapter = new Html5VideoPlayerAdapter();
    const pending = adapter.load(source());
    adapter.element.dispatchEvent(new Event("error"));
    await expect(pending).rejects.toThrow();
  });

  it("maps timeupdate to a positionSec payload", () => {
    const adapter = new Html5VideoPlayerAdapter();
    const cb = vi.fn();
    adapter.on("timeupdate", cb);

    define(adapter.element, "currentTime", 42);
    adapter.element.dispatchEvent(new Event("timeupdate"));

    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0]![0]).toMatchObject({ positionSec: 42 });
  });

  it("maps an ended event and reflects it in getState", async () => {
    const adapter = new Html5VideoPlayerAdapter();
    const cb = vi.fn();
    adapter.on("ended", cb);
    // Give it a source so status derivation is active.
    const pending = adapter.load(source());
    adapter.element.dispatchEvent(new Event("loadedmetadata"));
    await pending;

    define(adapter.element, "ended", true);
    adapter.element.dispatchEvent(new Event("ended"));

    expect(cb).toHaveBeenCalledTimes(1);
    expect(adapter.getState().status).toBe("ended");
  });

  it("maps a media error to a fatal PlayerError payload", () => {
    const adapter = new Html5VideoPlayerAdapter();
    const cb = vi.fn();
    adapter.on("error", cb);

    define(adapter.element, "error", { code: 3, message: "decode failed" });
    adapter.element.dispatchEvent(new Event("error"));

    expect(cb).toHaveBeenCalledTimes(1);
    expect(cb.mock.calls[0]![0]!.error).toMatchObject({
      code: "MEDIA_ERR_3",
      message: "decode failed",
      fatal: true,
    });
  });

  it("emits a non-fatal warning for a notWebReady source", async () => {
    const adapter = new Html5VideoPlayerAdapter();
    const cb = vi.fn();
    adapter.on("error", cb);

    const pending = adapter.load(
      source({ behaviorHints: { notWebReady: true } }),
    );
    adapter.element.dispatchEvent(new Event("loadedmetadata"));
    await pending;

    expect(cb).toHaveBeenCalled();
    expect(cb.mock.calls[0]![0]!.error).toMatchObject({
      code: "NOT_WEB_READY",
      fatal: false,
    });
  });

  it("stops delivering events after the subscriber unsubscribes", () => {
    const adapter = new Html5VideoPlayerAdapter();
    const cb = vi.fn();
    const unsub = adapter.on("timeupdate", cb);

    adapter.element.dispatchEvent(new Event("timeupdate"));
    unsub();
    adapter.element.dispatchEvent(new Event("timeupdate"));

    expect(cb).toHaveBeenCalledTimes(1);
  });

  it("detaches DOM handlers on destroy", () => {
    const adapter = new Html5VideoPlayerAdapter();
    const cb = vi.fn();
    adapter.on("timeupdate", cb);

    adapter.destroy();
    adapter.element.dispatchEvent(new Event("timeupdate"));

    expect(cb).not.toHaveBeenCalled();
  });

  describe("HLS path", () => {
    it("routes an .m3u8 source through the hls engine with its headers", async () => {
      const { engine, factory } = fakeHls();
      const adapter = hlsAdapter(factory);

      const pending = adapter.load(
        source({
          kind: "live",
          url: "https://cdn/live.m3u8",
          headers: { Referer: "http://r/" },
        }),
      );

      // In dev the engine url is routed through the CORS proxy (hls-proxy.ts).
      expect(engine.loadedUrl).toBe(proxyStreamUrl("https://cdn/live.m3u8"));
      expect(engine.attachedTo).toBe(adapter.element);
      expect(engine.options?.headers).toEqual({ Referer: "http://r/" });
      // The native path was not used — no src assigned to the element.
      expect(adapter.element.getAttribute("src")).toBeNull();

      engine.callbacks?.onManifestParsed();
      await expect(pending).resolves.toBeUndefined();
    });

    it("emits reconnecting on a recoverable hls error", async () => {
      const { engine, factory } = fakeHls();
      const adapter = hlsAdapter(factory);
      const cb = vi.fn();
      adapter.on("reconnecting", cb);

      const pending = adapter.load(source({ url: "https://cdn/live.m3u8" }));
      engine.callbacks?.onReconnecting();

      expect(cb).toHaveBeenCalledTimes(1);
      // Resolve so the pending load promise doesn't dangle.
      engine.callbacks?.onManifestParsed();
      await pending;
    });

    it("rejects the load and emits a fatal error on an unrecoverable hls error", async () => {
      const { engine, factory } = fakeHls();
      const adapter = hlsAdapter(factory);
      const cb = vi.fn();
      adapter.on("error", cb);

      const pending = adapter.load(source({ url: "https://cdn/live.m3u8" }));
      engine.callbacks?.onFatalError("levelLoadError");

      await expect(pending).rejects.toThrow(/levelLoadError/);
      expect(cb.mock.calls[0]![0]!.error).toMatchObject({
        code: "HLS_FATAL",
        fatal: true,
      });
    });

    it("destroys the hls engine on stop and on destroy", async () => {
      const { engine, factory } = fakeHls();
      const adapter = hlsAdapter(factory);
      const pending = adapter.load(source({ url: "https://cdn/live.m3u8" }));
      engine.callbacks?.onManifestParsed();
      await pending;

      adapter.destroy();
      expect(engine.destroyed).toBe(true);
    });

    it("keeps the native path for a progressive source (no hls engine)", () => {
      const { engine, factory } = fakeHls();
      const adapter = hlsAdapter(factory);

      void adapter.load(source({ url: "https://dl/movie.mp4" }));

      expect(engine.loadedUrl).toBeUndefined();
      expect(adapter.element.getAttribute("src")).toBe("https://dl/movie.mp4");
    });
  });

  describe("MPEG-TS path", () => {
    it("routes a raw .ts live source through the mpegts engine", async () => {
      const { engine, factory } = fakeMpegts();
      const adapter = mpegtsAdapter(factory);

      const pending = adapter.load(
        source({ kind: "live", url: "https://cdn/live/1.ts" }),
      );

      expect(engine.loadedUrl).toBe(proxyStreamUrl("https://cdn/live/1.ts"));
      expect(engine.attachedTo).toBe(adapter.element);
      expect(engine.options?.isLive).toBe(true);
      // Not the native path — no src assigned to the element.
      expect(adapter.element.getAttribute("src")).toBeNull();

      engine.callbacks?.onManifestParsed();
      await expect(pending).resolves.toBeUndefined();
    });

    it("routes an extensionless live source through the mpegts engine", () => {
      const { engine, factory } = fakeMpegts();
      const adapter = mpegtsAdapter(factory);

      void adapter.load(source({ kind: "live", url: "https://host/live/42" }));

      expect(engine.loadedUrl).toBe(proxyStreamUrl("https://host/live/42"));
      expect(adapter.element.getAttribute("src")).toBeNull();
    });

    it("rejects the load and emits a fatal error on an unrecoverable ts error", async () => {
      const { engine, factory } = fakeMpegts();
      const adapter = mpegtsAdapter(factory);
      const cb = vi.fn();
      adapter.on("error", cb);

      const pending = adapter.load(
        source({ kind: "live", url: "https://cdn/x.ts" }),
      );
      engine.callbacks?.onFatalError("mediaMSEError");

      await expect(pending).rejects.toThrow(/mediaMSEError/);
      expect(cb.mock.calls[0]![0]!.error).toMatchObject({
        code: "MPEGTS_FATAL",
        fatal: true,
      });
    });

    it("destroys the mpegts engine on destroy", async () => {
      const { engine, factory } = fakeMpegts();
      const adapter = mpegtsAdapter(factory);
      const pending = adapter.load(
        source({ kind: "live", url: "https://cdn/x.ts" }),
      );
      engine.callbacks?.onManifestParsed();
      await pending;

      adapter.destroy();
      expect(engine.destroyed).toBe(true);
    });

    it("keeps the native path for a progressive VOD source (no ts engine)", () => {
      const { engine, factory } = fakeMpegts();
      const adapter = mpegtsAdapter(factory);

      void adapter.load(source({ kind: "vod", url: "https://dl/movie.mp4" }));

      expect(engine.loadedUrl).toBeUndefined();
      expect(adapter.element.getAttribute("src")).toBe("https://dl/movie.mp4");
    });
  });
});

describe("Html5VideoPlayerAdapter addon subtitles", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lists addon subtitles without fetching, then fetches and converts on select", async () => {
    const createObjectURL = vi.fn(() => "blob:sub");
    vi.stubGlobal("URL", Object.assign(URL, { createObjectURL }));
    const fetchText = vi.fn(() =>
      Promise.resolve("1\n00:00:01,000 --> 00:00:02,000\nHi\n"),
    );
    const adapter = new Html5VideoPlayerAdapter({ fetchText });
    const onTracks = vi.fn();
    adapter.on("tracks", onTracks);

    adapter.addExternalSubtitles([
      { id: "en-1", label: "English", lang: "en", url: "https://subs/1.srt" },
    ]);
    expect(adapter.getState().subtitleTracks).toEqual([
      { id: "en-1", label: "English", lang: "en" },
    ]);
    expect(fetchText).not.toHaveBeenCalled();

    adapter.selectSubtitle("en-1");
    expect(adapter.getState().activeSubtitleTrackId).toBe("en-1");
    await vi.waitFor(() => expect(createObjectURL).toHaveBeenCalled());
    expect(fetchText).toHaveBeenCalledWith("https://subs/1.srt");
    const blob = (createObjectURL.mock.calls[0] as unknown as [Blob])[0];
    expect(await blob.text()).toContain("00:00:01.000 --> 00:00:02.000");
    const track = adapter.element.querySelector("track");
    expect(track?.getAttribute("srclang")).toBe("en");

    // Selecting again doesn't refetch; adding the same id again is a no-op.
    adapter.selectSubtitle(null);
    adapter.selectSubtitle("en-1");
    adapter.addExternalSubtitles([
      { id: "en-1", label: "English", url: "https://subs/1.srt" },
    ]);
    await Promise.resolve();
    expect(fetchText).toHaveBeenCalledTimes(1);
    adapter.destroy();
  });

  it("reports a failed subtitle fetch as non-fatal and allows a retry", async () => {
    const fetchText = vi
      .fn()
      .mockRejectedValueOnce(new Error("CORS"))
      .mockResolvedValueOnce("WEBVTT\n");
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x") }),
    );
    const adapter = new Html5VideoPlayerAdapter({ fetchText });
    const onError = vi.fn();
    adapter.on("error", onError);
    adapter.addExternalSubtitles([{ id: "x", label: "X", url: "u" }]);

    adapter.selectSubtitle("x");
    await vi.waitFor(() =>
      expect(onError).toHaveBeenCalledWith({
        error: expect.objectContaining({
          code: "SUBTITLE_LOAD",
          fatal: false,
        }) as unknown,
      }),
    );
    adapter.selectSubtitle("x");
    await vi.waitFor(() => expect(fetchText).toHaveBeenCalledTimes(2));
    adapter.destroy();
  });

  it("moves subtitles and puts them back, but not ones with their own line", async () => {
    vi.stubGlobal(
      "URL",
      Object.assign(URL, { createObjectURL: vi.fn(() => "blob:x") }),
    );
    const adapter = new Html5VideoPlayerAdapter({
      fetchText: () => Promise.resolve("WEBVTT\n"),
    });
    const cue = (line: string | number) => ({
      line,
      snapToLines: true,
      startTime: 0,
      endTime: 1,
    });
    const plain = cue("auto");
    const placed = cue(3);
    // As in a browser: a track that is off has no cues.
    const track = {
      mode: "disabled",
      get cues() {
        return this.mode === "disabled" ? null : [plain, placed];
      },
    };
    const create = document.createElement.bind(document);
    vi.spyOn(document, "createElement").mockImplementation((name: string) => {
      const element = create(name);
      if (name === "track") {
        Object.defineProperty(element, "track", { value: track });
      }
      return element;
    });
    adapter.addExternalSubtitles([{ id: "x", label: "X", url: "u" }]);
    adapter.setSubtitlePosition("higher"); // before the file is there
    adapter.selectSubtitle("x");
    await vi.waitFor(() => expect(track.mode).toBe("showing"));
    adapter.element.querySelector("track")!.dispatchEvent(new Event("load"));
    expect([plain.line, plain.snapToLines, placed.line]).toEqual([
      62,
      false,
      3,
    ]);
    // Changed while off, it holds once they are on again.
    adapter.selectSubtitle(null);
    adapter.setSubtitlePosition("top");
    adapter.selectSubtitle("x");
    await vi.waitFor(() => expect(plain.line).toBe(3));
    expect([plain.snapToLines, placed.line]).toEqual([false, 3]);
    adapter.setSubtitlePosition("bottom");
    expect([plain.line, placed.line]).toEqual(["auto", 3]);
    adapter.destroy();
  });

  it("shows forced subtitles in the language of the sound while off", () => {
    const adapter = new Html5VideoPlayerAdapter();
    const track = (kind: string, language: string) => ({
      kind,
      language,
      id: `${kind}-${language}`,
      label: "",
      mode: "disabled",
    });
    const english = track("forced", "en");
    const french = track("forced", "fr");
    const full = track("subtitles", "fr");
    const sound = (language: string, enabled: boolean) => ({
      id: language,
      label: "",
      language,
      enabled,
    });
    Object.defineProperties(adapter.element, {
      textTracks: { value: [english, french, full] },
      audioTracks: { value: [sound("eng", true), sound("fra", false)] },
    });
    adapter.element.dispatchEvent(new Event("loadedmetadata"));
    expect(adapter.getState().subtitleTracks).toHaveLength(1); // not in the menu
    const modes = () => [english.mode, french.mode, full.mode];
    expect(modes()).toEqual(["showing", "disabled", "disabled"]);
    adapter.selectAudioTrack("fra");
    expect(modes()).toEqual(["disabled", "showing", "disabled"]);
    adapter.selectSubtitle(full.id);
    expect(modes()).toEqual(["disabled", "disabled", "showing"]);
    adapter.selectSubtitle(null);
    expect(modes()).toEqual(["disabled", "showing", "disabled"]);
    adapter.destroy();
  });

  it("matches forced subtitles to the sound across regions", () => {
    const adapter = new Html5VideoPlayerAdapter();
    const forced = (language: string) => ({
      kind: "forced",
      language,
      id: language,
      label: "",
      mode: "disabled",
    });
    const tracks = [forced("fr"), forced("en"), forced("en-GB")];
    const sound = (language: string, enabled: boolean) => ({
      id: language,
      label: "",
      language,
      enabled,
    });
    Object.defineProperties(adapter.element, {
      textTracks: { value: tracks },
      audioTracks: { value: [sound("en-US", true), sound("en-GB", false)] },
    });
    adapter.element.dispatchEvent(new Event("loadedmetadata"));
    const showing = () =>
      tracks.filter(({ mode }) => mode === "showing").map(({ id }) => id);
    expect(showing()).toEqual(["en"]);
    adapter.selectAudioTrack("en-GB");
    expect(showing()).toEqual(["en-GB"]);
    adapter.destroy();
  });

  it("goes back to Off when the picked file can't be loaded", async () => {
    const adapter = new Html5VideoPlayerAdapter({
      fetchText: () => Promise.reject(new Error("CORS")),
    });
    adapter.addExternalSubtitles([{ id: "x", label: "X", url: "u" }]);
    adapter.selectSubtitle("x");
    expect(adapter.getState().activeSubtitleTrackId).toBe("x");
    await vi.waitFor(() =>
      expect(adapter.getState().activeSubtitleTrackId).toBeNull(),
    );
    adapter.destroy();
  });
});

describe("Html5VideoPlayerAdapter autoplay fallback", () => {
  it.each([
    ["NotAllowedError", true],
    ["AbortError", false],
  ])("on %s, muted becomes %s", async (name, muted) => {
    const adapter = new Html5VideoPlayerAdapter();
    const play = vi
      .fn()
      .mockRejectedValueOnce(new DOMException("", name))
      .mockResolvedValue(undefined);
    adapter.element.play = play;
    adapter.play();
    await new Promise((resolve) => setTimeout(resolve));
    expect(adapter.element.muted).toBe(muted);
    expect(play).toHaveBeenCalledTimes(muted ? 2 : 1);
    adapter.destroy();
  });
});
