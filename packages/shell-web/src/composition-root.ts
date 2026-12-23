// SPDX-License-Identifier: AGPL-3.0-or-later
// Spec §7.3 — the web shell's composition root: wires concrete browser
// adapters into the pure core. This is the only place the shell and core meet.

import {
  createCore,
  createDebridProvider,
  isDebridProviderId,
  loadDebridSettings,
  TmdbProvider,
} from "@shrimpler/core";
import type {
  Core,
  DebridProvider,
  DebridSettings,
  HttpAdapter,
  HttpOpts,
  HttpResponse,
  MetadataProvider,
  StorageAdapter,
} from "@shrimpler/core";
import { TMDB_API_KEY_STORAGE_KEY } from "@shrimpler/shared-ui";
import { Html5VideoPlayerAdapter } from "./players/html5-video";
import { IdbStorageAdapter } from "./adapters/idb-storage";
import { isIptvEnabled } from "./features";
import { createCodecSupport } from "./players/codec-support";

const STORAGE_PREFIX = "shrimpler:";

/** url-encode a flat string map as an application/x-www-form-urlencoded body. */
function encodeForm(params: Record<string, string>): string {
  return Object.entries(params)
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");
}

// localStorage-backed key-value store for small config (installed addons, tokens,
// continue-watching, IPTV source lists). Large datasets — the IPTV content-snapshot
// cache — use IdbStorageAdapter instead (wired as iptvCacheStorage below), since
// they would overflow localStorage's ~5 MB quota (§7.2, ADR-0006).
class WebStorageAdapter implements StorageAdapter {
  get<T>(key: string): Promise<T | null> {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
    return Promise.resolve(raw === null ? null : (JSON.parse(raw) as T));
  }

  set<T>(key: string, value: T): Promise<void> {
    window.localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
    return Promise.resolve();
  }

  delete(key: string): Promise<void> {
    window.localStorage.removeItem(STORAGE_PREFIX + key);
    return Promise.resolve();
  }

  keys(prefix = ""): Promise<string[]> {
    const result: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key !== null && key.startsWith(STORAGE_PREFIX + prefix)) {
        result.push(key.slice(STORAGE_PREFIX.length));
      }
    }
    return Promise.resolve(result);
  }
}

// fetch-backed; §7.2 notes TV web runtimes have CORS/cert quirks — this class
// is the single place to handle them when Tizen/webOS packaging lands (Phase 3).
class FetchHttpAdapter implements HttpAdapter {
  get(url: string, opts?: HttpOpts): Promise<HttpResponse> {
    return this.request(url, { method: "GET" }, opts);
  }

  post(url: string, body: unknown, opts?: HttpOpts): Promise<HttpResponse> {
    // Form-encoded when the caller asks (debrid REST APIs need it); otherwise
    // JSON as before. A Record<string,string> body is url-encoded; a string
    // body is sent as-is (already encoded).
    const init = opts?.form
      ? {
          method: "POST",
          body:
            typeof body === "string"
              ? body
              : encodeForm(body as Record<string, string>),
          headers: {
            "content-type": "application/x-www-form-urlencoded",
          },
        }
      : {
          method: "POST",
          body: JSON.stringify(body),
          headers: { "content-type": "application/json" },
        };
    return this.request(url, init, opts);
  }

  // §8.2 — stream a body as decoded UTF-8 text chunks so core can parse a large
  // XMLTV EPG incrementally. Inflates a `.gz` file body here (the browser only
  // auto-decodes Content-Encoding, not a gzipped *file*); Content-Encoding gzip is
  // already handled by fetch. Breaking out of the consumer's loop cancels the
  // reader, which aborts the fetch.
  async *getTextStream(url: string, opts?: HttpOpts): AsyncIterable<string> {
    const controller = new AbortController();
    const timer =
      opts?.timeoutMs !== undefined
        ? setTimeout(() => controller.abort(), opts.timeoutMs)
        : undefined;
    try {
      const response = await fetch(url, {
        method: "GET",
        headers: opts?.headers,
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`Request failed (${response.status})`);
      }
      if (response.body === null) {
        const text = await response.text();
        if (text !== "") yield text;
        return;
      }
      const contentType = response.headers.get("content-type") ?? "";
      const isGzipFile = /\.gz(\?|#|$)/i.test(url) || /gzip/i.test(contentType);
      // TS's lib types declare DecompressionStream/TextDecoderStream with a
      // WritableStream<BufferSource>, which doesn't unify with
      // ReadableStream<Uint8Array> under pipeThrough (a known lib gap) — cast each
      // transform to the pair type it actually behaves as.
      let bytes: ReadableStream<Uint8Array> = response.body;
      if (isGzipFile && typeof DecompressionStream !== "undefined") {
        bytes = bytes.pipeThrough(
          new DecompressionStream("gzip") as unknown as ReadableWritablePair<
            Uint8Array,
            Uint8Array
          >,
        );
      }
      const reader = bytes
        .pipeThrough(
          new TextDecoderStream() as unknown as ReadableWritablePair<
            string,
            Uint8Array
          >,
        )
        .getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value !== undefined && value !== "") yield value;
        }
      } finally {
        await reader.cancel().catch(() => undefined);
      }
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private async request(
    url: string,
    init: RequestInit & { headers?: Record<string, string> },
    opts?: HttpOpts,
  ): Promise<HttpResponse> {
    const controller = new AbortController();
    const timer =
      opts?.timeoutMs !== undefined
        ? setTimeout(() => controller.abort(), opts.timeoutMs)
        : undefined;
    try {
      const response = await fetch(url, {
        ...init,
        headers: { ...init.headers, ...opts?.headers },
        signal: controller.signal,
      });
      return {
        status: response.status,
        ok: response.ok,
        text: () => response.text(),
        json: <T>() => response.json() as Promise<T>,
      };
    } finally {
      if (timer !== undefined) {
        clearTimeout(timer);
      }
    }
  }
}

