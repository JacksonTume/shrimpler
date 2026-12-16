// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §6.4 / ADR-0005, ADR-0018 — TorBox client, a DebridProvider. Collapses
// the torrent case into a direct URL (the player never sees a magnet):
// createtorrent → poll the torrent (myitem) until its files are ready → requestdl for
// one file. Lives in core but performs no fetch directly — the HttpAdapter and
// API key are injected, preserving core purity (ADR-0001). The key is
// user-supplied and stored locally by the shell (neutrality, §14.3).
//
// API shapes follow TorBox's v1 API: every reply is an envelope
// `{ success, error, detail, data }`; most endpoints take the key as a Bearer
// header, but `requestdl` only takes it as a `token` query parameter.

import type { HttpAdapter } from "../adapters/http";
import type { DebridProvider } from "./provider";
import { isVideoPath, magnetFromHash } from "./files";

export interface TorBoxProviderOptions {
  http: HttpAdapter;
  /** User's TorBox API key. */
  token: string;
  /** Per-request timeout handed to the HttpAdapter (default 15s). */
  timeoutMs?: number;
  /** Max re-checks while waiting for a cached torrent's files (default 6).
   *  Long downloads are out of scope, as with Real-Debrid (§13.3). */
  maxPolls?: number;
  /** Delay between poll attempts in ms (default 2s). */
  pollIntervalMs?: number;
  /** Injectable sleep so tests run without real timers. */
  wait?: (ms: number) => Promise<void>;
}

const API_BASE = "https://api.torbox.app/v1/api";

/** checkcached takes about 100 hashes per request. */
const CACHE_CHECK_BATCH = 100;

// --- TorBox response shapes (only the fields we map) -------------------------

interface TbEnvelope<T> {
  success: boolean;
  error?: string | null;
  detail?: string;
  data?: T | null;
}

interface TbCreated {
  torrent_id?: number;
  hash?: string;
}

interface TbFile {
  id: number;
  name?: string;
  short_name?: string;
  size?: number;
}

interface TbTorrent {
  id: number;
  download_finished?: boolean;
  download_present?: boolean;
  files?: TbFile[] | null;
}

function fileName(file: TbFile): string {
  return file.short_name ?? file.name ?? "";
}

/** TorBox file id to request: honour `fileIdx` as an index into the file
 *  list, else the largest video file (falling back to the largest file). */
function pickFileId(files: TbFile[], fileIdx?: number): number | null {
  if (files.length === 0) {
    return null;
  }
  if (fileIdx !== undefined && fileIdx >= 0 && fileIdx < files.length) {
    return files[fileIdx]!.id;
  }
  const videos = files.filter((f) => isVideoPath(fileName(f)));
  const pool = videos.length > 0 ? videos : files;
  return pool.reduce((largest, f) =>
    (f.size ?? 0) > (largest.size ?? 0) ? f : largest,
  ).id;
}

function isReady(torrent: TbTorrent | null): boolean {
  return (
    torrent !== null &&
    torrent.download_finished === true &&
    torrent.download_present !== false &&
    (torrent.files?.length ?? 0) > 0
  );
}

/** Cached hashes from a checkcached reply in either `object` format (keyed by
 *  hash) or `list` format (items carrying `hash`). */
function cachedHashes(data: unknown): string[] {
  if (Array.isArray(data)) {
    return data
      .map((item) =>
        item !== null && typeof item === "object"
          ? (item as { hash?: unknown }).hash
          : undefined,
      )
      .filter((hash): hash is string => typeof hash === "string");
  }
  if (data !== null && typeof data === "object") {
    return Object.keys(data);
  }
  return [];
}

