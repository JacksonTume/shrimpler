// SPDX-License-Identifier: AGPL-3.0-or-later
// Per-browser player preferences in localStorage: volume, and the subtitle
// language to turn on by itself next time (ADR-0022).

const VOLUME_KEY = "shrimpler:player:volume";
const SUBTITLES_KEY = "shrimpler:player:subtitles";

function read(key: string): Record<string, unknown> {
  try {
    const parsed: unknown = JSON.parse(
      window.localStorage.getItem(key) ?? "null",
    );
    return typeof parsed === "object" && parsed !== null
      ? (parsed as Record<string, unknown>)
      : {};
  } catch {
    return {};
  }
}

function write(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage full or blocked: not worth surfacing.
  }
}

export function readVolume(): { volume: number; muted: boolean } {
  const { volume, muted } = read(VOLUME_KEY);
  return {
    volume: typeof volume === "number" ? Math.min(1, Math.max(0, volume)) : 1,
    muted: muted === true,
  };
}

export function writeVolume(volume: number, muted: boolean): void {
  write(VOLUME_KEY, { volume, muted });
}

export interface SubtitlePreference {
  /** Last language chosen, kept while off so subtitles can come back on. */
  language: string | null;
  on: boolean;
}

export function readSubtitlePreference(): SubtitlePreference {
  const { language, on } = read(SUBTITLES_KEY);
  return {
    language: typeof language === "string" ? language : null,
    on: on === true,
  };
}

export function writeSubtitlePreference(pref: SubtitlePreference): void {
  write(SUBTITLES_KEY, pref);
}
