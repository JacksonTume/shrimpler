// SPDX-License-Identifier: AGPL-3.0-or-later
// Watch history (ADR-0024): every title with something watched, most recent
// first. Opening one goes to its detail screen, where the marks can be changed.

import { useEffect } from "react";
import { labels, useWatchHistory } from "@shrimpler/shared-ui";
import { setFocus, useBackHandler } from "../focus";
import { EmptyState, ListRow, PosterThumb, Screen } from "../ui";
import type { NavigationProps } from "../navigation";

const SCREEN_FOCUS_KEY = "HISTORY";
const BACK_FOCUS_KEY = "HISTORY_BACK";

function episodesText(count: number): string {
  return `${count} ${count === 1 ? labels.episodeWatched : labels.episodesWatched}`;
}

export function HistoryScreen({ onNavigate }: NavigationProps) {
  const { entries, isLoading } = useWatchHistory();
  const goHome = () => onNavigate({ screen: "home" });
  useBackHandler(goHome);

  useEffect(() => {
    void setFocus(BACK_FOCUS_KEY);
  }, []);

  return (
    <Screen
      focusKey={SCREEN_FOCUS_KEY}
      title={labels.historyTitle}
      onBack={goHome}
      backFocusKey={BACK_FOCUS_KEY}
    >
      {!isLoading && entries.length === 0 && (
        <EmptyState
          title={labels.historyEmpty}
          hint={labels.historyEmptyHint}
        />
      )}
      <div style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}>
        {entries.map((entry) => (
          <ListRow
            key={`${entry.type}/${entry.id}`}
            data-history={entry.id}
            leading={<PosterThumb src={entry.poster} />}
            title={entry.name}
            subtitle={
              entry.episodeCount > 0
                ? episodesText(entry.episodeCount)
                : undefined
            }
            trailing={new Date(entry.watchedAt).toLocaleDateString(undefined, {
              dateStyle: "medium",
            })}
            onPress={() =>
              onNavigate({
                screen: "detail",
                id: entry.id,
                type: entry.type,
                back: { screen: "history" },
              })
            }
          />
        ))}
      </div>
    </Screen>
  );
}
