// SPDX-License-Identifier: AGPL-3.0-or-later
// Manifest URL normalization and lenient manifest validation (§6.1).
// Lenient by decision: only the fields the engine actually needs are
// required (id, name, version, resources, types); catalogs defaults to [];
// unknown fields pass through untouched.

import type {
  AddonBehaviorHints,
  AddonManifest,
  AddonPreview,
  CatalogDef,
  InstalledAddon,
  ResourceName,
  ResourceObject,
} from "../types/addon";
import type { ContentId, MediaType } from "../types/ids";

/** Why an addon couldn't be added, so the UI can say something useful. */
export type AddonInstallErrorReason =
  /** The text isn't a web link at all. */
  | "invalid-link"
  /** Nothing usable answered at that address. */
  | "unreachable"
  /** Something answered, but it isn't an addon manifest. */
  | "not-an-addon"
  /** Another installed addon already uses that link. */
  | "duplicate"
  /** The addon to change is not (or no longer) installed. */
  | "not-installed"
  | "unknown";

export class AddonInstallError extends Error {
  readonly manifestUrl: string;
  readonly reason: AddonInstallErrorReason;

  constructor(
    message: string,
    manifestUrl: string,
    options?: { cause?: unknown; reason?: AddonInstallErrorReason },
  ) {
    super(message, options);
    this.reason = options?.reason ?? "unknown";
    this.name = "AddonInstallError";
    this.manifestUrl = manifestUrl;
  }
}

const RESOURCE_NAMES: readonly ResourceName[] = [
  "catalog",
  "meta",
  "stream",
  "subtitles",
];

/**
 * Trim and convert the ecosystem's stremio:// deep-link scheme to https://;
 * otherwise the URL is fetched exactly as given. Throws on non-http(s) URLs.
 */
