// SPDX-License-Identifier: AGPL-3.0-or-later
// Detail screen (§4.2, §10 step 3): the first UI consumer of core.metadata.
// Shows resolved MetaDetail (addon-meta-first, TMDB gap-fill — ADR-0003) and,
// for series, the episode list grouped by season. The primary action opens the
// stream picker: a single Play button for movies and live channels, and per-row
// for series episodes. Copy routes through the labels module (§9.2 / ADR-0007).

import { useCallback, useEffect, useRef, useState } from "react";
import {
  airedEpisodes,
  labels,
  useDetail,
  useSaved,
  useWatched,
} from "@shrimpler/shared-ui";
import type { UseSavedResult, UseWatchedResult } from "@shrimpler/shared-ui";
import { canCarryOn, nextEpisode } from "@shrimpler/core";
import type {
  ContentId,
  EpisodeRef,
  MediaType,
  MetaDetail,
  PlayableSource,
} from "@shrimpler/core";
import { setFocus, useBackHandler } from "../focus";
import { StreamPickerOverlay } from "../components/StreamPickerOverlay";
import { WatchedToggle } from "../components/WatchedToggle";
import { Badge, Button, Callout, ListRow, Screen } from "../ui";
import { leaveFullscreen } from "../fullscreen";
import type { NavigationProps, Route } from "../navigation";

const SCREEN_FOCUS_KEY = "DETAIL";
const BACK_FOCUS_KEY = "DETAIL_BACK";

const LIVE_TYPES: ReadonlySet<MediaType> = new Set(["tv", "channel"]);

interface DetailScreenProps extends NavigationProps {
  id: ContentId;
  type: MediaType;
  /** Where Back goes (e.g. the search results this was opened from). */
  back?: Route;
  /** Open the source picker for this id once the detail has loaded. */
  autoPlay?: ContentId;
  /** Carry on with this source instead of asking for one (ADR-0031). */
  follow?: PlayableSource;
}

/** Episode tag for the player title: "S1E2". */
function episodeTag(ref: EpisodeRef): string {
  return `S${ref.season}E${ref.episode}`;
}

/** "2019-05-01" or "2019–2022" → 2019. */
function yearOf(detail: MetaDetail | null): number | undefined {
  const year = /\d{4}/.exec(detail?.released ?? detail?.releaseInfo ?? "");
  return year === null ? undefined : Number(year[0]);
}

function SaveButton({ saved }: { saved: UseSavedResult }) {
  return (
    <Button variant="ghost" onPress={() => void saved.setSaved(!saved.isSaved)}>
      {!saved.isSaved && <span aria-hidden>+</span>}{" "}
      {saved.isSaved ? labels.removeFromLibrary : labels.addToLibrary}
    </Button>
  );
}

function seasonsOf(episodes: readonly EpisodeRef[]): number[] {
  const seasons = new Set<number>();
  for (const episode of episodes) {
    seasons.add(episode.season);
  }
  return [...seasons].sort((a, b) => a - b);
}

