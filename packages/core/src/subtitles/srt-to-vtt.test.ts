// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import { isWebVtt, srtToVtt } from "./srt-to-vtt";

describe("srtToVtt", () => {
  it("converts SubRip cues to WebVTT", () => {
    const srt =
      "﻿1\r\n00:00:01,000 --> 00:00:02,500\r\nHello\r\n<i>there</i>\r\n\r\n" +
      "2\r\n0:00:03,5 --> 0:00:04,000\r\nBye\r\n";
    expect(srtToVtt(srt)).toBe(
      "WEBVTT\n\n" +
        "00:00:01.000 --> 00:00:02.500\nHello\n<i>there</i>\n\n" +
        "00:00:03.500 --> 00:00:04.000\nBye\n",
    );
  });

  it("skips blocks that aren't cues", () => {
    expect(srtToVtt("junk\n\n1\n00:00:01,000 --> 00:00:02,000\nHi")).toBe(
      "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi\n",
    );
  });

  it("passes WebVTT through", () => {
    const vtt = "WEBVTT\n\n00:00:01.000 --> 00:00:02.000\nHi\n";
    expect(isWebVtt(vtt)).toBe(true);
    expect(srtToVtt(vtt)).toBe(vtt);
    expect(isWebVtt("WEBVTTX")).toBe(false);
  });
});
