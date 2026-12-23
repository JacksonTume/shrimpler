// SPDX-License-Identifier: AGPL-3.0-or-later
// Unit test for the useWatched view-model against a fake Library: a change shows
// before it is saved, and is taken back when saving fails.

import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Core } from "@shrimpler/core";
import { CoreProvider } from "../context/core-context";
import { useWatched } from "./use-watched";

async function renderWatched(setWatched: () => Promise<void>) {
  const library = {
    getWatchedIds: vi.fn(() => Promise.resolve(["tt9:1:1"])),
    setWatched: vi.fn(setWatched),
  };
  const core = { library } as unknown as Core;
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(CoreProvider, { core, children });
  const { result } = renderHook(
    () => useWatched({ id: "tt9", type: "series" }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.isReady).toBe(true));
  return result;
}

describe("useWatched", () => {
  it("shows a change while it is still being saved", async () => {
    const result = await renderWatched(() => new Promise(() => {}));
    act(() => void result.current.setWatched(["tt9:1:2"], true));
    expect([...result.current.watchedIds]).toEqual(["tt9:1:1", "tt9:1:2"]);
    act(() => void result.current.setWatched(["tt9:1:1"], false));
    expect([...result.current.watchedIds]).toEqual(["tt9:1:2"]);
  });

  it("goes back to what is stored when saving fails", async () => {
    const result = await renderWatched(() => Promise.reject(new Error("full")));
    await act(() =>
      result.current.setWatched(["tt9:1:2"], true).catch(() => {}),
    );
    await waitFor(() =>
      expect([...result.current.watchedIds]).toEqual(["tt9:1:1"]),
    );
  });
});
