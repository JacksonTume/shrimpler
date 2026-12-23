// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { findPlaybackIssue } from "./playback-support";
import type { MediaCodec } from "./playback-support";

// Roughly desktop Chrome without hardware HEVC.
const BROWSER: readonly MediaCodec[] = [
  "h264",
  "av1",
  "aac",
  "mp3",
  "opus",
  "flac",
];
const canPlay = (codec: MediaCodec) => BROWSER.includes(codec);
const issue = (title: string) =>
  findPlaybackIssue({ id: "a", kind: "vod", title }, canPlay);

describe("findPlaybackIssue", () => {
  it.each([
    "A.Film.1080p.BluRay.DTS.x264",
    "A.Film.1080p.BluRay.DTS-HD.MA.5.1.H.264",
    "A Film 1080p TrueHD 7.1 Atmos",
    "A.Film.1080p.WEB-DL.DDP5.1.Atmos.H.264",
    "A.Film.1080p.WEB-DL.DD+5.1.H264",
    "A.Film.1080p.WEB-DL.EAC3.x264",
    "A.Film.1080p.WEB-DL.E-AC-3.x264",
    "A.Film.1080p.WEB-DL.DD5.1.H.264",
    "A.Film.720p.AC3.x264",
  ])("flags the sound in %s", (title) => {
    expect(issue(title)).toBe("audio");
  });

  it.each(["A.Film.2160p.x265.AAC", "A Film HEVC", "A.Film.H.265.DTS"])(
    "flags the picture in %s",
    (title) => {
      expect(issue(title)).toBe("video");
    },
  );

  it.each([
    "A.Film.1080p.WEB-DL.AAC2.0.H.264",
    "A.Film.1080p.BluRay.x264",
    "A.Film.1080p.DTS.AAC.x264", // has a track that plays
    "A.Film.AV1.Opus5.1",
    "Oddtsar added 5.1",
    "",
  ])("leaves %j alone", (title) => {
    expect(issue(title)).toBeNull();
  });

  it("reads the file name too", () => {
    expect(
      findPlaybackIssue(
        {
          id: "a",
          kind: "vod",
          title: "1080p",
          behaviorHints: { filename: "A.Film.DTS.mkv" },
        },
        canPlay,
      ),
    ).toBe("audio");
  });
});
