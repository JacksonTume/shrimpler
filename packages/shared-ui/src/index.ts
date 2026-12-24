// SPDX-License-Identifier: AGPL-3.0-or-later
// Public API surface of @shrimpler/shared-ui: React logic shared by both
// shells. May depend on core and React — never on a shell (§3).
export { labels } from "./labels/index";
export type { LabelKey } from "./labels/index";

export { reefColor, reefRadius } from "./theme/reef";
export type { ReefColor, ReefRadius } from "./theme/reef";

export { CoreProvider, useCore } from "./context/core-context";

export { useAddonManager } from "./viewmodels/index";
export type {
  AddonCheck,
  AddonNotice,
  AddonQuestion,
  ChangeLinkResult,
  UseAddonManagerResult,
} from "./viewmodels/index";

export { useCatalog } from "./viewmodels/index";
export type { UseCatalogResult } from "./viewmodels/index";

export { useCatalogCategories } from "./viewmodels/index";
export type {
  UseCatalogCategoriesResult,
  CatalogCategory,
} from "./viewmodels/index";

export { useCatalogPage } from "./viewmodels/index";
export type { UseCatalogPageResult } from "./viewmodels/index";

export { useIptvPlaylists } from "./viewmodels/index";
export type { UseIptvPlaylistsResult } from "./viewmodels/index";

export { useIptvXtream } from "./viewmodels/index";
export type { UseIptvXtreamResult } from "./viewmodels/index";

export { useIptvRefresh } from "./viewmodels/index";
export type { UseIptvRefreshResult } from "./viewmodels/index";

export { useNowNext } from "./viewmodels/index";
export type { UseNowNextResult } from "./viewmodels/index";

export { useDetail } from "./viewmodels/index";
export type { UseDetailResult } from "./viewmodels/index";

export { useSearch } from "./viewmodels/index";
export type { UseSearchResult } from "./viewmodels/index";

export { useStreamPicker } from "./viewmodels/index";
export type { UseStreamPickerResult } from "./viewmodels/index";

export { useWatchProgress } from "./viewmodels/index";
export type {
  UseWatchProgressResult,
  WatchProgressTarget,
} from "./viewmodels/index";

export { useContinueWatching } from "./viewmodels/index";
export type { UseContinueWatchingResult } from "./viewmodels/index";

export { useSaved } from "./viewmodels/index";
export type { UseSavedResult } from "./viewmodels/index";
export {
  arrangeLibrary,
  DEFAULT_LIBRARY_VIEW,
  isStarted,
  LIBRARY_SORTS,
  useLibrary,
} from "./viewmodels/index";
export type {
  LibrarySort,
  LibraryStatusFilter,
  LibraryTypeFilter,
  LibraryView,
  UseLibraryResult,
} from "./viewmodels/index";
export { airedEpisodes, useWatched } from "./viewmodels/index";
export type { UseWatchedResult } from "./viewmodels/index";

export { useWatchHistory } from "./viewmodels/index";
export type {
  UseWatchHistoryResult,
  WatchHistoryEntry,
} from "./viewmodels/index";

export { useTmdbSettings, TMDB_API_KEY_STORAGE_KEY } from "./viewmodels/index";
export type { UseTmdbSettingsResult } from "./viewmodels/index";

export { useDebridSettings, DEBRID_CHOICES } from "./viewmodels/index";
export {
  useAddonBoard,
  useAddonCatalog,
  useSubtitles,
} from "./viewmodels/index";
export type {
  UseAddonBoardResult,
  UseAddonCatalogResult,
} from "./viewmodels/index";
export type { DebridChoice, UseDebridSettingsResult } from "./viewmodels/index";

export {
  CONTROLS_IDLE_MS,
  SKIP_SEC,
  SKIP_SETTLE_MS,
  formatTime,
  findLanguage,
  findPreferredTrack,
  groupSubtitles,
  isSameLanguage,
  languageCode,
  languageName,
  playbackIssueText,
  skipStep,
  sourceText,
  useControlsVisibility,
  useSeeker,
} from "./player/index";
export type {
  SourceText,
  SubtitleLanguage,
  UseControlsVisibilityResult,
  UseSeekerResult,
} from "./player/index";

export { useHideWatched } from "./viewmodels/index";
export type { UseHideWatchedResult } from "./viewmodels/index";

export { useSourcePreferences } from "./viewmodels/index";
export type { UseSourcePreferencesResult } from "./viewmodels/index";

export { useAutoNext } from "./viewmodels/index";
export type { UseAutoNextResult } from "./viewmodels/index";
export { useSegments, useSkipSegments } from "./viewmodels/index";
export type { UseSkipSegmentsResult } from "./viewmodels/index";
export { useBackup } from "./viewmodels/index";
export type { UseBackupResult } from "./viewmodels/index";
