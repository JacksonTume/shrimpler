# ADR-0034 — Subtitles that match the file, before syncing by sound

- Status: Accepted
- Date: 2026-12-23
- Extends: [ADR-0020](ADR-0020-web-subtitles-and-player-controls.md)

## Context

Subtitles are out of step when they were made for another release. The usual cure,
comparing them with the sound, needs the sound: a web page only gets to read it
when the host of the file allows other sites to (CORS), which debrid hosts can't
be counted on to do. Stremio's own sync runs on its server.

The add-on protocol has another answer that we didn't use. A stream can carry the
`filename`, `videoSize` and `videoHash` of its file, and a subtitles add-on takes
them to look for subtitles made for that file.

## Decision

1. **Pass on what the stream says about the file** when asking for subtitles, as
   the protocol's extra properties.
2. **Ask again without them** when that fails, unless the add-on took too long.
   Add-ons that are plain files only have the short address, and a browser can't
   always tell why the long one failed.
3. **Keep the order add-ons return.** They put the best match first, and picking a
   language takes the first. With several subtitle add-ons, the one installed first
   goes first, also when a later one has a better match: nothing in an answer says
   how good a match is.

## Consequences

- It is as good as the add-ons: some streams say nothing about the file, and some
  subtitle add-ons don't use it. The timing control stays for the rest.
- Subtitle add-ons learn which file is played, not just which title.
- Syncing by sound is left for a native shell, or for a server if one is wanted.

## Alternatives considered

- **Working out the hash ourselves.** It takes the first and last 64 KB of the file,
  which is the same reading that hosts may refuse.
- **Listening while it plays.** Without CORS the browser hands over silence.
