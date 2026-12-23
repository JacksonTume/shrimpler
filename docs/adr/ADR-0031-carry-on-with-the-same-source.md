# ADR-0031 — The next episode carries on with the same source

- Status: Accepted
- Date: 2026-12-23
- Supersedes: "we don't auto-pick a stream" in point 5 of
  [ADR-0020](ADR-0020-web-subtitles-and-player-controls.md), and with it the reason
  [ADR-0022](ADR-0022-player-interaction-model.md) gave for not starting the next
  episode. The rest of both stands.

## Context

Watching a season meant choosing a source for every episode, usually the same
release each time. The add-on protocol has a hint for this: sources of different
episodes with the same `behaviorHints.bingeGroup` belong together.

## Decision

1. **The app picks a source only to carry on with one the user picked.** The first
   episode is always their choice. After that, "Next episode" plays the source
   from the same add-on with the same `bingeGroup`. If several have it, the
   ranking decides.
2. **Nothing else counts as the same source.** A similar name or quality is a guess,
   and a wrong guess costs more than a choice from the list.
3. **When it isn't there, or can't be opened, the list opens** and says which of
   the two happened. A hidden source (ADR-0030) isn't
   played either: the list shows it and says that it is hidden.
4. **At the end of an episode the next one starts after 10 seconds**, with a Cancel
   button. It is on by default and a setting turns it off. It only happens when
   there is a `bingeGroup` to carry on with and the next episode is out, and not
   after a clip under a minute, which stands in for an episode that is still being
   fetched.
5. **The app says what it did.** The player names the source and why it was picked,
   with a Change button. A button to choose another source is always there and
   keeps the position.
6. **The way there is unchanged**: through the detail screen, which now gets the
   last source along with the episode.

## Consequences

- Add-ons that send no `bingeGroup` work as before.
- The choice lasts as long as the app is open on it. Resuming from the home
  screen asks for a source again.
- Nothing stops the episodes when someone has fallen asleep.

## Alternatives considered

- **Always play the top-ranked source.** It would switch release, language or sound
  between episodes.
