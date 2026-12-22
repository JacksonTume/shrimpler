// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §6.1–§6.2 — Addon manifest & resource types.

import type { MediaType } from "./ids";

export interface AddonManifest {
  id: string;
  version: string;
  name: string;
  resources: (ResourceName | ResourceObject)[];
  types: MediaType[];
  idPrefixes?: string[]; // e.g. ["tt", "kitsu"]
  catalogs: CatalogDef[];
  /** What the addon says about itself. Passthrough text, shown as-is. */
  description?: string;
  /** Icon URL (http/https only; anything else is dropped at parse time). */
  logo?: string;
  behaviorHints?: AddonBehaviorHints;
}

export interface AddonBehaviorHints {
  /** The addon has a settings page at `{base}/configure`. */
  configurable?: boolean;
  /** The addon does nothing useful until that page has been filled in. */
  configurationRequired?: boolean;
}

export type ResourceName = "catalog" | "meta" | "stream" | "subtitles";

// NOTE: not defined in spec v0.2 — minimal shape per the Stremio protocol's
// object form of a resource declaration.
export interface ResourceObject {
  name: ResourceName;
  types?: MediaType[];
  idPrefixes?: string[];
}

export interface CatalogDef {
  type: MediaType;
  id: string;
  name?: string;
  extra?: { name: string; isRequired?: boolean; options?: string[] }[];
}

export interface InstalledAddon {
  manifestUrl: string;
  manifest: AddonManifest;
  enabled: boolean;
  addedAt: number;
  // User choices (ADR-0021). All optional, so entries stored before they
  // existed load unchanged.
  /** The user's own name for it; unset means the manifest's name. */
  customName?: string;
  /** Resources the user switched off; the engine never asks for these. */
  disabledResources?: ResourceName[];
  /** Board catalogs kept off the home screen, as catalogKey() values. */
  hiddenCatalogs?: string[];
}

/** The user-editable part of an installed addon. */
export type AddonSettings = Pick<
  InstalledAddon,
  "enabled" | "customName" | "disabledResources" | "hiddenCatalogs"
>;

/** A manifest that was fetched and checked but not installed. */
export interface AddonPreview {
  manifestUrl: string;
  manifest: AddonManifest;
}

export interface CatalogExtra {
  search?: string;
  skip?: number;
  genre?: string;
}

// A selectable category within a catalog, with how many items it holds. `name`
// doubles as the filter key passed back as CatalogExtra.genre (an empty string
// is the "uncategorized" bucket); display copy is a UI concern (neutrality).
export interface CatalogGenre {
  name: string;
  count: number;
}
