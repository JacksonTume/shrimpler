# ADR-0032 — Skipping intros and recaps with times from IntroDB

- Status: Accepted
- Date: 2026-12-23
- Extends: [ADR-0022](ADR-0022-player-interaction-model.md)

## Context

To offer "Skip intro", the player has to know where the intro is. The add-on
protocol has no field for it, browsers don't expose a file's chapters, and
finding it by comparing the sound of episodes needs the whole files. Community
databases have the times, looked up by title, season and episode.

| Service    | Reading       | Terms                                                   |
| ---------- | ------------- | ------------------------------------------------------- |
| IntroDB    | No key        | Media players allowed, also commercial. Data under ODbL |
| TheIntroDB | Not confirmed | The data isn't open, according to its maintainer        |
| SkipDB     | Not confirmed | Data under ODbL with a reciprocity clause               |

## Decision

1. **Use IntroDB** (`introdb.app`), in core, behind `core.segments`, so another
   service can take its place. It has times only, no content or links to any, so it
   is as neutral as TMDB (ADR-0007).
2. **Off until the user turns it on.** It tells an outside service which episode is
   being watched, and the app does that nowhere else without a key or an add-on
   the user entered. The setting names the service.
3. **A button, never a skip by itself.** Times are made by people for one release
   and can be off for another. The button shows for the first seconds of an intro
   or recap and after that along with the controls. `S` does the same.
4. **"Next episode" is offered from the start of the credits** when that is known,
   instead of the last 90 seconds. Credits in the first half of the file,
   and an intro or recap that ends past its end, are
   ignored.
5. **Episodes only**, looked up by IMDb id. Found times are kept for 30 days, "not
   known" for half a day, and failures not at all. A failure is not shown.

## Consequences

- Shows without an IMDb id, and specials, have no button.
- **Unconfirmed:** whether the service allows calls from a browser (CORS). If it
  doesn't, nothing is shown on web, and it needs a proxy or another service.
- The app only reads. Sending times in would need a key per user.
