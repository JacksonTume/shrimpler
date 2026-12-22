// SPDX-License-Identifier: AGPL-3.0-or-later
// One installed add-on: what it is and does at a glance, the everyday controls
// (on/off, order), and an Edit panel for the rest (ADR-0021).

import { useState } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  addonConfigureUrl,
  addonDisplayName,
  catalogKey,
  declaredResources,
  isBoardCatalog,
  isResourceEnabled,
} from "@shrimpler/core";
import type { InstalledAddon, MediaType } from "@shrimpler/core";
import { labels } from "@shrimpler/shared-ui";
import type { UseAddonManagerResult } from "@shrimpler/shared-ui";
import { setFocus } from "../../focus";
import { Badge, Button, Callout, TextField } from "../../ui";
import { openExternal } from "./open-external";

/**
 * Identifies a row for as long as it is on screen. Not the URL: that changes
 * when the user updates the link, and the focus engine only reads a focus key
 * when the button mounts.
 */
export const rowId = (addon: InstalledAddon): string =>
  `${addon.addedAt}|${addon.manifest.id}`;

export const focusKeyFor = (
  part: "UP" | "DOWN" | "EDIT",
  addon: InstalledAddon,
): string => `ADDON_${part}_${rowId(addon)}`;

function typeName(type: MediaType): string {
  const names: Partial<Record<string, string>> = labels.addonTypeNames;
  return names[type] ?? type;
}

/** "Movies, Series · Browse and search, Playback" */
function summary(addon: InstalledAddon): string {
  const uses = declaredResources(addon.manifest)
    .filter((resource) => isResourceEnabled(addon, resource))
    .map((resource) => labels.addonResourceNames[resource]);
  return [addon.manifest.types.map(typeName), uses]
    .filter((part) => part.length > 0)
    .map((part) => part.join(", "))
    .join(" · ");
}

/** The site only: the rest of the link can hold the user's keys. */
function siteOf(manifestUrl: string): string {
  return /^https?:\/\/(?:[^/?#]*@)?([^/?#]+)/i.exec(manifestUrl)?.[1] ?? "";
}

function toggled<T>(list: readonly T[] | undefined, item: T): T[] {
  const current = list ?? [];
  return current.includes(item)
    ? current.filter((entry) => entry !== item)
    : [...current, item];
}

function Logo({ addon }: { addon: InstalledAddon }) {
  const { logo } = addon.manifest;
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <span
      aria-hidden
      style={{
        width: 44,
        height: 44,
        flexShrink: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        overflow: "hidden",
        borderRadius: "var(--r-sm)",
        background: "var(--surface-2)",
        fontFamily: "var(--font-display)",
        fontWeight: 700,
      }}
    >
      {logo !== undefined && logo !== broken ? (
        <img
          src={logo}
          alt=""
          referrerPolicy="no-referrer"
          onError={() => setBroken(logo)}
          style={{ width: "100%", height: "100%", objectFit: "contain" }}
        />
      ) : (
        [...addonDisplayName(addon)][0]?.toUpperCase()
      )}
    </span>
  );
}

function Section({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section role="group" aria-label={title} style={{ marginTop: "1.25rem" }}>
      <h3 style={{ fontSize: "var(--fs-body)" }}>{title}</h3>
      {hint !== undefined && (
        <Callout tone="muted" style={{ margin: "0.2rem 0 0" }}>
          {hint}
        </Callout>
      )}
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "0.5rem",
          marginTop: "0.6rem",
        }}
      >
        {children}
      </div>
    </section>
  );
}

function Toggle({
  isOn,
  onPress,
  children,
}: {
  isOn: boolean;
  onPress: () => void;
  children: ReactNode;
}) {
  return (
    <Button
      size="sm"
      variant="ghost"
      aria-pressed={isOn}
      onPress={onPress}
      style={
        isOn
          ? { background: "var(--seafoam-tint)", color: "var(--seafoam)" }
          : { color: "var(--sand-dim)" }
      }
    >
      <span aria-hidden>{isOn ? "✓" : "○"}</span>
      {children}
    </Button>
  );
}

