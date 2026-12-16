// SPDX-License-Identifier: AGPL-3.0-or-later
// The key guard that stands in for the spatial-nav engine's blanket
// preventDefault: text fields keep Enter (form submit) and Left/Right (caret);
// everything else is cancelled as before.

import { afterEach, describe, expect, it } from "vitest";
import { guardNavKey, isEditableTarget } from "./engine";

function press(target: Element, key: string): KeyboardEvent {
  const event = new KeyboardEvent("keydown", { key, cancelable: true });
  Object.defineProperty(event, "target", { value: target });
  guardNavKey(event);
  return event;
}

afterEach(() => {
  document.body.innerHTML = "";
});

describe("isEditableTarget", () => {
  it("accepts text-like inputs and textareas only", () => {
    const text = document.createElement("input");
    const search = Object.assign(document.createElement("input"), {
      type: "search",
    });
    const checkbox = Object.assign(document.createElement("input"), {
      type: "checkbox",
    });
    expect(isEditableTarget(text)).toBe(true);
    expect(isEditableTarget(search)).toBe(true);
    expect(isEditableTarget(document.createElement("textarea"))).toBe(true);
    expect(isEditableTarget(checkbox)).toBe(false);
    expect(isEditableTarget(document.createElement("button"))).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });
});

describe("guardNavKey", () => {
  it("leaves Enter and Left/Right native inside a text field", () => {
    const input = document.createElement("input");
    for (const key of ["Enter", "ArrowLeft", "ArrowRight"]) {
      expect(press(input, key).defaultPrevented).toBe(false);
    }
  });

  it("still cancels Up/Down inside a text field (no page scroll)", () => {
    const input = document.createElement("input");
    expect(press(input, "ArrowUp").defaultPrevented).toBe(true);
    expect(press(input, "ArrowDown").defaultPrevented).toBe(true);
  });

  it("cancels every mapped key elsewhere, so a button can't double-fire", () => {
    const button = document.createElement("button");
    for (const key of ["Enter", "ArrowLeft", "ArrowUp"]) {
      expect(press(button, key).defaultPrevented).toBe(true);
    }
  });

  it("ignores keys the engine doesn't map", () => {
    const button = document.createElement("button");
    expect(press(button, "a").defaultPrevented).toBe(false);
  });
});
