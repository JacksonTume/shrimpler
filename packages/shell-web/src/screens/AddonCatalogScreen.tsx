// SPDX-License-Identifier: AGPL-3.0-or-later
// Browse one of the user's addon catalogs (§6.1, ADR-0019): a poster grid paged
// by "Load more" (and an intersection sentinel), with the addon's own genre
// options as filters. Reached from a home row's "See all". The catalog and
// genre names are passthrough from the source the user installed.

import { useEffect, useRef } from "react";
import { labels, useAddonCatalog } from "@shrimpler/shared-ui";
import type { MediaType } from "@shrimpler/core";
import { setFocus, useBackHandler } from "../focus";
import {
  Button,
  Callout,
  EmptyState,
  PosterCard,
  PosterGrid,
  Screen,
} from "../ui";
import type { NavigationProps, Route } from "../navigation";

const SCREEN_FOCUS_KEY = "ADDON_CATALOG";
const BACK_FOCUS_KEY = "ADDON_CATALOG_BACK";

interface AddonCatalogScreenProps extends NavigationProps {
  manifestUrl: string;
  catalogType: MediaType;
  catalogId: string;
  genre?: string;
}

export function AddonCatalogScreen({
  onNavigate,
  manifestUrl,
  catalogType,
  catalogId,
  genre,
}: AddonCatalogScreenProps) {
  const {
    catalog,
    items,
    hiddenCount,
    isLoading,
    isLoadingMore,
    hasMore,
    error,
    loadMore,
  } = useAddonCatalog(manifestUrl, catalogType, catalogId, genre);

  const here: Route = {
    screen: "browse",
    manifestUrl,
    catalogType,
    catalogId,
    genre,
  };
  const goHome = () => onNavigate({ screen: "home" });
  useBackHandler(goHome);

  useEffect(() => {
    void setFocus(BACK_FOCUS_KEY);
  }, []);

  // Load the next page when the sentinel scrolls into view.
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  const loadMoreRef = useRef(loadMore);
  loadMoreRef.current = loadMore;
  useEffect(() => {
    const sentinel = sentinelRef.current;
    if (sentinel === null || typeof IntersectionObserver === "undefined") {
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        loadMoreRef.current();
      }
    });
    observer.observe(sentinel);
    return () => observer.disconnect();
    // Again after each page, which may not have filled the screen.
  }, [hasMore, items.length]);

  const pickGenre = (next: string | undefined) =>
    onNavigate({ ...here, genre: next }, { replace: true });

  const notFound = !isLoading && catalog === null;
  const showEmpty =
    !isLoading && !notFound && error === null && items.length === 0;

  // Shown where the page would have come: at the end, once there are items.
  const errorCallout = error !== null && (
    <Callout tone="error" role="alert">
      {error}
    </Callout>
  );

  return (
    <Screen
      focusKey={SCREEN_FOCUS_KEY}
      title={catalog?.name ?? labels.browseLoading}
      onBack={goHome}
      backFocusKey={BACK_FOCUS_KEY}
    >
      {catalog !== null && (
        <p style={{ margin: "-0.5rem 0 1rem", color: "var(--sand-dim)" }}>
          {catalog.addonName}
          {hiddenCount > 0 &&
            ` · ${hiddenCount} ${
              hiddenCount === 1
                ? labels.watchedTitleHidden
                : labels.watchedTitlesHidden
            }`}
        </p>
      )}

      {catalog !== null && catalog.genres.length > 0 && (
        <div
          role="group"
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: "0.5rem",
            marginBottom: "1rem",
          }}
        >
          {[undefined, ...catalog.genres].map((name) => (
            <Button
              key={name ?? ""}
              size="sm"
              variant={name === genre ? "primary" : "ghost"}
              aria-pressed={name === genre}
              data-genre={name ?? ""}
              onPress={() => pickGenre(name)}
            >
              {name ?? labels.categoryAll}
            </Button>
          ))}
        </div>
      )}

      {isLoading && <Callout tone="status">{labels.browseLoading}</Callout>}
      {error !== null && !hasMore && (
        <>
          {errorCallout}
          <Button variant="ghost" onPress={loadMore}>
            {labels.tryAgain}
          </Button>
        </>
      )}
      {notFound && (
        <EmptyState
          title={labels.browseNotFound}
          action={
            <Button
              variant="ghost"
              onPress={() => onNavigate({ screen: "addons" })}
            >
              {labels.sourcesTitle}
            </Button>
          }
        />
      )}
      {showEmpty && (
        <Callout tone="muted">
          {hiddenCount === 0
            ? labels.browseEmpty
            : labels.browseAllWatchedSoFar}
        </Callout>
      )}

      {items.length > 0 && (
        <PosterGrid>
          {items.map((item) => (
            <PosterCard
              key={item.id}
              data-item={item.id}
              title={item.name}
              poster={item.poster}
              posterShape={item.posterShape === "square" ? "square" : "poster"}
              onPress={() =>
                onNavigate({
                  screen: "detail",
                  id: item.id,
                  type: item.type,
                  back: here,
                })
              }
            />
          ))}
        </PosterGrid>
      )}

      {hasMore && (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            marginTop: "1.5rem",
          }}
        >
          <div ref={sentinelRef} aria-hidden />
          {isLoadingMore ? (
            <Callout tone="status">{labels.browseLoading}</Callout>
          ) : (
            <>
              {errorCallout}
              <Button variant="ghost" onPress={loadMore}>
                {error === null ? labels.loadMore : labels.tryAgain}
              </Button>
            </>
          )}
        </div>
      )}
    </Screen>
  );
}
