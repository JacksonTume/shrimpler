// SPDX-License-Identifier: AGPL-3.0-or-later
// Follow a link from code: a file to save, or an address another app handles.

export function clickLink(href: string, download?: string): void {
  const link = document.createElement("a");
  link.href = href;
  if (download !== undefined) link.download = download;
  link.click();
}

export function downloadText(name: string, text: string, type: string): void {
  const url = URL.createObjectURL(new Blob([text], { type }));
  clickLink(url, name);
  // The browser reads it after this returns.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
