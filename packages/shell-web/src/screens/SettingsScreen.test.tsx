// SPDX-License-Identifier: AGPL-3.0-or-later
// Integration test for the settings screen against a fake StorageAdapter and an
// injected reloadCore, with the real focus + back engines initialized. Covers
// the provider status line, saving a key (persist + rebuild), and clearing it.

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoreProvider, labels } from "@shrimpler/shared-ui";
import { TMDB_API_KEY_STORAGE_KEY } from "@shrimpler/shared-ui";
import { createBackup, DEBRID_SETTINGS_STORAGE_KEY } from "@shrimpler/core";
import type { Core, MetadataProvider, StorageAdapter } from "@shrimpler/core";
import {
  destroyFocusEngine,
  initBackHandling,
  initFocusEngine,
} from "../focus";
import { SettingsScreen } from "./SettingsScreen";

function memoryStorage(seed: Record<string, unknown> = {}): StorageAdapter {
  const map = new Map<string, string>(
    Object.entries(seed).map(([k, v]) => [k, JSON.stringify(v)]),
  );
  return {
    get: <T,>(key: string) =>
      Promise.resolve(
        map.has(key) ? (JSON.parse(map.get(key) as string) as T) : null,
      ),
    set: (key: string, value: unknown) => {
      map.set(key, JSON.stringify(value));
      return Promise.resolve();
    },
    delete: (key: string) => {
      map.delete(key);
      return Promise.resolve();
    },
    keys: (prefix = "") =>
      Promise.resolve([...map.keys()].filter((k) => k.startsWith(prefix))),
  };
}

function renderSettings(options: {
  storage: StorageAdapter;
  providers?: readonly MetadataProvider[];
  reloadCore?: () => Promise<void>;
}) {
  const reloadCore = options.reloadCore ?? vi.fn(() => Promise.resolve());
  const core = {
    adapters: { storage: options.storage },
    providers: options.providers ?? [],
  } as unknown as Core;
  const view = render(
    <CoreProvider core={core}>
      <SettingsScreen onNavigate={() => {}} reloadCore={reloadCore} />
    </CoreProvider>,
  );
  return { ...view, reloadCore };
}

