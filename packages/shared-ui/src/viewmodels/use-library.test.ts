// SPDX-License-Identifier: AGPL-3.0-or-later
// Unit test for narrowing down and sorting the library.

import { describe, expect, it } from "vitest";
import type { LibraryTitle } from "@shrimpler/core";
import { arrangeLibrary, DEFAULT_LIBRARY_VIEW } from "./use-library";
import type { LibrarySort, LibraryView } from "./use-library";

const titles: LibraryTitle[] = [
  { id: "a", type: "movie", name: "Amélie", year: 2001 },
  { id: "b", type: "movie", name: "Part 10", progress: 0.4, lastWatchedAt: 5 },
  { id: "c", type: "movie", name: "part 2", watchedCount: 1, lastWatchedAt: 9 },
  { id: "d", type: "series", name: "Zed", year: 2020 },
].map((title, i) => ({ watchedCount: 0, addedAt: i, ...title }));

const ids = (view: Partial<LibraryView>, sort: LibrarySort = "added") =>
  arrangeLibrary(titles, { ...DEFAULT_LIBRARY_VIEW, ...view }, sort)
    .map((title) => title.id)
    .join("");

describe("arrangeLibrary", () => {
  it("filters by type, by what was started, and by name", () => {
    expect(ids({ type: "movie" })).toBe("cba");
    expect(ids({ status: "unstarted" })).toBe("da");
    expect(ids({ status: "started" })).toBe("cb");
    expect(ids({ query: " AMELIE " })).toBe("a");
    expect(ids({ type: "series", query: "part" })).toBe("");
  });

  it("sorts, with the last added first among equals", () => {
    expect(ids({})).toBe("dcba");
    expect(ids({}, "watched")).toBe("cbda");
    expect(ids({}, "name")).toBe("acbd");
    expect(ids({}, "year")).toBe("dacb");
  });
});
