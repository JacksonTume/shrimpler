// SPDX-License-Identifier: AGPL-3.0-or-later
// Public API surface of @shrimpler/core (§3). Shells and shared-ui import from
// here only — deep imports into module internals are not part of the contract.

export { createCore } from "./create-core";
export type { Core, CoreDependencies, CoreFeatures } from "./create-core";

export type {
  ContentId,
  MediaType,
  ParsedId,
  MetaPreview,
  MetaDetail,
  EpisodeRef,
  PlaybackKind,
  PlayableSource,
  VideoFile,
  SubtitleTrack,
  DrmConfig,
  AddonBehaviorHints,
  AddonManifest,
  AddonPreview,
  AddonSettings,
  ResourceName,
  ResourceObject,
  CatalogDef,
  InstalledAddon,
  CatalogExtra,
  CatalogGenre,
} from "./types/index";

export type {
  PlayerAdapter,
  PlayerState,
  PlayerEventName,
  PlayerEventPayload,
  TrackInfo,
  PlayerError,
  StorageAdapter,
  HttpAdapter,
  HttpOpts,
  HttpResponse,
} from "./adapters/index";

export type { AddonEngine, InternalAddon } from "./addon/index";
export {
  createAddonEngine,
  DEFAULT_ADDON_TIMEOUTS,
  AddonInstallError,
  AddonTimeoutError,
  addonConfigureUrl,
  addonDisplayName,
  catalogKey,
  declaredResources,
  isResourceEnabled,
  normalizeManifestUrl,
  resolveAddonLink,
} from "./addon/index";
export type {
  AddonEngineDeps,
  AddonEngineError,
  AddonEngineErrorHandler,
  AddonInstallErrorReason,
  AddonEngineTimeouts,
} from "./addon/index";
export {
  rankStreams,
  parseResolution,
  findPlaybackIssue,
  onlyFilenameNamesFormat,
} from "./ranking/index";
export { canCarryOn, findSameSource } from "./ranking/index";
export type { CanPlayCodec, MediaCodec, PlaybackIssue } from "./ranking/index";
export type {
  EpisodeSegments,
  Segment,
  SegmentService,
} from "./segments/index";
export {
  createStreamService,
  loadSourcePreferences,
  parseHiddenWords,
  QUALITY_CHOICES,
  saveSourcePreferences,
} from "./streams/index";
export type {
  QualityChoice,
  RankedStreams,
  SourcePreferences,
  StreamService,
  StreamServiceDeps,
} from "./streams/index";
export {
  BackupError,
  createBackup,
  parseBackup,
  restoreBackup,
  summarizeBackup,
} from "./backup/index";
export type { Backup, BackupErrorReason, BackupSummary } from "./backup/index";
export {
  createLibrary,
  isOut,
  isStandInClip,
  isUpNext,
  lastWatchedAt,
  nextEpisode,
} from "./library/index";
export type {
  Library,
  LibraryDeps,
  LibraryTitle,
  SavedTitle,
  SaveTarget,
  ProgressEntry,
  ProgressInput,
  WatchedTarget,
  WatchedTitle,
} from "./library/index";
export {
  parseM3U,
  classifyM3U,
  createIptvAddon,
  CATALOG_PAGE_SIZE,
  buildIptvAddon,
  createIptvService,
  createIptvContentCache,
  refreshIptvSources,
  fetchXtreamContent,
  xtreamAccountKey,
  emptyIptvContent,
  mergeIptvContent,
  DEFAULT_IPTV_STALE_TTL_MS,
  IPTV_PLAYLISTS_STORAGE_KEY,
  IPTV_XTREAM_STORAGE_KEY,
} from "./iptv/index";
export type {
  Channel,
  IptvAddonOptions,
  IptvService,
  IptvPlaylist,
  IptvContent,
  IptvMovie,
  IptvSeries,
  IptvEpisode,
  IptvContentCache,
  RefreshIptvOptions,
  IptvRefreshProgress,
  IptvRefreshPhase,
  XtreamAccount,
} from "./iptv/index";
export {
  parseId,
  createMetadataResolver,
  DEFAULT_METADATA_TTLS,
} from "./metadata/index";
export type {
  MetadataProvider,
  MetadataResolver,
  MetadataResolverDeps,
  MetadataResolverTtls,
  FeedKind,
  FeedOpts,
  CatalogRow,
} from "./metadata/index";
export {
  createEpgService,
  createEpgCache,
  listEpgSources,
  parseXmltvStream,
  parseXmltvTime,
  matchChannels,
  normalizeName,
  DEFAULT_EPG_STALE_TTL_MS,
  EPG_SNAPSHOT_VERSION,
} from "./epg/index";
export type {
  EpgService,
  EpgSource,
  EpgProgramme,
  NowNext,
  EpgSnapshotBody,
  EpgCache,
  XmltvChannel,
  XmltvProgramme,
} from "./epg/index";
export { createTtlCache } from "./cache";
export type { TtlCache, TtlCacheDeps } from "./cache";
export type { DebridProvider } from "./debrid/index";
export { RealDebridProvider } from "./debrid/index";
export type { RealDebridProviderOptions } from "./debrid/index";
export { TorBoxProvider } from "./debrid/index";
export type { TorBoxProviderOptions } from "./debrid/index";
export {
  DEBRID_PROVIDER_IDS,
  DEBRID_SETTINGS_STORAGE_KEY,
  LEGACY_REAL_DEBRID_TOKEN_STORAGE_KEY,
  createDebridProvider,
  isDebridProviderId,
  loadDebridSettings,
  saveDebridSettings,
} from "./debrid/index";
export type { DebridProviderId, DebridSettings } from "./debrid/index";

export { TmdbProvider } from "./providers/index";
export type { TmdbProviderOptions } from "./providers/index";

// Discovery through installed addons (§6.1, ADR-0019).
export { createDiscoveryService, isBoardCatalog } from "./discovery/index";
export type {
  AddonCatalogRef,
  AddonCatalogRow,
  DiscoveryService,
} from "./discovery/index";

// Subtitle conversion for web-native text tracks (§13.5, ADR-0020).
export { isWebVtt, srtToVtt } from "./subtitles/index";
