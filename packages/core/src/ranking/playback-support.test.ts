// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { findPlaybackIssue, onlyFilenameNamesFormat } from "./playback-support";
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
    "A Film 1080p Dolby Digital Plus 5.1 x264",
    "A.Film.1080p.Dolby.Digital.5.1.x264",
    "A.Film.1080p.x264-AC3",
    "A_Film_1080p_AC3_x264",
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

  it("tells E-AC3 from AC3", () => {
    const onlyAc3 = (codec: MediaCodec) => codec === "ac3";
    const check = (title: string) =>
      findPlaybackIssue({ id: "a", kind: "vod", title }, onlyAc3);
    expect(check("A.Film.E-AC3")).toBe("audio");
    expect(check("E-AC-3")).toBe("audio");
    expect(check("A.Film.E.AC3")).toBe("audio");
    expect(check("A_Film_E_AC3_")).toBe("audio");
    expect(check("DDPlus 5.1")).toBe("audio");
    expect(check("A.Film. AC3")).toBeNull();
    expect(check("Dolby Digital Plus")).toBe("audio");
    expect(check("A.Film-AC3")).toBeNull();
    expect(check("Dolby Digital 5.1")).toBeNull();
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

describe("onlyFilenameNamesFormat", () => {
  const check = (title: string, filename?: string) =>
    onlyFilenameNamesFormat({
      id: "a",
      kind: "vod",
      title,
      behaviorHints: { filename },
    });

  it("is true when the text leaves out a format", () => {
    expect(check("1080p", "A.Film.DTS.mkv")).toBe(true);
    expect(check("1080p x264", "A.Film.x264.DTS.mkv")).toBe(true);
  });

  it("is false when the text says it all, or neither names one", () => {
    expect(check("DTS x264", "A.Film.x264.DTS.mkv")).toBe(false);
    expect(check("1080p", "A.Film.mkv")).toBe(false);
    expect(check("1080p")).toBe(false);
  });
});
