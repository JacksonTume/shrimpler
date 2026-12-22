// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §3 / §13.4 — the first view-model. Wraps the addon engine (core.addons)
// as React state + handlers, shell-agnostic. Establishes the contract every
// later view-model follows: plain React state (no external store), the engine
// reached via useCore(), and user-facing errors rendered as labels (never the
// raw engine message — ADR-0007).

import { useCallback, useRef, useState } from "react";
import type {
  AddonPreview,
  AddonSettings,
  InstalledAddon,
} from "@shrimpler/core";
import { AddonInstallError } from "@shrimpler/core";
import { labels } from "../labels/index";
import { useCore } from "../context/core-context";

/** A question the user has to answer before a pasted link is added. */
export interface AddonQuestion {
  /**
   * "setup": the addon says it must be configured first.
   * "similar": the same addon is installed with a different link.
   */
  kind: "setup" | "similar";
  preview: AddonPreview;
  /** The installed copies, when kind is "similar". */
  similar: readonly InstalledAddon[];
}

/** The last thing that happened, for a confirmation line (and Undo). */
export type AddonNotice =
  | { kind: "added" | "refreshed"; addon: InstalledAddon }
  /** The link changed; `previous` is the entry as it was. */
  | { kind: "replaced"; addon: InstalledAddon; previous: InstalledAddon }
  | { kind: "removed"; addon: InstalledAddon; index: number };

export type AddonCheck = "checking" | "ok" | "failed";

export type ChangeLinkResult =
  { ok: true; addon: InstalledAddon } | { ok: false; error: string };

export interface UseAddonManagerResult {
  addons: readonly InstalledAddon[];
  isInstalling: boolean;
  /** A labels value ready to render, or null. Never the raw engine message. */
  installError: string | null;
  /**
   * Install straight away, asking nothing. Resolves true when the addon
   * installed, false on a handled input error.
   */
  addByUrl(url: string): Promise<boolean>;
  /**
   * Like addByUrl, but stops at `question` when the link needs a decision.
   * Resolves true once the link has been dealt with (added or asked about).
   */
  submitLink(link: string): Promise<boolean>;
  question: AddonQuestion | null;
  /** Answer the question: add it as a new entry. */
  addAnyway(): Promise<void>;
  /** Answer the question: give this installed copy the new link. */
  updateExisting(manifestUrl: string): Promise<void>;
  dismissQuestion(): void;
  notice: AddonNotice | null;
  remove(url: string): Promise<void>;
  /** Reverse the last removal or link change, if `notice` is one. */
  undo(): Promise<void>;
  setEnabled(url: string, enabled: boolean): Promise<void>;
  update(url: string, changes: Partial<AddonSettings>): Promise<void>;
  move(url: string, toIndex: number): Promise<void>;
  changeLink(url: string, link: string): Promise<ChangeLinkResult>;
  /** Re-fetch one addon, or all of them; results land in `checks`. */
  check(url?: string): Promise<void>;
  /** Latest check result by manifest URL; absent = not checked. */
  checks: Readonly<Record<string, AddonCheck>>;
  clearError(): void;
}

function wantsSetup(addon: AddonPreview): boolean {
  return addon.manifest.behaviorHints?.configurationRequired === true;
}

/**
 * Is this link one that hasn't been set up yet? Some addons go on asking for
 * setup once configured, so if an installed copy asks too it proves nothing.
 */
function isUnconfigured(
  next: AddonPreview,
  installed: readonly InstalledAddon[],
): boolean {
  return wantsSetup(next) && !installed.some(wantsSetup);
}

/** Label for a failure the user can act on; rethrows anything unexpected. */
function errorLabel(error: unknown): string {
  if (!(error instanceof AddonInstallError)) {
    throw error;
  }
  switch (error.reason) {
    case "invalid-link":
      return labels.addonErrorInvalidLink;
    case "unreachable":
      return labels.addonErrorUnreachable;
    case "not-an-addon":
      return labels.addonErrorNotAnAddon;
    case "duplicate":
      return labels.addonErrorDuplicate;
    default:
      return labels.addSourceError;
  }
}

