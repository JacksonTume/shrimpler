// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0028 — backup and restore. A backup is the stored records themselves, by
// storage key, limited to what the user made: caches are left out. A file is
// checked before anything is touched, because a wrong record (say, an add-on
// without a manifest) would keep the app from starting.

import type { StorageAdapter } from "../adapters/storage";
import { parseManifest } from "../addon/manifest";

export interface Backup {
  createdAt: string; // ISO date and time
  /** Stored values by storage key. */
  data: Record<string, unknown>;
}

/** What a backup holds, to show before restoring it. */
export interface BackupSummary {
  createdAt: number; // epoch ms
  addons: number;
  /** Titles in the library. */
  saved: number;
  /** Titles in the watch history. */
  watched: number;
}

export type BackupErrorReason =
  /** Not a backup of this app, or a damaged one. */
  | "invalid"
  /** Made by a newer version of the app. */
  | "too-new"
  /** The device couldn't store it; what was there has been put back. */
  | "not-stored";

export class BackupError extends Error {
  constructor(
    readonly reason: BackupErrorReason,
    options?: { cause?: unknown },
  ) {
    super(`Backup: ${reason}`, options);
    this.name = "BackupError";
  }
}

const FORMAT = "shrimpler-backup";
/** Raise it when an older app would misread the records. */
const VERSION = 1;

const ADDONS_KEY = "addons/installed";
const SAVED_PREFIX = "library/saved/";
const WATCHED_PREFIX = "library/watched/";
const CACHE_PREFIX = "cache/";

type Fields = Record<string, unknown>;

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const isText = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number => Number.isFinite(value);
const isListOf = (value: unknown, isItem: (item: unknown) => boolean) =>
  Array.isArray(value) && value.every(isItem);
const isMissingOr = (value: unknown, is: (value: unknown) => boolean) =>
  value === undefined || is(value);

/** The part all library records share. */
function isTitle(value: unknown): value is Fields & { id: string } {
  return (
    isRecord(value) &&
    isText(value["id"]) &&
    isText(value["type"]) &&
    isMissingOr(value["name"], isText) &&
    isMissingOr(value["poster"], isText)
  );
}

const typedKey = ({ type, id }: Fields) => `${String(type)}/${String(id)}`;

function isAddon(value: unknown): boolean {
  if (
    !isRecord(value) ||
    !isText(value["manifestUrl"]) ||
    !/^https?:\/\//i.test(value["manifestUrl"]) ||
    typeof value["enabled"] !== "boolean" ||
    !isMissingOr(value["customName"], isText) ||
    !isMissingOr(value["disabledResources"], (v) => isListOf(v, isText)) ||
    !isMissingOr(value["hiddenCatalogs"], (v) => isListOf(v, isText))
  ) {
    return false;
  }
  try {
    parseManifest(value["manifest"], value["manifestUrl"]);
    return true;
  } catch {
    return false;
  }
}

/** What goes in a backup: a key or key prefix, and what its values look like
 *  (`rest` is the key after the prefix). The first match counts. */
const SECTIONS: readonly {
  prefix: string;
  isValid: (value: unknown, rest: string) => boolean;
}[] = [
  { prefix: ADDONS_KEY, isValid: (value) => isListOf(value, isAddon) },
  {
    prefix: "library/cw/",
    isValid: (value, rest) =>
      isTitle(value) &&
      value.id === rest &&
      isText(value["playableId"]) &&
      isNumber(value["positionSec"]) &&
      isNumber(value["durationSec"]) &&
      isNumber(value["updatedAt"]) &&
      ["season", "episode", "availableAt"].every((field) =>
        isMissingOr(value[field], isNumber),
      ),
  },
  {
    prefix: WATCHED_PREFIX,
    isValid: (value, rest) =>
      isTitle(value) &&
      typedKey(value) === rest &&
      isRecord(value["items"]) &&
      Object.values(value["items"]).every(isNumber),
  },
  {
    prefix: SAVED_PREFIX,
    isValid: (value, rest) =>
      isTitle(value) &&
      typedKey(value) === rest &&
      isNumber(value["addedAt"]) &&
      isMissingOr(value["year"], isNumber),
  },
  {
    prefix: "settings:iptv",
    isValid: (value) => isListOf(value, isRecord),
  },
  { prefix: "settings:tmdbApiKey", isValid: isText },
  { prefix: "settings:realDebridToken", isValid: isText },
  // Whoever reads the others checks what is stored.
  { prefix: "settings:", isValid: () => true },
  { prefix: "player:", isValid: () => true },
];

