// SPDX-License-Identifier: AGPL-3.0-or-later
// Resource endpoint client (§6.1): builds `GET {base}/{resource}/{type}/{id}
// [/{extra}].json` URLs and maps protocol response bodies to domain types.

import type { HttpAdapter } from "../adapters/http";
import type { CatalogExtra } from "../types/addon";
import type { ContentId, MediaType } from "../types/ids";
import type { EpisodeRef, MetaDetail, MetaPreview } from "../types/meta";
import type {
  PlayableSource,
  PlaybackKind,
  SubtitleTrack,
  VideoFile,
} from "../types/sources";
import { AddonTimeoutError, withTimeout } from "./timeout";

/** Encode a path segment, but keep ':' verbatim — ids like "tt1:1:5" travel raw. */
function encodeSegment(value: string): string {
  return encodeURIComponent(value).replace(/%3A/gi, ":");
}

/** Deterministic extra-props segment: `search=…&genre=…&skip=…`. */
export function encodeExtra(extra: CatalogExtra): string {
  const parts: string[] = [];
  if (extra.search !== undefined) {
    parts.push(`search=${encodeURIComponent(extra.search)}`);
  }
  if (extra.genre !== undefined) {
    parts.push(`genre=${encodeURIComponent(extra.genre)}`);
  }
  if (extra.skip !== undefined) {
    parts.push(`skip=${extra.skip}`);
  }
  return parts.join("&");
}

/** The extra segment that tells a subtitles addon which file is playing. */
function encodeVideoFile(file: VideoFile): string {
  return (["videoHash", "videoSize", "filename"] as const)
    .filter((name) => file[name] !== undefined)
    .map((name) => `${name}=${encodeURIComponent(String(file[name]))}`)
    .join("&");
}

