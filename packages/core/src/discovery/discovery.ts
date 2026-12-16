// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §6.1, ADR-0019 — finding content through the user's installed addons,
// so the app is usable without a TMDB key. Three surfaces, all per addon
// catalog (never merged across addons, because catalog ids like "top" collide):
//
// - board: catalogs with no required extras, shown as home rows (what Stremio
//   calls the board);
// - browse: one catalog paged by `skip`, optionally filtered by genre;
// - search: every catalog that declares a `search` extra, queried in
//   parallel, results merged and de-duplicated by id.
//
// Only enabled HTTP addons count (`addons.list()`); internal IPTV catalogs have
// their own screens. Row and catalog names come from the addon's manifest —
// display data the user chose to install, not copy we ship (ADR-0007).

import type { AddonEngine } from "../addon/engine";
import type {
  CatalogDef,
  CatalogExtra,
  InstalledAddon,
  MediaType,
  MetaPreview,
} from "../types/index";

/** One addon's catalog, addressable without ambiguity. */
export interface AddonCatalogRef {
  manifestUrl: string;
  /** The addon's display name (from its manifest). */
  addonName: string;
  type: MediaType;
  id: string;
  /** The catalog's display name; falls back to its id. */
  name: string;
  /** Genre options the addon advertises for this catalog, if any. */
  genres: readonly string[];
}

/** A home row: a board catalog and its first page. */
export interface AddonCatalogRow {
  catalog: AddonCatalogRef;
  items: MetaPreview[];
}

export interface DiscoveryService {
  /** Board catalogs of enabled addons, in install order then manifest order. */
  boardCatalogs(): AddonCatalogRef[];
  /** Board catalogs with their first page; empty or failed rows are dropped. */
  loadBoard(): Promise<AddonCatalogRow[]>;
  /** Look up a catalog by its address (e.g. from a route). */
  findCatalog(
    manifestUrl: string,
    type: MediaType,
    id: string,
  ): AddonCatalogRef | undefined;
  /** One page of a catalog. `skip` is the number of items already shown. */
  getPage(
    catalog: AddonCatalogRef,
    opts?: { skip?: number; genre?: string },
  ): Promise<MetaPreview[]>;
  /** True when at least one enabled addon can search. */
  canSearch(): boolean;
  /** Search every search-capable catalog; blank query → []. */
  search(query: string): Promise<MetaPreview[]>;
}

function extraNamed(def: CatalogDef, name: string) {
  return def.extra?.find((e) => e.name === name);
}

/** A catalog the board can show: nothing it needs is missing. */
function isBoardCatalog(def: CatalogDef): boolean {
  return (def.extra ?? []).every((e) => e.isRequired !== true);
}

function isSearchCatalog(def: CatalogDef): boolean {
  return extraNamed(def, "search") !== undefined;
}

function toRef(addon: InstalledAddon, def: CatalogDef): AddonCatalogRef {
  return {
    manifestUrl: addon.manifestUrl,
    addonName: addon.manifest.name,
    type: def.type,
    id: def.id,
    name: def.name !== undefined && def.name.trim() !== "" ? def.name : def.id,
    genres: extraNamed(def, "genre")?.options ?? [],
  };
}

function catalogsWhere(
  addons: AddonEngine,
  keep: (def: CatalogDef) => boolean,
): AddonCatalogRef[] {
  return addons
    .list()
    .filter((addon) => addon.enabled)
    .flatMap((addon) =>
      addon.manifest.catalogs.filter(keep).map((def) => toRef(addon, def)),
    );
}

function dedupe(items: Iterable<MetaPreview>): MetaPreview[] {
  const seen = new Set<string>();
  const out: MetaPreview[] = [];
  for (const item of items) {
    if (!seen.has(item.id)) {
      seen.add(item.id);
      out.push(item);
    }
  }
  return out;
}

export function createDiscoveryService(deps: {
  addons: AddonEngine;
}): DiscoveryService {
  const { addons } = deps;

  const fetchPage = (
    catalog: AddonCatalogRef,
    extra?: CatalogExtra,
  ): Promise<MetaPreview[]> =>
    addons
      .getCatalogFrom(catalog.manifestUrl, catalog.type, catalog.id, extra)
      .catch(() => [] as MetaPreview[]);

  return {
    boardCatalogs: () => catalogsWhere(addons, isBoardCatalog),

    async loadBoard(): Promise<AddonCatalogRow[]> {
      const catalogs = catalogsWhere(addons, isBoardCatalog);
      const pages = await Promise.all(catalogs.map((c) => fetchPage(c)));
      return catalogs
        .map((catalog, i) => ({ catalog, items: pages[i] ?? [] }))
        .filter((row) => row.items.length > 0);
    },

    findCatalog: (manifestUrl, type, id) =>
      catalogsWhere(addons, () => true).find(
        (c) => c.manifestUrl === manifestUrl && c.type === type && c.id === id,
      ),

    getPage(catalog, opts = {}): Promise<MetaPreview[]> {
      const extra: CatalogExtra = {};
      if (opts.genre !== undefined) extra.genre = opts.genre;
      if (opts.skip !== undefined && opts.skip > 0) extra.skip = opts.skip;
      return fetchPage(
        catalog,
        Object.keys(extra).length > 0 ? extra : undefined,
      );
    },

    canSearch: () => catalogsWhere(addons, isSearchCatalog).length > 0,

    async search(query: string): Promise<MetaPreview[]> {
      const trimmed = query.trim();
      if (trimmed === "") {
        return [];
      }
      const catalogs = catalogsWhere(addons, isSearchCatalog);
      const pages = await Promise.all(
        catalogs.map((c) => fetchPage(c, { search: trimmed })),
      );
      return dedupe(pages.flat());
    },
  };
}
