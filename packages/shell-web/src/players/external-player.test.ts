// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { externalOpen, externalPlayerRoute } from "./external-player";

const URL_IN = "https://cdn.example/a film.mkv?t=1&k=a;b#part";

describe("externalPlayerRoute", () => {
  it.each([
    ["Mozilla/5.0 (Linux; Android 16; Pixel) Chrome/140", 5, "chooser"],
    ["Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)", 5, "vlc"],
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 5, "vlc"], // an iPad
    ["Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", 0, "playlist"],
    ["Mozilla/5.0 (Windows NT 10.0; Win64; x64)", 10, "playlist"],
    ["Mozilla/5.0 (X11; Linux x86_64)", 0, "playlist"],
  ])("%s with %i touch points: %s", (userAgent, maxTouchPoints, route) => {
    expect(externalPlayerRoute({ userAgent, maxTouchPoints })).toBe(route);
  });
});

describe("externalOpen", () => {
  it("writes a playlist with one entry", () => {
    expect(externalOpen(URL_IN, "A Show: One\n· S1E2?", "playlist")).toEqual({
      route: "playlist",
      fileName: "A Show One · S1E2.m3u",
      text: "#EXTM3U\n#EXTINF:-1,A Show: One · S1E2?\nhttps://cdn.example/a%20film.mkv?t=1&k=a;b#part\n",
    });
  });

  it("names the file even when the title has nothing usable", () => {
    expect(externalOpen(URL_IN, "../?", "playlist")).toMatchObject({
      fileName: "video.m3u",
    });
  });

  it("asks Android for a video app, over the source's own scheme", () => {
    expect(externalOpen(URL_IN, "A; Film", "chooser")).toEqual({
      route: "chooser",
      href: "intent://cdn.example/a%20film.mkv?t=1&k=a;b#Intent;action=android.intent.action.VIEW;scheme=https;type=video/*;S.title=A%3B%20Film;end",
    });
    expect(externalOpen("http://cdn.example/a", "A", "chooser")).toMatchObject({
      href: expect.stringContaining("scheme=http;") as string,
    });
  });

  it("hands VLC the whole link on iPhone and iPad", () => {
    const target = externalOpen(URL_IN, "A Film", "vlc");
    expect(target.route === "vlc" && target.href).toBe(
      `vlc-x-callback://x-callback-url/stream?url=${encodeURIComponent("https://cdn.example/a%20film.mkv?t=1&k=a;b#part")}`,
    );
  });

  it("falls back to a file for links Android apps can't be asked for", () => {
    expect(externalOpen("rtmp://cdn.example/a", "A", "chooser").route).toBe(
      "playlist",
    );
    expect(externalOpen("not a\nlink", "A", "chooser")).toMatchObject({
      text: "#EXTM3U\n#EXTINF:-1,A\nnot%20a%20link\n",
    });
  });
});
