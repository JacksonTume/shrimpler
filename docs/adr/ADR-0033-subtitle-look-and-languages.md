# ADR-0033 — How subtitles look, and in which language

- Status: Accepted
- Date: 2026-12-23
- Extends: [ADR-0020](ADR-0020-web-subtitles-and-player-controls.md) and point 5 of
  [ADR-0022](ADR-0022-player-interaction-model.md)

## Context

Subtitles were drawn as the browser likes, which is small on a large screen. One
language was remembered, so a title without subtitles in it started with none,
and the language of the sound wasn't remembered at all.

## Decision

1. **Size, colour and position are set in the player**, from the subtitle menu, so
   the effect is on screen while choosing. They are remembered on the device.
2. **Still native text tracks.** Size and colour use `::cue`. Position sets the
   cues' `line`, unless the file already places a cue, for example next to a sign.
3. **The last two languages picked are the first and second choice**, for subtitles
   and for sound alike. There is nothing to set up. The second one is used only
   once the file and the add-ons are known to have nothing in the first. Turning
   subtitles off and on again doesn't change the order, and a sound track that
   names no language isn't remembered.
4. **Forced subtitles show by themselves when subtitles are off**, in the language
   of the sound. They are what is needed to follow a scene in another language,
   so they aren't in the menu.

## Consequences

- Subtitles inside the media file keep their position: their cues arrive while it
  plays. So do cues that an add-on file places itself. With "Top", those at the
  bottom are behind the controls while these show.
- Only Safari tells which tracks are forced. The add-on protocol has no field for
  it, so elsewhere nothing changes.
- Picking a language once, to try it, makes it the first choice, as before.

## Alternatives considered

- **Language settings with a first and a second choice.** Clearer to find, but it is
  one more thing to set up for what the picks already say.
- **Drawing the cues ourselves.** Rejected in ADR-0020, for the same reasons.
