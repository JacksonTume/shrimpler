// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0018 — which debrid service resolves torrents is a user setting, since we
// can't know what an end user subscribes to. This module is the one place that
// knows the supported providers: their ids, how a stored setting is read
// (including the pre-ADR-0018 Real-Debrid-only key), and how a setting becomes
// a DebridProvider. Shells call it from their composition roots and shared-ui
// from the settings view-model, so adding a provider touches only core (plus
// its labels).

import type { HttpAdapter } from "../adapters/http";
import type { StorageAdapter } from "../adapters/storage";
import type { DebridProvider } from "./provider";
import { RealDebridProvider } from "./real-debrid";
import { TorBoxProvider } from "./torbox";

/** Supported debrid services, in the order a settings picker lists them. */
export const DEBRID_PROVIDER_IDS = ["real-debrid", "torbox"] as const;
export type DebridProviderId = (typeof DEBRID_PROVIDER_IDS)[number];

/** A configured debrid service: which one, and the user's key for it. */
export interface DebridSettings {
  provider: DebridProviderId;
  token: string;
}

/** Storage key for the persisted DebridSettings. */
export const DEBRID_SETTINGS_STORAGE_KEY = "settings:debrid";

/** Pre-ADR-0018 key: a bare Real-Debrid token. Read once and migrated. */
export const LEGACY_REAL_DEBRID_TOKEN_STORAGE_KEY = "settings:realDebridToken";

export function isDebridProviderId(value: unknown): value is DebridProviderId {
  return (
    typeof value === "string" &&
    (DEBRID_PROVIDER_IDS as readonly string[]).includes(value)
  );
}

/** Normalise a candidate setting: a known provider and a non-blank token. */
function valid(candidate: unknown): DebridSettings | null {
  if (candidate === null || typeof candidate !== "object") {
    return null;
  }
  const { provider, token } = candidate as Record<string, unknown>;
  if (!isDebridProviderId(provider) || typeof token !== "string") {
    return null;
  }
  const trimmed = token.trim();
  return trimmed === "" ? null : { provider, token: trimmed };
}

/**
 * Read the stored debrid setting. A legacy Real-Debrid token is migrated to
 * the new key on first read and the old key removed. `fallback` (e.g. a dev
 * `.env` value) is used only when nothing is stored, and is never persisted.
 */
export async function loadDebridSettings(
  storage: StorageAdapter,
  fallback?: Partial<DebridSettings>,
): Promise<DebridSettings | null> {
  const stored = valid(
    await storage.get<DebridSettings>(DEBRID_SETTINGS_STORAGE_KEY),
  );
  if (stored !== null) {
    return stored;
  }
  const legacy = await storage.get<string>(
    LEGACY_REAL_DEBRID_TOKEN_STORAGE_KEY,
  );
  if (legacy !== null) {
    const migrated = valid({ provider: "real-debrid", token: legacy });
    if (migrated !== null) {
      await storage.set(DEBRID_SETTINGS_STORAGE_KEY, migrated);
    }
    await storage.delete(LEGACY_REAL_DEBRID_TOKEN_STORAGE_KEY);
    if (migrated !== null) {
      return migrated;
    }
  }
  return valid(fallback ?? null);
}

/** Persist a setting, or clear it with null (also clears the legacy key). */
export async function saveDebridSettings(
  storage: StorageAdapter,
  settings: DebridSettings | null,
): Promise<void> {
  await storage.delete(LEGACY_REAL_DEBRID_TOKEN_STORAGE_KEY);
  const normalised = valid(settings);
  if (normalised === null) {
    await storage.delete(DEBRID_SETTINGS_STORAGE_KEY);
  } else {
    await storage.set(DEBRID_SETTINGS_STORAGE_KEY, normalised);
  }
}

/** Build the provider for a setting; undefined when none is configured. */
export function createDebridProvider(
  settings: DebridSettings | null,
  http: HttpAdapter,
): DebridProvider | undefined {
  if (settings === null) {
    return undefined;
  }
  switch (settings.provider) {
    case "real-debrid":
      return new RealDebridProvider({ http, token: settings.token });
    case "torbox":
      return new TorBoxProvider({ http, token: settings.token });
  }
}
