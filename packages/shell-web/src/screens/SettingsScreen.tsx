// SPDX-License-Identifier: AGPL-3.0-or-later
// Settings screen. Runtime entry/persistence of the TMDB API key and the debrid
// service + key (§5, §14.3, ADR-0018): user-supplied, stored locally via the
// StorageAdapter, and applied by rebuilding the core (reloadCore, from the
// composition root). TMDB is a metadata provider (presentation data only, §5.1)
// and debrid services are stream resolvers — naming them is neutrality-safe.
// Also which sources are listed first or hidden (ADR-0030), whether watched
// titles are hidden (ADR-0027) and backups (ADR-0028).
// Copy routes through labels.

import { useEffect } from "react";
import type { FormEvent, ReactNode } from "react";
import {
  DEBRID_CHOICES,
  labels,
  useAutoNext,
  useBackup,
  useDebridSettings,
  useHideWatched,
  useSkipSegments,
  useSourcePreferences,
  useTmdbSettings,
} from "@shrimpler/shared-ui";
import { QUALITY_CHOICES } from "@shrimpler/core";
import type { DebridChoice } from "@shrimpler/shared-ui";
import { segmentsUrl } from "../features";
import { setFocus, useBackHandler } from "../focus";
import { BackupCard } from "../components/BackupCard";
import { Button, Callout, Card, Screen, TextField } from "../ui";
import type { NavigationProps } from "../navigation";

const SCREEN_FOCUS_KEY = "SETTINGS";
const INPUT_FOCUS_KEY = "SETTINGS_INPUT";

interface SettingsScreenProps extends NavigationProps {
  reloadCore: () => Promise<void>;
}

/** A settings card: labeled field, hint, Save/Clear, and a status line. */
function SettingKey({
  label,
  hint,
  value,
  onChangeText,
  onSave,
  onClear,
  isSaving,
  active,
  activeLabel,
  inactiveLabel,
  justSaved,
  inputFocusKey,
  children,
}: {
  label: string;
  hint: string;
  value: string;
  onChangeText: (v: string) => void;
  onSave: () => void;
  onClear: () => void;
  isSaving: boolean;
  active: boolean;
  activeLabel: string;
  inactiveLabel: string;
  justSaved: boolean;
  inputFocusKey?: string;
  /** Rendered above the field (e.g. a provider picker). */
  children?: ReactNode;
}) {
  function onSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    onSave();
  }
  return (
    <section
      style={{
        background: "var(--surface)",
        border: "1px solid var(--line)",
        borderRadius: "var(--r-lg)",
        padding: "1.25rem",
        marginBottom: "1.25rem",
      }}
    >
      {children}
      <form onSubmit={onSubmit}>
        <TextField
          focusKey={inputFocusKey}
          label={label}
          type="text"
          value={value}
          onChangeText={onChangeText}
          disabled={isSaving}
        />
        <p
          style={{
            margin: "0.5rem 0 1rem",
            color: "var(--sand-faint)",
            fontSize: "var(--fs-small)",
          }}
        >
          {hint}
        </p>
        <div style={{ display: "flex", gap: "0.6rem" }}>
          <Button type="button" onPress={onSave} disabled={isSaving}>
            {labels.save}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onPress={onClear}
            disabled={isSaving}
          >
            {labels.clear}
          </Button>
        </div>
      </form>
      <Callout tone="status" role="status" style={{ marginBottom: 0 }}>
        <StatusDot on={active} />
        {active ? activeLabel : inactiveLabel}
        {justSaved ? ` — ${labels.saved}` : ""}
      </Callout>
    </section>
  );
}

function choiceLabel(choice: DebridChoice): string {
  return choice === "none"
    ? labels.debridProviderNone
    : labels.debridProviderNames[choice];
}

