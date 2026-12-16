// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §6.4 / §14.3, ADR-0018 — view-model for the debrid settings: which
// service resolves torrents (or none) and the user's key for it. The setting is
// user-supplied and stored locally via core's loadDebridSettings/
// saveDebridSettings (never committed, ADR-0007). Like the TMDB key (§7.3),
// createCore takes the debrid provider at construction, so applying a change
// means rebuilding the core: the shell passes in `reloadCore`, which this hook
// calls after persisting — keeping shared-ui shell-agnostic. Plain React state
// (ADR-0011).

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEBRID_PROVIDER_IDS,
  isDebridProviderId,
  loadDebridSettings,
  saveDebridSettings,
} from "@shrimpler/core";
import type { DebridProviderId } from "@shrimpler/core";
import { useCore } from "../context/core-context";

/** A picker choice: a debrid service, or none. */
export type DebridChoice = DebridProviderId | "none";

/** Picker options in display order ("none" first). */
export const DEBRID_CHOICES: readonly DebridChoice[] = [
  "none",
  ...DEBRID_PROVIDER_IDS,
];

export interface UseDebridSettingsResult {
  /** Selected service in the picker; seeded from the stored setting. */
  provider: DebridChoice;
  /** Current key field value; seeded from the stored setting. */
  token: string;
  /** True when a debrid provider is active in the current core. */
  hasDebrid: boolean;
  /** The provider active in the current core, if any. */
  activeProvider: DebridProviderId | undefined;
  isSaving: boolean;
  /** True briefly after a successful save, for a "Saved" confirmation. */
  justSaved: boolean;
  setProvider(value: DebridChoice): void;
  setToken(value: string): void;
  /** Persist the choice (none or a blank key clears it) and rebuild the core. */
  save(): Promise<void>;
  /** Remove the stored setting, reset the fields, and rebuild the core. */
  clear(): Promise<void>;
}

export function useDebridSettings(
  reloadCore: () => Promise<void>,
): UseDebridSettingsResult {
  const core = useCore();
  const storage = core.adapters.storage;
  const activeId = core.debrid?.id;
  const activeProvider = isDebridProviderId(activeId) ? activeId : undefined;

  const [provider, setProviderState] = useState<DebridChoice>("none");
  const [token, setTokenState] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  // Guard double-submit with a ref (current within a render tick, unlike state).
  const savingRef = useRef(false);

  // Seed the fields from the stored setting (migrating a legacy RD token).
  useEffect(() => {
    let ignore = false;
    void loadDebridSettings(storage).then((stored) => {
      if (!ignore && stored !== null) {
        setProviderState(stored.provider);
        setTokenState(stored.token);
      }
    });
    return () => {
      ignore = true;
    };
  }, [storage]);

  const run = useCallback(
    async (work: () => Promise<void>, confirm: boolean): Promise<void> => {
      if (savingRef.current) {
        return;
      }
      savingRef.current = true;
      setIsSaving(true);
      setJustSaved(false);
      try {
        await work();
        await reloadCore();
        if (confirm) setJustSaved(true);
      } finally {
        savingRef.current = false;
        setIsSaving(false);
      }
    },
    [reloadCore],
  );

  const save = useCallback(
    (): Promise<void> =>
      run(
        () =>
          saveDebridSettings(
            storage,
            provider === "none" ? null : { provider, token },
          ),
        true,
      ),
    [run, storage, provider, token],
  );

  const clear = useCallback(
    (): Promise<void> =>
      run(async () => {
        await saveDebridSettings(storage, null);
        setProviderState("none");
        setTokenState("");
      }, false),
    [run, storage],
  );

  const setProvider = useCallback((value: DebridChoice): void => {
    setProviderState(value);
    setJustSaved(false);
  }, []);

  const setToken = useCallback((value: string): void => {
    setTokenState(value);
    setJustSaved(false);
  }, []);

  return {
    provider,
    token,
    hasDebrid: core.debrid !== undefined,
    activeProvider,
    isSaving,
    justSaved,
    setProvider,
    setToken,
    save,
    clear,
  };
}
