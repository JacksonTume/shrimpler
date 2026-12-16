# ADR-0019 — Discovery through the user's addon catalogs

- Status: Accepted
- Date: 2026-12-16
- Extends: [ADR-0003](ADR-0003-metadata-precedence.md),
  [ADR-0012](ADR-0012-title-search-provider-native-ids.md)

## Context

Until now the only way to find VOD content was TMDB title search (ADR-0012).
Without a TMDB key the app had no way in at all, even with addons installed
whose manifests declare catalogs (and often catalog search). The home screen had
no addon rows, and the catalog screens were IPTV-only. Stremio-protocol addons
already describe what they can list: `catalogs[]` with `extra` entries for
`search`, `genre` and `skip`.

## Decision

1. **A core `DiscoveryService`** (`core/src/discovery`, `core.discovery`) over
   the enabled HTTP addons (`addons.list()`; internal IPTV catalogs keep their
   own screens):
   - **Board:** catalogs with no required extras become home rows, one per
     catalog, in install order then manifest order. Failed or empty rows are
     dropped so one broken addon can't blank the home screen.
   - **Browse:** one catalog, paged by `skip` (the count already shown) and
     filtered by the addon's advertised `genre` options.
   - **Search:** every catalog that declares a `search` extra is queried in
     parallel; results are merged and de-duplicated by id.
2. **Per addon, never merged across addons.** Catalog ids such as `top` collide
   between addons, so a catalog is addressed by manifest URL + type + id. The
   engine gains `getCatalogFrom(manifestUrl, …)` for this; the existing merged
   `getCatalog` stays for IPTV.
3. **Search keeps two lists.** `useSearch` runs TMDB and addon search together.
   Addon results carry addon ids (usually IMDb `tt…`, directly streamable) and
   TMDB results carry `tmdb:` ids, so they can't be de-duplicated against each
   other. The UI shows addon results first and adds group headings only when
   both have results. Either side failing still shows the other.
4. **Names are passthrough.** Row titles, addon names and genres come from the
   manifest the user installed. That is user data, not copy we ship, so it
   doesn't go through the labels module (ADR-0007); the surrounding chrome does.

## Consequences

- The app is usable with addons alone; TMDB becomes an enhancement.
- Opening the home screen fetches one page per board catalog. With many addons
  this is many requests; the engine's per-request timeout bounds it, and caching
  can be added in the service later without changing its interface.
- Browse routes put the manifest URL in the URL hash. That is the user's own
  data in their own address bar; nothing is bundled or committed.

## Alternatives considered

- **Merge same-id catalogs across addons** (as `getCatalog` does). Rejected:
  unrelated catalogs that share an id would be mixed into one row.
- **Merge addon and TMDB search results into one list.** Rejected for now: no
  shared id to de-duplicate on, so the same title would appear twice.