/** Which debrid service to use: one focusable toggle per choice. */
function DebridPicker({
  value,
  onChange,
  disabled,
}: {
  value: DebridChoice;
  onChange: (choice: DebridChoice) => void;
  disabled: boolean;
}) {
  return (
    <div
      role="group"
      aria-label={labels.debridTitle}
      style={{ marginBottom: "1rem" }}
    >
      <div
        style={{
          fontSize: "var(--fs-small)",
          color: "var(--sand-dim)",
          marginBottom: "0.4rem",
        }}
      >
        {labels.debridTitle}
      </div>
      <div style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        {DEBRID_CHOICES.map((choice) => (
          <Button
            key={choice}
            type="button"
            size="sm"
            variant={choice === value ? "primary" : "ghost"}
            aria-pressed={choice === value}
            data-debrid-choice={choice}
            onPress={() => onChange(choice)}
            disabled={disabled}
          >
            {choiceLabel(choice)}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** A row of toggles of which one is on, with a hint. Applies at once. */
function ChoiceCard<T extends string | number | boolean | null>({
  label,
  hint,
  choices,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  choices: readonly { value: T; name: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <Card>
      <div
        role="group"
        aria-label={label}
        style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}
      >
        <div
          style={{
            flexBasis: "100%",
            fontSize: "var(--fs-small)",
            color: "var(--sand-dim)",
          }}
        >
          {label}
        </div>
        {choices.map((choice) => (
          <Button
            key={choice.name}
            size="sm"
            variant={choice.value === value ? "primary" : "ghost"}
            aria-pressed={choice.value === value}
            onPress={() => onChange(choice.value)}
          >
            {choice.name}
          </Button>
        ))}
      </div>
      <p
        style={{
          marginTop: "0.75rem",
          color: "var(--sand-faint)",
          fontSize: "var(--fs-small)",
        }}
      >
        {hint}
      </p>
    </Card>
  );
}

/** Whether watched titles are left out of home rows and catalogs. */
function WatchedTitlesCard() {
  const { hideWatched, setHideWatched } = useHideWatched();
  return (
    <ChoiceCard
      label={labels.hideWatchedLabel}
      hint={labels.hideWatchedHint}
      choices={[
        { value: false, name: labels.hideWatchedOff },
        { value: true, name: labels.hideWatchedOn },
      ]}
      value={hideWatched}
      onChange={setHideWatched}
    />
  );
}

/** Whether the next episode starts by itself (ADR-0031). */
function AutoNextCard() {
  const { autoNext, setAutoNext } = useAutoNext();
  return (
    <ChoiceCard
      label={labels.autoNextLabel}
      hint={labels.autoNextHint}
      choices={[
        { value: true, name: labels.autoNextOn },
        { value: false, name: labels.autoNextOff },
      ]}
      value={autoNext}
      onChange={setAutoNext}
    />
  );
}

/** Whether to look up where intros, recaps and credits are (ADR-0032). */
function SkipSegmentsCard() {
  const { skipSegments, setSkipSegments } = useSkipSegments();
  return (
    <ChoiceCard
      label={labels.skipSegmentsLabel}
      hint={labels.skipSegmentsHint}
      choices={[
        { value: false, name: labels.skipSegmentsOff },
        { value: true, name: labels.skipSegmentsOn },
      ]}
      value={skipSegments}
      onChange={setSkipSegments}
    />
  );
}

/** Which sources are listed first, and which are hidden (ADR-0030). */
function SourcePreferencesCards() {
  const preferences = useSourcePreferences();
  return (
    <>
      <ChoiceCard
        label={labels.qualityLabel}
        hint={labels.qualityHint}
        choices={[
          { value: null, name: labels.qualityAny },
          ...QUALITY_CHOICES.map((value) => ({
            value,
            name: labels.qualityNames[value],
          })),
        ]}
        value={preferences.quality}
        onChange={preferences.setQuality}
      />
      <SettingKey
        label={labels.hiddenWordsLabel}
        hint={labels.hiddenWordsHint}
        value={preferences.hiddenWords}
        onChangeText={preferences.setHiddenWords}
        onSave={preferences.saveHiddenWords}
        onClear={preferences.clearHiddenWords}
        isSaving={false}
        active={preferences.activeWords > 0}
        activeLabel={`${labels.hiddenWordsActive}: ${preferences.activeWords}`}
        inactiveLabel={labels.hiddenWordsInactive}
        justSaved={preferences.justSaved}
      />
    </>
  );
}

function StatusDot({ on }: { on: boolean }): ReactNode {
  return (
    <span
      aria-hidden
      style={{
        display: "inline-block",
        width: 8,
        height: 8,
        borderRadius: "50%",
        marginRight: "0.5rem",
        verticalAlign: "middle",
        background: on ? "var(--seafoam)" : "var(--sand-faint)",
      }}
    />
  );
}

/** Everything that is filled in from what is stored. */
function StoredSettings({ reloadCore }: { reloadCore: () => Promise<void> }) {
  const tmdb = useTmdbSettings(reloadCore);
  const debrid = useDebridSettings(reloadCore);

  return (
    <>
      <SettingKey
        label={labels.tmdbKeyLabel}
        hint={labels.tmdbKeyHint}
        value={tmdb.apiKey}
        onChangeText={tmdb.setApiKey}
        onSave={() => void tmdb.save()}
        onClear={() => void tmdb.clear()}
        isSaving={tmdb.isSaving}
        active={tmdb.hasProvider}
        activeLabel={labels.tmdbKeyActive}
        inactiveLabel={labels.tmdbKeyInactive}
        justSaved={tmdb.justSaved}
        inputFocusKey={INPUT_FOCUS_KEY}
      />
      <SettingKey
        label={labels.debridTokenLabel}
        hint={labels.debridTokenHint}
        value={debrid.token}
        onChangeText={debrid.setToken}
        onSave={() => void debrid.save()}
        onClear={() => void debrid.clear()}
        isSaving={debrid.isSaving}
        active={debrid.hasDebrid}
        activeLabel={
          debrid.activeProvider === undefined
            ? labels.debridTokenActive
            : `${labels.debridTokenActive}: ${choiceLabel(debrid.activeProvider)}`
        }
        inactiveLabel={labels.debridTokenInactive}
        justSaved={debrid.justSaved}
      >
        <DebridPicker
          value={debrid.provider}
          onChange={debrid.setProvider}
          disabled={debrid.isSaving}
        />
      </SettingKey>
      <SourcePreferencesCards />
      <AutoNextCard />
      {segmentsUrl() !== null && <SkipSegmentsCard />}
      <WatchedTitlesCard />
    </>
  );
}

export function SettingsScreen({
  onNavigate,
  reloadCore,
}: SettingsScreenProps) {
  const backup = useBackup(reloadCore);

  useBackHandler(() => onNavigate({ screen: "home" }));

  useEffect(() => {
    void setFocus(INPUT_FOCUS_KEY);
  }, []);

  return (
    <Screen
      focusKey={SCREEN_FOCUS_KEY}
      title={labels.settings}
      onBack={() => onNavigate({ screen: "home" })}
    >
      <StoredSettings key={backup.restoreCount} reloadCore={reloadCore} />
      <BackupCard backup={backup} />
    </Screen>
  );
}
