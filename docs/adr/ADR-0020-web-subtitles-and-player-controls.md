# ADR-0020 — Web subtitles as native WebVTT tracks; player controls

- Status: Accepted; point 4 (controls) superseded by
  [ADR-0022](ADR-0022-player-interaction-model.md), and "we don't auto-pick a
  stream" in point 5 by [ADR-0031](ADR-0031-carry-on-with-the-same-source.md)
- Date: 2026-12-16
- Settles: spec §13.5 (subtitle rendering on web-native players)
- Leaves unchanged: [ADR-0008](ADR-0008-player-adapter-contract.md) (the
  `PlayerAdapter` contract)

## Context

The web player had play/pause and seek only. Addon subtitles (the Stremio
`subtitles` resource, and `PlayableSource.subtitles`) were fetched by the engine
but never shown, and §13.5 left the rendering strategy open. Addons mostly serve
SubRip (`.srt`); `<track>` reads WebVTT only. A typical subtitles addon returns
dozens of files per title.

## Decision

1. **Render subtitles as native WebVTT text tracks.** Core gains a pure
   `srtToVtt` (WebVTT passes through). The web adapter lists addon files at
   once but fetches one **only when the user picks it**, converts it, and
   attaches it as a `<track>` from a blob URL. A failed fetch (often CORS) is a
   non-fatal `SUBTITLE_LOAD` error, shown as a notice, and can be retried.
2. **No contract change.** `PlayerAdapter` already has `selectSubtitle` and
   `subtitleTracks`. Offering extra files is a method on the concrete web
   adapter (`addExternalSubtitles`), which the web playback screen already
   owns. `load()` also offers a source's own `subtitles`.
3. **Audio tracks via `AudioTrackList`** where the browser has it (Safari;
   Chromium behind a flag). Elsewhere the list is empty and the picker hides;
   `selectAudioTrack` stays a legal no-op.
4. **Controls:** volume and mute (remembered in local storage, and following
   the muted-autoplay fallback so the user can unmute), full screen on the
   player root, subtitle and audio menus, and "Next episode" in the last 90
   seconds of an episode or at its end. Keyboard: Space/K, M, F. Arrows and
   Enter stay with spatial navigation (ADR-0010).
5. **Resume and next episode go through the detail screen**, which opens the
   source picker for a given id (`autoPlay`). The user still picks the source
   (and debrid resolves it); we don't auto-pick a stream.

## Consequences

- Styling follows the browser's native cue rendering (`::cue` can restyle it
  later). ASS/SSA features beyond plain text are lost in conversion.
- Subtitle hosts without CORS headers can't be fetched from the browser; the
  user sees a notice. A shell-side proxy could fix that later.
- Multi-audio MKV files in Chromium still expose one audio track. That is a
  browser limitation; a native player path (Phase 3) is the real fix.

## Alternatives considered

- **Custom cue renderer** (parse and draw cues ourselves). More control over
  styling, but more code and worse accessibility than native tracks.
- **Fetch every subtitle file up front.** Rejected: dozens of requests per
  title for files most users never pick.
