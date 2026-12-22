// SPDX-License-Identifier: AGPL-3.0-or-later
// The seek bar, and the player's resting focus (ADR-0022): with it focused,
// Left/Right skip and Enter plays or pauses, so those keys do the same thing
// whether or not the controls are showing. A drag previews and seeks on release.

import { useRef, useState } from "react";
import type { PointerEvent } from "react";
import { formatTime, labels, skipStep } from "@shrimpler/shared-ui";
import type { UseSeekerResult } from "@shrimpler/shared-ui";
import { useFocusable } from "../../focus";
import { isHeldEnter } from "./ControlButton";

interface TimelineProps {
  focusKey: string;
  durationSec: number;
  bufferedSec: number;
  seeker: UseSeekerResult;
  onTogglePlay: () => void;
  /** Up/Down; return false when handled, true to let the focus engine move. */
  onVertical: (direction: string) => boolean;
}

export function Timeline({
  focusKey,
  durationSec,
  bufferedSec,
  seeker,
  onTogglePlay,
  onVertical,
}: TimelineProps) {
  const [hoverSec, setHoverSec] = useState<number | null>(null);
  const dragging = useRef(false);
  const seekable = Number.isFinite(durationSec) && durationSec > 0;

  const { ref, focused, focusSelf } = useFocusable<object, HTMLDivElement>({
    focusKey,
    onEnterPress: (_props, details) => {
      if (!isHeldEnter(details)) onTogglePlay();
    },
    onArrowPress: (direction, _props, details) => {
      if (direction !== "left" && direction !== "right") {
        return onVertical(direction);
      }
      const step = skipStep((details.pressedKeys[direction] ?? 1) - 1);
      seeker.nudge(direction === "left" ? -step : step);
      return false;
    },
  });

  const secAt = (event: PointerEvent): number => {
    const box = ref.current.getBoundingClientRect();
    const fraction = box.width > 0 ? (event.clientX - box.left) / box.width : 0;
    return Math.min(1, Math.max(0, fraction)) * durationSec;
  };
  const percent = (sec: number): number =>
    seekable ? Math.min(100, Math.max(0, (sec / durationSec) * 100)) : 0;

  const shown = percent(seeker.shownSec);
  const bubbleSec = seeker.targetSec ?? hoverSec;

  return (
    <div
      ref={ref}
      className="reef-timeline"
      role="slider"
      tabIndex={0}
      aria-label={labels.seek}
      aria-valuemin={0}
      aria-valuemax={seekable ? Math.floor(durationSec) : 0}
      aria-valuenow={Math.floor(seeker.shownSec)}
      aria-valuetext={formatTime(seeker.shownSec)}
      aria-disabled={!seekable}
      data-focused={focused}
      data-active={seeker.targetSec !== null}
      onFocus={() => focusSelf()}
      onMouseDown={(event) => event.preventDefault()}
      onPointerDown={(event) => {
        if (!seekable || event.button !== 0) return;
        dragging.current = true;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        seeker.preview(secAt(event));
      }}
      onPointerMove={(event) => {
        if (!seekable) return;
        if (event.pointerType === "mouse") setHoverSec(secAt(event));
        if (dragging.current) seeker.preview(secAt(event));
      }}
      onPointerUp={() => {
        if (!dragging.current) return;
        dragging.current = false;
        seeker.commit();
      }}
      onPointerCancel={() => {
        dragging.current = false;
        seeker.cancel();
      }}
      onPointerLeave={() => setHoverSec(null)}
    >
      {bubbleSec !== null && seekable && (
        <span
          className="reef-player-tip"
          style={{
            position: "absolute",
            bottom: "calc(100% - 2px)",
            // Kept inside the bar at both ends.
            left: `clamp(2rem, ${percent(bubbleSec)}%, calc(100% - 2rem))`,
            transform: "translateX(-50%)",
            padding: "0.2rem 0.6rem",
            borderRadius: "var(--r-sm)",
            background: "var(--surface-2)",
            boxShadow: "var(--shadow)",
            fontSize: "var(--fs-small)",
            fontWeight: 600,
            fontVariantNumeric: "tabular-nums",
            pointerEvents: "none",
          }}
        >
          {formatTime(bubbleSec)}
        </span>
      )}
      <span className="reef-timeline-track">
        <span
          style={{
            width: `${percent(bufferedSec)}%`,
            background: "rgba(243, 235, 224, 0.28)",
          }}
        />
        {hoverSec !== null && (
          <span
            style={{
              width: `${percent(hoverSec)}%`,
              background: "rgba(243, 235, 224, 0.2)",
            }}
          />
        )}
        <span
          style={{
            width: `${shown}%`,
            background:
              "linear-gradient(90deg, var(--coral-deep), var(--coral))",
          }}
        />
      </span>
      {seekable && (
        <span className="reef-timeline-thumb" style={{ left: `${shown}%` }} />
      )}
    </div>
  );
}
