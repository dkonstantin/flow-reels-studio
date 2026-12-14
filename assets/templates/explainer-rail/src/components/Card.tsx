import React from "react";
import { C, SHADOW, SANS, SURFACE } from "../theme";

export const Card: React.FC<{
  style?: React.CSSProperties;
  darkShadow?: boolean;
  halftone?: boolean;
  bgMode?: "paper" | "dark" | "alert";
  children: React.ReactNode;
}> = ({ style, darkShadow = false, halftone = true, bgMode, children }) => {
  const radius = (style?.borderRadius as number | string | undefined) ?? SURFACE.radius;
  const scShadow = bgMode ? SURFACE.screenCards[bgMode] : SURFACE;
  const resolvedBorderColor = scShadow.borderColor || SURFACE.borderColor;
  const dotColor = darkShadow ? (bgMode && SURFACE.screenCards[bgMode].borderColor ? resolvedBorderColor : "rgba(255,255,255,0.28)") : resolvedBorderColor;
  const shStyle = scShadow.shadowStyle;
  const showOffsetShadow = halftone && (shStyle === "halftone" || shStyle === "hard");
  const softBlurPx = Math.max(2, Math.round(scShadow.softShadowBlur * 0.67));
  const softYPx = Math.max(2, Math.round(softBlurPx * 0.45));
  const softOp = scShadow.softShadowOpacity;
  const computedBoxShadow =
    shStyle === "none"
      ? "none"
      : shStyle === "glow"
        ? `0 0 36px ${scShadow.shadowGlowCss}, 0 12px 26px rgba(10, 12, 20, 0.24)`
        : shStyle === "soft"
          ? `0 ${softYPx}px ${softBlurPx}px rgba(15, 16, 20, ${softOp.toFixed(3)}), 0 ${Math.max(1, Math.round(softYPx * 0.35))}px ${Math.max(2, Math.round(softBlurPx * 0.35))}px rgba(15, 16, 20, ${(softOp * 0.5).toFixed(3)})`
          : SHADOW;
  const glassProps: React.CSSProperties = SURFACE.cardSurface === "glass"
    ? { backdropFilter: "blur(14px)", WebkitBackdropFilter: "blur(14px)" }
    : {};
  const defaultBorder = SURFACE.borderWidth > 0 ? `${SURFACE.borderWidth}px solid ${resolvedBorderColor}` : "none";
  const resolvedOffset = SURFACE.shadowOffset > 0 ? SURFACE.shadowOffset : (shStyle === "hard" ? 9 : 12);

  return (
    <div style={{ position: "relative", width: style?.width ?? "auto", height: style?.height ?? "auto" }}>
      {showOffsetShadow && (
        <div
          style={{
            position: "absolute",
            left: resolvedOffset,
            top: resolvedOffset,
            width: "100%",
            height: "100%",
            borderRadius: radius,
            ...(shStyle === "hard"
              ? { backgroundColor: darkShadow ? C.accent : resolvedBorderColor, opacity: darkShadow ? 0.85 : 1 }
              : {
                  backgroundImage: `radial-gradient(${dotColor} 1.6px, transparent 1.8px)`,
                  backgroundSize: "6px 6px",
                  opacity: 0.94,
                }),
            pointerEvents: "none",
            zIndex: 0,
          }}
        />
      )}
      <div
        style={{
          position: "relative",
          background: C.card,
          borderRadius: radius,
          boxShadow: computedBoxShadow,
          border: defaultBorder,
          fontFamily: SANS,
          color: C.ink,
          zIndex: 1,
          ...glassProps,
          ...style,
          width: style?.width ? "100%" : undefined,
          height: style?.height ? "100%" : undefined,
        }}
      >
        {children}
      </div>
    </div>
  );
};

export const Pill: React.FC<{ active?: boolean; children: React.ReactNode; style?: React.CSSProperties }> = ({ active, children, style }) => (
  <div style={{
    display: "inline-flex",
    alignItems: "center",
    gap: 6,
    padding: "6px 14px",
    borderRadius: 999,
    fontFamily: SANS,
    fontSize: 14,
    fontWeight: 700,
    background: active ? C.accent : "#fff",
    color: active ? "#fff" : C.ink,
    border: active ? "none" : `1.5px solid ${C.line}`,
    boxShadow: active ? `0 6px 16px ${C.accentGlow}` : "0 2px 4px rgba(0,0,0,.06)",
    whiteSpace: "nowrap",
    ...style
  }}>
    {children}
  </div>
);

/** Simple brand folder glyph */
export const Folder: React.FC<{ size?: number; glyph?: string }> = ({ size = 80, glyph }) => (
  <svg width={size} height={size * 0.8} viewBox="0 0 100 80">
    <path d="M4 12 Q4 4 12 4 H38 L46 12 H88 Q96 12 96 20 V70 Q96 78 88 78 H12 Q4 78 4 70Z" fill={C.accentDark} />
    <path d="M4 24 Q4 18 10 18 H90 Q96 18 96 24 V70 Q96 78 88 78 H12 Q4 78 4 70Z" fill={C.accent} />
    {glyph && <text x="50" y="58" textAnchor="middle" fontSize="28" fill="#fff" fontWeight="700">{glyph}</text>}
  </svg>
);
