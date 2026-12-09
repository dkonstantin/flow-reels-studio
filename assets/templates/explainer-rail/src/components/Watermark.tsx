import React from "react";
import { C, SANS, HEAD_Y, BRAND, DESIGN_SYSTEM } from "../theme";

/** Faint handle on the right, aligned to the rail head, like a creator watermark. */
export const Watermark: React.FC<{ handle?: string; opacity?: number; light?: boolean; bgMode?: "paper" | "dark" | "alert" }> = ({ handle = BRAND.name, opacity = 1, light = false, bgMode }) => {
  const key = bgMode || (light ? "dark" : "paper");
  const bgs = (DESIGN_SYSTEM?.backgrounds || {}) as Record<string, { mute?: string }>;
  const col = bgs[key]?.mute || (light ? "#FFFFFF" : C.muted);
  const op = (key === "alert" ? 0.85 : key === "dark" ? 0.78 : 0.72) * opacity;
  return (
    <div data-wiz-target="brand" style={{ position: "absolute", right: 71, top: HEAD_Y - 44, display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 10, opacity: op }}>
      <svg width="22" height="22" viewBox="0 0 24 24"><rect x="2" y="2" width="20" height="20" rx="6" fill="none" stroke={col} strokeWidth="2" /><path d="M10 8 L16 12 L10 16Z" fill={col} /></svg>
      <div style={{ fontFamily: SANS, fontWeight: 700, fontSize: 13, letterSpacing: 1.5, color: col }}>{handle.toUpperCase()}</div>
    </div>
  );
};