describe("SettingsScreen", () => {
  let disposeBack: () => void;

  beforeEach(() => {
    initFocusEngine();
    disposeBack = initBackHandling();
  });

  afterEach(() => {
    cleanup();
    disposeBack();
    destroyFocusEngine();
    vi.restoreAllMocks();
  });

  it("remembers whether to hide watched titles", async () => {
    const storage = memoryStorage();
    const first = renderSettings({ storage });
    fireEvent.click(screen.getByRole("button", { name: labels.hideWatchedOn }));
    first.unmount();
    renderSettings({ storage });
    await waitFor(() =>
      expect(
        screen
          .getByRole("button", { name: labels.hideWatchedOn })
          .getAttribute("aria-pressed"),
      ).toBe("true"),
    );
  });

  it("stores the preferred quality and the words that hide a source", async () => {
    const storage = memoryStorage();
    renderSettings({ storage });
    fireEvent.click(
      screen.getByRole("button", { name: labels.qualityNames[1080] }),
    );
    const field = screen.getByLabelText(labels.hiddenWordsLabel);
    fireEvent.change(field, { target: { value: "CAM, cam, 3D" } });
    fireEvent.submit(field.closest("form")!);
    await screen.findByText(new RegExp(`${labels.hiddenWordsActive}: 2`));
    await waitFor(async () =>
      expect(await storage.get("settings:sources")).toEqual({
        quality: 1080,
        hiddenWords: ["cam", "3d"],
      }),
    );
  });

  it("offers to skip intros only when they can be looked up", () => {
    const isOffered = () => {
      cleanup();
      renderSettings({ storage: memoryStorage() });
      return screen.queryByText(labels.skipSegmentsLabel) !== null;
    };
    expect(isOffered()).toBe(true); // the dev server passes it on
    vi.stubEnv("DEV", false);
    expect(isOffered()).toBe(false);
    vi.stubEnv("VITE_SEGMENTS_URL", "https://relay.example/");
    expect(isOffered()).toBe(true);
    vi.unstubAllEnvs();
  });

  it("says so when a backup can't be made", async () => {
    renderSettings({ storage: memoryStorage({ "addons/installed": "?" }) });
    fireEvent.click(screen.getByRole("button", { name: labels.backupSave }));
    expect((await screen.findByRole("alert")).textContent).toBe(
      labels.backupNotMade,
    );
    expect(screen.queryByText(labels.backupSaved)).toBeNull();
  });

  it("says how many titles are not in a backup", async () => {
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockReturnValue();
    // jsdom has neither.
    Object.assign(URL, {
      createObjectURL: () => "blob:x",
      revokeObjectURL: () => {},
    });
    const save = async (seed: Record<string, unknown>) => {
      cleanup();
      renderSettings({ storage: memoryStorage(seed) });
      fireEvent.click(screen.getByRole("button", { name: labels.backupSave }));
      return (await screen.findByText(new RegExp(labels.backupSaved)))
        .textContent;
    };
    expect(await save({})).toBe(labels.backupSaved);
    expect(await save({ "library/cw/tt1": {} })).toBe(
      `${labels.backupSaved} 1 ${labels.backupTitleLeftOut}`,
    );
    expect(await save({ "library/cw/tt1": {}, "library/cw/tt2": {} })).toBe(
      `${labels.backupSaved} 2 ${labels.backupTitlesLeftOut}`,
    );
  });

  it("restores a backup after asking, and shows its settings", async () => {
    const { text } = await createBackup(
      memoryStorage({ [TMDB_API_KEY_STORAGE_KEY]: "from-backup" }),
    );
    const storage = memoryStorage({ "settings:hideWatched": true });
    const { container, reloadCore } = renderSettings({ storage });
    const choose = (content: string) =>
      fireEvent.change(container.querySelector('input[type="file"]')!, {
        target: { files: [new File([content], "backup.json")] },
      });

    choose("something else");
    expect((await screen.findByRole("alert")).textContent).toBe(
      labels.backupInvalid,
    );

    choose(text);
    await screen.findByRole("dialog");
    expect(await storage.get("settings:hideWatched")).toBe(true); // not yet
    fireEvent.click(
      screen.getByRole("button", { name: labels.backupRestoreConfirm }),
    );
    await screen.findByText(labels.backupRestored);
    expect(reloadCore).toHaveBeenCalled();
    expect(await storage.get("settings:hideWatched")).toBeNull();
    await screen.findByDisplayValue("from-backup");

    choose(text);
    await screen.findByRole("dialog");
    expect(screen.queryByText(labels.backupRestored)).toBeNull();
  });

  it("shows the provider status", () => {
    renderSettings({
      storage: memoryStorage(),
      providers: [{ id: "tmdb" } as unknown as MetadataProvider],
    });
    // The TMDB status line is the first of the two settings sections.
    expect(screen.getAllByRole("status")[0]!.textContent).toContain(
      labels.tmdbKeyActive,
    );
  });

  it("saves a key, persists it, and rebuilds the core", async () => {
    const storage = memoryStorage();
    const setSpy = vi.spyOn(storage, "set");
    const { reloadCore } = renderSettings({ storage });

    fireEvent.change(screen.getByLabelText(labels.tmdbKeyLabel), {
      target: { value: "my-key" },
    });
    // Two sections now share Save/Clear/status; the TMDB one is first.
    fireEvent.click(screen.getAllByRole("button", { name: labels.save })[0]!);

    await waitFor(() =>
      expect(screen.getAllByRole("status")[0]!.textContent).toContain(
        labels.saved,
      ),
    );
    expect(setSpy).toHaveBeenCalledWith(TMDB_API_KEY_STORAGE_KEY, "my-key");
    expect(reloadCore).toHaveBeenCalledTimes(1);
  });

  it("clears a stored key and rebuilds the core", async () => {
    const storage = memoryStorage({ [TMDB_API_KEY_STORAGE_KEY]: "old" });
    const deleteSpy = vi.spyOn(storage, "delete");
    const { reloadCore } = renderSettings({ storage });

    // Field seeds from the stored key.
    await waitFor(() =>
      expect(
        (screen.getByLabelText(labels.tmdbKeyLabel) as HTMLInputElement).value,
      ).toBe("old"),
    );

    fireEvent.click(screen.getAllByRole("button", { name: labels.clear })[0]!);

    await waitFor(() => expect(reloadCore).toHaveBeenCalledTimes(1));
    expect(deleteSpy).toHaveBeenCalledWith(TMDB_API_KEY_STORAGE_KEY);
    expect(
      (screen.getByLabelText(labels.tmdbKeyLabel) as HTMLInputElement).value,
    ).toBe("");
  });

  it("saves the picked debrid service and key", async () => {
    const storage = memoryStorage();
    const { reloadCore } = renderSettings({ storage });

    const torbox = screen.getByRole("button", {
      name: labels.debridProviderNames.torbox,
    });
    fireEvent.click(torbox);
    expect(torbox.getAttribute("aria-pressed")).toBe("true");
    fireEvent.change(screen.getByLabelText(labels.debridTokenLabel), {
      target: { value: "tb-key" },
    });
    fireEvent.click(screen.getAllByRole("button", { name: labels.save })[1]!);

    await waitFor(() => expect(reloadCore).toHaveBeenCalledTimes(1));
    await expect(storage.get(DEBRID_SETTINGS_STORAGE_KEY)).resolves.toEqual({
      provider: "torbox",
      token: "tb-key",
    });
  });

  it("names the active debrid service", () => {
    const core = {
      adapters: { storage: memoryStorage() },
      providers: [],
      debrid: { id: "torbox" },
    } as unknown as Core;
    render(
      <CoreProvider core={core}>
        <SettingsScreen onNavigate={() => {}} reloadCore={vi.fn()} />
      </CoreProvider>,
    );
    expect(screen.getAllByRole("status")[1]!.textContent).toContain(
      `${labels.debridTokenActive}: ${labels.debridProviderNames.torbox}`,
    );
  });
});
