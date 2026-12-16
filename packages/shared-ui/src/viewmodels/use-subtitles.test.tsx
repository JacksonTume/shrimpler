// SPDX-License-Identifier: AGPL-3.0-or-later
import { renderHook, waitFor } from "@testing-library/react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Core } from "@shrimpler/core";
import { CoreProvider } from "../context/core-context";
import { useSubtitles } from "./use-subtitles";

function wrapper(core: unknown) {
  return ({ children }: { children: ReactNode }) =>
    createElement(CoreProvider, { core: core as Core, children });
}

describe("useSubtitles", () => {
  it("pivots to the stream id and lists the addon subtitles", async () => {
    const getSubtitles = vi.fn(() =>
      Promise.resolve([{ id: "1", lang: "en", url: "u" }]),
    );
    const core = {
      addons: { getSubtitles },
      metadata: { resolveStreamId: () => Promise.resolve("tt1:1:2") },
    };
    const { result } = renderHook(() => useSubtitles("tmdb:9:1:2", "series"), {
      wrapper: wrapper(core),
    });
    await waitFor(() => expect(result.current).toHaveLength(1));
    expect(getSubtitles).toHaveBeenCalledWith("tt1:1:2", "series");
  });

  it("stays empty when disabled or on failure", async () => {
    const getSubtitles = vi.fn(() => Promise.reject(new Error("x")));
    const core = {
      addons: { getSubtitles },
      metadata: { resolveStreamId: () => Promise.resolve("tt1") },
    };
    const off = renderHook(() => useSubtitles("tt1", "movie", false), {
      wrapper: wrapper(core),
    });
    expect(off.result.current).toEqual([]);
    expect(getSubtitles).not.toHaveBeenCalled();

    const failing = renderHook(() => useSubtitles("tt1", "movie"), {
      wrapper: wrapper(core),
    });
    await waitFor(() => expect(getSubtitles).toHaveBeenCalled());
    expect(failing.result.current).toEqual([]);
  });
});
