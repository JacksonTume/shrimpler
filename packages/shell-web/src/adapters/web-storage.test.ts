// SPDX-License-Identifier: AGPL-3.0-or-later
// The localStorage adapter: what it stores, and that a full or blocked storage
// is a rejected promise instead of a thrown error.

import { afterEach, describe, expect, it, vi } from "vitest";
import { WebStorageAdapter } from "./web-storage";

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("WebStorageAdapter", () => {
  it("keeps values under its own prefix", async () => {
    window.localStorage.setItem("other", "1");
    const storage = new WebStorageAdapter();
    await storage.set("a/1", { x: 1 });
    await storage.set("b", 2);
    expect(await storage.get("a/1")).toEqual({ x: 1 });
    expect((await storage.keys()).sort()).toEqual(["a/1", "b"]);
    expect(await storage.keys("a/")).toEqual(["a/1"]);
    await storage.delete("a/1");
    expect(await storage.get("a/1")).toBeNull();
  });

  it("rejects, rather than throws, when storage is full", async () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new DOMException("full", "QuotaExceededError");
    });
    const saving = new WebStorageAdapter().set("a", 1); // must not throw here
    await expect(saving).rejects.toThrow("full");
  });
});
