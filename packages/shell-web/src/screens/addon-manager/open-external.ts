// SPDX-License-Identifier: AGPL-3.0-or-later
/** Open an add-on's own web page in a new tab, with no link back to the app. */
export function openExternal(url: string): void {
  window.open(url, "_blank", "noopener,noreferrer");
}
