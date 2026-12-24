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
const PROGRESS_PREFIX = "library/cw/";
const CACHE_PREFIX = "cache/";

type Fields = Record<string, unknown>;

function isRecord(value: unknown): value is Fields {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
const isText = (value: unknown): value is string => typeof value === "string";
const isNumber = (value: unknown): value is number => Number.isFinite(value);
const isListOf = (value: unknown, isItem: (item: unknown) => boolean) =>
  Array.isArray(value) && value.every(isItem);
const textOrNone = (value: unknown) => (isText(value) ? value : undefined);
const textsOrNone = (value: unknown) =>
  isListOf(value, isText) ? value : undefined;
/** Add-ons may send numbers as text, and those are stored as they came. */
function numberOrNone(value: unknown): number | undefined {
  const number = isText(value) && value.trim() !== "" ? Number(value) : value;
  return isNumber(number) ? number : undefined;
}
const numberOrZero = (value: unknown) => numberOrNone(value) ?? 0;

/** A record as it should be stored, or undefined when it can't be used. Only
 *  what the app can't do without is required. The rest came from add-ons,
 *  unchecked, so it is left out where it is wrong: one odd poster must not make
 *  a whole backup useless. */
type Read = (value: unknown, rest: string) => unknown;

/** The part all library records share. */
function readTitle(value: unknown) {
  if (!isRecord(value)) return undefined;
  const { id, type, name, poster } = value;
  if (!isText(id) || !isText(type)) return undefined;
  const title = {
    id,
    type,
    name: textOrNone(name),
    poster: textOrNone(poster),
  };
  return { title, fields: value, typedKey: `${type}/${id}` };
}

const readProgress: Read = (value, rest) => {
  const read = readTitle(value);
  if (read === undefined || read.title.id !== rest) return undefined;
  const { title, fields } = read;
  if (!isText(fields["playableId"])) return undefined;
  return {
    ...fields,
    ...title,
    positionSec: numberOrZero(fields["positionSec"]),
    durationSec: numberOrZero(fields["durationSec"]),
    updatedAt: numberOrZero(fields["updatedAt"]),
    season: numberOrNone(fields["season"]),
    episode: numberOrNone(fields["episode"]),
    availableAt: numberOrNone(fields["availableAt"]),
  };
};

const readWatched: Read = (value, rest) => {
  const read = readTitle(value);
  if (read === undefined || read.typedKey !== rest) return undefined;
  const { items } = read.fields;
  if (!isRecord(items)) return undefined;
  return {
    ...read.fields,
    ...read.title,
    items: Object.fromEntries(
      Object.entries(items).map(([id, at]) => [id, numberOrZero(at)]),
    ),
  };
};

const readSaved: Read = (value, rest) => {
  const read = readTitle(value);
  if (read === undefined || read.typedKey !== rest) return undefined;
  return {
    ...read.fields,
    ...read.title,
    year: numberOrNone(read.fields["year"]),
    addedAt: numberOrZero(read.fields["addedAt"]),
  };
};

function readAddon(value: unknown): unknown {
  if (!isRecord(value)) return undefined;
  const { manifestUrl, manifest } = value;
  if (!isText(manifestUrl) || !/^https?:\/\//i.test(manifestUrl)) {
    return undefined;
  }
  try {
    return {
      ...value,
      manifestUrl,
      manifest: parseManifest(manifest, manifestUrl),
      enabled: value["enabled"] !== false,
      addedAt: numberOrZero(value["addedAt"]),
      customName: textOrNone(value["customName"]),
      disabledResources: textsOrNone(value["disabledResources"]),
      hiddenCatalogs: textsOrNone(value["hiddenCatalogs"]),
    };
  } catch {
    return undefined;
  }
}

const readAddons: Read = (value) => {
  if (!Array.isArray(value)) return undefined;
  const addons = value.map(readAddon);
  return addons.includes(undefined) ? undefined : addons;
};

/** What goes in a backup, by key or key prefix, and how it is read (`rest` is
 *  the key after the prefix). The first match counts. */
const SECTIONS: readonly { prefix: string; read: Read }[] = [
  { prefix: ADDONS_KEY, read: readAddons },
  { prefix: PROGRESS_PREFIX, read: readProgress },
  { prefix: WATCHED_PREFIX, read: readWatched },
  { prefix: SAVED_PREFIX, read: readSaved },
  {
    prefix: "settings:iptv",
    read: (value) => (isListOf(value, isRecord) ? value : undefined),
  },
  { prefix: "settings:tmdbApiKey", read: textOrNone },
  { prefix: "settings:realDebridToken", read: textOrNone },
  // Whoever uses the others checks what is stored.
  { prefix: "settings:", read: (value) => value },
  { prefix: "player:", read: (value) => value },
];

const sectionOf = (key: string) =>
  SECTIONS.find(({ prefix }) => key.startsWith(prefix));

function readRecord(key: string, value: unknown): unknown {
  const section = sectionOf(key);
  return section?.read(value, key.slice(section.prefix.length));
}

async function readAll(storage: StorageAdapter): Promise<Fields> {
  const keys = (await storage.keys()).filter(
    (key) => sectionOf(key) !== undefined,
  );
  const entries = await Promise.all(
    keys.map(async (key) => [key, await storage.get<unknown>(key)] as const),
  );
  return Object.fromEntries(entries.filter(([, value]) => value !== null));
}

/** The title a library record is about: its key without the kind of record and,
 *  where the key has it, the type. */
function titleIdOf(key: string): string {
  const rest = key.slice(sectionOf(key)?.prefix.length);
  return key.startsWith(PROGRESS_PREFIX)
    ? rest
    : rest.slice(rest.indexOf("/") + 1);
}

/** The text of a backup file. It has the user's API keys and add-on links.
 *  Library records that can't be used are left out, and `leftOut` is how many
 *  titles those are about: one of them must not keep the rest from being saved.
 *  Throws rather than make a file that couldn't be
 *  restored for another reason. */
export async function createBackup(
  storage: StorageAdapter,
  now: number = Date.now(),
): Promise<{ text: string; leftOut: number }> {
  const data = await readAll(storage);
  const leftOut = new Set<string>();
  for (const [key, value] of Object.entries(data)) {
    if (!key.startsWith("library/") || readRecord(key, value) !== undefined) {
      continue;
    }
    delete data[key];
    leftOut.add(titleIdOf(key));
  }
  const backup: Backup = { createdAt: new Date(now).toISOString(), data };
  const text = JSON.stringify({ format: FORMAT, version: VERSION, ...backup });
  parseBackup(text);
  return { text, leftOut: leftOut.size };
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
    if (sectionOf(key) === undefined) continue; // not ours to write
    const record = readRecord(key, value);
    if (record === undefined) throw new BackupError("invalid");
    known[key] = record;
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
