# ADR-0024 — Watch history

- Status: Accepted
- Date: 2026-12-23
- Supersedes: the completion rule of
  [ADR-0014](ADR-0014-continue-watching-library.md) (a finished title was
  deleted and left no trace). Its continue-watching model and thresholds stand.

## Context

Finishing something only removed it from continue watching, so the app could not
say what had been watched. The library, hiding watched titles, moving on to the
next episode and new-episode markers all need that.

## Decision

1. **Finishing records a watch.** At 95% (ADR-0014's threshold) the movie or
   episode goes into the history as well as leaving continue watching. Starting
   it again does not remove the mark. Pressing the "Next episode" offered in the
   last 90 seconds counts as finishing: in a short episode it appears before 95%.
2. **People can mark by hand**: a movie, an episode, or a season. Marking a
   season skips episodes that aren't out yet and keeps the dates of those
   already watched. Marking something as watched also takes it out of continue
   watching.
3. **One record per title** under `library/watched/<type>/<titleId>`: a name and poster
   snapshot, and the time each movie or episode id was last watched. No separate
   log of every viewing.
4. **One title, one record.** TMDB search opens `tmdb:` ids and addons use IMDb
   ids. The history is filed under the IMDb id where there is one, and ids are
   translated back for the caller. The mapping is cached. If it can't be looked
   up, the mark is kept under the id at hand and joined up on the next change.
5. **Callers name the title.** `ProgressInput.titleId` is the id the detail
   screen was opened with. Guessing the show from the episode id is wrong for
   `kitsu:<show>:<episode>`, where every show folded into one entry. This applies
   to continue watching too.
6. **Changes run one at a time**, and reads wait for them, because each is a read
   followed by a write.

## Consequences

- Titles finished before this change are not in the history: they were deleted.
- "Is this whole show watched" isn't stored. It depends on the episode list,
  which grows, so whoever asks has to compare.
- Continue watching still files a title under the id it was opened with, so one
  title opened both ways can appear there twice, as before.
- The RN shell records finished titles through the shared code but has no screens
  for them yet, and doesn't pass `titleId`.
