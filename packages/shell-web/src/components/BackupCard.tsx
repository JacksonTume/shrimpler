// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings card for backing up to a file and restoring one (ADR-0028).

import { useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { labels } from "@shrimpler/shared-ui";
import type { UseBackupResult } from "@shrimpler/shared-ui";
import { downloadText } from "../click-link";
import { setFocus } from "../focus";
import { Button, Callout, Card, Dialog } from "../ui";

const RESTORE_FOCUS_KEY = "SETTINGS_RESTORE";

function RestoreDialog({
  backup,
  onClose,
}: {
  backup: UseBackupResult;
  onClose: () => void;
}) {
  const { pending, isRestoring, restore } = backup;
  if (pending === null) return null;
  const date = new Date(pending.createdAt).toLocaleString(undefined, {
    dateStyle: "medium",
    timeStyle: "short",
  });
  const contents: [string, number][] = [
    [labels.sourcesTitle, pending.addons],
    [labels.libraryTitle, pending.saved],
    [labels.historyTitle, pending.watched],
  ];
  return (
    <Dialog
      title={labels.backupRestoreTitle}
      // Once it has started, there is nothing to go back to.
      onClose={() => {
        if (!isRestoring) onClose();
      }}
      dialogFocusKey="RESTORE_DIALOG"
      closeFocusKey="RESTORE_DIALOG_CLOSE"
    >
      <p>
        {labels.backupMadeOn} {date}
      </p>
      <ul style={{ margin: "0.75rem 0", paddingLeft: "1.25rem" }}>
        {contents.map(([name, count]) => (
          <li key={name}>
            {name}: {count}
          </li>
        ))}
      </ul>
      <p style={{ marginBottom: "1rem" }}>{labels.backupRestoreWarning}</p>
      <Button
        disabled={isRestoring}
        onPress={() => void restore().then(onClose)}
      >
        {labels.backupRestoreConfirm}
      </Button>
    </Dialog>
  );
}

export function BackupCard({ backup }: { backup: UseBackupResult }) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  /** After a backup was made: how many titles are not in it. */
  const [leftOut, setLeftOut] = useState<number | null>(null);

  const save = async (): Promise<void> => {
    setLeftOut(null);
    const file = await backup.createFile();
    if (file === null) return;
    downloadText(file.name, file.text, "application/json");
    setLeftOut(file.leftOut);
  };

  const onFile = async (
    event: ChangeEvent<HTMLInputElement>,
  ): Promise<void> => {
    const input = event.target;
    const file = input.files?.[0];
    if (file === undefined) return;
    setLeftOut(null);
    // An unreadable file is as good as an empty one: not a backup.
    backup.open(await file.text().catch(() => ""));
    input.value = ""; // so that the same file can be chosen again
  };

  const status =
    leftOut !== null
      ? [
          labels.backupSaved,
          leftOut > 0 &&
            `${leftOut} ${
              leftOut === 1
                ? labels.backupTitleLeftOut
                : labels.backupTitlesLeftOut
            }`,
        ]
          .filter(Boolean)
          .join(" ")
      : backup.justRestored
        ? labels.backupRestored
        : null;

  return (
    <Card title={labels.backupTitle}>
      <p style={{ color: "var(--sand-dim)" }}>{labels.backupHint}</p>
      <p
        style={{
          margin: "0.5rem 0 1rem",
          color: "var(--sand-dim)",
          fontSize: "var(--fs-small)",
        }}
      >
        {labels.backupPrivate}
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem" }}>
        <Button onPress={() => void save()}>{labels.backupSave}</Button>
        <Button
          variant="ghost"
          focusKey={RESTORE_FOCUS_KEY}
          onPress={() => inputRef.current?.click()}
        >
          {labels.backupRestore}
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept=".json,application/json"
          aria-label={labels.backupRestore}
          hidden
          onChange={(event) => void onFile(event)}
        />
      </div>
      {backup.error !== null && (
        <Callout tone="error" role="alert">
          {backup.error}
        </Callout>
      )}
      {status !== null && (
        <Callout tone="status" role="status">
          {status}
        </Callout>
      )}
      <RestoreDialog
        backup={backup}
        onClose={() => {
          backup.cancel();
          void setFocus(RESTORE_FOCUS_KEY);
        }}
      />
    </Card>
  );
}
