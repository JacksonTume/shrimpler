# ADR-0030 — Source preferences

- Status: Accepted
- Date: 2026-12-23
- Extends: [ADR-0004](ADR-0004-stream-ranking-policy.md) and
  [ADR-0023](ADR-0023-rank-by-device-playback-support.md)

## Context

Add-ons return long lists, and the best resolution always came first. That is the
wrong source on a slow connection or a small screen, and the lists hold releases
that some people never want, such as recordings from a cinema.

## Decision

1. **A preferred quality, "best first" by default.** That resolution is listed
   first, then lower ones, then higher ones, because a lower one asks less of the
   connection and the device. Sources that name no quality stay last. What the
   device can't play still goes after everything else (ADR-0023).
2. **Words that hide a source.** They are looked for in its name, details and file
   name, as whole words, so "cam" doesn't hide "Camelot". Dots, dashes and
   underscores count as spaces.
3. **Nothing disappears silently.** The list says how many sources are hidden and
   can show them.
4. **Core reads the preferences each time it lists sources**, so a change needs no
   rebuild. `getRankedStreams` returns the hidden sources apart from the rest.
5. **Live channels are left alone.** The words are about releases.

## Consequences

- The text is written by the add-on, so a source that doesn't name a word it
  should is still shown.
- The preferences are stored under `settings:`, so a backup has them.
- The RN shell has no screen for them yet, and shows no count.

## Alternatives considered

- **A list of formats to tick** (HDR, remux, 3D and so on). Easier to start with,
  but the names differ per add-on and the list would never be complete.
- **Show only the preferred quality.** That can leave nothing to play.
