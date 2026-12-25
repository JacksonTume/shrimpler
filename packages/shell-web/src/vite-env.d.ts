// SPDX-License-Identifier: AGPL-3.0-or-later
/// <reference types="vite/client" />

// Typed env vars (augments vite/client's ImportMetaEnv). User-supplied and
// never committed — see .env.example and composition-root.ts.
interface ImportMetaEnv {
  readonly VITE_TMDB_API_KEY?: string;
  /** Debrid service id ("real-debrid" | "torbox") and its API key. */
  readonly VITE_DEBRID_PROVIDER?: string;
  readonly VITE_DEBRID_TOKEN?: string;
  /** Older Real-Debrid-only form; used when VITE_DEBRID_PROVIDER is unset. */
  readonly VITE_REALDEBRID_TOKEN?: string;
  /** Opt in to the IPTV/EPG subsystem ("true"); off otherwise — see features.ts. */
  readonly VITE_IPTV_ENABLED?: string;
  /** Address of a segments relay, for "Skip intro" — see features.ts. */
  readonly VITE_SEGMENTS_URL?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
