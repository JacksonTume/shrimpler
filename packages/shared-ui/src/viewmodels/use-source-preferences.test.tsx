// SPDX-License-Identifier: AGPL-3.0-or-later
// Unit test for the useSourcePreferences view-model against a slow storage.

import { act, renderHook } from "@testing-library/react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Core } from "@shrimpler/core";
import { CoreProvider } from "../context/core-context";
import { useSourcePreferences } from "./use-source-preferences";

function renderPreferences(storage: unknown) {
  const core = { adapters: { storage } } as unknown as Core;
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(CoreProvider, { core, children });
  return renderHook(() => useSourcePreferences(), { wrapper });
}

describe("useSourcePreferences", () => {
  it("keeps the stored words when a quality is picked before they load", async () => {
    let load: ((stored: unknown) => void) | undefined;
    const set = vi.fn(() => Promise.resolve());
    const { result } = renderPreferences({
      get: () => new Promise((resolve) => (load = resolve)),
      set,
    });
    act(() => result.current.setQuality(1080));
    await act(async () => load?.({ quality: null, hiddenWords: ["cam"] }));
    expect(set).toHaveBeenCalledExactlyOnceWith("settings:sources", {
      quality: 1080,
      hiddenWords: ["cam"],
    });
    expect(result.current.quality).toBe(1080);
    expect(result.current.hiddenWords).toBe("cam");
  });

  it("keeps them too when the screen is left before they load", async () => {
    let load: ((stored: unknown) => void) | undefined;
    const set = vi.fn(() => Promise.resolve());
    const { result, unmount } = renderPreferences({
      get: () => new Promise((resolve) => (load = resolve)),
      set,
    });
    act(() => result.current.setQuality(1080));
    unmount();
    await act(async () => load?.({ quality: null, hiddenWords: ["cam"] }));
    expect(set).toHaveBeenCalledExactlyOnceWith("settings:sources", {
      quality: 1080,
      hiddenWords: ["cam"],
    });
  });

  it("shows what is stored when a change can't be", async () => {
    const { result } = renderPreferences({
      get: () => Promise.resolve({ quality: 720, hiddenWords: [] }),
      set: () => Promise.reject(new Error("full")),
    });
    await act(async () => result.current.setQuality(1080));
    expect(result.current.quality).toBe(720);
  });
});
