# ADR-0028 — Backup and restore to a file

- Status: Accepted
- Date: 2026-12-23

## Context

Everything is stored on one device, in one browser profile. Clearing the
browser's data loses it, and there is no way to move to another device. The spec
rules out accounts and servers.

## Decision

1. **One JSON file, saved and opened by the user.** It is not sent anywhere.
2. **It holds the stored records as they are**, by storage key: add-ons, continue
   watching, history, library, settings and player preferences. Caches stay out.
   The list of what goes in is in `core/src/backup`; a new kind of record that
   should survive a move has to be added there, with a check.
3. **API keys are included**, and the screen says so. Add-on links often contain
   the same keys, so a file without them would still be private, and a move would
   be incomplete.
4. **Restoring replaces, after asking.** The question shows when the backup was
   made and what is in it. Merging would need a rule for every kind of record and
   could not bring back something that was removed by mistake.
5. **All or nothing.** The whole file is checked first, because one bad record
   can keep the app from starting. Only what the app needs is required; a wrong
   name or poster, which add-ons do send, is left out. Saving runs the same check,
   so that a file that was saved can be restored; a title that can't be used is
   left out of it. If a backup can't be stored, what was there is put back.
6. **The format has a version.** A file from a newer version is refused. When a
   record changes in a way older files don't fit, `parseBackup` converts them.

## Consequences

- What was there before a restore is gone unless it was backed up first.
- The file isn't encrypted.
- Restoring is not a sync: changes made on two devices can't be combined.
- The core part has no DOM, so the RN shell can use it; it has no screen for it.
