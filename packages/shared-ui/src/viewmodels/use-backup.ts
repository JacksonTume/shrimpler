// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0028 — view-model for backing up to a file and restoring one. The shell
// saves and opens the file; restoring rebuilds the core, which it passes in as
// `reloadCore`. Plain React state (ADR-0011).

import { useCallback, useState } from "react";
import {
  BackupError,
  createBackup,
  parseBackup,
  restoreBackup,
  summarizeBackup,
} from "@shrimpler/core";
import type { Backup, BackupErrorReason, BackupSummary } from "@shrimpler/core";
import { labels } from "../labels/index";
import { useCore } from "../context/core-context";

const ERROR_LABELS: Record<BackupErrorReason, string> = {
  invalid: labels.backupInvalid,
  "too-new": labels.backupTooNew,
  "not-stored": labels.backupNotStored,
};

export interface UseBackupResult {
  /** The file to save: its suggested name, its text, and how many titles are
   *  not in it because their records are damaged. Null, with `error` set, when
   *  it can't be made. */
  createFile(): Promise<{
    name: string;
    text: string;
    leftOut: number;
  } | null>;
  /** Check a file. If it can be used, `pending` says what is in it. */
  open(text: string): void;
  /** The opened backup, waiting for a yes: restoring replaces everything. */
  pending: BackupSummary | null;
  restore(): Promise<void>;
  cancel(): void;
  isRestoring: boolean;
  /** A backup was restored, and nothing else was done since. */
  justRestored: boolean;
  /** How many times a backup was restored: what a screen shows of the stored
   *  settings is out of date when it changes. */
  restoreCount: number;
  /** A labels value, or null. */
  error: string | null;
}

export function useBackup(reloadCore: () => Promise<void>): UseBackupResult {
  const storage = useCore().adapters.storage;
  const [backup, setBackup] = useState<Backup | null>(null);
  const [isRestoring, setIsRestoring] = useState(false);
  const [justRestored, setJustRestored] = useState(false);
  const [restoreCount, setRestoreCount] = useState(0);
  const [error, setError] = useState<string | null>(null);

  const createFile = useCallback(async () => {
    setError(null);
    setJustRestored(false);
    const now = new Date();
    const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()]
      .map((part) => String(part).padStart(2, "0"))
      .join("-");
    try {
      const backup = await createBackup(storage);
      return { name: `shrimpler-backup-${date}.json`, ...backup };
    } catch {
      setError(labels.backupNotMade);
      return null;
    }
  }, [storage]);

  const showError = (cause: unknown): void =>
    setError(
      cause instanceof BackupError
        ? ERROR_LABELS[cause.reason]
        : labels.backupUnfinished,
    );

  const open = useCallback((text: string) => {
    setError(null);
    setJustRestored(false);
    try {
      setBackup(parseBackup(text));
    } catch (cause) {
      showError(cause);
    }
  }, []);

  const restore = useCallback(async () => {
    if (backup === null) return;
    setIsRestoring(true);
    try {
      await restoreBackup(storage, backup);
      await reloadCore();
      setRestoreCount((n) => n + 1);
      setJustRestored(true);
    } catch (cause) {
      showError(cause);
    } finally {
      setBackup(null);
      setIsRestoring(false);
    }
  }, [backup, storage, reloadCore]);

  const cancel = useCallback(() => setBackup(null), []);

  return {
    createFile,
    open,
    pending: backup === null ? null : summarizeBackup(backup),
    restore,
    cancel,
    isRestoring,
    justRestored,
    restoreCount,
    error,
  };
}
