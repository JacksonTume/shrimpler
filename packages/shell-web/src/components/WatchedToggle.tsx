// SPDX-License-Identifier: AGPL-3.0-or-later
// The round tick beside an episode: filled when watched, press to change it.

import { labels } from "@shrimpler/shared-ui";
import { Button } from "../ui";

export function WatchedToggle({
  name,
  watched,
  disabled,
  onToggle,
}: {
  /** What it marks, for assistive tech. */
  name: string;
  watched: boolean;
  disabled?: boolean;
  onToggle: () => void;
}) {
  return (
    <Button
      variant="ghost"
      aria-label={`${labels.watched}: ${name}`}
      aria-pressed={watched}
      title={watched ? labels.markUnwatched : labels.markWatched}
      disabled={disabled}
      onPress={onToggle}
      style={{
        width: 44,
        height: 44,
        padding: 0,
        flexShrink: 0,
        ...(watched
          ? {
              background: "var(--seafoam-tint)",
              border: "1px solid var(--seafoam)",
              color: "var(--seafoam)",
            }
          : { color: "var(--sand-faint)" }),
      }}
    >
      <span aria-hidden>✓</span>
    </Button>
  );
}
