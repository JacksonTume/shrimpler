// SPDX-License-Identifier: AGPL-3.0-or-later
// §6.2 / ADR-0020 — the addon subtitle files for what's playing. Streams and
// subtitles key on the same stream id (IMDb, with :S:E for episodes), so a
// TMDB-native id is pivoted first (metadata.resolveStreamId, ADR-0013). Files
// are listed only; the player fetches one when the user picks it. Failures
// mean "no addon subtitles", never an error state. Plain React state
// (ADR-0011).

import { useEffect, useState } from "react";
import type {
  ContentId,
  MediaType,
  SubtitleTrack,
  VideoFile,
} from "@shrimpler/core";
import { useCore } from "../context/core-context";

export interface UseSubtitlesResult {
  tracks: readonly SubtitleTrack[];
  /** Still asking the addons (which may take several seconds). */
  isLoading: boolean;
}

export function useSubtitles(
  contentId: ContentId,
  type: MediaType,
  enabled = true,
  /** The file being played, to find subtitles timed for it (ADR-0034). */
  file: VideoFile = {},
): UseSubtitlesResult {
  const { addons, metadata } = useCore();
  const { filename, videoHash, videoSize } = file;
  const [tracks, setTracks] = useState<readonly SubtitleTrack[]>([]);
  const [isLoading, setIsLoading] = useState(enabled);

  useEffect(() => {
    setIsLoading(enabled);
    if (!enabled) {
      setTracks([]);
      return;
    }
    let ignore = false;
    void (async () => {
      try {
        const streamId = await metadata.resolveStreamId(contentId, type);
        if (streamId === null) return;
        const found = await addons.getSubtitles(streamId, type, {
          filename,
          videoHash,
          videoSize,
        });
        if (!ignore) setTracks(found);
      } catch {
        if (!ignore) setTracks([]);
      } finally {
        if (!ignore) setIsLoading(false);
      }
    })();
    return () => {
      ignore = true;
    };
  }, [
    addons,
    metadata,
    contentId,
    type,
    enabled,
    filename,
    videoHash,
    videoSize,
  ]);

  return { tracks, isLoading };
}
