// SPDX-License-Identifier: AGPL-3.0-or-later
// The panel above the player bar: a pick-one list per section. Picks apply at
// once and leave the panel open, so the effect is visible before closing it
// (Back, a click on the picture, or the button that opened it).

import { useEffect } from "react";
import type { ReactNode } from "react";
import { FocusContext, setFocus, useFocusable } from "../../focus";
import { isHeldEnter } from "./ControlButton";
import { Icon } from "./icons";

const MENU_FOCUS_KEY = "PLAYER_MENU";

export function PlayerMenu({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  const { ref, focusKey } = useFocusable<object, HTMLDivElement>({
    focusKey: MENU_FOCUS_KEY,
    isFocusBoundary: true,
  });
  useEffect(() => {
    // Open on the current choice rather than the top of the list.
    const active = ref.current?.querySelector<HTMLElement>(
      '[aria-checked="true"]',
    );
    void setFocus(active?.dataset["focusKey"] ?? MENU_FOCUS_KEY);
  }, [ref]);
  return (
    <FocusContext.Provider value={focusKey}>
      <div
        ref={ref}
        role="dialog"
        aria-label={title}
        className="reef-player-menu"
      >
        {children}
      </div>
    </FocusContext.Provider>
  );
}

export function MenuSection({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <section role="radiogroup" aria-label={title}>
      <h2
        style={{
          padding: "0.4rem 0.75rem",
          fontSize: "var(--fs-small)",
          fontWeight: 500,
          color: "var(--sand-dim)",
        }}
      >
        {title}
      </h2>
      {children}
    </section>
  );
}

export function MenuOption({
  id,
  label,
  selected,
  detail,
  indent = false,
  onPick,
}: {
  /** Unique within the player; used as the focus key. */
  id: string;
  label: string;
  selected: boolean;
  /** Dim trailing text, e.g. how many versions there are. */
  detail?: string;
  indent?: boolean;
  onPick: () => void;
}) {
  const optionKey = `PLAYER_OPTION:${id}`;
  const { ref, focused, focusSelf } = useFocusable<object, HTMLButtonElement>({
    focusKey: optionKey,
    onEnterPress: (_props, details) => {
      if (!isHeldEnter(details)) onPick();
    },
    onFocus: () => ref.current?.scrollIntoView?.({ block: "nearest" }),
  });
  return (
    <button
      ref={ref}
      type="button"
      role="radio"
      aria-checked={selected}
      className="reef-player-option"
      data-focus-key={optionKey}
      data-focused={focused}
      onFocus={() => focusSelf()}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPick}
      style={{
        paddingLeft: indent ? "2.75rem" : "0.75rem",
        fontWeight: selected ? 600 : 400,
        color: selected ? "var(--sand)" : "var(--sand-dim)",
      }}
    >
      <span style={{ width: 18, color: "var(--coral)" }}>
        {selected && <Icon name="check" size={18} />}
      </span>
      <span style={{ flex: 1 }}>{label}</span>
      {detail !== undefined && (
        <span
          style={{ color: "var(--sand-dim)", fontSize: "var(--fs-caption)" }}
        >
          {detail}
        </span>
      )}
    </button>
  );
}
