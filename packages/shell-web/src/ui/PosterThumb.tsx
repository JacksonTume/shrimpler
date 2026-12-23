// SPDX-License-Identifier: AGPL-3.0-or-later
// Small poster for the leading slot of a ListRow (search results, history).

export function PosterThumb({ src }: { src?: string }) {
  return (
    <span
      style={{
        width: 40,
        height: 56,
        flexShrink: 0,
        borderRadius: "var(--r-sm)",
        overflow: "hidden",
        background: "var(--surface-2)",
        display: "block",
      }}
    >
      {src !== undefined && (
        <img
          src={src}
          alt=""
          loading="lazy"
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      )}
    </span>
  );
}
