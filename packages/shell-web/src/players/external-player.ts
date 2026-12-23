// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0029 — hand a resolved source to a video player outside the browser. A
// web page can't start a desktop program, but a playlist file opens in whichever
// player the system uses for them. Phones do let a page open an app.

export type ExternalPlayerRoute = "chooser" | "vlc" | "playlist";

export type ExternalOpen =
  | { route: "chooser" | "vlc"; href: string }
  | { route: "playlist"; fileName: string; text: string };

export function externalPlayerRoute(
  device: Pick<Navigator, "userAgent" | "maxTouchPoints"> = navigator,
): ExternalPlayerRoute {
  const { userAgent, maxTouchPoints } = device;
  if (/Android/i.test(userAgent)) return "chooser";
  // An iPad says it is a Mac, but no Mac has a touch screen.
  const isTouchMac = /Macintosh/.test(userAgent) && maxTouchPoints > 1;
  return isTouchMac || /iPhone|iPad|iPod/.test(userAgent) ? "vlc" : "playlist";
}

/** A name that every system accepts for a file. */
function fileNameFor(title: string): string {
  const name = title
    .replace(/[\\/:*?"<>|\u0000-\u001f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100)
    .replace(/^[. ]+|[. ]+$/g, "");
  return `${name === "" ? "video" : name}.m3u`;
}

export function externalOpen(
  url: string,
  title: string,
  route: ExternalPlayerRoute,
): ExternalOpen {
  // Normalised, so nothing in it can break out of the formats below.
  const { href, protocol } = URL.canParse(url)
    ? new URL(url)
    : { href: url.replace(/\s+/g, "%20"), protocol: "" };
  if (route === "vlc") {
    return {
      route,
      href: `vlc-x-callback://x-callback-url/stream?url=${encodeURIComponent(href)}`,
    };
  }
  if (route === "chooser" && /^https?:$/.test(protocol)) {
    const address = href.slice(protocol.length).replace(/#.*$/, "");
    const intent = [
      "Intent",
      "action=android.intent.action.VIEW",
      `scheme=${protocol.slice(0, -1)}`,
      "type=video/*",
      `S.title=${encodeURIComponent(title)}`,
      "end",
    ].join(";");
    return { route, href: `intent:${address}#${intent}` };
  }
  const line = title.replace(/\s+/g, " ").trim();
  return {
    route: "playlist",
    fileName: fileNameFor(title),
    text: `#EXTM3U\n#EXTINF:-1,${line}\n${href}\n`,
  };
}
