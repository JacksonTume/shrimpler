// SPDX-License-Identifier: AGPL-3.0-or-later
// Shared navigation types for the web shell's lightweight state-based routing
// (see App.tsx). Kept in its own module so screens and App can both import it
// without a circular dependency.
//
// Routes are a discriminated union so a screen can carry params (the detail
// screen needs a content id + type). App.tsx keeps this as the in-app source of
// truth and mirrors it to the URL hash via route-url.ts, so screens are
// deep-linkable and survive a reload without pulling in a router dependency.

import type { ContentId, MediaType, PlayableSource } from "@shrimpler/core";
import type { LibraryView } from "@shrimpler/shared-ui";

export type Route =
  | { screen: "home" }
  | { screen: "addons" }
  | { screen: "settings" }
  | { screen: "history" }
  // `view` holds the filters, so Back from a title restores them.
  | { screen: "library"; view?: LibraryView }
  // `query` restores the last search when coming Back from a result.
  | { screen: "search"; query?: string }
  // The category list for a catalog (drill-down step 1) — pick a group before
  // seeing items, so 10k+ channels stay navigable (ADR-0006).
  | {
      screen: "categories";
      catalogType: MediaType;
      catalogId: string;
      title: string;
    }
  // A browsable IPTV catalog (Live TV / Movies / Series) — carries the addon
  // catalog identity + a display title. When reached via a category, `genre` is
  // the selected group (undefined ⇒ All, "" ⇒ uncategorized) and `total` its
  // item count (lets paging know when to stop).
  | {
      screen: "catalog";
      catalogType: MediaType;
      catalogId: string;
      title: string;
      genre?: string;
      total?: number;
    }
  // `back` is where the detail screen's Back goes (default Home), e.g. the
  // search results it was opened from. `autoPlay` opens the source picker for
  // that id (the movie, or an episode) once — used by continue-watching resume
  // and "Next episode". `follow` is the source to carry on with, so that the
  // picker needn't be shown (ADR-0031). None of these are kept in the URL.
  | {
      screen: "detail";
      id: ContentId;
      type: MediaType;
      back?: Route;
      autoPlay?: ContentId;
      follow?: PlayableSource;
    }
  // One addon's catalog (ADR-0019), addressed by the addon's manifest URL so
  // same-named catalogs from different addons stay apart. `genre` filters.
  | {
      screen: "browse";
      manifestUrl: string;
      catalogType: MediaType;
      catalogId: string;
      genre?: string;
    }
  // Playback carries an already-resolved source (with a playable url), the
  // content identity it belongs to (for continue-watching progress + resume),
  // an optional display snapshot, and the route to return to on Back.
  | {
      screen: "player";
      source: PlayableSource;
      contentId: ContentId;
      type: MediaType;
      title?: string;
      /** The movie or show itself, as opened on the detail screen. */
      titleId?: ContentId;
      titleName?: string;
      poster?: string;
      back: Route;
      /** The app picked the source: the one the last episode played from. */
      isSameSource?: boolean;
      /** Where "Next episode" goes (a detail route with autoPlay), if any. */
      next?: Route;
    };

export type ScreenName = Route["screen"];

export interface NavigateOptions {
  /** Replace the current history entry instead of pushing a new one. */
  replace?: boolean;
}

export interface NavigationProps {
  onNavigate: (route: Route, options?: NavigateOptions) => void;
}
