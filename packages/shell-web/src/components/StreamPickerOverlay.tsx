// SPDX-License-Identifier: AGPL-3.0-or-later
// Stream picker overlay (§6.3, §10 step 4): a modal list of ranked candidates for
// a content id (useStreamPicker → core.streams). Selecting one resolves it via
// debrid to a playable source and hands it up via onPlay; the host navigates to
// the playback screen. Rendered from the detail screen so detail → pick → play
// stays one screen deep. The Dialog scaffold owns the focus context + a back
// handler so Back closes the overlay, not the screen. Copy via labels (ADR-0007).

import { useCallback, useEffect, useRef, useState } from "react";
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
import { findSameSource } from "@shrimpler/core";
import { setFocus } from "../focus";
import { Badge, Button, Callout, Dialog, ListRow } from "../ui";
import { ExternalPlayerPanel } from "./ExternalPlayerPanel";
import { Icon } from "./player/icons";

const OVERLAY_FOCUS_KEY = "STREAM_PICKER";
const CLOSE_FOCUS_KEY = "STREAM_PICKER_CLOSE";
const externalFocusKey = (source: PlayableSource): string =>
  `STREAM_EXTERNAL:${source.id}`;

/** Why the list is shown after all. */
const CARRY_ON_TEXT = {
  missing: labels.sameSourceMissing,
  hidden: labels.sameSourceHidden,
  failed: labels.sameSourceFailed,
};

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
  /** What is being picked for, to name it in another player. */
  title?: string;
  onClose: () => void;
  /** The resolved source plus the content identity it was picked for (the
   *  playback screen needs the id/type for continue-watching progress). */
  onPlay: (
    source: PlayableSource,
    id: ContentId,
    type: MediaType,
    isSameSource: boolean,
  ) => void;
  /** Play the source that carries on with this one, and only ask when there is
   *  none (ADR-0031). */
  follow?: PlayableSource;
}

