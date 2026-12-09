import React from "react";
import { interpolate } from "remotion";
import tl from "../timeline.json";
import { C, SANS, SANS_WEIGHT, SANS_NAME, SERIF, SERIF_WEIGHT, SERIF_STYLE, SURFACE } from "../theme";
import { clamp, useT } from "../lib";

/** Keyword box: brand italic serif (Playfair Display) inside accent selection frame with corner handles. */
const KeyBox: React.FC<{ word: string; on: number; mode?: "paper" | "dark" | "red" }> = ({ word, on, mode = "paper" }) => {
  const trail = word.match(/[.,!?:]+$/)?.[0] ?? "";
  const core = word.slice(0, word.length - trail.length);
  const darkKw = SURFACE.darkHighlight || "#FFE600";
  const paperKw = SURFACE.paperHighlight || C.accent;
  const alertKw = SURFACE.alertHighlight || "#FFFFFF";
  const isPill = SURFACE.keywordStyle === "highlight_pill";
  const customBg = mode === "red"
    ? SURFACE.alertHighlightBg
    : mode === "dark"
      ? SURFACE.darkHighlightBg
      : SURFACE.paperHighlightBg;
  const bg = (isPill && customBg)
    ? customBg
    : (mode === "red"
      ? "rgba(255,255,255,0.18)"
      : mode === "dark"
        ? `color-mix(in srgb, ${darkKw} 14%, transparent)`
        : C.accentSoft);
  const fg = mode === "red"
    ? alertKw
    : mode === "dark"
      ? darkKw
      : paperKw;
  const outlineCol = mode === "red"
    ? alertKw
    : mode === "dark"
      ? darkKw
      : paperKw;
  const handleBg = mode === "dark" ? C.bgDark : "#fff";
  const handle = (s: React.CSSProperties) => (
    <div style={{ position: "absolute", width: 6, height: 6, background: handleBg, border: `2px solid ${outlineCol}`, ...s }} />
  );
  return (
    <span data-caption-keyword data-wiz-target="caption-kw" style={{
      position: "relative",
      display: "inline-block",
      padding: isPill ? "2px 12px" : "2px 10px 1px",
      margin: "0 2px",
      borderRadius: isPill ? 10 : 0,
      background: bg,
      outline: (isPill && customBg) ? "none" : `2.5px solid ${outlineCol}`,
      color: fg,
      fontFamily: isPill ? SANS : SERIF,
      fontStyle: isPill ? "normal" : SERIF_STYLE,
      fontSize: (isPill ? 34 : 38) * SURFACE.captionScale,
      lineHeight: `${42 * SURFACE.captionScale}px`,
      fontWeight: isPill ? SANS_WEIGHT : SERIF_WEIGHT,
      fontSynthesis: "none",
      whiteSpace: "nowrap"
    }}>
      {core}{trail}
      {on > 0.5 && !isPill && (
        <>
          {handle({ left: -4, top: -4 })}
          {handle({ right: -4, top: -4 })}
          {handle({ left: -4, bottom: -4 })}
          {handle({ right: -4, bottom: -4 })}
        </>
      )}
    </span>
  );
};

const isDynamic = (tl as { mode?: string }).mode === "dynamic";
const configuredOutro = tl.chapters.find((c) => c.scene === "Outro" || c.id === "cta");

/**
 * Kinetic captions:
 * - Safe zone: shifts right (left: 135px) and below the active node badge when the vertical rail is visible.
 * - Words appear in exact sync with speech/lipsync (no blurred/gray future word spoilers).
 * - Automatic flex-wrap into 1 or 2 clean lines with larger font.
 */
