// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0025 — view-model for the library screen: the saved titles, narrowed down
// and sorted. The screen owns the filters (they are part of its address); the
// sort order is remembered here.

import { useCallback, useEffect, useMemo, useState } from "react";
import type { LibraryTitle } from "@shrimpler/core";
import { useCore } from "../context/core-context";

export type LibraryTypeFilter = "all" | "movie" | "series";
/** "unstarted" is the watchlist: saved, and nothing of it watched yet. */
export type LibraryStatusFilter = "all" | "unstarted" | "started";
export const LIBRARY_SORTS = ["added", "watched", "name", "year"] as const;
export type LibrarySort = (typeof LIBRARY_SORTS)[number];

export interface LibraryView {
  type: LibraryTypeFilter;
  status: LibraryStatusFilter;
  /** Part of a title's name. */
  query: string;
}

export const DEFAULT_LIBRARY_VIEW: LibraryView = {
  type: "all",
  status: "all",
  query: "",
};

const SORT_STORAGE_KEY = "settings:librarySort";

export function isStarted(title: LibraryTitle): boolean {
  return title.watchedCount > 0 || title.progress !== undefined;
}

const nameOf = (title: LibraryTitle): string => title.name ?? title.id;

/** Lower case and without accents, so "amelie" finds "Amélie". */
function searchable(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();
}

const compareBy: Record<
  LibrarySort,
  (a: LibraryTitle, b: LibraryTitle) => number
> = {
  added: () => 0,
  watched: (a, b) => (b.lastWatchedAt ?? 0) - (a.lastWatchedAt ?? 0),
  name: (a, b) =>
    nameOf(a).localeCompare(nameOf(b), undefined, {
      numeric: true,
      sensitivity: "base",
    }),
  year: (a, b) => (b.year ?? 0) - (a.year ?? 0),
};

/** The titles that match, in order. Ties go to the last added. */
export function arrangeLibrary(
  titles: readonly LibraryTitle[],
  view: LibraryView,
  sort: LibrarySort,
): LibraryTitle[] {
  const query = searchable(view.query.trim());
  return titles
    .filter(
      (title) =>
        (view.type === "all" || title.type === view.type) &&
        (view.status === "all" ||
          isStarted(title) === (view.status === "started")) &&
        searchable(nameOf(title)).includes(query),
    )
    .sort((a, b) => compareBy[sort](a, b) || b.addedAt - a.addedAt);
}

export interface UseLibraryResult {
  /** The titles that match the view, sorted. */
  titles: readonly LibraryTitle[];
  /** How many are saved in all, to tell "empty" from "no matches". */
  total: number;
  isLoading: boolean;
  sort: LibrarySort;
  setSort(sort: LibrarySort): void;
}

export function useLibrary(view: LibraryView): UseLibraryResult {
  const { library, adapters } = useCore();
  const storage = adapters.storage;
  const [all, setAll] = useState<readonly LibraryTitle[] | null>(null);
  const [sort, setSortState] = useState<LibrarySort>("added");

  useEffect(() => {
    let ignore = false;
    void Promise.all([
      library.listSaved(),
      storage.get<LibrarySort>(SORT_STORAGE_KEY),
    ]).then(([titles, stored]) => {
      if (ignore) return;
      if (stored !== null && LIBRARY_SORTS.includes(stored)) {
        setSortState(stored);
      }
      setAll(titles);
    });
    return () => {
      ignore = true;
    };
  }, [library, storage]);

  const setSort = useCallback(
    (next: LibrarySort) => {
      setSortState(next);
      // Worth no message when it can't be stored: the order still applies.
      storage.set(SORT_STORAGE_KEY, next).catch(() => undefined);
    },
    [storage],
  );

  const { type, status, query } = view;
  const titles = useMemo(
    () => arrangeLibrary(all ?? [], { type, status, query }, sort),
    [all, type, status, query, sort],
  );
  return {
    titles,
    total: all?.length ?? 0,
    isLoading: all === null,
    sort,
    setSort,
  };
}