// TMDB metadata fallback (§5). The key is user-supplied and never committed
// (neutrality, §14.3). A key entered at runtime via the Settings screen is
// persisted through the StorageAdapter and takes precedence; in dev a
// git-ignored .env (VITE_TMDB_API_KEY, see .env.example) is the fallback.
// Because createCore takes providers at construction, applying a new key means
// rebuilding the core (see main.tsx reloadCore). Absent key → no provider →
// the app still runs on addon meta alone.
async function metadataProviders(
  http: HttpAdapter,
  storage: StorageAdapter,
): Promise<MetadataProvider[]> {
  const stored = await storage.get<string>(TMDB_API_KEY_STORAGE_KEY);
  const apiKey = stored ?? import.meta.env.VITE_TMDB_API_KEY;
  return apiKey === undefined || apiKey === ""
    ? []
    : [new TmdbProvider({ http, apiKey })];
}

/** Dev fallback from a git-ignored .env: VITE_DEBRID_PROVIDER + _TOKEN, or
 *  the older VITE_REALDEBRID_TOKEN. Never persisted. */
function envDebridSettings(): Partial<DebridSettings> | undefined {
  const env = import.meta.env;
  if (isDebridProviderId(env.VITE_DEBRID_PROVIDER)) {
    return { provider: env.VITE_DEBRID_PROVIDER, token: env.VITE_DEBRID_TOKEN };
  }
  if (env.VITE_REALDEBRID_TOKEN !== undefined) {
    return { provider: "real-debrid", token: env.VITE_REALDEBRID_TOKEN };
  }
  return undefined;
}

// Debrid resolver (§6.4, ADR-0018). The service and its key are user-supplied
// and never committed (§14.3): a setting saved via the Settings screen is
// persisted through the StorageAdapter and takes precedence; in dev a
// git-ignored .env is the fallback. Applying a change rebuilds the core
// (reloadCore). None → the stream picker still lists/ranks, but torrent
// sources can't be resolved.
async function debridProvider(
  http: HttpAdapter,
  storage: StorageAdapter,
): Promise<DebridProvider | undefined> {
  const settings = await loadDebridSettings(storage, envDebridSettings());
  return createDebridProvider(settings, http);
}

// Async because the addon engine loads persisted state at startup (see
// createCore / createAddonEngine) and the TMDB key is read from storage. The
// shell awaits this before first render, and again on each reloadCore.
export async function createWebCore(): Promise<Core> {
  const http = new FetchHttpAdapter();
  const storage = new WebStorageAdapter();
  return createCore({
    storage,
    http,
    // Off by default (features.ts): no internal IPTV addon and no background
    // playlist/EPG refresh, so dev builds stay off real subscription servers.
    features: { iptv: isIptvEnabled() },
    // Large IPTV content snapshots go to IndexedDB (localStorage would overflow);
    // it falls back to `storage` if IndexedDB is unavailable (ADR-0006).
    iptvCacheStorage: new IdbStorageAdapter(storage),
    playerFactory: () => new Html5VideoPlayerAdapter(),
    canPlayCodec: createCodecSupport(),
    providers: await metadataProviders(http, storage),
    debrid: await debridProvider(http, storage),
    // Seed of the §13.6 debug channel: surface skipped/failed addons in dev
    // without committing to a UI. Raw engine messages stay out of the product
    // UI (ADR-0007); this is the developer console only.
    onError: import.meta.env.DEV
      ? (error) => console.warn("[addon-engine]", error)
      : undefined,
  });
}
