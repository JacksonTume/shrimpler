// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §5 — view-model for the search screen. Title search over core.metadata
// (TMDB) and, in parallel, the user's searchable addon catalogs
// (core.discovery, ADR-0019), kept as two result lists. Submit-driven (not live/debounced) to keep requests
// deliberate on a remote; a monotonic request id guards against out-of-order
// responses so a slow earlier query can't overwrite a newer one. Errors surface
// as a label, never the raw message (ADR-0007). Plain React state (ADR-0011).
//
// `initialQuery` restores a previous search (e.g. coming Back from detail): the
// field is seeded with it and it runs once on mount.

import { useCallback, useEffect, useRef, useState } from "react";
import type { MetaPreview } from "@shrimpler/core";
import { labels } from "../labels/index";
import { useCore } from "../context/core-context";

export interface UseSearchResult {
  query: string;
  /** Results from the metadata providers (TMDB). */
  results: readonly MetaPreview[];
  /** Results from the user's own sources (addon catalogs with search). */
  addonResults: readonly MetaPreview[];
  isSearching: boolean;
  /** A labels value ready to render, or null. Never the raw error message. */
  error: string | null;
  setQuery(value: string): void;
  /**
   * Run `value` (default: the current query). Empty/whitespace clears results
   * without a request.
   */
  search(value?: string): Promise<void>;
}

export function useSearch(initialQuery = ""): UseSearchResult {
  const { metadata, discovery } = useCore();
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<readonly MetaPreview[]>([]);
  const [addonResults, setAddonResults] = useState<readonly MetaPreview[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Monotonic id: only the latest in-flight request may commit its result.
  const requestRef = useRef(0);

  const search = useCallback(
    async (value?: string): Promise<void> => {
      const trimmed = (value ?? query).trim();
      const requestId = ++requestRef.current;
      if (trimmed === "") {
        setResults([]);
        setAddonResults([]);
        setError(null);
        setIsSearching(false);
        return;
      }
      setIsSearching(true);
      setError(null);
      // Both sides run in parallel; one failing still shows the other.
      const [fromProviders, fromAddons] = await Promise.allSettled([
        metadata.search(trimmed),
        discovery.search(trimmed),
      ]);
      if (requestRef.current !== requestId) {
        return;
      }
      setResults(
        fromProviders.status === "fulfilled" ? fromProviders.value : [],
      );
      setAddonResults(
        fromAddons.status === "fulfilled" ? fromAddons.value : [],
      );
      if (
        fromProviders.status === "rejected" &&
        fromAddons.status === "rejected"
      ) {
        setError(labels.searchError);
      }
      setIsSearching(false);
    },
    [metadata, discovery, query],
  );

  // Restore a previous search once, on mount. Later changes to initialQuery
  // (the screen mirroring its own query into the route) must not re-run it.
  const initialRef = useRef(initialQuery);
  useEffect(() => {
    if (initialRef.current.trim() !== "") {
      void search(initialRef.current);
    }
  }, []);

  return {
    query,
    results,
    addonResults,
    isSearching,
    error,
    setQuery,
    search,
  };
}
