// SPDX-License-Identifier: AGPL-3.0-or-later
// Debrid resolver seam (§6.4, ADR-0005). The provider is a user setting
// (ADR-0018): Real-Debrid and TorBox today; the seam stays generic for more.
export type { DebridProvider } from "./provider";
export { RealDebridProvider } from "./real-debrid";
export type { RealDebridProviderOptions } from "./real-debrid";
export { TorBoxProvider } from "./torbox";
export type { TorBoxProviderOptions } from "./torbox";
export {
  DEBRID_PROVIDER_IDS,
  DEBRID_SETTINGS_STORAGE_KEY,
  LEGACY_REAL_DEBRID_TOKEN_STORAGE_KEY,
  createDebridProvider,
  isDebridProviderId,
  loadDebridSettings,
  saveDebridSettings,
} from "./settings";
export type { DebridProviderId, DebridSettings } from "./settings";
