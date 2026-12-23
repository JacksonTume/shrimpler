# ADR-0027 — Hiding watched titles

- Status: Accepted
- Date: 2026-12-23
- Extends: [ADR-0024](ADR-0024-watch-history.md) and
  [ADR-0019](ADR-0019-discovery-through-addon-catalogs.md)

## Context

Add-on catalogs keep offering what was already watched. The watch history knows
which movies and episodes were finished, but not whether a whole show was.

## Decision

1. **One setting, off by default**, stored on the device. It applies where the
   app offers things to watch: the home rows and an add-on's catalog. Search, the
   library and the history always show everything, because there people look for
   something they know.
2. **A movie is hidden once watched. A show is hidden once every episode that is
   out was watched**, not counting specials, so it comes back when a new one is
   out. A show in progress stays.
3. **Worked out when a list is shown, not stored.** Only shows with something in
   the history need their episode list, which is cached for 12 hours.
4. **A list waits at most a second** for those. A show that can't be checked in
   time is shown.
5. **Ids are matched only from what is known.** An add-on that lists `tmdb:` ids
   would otherwise need a request per title.
6. **Nothing disappears silently.** A catalog says how many titles are hidden,
   and a home row in which everything was watched stays, and says so.

## Consequences

- A title watched under one id shows up in a catalog that lists its other id until
  it was opened from there once.
- A show can take up to 12 hours to come back after a new episode is out, if the
  add-on added the episode to its list only then.
- An announced episode without a release date counts as out, so it keeps a show
  visible that is otherwise finished.
- The RN shell has no catalogs yet, so it has no such setting either.