export function useAddonManager(): UseAddonManagerResult {
  const engine = useCore().addons;
  // Seed synchronously: the engine already loaded persisted state at createCore,
  // so there is no list-loading phase. Mutations are async; list() is sync — we
  // re-read it after each awaited mutation to re-sync React state.
  const [addons, setAddons] = useState<readonly InstalledAddon[]>(() =>
    engine.list(),
  );
  const [isInstalling, setIsInstalling] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [question, setQuestion] = useState<AddonQuestion | null>(null);
  const [notice, setNotice] = useState<AddonNotice | null>(null);
  const [checks, setChecks] = useState<Record<string, AddonCheck>>({});
  // Guard double-submit with a ref, not the state: two calls in the same render
  // tick both read the stale `isInstalling` closure, but the ref is current.
  const installingRef = useRef(false);

  const sync = useCallback(() => setAddons(engine.list()), [engine]);

  /** Run one add-type action at a time; false on a handled error or a repeat. */
  const exclusively = useCallback(
    async (action: () => Promise<void>): Promise<boolean> => {
      if (installingRef.current) {
        return false; // guard double-submit
      }
      installingRef.current = true;
      setIsInstalling(true);
      setInstallError(null);
      setQuestion(null);
      setNotice(null);
      try {
        await action();
        return true;
      } catch (error) {
        // The raw cause is left for the debug channel: the engine's own
        // onError hook (§13.6) already reports fetch/parse failures.
        setInstallError(errorLabel(error));
        return false;
      } finally {
        installingRef.current = false;
        setIsInstalling(false);
        sync();
      }
    },
    [sync],
  );

  const install = useCallback(
    async (source: string | AddonPreview): Promise<void> => {
      const before = engine.list();
      const addon = await engine.install(source);
      const known = before.some((a) => a.manifestUrl === addon.manifestUrl);
      setNotice({ kind: known ? "refreshed" : "added", addon });
    },
    [engine],
  );

  const addByUrl = useCallback(
    (url: string) => exclusively(() => install(url)),
    [exclusively, install],
  );

  const submitLink = useCallback(
    (link: string) =>
      exclusively(async () => {
        const preview = await engine.preview(link);
        const current = engine.list();
        const isKnown = current.some(
          (a) => a.manifestUrl === preview.manifestUrl,
        );
        const similar = current.filter(
          (a) => a.manifest.id === preview.manifest.id,
        );
        // Setup first: updating a working copy to a link that isn't set up
        // would break it.
        if (!isKnown && isUnconfigured(preview, similar)) {
          setQuestion({ kind: "setup", preview, similar: [] });
        } else if (!isKnown && similar.length > 0) {
          setQuestion({ kind: "similar", preview, similar });
        } else {
          await install(preview);
        }
      }),
    [engine, exclusively, install],
  );

  const addAnyway = useCallback(async (): Promise<void> => {
    if (question !== null) {
      await exclusively(() => install(question.preview));
    }
  }, [exclusively, install, question]);

  const replace = useCallback(
    async (url: string, next: AddonPreview): Promise<InstalledAddon> => {
      const previous = engine.list().find((a) => a.manifestUrl === url);
      const addon = await engine.replace(url, next);
      setNotice(
        previous === undefined || previous.manifestUrl === addon.manifestUrl
          ? { kind: "refreshed", addon }
          : { kind: "replaced", addon, previous },
      );
      return addon;
    },
    [engine],
  );

  const updateExisting = useCallback(
    async (manifestUrl: string): Promise<void> => {
      if (question !== null) {
        await exclusively(async () => {
          await replace(manifestUrl, question.preview);
        });
      }
    },
    [exclusively, question, replace],
  );

  const remove = useCallback(
    async (url: string): Promise<void> => {
      const current = engine.list();
      const index = current.findIndex((a) => a.manifestUrl === url);
      const addon = current[index];
      await engine.remove(url);
      setNotice(addon === undefined ? null : { kind: "removed", addon, index });
      // The question may offer to update the copy that was just removed.
      setQuestion(null);
      sync();
    },
    [engine, sync],
  );

  const undo = useCallback(async (): Promise<void> => {
    if (notice?.kind === "removed") {
      await engine.restore(notice.addon, notice.index);
    } else if (notice?.kind === "replaced") {
      const { addon, previous } = notice;
      const current = engine.list();
      const index = current.findIndex(
        (a) => a.manifestUrl === addon.manifestUrl,
      );
      const now = current[index];
      if (now !== undefined) {
        // Only the link goes back: keep its place and any choices made since.
        // For a different addon those choices weren't about this one.
        const isSame = now.manifest.id === previous.manifest.id;
        await engine.remove(now.manifestUrl);
        await engine.restore(
          {
            ...(isSame ? now : previous),
            enabled: now.enabled,
            manifestUrl: previous.manifestUrl,
            manifest: previous.manifest,
          },
          index,
        );
      }
    } else {
      return;
    }
    setNotice(null);
    sync();
  }, [engine, notice, sync]);

  const update = useCallback(
    async (url: string, changes: Partial<AddonSettings>): Promise<void> => {
      await engine.update(url, changes);
      sync();
    },
    [engine, sync],
  );

  const setEnabled = useCallback(
    async (url: string, enabled: boolean): Promise<void> => {
      await engine.setEnabled(url, enabled);
      sync();
    },
    [engine, sync],
  );

  const move = useCallback(
    async (url: string, toIndex: number): Promise<void> => {
      await engine.move(url, toIndex);
      sync();
    },
    [engine, sync],
  );

  const changeLink = useCallback(
    async (url: string, link: string): Promise<ChangeLinkResult> => {
      try {
        const next = await engine.preview(link);
        const current = engine.list().filter((a) => a.manifestUrl === url);
        if (isUnconfigured(next, current)) {
          return { ok: false, error: labels.addonErrorNeedsSetup };
        }
        return { ok: true, addon: await replace(url, next) };
      } catch (error) {
        return { ok: false, error: errorLabel(error) };
      } finally {
        sync();
      }
    },
    [engine, replace, sync],
  );

  const check = useCallback(
    async (url?: string): Promise<void> => {
      const urls =
        url !== undefined ? [url] : engine.list().map((a) => a.manifestUrl);
      const record = (target: string, result: AddonCheck) =>
        setChecks((previous) => ({ ...previous, [target]: result }));
      await Promise.all(
        urls.map(async (target) => {
          record(target, "checking");
          try {
            await engine.refresh(target);
            record(target, "ok");
          } catch {
            // Every way this fails means the same to the user; the engine
            // has already reported the cause.
            record(target, "failed");
          }
        }),
      );
      sync();
    },
    [engine, sync],
  );

  const clearError = useCallback(() => setInstallError(null), []);
  const dismissQuestion = useCallback(() => setQuestion(null), []);

  return {
    addons,
    isInstalling,
    installError,
    addByUrl,
    submitLink,
    question,
    addAnyway,
    updateExisting,
    dismissQuestion,
    notice,
    remove,
    undo,
    setEnabled,
    update,
    move,
    changeLink,
    check,
    checks,
    clearError,
  };
}
