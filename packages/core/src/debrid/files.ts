// SPDX-License-Identifier: AGPL-3.0-or-later
// Helpers shared by the debrid providers: turning an info hash into a magnet
// and telling video files apart when a torrent holds several files.

const VIDEO_EXTENSIONS = [
  ".mp4",
  ".mkv",
  ".avi",
  ".mov",
  ".m4v",
  ".webm",
  ".ts",
  ".wmv",
  ".flv",
  ".mpg",
  ".mpeg",
];

export function magnetFromHash(infoHash: string): string {
  return `magnet:?xt=urn:btih:${infoHash}`;
}

export function isVideoPath(path: string): boolean {
  const lower = path.toLowerCase();
  return VIDEO_EXTENSIONS.some((ext) => lower.endsWith(ext));
}