export const Captions: React.FC<{ platform?: "instagram" | "youtube" | "tiktok" | "other" | "clean" }> = ({ platform = "instagram" }) => {
  const t = useT();
  const ov = platform !== "instagram" ? (tl as any).platform_cta?.[platform] : null;
  const outroCh = ov?.disable_outro
    ? undefined
    : ov?.append_outro
      ? { id: "cta", scene: "Outro", start: ov.outro_start, end: ov.duration, bg: ov.outro_bg || "paper" }
      : (configuredOutro || (isDynamic ? undefined : tl.chapters[tl.chapters.length - 1]));
  const recapCh = isDynamic ? outroCh : (tl.chapters.find((c) => c.scene === "Recap") || outroCh);
  const railChs = tl.chapters.filter((c) =>
    isDynamic ? (c.id !== outroCh?.id && c.scene !== "Outro" && c.id !== "cta") : !["Hook", "Recap", "Outro"].includes(c.scene)
  );
  const firstRailStart = railChs[0]?.start ?? 0;
  const railEnd = recapCh?.start ?? (ov?.duration || tl.duration);
  const groups = (ov?.groups && ov.groups.length) ? ov.groups : tl.groups;
  const g = groups.find((x: any) => t >= x.start - 0.05 && t < x.end);
  // Check dynamically if rail or outro is active at time t
  const isOutro = Boolean(outroCh && t >= outroCh.start - 0.05);
  const currCh = tl.chapters.find((c) => t >= c.start && t < c.end) || (outroCh && t >= outroCh.start ? outroCh : undefined);
  const forcedPreviewBg = typeof window !== "undefined" ? (window as any).releaseStyle?.preview_background : undefined;
  const rawBg = (!forcedPreviewBg && isOutro && SURFACE.cta.bg)
    ? SURFACE.cta.bg
    : ((currCh as { bg?: string } | undefined)?.bg || "paper");
  const isDark = rawBg === "dark";
  const isRed = rawBg === "red" || rawBg === "alert";
  const bgMode: "paper" | "dark" | "red" = isRed ? "red" : isDark ? "dark" : "paper";

  if (!g) return null;

  // Filter only words that have been spoken up to current time (no future spoilers)
  const spokenWords = g.words.filter((w) => t >= w.s - 0.04);
  if (spokenWords.length === 0) return null;

  const onRail = !isOutro && railChs.length > 0 && t >= firstRailStart && t < railEnd;
  const captionTop = isOutro ? 100 : (onRail ? 236 : 145);
  const captionHeight = isOutro ? 95 : (onRail ? 148 : 110);

  return (
    <div data-caption-bg={bgMode} data-wiz-target="caption" style={{
      position: "absolute",
      top: captionTop,
      left: onRail ? 140 : 48,
      right: onRail ? 34 : 48,
      height: captionHeight,
      display: "flex",
      flexWrap: "wrap",
      justifyContent: "center",
      alignItems: "center",
      alignContent: "center",
      textAlign: "center",
      fontFamily: SANS,
      fontSize: (SANS_NAME === "Press Start 2P" ? 23 : 35) * SURFACE.captionScale,
      fontWeight: SANS_WEIGHT,
      fontSynthesis: "none",
      letterSpacing: -0.5,
      lineHeight: `${44 * SURFACE.captionScale}px`,
      pointerEvents: "none",
      zIndex: 100
    }}>
      {spokenWords.map((w, i) => {
        const age = t - w.s;
        const pop = interpolate(age, [0, 0.1], [0.84, 1], clamp);
        const normalColor = isRed ? SURFACE.alertInk : isDark ? SURFACE.darkInk : SURFACE.paperInk;
        const activeColor = w.kw ? (isRed ? SURFACE.alertHighlight : isDark ? SURFACE.darkHighlight : (SURFACE.paperHighlight || C.accent)) : normalColor;
        const wordText = String(w.w || "").replace(/(?:\.{1,3}|…)+$/g, "");

        return (
          <span
            key={i}
            style={{
              display: "inline-flex",
              alignItems: "center",
              margin: "2px 6px",
              transform: `scale(${pop})`,
              color: activeColor
            }}
          >
            {w.kw ? <KeyBox word={wordText} on={1} mode={bgMode} /> : wordText}
          </span>
        );
      })}
    </div>
  );
};