/** A labelled field with its own save button; Enter saves too. */
function FieldForm({
  label,
  value,
  onChangeText,
  placeholder,
  action,
  disabled,
  onSave,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  action: string;
  disabled?: boolean;
  onSave: () => void;
}) {
  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (disabled !== true) {
      onSave();
    }
  }
  return (
    <form
      onSubmit={onSubmit}
      style={{
        display: "flex",
        gap: "0.6rem",
        alignItems: "flex-end",
        marginTop: "1.25rem",
      }}
    >
      <div style={{ flex: 1, minWidth: 0 }}>
        <TextField
          label={label}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
        />
      </div>
      <Button variant="ghost" disabled={disabled} onPress={onSave}>
        {action}
      </Button>
    </form>
  );
}

function EditPanel({
  addon,
  manager,
  onLinkChanged,
}: {
  addon: InstalledAddon;
  manager: UseAddonManagerResult;
  onLinkChanged: (manifestUrl: string) => void;
}) {
  const url = addon.manifestUrl;
  const { manifest } = addon;
  // Null until edited, so the field follows changes made elsewhere.
  const [nameDraft, setNameDraft] = useState<string | null>(null);
  const name = nameDraft ?? addonDisplayName(addon);
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState<string | null>(null);
  const [isUpdatingLink, setIsUpdatingLink] = useState(false);

  const setupUrl = addonConfigureUrl(addon);
  const homeRows = isResourceEnabled(addon, "catalog")
    ? manifest.catalogs.filter(isBoardCatalog)
    : [];
  const check = manager.checks[url];

  async function saveLink(): Promise<void> {
    if (link.trim() === "" || isUpdatingLink) {
      return;
    }
    setIsUpdatingLink(true);
    setLinkError(null);
    const result = await manager.changeLink(url, link);
    setIsUpdatingLink(false);
    if (result.ok) {
      setLink("");
      setNameDraft(null);
      onLinkChanged(result.addon.manifestUrl);
    } else {
      setLinkError(result.error);
    }
  }

  return (
    <div style={{ padding: "0.25rem 0 0.75rem" }}>
      {manifest.description !== undefined && (
        <p style={{ marginTop: "0.75rem", overflowWrap: "anywhere" }}>
          {manifest.description}
        </p>
      )}
      <Callout tone="muted" style={{ margin: "0.35rem 0 0" }}>
        {`${labels.addonFrom} ${siteOf(url)} · ${labels.addonVersion} ${manifest.version}`}
      </Callout>

      <Section title={labels.addonUseFor} hint={labels.addonUseForHint}>
        {declaredResources(manifest).map((resource) => (
          <Toggle
            key={resource}
            isOn={isResourceEnabled(addon, resource)}
            onPress={() =>
              void manager.update(url, {
                disabledResources: toggled(addon.disabledResources, resource),
              })
            }
          >
            {labels.addonResourceNames[resource]}
          </Toggle>
        ))}
      </Section>

      {homeRows.length > 0 && (
        <Section title={labels.addonHomeRows}>
          {homeRows.map((catalog) => {
            const key = catalogKey(catalog);
            return (
              <Toggle
                key={key}
                isOn={addon.hiddenCatalogs?.includes(key) !== true}
                onPress={() =>
                  void manager.update(url, {
                    hiddenCatalogs: toggled(addon.hiddenCatalogs, key),
                  })
                }
              >
                {`${catalog.name?.trim() || catalog.id} (${typeName(catalog.type)})`}
              </Toggle>
            );
          })}
        </Section>
      )}

      <FieldForm
        label={labels.addonName}
        value={name}
        onChangeText={setNameDraft}
        placeholder={manifest.name}
        action={labels.addonNameSave}
        disabled={name.trim() === addonDisplayName(addon)}
        onSave={() => {
          // A blank name goes back to the add-on's own.
          void manager
            .update(url, { customName: name })
            .then(() => setNameDraft(null));
        }}
      />

      <FieldForm
        label={labels.addonNewLink}
        value={link}
        onChangeText={setLink}
        placeholder="https://…"
        action={
          isUpdatingLink ? labels.addonUpdatingLink : labels.addonNewLinkSave
        }
        disabled={isUpdatingLink || link.trim() === ""}
        onSave={() => void saveLink()}
      />
      <Callout tone="muted" style={{ margin: "0.4rem 0 0" }}>
        {labels.addonNewLinkHint}
      </Callout>
      {linkError !== null && (
        <Callout tone="error" role="alert">
          {linkError}
        </Callout>
      )}

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: "0.5rem",
          marginTop: "1.25rem",
        }}
      >
        {setupUrl !== null && (
          <Button
            size="sm"
            variant="ghost"
            onPress={() => openExternal(setupUrl)}
          >
            {labels.addonOpenSetup}
          </Button>
        )}
        <Button
          size="sm"
          variant="ghost"
          disabled={check === "checking"}
          onPress={() => void manager.check(url)}
        >
          {check === "checking" ? labels.addonChecking : labels.addonCheck}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          style={{ color: "var(--danger)" }}
          onPress={() => void manager.remove(url)}
        >
          {labels.removeSource}
        </Button>
      </div>
    </div>
  );
}