const sectionOf = (key: string) =>
  SECTIONS.find(({ prefix }) => key.startsWith(prefix));

async function readAll(storage: StorageAdapter): Promise<Fields> {
  const keys = (await storage.keys()).filter(
    (key) => sectionOf(key) !== undefined,
  );
  const entries = await Promise.all(
    keys.map(async (key) => [key, await storage.get<unknown>(key)] as const),
  );
  return Object.fromEntries(entries.filter(([, value]) => value !== null));
}

/** The text of a backup file. It has the user's API keys and add-on links. */
export async function createBackup(
  storage: StorageAdapter,
  now: number = Date.now(),
): Promise<string> {
  const backup: Backup = {
    createdAt: new Date(now).toISOString(),
    data: await readAll(storage),
  };
  return JSON.stringify({ format: FORMAT, version: VERSION, ...backup });
}

/** Read a backup file. Throws a BackupError when it can't be used. */
export function parseBackup(text: string): Backup {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch (cause) {
    throw new BackupError("invalid", { cause });
  }
  if (
    !isRecord(file) ||
    file["format"] !== FORMAT ||
    !isNumber(file["version"])
  ) {
    throw new BackupError("invalid");
  }
  if (file["version"] > VERSION) throw new BackupError("too-new");
  const { createdAt, data } = file;
  if (
    !isText(createdAt) ||
    Number.isNaN(Date.parse(createdAt)) ||
    !isRecord(data)
  ) {
    throw new BackupError("invalid");
  }
  const known: Fields = {};
  for (const [key, value] of Object.entries(data)) {
    const section = sectionOf(key);
    if (section === undefined) continue; // not ours to write
    if (!section.isValid(value, key.slice(section.prefix.length))) {
      throw new BackupError("invalid");
    }
    known[key] = value;
  }
  return { createdAt, data: known };
}

export function summarizeBackup({ createdAt, data }: Backup): BackupSummary {
  const keys = Object.keys(data);
  const count = (prefix: string) =>
    keys.filter((key) => key.startsWith(prefix)).length;
  const addons = data[ADDONS_KEY];
  return {
    createdAt: Date.parse(createdAt),
    addons: Array.isArray(addons) ? addons.length : 0,
    saved: count(SAVED_PREFIX),
    watched: count(WATCHED_PREFIX),
  };
}

/**
 * Replace what is stored with a backup. The core has to be rebuilt afterwards.
 * If the backup can't be stored, everything is put back and it throws.
 */
export async function restoreBackup(
  storage: StorageAdapter,
  backup: Backup,
): Promise<void> {
  const before = await readAll(storage);
  const replace = async (from: Fields, to: Fields): Promise<void> => {
    // Clear first: there may not be room for both.
    for (const key of Object.keys(from)) await storage.delete(key);
    for (const [key, value] of Object.entries(to)) {
      await storage.set(key, value);
    }
  };
  try {
    // Cached details came from the add-ons that are being replaced.
    for (const key of await storage.keys(CACHE_PREFIX)) {
      await storage.delete(key);
    }
    await replace(before, backup.data);
  } catch (cause) {
    await replace(backup.data, before);
    throw new BackupError("not-stored", { cause });
  }
}
