// SPDX-License-Identifier: AGPL-3.0-or-later
// Per-browser player preferences in localStorage: volume, the subtitle and audio
// languages to turn on by themselves next time, how subtitles look, and whether
// the picture is cropped (ADR-0022, ADR-0033).

const VOLUME_KEY = "shrimpler:player:volume";
const SUBTITLES_KEY = "shrimpler:player:subtitles";
const AUDIO_KEY = "shrimpler:player:audio";
const LOOK_KEY = "shrimpler:player:subtitleLook";
const CROP_KEY = "shrimpler:player:crop";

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

/** Fill the screen by cropping the picture, rather than have bars. */
export function readCrop(): boolean {
  return read(CROP_KEY)["on"] === true;
}

export function writeCrop(on: boolean): void {
  write(CROP_KEY, { on });
}

/** The languages picked last, latest first: a first and a second choice. */
const REMEMBERED_LANGUAGES = 2;

function readLanguages(key: string): string[] {
  const { languages, language } = read(key);
  // Before there was a second choice, `language` was the only one.
  const list = Array.isArray(languages) ? languages : [language];
  return list
    .filter((code): code is string => typeof code === "string")
    .slice(0, REMEMBERED_LANGUAGES);
}

function withLanguage(languages: string[], code: string): string[] {
  return [code, ...languages.filter((other) => other !== code)].slice(
    0,
    REMEMBERED_LANGUAGES,
  );
}

export interface SubtitlePreference {
  /** Kept while off, so subtitles can come back on. */
  languages: string[];
  on: boolean;
}

export function readSubtitlePreference(): SubtitlePreference {
  return {
    languages: readLanguages(SUBTITLES_KEY),
    on: read(SUBTITLES_KEY)["on"] === true,
  };
}

/** A language was picked. */
export function rememberSubtitles(code: string): void {
  const { languages } = readSubtitlePreference();
  write(SUBTITLES_KEY, { languages: withLanguage(languages, code), on: true });
}

/** Subtitles were turned off, or back on. The languages stay as they were. */
export function rememberSubtitlesOn(on: boolean): void {
  write(SUBTITLES_KEY, { languages: readSubtitlePreference().languages, on });
}

export function readAudioLanguages(): string[] {
  return readLanguages(AUDIO_KEY);
}

export function rememberAudio(code: string): void {
  write(AUDIO_KEY, { languages: withLanguage(readAudioLanguages(), code) });
}

/** How subtitles can look (ADR-0033), in menu order. */
export const SUBTITLE_LOOK = {
  size: ["small", "normal", "large", "huge"],
  colour: ["white", "yellow", "grey"],
  position: ["bottom", "higher", "top"],
} as const;

export type SubtitleLook = {
  [K in keyof typeof SUBTITLE_LOOK]: (typeof SUBTITLE_LOOK)[K][number];
};

const DEFAULT_LOOK: SubtitleLook = {
  size: "normal",
  colour: "white",
  position: "bottom",
};

export function readSubtitleLook(): SubtitleLook {
  const stored = read(LOOK_KEY);
  const { size, colour, position } = SUBTITLE_LOOK;
  return {
    size: size.find((s) => s === stored["size"]) ?? DEFAULT_LOOK.size,
    colour: colour.find((c) => c === stored["colour"]) ?? DEFAULT_LOOK.colour,
    position:
      position.find((p) => p === stored["position"]) ?? DEFAULT_LOOK.position,
  };
}

export function writeSubtitleLook(look: SubtitleLook): void {
  write(LOOK_KEY, look);
}
