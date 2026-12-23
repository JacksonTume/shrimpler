// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0028 — everything the user set up or watched, as one file they keep.
export {
  BackupError,
  createBackup,
  parseBackup,
  restoreBackup,
  summarizeBackup,
} from "./backup";
export type { Backup, BackupErrorReason, BackupSummary } from "./backup";
