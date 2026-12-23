// SPDX-License-Identifier: AGPL-3.0-or-later
// The library (ADR-0025): the movies and shows someone saved, with filters, a
// name search and a sort order. The filters are part of the route, so coming
// back from a title finds the list as it was left.

import { useEffect } from "react";
import {
  DEFAULT_LIBRARY_VIEW,
  labels,
  LIBRARY_SORTS,
  useLibrary,
} from "@shrimpler/shared-ui";
import type {
  LibrarySort,
  LibraryStatusFilter,
  LibraryTypeFilter,
  LibraryView,
} from "@shrimpler/shared-ui";
import type { LibraryTitle } from "@shrimpler/core";
import { FocusContext, setFocus, useBackHandler, useFocusable } from "../focus";
import {
  Button,
  EmptyState,
  PosterCard,
  PosterGrid,
  Screen,
  TextField,
} from "../ui";
import type { NavigationProps } from "../navigation";

const SCREEN_FOCUS_KEY = "LIBRARY";
const BACK_FOCUS_KEY = "LIBRARY_BACK";

const TYPES: Record<LibraryTypeFilter, string> = {
  all: labels.libraryTypeAll,
  movie: labels.libraryTypeMovies,
  series: labels.libraryTypeShows,
};
const STATUSES: Record<LibraryStatusFilter, string> = {
  all: labels.libraryStatusAll,
  unstarted: labels.libraryStatusUnstarted,
  started: labels.libraryStatusStarted,
};
const SORTS: Record<LibrarySort, string> = {
  added: labels.librarySortAdded,
  watched: labels.librarySortWatched,
  name: labels.librarySortName,
  year: labels.librarySortYear,
};

/** One row of choices, of which one is on. It takes focus as a whole, full-width
 *  row and hands it to the choice that is on: by themselves, the short buttons
 *  are passed over on the way down from the search field. */
function Choice<T extends string>({
  label,
  options,
  names,
  value,
  onPick,
}: {
  label: string;
  options: readonly T[];
  names: Record<T, string>;
  value: T;
  onPick: (value: T) => void;
}) {
  const optionKey = (option: T) => `LIBRARY_${label}_${option}`;
  const { ref, focusKey } = useFocusable<object, HTMLDivElement>({
    focusKey: `LIBRARY_${label}`,
    saveLastFocusedChild: false,
    preferredChildFocusKey: optionKey(value),
  });
  return (
    <div
      ref={ref}
      role="group"
      aria-label={label}
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: "0.5rem",
      }}
    >
      <span
        aria-hidden
        style={{
          width: 64,
          flexShrink: 0,
          color: "var(--sand-dim)",
          fontSize: "var(--fs-small)",
        }}
      >
        {label}
      </span>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.5rem" }}>
        <FocusContext.Provider value={focusKey}>
          {options.map((option) => (
            <Button
              key={option}
              focusKey={optionKey(option)}
              size="sm"
              variant={option === value ? "primary" : "ghost"}
              aria-pressed={option === value}
              onPress={() => onPick(option)}
            >
              {names[option]}
            </Button>
          ))}
        </FocusContext.Provider>
      </div>
    </div>
  );
}

/** Under a title: how much of it was watched. */
function WatchedLine({ title }: { title: LibraryTitle }) {
  const count = title.watchedCount;
  if (count === 0) return null;
  const text =
    title.type === "series"
      ? `${count} ${count === 1 ? labels.episodeWatched : labels.episodesWatched}`
      : labels.watched;
  return (
    <span style={{ color: "var(--seafoam)", fontSize: "var(--fs-caption)" }}>
      ✓ {text}
    </span>
  );
}

export function LibraryScreen({
  onNavigate,
  view = DEFAULT_LIBRARY_VIEW,
}: NavigationProps & { view?: LibraryView }) {
  const { titles, total, isLoading, sort, setSort } = useLibrary(view);
  const goHome = () => onNavigate({ screen: "home" });
  useBackHandler(goHome);

  useEffect(() => {
    void setFocus(BACK_FOCUS_KEY);
  }, []);

  const change = (part: Partial<LibraryView>) =>
    onNavigate(
      { screen: "library", view: { ...view, ...part } },
      { replace: true },
    );

  return (
    <Screen
      focusKey={SCREEN_FOCUS_KEY}
      title={labels.libraryTitle}
      onBack={goHome}
      backFocusKey={BACK_FOCUS_KEY}
    >
      {!isLoading && total === 0 && (
        <EmptyState
          title={labels.libraryEmpty}
          hint={labels.libraryEmptyHint}
          action={
            <Button onPress={() => onNavigate({ screen: "search" })}>
              {labels.searchTitle}
            </Button>
          }
        />
      )}

      {total > 0 && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: "0.75rem",
            marginBottom: "1.5rem",
          }}
        >
          <TextField
            type="search"
            value={view.query}
            onChangeText={(query) => change({ query })}
            placeholder={labels.librarySearch}
            aria-label={labels.librarySearch}
          />
          <Choice
            label={labels.libraryTypeGroup}
            options={["all", "movie", "series"]}
            names={TYPES}
            value={view.type}
            onPick={(type) => change({ type })}
          />
          <Choice
            label={labels.libraryStatusGroup}
            options={["all", "unstarted", "started"]}
            names={STATUSES}
            value={view.status}
            onPick={(status) => change({ status })}
          />
          <Choice
            label={labels.librarySortGroup}
            options={LIBRARY_SORTS}
            names={SORTS}
            value={sort}
            onPick={setSort}
          />
        </div>
      )}

      {total > 0 && titles.length === 0 && (
        <EmptyState
          title={labels.libraryNoMatches}
          action={
            <Button
              variant="ghost"
              onPress={() => {
                // This button goes away with the filters.
                void setFocus(BACK_FOCUS_KEY);
                change(DEFAULT_LIBRARY_VIEW);
              }}
            >
              {labels.libraryClearFilters}
            </Button>
          }
        />
      )}

      {titles.length > 0 && (
        <PosterGrid>
          {titles.map((title) => (
            <PosterCard
              key={`${title.type}/${title.id}`}
              data-item={title.id}
              title={title.name ?? title.id}
              poster={title.poster}
              progress={title.progress}
              footer={<WatchedLine title={title} />}
              onPress={() =>
                onNavigate({
                  screen: "detail",
                  id: title.resumeId ?? title.id,
                  type: title.type,
                  back: { screen: "library", view },
                })
              }
            />
          ))}
        </PosterGrid>
      )}
    </Screen>
  );
}
