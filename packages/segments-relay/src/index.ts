// SPDX-License-Identifier: AGPL-3.0-or-later
// ADR-0035 — a relay between the web app and IntroDB, which lets no website but
// its own read its answers. It passes on one lookup and nothing else, and only
// for the listed websites, so that it is of no use as an open proxy. Written
// with web standards only; `fetch(request, env)` is how Cloudflare Workers
// calls it.

const UPSTREAM = "https://api.introdb.app/segments";
/** Less than the app waits, so that it gets an answer. */
const TIMEOUT_MS = 7000;
const MAX_AGE_SEC = 60 * 60;

export interface RelayEnv {
  /** The addresses the app is served from, separated by commas, such as
   *  "https://player.example". */
  ALLOWED_ORIGINS?: string;
}

function allowedOrigins({ ALLOWED_ORIGINS = "" }: RelayEnv): string[] {
  return ALLOWED_ORIGINS.split(",")
    .map((origin) => origin.trim().replace(/\/+$/, ""))
    .filter((origin) => origin !== "");
}

/** The lookup, rebuilt from the parts that are allowed; null if one is wrong. */
function upstreamUrl(params: URLSearchParams): string | null {
  const imdbId = params.get("imdb_id") ?? "";
  const season = params.get("season") ?? "";
  const episode = params.get("episode") ?? "";
  const isNumber = (text: string) => /^[1-9]\d{0,4}$/.test(text);
  if (!/^tt\d{1,10}$/.test(imdbId) || !isNumber(season) || !isNumber(episode)) {
    return null;
  }
  return `${UPSTREAM}?imdb_id=${imdbId}&season=${season}&episode=${episode}`;
}

export async function handleRequest(
  request: Request,
  env: RelayEnv,
): Promise<Response> {
  const origin = request.headers.get("origin");
  if (origin === null || !allowedOrigins(env).includes(origin)) {
    return new Response("Origin not allowed", {
      status: 403,
      headers: { vary: "Origin" },
    });
  }
  const reply = (
    body: string,
    status: number,
    headers: Record<string, string> = {},
  ) =>
    new Response(body, {
      status,
      headers: {
        "access-control-allow-origin": origin,
        vary: "Origin",
        ...headers,
      },
    });

  const { pathname, searchParams } = new URL(request.url);
  if (pathname !== "/segments") return reply("Not found", 404);
  if (request.method !== "GET") {
    return reply("Method not allowed", 405, { allow: "GET" });
  }
  const url = upstreamUrl(searchParams);
  if (url === null) return reply("Bad request", 400);

  try {
    // A new request: nothing about the viewer is copied into it.
    const response = await fetch(url, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok && response.status !== 404) {
      return reply("IntroDB failed", 502);
    }
    const body = await response.text();
    return reply(body, response.status, {
      "content-type": "application/json; charset=utf-8",
      "cache-control": `private, max-age=${MAX_AGE_SEC}`,
    });
  } catch {
    return reply("IntroDB can't be reached", 502);
  }
}

export default { fetch: handleRequest };
