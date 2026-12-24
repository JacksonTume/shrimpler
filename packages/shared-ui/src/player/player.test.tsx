// SPDX-License-Identifier: AGPL-3.0-or-later
// The player's shared interaction rules (ADR-0022), with fake timers.

import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CONTROLS_IDLE_MS,
  SKIP_SETTLE_MS,
  formatTime,
  findPreferredTrack,
  groupSubtitles,
  languageName,
  skipStep,
  useControlsVisibility,
  useSeeker,
} from "./index";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const advance = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });

describe("useControlsVisibility", () => {
  it("hides after the idle time and returns on reveal", () => {
    const { result } = renderHook(() => useControlsVisibility(false));
    expect(result.current.visible).toBe(true);
    advance(CONTROLS_IDLE_MS);
    expect(result.current.visible).toBe(false);
    act(() => result.current.reveal());
    expect(result.current.visible).toBe(true);
  });

  it("restarts the countdown on each reveal", () => {
    const { result } = renderHook(() => useControlsVisibility(false));
    advance(CONTROLS_IDLE_MS - 100);
    act(() => result.current.reveal());
    advance(CONTROLS_IDLE_MS - 100);
    expect(result.current.visible).toBe(true);
    advance(100);
    expect(result.current.visible).toBe(false);
  });

  it("stays while held, then counts down afresh once released", () => {
    const { result, rerender } = renderHook(
      ({ hold }) => useControlsVisibility(hold),
      { initialProps: { hold: true } },
    );
    advance(CONTROLS_IDLE_MS * 3);
    expect(result.current.visible).toBe(true);
    rerender({ hold: false });
    advance(CONTROLS_IDLE_MS - 100);
    expect(result.current.visible).toBe(true);
    advance(100);
    expect(result.current.visible).toBe(false);
  });
});

describe("useSeeker", () => {
  const setup = (position = 100, duration = 1000) => {
    const onSeek = vi.fn();
    const hook = renderHook(() => useSeeker(position, duration, onSeek));
    return { onSeek, ...hook };
  };

  it("adds skips up and seeks once when they stop", () => {
    const { result, onSeek } = setup();
    act(() => result.current.nudge(10));
    act(() => result.current.nudge(10));
    act(() => result.current.nudge(-30));
    expect(result.current.shownSec).toBe(90);
    expect(onSeek).not.toHaveBeenCalled();
    advance(SKIP_SETTLE_MS);
    expect(onSeek).toHaveBeenCalledExactlyOnceWith(90);
    expect(result.current.targetSec).toBeNull();
  });

  it("previews a drag and seeks only on commit", () => {
    const { result, onSeek } = setup();
    act(() => result.current.preview(400));
    act(() => result.current.preview(500));
    advance(SKIP_SETTLE_MS * 2);
    expect(onSeek).not.toHaveBeenCalled();
    act(() => result.current.commit());
    expect(onSeek).toHaveBeenCalledExactlyOnceWith(500);
  });

  it("clamps to the media and ignores seeks with no known duration", () => {
    const { result, onSeek } = setup(5);
    act(() => result.current.nudge(-10));
    expect(result.current.shownSec).toBe(0);
    act(() => result.current.preview(5000));
    expect(result.current.shownSec).toBe(1000);

    const live = setup(5, 0);
    act(() => live.result.current.nudge(10));
    advance(SKIP_SETTLE_MS);
    expect(live.onSeek).not.toHaveBeenCalled();
    expect(onSeek).not.toHaveBeenCalled();
  });

  it("speeds up while a key is held", () => {
    expect([0, 4, 5, 19, 20].map(skipStep)).toEqual([10, 10, 30, 30, 60]);
  });
});

describe("groupSubtitles", () => {
  it("merges code variants and puts the preferred language first", () => {
    const groups = groupSubtitles(
      [
        { id: "1", label: "eng", lang: "eng" },
        { id: "2", label: "fra", lang: "fra" },
        { id: "3", label: "en", lang: "en" },
        { id: "4", label: "Commentary" },
      ],
      ["de", "fr"],
    );
    expect(groups.map((g) => [g.name, g.tracks.map((t) => t.id)])).toEqual([
      ["French", ["2"]],
      ["Commentary", ["4"]],
      ["English", ["1", "3"]],
    ]);
  });

  it("puts other regions of a preferred language right after it", () => {
    const tracks = ["ar", "en-GB", "pt-BR", "en"].map((lang) => ({
      id: lang,
      label: lang,
      lang,
    }));
    const groups = groupSubtitles(tracks, ["en", "pt"]);
    expect(groups.map(({ code }) => code)).toEqual([
      "en",
      "en-GB",
      "pt-BR",
      "ar",
    ]);
  });
});

describe("findPreferredTrack", () => {
  const tracks = [
    { id: "1", label: "English", lang: "eng" },
    { id: "2", label: "French", lang: "fra" },
  ];
  it("takes the earliest choice there is a track for", () => {
    const find = (...languages: string[]) => {
      const found = findPreferredTrack(tracks, languages);
      return found && [found.track.id, found.choice];
    };
    expect(find("fr", "en")).toEqual(["2", 0]);
    expect(find("de", "en")).toEqual(["1", 1]);
    expect(find("de")).toBeNull();
    expect(find()).toBeNull();
  });

  it("prefers the exact region, then the same language", () => {
    const find = (langs: string[], ...languages: string[]) => {
      const list = langs.map((lang) => ({ id: lang, label: lang, lang }));
      const found = findPreferredTrack(list, languages);
      return found && [found.track.id, found.choice, found.isExact];
    };
    expect(find(["en-US", "eng"], "en")).toEqual(["eng", 0, true]);
    expect(find(["fr", "en-US"], "en", "fr")).toEqual(["en-US", 0, false]);
    expect(find(["pob"], "pt-PT")).toEqual(["pob", 0, false]);
    expect(find(["Commentary 2"], "commentary")).toBeNull();
    // Another script is no replacement when reading.
    expect(find(["zh-CN", "en"], "zh-Hant", "en")).toEqual(["en", 1, true]);
    expect(find(["zh-CN", "zh-TW"], "zh-Hant")).toEqual(["zh-TW", 0, false]);
    expect(find(["chi"], "zh-Hant")).toEqual(["chi", 0, false]); // may be it
    // "Undetermined" is no language.
    expect(find(["und", "en-GB"], "en")).toEqual(["en-GB", 0, false]);
    expect(find(["und"], "en")).toBeNull();
  });
});

describe("languageName", () => {
  it("names the codes only subtitle sites use, and groups them", () => {
    expect(languageName("pob")).toBe("Brazilian Portuguese");
    expect(languageName("zht")).toBe("Traditional Chinese");
    expect(languageName("Commentary")).toBe("Commentary");
    const groups = groupSubtitles([
      { id: "1", label: "", lang: "pob" },
      { id: "2", label: "", lang: "pt-br" },
    ]);
    expect(groups).toHaveLength(1);
  });
});

describe("formatTime", () => {
  it("adds hours only when needed", () => {
    expect(formatTime(75)).toBe("1:15");
    expect(formatTime(3725)).toBe("1:02:05");
    expect(formatTime(Number.NaN)).toBe("0:00");
  });
});
