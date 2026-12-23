// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §7.1 — web implementation of the PlayerAdapter contract, wrapping an
// HTMLVideoElement. The <video> element lives entirely here in the shell (core
// stays DOM-less, ADR-0001); the playback screen mounts `element` into the DOM.
//
// Implementation notes (from §7.1/§8.3):
// - Codec gap: <video> cannot play most HEVC/x265 and many MKV containers;
//   `behaviorHints.notWebReady` sources emit a non-fatal warning but are still
//   attempted (a native fallback on Tizen/webOS is Phase 3).
// - VOD debrid links are progressive MP4/MKV, which native <video> handles.
// - Live/IPTV: HLS (.m3u8) plays via hls.js (native on Safari), and raw
//   MPEG-TS/FLV via mpegts.js — both behind the StreamEngine seam (stream-engine
//   .ts), MSE-based, dynamically imported, chosen per-source by `engineFor`.
//   Recoverable stalls surface to core as 'reconnecting'.
// - Subtitles (§13.5, ADR-0020): addon subtitle files are listed up front but
//   fetched only when picked, converted SRT→WebVTT (core's srtToVtt), and
//   attached as native <track> elements from a blob URL.
// - Audio tracks use the browser's AudioTrackList where it exists (Safari;
//   Chromium behind a flag); elsewhere the list is empty and the picker hides.

import { srtToVtt } from "@shrimpler/core";
import { languageCode } from "@shrimpler/shared-ui";
import type {
  PlayableSource,
  PlayerAdapter,
  PlayerError,
  PlayerEventName,
  PlayerEventPayload,
  PlayerState,
  TrackInfo,
} from "@shrimpler/core";

/** An addon subtitle file the user can pick; fetched on first selection. */
export interface ExternalSubtitle {
  id: string;
  label: string;
  lang?: string;
  url: string;
}

export type SubtitlePosition = "bottom" | "higher" | "top";

/** Shares of the picture, not numbers of lines: those grow with the text, and
 *  "higher" with large text would end up in the middle. */
const CUE_PLACES: Record<
  SubtitlePosition,
  { line: number | "auto"; snapToLines: boolean }
> = {
  bottom: { line: "auto", snapToLines: true },
  higher: { line: 62, snapToLines: false },
  top: { line: 3, snapToLines: false },
};

interface ExternalEntry {
  info: ExternalSubtitle;
  /** The TextTrack once its <track> is attached; undefined until picked. */
  track?: TextTrack;
  /** Seconds the cues are shifted by (positive = shown later). */
  delaySec?: number;
  loading?: Promise<TextTrack | undefined>;
}

/** Minimal AudioTrackList shape (not in every DOM lib / browser). */
interface AudioTrackLike {
  id: string;
  label: string;
  language: string;
  enabled: boolean;
}
interface AudioTrackListLike {
  length: number;
  [index: number]: AudioTrackLike;
}

function audioTrackList(video: HTMLVideoElement): AudioTrackListLike | null {
  const list = (video as unknown as { audioTracks?: AudioTrackListLike })
    .audioTracks;
  return list !== undefined && list !== null ? list : null;
}
import type { StreamEngine, StreamEngineFactory } from "./stream-engine";
import { createHlsEngine, hlsSupported } from "./hls-engine";
import { createMpegtsEngine, mpegtsSupported } from "./mpegts-engine";
import { proxyStreamUrl } from "./hls-proxy";

/** Buffered seconds ahead of (or covering) the current position; 0 if unknown. */
function bufferedAhead(video: HTMLVideoElement): number {
  let ranges: TimeRanges;
  try {
    ranges = video.buffered;
  } catch {
    return 0;
  }
  if (ranges.length === 0) {
    return 0;
  }
  for (let i = 0; i < ranges.length; i += 1) {
    if (
      ranges.start(i) <= video.currentTime &&
      video.currentTime <= ranges.end(i)
    ) {
      return ranges.end(i);
    }
  }
  return ranges.end(ranges.length - 1);
}

