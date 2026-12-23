// SPDX-License-Identifier: AGPL-3.0-or-later
// @vitest-environment jsdom
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useMediaSession } from "./use-media-session";
import type { MediaSessionTarget } from "./use-media-session";

const handlers = new Map<string, MediaSessionActionHandler>();
const session = {
  metadata: null as { title: string } | null,
  playbackState: "none",
  setPositionState: vi.fn(),
  setActionHandler: (
    action: string,
    handler: MediaSessionActionHandler | null,
  ) => {
    if (action === "seekto") throw new TypeError("unknown action");
    if (handler === null) handlers.delete(action);
    else handlers.set(action, handler);
  },
};

const target = (
  more: Partial<MediaSessionTarget> = {},
): MediaSessionTarget => ({
  title: "A Show · S1E1",
  poster: undefined,
  isPlaying: true,
  durationSec: 100,
  positionSec: 10,
  rate: 1,
  onPlay: vi.fn(),
  onPause: vi.fn(),
  onSkip: vi.fn(),
  onSeek: vi.fn(),
  onNext: vi.fn(),
  ...more,
});
const send = (action: MediaSessionAction) => handlers.get(action)?.({ action });

beforeEach(() => {
  Object.defineProperty(navigator, "mediaSession", {
    value: session,
    configurable: true,
  });
  vi.stubGlobal(
    "MediaMetadata",
    class {
      title: string;
      constructor({ title, artwork = [] }: MediaMetadataInit) {
        for (const { src } of artwork) new URL(src); // throws, as browsers do
        this.title = title ?? "";
      }
    },
  );
});
afterEach(() => {
  cleanup();
  Reflect.deleteProperty(navigator, "mediaSession");
  vi.unstubAllGlobals();
  session.setPositionState.mockClear();
});

describe("useMediaSession", () => {
  it("tells the system what is playing, and clears it when leaving", () => {
    const { rerender, unmount } = renderHook(useMediaSession, {
      initialProps: target(),
    });
    expect(session.metadata?.title).toBe("A Show · S1E1");
    expect(session.playbackState).toBe("playing");
    expect(session.setPositionState).toHaveBeenLastCalledWith({
      duration: 100,
      playbackRate: 1,
      position: 10,
    });
    rerender(target({ isPlaying: false }));
    expect(session.playbackState).toBe("paused");
    unmount();
    expect([session.metadata, session.playbackState]).toEqual([null, "none"]);
    expect(handlers.size).toBe(0);
  });

  it("goes without a poster that has no valid address", () => {
    renderHook(useMediaSession, {
      initialProps: target({ poster: "https://" }),
    });
    expect(session.metadata?.title).toBe("A Show · S1E1");
  });

  it("does what the keys ask, with what is current", () => {
    const { rerender } = renderHook(useMediaSession, {
      initialProps: target(),
    });
    const latest = target();
    rerender(latest);
    for (const action of [
      "play",
      "pause",
      "seekbackward",
      "seekforward",
      "nexttrack",
    ] as const) {
      send(action);
    }
    expect(latest.onPlay).toHaveBeenCalledOnce();
    expect(latest.onPause).toHaveBeenCalledOnce();
    expect(vi.mocked(latest.onSkip!).mock.calls).toEqual([[-1], [1]]);
    expect(latest.onNext).toHaveBeenCalledOnce();
  });

  it("leaves out what can't be done", () => {
    renderHook(useMediaSession, {
      initialProps: target({
        durationSec: 0,
        onSkip: undefined,
        onSeek: undefined,
        onNext: undefined,
      }),
    });
    expect([...handlers.keys()]).toEqual(["play", "pause"]);
    expect(session.setPositionState).toHaveBeenLastCalledWith(undefined);
  });

  it("does nothing in a browser without it", () => {
    Reflect.deleteProperty(navigator, "mediaSession");
    renderHook(useMediaSession, { initialProps: target() });
    expect(handlers.size).toBe(0);
  });
});
