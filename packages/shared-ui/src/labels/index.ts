// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §9.2 / ADR-0007 — the labels module: every user-facing string routes
// through this map. It is the single audit point for the app's "voice" and must
// match store-listing copy. AUDIT THIS FILE BEFORE EVERY STORE SUBMISSION.
// Internal core vocabulary stays accurate; only this presentation layer renames:
//   addon / manifest URL  → "Add-on" / "Add-on link" (ADR-0021)
//   catalog resource      → "Menu" / browsable rows
//   stream resource       → "Sources"
//   installAddon(url)     → "Add"
// "Playlist" is reserved for IPTV (M3U) playlists.

export const labels = {
  appName: "Shrimpler",
  tagline: "A simple, neutral media player.",

  // Empty-by-default states (§9.1): the app ships with no sources.
  emptyHome: "No add-ons yet",
  emptyHomeHint: "Add one to get started.",

  // Home-screen groups: the two worlds are surfaced as separate cards. "Add-ons"
  // is the metadata search + stream side (Stremio engine + TMDB); "Live TV" is the
  // IPTV catalogs (live/movies/series from user playlists).
  homeAddonsGroup: "Add-ons",
  homeAddonsHint: "Search and stream from the add-ons you use.",
  homeLiveGroup: "Live TV",
  homeLiveHint: "Browse live channels, movies, and series from your playlists.",

  // Continue-watching row on the home screen (§10 step 8, ADR-0014, ADR-0026). Populated
  // from local watch progress; empty until the user has played something.
  continueWatching: "Continue watching",
  removeFromContinue: "Remove",
  upNext: "Up next",

  // Watch history (ADR-0024). Filled in by finishing something, or by hand.
  historyTitle: "Watch history",
  historyEmpty: "Nothing watched yet",
  historyEmptyHint:
    "Movies and episodes show up here when you finish them or mark them as watched.",
  episodeWatched: "episode watched",
  episodesWatched: "episodes watched",
  watched: "Watched",
  markWatched: "Mark as watched",
  markUnwatched: "Mark as not watched",
  markSeasonWatched: "Mark season as watched",
  markSeasonUnwatched: "Mark season as not watched",

  // Library (ADR-0025): titles someone saved, to find again.
  libraryTitle: "Library",
  addToLibrary: "Add to library",
  removeFromLibrary: "Remove from library",
  libraryEmpty: "Your library is empty",
  libraryEmptyHint:
    "Open a movie or show and choose “Add to library” to keep it here.",
  libraryNoMatches: "Nothing in your library matches",
  libraryClearFilters: "Clear filters",
  librarySearch: "Find in your library",
  libraryTypeGroup: "Type",
  libraryTypeAll: "Everything",
  libraryTypeMovies: "Movies",
  libraryTypeShows: "Shows",
  libraryStatusGroup: "Watched",
  libraryStatusAll: "Any",
  libraryStatusUnstarted: "To watch",
  libraryStatusStarted: "Started or watched",
  librarySortGroup: "Sort by",
  librarySortAdded: "Last added",
  librarySortWatched: "Last watched",
  librarySortName: "A to Z",
  librarySortYear: "Newest release",

  // Core-vocabulary → user-facing renames (§9.2 table).
  source: "Source",
  sources: "Sources",
  menu: "Menu",
  manageAddons: "Manage add-ons",

  // Add-on manager screen (ADR-0021). Copy describes what an add-on does for
  // the user, not protocol terms ("manifest", "resource", "catalog"). Error
  // copy says what to do next — the raw engine message goes to the debug
  // channel, not the UI. Add-on names and descriptions are passthrough from
  // what the user added.
  sourcesTitle: "Add-ons",
  addonsIntro:
    "Add-ons give Shrimpler things to browse and play. You choose which ones to use.",
  addonLink: "Add-on link",
  addonLinkHint:
    "Copy the link from the add-on's website and paste it here. Its page address or an install link both work.",
  emptySources: "No add-ons yet. Paste a link above to add your first one.",
  addSourceButton: "Add",
  installing: "Adding…",
  addSourceError: "Could not add that add-on. Check the link and try again.",
  addonErrorInvalidLink:
    "That doesn't look like a link. Copy the whole address from the add-on's website.",
  addonErrorUnreachable:
    "Nothing answered at that link. Check it for typos, or try again in a few minutes.",
  addonErrorNotAnAddon:
    "There's no add-on at that link. Look for an Install or Copy link button on the add-on's website.",
  addonErrorNeedsSetup:
    "That link still needs setting up, so nothing was changed. Finish on its setup page, then paste the link it gives you.",
  addonErrorDuplicate: "You already have an add-on with that link.",
  addonAdded: "Added",
  addonRefreshed: "You already have this one, so it was updated:",
  addonReplaced: "Updated the link for",
  addonSwapped: "Now using",
  addonSwappedFrom: "instead of",
  addonRemoved: "Removed",
  undo: "Undo",
  // Questions asked before adding.
  addonSetupTitle: "needs setting up first",
  addonSetupHint:
    "Open its setup page, choose your options, then paste the link it gives you here.",
  addonOpenSetup: "Open setup page",
  addonAddAnyway: "Add anyway",
  addonSimilarTitle: "is already in your list, with a different link",
  addonSimilarHint:
    "Updating keeps its place and your choices. Add a second copy only if you want both.",
  addonSimilarSetupHint:
    "This add-on asks to be set up. Make sure this is the link its setup page gave you.",
  addonUpdateExisting: "Update",
  addonAddSecond: "Add a second copy",
  cancel: "Cancel",
  // The list.
  addonOrderHint:
    "Add-ons nearer the top come first on the home screen, and their titles and descriptions are used first.",
  addonCheckAll: "Check all",
  addonCheck: "Check now",
  addonChecking: "Checking…",
  addonCheckOk: "Working",
  addonCheckFailed: "Not responding",
  addonOff: "Off",
  enableSource: "Turn on",
  disableSource: "Turn off",
  moveUp: "Move up",
  moveDown: "Move down",
  addonEdit: "Edit",
  addonDone: "Done",
  removeSource: "Remove",
  // The edit panel.
  addonUseFor: "Use it for",
  addonUseForHint: "Turn off anything you'd rather get from another add-on.",
  addonHomeRows: "Show on the home screen",
  addonName: "Name",
  addonNameSave: "Save name",
  addonNewLink: "New link",
  addonNewLinkHint:
    "Changed its options on its website? Paste the new link here. Its place and your choices are kept.",
  addonNewLinkSave: "Update link",
  addonUpdatingLink: "Updating…",
  addonVersion: "Version",
  addonFrom: "From",
  // What each protocol resource means to the user.
  addonResourceNames: {
    catalog: "Browse and search",
    meta: "Titles and descriptions",
    stream: "Playback",
    subtitles: "Subtitles",
  },
  // Content types; unknown ones are shown as the add-on names them.
  addonTypeNames: {
    movie: "Movies",
    series: "Series",
    tv: "Live TV",
    channel: "Channels",
  },
  back: "Back",

  // Search screen (§5). Title search over metadata providers (TMDB in v1);
  // results are metadata previews only — never streams (neutrality, §5.1).
  searchTitle: "Search",
  searchPlaceholder: "Search by title",
  searchButton: "Search",
  searching: "Searching…",
  searchEmpty: "No results.",
  searchError: "Could not search. Please try again.",
  // Search results come from two places: the user's own sources (addon
  // catalogs that support search) and the metadata provider (TMDB).
  searchFromSources: "From your add-ons",
  searchFromMetadata: "From TMDB",

  // Browsing the user's sources (ADR-0019): home rows and a full catalog view.
  // Row and catalog names are passthrough from the source the user added.
  seeAll: "See all",
  browseLoading: "Loading…",
  browseEmpty: "Nothing here.",
  browseAllWatchedSoFar: "You have watched everything loaded so far.",
  rowAllWatched: "Everything in this row was watched.",
  watchedTitleHidden: "watched title hidden",
  watchedTitlesHidden: "watched titles hidden",
  browseError: "Could not load this. Please try again.",
  browseNotFound: "This list is no longer available. Check your add-ons.",

  // Live TV / IPTV (§8, ADR-0006). "Channel"/"catalog" is internal vocabulary;
  // the presentation layer says "Live TV". Playlists are user-supplied M3U URLs
  // stored locally, never bundled (neutrality, §14.3). Error copy is generic —
  // the raw engine message goes to the debug channel, not the UI (ADR-0007).
  liveTv: "Live TV",
  moviesTitle: "Movies",
  seriesTitle: "Series",
  channelsTitle: "Live TV",
  channelsLoading: "Loading…",
  channelsEmpty: "Nothing here yet. Add an IPTV source to get started.",
  channelsError: "Could not load this. Please try again.",
  // Category drill-down (ADR-0006): a catalog's groups (M3U group-title / Xtream
  // categories) as a browsable list, so 10k+ channels stay navigable. "All" and
  // "Uncategorized" are synthetic buckets; group names themselves are passthrough.
  categoriesTitle: "Categories",
  categoryAll: "All",
  categoryUncategorized: "Uncategorized",
  categoryCount: "items",
  loadMore: "Load more",
  // Background refresh indicator (ADR-0006): shown while sources are fetched.
  // Phase copy is generic and neutral — no host/url/credential ever appears.
  iptvRefreshTitle: "Updating channels…",
  iptvRefreshDownload: "Downloading playlist…",
  iptvRefreshParse: "Organizing channels…",
  iptvRefreshCategories: "Loading categories…",
  iptvRefreshStreams: "Loading channels & movies…",
  iptvRefreshWaiting: "Preparing…",
  iptvTitle: "IPTV playlists",
  iptvUrlLabel: "M3U playlist URL",
  iptvAddButton: "Add playlist",
  iptvEmpty: "No IPTV playlists added",
  iptvAddError: "Could not add that playlist. Check the URL and try again.",
  // Xtream Codes account (§8): host + user + password, stored locally (§14.3).
  // Exposes live + VOD (movies/series) with richer metadata than a flat M3U.
  xtreamTitle: "Xtream accounts",
  xtreamHost: "Server URL",
  xtreamUsername: "Username",
  xtreamPassword: "Password",
  xtreamAddButton: "Add account",
  xtreamEmpty: "No Xtream accounts added",
  xtreamAddError:
    "Could not add that account. Check the details and try again.",
  removeAccount: "Remove",

  // Detail screen (§4.2 MetaDetail, ADR-0003). Presentation of metadata only —
  // never a stream source. Generic states; no title/id is ever hard-coded here.
  detailLoading: "Loading…",
  detailError: "Could not load details. Please try again.",
  detailEmpty: "No details found.",
  detailNoProviderHint:
    "Add a TMDB key in Settings for posters and descriptions.",
  castTitle: "Cast",
  genresTitle: "Genres",
  episodesTitle: "Episodes",
  seasonLabel: "Season",

  // Stream picker (§6.3) + playback (§7.1). "Stream" is internal vocabulary;
  // the presentation layer says "Sources" (§9.2). A chosen source is resolved
  // to a playable URL via debrid (ADR-0005/0013). Error copy stays generic —
  // the raw provider message never reaches the UI (ADR-0007).
  streamsTitle: "Sources",
  streamsLoading: "Finding sources…",
  streamsEmpty: "No sources found.",
  // Sources left out by the words in Settings (ADR-0030). The count goes first.
  streamsAllHidden: "Every source names a word you hide.",
  sourceHidden: "source hidden",
  sourcesHidden: "sources hidden",
  showHiddenSources: "Show",
  hideHiddenSources: "Hide",
  // Guessed from the formats a source names (ADR-0023), hence "may".
  sourceNoSound: "May have no sound on this device",
  sourceNoPicture: "May not play on this device",
  streamResolveError: "Could not play that source. Please try again.",
  streamNoDebridHint:
    "Choose a debrid service in Settings to play this source.",
  // Carrying on with the last episode's source (ADR-0031).
  sameSourceLoading: "Finding the same source…",
  sameSourceMissing:
    "The source you were watching doesn't have this episode. Choose another one.",
  sameSourceHidden:
    "The source you were watching names a word you hide. Hidden sources are shown below.",
  sameSourceFailed:
    "The source you were watching couldn't be opened. Choose another one.",
  sameSourcePicked: "Same source as the last episode",
  changeSource: "Change",
  play: "Play",
  pause: "Pause",
  playbackLoading: "Loading…",
  playbackError: "Could not play this source.",
  // Live playback (§8, ADR-0006): a channel has no fixed duration, so no
  // seek/resume; a transient stall shows "Reconnecting…" while hls.js recovers.
  live: "Live",
  reconnecting: "Reconnecting…",
  // Player controls (§7.1). Track names are passthrough from the file or the
  // subtitle source; "Off" and the control names are ours.
  seek: "Seek",
  mute: "Mute",
  unmute: "Unmute",
  volume: "Volume",
  fullscreen: "Full screen",
  exitFullscreen: "Exit full screen",
  pictureInPicture: "Picture-in-picture",
  exitPictureInPicture: "Exit picture-in-picture",
  cropPicture: "Crop to fill the screen",
  wholePicture: "Show the whole picture",
  cropOn: "Cropped",
  cropOff: "Whole picture",
  subtitles: "Subtitles",
  subtitlesOff: "Off",
  subtitleLoadError: "Could not load those subtitles.",
  audioTrack: "Audio",
  nextEpisode: "Next episode",
  // Counting down to it; the seconds follow.
  nextEpisodeIn: "Next episode in",
  // Parts of an episode (ADR-0032).
  skipIntro: "Skip intro",
  skipRecap: "Skip recap",
  // Player interaction (ADR-0022).
  skipBack: "Back 10 seconds",
  skipForward: "Forward 10 seconds",
  subtitlesAndAudio: "Subtitles and audio",
  subtitlesLoading: "Looking for subtitles…",
  subtitlesNone: "No subtitles found for this title.",
  subtitleVersion: "Version",
  subtitleTiming: "Timing",
  // How subtitles look (ADR-0033).
  subtitleLook: "Size, colour and position",
  subtitleLookParts: { size: "Size", colour: "Colour", position: "Position" },
  subtitleLookOptions: {
    size: {
      small: "Small",
      normal: "Normal",
      large: "Large",
      huge: "Very large",
    },
    colour: { white: "White", yellow: "Yellow", grey: "Grey" },
    position: { bottom: "Bottom", higher: "Higher", top: "Top" },
  },
  subtitlesEarlier: "Earlier",
  subtitlesLater: "Later",
  spaceKey: "Space",
  playbackSpeed: "Speed",
  playbackSpeedNormal: "Normal",
  resumedAt: "Resumed at",
  startOver: "Start over",
  watchAgain: "Watch again",
  soundOff: "Sound is off. Turn it on",
  tryAgain: "Try again",
  playbackSlow: "This source is slow to respond.",
  chooseAnotherSource: "Choose another source",
  // Handing a source to a player outside the browser (ADR-0029). VLC is named
  // as a player people know; it is not a content source.
  externalPlayer: "Open in another player",
  externalPlayerFileHint:
    "This downloads a small file. Open it to watch in VLC or your usual video player.",
  externalPlayerFile: "Download the file",
  externalPlayerChooserHint: "Pick a video app, such as VLC, to watch there.",
  externalPlayerChooser: "Choose an app",
  externalPlayerVlcHint: "This opens VLC, if it is installed.",
  externalPlayerVlc: "Open VLC",
  externalPlayerUntracked:
    "What you watch there isn't added to your history here.",
  copyLink: "Copy link",
  linkCopied: "Link copied.",
  linkNotCopied: "The link could not be copied. Select it here instead:",
  resumeEpisode: "Resume",
  // EPG now/next (§8.2, ADR-0015): current + next programme on a live channel
  // card. Guide data is user-source-supplied (XMLTV); a channel with no matched
  // programme simply shows nothing. Copy stays neutral and generic.
  epgNow: "Now",
  epgNext: "Next",
  epgNoInfo: "No programme info",

  // Settings screen. TMDB is a metadata provider (presentation data only,
  // §5.1) — naming it is neutrality-safe; it is not a content source. The key
  // is user-supplied and stored locally, never committed (§14.3).
  settings: "Settings",
  hideWatchedLabel: "Watched titles on Home and in catalogs",
  hideWatchedHint:
    "A show counts as watched once you have seen every episode that is out. Search, your library and your history always show everything.",
  hideWatchedOff: "Show",
  hideWatchedOn: "Hide",
  autoNextLabel: "At the end of an episode",
  autoNextHint:
    "The next one starts after 10 seconds, from the same source. This needs an add-on that says which sources belong together.",
  autoNextOn: "Play the next one",
  autoNextOff: "Wait for me",
  skipSegmentsLabel: "Skip intros and recaps",
  skipSegmentsHint:
    "Shows a Skip button, and offers the next episode as soon as the credits start. The times come from IntroDB, a community database, which is told which episode you are watching. Not every episode is in it.",
  skipSegmentsOn: "Show the button",
  skipSegmentsOff: "Off",
  // Source preferences (ADR-0030).
  qualityLabel: "Preferred quality",
  qualityHint:
    "Listed first when you choose a source. Lower ones come next, then higher ones. Sources that may not play here stay last.",
  qualityAny: "Best first",
  qualityNames: {
    2160: "4K",
    1080: "1080p",
    720: "720p",
    480: "480p",
  },
  hiddenWordsLabel: "Hide sources with these words",
  hiddenWordsHint:
    "Separate words with commas, for example: cam, 3d. Only whole words count. The list of sources says how many are hidden and can still show them.",
  hiddenWordsActive: "Words in use",
  hiddenWordsInactive: "No words set, so nothing is hidden",
  // Backup (ADR-0028).
  backupTitle: "Backup",
  backupHint:
    "Keep your add-ons, library, watch history and settings in a file, to move to another device or browser or to get them back later.",
  backupPrivate:
    "The file also holds your API keys and add-on links, which may contain account details. Keep it private.",
  backupSave: "Save a backup",
  backupSaved: "Backup created. Check your downloads.",
  backupTitleLeftOut: "title was left out because its record is damaged.",
  backupTitlesLeftOut:
    "titles were left out because their records are damaged.",
  backupRestore: "Restore from a file",
  backupRestoreTitle: "Restore this backup?",
  backupMadeOn: "Made on",
  backupRestoreWarning:
    "It replaces the add-ons, library, watch history and settings that are here now.",
  backupRestoreConfirm: "Replace and restore",
  backupRestored: "Backup restored.",
  backupNotMade: "The backup could not be made.",
  backupUnfinished:
    "Something went wrong while restoring. Reload the app and check what is there.",
  backupInvalid: "This file isn't a backup, or it is damaged.",
  backupTooNew:
    "This backup was made by a newer version of the app. Update the app first.",
  backupNotStored:
    "There was no room to restore this backup. Nothing was changed.",
  tmdbKeyLabel: "TMDB API key",
  tmdbKeyHint:
    "Optional. Enables richer metadata (posters, descriptions, episodes). Get a free key at themoviedb.org.",
  tmdbKeyActive: "Metadata provider active",
  tmdbKeyInactive: "No metadata provider configured",
  // Debrid services are stream resolvers, not content sources (ADR-0005/
  // 0018): they turn a source the user already added into a playable link.
  // Naming them is neutrality-safe. Keys are user-supplied and stored locally
  // (§14.3).
  debridTitle: "Debrid service",
  debridProviderNone: "None",
  debridProviderNames: {
    "real-debrid": "Real-Debrid",
    torbox: "TorBox",
  },
  debridTokenLabel: "API key",
  debridTokenHint:
    "Optional. Lets torrent sources play through your debrid account. Pick your service, paste its API key, and save.",
  debridTokenActive: "Debrid provider active",
  debridTokenInactive: "No debrid provider configured",
  save: "Save",
  clear: "Clear",
  saved: "Saved",

  // Mirrored in NOTICE, README, and the About screen (§14.3).
  disclaimer:
    "Shrimpler hosts, stores, and distributes no content. You are responsible for the legality of the sources you add.",
} as const;

export type LabelKey = keyof typeof labels;