/** Map the element's MediaError to the contract's PlayerError (always fatal). */
function mapError(video: HTMLVideoElement): PlayerError {
  const err = video.error as MediaError | null | undefined;
  return {
    code:
      err === null || err === undefined
        ? "MEDIA_ERR_UNKNOWN"
        : `MEDIA_ERR_${err.code}`,
    message:
      err?.message !== undefined && err.message !== ""
        ? err.message
        : "Playback error",
    fatal: true,
  };
}

const IDLE_STATE: PlayerState = {
  status: "idle",
  positionSec: 0,
  durationSec: 0,
  bufferedSec: 0,
  audioTracks: [],
  subtitleTracks: [],
};

export class Html5VideoPlayerAdapter implements PlayerAdapter {
  private readonly video: HTMLVideoElement;
  private readonly listeners = new Map<
    PlayerEventName,
    Set<(payload: PlayerEventPayload) => void>
  >();
  private readonly domHandlers: Array<[string, EventListener]> = [];
  private state: PlayerState = { ...IDLE_STATE };
  private hasSource = false;
  /** Active MSE engine (hls.js or mpegts.js) for the current source, else null. */
  private engine: StreamEngine | null = null;
  private readonly hlsFactory: StreamEngineFactory;
  private readonly isHlsSupported: () => boolean;
  private readonly mpegtsFactory: StreamEngineFactory;
  private readonly isMpegtsSupported: () => boolean;
  /** Addon subtitle files, by id, in the order they were added. */
  private readonly external = new Map<string, ExternalEntry>();
  /** Blob URLs we created for converted subtitles (revoked on teardown). */
  private readonly blobUrls: string[] = [];
  private readonly fetchText: (url: string) => Promise<string>;

