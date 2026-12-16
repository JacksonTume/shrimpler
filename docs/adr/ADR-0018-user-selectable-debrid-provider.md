# ADR-0018 — The debrid provider is a user setting; TorBox joins Real-Debrid

- Status: Accepted
- Date: 2026-12-16
- Supersedes in part: [ADR-0013](ADR-0013-debrid-resolver-real-debrid.md) (its
  choice of Real-Debrid as _the_ provider and its single-token setting). The
  rest of ADR-0013 stands: the resolve contract, the bounded poll, best-effort
  cache checks, and the tmdb→imdb pivot for streams.

## Context

ADR-0013 picked Real-Debrid as the v1 debrid service and stored one bare token
(`settings:realDebridToken`). That fit a single user with a Real-Debrid account.
It doesn't fit end users: we can't know which debrid service someone pays for,
and the project owner has since moved to TorBox. The `DebridProvider` seam from
ADR-0005 was already generic, so only the setting and the wiring assumed one
service.

## Decision

1. **The user picks the service.** Settings offers None, Real-Debrid or TorBox,
   with one API-key field. "None" is a real choice: many addons already return
   direct links, which play without debrid.
2. **One provider-neutral setting.** `settings:debrid` stores
   `{ provider, token }`. `core/src/debrid/settings.ts` owns the list of
   provider ids, reading and writing the setting, and building the matching
   `DebridProvider`. Both shells' composition roots and the shared-ui
   `useDebridSettings` hook go through it, so adding a service touches core
   and its label only.
3. **Migration.** On first read, a legacy `settings:realDebridToken` becomes
   `{ provider: "real-debrid", token }` and the old key is removed. The web
   dev fallback reads `VITE_DEBRID_PROVIDER` + `VITE_DEBRID_TOKEN`, then the
   older `VITE_REALDEBRID_TOKEN`; env values are never persisted.
4. **TorBox provider** (`core/src/debrid/torbox.ts`), same contract as RD:
   `createtorrent` (form-encoded magnet, Bearer key) → a bounded poll of
   `myitem` until `download_finished` with files → `requestdl` for one file
   (largest video, or `fileIdx`). `requestdl` takes the key as a `token` query
   parameter, which is TorBox's documented auth for that endpoint.
   `checkCached` calls `checkcached` in batches of 100 and is best-effort. A
   bare hoster URL (no torrent) returns null: TorBox resolves torrents here,
   and `StreamService` already plays plain direct URLs as they are.

## Consequences

- A user can switch services without losing anything else; a rebuild of the
  core applies the change, as with the TMDB key.
- Browser use depends on each service's CORS policy. Real-Debrid's API is
  callable from the web shell today; TorBox's needs confirming on a real build
  (roadmap step 5). If it isn't, the web shell needs a proxy for that host,
  which is a shell concern (ADR-0001), not a core change.
- The `requestdl` URL carries the user's key in its query string. It is only
  sent to TorBox and never logged or stored by us; the resolved CDN link is
  what the player receives.

## Alternatives considered

- **Several services at once** (try each in turn). Rejected for now: most users
  have one, and it complicates ranking and error copy. The setting shape can
  grow into a list later.
- **Per-addon debrid config** (let addons that take a debrid key do it).
  Already works with "None", but leaves torrent-only addons unplayable, so a
  built-in resolver stays.
