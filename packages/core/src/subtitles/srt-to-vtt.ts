// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §13.5 (settled by ADR-0020) — subtitles on web-native players render as
// native WebVTT text tracks. Addons mostly serve SubRip (.srt), which <track>
// can't read, so the shell converts it with this pure function before adding
// the track. WebVTT input passes through unchanged.

/** True when the text is already WebVTT (optionally after a BOM). */
export function isWebVtt(text: string): boolean {
  return /^﻿?WEBVTT(?:[ \t]|\r?\n|$)/.test(text);
}

/**
 * Convert SubRip to WebVTT: add the header, turn `,` into `.` in cue timings,
 * drop numeric cue counters, and normalise line endings. Cue text is kept as
 * is (SRT's <i>/<b>/<u> tags are valid WebVTT too).
 */
export function srtToVtt(text: string): string {
  if (isWebVtt(text)) {
    return text;
  }
  const body = text.replace(/^﻿/, "").replace(/\r\n?/g, "\n").trim();
  const blocks = body.split(/\n{2,}/);
  const cues: string[] = [];
  for (const block of blocks) {
    const lines = block.split("\n");
    // Drop a leading cue counter ("12") when the next line is the timing.
    if (lines.length > 1 && /^\d+$/.test(lines[0]!.trim())) {
      lines.shift();
    }
    const timing = lines[0];
    if (timing === undefined || !timing.includes("-->")) {
      continue; // not a cue (stray text, broken block)
    }
    lines[0] = timing.replace(
      /(\d{1,2}:\d{2}:\d{2}),(\d{1,3})/g,
      (_m, hms: string, ms: string) =>
        `${hms.padStart(8, "0")}.${ms.padEnd(3, "0")}`,
    );
    cues.push(lines.join("\n"));
  }
  return `WEBVTT\n\n${cues.join("\n\n")}\n`;
}
