// SPDX-License-Identifier: AGPL-3.0-or-later
// Unit test for the useSaved view-model against a fake Library: a change shows
// before it is stored, and is taken back when storing fails.

import { act, renderHook, waitFor } from "@testing-library/react";
import { createElement } from "react";
import type { ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";
import type { Core } from "@shrimpler/core";
import { CoreProvider } from "../context/core-context";
import { useSaved } from "./use-saved";

async function renderSaved(setSaved: () => Promise<void>) {
  const library = {
    isSaved: vi.fn(() => Promise.resolve(false)),
    setSaved: vi.fn(setSaved),
  };
  const core = { library } as unknown as Core;
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(CoreProvider, { core, children });
  const { result } = renderHook(() => useSaved({ id: "tt1", type: "movie" }), {
    wrapper,
  });
  await waitFor(() => expect(result.current.isReady).toBe(true));
  return result;
}

describe("useSaved", () => {
  it("shows a change while it is still being stored", async () => {
    const result = await renderSaved(() => new Promise(() => {}));
    expect(result.current.isSaved).toBe(false);
    act(() => void result.current.setSaved(true));
    expect(result.current.isSaved).toBe(true);
  });

  it("goes back to what is stored when that fails", async () => {
    const result = await renderSaved(() => Promise.reject(new Error("full")));
    await act(() => result.current.setSaved(true));
    expect(result.current.isSaved).toBe(false);
  });
});
