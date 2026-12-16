// SPDX-License-Identifier: AGPL-3.0-or-later
// §6.1, ADR-0019 — view-model for browsing one addon's catalog: paged by
// `skip` (the number of items already shown, as the Stremio protocol expects)
// and optionally filtered by one of the genres the addon advertises. A page
// that adds nothing new ends paging. Effects key on primitives only, so a
// caller can't trigger a refetch loop. Plain React state (ADR-0011); errors
// surface as a label (ADR-0007).

import { useCallback, useEffect, useRef, useState } from "react";
import type { AddonCatalogRef, MediaType, MetaPreview } from "@shrimpler/core";
import { labels } from "../labels/index";
import { useCore } from "../context/core-context";

export interface UseAddonCatalogResult {
  /** The catalog, once found among the enabled addons; null if it isn't. */
  catalog: AddonCatalogRef | null;
  items: readonly MetaPreview[];
  isLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  error: string | null;
  loadMore(): void;
}

export function useAddonCatalog(
  manifestUrl: string,
  type: MediaType,
  catalogId: string,
  genre?: string,
): UseAddonCatalogResult {
  const discovery = useCore().discovery;
  const catalog = discovery.findCatalog(manifestUrl, type, catalogId) ?? null;

  const [items, setItems] = useState<readonly MetaPreview[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // generation drops responses for an older query; seen mirrors items for
  // de-duplication and the next skip, synchronously.
  const genRef = useRef(0);
  const seenRef = useRef(new Set<string>());
  const busyRef = useRef(false);

  const fetchPage = useCallback(
    async (generation: number, append: boolean): Promise<void> => {
      const ref = discovery.findCatalog(manifestUrl, type, catalogId);
      if (ref === undefined) {
        setIsLoading(false);
        setHasMore(false);
        return;
      }
      busyRef.current = true;
      if (append) setIsLoadingMore(true);
      try {
        const page = await discovery.getPage(ref, {
          skip: seenRef.current.size,
          genre,
        });
        if (generation !== genRef.current) return;
        const fresh = page.filter((item) => !seenRef.current.has(item.id));
        for (const item of fresh) seenRef.current.add(item.id);
        setItems((prev) => (append ? [...prev, ...fresh] : fresh));
        setHasMore(fresh.length > 0);
      } catch {
        if (generation === genRef.current) setError(labels.browseError);
      } finally {
        if (generation === genRef.current) {
          busyRef.current = false;
          setIsLoading(false);
          setIsLoadingMore(false);
        }
      }
    },
    [discovery, manifestUrl, type, catalogId, genre],
  );

  useEffect(() => {
    const generation = ++genRef.current;
    seenRef.current = new Set();
    busyRef.current = false;
    setItems([]);
    setError(null);
    setIsLoading(true);
    setHasMore(false);
    void fetchPage(generation, false);
  }, [fetchPage]);

  const loadMore = useCallback((): void => {
    if (busyRef.current || !hasMore) return;
    void fetchPage(genRef.current, true);
  }, [fetchPage, hasMore]);

  return { catalog, items, isLoading, isLoadingMore, hasMore, error, loadMore };
}
