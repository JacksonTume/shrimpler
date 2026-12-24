// SPDX-License-Identifier: AGPL-3.0-or-later
// §6.1, ADR-0019 — view-model for browsing one addon's catalog: paged by
// `skip` (the number of items already shown, as the Stremio protocol expects)
// and optionally filtered by one of the genres the addon advertises. A page
// that adds nothing new ends paging. Watched titles are left out if so set
// (ADR-0027); they still count as shown when asking for the next page. Effects
// key on primitives only, so a caller can't trigger a refetch loop. Plain React
// state (ADR-0011); errors surface as a label (ADR-0007).

import { useCallback, useEffect, useRef, useState } from "react";
import type { AddonCatalogRef, MediaType, MetaPreview } from "@shrimpler/core";
import { labels } from "../labels/index";
import { useCore } from "../context/core-context";
import { visibleItems } from "./use-hide-watched";

/** Pages to load at most for one that shows something, when what is on them was
 *  watched. After that it takes another "Load more". */
const MAX_PAGES = 5;

export interface UseAddonCatalogResult {
  /** The catalog, once found among the enabled addons; null if it isn't. */
  catalog: AddonCatalogRef | null;
  items: readonly MetaPreview[];
  /** How many loaded items are left out because they were watched. */
  hiddenCount: number;
  isLoading: boolean;
  isLoadingMore: boolean;
  hasMore: boolean;
  /** The last page asked for could not be loaded; `loadMore` tries it again. */
  error: string | null;
  loadMore(): void;
}

export function useAddonCatalog(
  manifestUrl: string,
  type: MediaType,
  catalogId: string,
  genre?: string,
): UseAddonCatalogResult {
  const core = useCore();
  const discovery = core.discovery;
  const catalog = discovery.findCatalog(manifestUrl, type, catalogId) ?? null;

  const [items, setItems] = useState<readonly MetaPreview[]>([]);
  const [hiddenCount, setHiddenCount] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [hasMore, setHasMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // generation drops responses for an older query; seen has every loaded item,
  // for de-duplication and the next skip, synchronously.
  const genRef = useRef(0);
  const seenRef = useRef(new Set<string>());
  const busyRef = useRef(false);

  const fetchPage = useCallback(
    async (generation: number, append: boolean): Promise<void> => {
      const ref = discovery.findCatalog(manifestUrl, type, catalogId);
      if (ref === undefined) {
        setError(null);
        setIsLoading(false);
        setHasMore(false);
        return;
      }
      busyRef.current = true;
      setError(null);
      if (append) setIsLoadingMore(true);
      else setIsLoading(true);
      try {
        for (let pages = 1; ; pages++) {
          const page = await discovery.getPage(ref, {
            skip: seenRef.current.size,
            genre,
          });
          if (generation !== genRef.current) return;
          const fresh = page.filter((item) => !seenRef.current.has(item.id));
          const visible = await visibleItems(core, fresh);
          if (generation !== genRef.current) return;
          for (const item of fresh) seenRef.current.add(item.id);
          setItems((prev) => [...prev, ...visible]);
          setHiddenCount((n) => n + fresh.length - visible.length);
          const isDone = visible.length > 0 || fresh.length === 0;
          if (isDone || pages === MAX_PAGES) {
            // Last, once the next page can be asked for.
            busyRef.current = false;
            setHasMore(fresh.length > 0);
            break;
          }
        }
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
    [core, discovery, manifestUrl, type, catalogId, genre],
  );

  useEffect(() => {
    const generation = ++genRef.current;
    seenRef.current = new Set();
    busyRef.current = false;
    setItems([]);
    setHiddenCount(0);
    setHasMore(false);
    void fetchPage(generation, false);
  }, [fetchPage]);

  const loadMore = useCallback((): void => {
    if (busyRef.current || (!hasMore && error === null)) return;
    void fetchPage(genRef.current, hasMore);
  }, [fetchPage, hasMore, error]);

  return {
    catalog,
    items,
    hiddenCount,
    isLoading,
    isLoadingMore,
    hasMore,
    error,
    loadMore,
  };
}
