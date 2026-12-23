// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0030 — which sources someone wants to see: a quality to list first, and
// words that hide a source. Read each time sources are listed, so a change
// applies without rebuilding the core.

import type { StorageAdapter } from "../adapters/storage";
import type { PlayableSource } from "../types/sources";

const STORAGE_KEY = "settings:sources";

/** Vertical resolutions to choose from, best first. */
export const QUALITY_CHOICES = [2160, 1080, 720, 480] as const;
export type QualityChoice = (typeof QUALITY_CHOICES)[number];

export interface SourcePreferences {
  /** Listed first; null means the best quality first. */
  quality: QualityChoice | null;
  /** A source that names one of these is hidden. */
  hiddenWords: readonly string[];
}

export const DEFAULT_SOURCE_PREFERENCES: SourcePreferences = {
  quality: null,
  hiddenWords: [],
};

/** What is stored, or the defaults for anything missing or unusable (it may
 *  come from a restored backup). */
export async function loadSourcePreferences(
  storage: Pick<StorageAdapter, "get">,
): Promise<SourcePreferences> {
  const stored = await storage.get<unknown>(STORAGE_KEY);
  if (typeof stored !== "object" || stored === null) {
    return DEFAULT_SOURCE_PREFERENCES;
  }
  const { quality, hiddenWords } = stored as Record<string, unknown>;
  return {
    quality: QUALITY_CHOICES.find((choice) => choice === quality) ?? null,
    hiddenWords: Array.isArray(hiddenWords)
      ? hiddenWords.filter((word): word is string => typeof word === "string")
      : [],
  };
}

export function saveSourcePreferences(
  storage: Pick<StorageAdapter, "set">,
  preferences: SourcePreferences,
): Promise<void> {
  return storage.set(STORAGE_KEY, preferences);
}

/** "cam, hdr  rip,CAM" → ["cam", "hdr rip"]. */
export function parseHiddenWords(text: string): string[] {
  const words = text
    .split(/[,\n]/)
    .map((word) => word.trim().replace(/\s+/g, " ").toLowerCase());
  return [...new Set(words)].filter((word) => word !== "");
}

/** Not a word of the name: "ts" also stands for a cinema recording. */
const VIDEO_EXTENSION =
  /\.(?:mkv|mp4|m4v|avi|mov|webm|wmv|flv|mpe?g|m2ts|ts)$/i;

/** File names use dots, dashes and underscores where people type a space. */
const spaced = (text: string) => text.toLowerCase().replace(/[\s._-]+/g, " ");

/** A test for whether a source names one of `words`, as a whole word: "cam"
 *  must not hide "Camelot". */
export function hiddenWordMatcher(
  words: readonly string[],
): (source: PlayableSource) => boolean {
  const alternatives = words
    .map((word) => spaced(word).trim())
    .filter((word) => word !== "")
    .map((word) => word.replace(/[\\^$.*+?()[\]{}|/]/g, "\\$&"));
  if (alternatives.length === 0) return () => false;
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}])(?:${alternatives.join("|")})(?![\\p{L}\\p{N}])`,
    "u",
  );
  return ({ title, quality, behaviorHints }) =>
    [
      title,
      quality,
      behaviorHints?.filename?.replace(VIDEO_EXTENSION, ""),
    ].some((text) => text !== undefined && pattern.test(spaced(text)));
}
