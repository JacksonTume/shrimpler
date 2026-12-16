# ADR-0017 — The RN shell is mobile-first (Expo); TV moves to Phase 3

- Status: Accepted
- Date: 2026-12-16 (records the pivot made in Phase 2, 2026-07, which until now
  lived only in the roadmap and the spec's "superseded" notes)
- Supersedes in part: [ADR-0001](ADR-0001-pure-ts-core-two-shells.md) (its
  naming of the RN shell as `react-native-tvos`)

## Context

ADR-0001 fixed the architecture as one pure-TS core consumed by two shells and
named them "react-native-tvos" and "React DOM". In Phase 2 the second shell was
built for phones instead: `packages/shell-rn` is an Expo dev client on plain
`react-native`, Android first. TV targets (react-native-tvos, D-pad focus on RN,
Tizen/webOS packaging) moved to Phase 3. The core purity invariant and the
two-shell split were untouched, but the shell named in ADR-0001 is not the one
that exists.

## Decision

1. The RN shell is a **mobile** shell: Expo (dev client), plain `react-native`,
   Android first, iOS later. Native dependencies are versioned by the Expo SDK
   (`expo install`), and the workspace pins one React version to the SDK's.
2. **TV is a Phase 3 concern** for both shells: Tizen/webOS via the web shell,
   and Android TV / Fire TV / tvOS via RN when TV work starts. Whether that is
   react-native-tvos, a TV flavour of the same Expo app, or something else is
   decided then, in its own ADR.
3. Everything else in ADR-0001 stands: one pure-TS core with zero runtime
   dependencies, adapter interfaces injected at each shell's composition root,
   and the boundary enforced by dependency-cruiser, core's DOM-less tsconfig and
   ESLint.

## Consequences

- Phone-first UI choices on RN (touch, the Android back button, a PanResponder
  seek bar) are correct, not shortcuts to undo before TV.
- The web shell keeps spatial-nav focus (ADR-0010), so it stays the TV-ready
  shell for Tizen/webOS.
- The spec's §1.1 and Phase 2 "superseded" notes now point at a decision rather
  than standing in for one.

## Alternatives considered

- **react-native-tvos from the start**, as ADR-0001 named. Rejected for Phase 2:
  the first real use was on a phone, and TV focus handling would have doubled
  the RN work before mobile parity was proven.
