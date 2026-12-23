# ADR-0026 — Continue watching moves on to the next episode

- Status: Accepted
- Date: 2026-12-23
- Extends: [ADR-0014](ADR-0014-continue-watching-library.md) and
  [ADR-0024](ADR-0024-watch-history.md)

## Context

Finishing an episode took the show out of continue watching, so the row lost a
show exactly when its next episode was wanted.

## Decision

1. **Finishing an episode lists the next one** in the show's place, marked "Up
   next": the first later episode that isn't watched. It is an ordinary
   continue-watching entry with position 0, written when the episode is finished,
   so showing the row needs no lookups.
2. **Specials stay apart.** A season doesn't go on to season 0, nor season 0 to
   the first season.
3. **An episode that isn't out yet waits.** It is stored with its release date
   and listed from that day, on top.
4. **Marking by hand moves a listed show on, but never adds one.** Otherwise
   filling in what was watched years ago would fill the row.
5. **Removing it keeps it away** until another episode is finished.
6. **The latest change wins.** Finding the episode list may use the network; if
   the show was played or removed meanwhile, the result is dropped.

## Consequences

- When the episode list can't be loaded, the show leaves the row, as before.
- An episode announced after the last known one was finished isn't picked up:
  the row doesn't check for new episodes. That belongs to new-episode markers.
- Going back to an old episode of a show that was watched to the end lists
  nothing next, because nothing after it is unwatched.
- An episode without a release date counts as out (as in ADR-0024).
- Undoing a mark doesn't undo the move: the row stays on the later episode, or
  without the show if there was none.
- Finishing the last special takes the show out of the row, even with regular
  episodes left.
- The "Up next" label is on web only; the RN shell shows the entry without a
  progress bar.
- The source is still picked by hand; reusing the last one is a later step.
