// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §6.2 — Addon engine responsibilities: store installed addons, fan out to
// every enabled addon that can serve resource+type (respecting idPrefixes),
// enforce per-addon timeouts and partial-failure isolation.

import type { ContentId, MediaType } from "../types/ids";
import type { MetaPreview, MetaDetail } from "../types/meta";
import type {
  PlayableSource,
  SubtitleTrack,
  VideoFile,
} from "../types/sources";
import type {
  AddonPreview,
  AddonSettings,
  InstalledAddon,
  CatalogExtra,
  CatalogGenre,
} from "../types/addon";

export interface AddonEngine {
  /**
   * Fetch and check an addon without installing it. Accepts any link
   * resolveAddonLink understands.
   */
  preview(link: string): Promise<AddonPreview>;
  /**
   * Add an addon from a link, or from a preview (no second fetch). If that URL
   * is already installed, its manifest is refreshed and every setting kept.
   */
  install(addon: string | AddonPreview): Promise<InstalledAddon>;
  remove(manifestUrl: string): Promise<void>;
  setEnabled(manifestUrl: string, enabled: boolean): Promise<void>;
  /** Change the user's settings for an addon; omitted fields are kept. */
  update(manifestUrl: string, changes: Partial<AddonSettings>): Promise<void>;
  /** Move to a position in the list (clamped). Order is priority. */
  move(manifestUrl: string, toIndex: number): Promise<void>;
  /** Re-fetch the manifest. Rejects, changing nothing, when that fails. */
  refresh(manifestUrl: string): Promise<InstalledAddon>;
  /**
   * Point an installed addon at a new link (e.g. after reconfiguring it),
   * keeping its position and settings. When the new link turns out to be a
   * different addon, only position and on/off are kept.
   */
  replace(
    manifestUrl: string,
    addon: string | AddonPreview,
  ): Promise<InstalledAddon>;
  /** Put a removed addon back as it was (undo). No fetch. */
  restore(addon: InstalledAddon, index: number): Promise<void>;
  list(): InstalledAddon[];

  getCatalog(
    type: MediaType,
    catalogId: string,
    extra?: CatalogExtra,
  ): Promise<MetaPreview[]>;
  /**
   * One addon's catalog only (no fan-out/merge), for UIs that show catalogs
   * per addon (home rows, catalog browse). Unknown or disabled addon → [];
   * a failed request rejects, and is reported via onError as well.
   */
  getCatalogFrom(
    manifestUrl: string,
    type: MediaType,
    catalogId: string,
    extra?: CatalogExtra,
  ): Promise<MetaPreview[]>;
  getCatalogGenres(type: MediaType, catalogId: string): Promise<CatalogGenre[]>;
  getMeta(id: ContentId, type: MediaType): Promise<MetaDetail | null>;
  getStreams(id: ContentId, type: MediaType): Promise<PlayableSource[]>;
  /** `file` is what is playing: some addons find better timed ones by it. */
  getSubtitles(
    id: ContentId,
    type: MediaType,
    file?: VideoFile,
  ): Promise<SubtitleTrack[]>;
}
