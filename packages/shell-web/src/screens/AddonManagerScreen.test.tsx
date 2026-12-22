// SPDX-License-Identifier: AGPL-3.0-or-later
// Integration test for the add-on manager screen over the real addon engine
// (in-memory store, a table of manifests for the network), with the real focus
// + back engines initialized (useFocusable/useBackHandler require them).

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { CoreProvider, labels } from "@shrimpler/shared-ui";
import { createAddonEngine } from "@shrimpler/core";
import type { Core, HttpAdapter, StorageAdapter } from "@shrimpler/core";
import {
  destroyFocusEngine,
  getCurrentFocusKey,
  initBackHandling,
  initFocusEngine,
  setFocus,
} from "../focus";
import { focusKeyFor } from "./addon-manager/AddonRow";
import { AddonManagerScreen } from "./AddonManagerScreen";

const ALPHA = "https://alpha.example/manifest.json";
const ALPHA_NEW = "https://alpha.example/secret-key/manifest.json";
const BETA = "https://beta.example/manifest.json";
const SETUP = "https://setup.example/manifest.json";

const MANIFESTS: Record<string, object> = {
  [ALPHA]: {
    id: "alpha",
    name: "Alpha",
    version: "1.0.0",
    description: "Lists things.",
    resources: ["catalog", "stream"],
    types: ["movie"],
    catalogs: [
      { type: "movie", id: "top", name: "Top" },
      {
        type: "movie",
        id: "find",
        name: "Find",
        extra: [{ name: "search", isRequired: true }],
      },
    ],
  },
  [BETA]: {
    id: "beta",
    name: "Beta",
    version: "1.0.0",
    resources: ["subtitles"],
    types: ["movie", "series"],
  },
  [SETUP]: {
    id: "setup",
    name: "Needy",
    version: "1.0.0",
    resources: ["stream"],
    types: ["movie"],
    behaviorHints: { configurable: true, configurationRequired: true },
  },
};
MANIFESTS[ALPHA_NEW] = MANIFESTS[ALPHA]!;

function memoryStorage(): StorageAdapter {
  const store = new Map<string, unknown>();
  return {
    get: <T,>(key: string) => Promise.resolve((store.get(key) ?? null) as T),
    set: (key, value) => {
      store.set(key, structuredClone(value));
      return Promise.resolve();
    },
    delete: (key) => {
      store.delete(key);
      return Promise.resolve();
    },
    keys: () => Promise.resolve([...store.keys()]),
  };
}

async function renderScreen(preinstalled: string[] = []) {
  const get: HttpAdapter["get"] = (url) => {
    const body = MANIFESTS[url];
    return Promise.resolve({
      ok: body !== undefined,
      status: body !== undefined ? 200 : 404,
      text: () => Promise.resolve(""),
      json: <T,>() => Promise.resolve(body as T),
    });
  };
  const engine = await createAddonEngine({
    http: { get, post: get },
    storage: memoryStorage(),
  });
  for (const url of preinstalled) {
    await engine.install(url);
  }
  const onNavigate = vi.fn();
  render(
    <CoreProvider core={{ addons: engine } as unknown as Core}>
      <AddonManagerScreen
        onNavigate={onNavigate}
        reloadCore={() => Promise.resolve()}
      />
    </CoreProvider>,
  );
  return { engine, onNavigate };
}

const button = (name: string) => screen.getByRole("button", { name });
const press = (name: string) => fireEvent.click(button(name));
const addLink = (value: string) => {
  fireEvent.change(screen.getByLabelText(labels.addonLink), {
    target: { value },
  });
  press(labels.addSourceButton);
};
const rows = () =>
  screen.getAllByRole("listitem").map((row) => row.dataset["source"]);

