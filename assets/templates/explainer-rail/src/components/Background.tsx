import React from "react";
import { AbsoluteFill } from "remotion";
import { C, SURFACE } from "../theme";

export type BackgroundMode = "paper" | "dark" | "alert";

function makePatternStyle(pattern: string, dotColor: string, size: number, scrollY: number): React.CSSProperties {
  if (pattern === "clean") {
    return {};
  }
  if (pattern === "grid") {
    return {
      backgroundImage: `linear-gradient(${dotColor} 1px, transparent 1px), linear-gradient(90deg, ${dotColor} 1px, transparent 1px)`,
      backgroundSize: `${size}px ${size}px`,
      backgroundPosition: `0px ${(-scrollY) % size}px`,
    };
  }
  if (pattern === "diagonal") {
    const step = Math.max(8, Math.round(size / 2));
    return {
      backgroundImage: `repeating-linear-gradient(-45deg, transparent, transparent ${step}px, ${dotColor} ${step}px, ${dotColor} ${step + 1.5}px)`,
    };
  }
  const scaledDot = withScaledAlpha(dotColor, 3.6, 0.78);
  return {
    backgroundImage: `radial-gradient(${scaledDot} 1.7px, transparent 2.0px)`,
    backgroundSize: `${size}px ${size}px`,
    backgroundPosition: `${Math.round(size / 2)}px ${(-scrollY + Math.round(size / 2)) % size}px`,
  };
}

function withScaledAlpha(color: string, mult: number, maxAlpha: number): string {
  const raw = String(color || "").trim();
  const m = raw.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)$/i);
  if (!m) return color;
  const baseAlpha = m[4] !== undefined ? Number(m[4]) : 1;
  if (!Number.isFinite(baseAlpha) || baseAlpha <= 0) return `rgba(${m[1]}, ${m[2]}, ${m[3]}, 0)`;
  const scaled = Math.min(maxAlpha, baseAlpha * mult);
  return `rgba(${m[1]}, ${m[2]}, ${m[3]}, ${Number(scaled.toFixed(3))})`;
}

function withAlpha(color: string, opacity: number): string {
  const clean = color.replace(/^#/, "");
  if (clean.length !== 6) return color;
  const value = Number.parseInt(clean, 16);
  return `rgba(${(value >> 16) & 255}, ${(value >> 8) & 255}, ${value & 255}, ${opacity})`;
}

function whiteGlowStyle(opacity: number): React.CSSProperties {
  const midOpacity = Number((opacity * 0.52).toFixed(3));
  return {
    background: `radial-gradient(ellipse 92% 76% at ${SURFACE.whiteGlowCenter}, ${withAlpha(SURFACE.whiteGlowColor, opacity)} 0%, ${withAlpha(SURFACE.whiteGlowColor, midOpacity)} 44%, transparent 86%)`,
    pointerEvents: "none",
  };
}

/** Tactile design canvas with configurable background pattern & modes */
export const Background: React.FC<{ scrollY?: number; mode?: BackgroundMode; wizTarget?: string }> = ({ scrollY = 0, mode = "paper", wizTarget = "bg" }) => {
  if (mode === "dark") {
    return (
      <>
        <AbsoluteFill data-wiz-target={wizTarget} data-wiz-bg="dark" style={{
          backgroundColor: C.bgDark,
          ...makePatternStyle(SURFACE.bgPattern, SURFACE.darkDot, SURFACE.patternSize, scrollY),
        }} />
        <AbsoluteFill style={whiteGlowStyle(SURFACE.darkWhiteGlowOpacity)} />
      </>
    );
  }

  if (mode === "alert") {
    return (
      <>
        <AbsoluteFill data-wiz-target={wizTarget} data-wiz-bg="alert" style={{
          backgroundColor: C.bgAlert || C.accentDark,
          ...makePatternStyle(SURFACE.bgPattern, SURFACE.alertDot, SURFACE.patternSize, scrollY),
        }} />
        <AbsoluteFill style={whiteGlowStyle(SURFACE.alertWhiteGlowOpacity)} />
      </>
    );
  }

  const hasCustomPaperGlow = Boolean(SURFACE.whiteGlowColor)
    && SURFACE.whiteGlowColor.toUpperCase() !== "#FFFFFF"
    && SURFACE.darkWhiteGlowOpacity > 0;
  // Default: Light Paper canvas
  return (
    <>
      <AbsoluteFill data-wiz-target={wizTarget} data-wiz-bg="paper" style={{
        backgroundColor: C.paper,
        ...makePatternStyle(SURFACE.bgPattern, SURFACE.paperDot, SURFACE.patternSize, scrollY),
      }} />
      {hasCustomPaperGlow && <AbsoluteFill style={whiteGlowStyle(SURFACE.darkWhiteGlowOpacity)} />}
    </>
  );
};
