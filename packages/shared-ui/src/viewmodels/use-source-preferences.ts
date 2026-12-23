// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0030 — view-model for the source preferences: which quality is listed
// first, and the words that hide a source. Core reads them each time it lists
// sources, so nothing has to be rebuilt.

import { useCallback, useEffect, useRef, useState } from "react";
import {
  loadSourcePreferences,
  parseHiddenWords,
  saveSourcePreferences,
} from "@shrimpler/core";
import type { QualityChoice, SourcePreferences } from "@shrimpler/core";
import { useCore } from "../context/core-context";

export interface UseSourcePreferencesResult {
  /** Null means the best quality first. */
  quality: QualityChoice | null;
  /** Applies at once. */
  setQuality(quality: QualityChoice | null): void;
  /** The words as typed, separated by commas. */
  hiddenWords: string;
  setHiddenWords(text: string): void;
  saveHiddenWords(): void;
  clearHiddenWords(): void;
  /** How many words are in use now (not what is still being typed). */
  activeWords: number;
  /** After the words were saved, until they are edited again. */
  justSaved: boolean;
}

export function useSourcePreferences(): UseSourcePreferencesResult {
  const storage = useCore().adapters.storage;
  const [stored, setStored] = useState<SourcePreferences>({
    quality: null,
    hiddenWords: [],
  });
  const [text, setText] = useState("");
  const [justSaved, setJustSaved] = useState(false);
  // What the next change builds on; state would be a render behind.
  const latest = useRef(stored);
  const hasChosen = useRef(false);

  useEffect(() => {
    let ignore = false;
    loadSourcePreferences(storage)
      .then((loaded) => {
        if (ignore || hasChosen.current) return;
        latest.current = loaded;
        setStored(loaded);
        setText(loaded.hiddenWords.join(", "));
      })
      .catch(() => undefined); // unreadable counts as unset, as in core
    return () => {
      ignore = true;
    };
  }, [storage]);

  const change = useCallback(
    async (part: Partial<SourcePreferences>): Promise<boolean> => {
      hasChosen.current = true;
      const before = latest.current;
      const next = { ...before, ...part };
      latest.current = next;
      setStored(next);
      try {
        await saveSourcePreferences(storage, next);
        return true;
      } catch {
        // Not stored (e.g. storage is full): show what is.
        latest.current = before;
        setStored(before);
        return false;
      }
    },
    [storage],
  );

  const applyWords = useCallback(
    async (words: string[]): Promise<void> => {
      setText(words.join(", "));
      setJustSaved(await change({ hiddenWords: words }));
    },
    [change],
  );

  return {
    quality: stored.quality,
    setQuality: useCallback((quality) => void change({ quality }), [change]),
    hiddenWords: text,
    setHiddenWords: useCallback((value: string) => {
      hasChosen.current = true;
      setText(value);
      setJustSaved(false);
    }, []),
    saveHiddenWords: useCallback(
      () => void applyWords(parseHiddenWords(text)),
      [applyWords, text],
    ),
    clearHiddenWords: useCallback(() => void applyWords([]), [applyWords]),
    activeWords: stored.hiddenWords.length,
    justSaved,
  };
}
