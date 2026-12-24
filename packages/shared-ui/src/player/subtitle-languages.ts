// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0022 — subtitles are picked by language, then (if there are several files
// for it) by version. A subtitles addon returns dozens of files per title under
// mixed codes ("en", "eng"); a flat list of them is unusable.

import type { TrackInfo } from "@shrimpler/core";

export interface SubtitleLanguage {
  /** Canonical code ("eng" → "en"); what a remembered choice stores. */
  code: string;
  /** Display name ("English"). */
  name: string;
  /** Every file in this language, in the order the sources returned them. */
  tracks: TrackInfo[];
}

/** Codes subtitle sites use that no language standard (or `Intl`) knows. */
const SUBTITLE_CODES: Record<string, string> = {
  pob: "pt-BR",
  pb: "pt-BR",
  zht: "zh-Hant",
  mne: "cnr",
};

function standardCode(raw: string): string {
  const trimmed = raw.trim();
  return SUBTITLE_CODES[trimmed.toLowerCase()] ?? trimmed;
}

/** "eng" → "en", "pt-br" → "pt-BR"; free text is kept, lower-cased. */
export function languageCode(raw: string): string {
  const trimmed = standardCode(raw);
  try {
    return Intl.getCanonicalLocales(trimmed)[0] ?? trimmed.toLowerCase();
  } catch {
    return trimmed.toLowerCase();
  }
}

/** A code's language and, where the code says so, its script: "zh-TW" is written
 *  as "zh-Hant", but a bare "zh" can be either. Null for free text. */
function partsOf(raw: string): { language: string; script?: string } | null {
  try {
    const locale = new Intl.Locale(languageCode(raw));
    const { language, script, region } = locale;
    return {
      language,
      script:
        script ?? (region === undefined ? undefined : locale.maximize().script),
    };
  } catch {
    return null;
  }
}

/** Whether two codes sound the same, whatever the region or script. */
export function isSameLanguage(a: string, b: string): boolean {
  if (languageCode(a) === languageCode(b)) return true;
  const language = partsOf(a)?.language;
  return language !== undefined && language === partsOf(b)?.language;
}

/** Whether who reads one can read the other, as far as the codes tell:
 *  Simplified Chinese is no replacement for Traditional. */
export function isSameWriting(a: string, b: string): boolean {
  const [one, other] = [partsOf(a)?.script, partsOf(b)?.script];
  const differs = one !== undefined && other !== undefined && one !== other;
  return isSameLanguage(a, b) && !differs;
}

/** The item in this language: in the same region if there is one, else in
 *  another ("en" for "en-US"). */
export function findLanguage<T>(
  items: readonly T[],
  language: string,
  codeOf: (item: T) => string,
  isNear: (a: string, b: string) => boolean = isSameLanguage,
): T | undefined {
  const code = languageCode(language);
  return (
    items.find((item) => languageCode(codeOf(item)) === code) ??
    items.find((item) => isNear(codeOf(item), code))
  );
}

/** A language's display name, or the raw text when it isn't a known code. */
export function languageName(raw: string, locale = "en"): string {
  const trimmed = standardCode(raw);
  try {
    const name = new Intl.DisplayNames([locale, "en"], { type: "language" }).of(
      trimmed,
    );
    // Unknown codes come back as the (canonicalised) code itself.
    return name === undefined || name.toLowerCase() === trimmed.toLowerCase()
      ? trimmed
      : name;
  } catch {
    return trimmed;
  }
}

/**
 * Group tracks by language. The preferred languages lead, in their order and
 * each followed by its other regions, the rest are alphabetical; a track with no
 * language is grouped under its own label.
 */
export function groupSubtitles(
  tracks: readonly TrackInfo[],
  preferred: readonly string[] = [],
  locale = "en",
): SubtitleLanguage[] {
  const groups = new Map<string, SubtitleLanguage>();
  for (const track of tracks) {
    const raw = track.lang ?? track.label;
    const code = languageCode(raw);
    const group = groups.get(code);
    if (group !== undefined) {
      group.tracks.push(track);
    } else {
      groups.set(code, {
        code,
        name: languageName(raw, locale),
        tracks: [track],
      });
    }
  }
  const rank = ({ code }: SubtitleLanguage): number => {
    const exact = preferred.indexOf(code);
    if (exact >= 0) return exact;
    const near = preferred.findIndex((other) => isSameWriting(other, code));
    return near < 0 ? preferred.length : near + 0.5;
  };
  return [...groups.values()].sort(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name),
  );
}

/** The track in the first of `languages` that there is one for, which of them
 *  that was, and whether it is exactly that one or another region's; null when
 *  there is none. `isNear` says which other codes will do. */
export function findPreferredTrack(
  tracks: readonly TrackInfo[],
  languages: readonly string[],
  isNear: (a: string, b: string) => boolean = isSameWriting,
): { track: TrackInfo; choice: number; isExact: boolean } | null {
  for (const [choice, language] of languages.entries()) {
    const codeOf = ({ lang, label }: TrackInfo) => lang ?? label;
    const track = findLanguage(tracks, language, codeOf, isNear);
    if (track !== undefined) {
      const isExact = languageCode(codeOf(track)) === languageCode(language);
      return { track, choice, isExact };
    }
  }
  return null;
}
