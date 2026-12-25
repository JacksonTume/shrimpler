# Architecture Decision Records

Index per spec §12. Each ADR records a decision that is expensive to reverse;
propose changes to one by opening a new superseding ADR, not by editing.

| ADR                                                       | Title                                                                |
| --------------------------------------------------------- | -------------------------------------------------------------------- |
| [ADR-0001](ADR-0001-pure-ts-core-two-shells.md)           | Pure-TS core + two shells; core purity invariant                     |
| [ADR-0002](ADR-0002-stremio-protocol-imdb-ids.md)         | Adopt Stremio addon protocol + IMDb `tt…` ID convention unchanged    |
| [ADR-0003](ADR-0003-metadata-precedence.md)               | Metadata precedence: addon-meta-first, provider (TMDB) fallback      |
| [ADR-0004](ADR-0004-stream-ranking-policy.md)             | Stream ranking policy                                                |
| [ADR-0005](ADR-0005-debrid-first.md)                      | Debrid-first; torrent engine deferred behind resolver seam           |
| [ADR-0006](ADR-0006-iptv-internal-addon.md)               | IPTV modeled as an internal addon                                    |
| [ADR-0007](ADR-0007-neutrality.md)                        | Neutrality: empty-by-default, add-by-URL only, labels module         |
| [ADR-0008](ADR-0008-player-adapter-contract.md)           | `PlayerAdapter` single contract spanning VOD / live / torrent-later  |
| [ADR-0009](ADR-0009-agpl-license.md)                      | License: AGPL-3.0-or-later; name held separately                     |
| [ADR-0010](ADR-0010-spatial-navigation-engine.md)         | Web-shell spatial navigation: Norigin engine behind a local seam     |
| [ADR-0011](ADR-0011-viewmodel-state-contract.md)          | View-model/state contract: plain React state via shared-ui hooks     |
| [ADR-0012](ADR-0012-title-search-provider-native-ids.md)  | Title search + provider-native metadata ids (extends ADR-0003)       |
| [ADR-0013](ADR-0013-debrid-resolver-real-debrid.md)       | Debrid resolver: Real-Debrid (v1); streams pivot to IMDb ids         |
| [ADR-0014](ADR-0014-continue-watching-library.md)         | Continue-watching library: data model, keys, throttle, eviction      |
| [ADR-0015](ADR-0015-epg-streaming-xmltv.md)               | EPG pipeline: streaming XMLTV parse, tvg-id matching, snapshot cache |
| [ADR-0016](ADR-0016-reef-ui-kit-shared-tokens.md)         | Reef: in-house UI kit per shell, design tokens shared via shared-ui  |
| [ADR-0017](ADR-0017-rn-shell-mobile-first.md)             | RN shell is mobile-first (Expo); TV moves to Phase 3                 |
| [ADR-0018](ADR-0018-user-selectable-debrid-provider.md)   | Debrid provider is a user setting; TorBox joins Real-Debrid          |
| [ADR-0019](ADR-0019-discovery-through-addon-catalogs.md)  | Discovery through the user's addon catalogs: board, browse, search   |
| [ADR-0020](ADR-0020-web-subtitles-and-player-controls.md) | Web subtitles as native WebVTT tracks; player controls               |
| [ADR-0021](ADR-0021-addon-management.md)                  | Add-on management: loose links, per-user settings, plain words       |
| [ADR-0022](ADR-0022-player-interaction-model.md)          | Player interaction model: one behaviour across mouse, touch, remote  |
| [ADR-0023](ADR-0023-rank-by-device-playback-support.md)   | Rank sources by what the device can play (extends ADR-0004)          |
| [ADR-0024](ADR-0024-watch-history.md)                     | Watch history: finished and hand-marked titles, one record per title |
| [ADR-0025](ADR-0025-library-saved-titles.md)              | Library: one list of saved titles; the watchlist is a filter of it   |
| [ADR-0026](ADR-0026-continue-watching-next-episode.md)    | Continue watching moves on to the next episode                       |
| [ADR-0027](ADR-0027-hide-watched-titles.md)               | Hiding watched titles in home rows and catalogs                      |
| [ADR-0028](ADR-0028-backup-to-a-file.md)                  | Backup and restore to a file the user keeps                          |
| [ADR-0029](ADR-0029-open-in-another-player.md)            | Opening a source in another player from the web                      |
| [ADR-0030](ADR-0030-source-preferences.md)                | Source preferences: a quality to list first, and words that hide     |
| [ADR-0031](ADR-0031-carry-on-with-the-same-source.md)     | The next episode carries on with the same source                     |
| [ADR-0032](ADR-0032-skip-intros-with-introdb.md)          | Skipping intros and recaps with times from IntroDB                   |
| [ADR-0033](ADR-0033-subtitle-look-and-languages.md)       | How subtitles look, second-choice languages, forced subtitles        |
| [ADR-0034](ADR-0034-subtitles-for-the-file.md)            | Asking for subtitles that match the file, not syncing by sound       |
| [ADR-0035](ADR-0035-relay-for-introdb.md)                 | A relay for IntroDB on the web                                       |
