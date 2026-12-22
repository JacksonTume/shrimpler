// SPDX-License-Identifier: AGPL-3.0-or-later
// The top of the add-on manager: paste a link, answer a question if there is
// one, and see what happened (ADR-0021).

import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { addonConfigureUrl, addonDisplayName } from "@shrimpler/core";
import { labels } from "@shrimpler/shared-ui";
import type {
  AddonNotice,
  AddonQuestion,
  UseAddonManagerResult,
} from "@shrimpler/shared-ui";
import { setFocus } from "../../focus";
import { Button, Callout, Card, TextField } from "../../ui";
import { openExternal } from "./open-external";

export const LINK_FOCUS_KEY = "ADDONS_INPUT";
const QUESTION_FOCUS_KEY = "ADDONS_QUESTION";
const UNDO_FOCUS_KEY = "ADDONS_UNDO";

const actionsStyle = {
  display: "flex",
  flexWrap: "wrap",
  gap: "0.6rem",
  marginTop: "0.75rem",
} as const;

function QuestionPanel({
  question,
  onAddAnyway,
  onUpdateExisting,
  onDismiss,
}: {
  question: AddonQuestion;
  onAddAnyway: () => void;
  onUpdateExisting: (url: string) => void;
  onDismiss: () => void;
}) {
  const { preview, similar } = question;
  useEffect(() => {
    void setFocus(QUESTION_FOCUS_KEY);
  }, [preview]);

  let title: string;
  let hint: string;
  let actions: ReactNode;
  if (question.kind === "similar") {
    title = `${preview.manifest.name} ${labels.addonSimilarTitle}`;
    hint =
      preview.manifest.behaviorHints?.configurationRequired === true
        ? `${labels.addonSimilarSetupHint} ${labels.addonSimilarHint}`
        : labels.addonSimilarHint;
    actions = (
      <>
        {similar.map((addon, i) => (
          <Button
            key={addon.manifestUrl}
            size="sm"
            focusKey={i === 0 ? QUESTION_FOCUS_KEY : undefined}
            onPress={() => onUpdateExisting(addon.manifestUrl)}
          >
            {similar.length === 1
              ? labels.addonUpdateExisting
              : `${labels.addonUpdateExisting} ${addonDisplayName(addon)} (${i + 1})`}
          </Button>
        ))}
        <Button size="sm" variant="ghost" onPress={onAddAnyway}>
          {labels.addonAddSecond}
        </Button>
      </>
    );
  } else {
    const setupUrl = addonConfigureUrl(preview);
    title = `${preview.manifest.name} ${labels.addonSetupTitle}`;
    hint = labels.addonSetupHint;
    actions = (
      <>
        {setupUrl !== null && (
          <Button
            size="sm"
            focusKey={QUESTION_FOCUS_KEY}
            onPress={() => openExternal(setupUrl)}
          >
            {labels.addonOpenSetup}
          </Button>
        )}
        <Button size="sm" variant="ghost" onPress={onAddAnyway}>
          {labels.addonAddAnyway}
        </Button>
      </>
    );
  }

  return (
    <div
      role="group"
      aria-label={title}
      style={{
        marginTop: "1rem",
        padding: "0.9rem 1rem",
        borderRadius: "var(--r-md)",
        border: "1px solid var(--coral)",
      }}
    >
      <strong style={{ overflowWrap: "anywhere" }}>{title}</strong>
      <Callout style={{ margin: "0.35rem 0 0" }}>{hint}</Callout>
      <div style={actionsStyle}>
        {actions}
        <Button size="sm" variant="ghost" onPress={onDismiss}>
          {labels.cancel}
        </Button>
      </div>
    </div>
  );
}

function noticeText(notice: AddonNotice): string {
  const name = addonDisplayName(notice.addon);
  switch (notice.kind) {
    case "added":
      return `${labels.addonAdded} ${name}`;
    case "refreshed":
      return `${labels.addonRefreshed} ${name}`;
    case "removed":
      return `${labels.addonRemoved} ${name}`;
    case "replaced":
      return notice.addon.manifest.id === notice.previous.manifest.id
        ? `${labels.addonReplaced} ${name}`
        : `${labels.addonSwapped} ${name} ${labels.addonSwappedFrom} ${addonDisplayName(notice.previous)}`;
  }
}

function NoticeLine({
  notice,
  onUndo,
}: {
  notice: AddonNotice;
  onUndo: () => void;
}) {
  const isRemoval = notice.kind === "removed";
  useEffect(() => {
    // The Remove button that had focus is gone; Undo is the useful next stop.
    if (isRemoval) {
      void setFocus(UNDO_FOCUS_KEY);
    }
  }, [isRemoval, notice]);
  return (
    <div
      role="status"
      style={{
        display: "flex",
        alignItems: "center",
        gap: "0.75rem",
        marginTop: "1rem",
        color: "var(--seafoam)",
      }}
    >
      <span style={{ minWidth: 0, overflowWrap: "anywhere" }}>
        {noticeText(notice)}
      </span>
      {(isRemoval || notice.kind === "replaced") && (
        <Button size="sm" focusKey={UNDO_FOCUS_KEY} onPress={onUndo}>
          {labels.undo}
        </Button>
      )}
    </div>
  );
}

export function AddAddonCard({ manager }: { manager: UseAddonManagerResult }) {
  const { isInstalling, installError, question, notice } = manager;
  const [link, setLink] = useState("");

  async function submit(): Promise<void> {
    if (link.trim() === "" || isInstalling) {
      return;
    }
    if (await manager.submitLink(link)) {
      setLink("");
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    void submit();
  }

  function answer(action: Promise<void>): void {
    void action.then(() => setFocus(LINK_FOCUS_KEY));
  }

  return (
    <Card>
      <form onSubmit={onSubmit}>
        <div style={{ display: "flex", gap: "0.6rem", alignItems: "flex-end" }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            {/* Not type="url": links without https:// are fine here. */}
            <TextField
              focusKey={LINK_FOCUS_KEY}
              label={labels.addonLink}
              value={link}
              onChangeText={setLink}
              placeholder="https://…"
              disabled={isInstalling}
            />
          </div>
          <Button
            onPress={() => void submit()}
            disabled={isInstalling || link.trim() === ""}
          >
            {isInstalling ? labels.installing : labels.addSourceButton}
          </Button>
        </div>
      </form>
      <Callout tone="muted" style={{ marginBottom: 0 }}>
        {labels.addonLinkHint}
      </Callout>
      {installError !== null && (
        <Callout tone="error" role="alert">
          {installError}
        </Callout>
      )}
      {question !== null && (
        <QuestionPanel
          question={question}
          onAddAnyway={() => answer(manager.addAnyway())}
          onUpdateExisting={(url) => answer(manager.updateExisting(url))}
          onDismiss={() => {
            manager.dismissQuestion();
            void setFocus(LINK_FOCUS_KEY);
          }}
        />
      )}
      {notice !== null && (
        <NoticeLine notice={notice} onUndo={() => answer(manager.undo())} />
      )}
    </Card>
  );
}
