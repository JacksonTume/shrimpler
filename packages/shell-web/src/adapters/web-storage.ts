// SPDX-License-Identifier: AGPL-3.0-or-later
// localStorage-backed key-value store for small config (installed addons, tokens,
// continue-watching, IPTV source lists). Large datasets — the IPTV content-snapshot
// cache — use IdbStorageAdapter instead, since they would overflow localStorage's
// ~5 MB quota (§7.2, ADR-0006).
//
// The methods are `async` so that what localStorage throws (it is full, or
// blocked) is a rejected promise, which is what callers handle.

import type { StorageAdapter } from "@shrimpler/core";

const STORAGE_PREFIX = "shrimpler:";

export class WebStorageAdapter implements StorageAdapter {
  async get<T>(key: string): Promise<T | null> {
    const raw = window.localStorage.getItem(STORAGE_PREFIX + key);
    return raw === null ? null : (JSON.parse(raw) as T);
  }

  async set<T>(key: string, value: T): Promise<void> {
    window.localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(value));
  }

  async delete(key: string): Promise<void> {
    window.localStorage.removeItem(STORAGE_PREFIX + key);
  }

  async keys(prefix = ""): Promise<string[]> {
    const result: string[] = [];
    for (let i = 0; i < window.localStorage.length; i++) {
      const key = window.localStorage.key(i);
      if (key !== null && key.startsWith(STORAGE_PREFIX + prefix)) {
        result.push(key.slice(STORAGE_PREFIX.length));
      }
    }
    return result;
  }
}
