# ADR-0021 — Add-on management: loose links, per-user settings, plain words

- Status: Accepted
- Date: 2026-12-22
- Extends: [ADR-0019](ADR-0019-discovery-through-addon-catalogs.md). Replaces the
  "Playlist" wording for addons that followed from
  [ADR-0007](ADR-0007-neutrality.md); its neutrality rules are unchanged.

## Context

The addon screen could add an exact manifest URL, switch an addon on or off, and
remove it. Everything else meant removing and re-adding: changing an addon's
options (which gives it a new URL), or its order, which decides both the home
rows and whose metadata wins. A failed add always gave the same message, and the
UI called addons "Playlists", the word it also uses for M3U lists.

## Decision

1. **Accept the link people have.** `resolveAddonLink` takes a manifest URL, a
   `stremio://` link, a site address with or without `https://`, or a
   `/configure` page. A path ending in `.json` is used exactly as given. Stored
   URLs stay identities and still go through `normalizeManifestUrl`.
2. **Add in one step; ask only when there is a real choice.** Two cases stop to
   ask: the addon says it needs configuring first, or the same addon (by
   manifest id) is installed with another link. The second offers to update the
   existing entry, but never to swap a working copy for a link that still needs
   setting up.
3. **User settings live on the installed entry**, not in the manifest:
   `customName`, `disabledResources`, `hiddenCatalogs`. They are optional, so
   stored data needs no migration, and a manifest refresh never touches them.
   The engine enforces `disabledResources`; discovery enforces `hiddenCatalogs`
   for the home screen only, so a hidden row can still be searched and opened.
4. **Changing a link edits in place** (`replace`), keeping position and settings.
   If the new link is a different addon, only position and on/off carry over.
5. **Undo instead of a confirmation** when removing an addon or changing its
   link (`restore`).
6. **Plain words.** The UI says "Add-on" and names resources by what they do
   ("Playback", "Titles and descriptions"). "Playlist" now means M3U only.
   Errors carry a `reason`, which the UI maps to advice.
7. **Links are treated as secrets on screen.** Configured links often contain
   keys, so the UI shows only the site name.

## Consequences

- Still add-by-URL only: no directory, suggestions or bundled addons.
- "Check all" contacts every installed addon, only when the user asks.
- The RN shell gets loose links, clearer errors and the new wording. Its screen
  doesn't offer the other controls yet; the shared hook already does.

## Alternatives considered

- **A confirmation dialog before every add.** Rejected: an extra step for the
  common case, when Remove and Undo already make adding harmless.
- **Drag to reorder.** Rejected: doesn't work with a remote or keyboard.