export function AddonRow({
  addon,
  index,
  count,
  manager,
  isOpen,
  onOpenChange,
}: {
  addon: InstalledAddon;
  index: number;
  count: number;
  manager: UseAddonManagerResult;
  isOpen: boolean;
  /** The manifest URL to show as open, or null to close. */
  onOpenChange: (manifestUrl: string | null) => void;
}) {
  const url = addon.manifestUrl;
  const name = addonDisplayName(addon);
  const check = manager.checks[url];
  const isFirst = index === 0;
  const isLast = index === count - 1;

  async function move(offset: -1 | 1): Promise<void> {
    const next = index + offset;
    await manager.move(url, next);
    // An arrow is disabled once the add-on reaches that end; hand focus to the
    // other one so a remote isn't left on a dead button.
    if (next === 0) {
      void setFocus(focusKeyFor("DOWN", addon));
    } else if (next === count - 1) {
      void setFocus(focusKeyFor("UP", addon));
    }
  }

  return (
    <li
      data-source={url}
      style={{ padding: "0.8rem 0", borderTop: "1px solid var(--line)" }}
    >
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: "0.75rem",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.75rem",
            flex: "1 1 260px",
            minWidth: 0,
            opacity: addon.enabled ? 1 : 0.55,
          }}
        >
          <Logo addon={addon} />
          <div style={{ minWidth: 0 }}>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                gap: "0.5rem",
              }}
            >
              <strong style={{ overflowWrap: "anywhere" }}>{name}</strong>
              {!addon.enabled && <Badge>{labels.addonOff}</Badge>}
              {check === "checking" && <Badge>{labels.addonChecking}</Badge>}
              {check === "ok" && (
                <Badge tone="cached">{labels.addonCheckOk}</Badge>
              )}
              {check === "failed" && (
                <Badge style={{ color: "var(--danger)" }}>
                  {labels.addonCheckFailed}
                </Badge>
              )}
            </div>
            <div
              style={{ color: "var(--sand-dim)", fontSize: "var(--fs-small)" }}
            >
              {summary(addon)}
            </div>
          </div>
        </div>
        <div style={{ display: "flex", gap: "0.5rem" }}>
          <Button
            size="sm"
            variant="ghost"
            aria-label={`${addon.enabled ? labels.disableSource : labels.enableSource}: ${name}`}
            onPress={() => void manager.setEnabled(url, !addon.enabled)}
          >
            {addon.enabled ? labels.disableSource : labels.enableSource}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            focusKey={focusKeyFor("UP", addon)}
            aria-label={`${labels.moveUp}: ${name}`}
            disabled={isFirst}
            onPress={() => void move(-1)}
          >
            ↑
          </Button>
          <Button
            size="sm"
            variant="ghost"
            focusKey={focusKeyFor("DOWN", addon)}
            aria-label={`${labels.moveDown}: ${name}`}
            disabled={isLast}
            onPress={() => void move(1)}
          >
            ↓
          </Button>
          <Button
            size="sm"
            variant="ghost"
            focusKey={focusKeyFor("EDIT", addon)}
            aria-expanded={isOpen}
            aria-label={`${isOpen ? labels.addonDone : labels.addonEdit}: ${name}`}
            onPress={() => onOpenChange(isOpen ? null : url)}
          >
            {isOpen ? labels.addonDone : labels.addonEdit}
          </Button>
        </div>
      </div>
      {isOpen && (
        <EditPanel
          addon={addon}
          manager={manager}
          onLinkChanged={onOpenChange}
        />
      )}
    </li>
  );
}
