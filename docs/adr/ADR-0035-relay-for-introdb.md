# ADR-0035 — A relay for IntroDB on the web

- Status: Accepted
- Date: 2026-12-25
- Extends: [ADR-0032](ADR-0032-skip-intros-with-introdb.md)

## Context

IntroDB lets only its own website read its answers in a browser. With "Skip intro"
on, the web app sent each episode to it and got nothing back. Only the service can
allow more websites; a server or a native app isn't affected.

## Decision

1. **A relay, in `packages/segments-relay`.** It passes on the one lookup the app
   makes, rebuilt from checked values, for the websites listed when it is deployed.
   It is no general proxy: it can't be pointed at another service.
2. **Whoever hosts the web app hosts it.** The app ships no address of a relay, and
   a build gets one through `VITE_SEGMENTS_URL`. It is written with web standards;
   the settings that come with it are for Cloudflare Workers, with logs off.
3. **Without a relay, a build doesn't offer the setting and asks nobody**, also when
   it was turned on before.
4. **The dev server passes the lookup on itself**, so `pnpm dev` needs no set-up.
5. **The Android app asks IntroDB directly.**

## Consequences

- Skip intro on the web takes a server, the first thing in the app that does.
- Whoever runs the relay could see which episodes are watched. IntroDB sees the
  relay's address instead of the viewer's.
- The list of websites keeps other websites out, not other programs: those can send
  any `Origin`. They could ask IntroDB themselves just as well.
- If IntroDB starts to allow other websites, `VITE_SEGMENTS_URL` can point at it and
  the relay can go.
