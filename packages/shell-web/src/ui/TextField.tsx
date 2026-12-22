// SPDX-License-Identifier: AGPL-3.0-or-later
// Styled, focusable text input. Bakes in the TV wrinkle the screens repeat by
// hand: the spatial-nav engine only tracks logical focus, so on focus we also
// move real DOM focus onto the field (onFocus → ref.focus()) so keystrokes land.
// Renders an optional visible label wrapper; forwards value/type/placeholder/
// disabled/aria-label.
//
// Inside the field, Enter submits the enclosing form and Left/Right move the
// caret (the engine guard in ../focus/engine.ts leaves those keys native).
// Left/Right only hand focus to a neighbour once the caret is already at that
// edge, so a remote can still reach e.g. the Search button beside the field.

import { useRef } from "react";
import type {
  ChangeEvent,
  CSSProperties,
  KeyboardEvent,
  ReactNode,
} from "react";
import { useFocusable } from "../focus";

interface TextFieldProps {
  value: string;
  onChangeText: (value: string) => void;
  label?: ReactNode;
  type?: "text" | "search" | "url" | "password";
  placeholder?: string;
  disabled?: boolean;
  focusKey?: string;
  "aria-label"?: string;
  style?: CSSProperties;
}

export function TextField({
  value,
  onChangeText,
  label,
  type = "text",
  placeholder,
  disabled,
  focusKey,
  style,
  ...rest
}: TextFieldProps) {
  // Caret edges as they were when the key went down. The engine handles the
  // arrow after the browser has already moved the caret, so reading the
  // selection there would be one step late.
  const edges = useRef({ atStart: true, atEnd: true });
  const { ref, focused, focusSelf } = useFocusable<object, HTMLInputElement>({
    focusKey,
    onFocus: () => ref.current?.focus(),
    // Give DOM focus back too. Otherwise Enter on the button moved to would
    // also submit this field's form.
    onBlur: () => ref.current?.blur(),
    onArrowPress: (direction) => {
      if (direction === "left") return edges.current.atStart;
      if (direction === "right") return edges.current.atEnd;
      return true;
    },
  });

  function onKeyDown(event: KeyboardEvent<HTMLInputElement>): void {
    const el = event.currentTarget;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    // null when the input type has no selection API: treat as at both edges.
    edges.current = {
      atStart: start === null || (start === 0 && end === 0),
      atEnd:
        end === null || (start === el.value.length && end === el.value.length),
    };
  }

  const input = (
    <input
      ref={ref}
      type={type}
      value={value}
      data-focused={focused}
      disabled={disabled}
      placeholder={placeholder}
      onChange={(e: ChangeEvent<HTMLInputElement>) =>
        onChangeText(e.target.value)
      }
      onKeyDown={onKeyDown}
      // A click puts DOM focus here; move the engine's focus too, so Enter
      // isn't also handed to whatever it had focused before.
      onFocus={() => {
        if (!focused) focusSelf();
      }}
      aria-label={rest["aria-label"]}
      style={{
        display: "block",
        width: "100%",
        marginTop: label !== undefined ? "0.4rem" : 0,
        padding: "0.65rem 0.85rem",
        borderRadius: "var(--r-md)",
        border: "1px solid var(--line-strong)",
        background: "var(--surface)",
        color: "var(--sand)",
        fontSize: "var(--fs-body)",
        opacity: disabled === true ? 0.55 : 1,
        ...style,
      }}
    />
  );

  if (label === undefined) {
    return input;
  }
  return (
    <label
      style={{
        display: "block",
        fontSize: "var(--fs-small)",
        color: "var(--sand-dim)",
      }}
    >
      {label}
      {input}
    </label>
  );
}