export function StreamPickerOverlay({
  id,
  type,
  title: contentTitle,
  onClose,
  onPlay,
  follow,
}: StreamPickerOverlayProps) {
  const {
    streams,
    hiddenStreams,
    isLoading,
    error,
    isResolving,
    resolveError,
    select,
    playbackIssue,
  } = useStreamPicker(id, type);

  const [showHidden, setShowHidden] = useState(false);

  // Closed while a source is being resolved: it must not start after all.
  const isOpen = useRef(true);
  useEffect(() => {
    isOpen.current = true;
    return () => {
      isOpen.current = false;
    };
  }, []);

  const play = useCallback(
    async (source: PlayableSource, isSameSource: boolean): Promise<boolean> => {
      const resolved = await select(source);
      if (!isOpen.current) return true;
      if (resolved !== null) onPlay(resolved, id, type, isSameSource);
      return resolved !== null;
    },
    [select, onPlay, id, type],
  );
  const onSelect = (source: PlayableSource): void => {
    if (!isResolving) void play(source, false);
  };

  // Carrying on from the last episode: "looking" until its source plays, or
  // until the list has to be shown after all.
  const [carryOn, setCarryOn] = useState<
    "looking" | "missing" | "hidden" | "failed" | null
  >(follow === undefined ? null : "looking");
  const hasLooked = useRef(false);
  useEffect(() => {
    if (follow === undefined || isLoading || hasLooked.current) return;
    hasLooked.current = true;
    const match = findSameSource(streams, follow);
    if (match === null) {
      const isHidden = findSameSource(hiddenStreams, follow) !== null;
      setShowHidden(isHidden);
      setCarryOn(isHidden ? "hidden" : "missing");
      return;
    }
    void play(match, true).then((isPlaying) => {
      if (!isPlaying) setCarryOn("failed");
    });
  }, [follow, isLoading, streams, hiddenStreams, play]);

  // A resolved source on its way to another player, in place of the list.
  const [external, setExternal] = useState<PlayableSource | null>(null);
  const openExternal = async (source: PlayableSource): Promise<void> => {
    const resolved = await select(source);
    if (resolved?.url !== undefined) setExternal(resolved);
  };
  const cameFrom = useRef<PlayableSource | null>(null);
  useEffect(() => {
    if (external === null && cameFrom.current !== null) {
      void setFocus(externalFocusKey(cameFrom.current));
    }
    cameFrom.current = external;
  }, [external]);

  if (external?.url !== undefined) {
    return (
      <Dialog
        title={labels.externalPlayer}
        onClose={() => setExternal(null)}
        dialogFocusKey={OVERLAY_FOCUS_KEY}
        closeFocusKey={CLOSE_FOCUS_KEY}
      >
        <ExternalPlayerPanel
          url={external.url}
          title={contentTitle ?? sourceText(external).title}
        />
      </Dialog>
    );
  }

  const row = (source: PlayableSource) => {
    const { title, details } = sourceText(source);
    const issue = playbackIssue(source);
    return (
      <div
        key={source.id}
        style={{ display: "flex", alignItems: "center", gap: "0.5rem" }}
      >
        <ListRow
          title={title}
          subtitle={
            details !== undefined || issue !== null ? (
              <SourceDetails details={details} issue={issue} />
            ) : undefined
          }
          trailing={
            source.cached === true ? <Badge tone="cached">⚡</Badge> : undefined
          }
          onPress={() => onSelect(source)}
          style={{ flex: 1, minWidth: 0 }}
        />
        <Button
          variant="ghost"
          focusKey={externalFocusKey(source)}
          aria-label={`${labels.externalPlayer}: ${title}`}
          title={labels.externalPlayer}
          onPress={() => void openExternal(source)}
          style={{ width: 44, height: 44, padding: 0, flexShrink: 0 }}
        >
          <Icon name="external" size={20} />
        </Button>
      </div>
    );
  };

  return (
    <Dialog
      title={labels.streamsTitle}
      onClose={onClose}
      dialogFocusKey={OVERLAY_FOCUS_KEY}
      closeFocusKey={CLOSE_FOCUS_KEY}
    >
      {carryOn !== null &&
        carryOn !== "looking" &&
        streams.length + hiddenStreams.length > 0 && (
          <Callout tone="muted" role="status">
            {CARRY_ON_TEXT[carryOn]}
          </Callout>
        )}
      {isLoading || carryOn === "looking" ? (
        <Callout tone="status" role="status">
          {carryOn === "looking"
            ? labels.sameSourceLoading
            : labels.streamsLoading}
        </Callout>
      ) : error !== null ? (
        <Callout tone="error" role="alert">
          {error}
        </Callout>
      ) : streams.length + hiddenStreams.length === 0 ? (
        <Callout tone="muted">{labels.streamsEmpty}</Callout>
      ) : (
        <div
          style={{ display: "flex", flexDirection: "column", gap: "0.5rem" }}
        >
          {streams.length === 0 && (
            <Callout tone="muted">{labels.streamsAllHidden}</Callout>
          )}
          {streams.map(row)}
          {hiddenStreams.length > 0 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: "0.75rem",
                padding: "0.25rem 0",
                color: "var(--sand-dim)",
                fontSize: "var(--fs-small)",
              }}
            >
              <span>
                {`${hiddenStreams.length} ${hiddenStreams.length === 1 ? labels.sourceHidden : labels.sourcesHidden}`}
              </span>
              <Button
                size="sm"
                variant="ghost"
                onPress={() => setShowHidden(!showHidden)}
              >
                {showHidden
                  ? labels.hideHiddenSources
                  : labels.showHiddenSources}
              </Button>
            </div>
          )}
          {showHidden && hiddenStreams.map(row)}
        </div>
      )}

      {isResolving && carryOn !== "looking" && (
        <Callout tone="status" role="status">
          {labels.streamsLoading}
        </Callout>
      )}
      {resolveError !== null && carryOn !== "looking" && (
        <Callout tone="error" role="alert">
          {resolveError}
        </Callout>
      )}
    </Dialog>
  );
}
