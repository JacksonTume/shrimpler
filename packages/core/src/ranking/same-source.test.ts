// SPDX-License-Identifier: AGPL-3.0-or-later
import { describe, expect, it } from "vitest";
import type { PlayableSource } from "../types/sources";
import { findSameSource } from "./same-source";

const source = (
  id: string,
  addon: string,
  bingeGroup?: string,
): PlayableSource => ({
  id,
  kind: "vod",
  source: addon,
  behaviorHints: { bingeGroup },
});

describe("findSameSource (ADR-0031)", () => {
  const sources = [
    source("other-group", "a", "4k"),
    source("other-addon", "b", "1080"),
    source("same", "a", "1080"),
    source("same-again", "a", "1080"),
    source("no-group", "a"),
  ];

  it("takes the first of the same add-on and group", () => {
    expect(findSameSource(sources, source("p", "a", "1080"))?.id).toBe("same");
  });

  it("finds nothing without a match, or without a group to match", () => {
    expect(findSameSource(sources, source("p", "a", "720"))).toBeNull();
    expect(findSameSource(sources, source("p", "a"))).toBeNull();
    expect(findSameSource(sources, source("p", "a", ""))).toBeNull();
  });
});
