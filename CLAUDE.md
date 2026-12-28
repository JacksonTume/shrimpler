# Shrimpler

Neutral, cross-platform media player compatible with the Stremio addon protocol.
One pure-TypeScript core, consumed by a React DOM shell (`shell-web`) and a React
Native shell (`shell-rn`, Expo).

## Where to look

- **tarmap** — what is next, and the status of every ticket. Start every session there;
  see [Roadmap](#roadmap) below.
- `docs/ROADMAP.md` — background to the plans, why IPTV is paused, dependency holds. Its
  checkboxes are a record up to 2026-12-25, not the current status.
- `docs/TECHNICAL_SPEC.md` — architecture and domain model. Phasing notes in it
  marked "superseded" defer to the roadmap.
- `docs/adr/` — decisions. Don't re-litigate one; a change gets a new superseding ADR.
- `README.md` — dev setup, credentials, test commands. `CONTRIBUTING.md` — scope rules.

## Roadmap

This project's tickets, with their status and order, live in tarmap, via the `tarmap` MCP server.
Project slug: `shrimpler`.

- At the start of roadmap work, call `briefing` with this project. `get_work` with this project
  says what is next.
- A ticket is a tarmap item, named by its number. When the owner says #27, and isn't talking
  about a pull request, read `shrimpler#27`. Write it that way in commits, pull requests, docs
  and notes too, because GitHub turns a bare `#27` into a link to its own issue or pull request.
- A bare `#27` already in the repo or in an item's notes may be either: GitHub's, if it was
  written before tarmap numbered its items, or the item's. See which title fits, and ask if that
  doesn't settle it.
- Don't open GitHub issues, or track status in them. The existing ones are older than tarmap, and
  many are out of date. Don't edit or close them unless the owner asks.
- Keep each item's status at its stage: `todo` (needs grilling), `grilling`, `ready`
  (requirements settled, in its notes), `doing`, `review` (in code review; back to `doing` if
  changes are needed), `done` when approved and verified. Change it when the stage changes, not
  at the end.
- In a pull request's description, write `Closes shrimpler#27` if merging finishes the item, or
  `Part of shrimpler#27` if something is left, such as a check with real credentials. Opening it
  then moves the item to `review`, and merging it to `done` or back to `doing`. An item in the
  title counts as `Closes`, unless the description says `Part of`.
- If a ticket can only be implemented after others in this project, name them in its `waits_on`,
  not in its notes. Before starting one that waited, check that its requirements still fit what
  was built.
- When only the owner can take a ticket's next step, say what that is in its `needs_owner`, in one
  line, and remove it once they have. Don't set it to `blocked` for that.
- `on_hold` means that the owner chose not to do a ticket for now. Set or end it only if they say
  so or agree, and give the reason in a journal entry on the ticket.
- Before setting a milestone to `done`, check its description. If something in it is missing, add
  tickets for that to the milestone instead.
- Add work you discover to the backlog with `create_items`.
- Label a ticket when you create it, with labels from the project's list if they fit. Don't put
  the kind of work, such as "Spike:", in the title.
- Before finishing, post a journal entry: what changed, what was decided, what is next. If it is
  about one ticket, name that in `item`. A ticket's notes hold only its settled requirements, not
  its progress.

Design docs stay in this repo. Keep status and progress in tarmap only.

## Packages and the boundary

| Package                   | Role                                                                     |
| ------------------------- | ------------------------------------------------------------------------ |
| `packages/core`           | Pure-TS brain. Declares adapter interfaces; zero npm/runtime deps        |
| `packages/shared-ui`      | React view-model hooks (`CoreProvider`/`useCore`, `use*`) + `labels`     |
| `packages/shell-web`      | Vite + React DOM; Reef UI in `src/ui/`; spatial-nav focus (ADR-0010)     |
| `packages/shell-rn`       | Expo dev client, Android first; Reef port in `src/ui/` (RN `StyleSheet`) |
| `packages/segments-relay` | Optional server for "Skip intro" on web builds (ADR-0035); stands alone  |

- **core never imports** a shell, shared-ui, React, the DOM, or any npm package
  (ADR-0001). Enforced by dependency-cruiser (`.dependency-cruiser.cjs`), core's
  DOM-less tsconfig, and an ESLint `no-restricted-imports` rule.
- shared-ui may import core and React, never a shell.
- Each shell owns a composition root that injects adapters into `createCore`.
- Shells resolve feature gates and pass them in as `CoreFeatures`. IPTV is gated by
  `shell-web/src/features.ts` (`VITE_IPTV_ENABLED`) and `shell-rn/src/features.ts`
  (a constant — Metro has no build-time env).

## Commands

```sh
pnpm verify     # format check, lint, depcruise, typecheck, test, web build — must pass
pnpm dev        # web shell
pnpm smoke <manifest-url>                    # drive the addon engine in Node
npx vitest run --project <core|shared-ui|shell-web|shell-rn|segments-relay>
pnpm --filter @shrimpler/shell-rn android    # build/install the dev client
```

RN rendering has no test coverage (the shell-rn Vitest project is node-only). To check
the RN bundle without a device, run `pnpm exec expo export --platform android` in
`packages/shell-rn`.

## Toolchain rules

- **pnpm only.** No bun/npm/yarn lockfiles or a root `"workspaces"` field.
- **One React version workspace-wide**, pinned by the root `pnpm.overrides` to the
  Expo SDK's React version. Without it, shared-ui resolves a second React copy into
  the Metro bundle and hooks break. Bump the override together with Expo.
- shell-rn native deps (`expo`, `react-native`, AsyncStorage, …) are versioned by
  `expo install` / `expo install --fix`, not by `pnpm update`. For routine bumps, use
  `pnpm update -r --filter '!@shrimpler/shell-rn'`.
- Vite config files import relative modules with explicit `.ts` extensions
  (needed by Vite's native config loader).

## Conventions

- `// SPDX-License-Identifier: AGPL-3.0-or-later` header on every source file.
- User-facing strings go through `packages/shared-ui/src/labels`.
- Reef UI (ADR-0016): palette + radii live only in `packages/shared-ui/src/theme/reef.ts`;
  the web shell injects them as CSS vars (`applyReefTokens`), RN re-exports them. Web
  components use inline `var(--token)` styles; `theme.css` holds only what inline can't.
- **Neutrality is a hard rule:** no bundled sources, and no source/manifest/playlist
  URLs in code, docs, tests, or examples (ADR-0007, CONTRIBUTING.md).
- Credentials (TMDB key, Real-Debrid token, IPTV accounts) are user-supplied and
  stored locally. Dev values go in git-ignored `packages/shell-web/.env`; never commit
  them.
- Commits: single-line title only — no body, no trailers, no `Signed-off-by`.