describe("AddonManagerScreen", () => {
  let disposeBack: () => void;

  beforeEach(() => {
    initFocusEngine();
    disposeBack = initBackHandling();
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    disposeBack();
    destroyFocusEngine();
  });

  it("adds from a loose link and says what the add-on does", async () => {
    await renderScreen();
    expect(screen.getByText(labels.emptySources)).toBeDefined();
    addLink("alpha.example");
    await screen.findByText("Movies · Browse and search, Playback");
    expect(screen.getByRole("status").textContent).toBe("Added Alpha");
    expect(screen.queryByText(labels.emptySources)).toBeNull();
  });

  it("explains a failed add and keeps the text to fix", async () => {
    await renderScreen();
    addLink("https://gone.example");
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(labels.addonErrorNotAnAddon);
    expect(
      screen.getByLabelText<HTMLInputElement>(labels.addonLink).value,
    ).toBe("https://gone.example");
  });

  it("offers to update when the same add-on comes with a new link", async () => {
    await renderScreen([ALPHA, BETA]);
    addLink(ALPHA_NEW);
    await screen.findByText(`Alpha ${labels.addonSimilarTitle}`);
    press(labels.addonUpdateExisting);
    await waitFor(() => expect(rows()).toEqual([ALPHA_NEW, BETA]));
  });

  it("sends the user to the setup page when one is required", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const { engine } = await renderScreen();
    addLink(SETUP);
    await screen.findByText(`Needy ${labels.addonSetupTitle}`);
    press(labels.addonOpenSetup);
    expect(open).toHaveBeenCalledWith(
      "https://setup.example/configure",
      "_blank",
      "noopener,noreferrer",
    );
    expect(engine.list()).toEqual([]);
  });

  it("turns an add-on off and on", async () => {
    await renderScreen([ALPHA]);
    press(`${labels.disableSource}: Alpha`);
    await screen.findByText(labels.addonOff);
    press(`${labels.enableSource}: Alpha`);
    await waitFor(() => expect(screen.queryByText(labels.addonOff)).toBeNull());
  });

  it("reorders, moving focus off an arrow that just got disabled", async () => {
    const { engine } = await renderScreen([ALPHA, BETA]);
    press(`${labels.moveUp}: Beta`);
    await waitFor(() => expect(rows()).toEqual([BETA, ALPHA]));
    await waitFor(() =>
      expect(getCurrentFocusKey()).toBe(focusKeyFor("DOWN", engine.list()[0]!)),
    );
  });

  it("focuses Undo on removal even after another row was moved", async () => {
    await renderScreen([ALPHA, SETUP, BETA]);
    press(`${labels.moveUp}: Beta`);
    await waitFor(() => expect(rows()).toEqual([ALPHA, BETA, SETUP]));
    press(`${labels.addonEdit}: Alpha`);
    press(labels.removeSource);
    await waitFor(() => expect(rows()).toEqual([BETA, SETUP]));
    await waitFor(() => expect(getCurrentFocusKey()).toBe("ADDONS_UNDO"));
  });

  it("edits uses, home rows and the name", async () => {
    const { engine } = await renderScreen([ALPHA]);
    press(`${labels.addonEdit}: Alpha`);
    expect(screen.getByText("Lists things.")).toBeDefined();

    // Only catalogs that can be home rows are offered.
    const homeRows = within(
      screen.getByRole("group", { name: labels.addonHomeRows }),
    ).getAllByRole("button");
    expect(homeRows).toHaveLength(1);
    fireEvent.click(homeRows[0]!);
    await waitFor(() =>
      expect(engine.list()[0]?.hiddenCatalogs).toEqual(["movie/top"]),
    );

    press(labels.addonResourceNames.stream);
    await screen.findByText("Movies · Browse and search");

    fireEvent.change(screen.getByLabelText(labels.addonName), {
      target: { value: "Mine" },
    });
    press(labels.addonNameSave);
    await screen.findByText("Mine");
  });

  it("changes the link without closing the panel or showing the full link", async () => {
    await renderScreen([ALPHA]);
    press(`${labels.addonEdit}: Alpha`);
    fireEvent.change(screen.getByLabelText(labels.addonNewLink), {
      target: { value: ALPHA_NEW },
    });
    press(labels.addonNewLinkSave);
    await waitFor(() => expect(rows()).toEqual([ALPHA_NEW]));
    expect(button(`${labels.addonDone}: Alpha`)).toBeDefined();
    expect(document.body.textContent).not.toContain("secret-key");
  });

  it("lets go of the text field when focus moves to a button", async () => {
    const { engine } = await renderScreen([ALPHA]);
    const field = screen.getByLabelText(labels.addonLink);
    await waitFor(() => expect(document.activeElement).toBe(field));
    // Otherwise Enter on that button would also submit the field's form.
    await act(
      async () => void (await setFocus(focusKeyFor("EDIT", engine.list()[0]!))),
    );
    await waitFor(() => expect(document.activeElement).not.toBe(field));
  });

  it("keeps the row reachable by remote after its link changes", async () => {
    const { engine } = await renderScreen([ALPHA, BETA]);
    press(`${labels.addonEdit}: Alpha`);
    fireEvent.change(screen.getByLabelText(labels.addonNewLink), {
      target: { value: ALPHA_NEW },
    });
    press(labels.addonNewLinkSave);
    await waitFor(() => expect(rows()).toEqual([ALPHA_NEW, BETA]));
    fireEvent.keyDown(window, { key: "Escape" });
    const edit = await screen.findByRole("button", {
      name: `${labels.addonEdit}: Alpha`,
    });
    // The highlight itself, not just the key: a key no button registered
    // would highlight nothing.
    await waitFor(() => expect(edit.dataset["focused"]).toBe("true"));
    press(`${labels.moveDown}: Alpha`);
    await waitFor(() => expect(rows()).toEqual([BETA, ALPHA_NEW]));
    await waitFor(() =>
      expect(button(`${labels.moveUp}: Alpha`).dataset["focused"]).toBe("true"),
    );
    expect(engine.list()).toHaveLength(2);
  });

  it("follows a new manifest name in the Name field", async () => {
    const { engine } = await renderScreen([ALPHA]);
    press(`${labels.addonEdit}: Alpha`);
    const original = MANIFESTS[ALPHA]!;
    MANIFESTS[ALPHA] = { ...original, name: "Alpha Two" };
    try {
      press(labels.addonCheck);
      await waitFor(() =>
        expect(
          screen.getByLabelText<HTMLInputElement>(labels.addonName).value,
        ).toBe("Alpha Two"),
      );
    } finally {
      MANIFESTS[ALPHA] = original;
    }
    expect(engine.list()[0]?.customName).toBeUndefined();
  });

  it("removes with undo", async () => {
    await renderScreen([ALPHA, BETA]);
    press(`${labels.addonEdit}: Alpha`);
    press(labels.removeSource);
    await waitFor(() => expect(rows()).toEqual([BETA]));
    press(labels.undo);
    await waitFor(() => expect(rows()).toEqual([ALPHA, BETA]));
  });

  it("Back closes an open panel before leaving", async () => {
    const { engine, onNavigate } = await renderScreen([ALPHA]);
    press(`${labels.addonEdit}: Alpha`);
    fireEvent.keyDown(window, { key: "Escape" });
    await waitFor(() =>
      expect(button(`${labels.addonEdit}: Alpha`)).toBeDefined(),
    );
    expect(onNavigate).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(getCurrentFocusKey()).toBe(focusKeyFor("EDIT", engine.list()[0]!)),
    );
    fireEvent.keyDown(window, { key: "Escape" });
    expect(onNavigate).toHaveBeenCalledWith({ screen: "home" });
  });
});