  constructor(deps?: {
    /** Injectable for tests (jsdom can't run MSE); default to the real engines. */
    hlsFactory?: StreamEngineFactory;
    hlsSupported?: () => boolean;
    mpegtsFactory?: StreamEngineFactory;
    mpegtsSupported?: () => boolean;
    /** Injectable for tests; defaults to fetch(url).text(). */
    fetchText?: (url: string) => Promise<string>;
  }) {
    this.fetchText =
      deps?.fetchText ??
      (async (url) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      });
    this.hlsFactory = deps?.hlsFactory ?? createHlsEngine;
    this.isHlsSupported = deps?.hlsSupported ?? hlsSupported;
    this.mpegtsFactory = deps?.mpegtsFactory ?? createMpegtsEngine;
    this.isMpegtsSupported = deps?.mpegtsSupported ?? mpegtsSupported;
    this.video = document.createElement("video");
    this.video.preload = "metadata";
    this.video.playsInline = true;
    this.attachDomHandlers();
  }

  /** The underlying element; the playback screen appends it to the DOM. */
  get element(): HTMLVideoElement {
    return this.video;
  }

  private on_(name: string, fn: EventListener): void {
    this.video.addEventListener(name, fn);
    this.domHandlers.push([name, fn]);
  }

  private attachDomHandlers(): void {
    this.on_("loadedmetadata", () => {
      this.syncTracks();
      this.syncStatus();
    });
    this.on_("durationchange", () => this.syncStatus());
    this.on_("play", () => this.syncStatus());
    this.on_("playing", () => this.syncStatus());
    this.on_("pause", () => this.syncStatus());
    this.on_("seeked", () => this.syncStatus()); // e.g. back from "ended"
    this.on_("canplay", () => this.syncStatus());
    this.on_("waiting", () => this.emit("buffering", { status: "buffering" }));
    this.on_("timeupdate", () =>
      this.emit("timeupdate", {
        positionSec: this.video.currentTime,
        bufferedSec: bufferedAhead(this.video),
      }),
    );
    this.on_("progress", () =>
      this.emit("timeupdate", { bufferedSec: bufferedAhead(this.video) }),
    );
    this.on_("ended", () =>
      this.emit("ended", {
        status: "ended",
        positionSec: this.video.currentTime,
      }),
    );
    this.on_("error", () =>
      this.emit("error", { status: "error", error: mapError(this.video) }),
    );
  }

  private statusFromVideo(): PlayerState["status"] {
    if (!this.hasSource) {
      return "idle";
    }
    if (this.video.error !== null && this.video.error !== undefined) {
      return "error";
    }
    if (this.video.ended) {
      return "ended";
    }
    if (this.video.paused) {
      return "paused";
    }
    // HAVE_FUTURE_DATA (3) or better means it can play through the current frame.
    return this.video.readyState < 3 ? "buffering" : "playing";
  }

  private durationOf(): number {
    return Number.isFinite(this.video.duration)
      ? this.video.duration
      : this.state.durationSec;
  }

  private syncStatus(): void {
    this.emit("statuschange", {
      status: this.statusFromVideo(),
      positionSec: this.video.currentTime,
      durationSec: this.durationOf(),
      bufferedSec: bufferedAhead(this.video),
    });
  }

  /** Native text tracks, excluding the ones we attached for addon files. */
  private nativeTextTracks(): Array<{ id: string; track: TextTrack }> {
    const ours = new Set(
      [...this.external.values()].map((entry) => entry.track),
    );
    const out: Array<{ id: string; track: TextTrack }> = [];
    const tracks = this.video.textTracks;
    for (let i = 0; i < tracks.length; i += 1) {
      const track = tracks[i]!;
      if (ours.has(track)) continue;
      if (track.kind === "subtitles" || track.kind === "captions") {
        out.push({ id: track.id !== "" ? track.id : String(i), track });
      }
    }
    return out;
  }

  private syncTracks(): void {
    const subtitleTracks: TrackInfo[] = this.nativeTextTracks().map(
      ({ id, track }, i) => ({
        id,
        label:
          track.label !== ""
            ? track.label
            : track.language !== ""
              ? track.language
              : `Subtitle ${i + 1}`,
        lang: track.language !== "" ? track.language : undefined,
      }),
    );
    for (const { info } of this.external.values()) {
      subtitleTracks.push({ id: info.id, label: info.label, lang: info.lang });
    }

    const audioTracks: TrackInfo[] = [];
    let activeAudioTrackId: string | undefined;
    const audio = audioTrackList(this.video);
    if (audio !== null) {
      for (let i = 0; i < audio.length; i += 1) {
        const track = audio[i]!;
        const id = track.id !== "" ? track.id : String(i);
        audioTracks.push({
          id,
          label:
            track.label !== ""
              ? track.label
              : track.language !== ""
                ? track.language
                : `Audio ${i + 1}`,
          // "und" is how files say that they don't know.
          lang: /^(und)?$/.test(track.language) ? undefined : track.language,
        });
        if (track.enabled) activeAudioTrackId = id;
      }
    }
    this.emit("tracks", { subtitleTracks, audioTracks, activeAudioTrackId });
    this.syncForced();
  }

  /**
   * With subtitles off, show the forced ones (what is said in another language
   * than the sound) that go with the sound. They are left out of the menu.
   */
  private syncForced(): void {
    const forced = Array.from(this.video.textTracks).filter(
      // Safari's own kind, which the DOM types leave out.
      ({ kind }) => (kind as string) === "forced",
    );
    if (forced.length === 0) return;
    const { audioTracks, activeAudioTrackId, activeSubtitleTrackId } =
      this.state;
    const sound = audioTracks.find(({ id }) => id === activeAudioTrackId)?.lang;
    const isOff = (activeSubtitleTrackId ?? null) === null;
    const match = !isOff
      ? undefined
      : sound !== undefined
        ? forced.find((t) => languageCode(t.language) === languageCode(sound))
        : forced.length === 1
          ? forced[0]
          : undefined;
    for (const track of forced) {
      track.mode = track === match ? "showing" : "disabled";
    }
  }

  /**
   * Offer addon subtitle files (e.g. from the subtitles resource). Listed at
   * once; each is fetched and converted only when selected. Ids already known
   * are ignored, so calling again with a longer list is safe.
   */
  addExternalSubtitles(subtitles: readonly ExternalSubtitle[]): void {
    let added = false;
    for (const info of subtitles) {
      if (!this.external.has(info.id)) {
        this.external.set(info.id, { info });
        added = true;
      }
    }
    if (added) this.syncTracks();
  }

  /** Fetch, convert and attach an addon subtitle file; undefined on failure. */
  private attachExternal(entry: ExternalEntry): Promise<TextTrack | undefined> {
    if (entry.track !== undefined) return Promise.resolve(entry.track);
    entry.loading ??= (async () => {
      try {
        const vtt = srtToVtt(await this.fetchText(entry.info.url));
        const url = URL.createObjectURL(new Blob([vtt], { type: "text/vtt" }));
        this.blobUrls.push(url);
        const el = document.createElement("track");
        el.kind = "subtitles";
        el.label = entry.info.label;
        if (entry.info.lang !== undefined) el.srclang = entry.info.lang;
        // Cues exist only once the file is parsed; adjust them then.
        el.addEventListener("load", () => {
          this.applyDelay(entry);
          this.applyPosition(entry);
        });
        el.src = url;
        this.video.appendChild(el);
        entry.track = el.track;
        return el.track;
      } catch (error) {
        entry.loading = undefined; // allow a retry
        // Superseded by another pick (or torn down): nothing to report.
        if (this.state.activeSubtitleTrackId !== entry.info.id) {
          return undefined;
        }
        this.emit("tracks", { activeSubtitleTrackId: null });
        this.syncForced();
        this.emit("error", {
          error: {
            code: "SUBTITLE_LOAD",
            message:
              error instanceof Error ? error.message : "Subtitle load failed",
            fatal: false,
          },
        });
        return undefined;
      }
    })();
    return entry.loading;
  }

  /** Cue times as authored, so a shift is always measured from the file. */
  private readonly authored = new WeakMap<TextTrackCue, [number, number]>();

  private applyDelay(entry: ExternalEntry): void {
    const delay = entry.delaySec ?? 0;
    for (const cue of Array.from(entry.track?.cues ?? [])) {
      let times = this.authored.get(cue);
      if (times === undefined) {
        if (delay === 0) continue;
        times = [cue.startTime, cue.endTime];
        this.authored.set(cue, times);
      }
      cue.startTime = Math.max(0, times[0] + delay);
      cue.endTime = Math.max(0, times[1] + delay);
    }
  }

  /**
   * Shift an addon subtitle file against the video (positive = later). Returns
   * false for tracks inside the media file, whose cues arrive as they play.
   */
  setSubtitleDelay(trackId: string, delaySec: number): boolean {
    const entry = this.external.get(trackId);
    if (entry === undefined) return false;
    entry.delaySec = delaySec;
    this.applyDelay(entry);
    return true;
  }

  private subtitlePosition: SubtitlePosition = "bottom";
  /** Cues that `applyPosition` has moved, and may move again. */
  private readonly placed = new WeakSet<TextTrackCue>();

  private applyPosition({ track }: ExternalEntry): void {
    const { line, snapToLines } = CUE_PLACES[this.subtitlePosition];
    for (const cue of Array.from(track?.cues ?? []) as VTTCue[]) {
      // Leave cues that their author put somewhere, e.g. over a sign.
      if (!this.placed.has(cue)) {
        if (cue.line !== "auto" || line === "auto") continue;
        this.placed.add(cue);
      }
      cue.snapToLines = snapToLines;
      cue.line = line;
    }
  }

  /**
   * Where addon subtitles go. Tracks inside the media file stay where they are,
   * as their cues arrive while it plays.
   */
  setSubtitlePosition(position: SubtitlePosition): void {
    this.subtitlePosition = position;
    for (const entry of this.external.values()) this.applyPosition(entry);
  }

  private emit(event: PlayerEventName, payload: PlayerEventPayload = {}): void {
    // Merge the stateful fields so getState() reflects the latest event.
    this.state = { ...this.state, ...payload };
    const subs = this.listeners.get(event);
    if (subs !== undefined) {
      for (const cb of subs) {
        cb(payload);
      }
    }
  }

  /**
   * Pick the playback path for a source:
   * - `hls`    — .m3u8, unless the browser plays HLS natively (Safari/iOS).
   * - `mpegts` — raw MPEG-TS/FLV (.ts/.flv), or a kind:'live' source with no VOD
   *   extension (Xtream live is .m3u8 and caught above; M3U live is often .ts).
   * - `native` — progressive files, or HLS on browsers with native support.
   */
  private engineFor(source: PlayableSource): "hls" | "mpegts" | "native" {
    const url = source.url ?? "";
    // HLS: prefer hls.js wherever MSE runs (Chrome/Firefox/Edge/desktop Safari) —
    // it is more robust and, unlike native <video>, reports *why* a load fails.
    // Native HLS is the fallback only where hls.js can't run (older iOS Safari,
    // where native <video> plays HLS and needs no CORS).
    if (/\.m3u8(\?|#|$)/i.test(url)) {
      // hls.js when MSE runs; otherwise native <video> (iOS Safari plays HLS).
      return this.isHlsSupported() ? "hls" : "native";
    }
    const tsLike =
      /\.(ts|flv|m2ts|mts)(\?|#|$)/i.test(url) || source.kind === "live";
    return tsLike && this.isMpegtsSupported() ? "mpegts" : "native";
  }

  private destroyEngine(): void {
    if (this.engine !== null) {
      this.engine.destroy();
      this.engine = null;
    }
  }

  load(source: PlayableSource): Promise<void> {
    if (source.url === undefined) {
      return Promise.reject(
        new Error("Html5VideoPlayerAdapter.load: source has no resolved url"),
      );
    }
    const url = source.url;
    // A prior MSE engine must be torn down before a new source loads.
    this.destroyEngine();

    return new Promise<void>((resolve, reject) => {
      if (source.behaviorHints?.notWebReady === true) {
        // Non-fatal: attempt playback but let the UI warn (§8.3 codec gap).
        this.emit("error", {
          error: {
            code: "NOT_WEB_READY",
            message: "This source may not play in the browser.",
            fatal: false,
          },
        });
      }

      this.hasSource = true;
      this.emit("statuschange", { status: "loading" });
      if (source.subtitles !== undefined && source.subtitles.length > 0) {
        this.addExternalSubtitles(
          source.subtitles.map((sub) => ({
            id: `sub:${sub.id}`,
            label: sub.lang,
            lang: sub.lang,
            url: sub.url,
          })),
        );
      }

      const engineKind = this.engineFor(source);
      if (import.meta.env.DEV) {
        console.info("[player] load", {
          engine: engineKind,
          kind: source.kind,
          url,
          hlsSupported: this.isHlsSupported(),
          mpegtsSupported: this.isMpegtsSupported(),
        });
      }
      if (engineKind !== "native") {
        // The engine drives the same <video> element, so the DOM handlers
        // attached in the constructor (timeupdate/ended/…) keep working; only
        // load lifecycle + reconnect come through the engine callbacks.
        // hls.js/mpegts.js fetch via XHR, so IPTV's missing CORS headers block
        // them; in dev, route through the local proxy (native <video> below is
        // CORS-exempt and needs no proxy). See hls-proxy.ts.
        const engineUrl = import.meta.env.DEV ? proxyStreamUrl(url) : url;
        const factory =
          engineKind === "hls" ? this.hlsFactory : this.mpegtsFactory;
        const fatalCode = engineKind === "hls" ? "HLS_FATAL" : "MPEGTS_FATAL";
        this.engine = factory({
          headers: source.headers,
          isLive: source.kind === "live",
        });
        this.engine.load(engineUrl, this.video, {
          onManifestParsed: () => {
            this.syncStatus();
            resolve();
          },
          onReconnecting: () =>
            this.emit("reconnecting", { status: "buffering" }),
          onFatalError: (message) => {
            this.emit("error", {
              status: "error",
              error: { code: fatalCode, message, fatal: true },
            });
            reject(new Error(`Html5VideoPlayerAdapter.load: ${message}`));
          },
        });
        return;
      }

      // Native path: progressive files, or HLS on browsers with native support.
      const onLoaded = (): void => {
        cleanup();
        resolve();
      };
      const onError = (): void => {
        cleanup();
        reject(new Error("Html5VideoPlayerAdapter.load: media error"));
      };
      const cleanup = (): void => {
        this.video.removeEventListener("loadedmetadata", onLoaded);
        this.video.removeEventListener("error", onError);
      };
      this.video.addEventListener("loadedmetadata", onLoaded);
      this.video.addEventListener("error", onError);
      this.video.src = url;
      this.video.load();
    });
  }

  play(): void {
    void this.video.play().catch((error: unknown) => {
      // Only the autoplay policy calls for muting. A pause or a new source also
      // rejects play() (AbortError), and must not silence the video.
      if ((error as Error | undefined)?.name !== "NotAllowedError") return;
      // Autoplay policy blocked an unmuted start — common for live, which begins
      // playing without a fresh user gesture. Retry muted (always permitted) so
      // the picture appears (and mpegts.js's stall-jumper can seek to the live
      // edge); the UI can then offer an unmute control.
      this.video.muted = true;
      void this.video.play().catch(() => {
        // Still blocked — the on-screen Play button (a direct gesture) starts it.
      });
    });
  }

  pause(): void {
    this.video.pause();
  }

  seek(positionSec: number): void {
    this.video.currentTime = positionSec;
  }

  stop(): void {
    this.destroyEngine();
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
    this.hasSource = false;
    this.emit("statuschange", { status: "idle", positionSec: 0 });
  }

  selectSubtitle(trackId: string | null): void {
    // Hide everything first; at most one track shows.
    for (const { track } of this.nativeTextTracks()) {
      track.mode = "disabled";
    }
    for (const entry of this.external.values()) {
      if (entry.track !== undefined) entry.track.mode = "disabled";
    }
    this.emit("tracks", { activeSubtitleTrackId: trackId });
    this.syncForced();
    if (trackId === null) return;

    const entry = this.external.get(trackId);
    if (entry !== undefined) {
      void this.attachExternal(entry).then((track) => {
        // Only show it if it's still the selected one.
        if (
          track !== undefined &&
          this.state.activeSubtitleTrackId === trackId
        ) {
          track.mode = "showing";
          // A track that is off has no cues, so it missed any change.
          this.applyPosition(entry);
        }
      });
      return;
    }
    const native = this.nativeTextTracks().find((t) => t.id === trackId);
    if (native !== undefined) native.track.mode = "showing";
  }

  selectAudioTrack(trackId: string): void {
    const audio = audioTrackList(this.video);
    if (audio === null) return; // not supported here: contract-legal no-op
    for (let i = 0; i < audio.length; i += 1) {
      const track = audio[i]!;
      const id = track.id !== "" ? track.id : String(i);
      track.enabled = id === trackId;
    }
    this.emit("tracks", { activeAudioTrackId: trackId });
    this.syncForced();
  }

  setPlaybackRate(rate: number): void {
    this.video.playbackRate = rate;
  }

  getState(): PlayerState {
    return {
      ...this.state,
      status: this.statusFromVideo(),
      positionSec: this.video.currentTime,
      durationSec: this.durationOf(),
      bufferedSec: bufferedAhead(this.video),
    };
  }

  on(
    event: PlayerEventName,
    cb: (payload: PlayerEventPayload) => void,
  ): () => void {
    let subs = this.listeners.get(event);
    if (subs === undefined) {
      subs = new Set();
      this.listeners.set(event, subs);
    }
    subs.add(cb);
    return () => {
      this.listeners.get(event)?.delete(cb);
    };
  }

  destroy(): void {
    this.destroyEngine();
    for (const [name, fn] of this.domHandlers) {
      this.video.removeEventListener(name, fn);
    }
    this.domHandlers.length = 0;
    this.listeners.clear();
    for (const url of this.blobUrls) URL.revokeObjectURL(url);
    this.blobUrls.length = 0;
    this.external.clear();
    this.video.pause();
    this.video.removeAttribute("src");
    this.video.load();
    this.hasSource = false;
  }
}
