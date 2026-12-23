// SPDX-License-Identifier: AGPL-3.0-or-later
// Home screen. Empty-by-default per §9.1: no sources, no suggestions — the user
// supplies everything. A wordmark hero, the continue-watching rail (when there is
// progress), one row per catalog of the user's own addons (ADR-0019), and the
// primary navigation as tiles into search, the library, live/movies/series browse, the
// source manager, and settings.

import { useEffect } from "react";
import {
  labels,
  useAddonBoard,
  useContinueWatching,
} from "@shrimpler/shared-ui";
import { isUpNext } from "@shrimpler/core";
import type { AddonCatalogRow, ProgressEntry } from "@shrimpler/core";
import { setFocus } from "../focus";
import { Badge, Button, Card, PosterCard, Rail, Screen, Wordmark } from "../ui";
import type { NavigationProps } from "../navigation";
import { isIptvEnabled } from "../features";

const SCREEN_FOCUS_KEY = "HOME";
const SEARCH_FOCUS_KEY = "HOME_SEARCH";
const LIVE_FOCUS_KEY = "HOME_LIVE";
const MOVIES_FOCUS_KEY = "HOME_MOVIES";
const SERIES_FOCUS_KEY = "HOME_SERIES";
const ADD_FOCUS_KEY = "HOME_ADD";
const HISTORY_FOCUS_KEY = "HOME_HISTORY";
const LIBRARY_FOCUS_KEY = "HOME_LIBRARY";
const SETTINGS_FOCUS_KEY = "HOME_SETTINGS";

function progressFraction(entry: ProgressEntry): number {
  if (entry.durationSec <= 0) {
    return 0;
  }
  return Math.min(1, entry.positionSec / entry.durationSec);
}

function episodeTag(entry: ProgressEntry): string {
  return entry.season !== undefined && entry.episode !== undefined
    ? ` · S${entry.season}E${entry.episode}`
    : "";
}

function ContinueWatchingSection({ onNavigate }: NavigationProps) {
  const { entries, isLoading, remove } = useContinueWatching();
  if (isLoading || entries.length === 0) {
    return null;
  }
  return (
    <Rail title={labels.continueWatching}>
      {entries.map((entry) => (
        // The Remove button sits under the card, not inside it (no nested
        // buttons), and is its own focus stop.
        <div
          key={entry.id}
          style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}
        >
          <PosterCard
            title={`${entry.name ?? entry.id}${episodeTag(entry)}`}
            poster={entry.poster}
            progress={isUpNext(entry) ? undefined : progressFraction(entry)}
            badge={isUpNext(entry) ? <Badge>{labels.upNext}</Badge> : undefined}
            width={168}
            // Resume: open detail with the picker for the exact movie/episode.
            onPress={() =>
              onNavigate({
                screen: "detail",
                id: entry.id,
                type: entry.type,
                autoPlay: entry.playableId,
              })
            }
          />
          <Button
            size="sm"
            variant="ghost"
            data-remove={entry.id}
            aria-label={`${labels.removeFromContinue}: ${entry.name ?? entry.id}`}
            onPress={() => void remove(entry.id)}
          >
            {labels.removeFromContinue}
          </Button>
        </div>
      ))}
    </Rail>
  );
}

/** Items per home row; "See all" opens the full catalog. */
const ROW_LIMIT = 20;

function BoardRow({
  row,
  onNavigate,
}: NavigationProps & { row: AddonCatalogRow }) {
  const { catalog } = row;
  const browse = () =>
    onNavigate({
      screen: "browse",
      manifestUrl: catalog.manifestUrl,
      catalogType: catalog.type,
      catalogId: catalog.id,
    });
  const title = (
    <span
      style={{
        display: "flex",
        alignItems: "baseline",
        gap: "0.75rem",
        flexWrap: "wrap",
      }}
    >
      <span>{catalog.name}</span>
      <span
        style={{
          fontSize: "var(--fs-small)",
          fontWeight: 400,
          color: "var(--sand-dim)",
        }}
      >
        {catalog.addonName}
      </span>
      <Button size="sm" variant="ghost" onPress={browse}>
        {labels.seeAll}
      </Button>
    </span>
  );
  return (
    <Rail title={title}>
      {row.items.length === 0 && (
        <p style={{ color: "var(--sand-dim)" }}>{labels.browseAllWatched}</p>
      )}
      {row.items.slice(0, ROW_LIMIT).map((item) => (
        <PosterCard
          key={item.id}
          data-item={item.id}
          title={item.name}
          poster={item.poster}
          posterShape={item.posterShape === "square" ? "square" : "poster"}
          onPress={() =>
            onNavigate({ screen: "detail", id: item.id, type: item.type })
          }
        />
      ))}
    </Rail>
  );
}

