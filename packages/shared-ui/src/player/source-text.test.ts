// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { labels } from "../labels/index";
import { sourceText } from "./source-text";

describe("sourceText", () => {
  it("uses the first line as the title and the rest as details", () => {
    expect(
      sourceText({ id: "a", kind: "vod", title: "Addon 4K\n\n A.Film \n8 GB" }),
    ).toEqual({ title: "Addon 4K", details: "A.Film\n8 GB" });
  });

  it("adds the file name when only it names the format", () => {
    const behaviorHints = { filename: "A.Film.DTS.mkv" };
    expect(
      sourceText({ id: "a", kind: "vod", title: "1080p", behaviorHints }),
    ).toEqual({ title: "1080p", details: "A.Film.DTS.mkv" });
    expect(
      sourceText({ id: "a", kind: "vod", title: "1080p DTS", behaviorHints })
        .details,
    ).toBeUndefined();
  });

  it("falls back to the quality, then a generic label", () => {
    expect(sourceText({ id: "a", kind: "vod", quality: "720p" })).toEqual({
      title: "720p",
    });
    expect(sourceText({ id: "a", kind: "vod" }).title).toBe(
      labels.streamsTitle,
    );
  });
});
