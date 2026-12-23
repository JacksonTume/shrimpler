// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0032 — an episode's recap, intro and credits for the player, and the
// setting for them. Off until someone turns it on, because it tells an outside
// service what is being watched.

import { useEffect, useState } from "react";
import type { ContentId, EpisodeSegments, MediaType } from "@shrimpler/core";
import { useCore } from "../context/core-context";
import { useStoredFlag } from "./use-stored-flag";

const NONE: EpisodeSegments = {};

export interface UseSkipSegmentsResult {
  skipSegments: boolean;
  setSkipSegments(on: boolean): void;
}

export function useSkipSegments(): UseSkipSegmentsResult {
  const [skipSegments, setSkipSegments] = useStoredFlag(
    "settings:skipSegments",
    false,
  );
  return { skipSegments, setSkipSegments };
}

/** Empty until known, and for anything but an episode. */
export function useSegments(id: ContentId, type: MediaType): EpisodeSegments {
  const service = useCore().segments;
  const { skipSegments } = useSkipSegments();
  const isAsked = skipSegments && type === "series";
  const [found, setFound] = useState<{
    id: ContentId;
    segments: EpisodeSegments;
  } | null>(null);

  useEffect(() => {
    if (!isAsked) return undefined;
    let ignore = false;
    void service.getSegments(id).then((segments) => {
      if (!ignore) setFound({ id, segments });
    });
    return () => {
      ignore = true;
    };
  }, [service, id, isAsked]);

  return isAsked && found?.id === id ? found.segments : NONE;
}
