// SPDX-License-Identifier: AGPL-3.0-or-later
// Player glyphs as inline SVG. Unicode symbols and emoji render differently (or
// not at all) across browsers and TVs, and these controls must be recognisable.

import type { ReactNode } from "react";

export type IconName =
  | "play"
  | "pause"
  | "back10"
  | "forward10"
  | "volume"
  | "muted"
  | "subtitles"
  | "speed"
  | "next"
  | "replay"
  | "fullscreen"
  | "pip"
  | "crop"
  | "exitFullscreen"
  | "check"
  | "external"
  | "sources";

const stroke = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round",
  strokeLinejoin: "round",
} as const;

const ten = (
  <text
    x="12"
    y="16.2"
    textAnchor="middle"
    fontSize="8"
    fontWeight="700"
    fill="currentColor"
    fontFamily="var(--font-body)"
  >
    10
  </text>
);

const speaker = <path d="M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z" />;

const PATHS: Record<IconName, ReactNode> = {
  play: (
    <path d="M8 5.2v13.6a.8.8 0 0 0 1.2.7l10.6-6.8a.8.8 0 0 0 0-1.4L9.2 4.5a.8.8 0 0 0-1.2.7z" />
  ),
  pause: (
    <>
      <rect x="6" y="5" width="4.2" height="14" rx="1.2" />
      <rect x="13.8" y="5" width="4.2" height="14" rx="1.2" />
    </>
  ),
  back10: (
    <>
      <path
        {...stroke}
        d="M7.5 5.6A8.5 8.5 0 1 0 12 4.4H8.2M10.8 1.8 8.2 4.4 10.8 7"
      />
      {ten}
    </>
  ),
  forward10: (
    <>
      <path
        {...stroke}
        d="M16.5 5.6A8.5 8.5 0 1 1 12 4.4h3.8M13.2 1.8l2.6 2.6L13.2 7"
      />
      {ten}
    </>
  ),
  volume: (
    <>
      {speaker}
      <path
        {...stroke}
        d="M15 9.2a4 4 0 0 1 0 5.6M17.6 6.6a7.6 7.6 0 0 1 0 10.8"
      />
    </>
  ),
  muted: (
    <>
      {speaker}
      <path {...stroke} d="m15.5 9.5 5 5m0-5-5 5" />
    </>
  ),
  subtitles: (
    <>
      <rect {...stroke} x="3" y="5" width="18" height="14" rx="2.5" />
      <path {...stroke} d="M7 11.2h4M14 11.2h3M7 15h2.5M12.5 15H17" />
    </>
  ),
  speed: (
    <path
      {...stroke}
      d="M5.2 18.5a9 9 0 1 1 13.6 0M12 13.5l4-4.5M12 13.6v-.1"
    />
  ),
  next: (
    <>
      <path d="M5 5.8v12.4a.8.8 0 0 0 1.2.7l9.3-6.2a.8.8 0 0 0 0-1.4L6.2 5.1a.8.8 0 0 0-1.2.7z" />
      <rect x="17" y="5" width="2.6" height="14" rx="1" />
    </>
  ),
  replay: (
    <path
      {...stroke}
      d="M7.5 5.6A8.5 8.5 0 1 0 12 4.4H8.2M10.8 1.8 8.2 4.4 10.8 7"
    />
  ),
  fullscreen: (
    <path
      {...stroke}
      d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4"
    />
  ),
  exitFullscreen: (
    <path
      {...stroke}
      d="M9 4v4a1 1 0 0 1-1 1H4M20 9h-4a1 1 0 0 1-1-1V4M15 20v-4a1 1 0 0 1 1-1h4M4 15h4a1 1 0 0 1 1 1v4"
    />
  ),
  pip: (
    <>
      <path
        {...stroke}
        d="M11 18.5H5A1.5 1.5 0 0 1 3.5 17V7A1.5 1.5 0 0 1 5 5.5h14A1.5 1.5 0 0 1 20.5 7v3.5"
      />
      <rect x="13" y="13" width="8.5" height="6.5" rx="1.2" />
    </>
  ),
  crop: (
    <path
      {...stroke}
      d="M3.5 5.5h17M3.5 18.5h17M12 9.5v5M10 10.8 12 8.8l2 2M10 13.2l2 2 2-2"
    />
  ),
  check: <path {...stroke} d="m5 12.5 4.5 4.5L19 7.5" />,
  sources: (
    <path
      {...stroke}
      d="m12 3.5 8.5 4.5L12 12.5 3.5 8zM3.5 12l8.5 4.5 8.5-4.5M3.5 16l8.5 4.5 8.5-4.5"
    />
  ),
  external: (
    <path
      {...stroke}
      d="M13.5 4H20v6.5M20 4l-9 9M9 5.5H5.5A1.5 1.5 0 0 0 4 7v11.5A1.5 1.5 0 0 0 5.5 20H17a1.5 1.5 0 0 0 1.5-1.5V15"
    />
  ),
};

export function Icon({ name, size = 24 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden
      style={{ display: "block", flexShrink: 0 }}
    >
      {PATHS[name]}
    </svg>
  );
}
