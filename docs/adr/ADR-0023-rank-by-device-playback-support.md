# ADR-0023 — Rank sources by what the device can play

- Status: Accepted
- Date: 2026-12-23
- Extends: [ADR-0004](ADR-0004-stream-ranking-policy.md) (its order still
  applies within each group) and the `PlayableSource` contract
  ([ADR-0008](ADR-0008-player-adapter-contract.md)) with one optional field

## Context

A browser plays far fewer formats than a native player. DTS and TrueHD have no
support, AC3 and E-AC3 are missing from Chrome and Firefox, and HEVC depends on
the device. The usual result is a picture with no sound. ADR-0004 ranks by
resolution first, so the top source is often one of these.

The addon protocol doesn't declare codecs. They appear only in free text: the
stream's name, its description, or `behaviorHints.filename`.

## Decision

1. **Read codecs from the text.** `findPlaybackIssue` in `core/ranking` flags a
   source only when it names video or audio formats and the device supports none
   of them. No named format means no flag.
2. **The shell says what it supports**, through an optional `canPlayCodec` in
   `CoreDependencies`. The web shell asks `canPlayType`. The RN shell passes
   nothing, so nothing changes there.
3. **Flagged sources go last**, then ADR-0004's order applies within each group.
   A 720p source with sound beats a 2160p one without.
4. **Flagged sources stay in the list** with a "may" warning, because the text
   can be wrong.
5. **Containers are not checked.** Browsers under-report MKV support.
6. `PlayableSource.behaviorHints` gains an optional `filename`. `title` now holds
   the stream's name on the first line and its details on the lines after.

## Consequences

- A source that names no format can still turn out silent.
- A file with several audio tracks isn't flagged if one is supported, even
  though the browser may start on another.

## Alternatives considered

- **Hide flagged sources.** Rejected: a wrong guess would remove a working one.
- **Probe each file before listing it.** Accurate, but it means a debrid
  resolve and a download for every candidate.
