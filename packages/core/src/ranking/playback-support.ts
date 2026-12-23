// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0023 — can this device play a source's audio and video formats? Addons
// don't declare codecs, so they are read from the release text. Only a source
// that names formats the device lacks, and none it has, is flagged; anything
// unnamed counts as playable.

import type { PlayableSource } from "../types/sources";

export type MediaCodec =
  | "h264"
  | "hevc"
  | "av1"
  | "aac"
  | "mp3"
  | "opus"
  | "flac"
  | "ac3"
  | "eac3"
  | "dts"
  | "truehd";

/** Supplied by the shell, which knows its player (ADR-0001). */
export type CanPlayCodec = (codec: MediaCodec) => boolean;

/** Which part of a source the device probably can't play. */
export type PlaybackIssue = "video" | "audio";

type CodecPattern = readonly [RegExp, MediaCodec];

const VIDEO_PATTERNS: readonly CodecPattern[] = [
  [/\b(?:[hx][. ]?264|avc)\b/i, "h264"],
  [/\b(?:[hx][. ]?265|hevc)\b/i, "hevc"],
  [/\bav1\b/i, "av1"],
];

// Channel counts are often glued on ("AAC2.0", "DDP5.1"), so these can't all
// end at a word boundary.
const AUDIO_PATTERNS: readonly CodecPattern[] = [
  [/\b(?:he-?)?aac(?![a-z])/i, "aac"],
  [/\bmp3\b/i, "mp3"],
  [/\bopus(?![a-z])/i, "opus"],
  [/\bflac(?![a-z])/i, "flac"],
  [
    /\be[-. ]?ac-?3(?![a-z])|\bddp(?:a|lus)?(?![a-z])|\bdd\+|\bdolby[ .-]?digital[ .-]?(?:plus|\+)/i,
    "eac3",
  ],
  // A hyphen before AC3 is fine ("x264-AC3") unless it makes E-AC3.
  [
    /(?:^|[^\w. -]|(?:^|[^e]|\we)[. -])ac-?3(?![a-z])|\bdd[ .]?[1-7]\.[01]\b|\bdolby[ .-]?digital(?![ .-]?(?:plus|\+))/i,
    "ac3",
  ],
  [/\bdts(?:x|hd)?(?![a-z])/i, "dts"],
  [/\btrue-?hd(?![a-z])/i, "truehd"],
];

function namedCodecs(
  text: string,
  patterns: readonly CodecPattern[],
): MediaCodec[] {
  // Some names use underscores for spaces, which \b counts as letters.
  const spaced = text.replaceAll("_", " ");
  return patterns
    .filter(([pattern]) => pattern.test(spaced))
    .map(([, codec]) => codec);
}

function noneCanPlay(
  text: string,
  patterns: readonly CodecPattern[],
  canPlay: CanPlayCodec,
): boolean {
  const named = namedCodecs(text, patterns);
  return named.length > 0 && !named.some(canPlay);
}

/** Whether the file name names a format that the addon's own text leaves out. */
export function onlyFilenameNamesFormat(source: PlayableSource): boolean {
  const patterns = [...VIDEO_PATTERNS, ...AUDIO_PATTERNS];
  const inTitle = namedCodecs(source.title ?? "", patterns);
  return namedCodecs(source.behaviorHints?.filename ?? "", patterns).some(
    (codec) => !inTitle.includes(codec),
  );
}

/** What probably won't play, or null when nothing suggests a problem. */
export function findPlaybackIssue(
  source: PlayableSource,
  canPlay: CanPlayCodec,
): PlaybackIssue | null {
  const text = [source.title, source.behaviorHints?.filename]
    .filter((part) => part !== undefined)
    .join("\n");
  if (noneCanPlay(text, VIDEO_PATTERNS, canPlay)) {
    return "video";
  }
  return noneCanPlay(text, AUDIO_PATTERNS, canPlay) ? "audio" : null;
}
