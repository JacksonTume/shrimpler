# ADR-0029 — Open a source in another player

- Status: Accepted
- Date: 2026-12-23
- Extends: [ADR-0022](ADR-0022-player-interaction-model.md) (one more button in
  the bar, and one more way out of a failed source)

## Context

Browsers can't play every format ([ADR-0023](ADR-0023-rank-by-device-playback-support.md)),
and players such as VLC can. A web page can't start a desktop program: VLC
registers no link type of its own on Windows. Phones do let a page open an app.

## Decision

1. **Three places:** beside each source in the picker, in the player's bar, and
   on the card shown when a source fails.
2. **The device decides how**, without a setting:
   - Android: an `intent:` link that lets the user choose a video app.
   - iPhone and iPad: VLC's own link (`vlc-x-callback:`).
   - Everything else: a playlist file (`.m3u`) with the one source in it, which
     opens in the system's usual player for such files.
3. **Copy link** is always there, for any other player.
4. **Opening takes a press on a panel that says what will happen.** Browsers
   allow it only right after a press, and debrid can take longer than that.
5. **Nothing watched there is recorded.** The other player reports nothing back,
   and the panel says so. Opening from our player pauses it.

This lives in `shell-web`: it is about what browsers allow (ADR-0001).

## Consequences

- The file and the copied link hold the resolved link, which may work for anyone
  who has it until the debrid service expires it.
- On iPhone and iPad, other players are reached only through Copy link.
- Request headers a source needs are not passed on. Only IPTV sources can carry
  them today, and IPTV is off by default.
- The position and subtitles are not handed over.

## Alternatives considered

- **A setting for the preferred player**, as Stremio has. More to set up, and on
  a computer it would still end in a file or need extra software. It can be added
  for more iPhone players if they are asked for.
- **A `vlc://` link on Windows.** Nothing handles it after a normal VLC install,
  and the page can't tell that it failed.
