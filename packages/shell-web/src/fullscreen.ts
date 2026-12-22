// SPDX-License-Identifier: AGPL-3.0-or-later
// Full screen belongs to the page, so it lasts from one episode to the next
// through the source picker (ADR-0022). Leaving that flow has to end it.

export function isPageFullscreen(): boolean {
  return document.fullscreenElement != null;
}

export function leaveFullscreen(): void {
  if (isPageFullscreen()) void document.exitFullscreen().catch(() => {});
}