export function normalizeManifestUrl(input: string): string {
  const trimmed = input.trim();
  const normalized = /^stremio:\/\//i.test(trimmed)
    ? trimmed.replace(/^stremio:\/\//i, "https://")
    : trimmed;
  if (!/^https?:\/\/.+/i.test(normalized)) {
    throw new AddonInstallError(
      `Not an http(s) or stremio:// URL: ${input}`,
      trimmed,
      { reason: "invalid-link" },
    );
  }
  return normalized;
}

const LOCAL_HOST = /^(localhost|\d{1,3}(\.\d{1,3}){3})(?=[:/?#]|$)/i;
const BARE_HOST = /^[^\s/?#:@]+(:\d+)?(?=[/?#]|$)/;

/**
 * Turn whatever the user pasted into a manifest URL (ADR-0021). On top of
 * normalizeManifestUrl it accepts a link with no scheme, the addon's home page,
 * and its `/configure` page. A path that already names a .json file is kept
 * exactly as given. Only for new input: stored URLs are identities and must
 * go through normalizeManifestUrl, which never rewrites the path.
 */
export function resolveAddonLink(input: string): string {
  let link = input.trim();
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(link)) {
    const host = BARE_HOST.exec(link)?.[0] ?? "";
    if (LOCAL_HOST.test(link)) {
      link = `http://${link}`;
    } else if (host.includes(".")) {
      link = `https://${link}`;
    }
  }
  const url = normalizeManifestUrl(link).replace(
    /(\.json)\/+(?=[?#]|$)/i,
    "$1",
  );
  if (/\s/.test(url)) {
    throw new AddonInstallError(`Not a single link: ${input}`, url, {
      reason: "invalid-link",
    });
  }
  const path = url.replace(/[?#].*$/, "");
  if (/\.json$/i.test(path)) {
    return url;
  }
  const query = /\?[^#]*/.exec(url)?.[0] ?? "";
  const base = path.replace(/\/+$/, "").replace(/\/configure$/i, "");
  return `${base}/manifest.json${query}`;
}

/** The addon's own settings page, or null when it doesn't declare one. */
export function addonConfigureUrl(addon: AddonPreview): string | null {
  const hints = addon.manifest.behaviorHints;
  if (hints?.configurable !== true && hints?.configurationRequired !== true) {
    return null;
  }
  const path = addon.manifestUrl.replace(/[?#].*$/, "");
  return `${path.slice(0, path.lastIndexOf("/"))}/configure`;
}

/** The name to show: the user's own if they set one. */
export function addonDisplayName(addon: InstalledAddon): string {
  return addon.customName ?? addon.manifest.name;
}

/** Identifies a catalog within one addon (see InstalledAddon.hiddenCatalogs). */
export function catalogKey(catalog: Pick<CatalogDef, "type" | "id">): string {
  return `${catalog.type}/${catalog.id}`;
}

/** The resources a manifest declares, each once, in a fixed order. */
export function declaredResources(manifest: AddonManifest): ResourceName[] {
  const names = new Set(
    manifest.resources.map((r) => (typeof r === "string" ? r : r.name)),
  );
  return RESOURCE_NAMES.filter((name) => names.has(name));
}

/** Has the user left this resource on? (Says nothing about the manifest.) */
export function isResourceEnabled(
  addon: InstalledAddon,
  resource: ResourceName,
): boolean {
  return addon.disabledResources?.includes(resource) !== true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.length > 0;
}

function isResourceName(value: unknown): value is ResourceName {
  return (RESOURCE_NAMES as readonly unknown[]).includes(value);
}

function parseResources(value: unknown): (ResourceName | ResourceObject)[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const resources: (ResourceName | ResourceObject)[] = [];
  for (const entry of value) {
    if (isResourceName(entry)) {
      resources.push(entry);
    } else if (isRecord(entry) && isResourceName(entry["name"])) {
      resources.push({
        name: entry["name"],
        types: Array.isArray(entry["types"])
          ? entry["types"].filter(isNonEmptyString)
          : undefined,
        idPrefixes: Array.isArray(entry["idPrefixes"])
          ? entry["idPrefixes"].filter(isNonEmptyString)
          : undefined,
      });
    }
    // Anything else is silently dropped (lenient).
  }
  return resources;
}

function parseCatalogs(value: unknown): CatalogDef[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const catalogs: CatalogDef[] = [];
  for (const entry of value) {
    if (
      isRecord(entry) &&
      isNonEmptyString(entry["type"]) &&
      isNonEmptyString(entry["id"])
    ) {
      catalogs.push(entry as unknown as CatalogDef);
    }
  }
  return catalogs;
}

function parseBehaviorHints(value: unknown): AddonBehaviorHints | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  return {
    ...value,
    configurable: value["configurable"] === true,
    configurationRequired: value["configurationRequired"] === true,
  };
}

/** Validate a fetched manifest body. Throws AddonInstallError when unusable. */
export function parseManifest(
  value: unknown,
  manifestUrl: string,
): AddonManifest {
  if (!isRecord(value)) {
    throw new AddonInstallError("Manifest is not a JSON object", manifestUrl, {
      reason: "not-an-addon",
    });
  }
  for (const field of ["id", "name", "version"] as const) {
    if (!isNonEmptyString(value[field])) {
      throw new AddonInstallError(
        `Manifest is missing required field "${field}"`,
        manifestUrl,
        { reason: "not-an-addon" },
      );
    }
  }
  const resources = parseResources(value["resources"]);
  if (resources.length === 0) {
    throw new AddonInstallError(
      "Manifest declares no usable resources",
      manifestUrl,
      { reason: "not-an-addon" },
    );
  }
  const types = Array.isArray(value["types"])
    ? value["types"].filter(isNonEmptyString)
    : [];
  if (types.length === 0) {
    throw new AddonInstallError("Manifest declares no types", manifestUrl, {
      reason: "not-an-addon",
    });
  }
  return {
    // Preserve unknown fields verbatim (lenient) …
    ...(value as object),
    // … but expose the validated shapes for the fields the engine reads.
    id: value["id"] as string,
    name: value["name"] as string,
    version: value["version"] as string,
    resources,
    types,
    idPrefixes: Array.isArray(value["idPrefixes"])
      ? value["idPrefixes"].filter(isNonEmptyString)
      : undefined,
    catalogs: parseCatalogs(value["catalogs"]),
    description: isNonEmptyString(value["description"])
      ? value["description"]
      : undefined,
    logo:
      isNonEmptyString(value["logo"]) && /^https?:\/\//i.test(value["logo"])
        ? value["logo"]
        : undefined,
    behaviorHints: parseBehaviorHints(value["behaviorHints"]),
  };
}

/**
 * The effective capability of a manifest for one resource: an object entry's
 * own types/idPrefixes narrow the manifest-level ones; a string entry
 * inherits them.
 */
function resourceCapability(
  manifest: AddonManifest,
  resource: ResourceName,
): { types: MediaType[]; idPrefixes?: string[] } | null {
  for (const entry of manifest.resources) {
    if (typeof entry === "string") {
      if (entry === resource) {
        return { types: manifest.types, idPrefixes: manifest.idPrefixes };
      }
    } else if (entry.name === resource) {
      return {
        types: entry.types ?? manifest.types,
        idPrefixes: entry.idPrefixes ?? manifest.idPrefixes,
      };
    }
  }
  return null;
}

/**
 * Can this addon serve resource+type (and, when an id is given, does an
 * idPrefix match)? No declared idPrefixes means "all ids" (§6.2).
 */
export function servesResource(
  manifest: AddonManifest,
  resource: ResourceName,
  type: MediaType,
  id?: ContentId,
): boolean {
  const capability = resourceCapability(manifest, resource);
  if (capability === null) {
    return false;
  }
  if (!capability.types.includes(type)) {
    return false;
  }
  if (
    id !== undefined &&
    capability.idPrefixes !== undefined &&
    capability.idPrefixes.length > 0 &&
    !capability.idPrefixes.some((prefix) => id.startsWith(prefix))
  ) {
    return false;
  }
  return true;
}
