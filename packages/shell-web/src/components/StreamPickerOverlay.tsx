// SPDX-License-Identifier: AGPL-3.0-or-later
// Stream picker overlay (§6.3, §10 step 4): a modal list of ranked candidates for
// a content id (useStreamPicker → core.streams). Selecting one resolves it via
// debrid to a playable source and hands it up via onPlay; the host navigates to
// the playback screen. Rendered from the detail screen so detail → pick → play
// stays one screen deep. The Dialog scaffold owns the focus context + a back
// handler so Back closes the overlay, not the screen. Copy via labels (ADR-0007).

import { useCallback } from "react";
import {
  labels,
  playbackIssueText,
  sourceText,
  useStreamPicker,
} from "@shrimpler/shared-ui";
import type {
  ContentId,
  MediaType,
  PlayableSource,
  PlaybackIssue,
} from "@shrimpler/core";
import { Badge, Callout, Dialog, ListRow } from "../ui";

const OVERLAY_FOCUS_KEY = "STREAM_PICKER";
const CLOSE_FOCUS_KEY = "STREAM_PICKER_CLOSE";

/** The addon's own details, then a warning if it may not play here. */
function SourceDetails({
  details,
  issue,
}: {
  details?: string;
  issue: PlaybackIssue | null;
}) {
  return (
    <>
      {details !== undefined && (
        <span
          style={{
            display: "block",
            whiteSpace: "pre-line",
            overflowWrap: "anywhere",
          }}
        >
          {details}
        </span>
      )}
      {issue !== null && (
        <span style={{ display: "block", color: "var(--sand)" }}>
          <span aria-hidden>⚠ </span>
          {playbackIssueText(issue)}
        </span>
      )}
    </>
  );
}

interface StreamPickerOverlayProps {
  id: ContentId;
  type: MediaType;
  onClose: () => void;
  /** The resolved source plus the content identity it was picked for (the
   *  playback screen needs the id/type for continue-watching progress). */
  onPlay: (source: PlayableSource, id: ContentId, type: MediaType) => void;
}

export function StreamPickerOverlay({
  id,
  type,
  onClose,
  onPlay,
}: StreamPickerOverlayProps) {
  const {
    streams,
    isLoading,
    error,
    isResolving,
    resolveError,
    select,
    playbackIssue,
  } = useStreamPicker(id, type);

  const onSelect = useCallback(
    async (source: PlayableSource): Promise<void> => {
      if (isResolving) {
        return;
      }
      const resolved = await select(source);
      if (resolved !== null) {
        onPlay(resolved, id, type);
      }
    },
    [select, onPlay, id, type, isResolving],
  );

  return (
    <Dialog
      title={labels.streamsTitle}
      onClose={onClose}
      dialogFocusKey={OVERLAY_FOCUS_KEY}
      closeFocusKey={CLOSE_FOCUS_KEY}
    >
      {isLoading ? (
        <Callout tone="status" role="status">
          {labels.streamsLoading}
        </Callout>
      ) : error !== null ? (
        <Callout tone="error" role="alert">
          {error}
        </Callout>
      ) : streams.length === 0 ? (
        <Callout tone="muted">{labels.streamsEmpty}</Callout>
      ) : (
        <div
          style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}
        >
          {streams.map((source) => {
            const { title, details } = sourceText(source);
            const issue = playbackIssue(source);
            return (
              <ListRow
                key={source.id}
                title={title}
                subtitle={
                  details !== undefined || issue !== null ? (
                    <SourceDetails details={details} issue={issue} />
                  ) : undefined
                }
                trailing={
                  source.cached === true ? (
                    <Badge tone="cached">⚡</Badge>
                  ) : undefined
                }
                onPress={() => void onSelect(source)}
              />
            );
          })}
        </div>
      )}

      {isResolving && (
        <Callout tone="status" role="status">
          {labels.streamsLoading}
        </Callout>
      )}
      {resolveError !== null && (
        <Callout tone="error" role="alert">
          {resolveError}
        </Callout>
      )}
    </Dialog>
  );
}
