# ADR-0025 — Library: one list of saved titles

- Status: Accepted
- Date: 2026-12-23
- Extends: [ADR-0014](ADR-0014-continue-watching-library.md) and
  [ADR-0024](ADR-0024-watch-history.md)

## Context

Continue watching and the watch history fill themselves from what was played.
There was no way to keep a title on purpose: to watch later, or to find again.
The parity plan asks for a library and a watchlist.

## Decision

1. **One list, one button.** A title is in the library or not. The watchlist is
   the library's "To watch" filter: saved, and nothing of it started. Two lists
   would mean two buttons, and moving titles by hand once they are watched.
2. **Saving is always by hand.** Playing something does not add it; that is what
   continue watching and the history are for. Taking a title out leaves its
   watch state alone.
3. **One record per title** under `library/saved/<type>/<titleId>`: a name, poster
   and year snapshot, and when it was first added. Progress and watched counts
   are joined in when the list is read, never copied.
4. **Filed under one id**, as in ADR-0024. A title is stored under the id at
   hand first and moved once the ids are matched, so it is in the library at
   once even when that lookup is slow.
5. **A title in progress opens by the id it was played under**, because its resume
   point belongs to that id.
6. **"Started or watched" is one filter.** Whether a whole show is watched isn't
   stored (ADR-0024), so shows can't be split into "in progress" and "watched"
   without loading every episode list.
7. **The filters are in the address** (`#/library/<type>/<status>/<query>`), so
   coming back from a title restores them. The sort order is a preference and is
   stored.

## Consequences

- The snapshot isn't refreshed: a changed poster shows after removing and adding
  the title again.
- A title saved while its ids couldn't be matched stays under the id it was
  opened with, and can appear twice, until the library is opened with the lookup
  working again: that moves it, and any watch history stored the same way.
- Showing the library, or whether a title is saved, waits up to a second for ids
  to be matched. Past that the list lacks progress made under a title's other id,
  and a title saved under its other id looks unsaved; saving it again is harmless.
- Live channels can't be saved.
- The RN shell has no library screen yet; the shared code is ready for it.