function defaultWait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export class TorBoxProvider implements DebridProvider {
  readonly id = "torbox";
  private readonly timeoutMs: number;
  private readonly maxPolls: number;
  private readonly pollIntervalMs: number;
  private readonly wait: (ms: number) => Promise<void>;

  constructor(private readonly options: TorBoxProviderOptions) {
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.maxPolls = options.maxPolls ?? 6;
    this.pollIntervalMs = options.pollIntervalMs ?? 2_000;
    this.wait = options.wait ?? defaultWait;
  }

  private authHeaders(): Record<string, string> {
    return { authorization: `Bearer ${this.options.token}` };
  }

  /** GET an envelope and unwrap `data`; null on any HTTP or API failure. */
  private async get<T>(
    path: string,
    query: Record<string, string>,
    auth: "header" | "token" = "header",
  ): Promise<T | null> {
    const all =
      auth === "token" ? { ...query, token: this.options.token } : query;
    // Core is DOM-less (no URLSearchParams), so encode by hand.
    const qs = Object.entries(all)
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
      .join("&");
    const res = await this.options.http.get(`${API_BASE}${path}?${qs}`, {
      timeoutMs: this.timeoutMs,
      headers: auth === "header" ? this.authHeaders() : undefined,
    });
    if (!res.ok) {
      return null;
    }
    const body = await res.json<TbEnvelope<T>>();
    return body.success ? (body.data ?? null) : null;
  }

  private async getTorrent(torrentId: number): Promise<TbTorrent | null> {
    return this.get<TbTorrent>("/torrents/myitem", {
      id: String(torrentId),
      bypass_cache: "true",
    });
  }

  async resolve(input: {
    magnet?: string;
    infoHash?: string;
    url?: string;
    fileIdx?: number;
  }): Promise<{ url: string; cached: boolean } | null> {
    // TorBox resolves torrents only. A bare hoster link has nothing to
    // resolve here (StreamService already plays plain direct URLs as-is).
    const magnet =
      input.magnet ??
      (input.infoHash !== undefined
        ? magnetFromHash(input.infoHash)
        : undefined);
    if (magnet === undefined) {
      return null;
    }

    const res = await this.options.http.post(
      `${API_BASE}/torrents/createtorrent`,
      { magnet },
      { timeoutMs: this.timeoutMs, form: true, headers: this.authHeaders() },
    );
    if (!res.ok) {
      return null;
    }
    const created = await res.json<TbEnvelope<TbCreated>>();
    const torrentId = created.success ? created.data?.torrent_id : undefined;
    if (torrentId === undefined) {
      return null;
    }

    // Bounded poll: a cached torrent is ready almost at once; an uncached one
    // would download server-side, which we don't wait on (as with RD).
    let torrent = await this.getTorrent(torrentId);
    let polls = 0;
    while (!isReady(torrent) && polls < this.maxPolls) {
      await this.wait(this.pollIntervalMs);
      torrent = await this.getTorrent(torrentId);
      polls += 1;
    }
    if (torrent === null || !isReady(torrent)) {
      return null; // not cached yet — nothing to play
    }

    const fileId = pickFileId(torrent.files ?? [], input.fileIdx);
    if (fileId === null) {
      return null;
    }
    const url = await this.get<string>(
      "/torrents/requestdl",
      { torrent_id: String(torrentId), file_id: String(fileId) },
      "token",
    );
    return typeof url === "string" && url !== "" ? { url, cached: true } : null;
  }

  /** Best-effort cached check: any failure leaves hashes not-cached rather
   *  than throwing, so ranking degrades gracefully. */
  async checkCached(infoHashes: string[]): Promise<Record<string, boolean>> {
    const hashes = infoHashes.map((h) => h.toLowerCase());
    const result: Record<string, boolean> = {};
    for (const hash of hashes) {
      result[hash] = false;
    }
    for (let i = 0; i < hashes.length; i += CACHE_CHECK_BATCH) {
      const batch = hashes.slice(i, i + CACHE_CHECK_BATCH);
      try {
        const data = await this.get<unknown>("/torrents/checkcached", {
          hash: batch.join(","),
          format: "object",
        });
        for (const hash of cachedHashes(data)) {
          const key = hash.toLowerCase();
          if (key in result) {
            result[key] = true;
          }
        }
      } catch {
        // Best-effort: leave this batch not-cached.
      }
    }
    return result;
  }
}
