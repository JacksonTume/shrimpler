// SPDX-License-Identifier: AGPL-3.0-or-later
// How a stream candidate reads in the source picker, on every shell.

import { onlyFilenameNamesFormat } from "@shrimpler/core";
import type { PlayableSource, PlaybackIssue } from "@shrimpler/core";
import { labels } from "../labels/index";

export interface SourceText {
  title: string;
  /** Size, codecs, release name…; may span several lines. */
  details?: string;
}

/** Split the addon's own text into a heading and details; never a hard-coded
 *  source name (ADR-0007). */
export function sourceText(source: PlayableSource): SourceText {
  const lines = (source.title ?? "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  const [title, ...details] = lines;
  // Otherwise nothing on screen would explain a warning about the format.
  const filename = source.behaviorHints?.filename;
  if (filename !== undefined && onlyFilenameNamesFormat(source)) {
    details.push(filename);
  }
  return {
    title: title ?? source.quality ?? labels.streamsTitle,
    details: details.length > 0 ? details.join("\n") : undefined,
  };
}

export function playbackIssueText(issue: PlaybackIssue): string {
  return issue === "audio" ? labels.sourceNoSound : labels.sourceNoPicture;
}
