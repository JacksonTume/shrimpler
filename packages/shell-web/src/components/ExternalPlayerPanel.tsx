// SPDX-License-Identifier: AGPL-3.0-or-later
// What "Open in another player" offers (ADR-0029). Opening waits for a press
// here because browsers only allow it right after one, and resolving a source
// can take longer than that.

import { useEffect, useState } from "react";
import { labels } from "@shrimpler/shared-ui";
import { clickLink, downloadText } from "../click-link";
import { setFocus } from "../focus";
import { externalOpen, externalPlayerRoute } from "../players/external-player";
import { Button, Callout } from "../ui";

const OPEN_FOCUS_KEY = "EXTERNAL_PLAYER_OPEN";

const HINT = {
  chooser: labels.externalPlayerChooserHint,
  vlc: labels.externalPlayerVlcHint,
  playlist: labels.externalPlayerFileHint,
};
const ACTION = {
  chooser: labels.externalPlayerChooser,
  vlc: labels.externalPlayerVlc,
  playlist: labels.externalPlayerFile,
};

export function ExternalPlayerPanel({
  url,
  title,
  onOpen,
}: {
  url: string;
  title: string;
  onOpen?: () => void;
}) {
  const [copied, setCopied] = useState<boolean | null>(null);
  const target = externalOpen(url, title, externalPlayerRoute());

  useEffect(() => {
    void setFocus(OPEN_FOCUS_KEY);
  }, []);

  const open = (): void => {
    if (target.route === "playlist") {
      downloadText(target.fileName, target.text, "audio/x-mpegurl");
    } else {
      clickLink(target.href);
    }
    onOpen?.();
  };

  const copy = async (): Promise<void> => {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      setCopied(false); // refused, or the page isn't on a secure address
    }
  };

  return (
    <div>
      <p>{HINT[target.route]}</p>
      <p
        style={{
          margin: "0.5rem 0 1rem",
          color: "var(--sand-dim)",
          fontSize: "var(--fs-small)",
        }}
      >
        {labels.externalPlayerUntracked}
      </p>
      <div style={{ display: "flex", flexWrap: "wrap", gap: "0.6rem" }}>
        <Button focusKey={OPEN_FOCUS_KEY} ignoreHeldEnter onPress={open}>
          {ACTION[target.route]}
        </Button>
        <Button variant="ghost" onPress={() => void copy()}>
          {labels.copyLink}
        </Button>
      </div>
      {copied !== null && (
        <Callout
          tone={copied ? "status" : "error"}
          role={copied ? "status" : "alert"}
          style={{ marginBottom: 0 }}
        >
          {copied ? (
            labels.linkCopied
          ) : (
            <>
              {labels.linkNotCopied}
              <span
                style={{
                  display: "block",
                  marginTop: "0.5rem",
                  color: "var(--sand)",
                  overflowWrap: "anywhere",
                  // One tap or click takes all of it. The player turns
                  // selecting off, and Safari only knows the prefixed name.
                  userSelect: "all",
                  WebkitUserSelect: "all",
                }}
              >
                {url}
              </span>
            </>
          )}
        </Callout>
      )}
    </div>
  );
}
