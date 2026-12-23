// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { createCodecSupport } from "./codec-support";

describe("createCodecSupport", () => {
  it("asks the browser once per codec", () => {
    const canPlayType = vi.fn((type: string) =>
      type.includes("mp4a") ? ("probably" as const) : ("" as const),
    );
    const canPlay = createCodecSupport({ canPlayType });
    expect(canPlay("aac")).toBe(true);
    expect(canPlay("dts")).toBe(false);
    expect(canPlay("dts")).toBe(false);
    expect(canPlayType).toHaveBeenCalledTimes(2);
  });

  it("accepts any one of a codec's types", () => {
    const canPlay = createCodecSupport({
      canPlayType: (type) => (type.includes("hev1") ? "maybe" : ""),
    });
    expect(canPlay("hevc")).toBe(true);
  });
});