/** The addon base URL is the manifest URL minus query/hash and last segment. */
export function buildResourceUrl(
  manifestUrl: string,
  resource: string,
  type: MediaType,
  id: string,
  extra?: CatalogExtra | string,
): string {
  const withoutQuery = manifestUrl.replace(/[?#].*$/, "");
  const base = withoutQuery.slice(0, withoutQuery.lastIndexOf("/"));
  const extraSegment =
    typeof extra === "string" ? extra : encodeExtra(extra ?? {});
  return (
    `${base}/${resource}/${encodeSegment(type)}/${encodeSegment(id)}` +
    (extraSegment === "" ? "" : `/${extraSegment}`) +
    ".json"
  );
}

/** The server answered, but not with a success status. */
export class HttpStatusError extends Error {
  readonly status: number;

  constructor(url: string, status: number) {
    super(`GET ${url} failed with status ${status}`);
    this.name = "HttpStatusError";
    this.status = status;
  }
}

async function getJson(
  http: HttpAdapter,
  url: string,
  timeoutMs: number,
): Promise<unknown> {
  const read = async (): Promise<unknown> => {
    const response = await http.get(url, { timeoutMs });
    if (!response.ok) {
      throw new HttpStatusError(url, response.status);
    }
    return response.json<unknown>(); // can stall as well
  };
  const label = `GET ${url}`;
  const request = read().catch((error: unknown) => {
    // The adapter was given the same time, and may be the first to stop.
    throw isAbort(error) ? new AddonTimeoutError(label, timeoutMs) : error;
  });
  return withTimeout(request, timeoutMs, label);
}

/** What `fetch` fails with when it is aborted. */
function isAbort(error: unknown): boolean {
  return isRecord(error) && error["name"] === "AbortError";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

export async function fetchCatalog(
  http: HttpAdapter,
  manifestUrl: string,
  type: MediaType,
  catalogId: string,
  timeoutMs: number,
  extra?: CatalogExtra,
): Promise<MetaPreview[]> {
  const url = buildResourceUrl(manifestUrl, "catalog", type, catalogId, extra);
  const body = await getJson(http, url, timeoutMs);
  const metas = isRecord(body) ? body["metas"] : undefined;
  if (!Array.isArray(metas)) {
    throw new Error(`GET ${url} returned no "metas" array`);
  }
  return metas.filter(
    (m): m is MetaPreview =>
      isRecord(m) &&
      typeof m["id"] === "string" &&
      typeof m["name"] === "string",
  );
}

/** The protocol calls an episode's name `title`. Some addons send `name`, or
 *  both, in which case the standard one counts. */
function toEpisode(video: unknown): EpisodeRef {
  const { title, name, ...rest } = video as Record<string, unknown>;
  return {
    ...(rest as unknown as EpisodeRef),
    name: nonEmptyText(title) ?? nonEmptyText(name),
  };
}

export async function fetchMeta(
  http: HttpAdapter,
  manifestUrl: string,
  type: MediaType,
  id: ContentId,
  timeoutMs: number,
): Promise<MetaDetail | null> {
  const url = buildResourceUrl(manifestUrl, "meta", type, id);
  const body = await getJson(http, url, timeoutMs);
  const meta = isRecord(body) ? body["meta"] : undefined;
  if (isRecord(meta) && typeof meta["id"] === "string") {
    const detail = meta as unknown as MetaDetail;
    const videos = meta["videos"];
    return Array.isArray(videos)
      ? { ...detail, videos: videos.filter(isRecord).map(toEpisode) }
      : detail;
  }
  return null;
}

/** Protocol stream object — only the fields the pipeline consumes. */
interface ProtocolStream {
  url?: string;
  infoHash?: string;
  fileIdx?: number;
  name?: unknown;
  description?: unknown;
  title?: unknown; // the older name for `description`
  behaviorHints?: {
    notWebReady?: boolean;
    bingeGroup?: string;
    filename?: unknown;
    videoHash?: unknown;
    videoSize?: unknown;
  };
  subtitles?: unknown;
}

function parseSubtitleTracks(value: unknown): SubtitleTrack[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (s): s is SubtitleTrack =>
      isRecord(s) &&
      typeof s["url"] === "string" &&
      typeof s["lang"] === "string",
  );
}

function nonEmptyText(value: unknown): string | undefined {
  const text = typeof value === "string" ? value.trim() : "";
  return text === "" ? undefined : text;
}

function positiveNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

/** The stream's short name, then its details, one per line. Addons split what
 *  matters (quality, size, codecs) between the two, so keep both. */
function streamText(stream: ProtocolStream): string | undefined {
  const name = nonEmptyText(stream.name);
  const details =
    nonEmptyText(stream.description) ?? nonEmptyText(stream.title);
  if (name === undefined || details === undefined || name === details) {
    return details ?? name;
  }
  return `${name}\n${details}`;
}

function toPlayableSource(
  stream: ProtocolStream,
  kind: PlaybackKind,
  addonId: string,
  index: number,
): PlayableSource | null {
  const isMagnet = stream.url !== undefined && stream.url.startsWith("magnet:");
  const url = isMagnet ? undefined : stream.url;
  const magnet = isMagnet ? stream.url : undefined;
  if (
    url === undefined &&
    magnet === undefined &&
    stream.infoHash === undefined
  ) {
    // External/unsupported source (e.g. ytId-only) — nothing we can play.
    return null;
  }
  const id =
    stream.infoHash !== undefined
      ? `${stream.infoHash}:${stream.fileIdx ?? 0}`
      : (url ?? magnet ?? `${addonId}#${index}`);
  return {
    id,
    kind,
    url,
    magnet,
    infoHash: stream.infoHash,
    fileIdx: stream.fileIdx,
    title: streamText(stream),
    behaviorHints:
      stream.behaviorHints === undefined
        ? undefined
        : {
            notWebReady: stream.behaviorHints.notWebReady,
            bingeGroup: stream.behaviorHints.bingeGroup,
            filename: nonEmptyText(stream.behaviorHints.filename),
            videoHash: nonEmptyText(stream.behaviorHints.videoHash),
            videoSize: positiveNumber(stream.behaviorHints.videoSize),
          },
    subtitles: parseSubtitleTracks(stream.subtitles),
    source: addonId,
  };
}

export async function fetchStreams(
  http: HttpAdapter,
  manifestUrl: string,
  type: MediaType,
  id: ContentId,
  timeoutMs: number,
  addonId: string,
): Promise<PlayableSource[]> {
  const url = buildResourceUrl(manifestUrl, "stream", type, id);
  const body = await getJson(http, url, timeoutMs);
  const streams = isRecord(body) ? body["streams"] : undefined;
  if (!Array.isArray(streams)) {
    throw new Error(`GET ${url} returned no "streams" array`);
  }
  const kind: PlaybackKind =
    type === "tv" || type === "channel" ? "live" : "vod";
  const sources: PlayableSource[] = [];
  streams.forEach((raw, index) => {
    if (!isRecord(raw)) {
      return;
    }
    const source = toPlayableSource(
      raw as ProtocolStream,
      kind,
      addonId,
      index,
    );
    if (source !== null) {
      sources.push(source);
    }
  });
  return sources;
}

export async function fetchSubtitles(
  http: HttpAdapter,
  manifestUrl: string,
  type: MediaType,
  id: ContentId,
  timeoutMs: number,
  file: VideoFile = {},
): Promise<SubtitleTrack[]> {
  const plainUrl = buildResourceUrl(manifestUrl, "subtitles", type, id);
  const extra = encodeVideoFile(file);
  const url = buildResourceUrl(manifestUrl, "subtitles", type, id, extra);
  const ask = async (): Promise<unknown> => {
    try {
      return await getJson(http, url, timeoutMs);
    } catch (error) {
      // Addons made of plain files only have the address without extras. What
      // the other one gives differs: a 404, a web page, or in a browser a
      // failed request (a 404 without CORS headers).
      if (url === plainUrl || error instanceof AddonTimeoutError) throw error;
      return getJson(http, plainUrl, timeoutMs);
    }
  };
  // Both together get the time of one.
  const body = await withTimeout(ask(), timeoutMs, `GET ${url}`);
  const subtitles = isRecord(body) ? body["subtitles"] : undefined;
  return parseSubtitleTracks(subtitles);
}

export { getJson };
