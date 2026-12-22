# ADR-0022 — Player interaction model

- Status: Accepted
- Date: 2026-12-22
- Supersedes: point 4 (controls) of
  [ADR-0020](ADR-0020-web-subtitles-and-player-controls.md). Its subtitle
  rendering, audio track and next-episode-through-the-picker decisions stand.
- Leaves unchanged: [ADR-0008](ADR-0008-player-adapter-contract.md) (the
  `PlayerAdapter` contract), [ADR-0010](ADR-0010-spatial-navigation-engine.md)

## Context

The first web player was a video with a row of controls beneath it. In a 16:9
window the picture took the full height and pushed the controls off the bottom
of the screen. They never hid, clicking the picture did nothing, arrow keys moved
between buttons instead of seeking, a stall showed nothing, a failed source was
a dead end, and subtitles were one flat list of every file found.

The player has to behave the same way with a mouse, a finger, a keyboard and a
TV remote, and on every shell.

## Decision

1. **The picture is the player.** It fills the window. Controls float over it,
   appear on any input, and leave after 3.5 idle seconds, but only while the
   video plays and nothing (pause, a menu, a drag, an error) needs them.
2. **Focus rests on the timeline.** There, Left/Right skip 10 s and Enter plays
   or pauses. Focus returns there whenever the controls leave, so those keys mean
   the same thing whether or not anything is on screen. Down goes to the buttons,
   Up to notes and Back. With the controls hidden, the first Up/Down only shows
   them.
3. **Seeking shows the destination first.** Skips add up and the player seeks
   once, when they stop; holding the key goes faster. A drag previews and seeks on
   release. Over a network each seek is a new request and a rebuffer.
4. **The picture is a control.** Mouse: click plays or pauses, double-click is
   full screen. Touch: a tap shows or hides the controls, a double-tap on a side
   skips, and large centre buttons replace the small ones.
5. **Subtitles are chosen by language**, then by version if there are several
   files. The language is remembered and comes on by itself next time; Off is
   remembered too. Addon files can be shifted in 0.5 s steps.
6. **No dead ends.** A failure offers "Try again" (from the same position) and
   "Choose another source"; a stall over 12 s offers the latter. The end offers the
   next episode or a replay. A resume says so and offers "Start over". Sound
   muted by the browser's autoplay policy offers to come back on.
7. **Full screen belongs to the page**, not the player element, so it survives
   the source picker on the way to the next episode.
8. **The rules are shared, the drawing is not.** `shared-ui/src/player` holds
   controls visibility, seeking, subtitle grouping and time formatting. Shells
   bring input events and layout (ADR-0016).

## Consequences

- Every icon button shows its name on hover or focus; none relies on the icon
  alone.
- Arrow keys do not change the volume, unlike some desktop players: Up/Down are
  needed to reach the buttons with a remote. `-` and `+` do it.
- Subtitles are lifted above the bar with a WebKit/Chromium pseudo-element. In
  Firefox the bar can cover them while it is showing.
- Subtitle tracks inside the media file can't be re-timed, because their cues
  arrive as they play.

## Alternatives considered

- **Arrows seek only while the controls are hidden.** Fewer presses to reach a
  button, but the same key then does two things depending on a timer.
- **Start the next episode automatically.** We don't pick sources for the user
  (ADR-0020), so there is nothing to start.
