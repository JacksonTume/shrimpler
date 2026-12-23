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
 * Group tracks by language. The preferred languages lead, in their order, the
 * rest are alphabetical; a track with no language is grouped under its own label.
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
    const index = preferred.indexOf(code);
    return index < 0 ? preferred.length : index;
  };
  return [...groups.values()].sort(
    (a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name),
  );
}

/** The track in the first of `languages` that there is one for, and which of
 *  them that was; null when there is none. */
export function findPreferredTrack(
  tracks: readonly TrackInfo[],
  languages: readonly string[],
): { track: TrackInfo; choice: number } | null {
  for (const [choice, language] of languages.entries()) {
    const track = tracks.find(
      ({ lang, label }) => languageCode(lang ?? label) === language,
    );
    if (track !== undefined) return { track, choice };
  }
  return null;
}
