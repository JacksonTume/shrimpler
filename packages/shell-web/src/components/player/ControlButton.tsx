// SPDX-License-Identifier: AGPL-3.0-or-later
// A round icon button for the player bar. Its name appears above it on hover or
// focus, so an icon never has to be guessed, with a mouse or with a remote.

import { useState } from "react";
import { useFocusable } from "../../focus";
import type { KeyPressDetails } from "../../focus";
import { Icon } from "./icons";
import type { IconName } from "./icons";

/** True for the auto-repeats of a held Enter key; only the first press counts. */
export function isHeldEnter(details?: KeyPressDetails): boolean {
  return (details?.pressedKeys["enter"] ?? 1) > 1;
}

interface ControlButtonProps {
  icon: IconName;
  label: string;
  onPress: () => void;
  /** Keyboard shortcut, shown after the name. */
  hint?: string;
  focusKey?: string;
  pressed?: boolean;
  expanded?: boolean;
  /** A dark disc behind the icon, for buttons that sit on the bare picture. */
  backed?: boolean;
  /** Diameter in px. */
  size?: number;
  /** A short value beside the icon, e.g. "1.5×". */
  value?: string;
  /** Pin the name to the button's right edge (last button in the row). */
  alignEnd?: boolean;
}

export function ControlButton({
  icon,
  label,
  onPress,
  hint,
  focusKey,
  pressed,
  expanded,
  backed = false,
  size = 44,
  value,
  alignEnd = false,
}: ControlButtonProps) {
  const [hovered, setHovered] = useState(false);
  const { ref, focused, focusSelf } = useFocusable<object, HTMLButtonElement>({
    focusKey,
    onEnterPress: (_props, details) => {
      if (!isHeldEnter(details)) onPress();
    },
  });
  return (
    <span style={{ position: "relative", display: "inline-flex" }}>
      <button
        ref={ref}
        type="button"
        className="reef-player-button"
        data-focused={focused}
        // Tab focus and spatial focus stay the same thing; a mouse press takes
        // neither, so the arrow keys keep seeking after a click.
        onFocus={() => focusSelf()}
        onMouseDown={(event) => event.preventDefault()}
        onPointerEnter={(event) => setHovered(event.pointerType === "mouse")}
        onPointerLeave={() => setHovered(false)}
        onClick={onPress}
        aria-label={label}
        aria-pressed={pressed}
        aria-expanded={expanded}
        style={{
          minWidth: size,
          height: size,
          padding: value !== undefined ? "0 0.7rem" : 0,
          gap: "0.35rem",
          borderRadius: "var(--r-pill)",
          background: backed ? "rgba(0, 0, 0, 0.55)" : undefined,
          color: pressed === true ? "var(--coral)" : "var(--sand)",
          fontSize: "var(--fs-small)",
          fontWeight: 600,
          fontVariantNumeric: "tabular-nums",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <Icon name={icon} size={Math.round(size * 0.56)} />
        {value}
      </button>
      {(hovered || focused) && expanded !== true && (
        <span
          aria-hidden
          className="reef-player-tip"
          style={{
            position: "absolute",
            bottom: "calc(100% + 10px)",
            ...(alignEnd
              ? { right: 0 }
              : { left: "50%", transform: "translateX(-50%)" }),
            padding: "0.25rem 0.6rem",
            borderRadius: "var(--r-sm)",
            background: "var(--surface-2)",
            boxShadow: "var(--shadow)",
            fontSize: "var(--fs-caption)",
            fontWeight: 500,
            whiteSpace: "nowrap",
            pointerEvents: "none",
          }}
        >
          {label}
          {hint !== undefined && hovered && (
            <span style={{ color: "var(--sand-dim)" }}>{`  ${hint}`}</span>
          )}
        </span>
      )}
    </span>
  );
}