function EpisodesSection({
  episodes,
  watched,
  onPlay,
}: {
  episodes: readonly EpisodeRef[];
  watched: UseWatchedResult;
  onPlay: (id: ContentId) => void;
}) {
  const seasons = seasonsOf(episodes);
  const [selectedSeason, setSelectedSeason] = useState<number | null>(null);

  const activeSeason = selectedSeason ?? seasons[0] ?? null;
  const visible =
    activeSeason === null
      ? episodes
      : episodes.filter((e) => e.season === activeSeason);
  // An episode that isn't out yet can't have been watched.
  const aired = airedEpisodes(visible).map((e) => e.id);
  const seasonWatched = aired.every((id) => watched.watchedIds.has(id));

  return (
    <section style={{ marginTop: "2rem" }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: "0.5rem",
          marginBottom: "0.75rem",
        }}
      >
        <h2 style={{ fontSize: "var(--fs-h2)", fontWeight: 700 }}>
          {labels.episodesTitle}
        </h2>
        {watched.isReady && aired.length > 0 && (
          <Button
            size="sm"
            variant="ghost"
            onPress={() => void watched.setWatched(aired, !seasonWatched)}
          >
            {seasonWatched
              ? labels.markSeasonUnwatched
              : labels.markSeasonWatched}
          </Button>
        )}
      </div>
      {seasons.length > 1 && (
        <div
          style={{
            display: "flex",
            gap: "0.5rem",
            flexWrap: "wrap",
            marginBottom: "0.85rem",
          }}
        >
          {seasons.map((season) => (
            <Button
              key={season}
              size="sm"
              variant={season === activeSeason ? "primary" : "subtle"}
              aria-pressed={season === activeSeason}
              onPress={() => setSelectedSeason(season)}
            >
              {`${labels.seasonLabel} ${season}`}
            </Button>
          ))}
        </div>
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        {visible.map((episode) => {
          const name = `${episode.episode}${
            episode.name !== undefined ? `. ${episode.name}` : ""
          }`;
          const isWatched = watched.watchedIds.has(episode.id);
          return (
            // Side by side, not nested: the toggle is its own focus stop.
            <div
              key={episode.id}
              style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}
            >
              <ListRow
                data-episode={episode.id}
                title={<strong>{name}</strong>}
                subtitle={episode.overview}
                onPress={() => onPlay(episode.id)}
                style={{ flex: 1, minWidth: 0 }}
              />
              <WatchedToggle
                name={name}
                watched={isWatched}
                disabled={!watched.isReady}
                onToggle={() =>
                  void watched.setWatched([episode.id], !isWatched)
                }
              />
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function DetailScreen({
  onNavigate,
  id,
  type,
  back,
  autoPlay,
  follow,
}: DetailScreenProps) {
  const { detail, episodes, isLoading, error, hasProvider } = useDetail(
    id,
    type,
  );

  const watched = useWatched({
    id,
    type,
    name: detail?.name,
    poster: detail?.poster,
  });

  const saved = useSaved({
    id,
    type,
    name: detail?.name,
    poster: detail?.poster,
    year: yearOf(detail),
  });

  const [picker, setPicker] = useState<{
    id: ContentId;
    type: MediaType;
    follow?: PlayableSource;
  } | null>(null);
  const openPicker = useCallback(
    (pickId: ContentId, pickType: MediaType, carryOn?: PlayableSource) =>
      setPicker({ id: pickId, type: pickType, follow: carryOn }),
    [],
  );
  const closePicker = useCallback(() => setPicker(null), []);
  /** The show with its episode tag, or the movie's name. */
  const playingTitle = useCallback(
    (contentId: ContentId): string | undefined => {
      const current = episodes.find((ep) => ep.id === contentId);
      return current !== undefined && detail?.name !== undefined
        ? `${detail.name} · ${episodeTag(current)}`
        : detail?.name;
    },
    [episodes, detail?.name],
  );
  const handlePlay = useCallback(
    (
      source: PlayableSource,
      contentId: ContentId,
      contentType: MediaType,
      isSameSource: boolean,
    ) => {
      // Offer the following episode, watched or not, at the end of playback.
      const following = nextEpisode(episodes, contentId, []);
      const carriesOn =
        following !== null &&
        canCarryOn(source) &&
        airedEpisodes([following]).length > 0;
      onNavigate({
        screen: "player",
        source,
        contentId,
        type: contentType,
        title: playingTitle(contentId),
        titleId: id,
        titleName: detail?.name,
        poster: detail?.poster,
        back: { screen: "detail", id, type, back },
        isSameSource,
        next:
          following !== null
            ? {
                screen: "detail",
                id,
                type,
                back,
                autoPlay: following.id,
                follow: carriesOn ? source : undefined,
              }
            : undefined,
      });
    },
    [
      onNavigate,
      id,
      type,
      back,
      detail?.name,
      detail?.poster,
      episodes,
      playingTitle,
    ],
  );

  // Continue-watching resume / "Next episode": open the picker once, as soon
  // as the detail (and, for a series, its episodes) has loaded.
  const autoPlayedRef = useRef(false);
  useEffect(() => {
    if (autoPlay === undefined || autoPlayedRef.current || isLoading) return;
    if (detail === null) return;
    autoPlayedRef.current = true;
    openPicker(autoPlay, type, follow);
  }, [autoPlay, follow, isLoading, detail, type, openPicker]);

  const isDirectlyPlayable = type !== "series";

  const goBack = () => {
    leaveFullscreen(); // kept on by "Next episode"
    onNavigate(back ?? { screen: "home" });
  };
  useBackHandler(goBack);

  useEffect(() => {
    void setFocus(BACK_FOCUS_KEY);
  }, []);

  return (
    <Screen
      focusKey={SCREEN_FOCUS_KEY}
      title={detail?.name}
      onBack={goBack}
      backFocusKey={BACK_FOCUS_KEY}
    >
      {isLoading ? (
        <Callout tone="status">{labels.detailLoading}</Callout>
      ) : error !== null ? (
        <Callout tone="error" role="alert">
          {error}
        </Callout>
      ) : detail === null ? (
        <>
          <Callout tone="muted">{labels.detailEmpty}</Callout>
          {!hasProvider && (
            <Callout tone="muted">{labels.detailNoProviderHint}</Callout>
          )}
          {/* Its add-on may be gone: it can still leave the library. */}
          {saved.isSaved && <SaveButton saved={saved} />}
        </>
      ) : (
        <DetailBody
          contentId={id}
          detail={detail}
          episodes={episodes}
          isDirectlyPlayable={isDirectlyPlayable}
          watched={watched}
          saved={saved}
          onPlayMain={() => openPicker(id, type)}
          onPlayEpisode={(episodeId) => openPicker(episodeId, "series")}
        />
      )}

      {picker !== null && (
        <StreamPickerOverlay
          id={picker.id}
          type={picker.type}
          title={playingTitle(picker.id)}
          follow={picker.follow}
          onClose={closePicker}
          onPlay={handlePlay}
        />
      )}
    </Screen>
  );
}

function DetailBody({
  contentId,
  detail,
  episodes,
  isDirectlyPlayable,
  watched,
  saved,
  onPlayMain,
  onPlayEpisode,
}: {
  /** The id this was opened with; an addon's meta may carry another one. */
  contentId: ContentId;
  detail: MetaDetail;
  episodes: readonly EpisodeRef[];
  isDirectlyPlayable: boolean;
  watched: UseWatchedResult;
  saved: UseSavedResult;
  onPlayMain: () => void;
  onPlayEpisode: (id: ContentId) => void;
}) {
  const isWatched = watched.watchedIds.has(contentId);
  const isLive = LIVE_TYPES.has(detail.type);
  const metaLine = [
    detail.released ?? detail.releaseInfo,
    detail.runtime,
    detail.imdbRating !== undefined ? `★ ${detail.imdbRating}` : undefined,
  ].filter((p): p is string => p !== undefined && p !== "");

  return (
    <>
      {detail.background !== undefined && (
        <div
          style={{
            position: "relative",
            borderRadius: "var(--r-lg)",
            overflow: "hidden",
            marginBottom: "1.25rem",
          }}
        >
          <img
            src={detail.background}
            alt=""
            style={{
              width: "100%",
              maxHeight: 360,
              objectFit: "cover",
              display: "block",
            }}
          />
          <span
            aria-hidden
            style={{
              position: "absolute",
              inset: 0,
              background:
                "linear-gradient(180deg, rgba(14,26,30,0) 35%, var(--bg))",
            }}
          />
        </div>
      )}

      <div style={{ display: "flex", gap: "1.25rem", flexWrap: "wrap" }}>
        {detail.poster !== undefined && (
          <img
            src={detail.poster}
            alt=""
            style={{
              width: 180,
              borderRadius: "var(--r-md)",
              boxShadow: "var(--shadow)",
              flexShrink: 0,
            }}
          />
        )}
        <div
          style={{
            flex: "1 1 280px",
            display: "flex",
            flexDirection: "column",
            gap: "0.85rem",
          }}
        >
          {metaLine.length > 0 && (
            <p style={{ color: "var(--sand-dim)" }}>{metaLine.join("  ·  ")}</p>
          )}
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "0.6rem",
            }}
          >
            {isDirectlyPlayable && (
              <Button onPress={onPlayMain}>
                <span aria-hidden>▶</span> {labels.play}
              </Button>
            )}
            {/* The library is for movies and shows, not live channels. */}
            {saved.isReady && !isLive && <SaveButton saved={saved} />}
            {/* A live channel is never finished. */}
            {isDirectlyPlayable && watched.isReady && !isLive && (
              <Button
                variant="ghost"
                onPress={() => void watched.setWatched([contentId], !isWatched)}
              >
                {isWatched ? labels.markUnwatched : labels.markWatched}
              </Button>
            )}
            {isWatched && <Badge tone="cached">✓ {labels.watched}</Badge>}
          </div>
          {detail.genres !== undefined && detail.genres.length > 0 && (
            <p
              style={{ color: "var(--sand-dim)", fontSize: "var(--fs-small)" }}
            >
              {labels.genresTitle}: {detail.genres.join(", ")}
            </p>
          )}
          {detail.description !== undefined && <p>{detail.description}</p>}
          {detail.cast !== undefined && detail.cast.length > 0 && (
            <p
              style={{ color: "var(--sand-dim)", fontSize: "var(--fs-small)" }}
            >
              {labels.castTitle}: {detail.cast.join(", ")}
            </p>
          )}
        </div>
      </div>

      {episodes.length > 0 && (
        <EpisodesSection
          episodes={episodes}
          watched={watched}
          onPlay={onPlayEpisode}
        />
      )}
    </>
  );
}
