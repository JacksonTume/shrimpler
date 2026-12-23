// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import {
  DEFAULT_SOURCE_PREFERENCES,
  hiddenWordMatcher,
  loadSourcePreferences,
  parseHiddenWords,
} from "./preferences";

const load = (stored: unknown) =>
  loadSourcePreferences({ get: <T>() => Promise.resolve(stored as T) });

describe("loadSourcePreferences", () => {
  it("falls back to the defaults for anything unusable", async () => {
    expect(await load(null)).toEqual(DEFAULT_SOURCE_PREFERENCES);
    expect(await load("x")).toEqual(DEFAULT_SOURCE_PREFERENCES);
    expect(await load({ quality: 999, hiddenWords: "cam" })).toEqual(
      DEFAULT_SOURCE_PREFERENCES,
    );
    expect(await load({ quality: 1080, hiddenWords: ["cam", 3] })).toEqual({
      quality: 1080,
      hiddenWords: ["cam"],
    });
  });
});

describe("parseHiddenWords", () => {
  it("splits on commas and drops blanks and repeats", () => {
    expect(parseHiddenWords(" CAM, hdr  rip,,cam\nTS ")).toEqual([
      "cam",
      "hdr rip",
      "ts",
    ]);
  });
});

describe("hiddenWordMatcher", () => {
  const hides = (word: string, title: string, filename?: string) =>
    hiddenWordMatcher([word])({
      id: "s",
      kind: "vod",
      title,
      behaviorHints: { filename },
    });

  it("matches whole words, whatever separates them", () => {
    expect(hides("cam", "A.Film.CAM.1080p")).toBe(true);
    expect(hides("cam", "Camelot 1080p")).toBe(false);
    expect(hides("web-dl", "A Film WEB DL")).toBe(true);
    expect(hides("web dl", "A.Film.WEB-DL")).toBe(true);
    expect(hides("cam", "A_Film_CAM_x264")).toBe(true);
    expect(hides("é", "café")).toBe(false);
  });

  it("looks in the file name, and takes symbols literally", () => {
    expect(hides("cam", "1080p", "a.film.cam.mkv")).toBe(true);
    expect(hides("ts", "1080p", "a.film.web.ts")).toBe(false);
    expect(hides("cam", "1080p", "A.Film.2024.CAM")).toBe(true);
    expect(hides("dd+", "1080p DD+ 5.1")).toBe(true);
    expect(hides("(x", "a (x")).toBe(true);
    expect(hides("🇫🇷", "1080p 🇫🇷")).toBe(true);
  });

  it("hides nothing without words", () => {
    expect(hiddenWordMatcher([])({ id: "s", kind: "vod" })).toBe(false);
    expect(hides(" - ", "a - b")).toBe(false);
  });
});