/** Rows from the user's addon catalogs; nothing at all when there are none. */
function AddonBoardSection({ onNavigate }: NavigationProps) {
  const { rows } = useAddonBoard();
  return (
    <>
      {rows.map((row) => (
        <BoardRow
          key={`${row.catalog.manifestUrl}|${row.catalog.type}|${row.catalog.id}`}
          row={row}
          onNavigate={onNavigate}
        />
      ))}
    </>
  );
}

const tileStyle = { flex: "1 1 160px" } as const;
const tileRowStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: "0.75rem",
} as const;
const groupHintStyle = {
  margin: "-0.35rem 0 1rem",
  color: "var(--sand-dim)",
} as const;

/** IPTV browse tiles. Rendered only while the subsystem is on (features.ts). */
function LiveTvSection({ onNavigate }: NavigationProps) {
  return (
    <Card title={labels.homeLiveGroup}>
      <p style={groupHintStyle}>{labels.homeLiveHint}</p>
      <div style={tileRowStyle}>
        <Button
          variant="subtle"
          focusKey={LIVE_FOCUS_KEY}
          style={tileStyle}
          onPress={() =>
            onNavigate({
              screen: "categories",
              catalogType: "tv",
              catalogId: "iptv:live",
              title: labels.liveTv,
            })
          }
        >
          {labels.liveTv}
        </Button>
        <Button
          variant="subtle"
          focusKey={MOVIES_FOCUS_KEY}
          style={tileStyle}
          onPress={() =>
            onNavigate({
              screen: "categories",
              catalogType: "movie",
              catalogId: "iptv:movies",
              title: labels.moviesTitle,
            })
          }
        >
          {labels.moviesTitle}
        </Button>
        <Button
          variant="subtle"
          focusKey={SERIES_FOCUS_KEY}
          style={tileStyle}
          onPress={() =>
            onNavigate({
              screen: "categories",
              catalogType: "series",
              catalogId: "iptv:series",
              title: labels.seriesTitle,
            })
          }
        >
          {labels.seriesTitle}
        </Button>
      </div>
    </Card>
  );
}

export function HomeScreen({ onNavigate }: NavigationProps) {
  useEffect(() => {
    void setFocus(SEARCH_FOCUS_KEY);
  }, []);

  const hero = (
    <div style={{ margin: "1.5rem 0 2.5rem" }}>
      <Wordmark size="var(--fs-display)" />
      <p style={{ marginTop: "0.5rem", color: "var(--sand-dim)" }}>
        {labels.tagline}
      </p>
    </div>
  );

  return (
    <Screen focusKey={SCREEN_FOCUS_KEY} hero={hero}>
      <ContinueWatchingSection onNavigate={onNavigate} />

      <Card title={labels.homeAddonsGroup}>
        <p style={groupHintStyle}>{labels.homeAddonsHint}</p>
        <div style={tileRowStyle}>
          <Button
            variant="primary"
            focusKey={SEARCH_FOCUS_KEY}
            style={tileStyle}
            onPress={() => onNavigate({ screen: "search" })}
          >
            {labels.searchTitle}
          </Button>
          <Button
            variant="subtle"
            focusKey={LIBRARY_FOCUS_KEY}
            style={{ ...tileStyle, background: "var(--surface-2)" }}
            onPress={() => onNavigate({ screen: "library" })}
          >
            {labels.libraryTitle}
          </Button>
        </div>
      </Card>

      {isIptvEnabled() && <LiveTvSection onNavigate={onNavigate} />}

      <div style={tileRowStyle}>
        <Button
          variant="ghost"
          focusKey={HISTORY_FOCUS_KEY}
          style={tileStyle}
          onPress={() => onNavigate({ screen: "history" })}
        >
          {labels.historyTitle}
        </Button>
        <Button
          variant="ghost"
          focusKey={ADD_FOCUS_KEY}
          style={tileStyle}
          onPress={() => onNavigate({ screen: "addons" })}
        >
          {labels.manageAddons}
        </Button>
        <Button
          variant="ghost"
          focusKey={SETTINGS_FOCUS_KEY}
          style={tileStyle}
          onPress={() => onNavigate({ screen: "settings" })}
        >
          {labels.settings}
        </Button>
      </div>

      {/* After the navigation, so many rows never push Search out of reach. */}
      <div style={{ marginTop: "2rem" }}>
        <AddonBoardSection onNavigate={onNavigate} />
      </div>

      <footer style={{ marginTop: "3rem" }}>
        <small
          style={{ color: "var(--sand-faint)", fontSize: "var(--fs-caption)" }}
        >
          {labels.disclaimer}
        </small>
      </footer>
    </Screen>
  );
}
