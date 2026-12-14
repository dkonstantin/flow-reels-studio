import React from "react";
import { Img, Loop, OffthreadVideo, interpolate, staticFile } from "remotion";
import { C, SANS, BEBAS, BEBAS_WEIGHT, DISPLAY_NAME, HAND, HAND_WEIGHT, STAGE, SURFACE, DESIGN_SYSTEM, IS_CONDENSED_DISPLAY, CARD_FONT_SCALE, scaleDisplaySize, contrastInkHex, withCardOpacity, withCardFill } from "../theme";
import { Card } from "../components/Card";
import { clamp, easeInOut, prog, useT, usePop } from "../lib";

export interface PlanCard {
  type: "gif" | "image" | "code" | "video";
  name?: string;
  src?: string;
  video_file?: string;
  video_frames?: number;
  fit?: "cover" | "contain";
  frame?: boolean;
  start_sec?: number;
  text: string;
  style?: "illustration" | "ui" | "photo";
  at?: number;
  frames_count?: number;
  fps?: number;
  kpi?: string;
  accent?: boolean;
  num?: string;
  icon?: string;
  icon_svg?: string;
  icon_is_brand?: boolean;
  icons?: string[];
  icons_svg?: Array<{ name?: string; svg: string; is_brand?: boolean }>;
  card_bg?: string;
  card_ink?: string;
  edge_bg?: string;
  aspect?: string;
  text_scale?: number;
  media_zoom?: number;
  media_x?: number;
  media_y?: number;
  badge?: string;
}

export interface PlanOverlay {
  type: "stamp" | "pill" | "note" | "cursor_click" | "arrow" | "connector" | "arrow_pointer";
  text?: string;
  target?: number;
  from?: number;
  to?: number;
  pos?: "tr" | "tl" | "br" | "bl" | "center" | "tc" | "bc";
  at?: number;
  rot?: number;
  tone?: "yellow" | "accent" | "dark" | "green" | "white";
  effect?: "both" | "zoom" | "accent";
  hidden?: boolean;
}

export interface DynamicChapter {
  id: string;
  label: string;
  scene: string;
  start: number;
  end: number;
  bg?: string;
  layout?: string;
  cards?: PlanCard[];
  overlays?: PlanOverlay[];
  lettering?: string | { text: string; arrow?: string; at?: number; rot?: number };
}

const Stage: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div
    style={{
      position: "absolute",
      left: STAGE.left,
      top: STAGE.top + 22,
      width: STAGE.right - STAGE.left,
      height: STAGE.bottom - STAGE.top + 135,
    }}
  >
    {children}
  </div>
);

interface BentoSlot {
  x: number;
  y: number;
  w: number;
  h: number;
  aspect?: string;
}

export const DynamicRailScene: React.FC<{ chapter: DynamicChapter }> = ({ chapter }) => {
  const t = useT();
  const cards = chapter.cards || [];
  const n = cards.length;
  const bg = chapter.bg || "paper";
  const stageW = STAGE.right - STAGE.left; // ~547px in 720p coord space
  const gridH = 516; // Bento grid height starting tight below captions
  const padX = 10;
  const padRight = 46; // Reserves ~107px (in 1080p) right margin for Reels/Shorts UI buttons
  const areaW = stageW - padX - padRight;
  const gap = SURFACE.cardGap;

  const isVisual = (c?: PlanCard) => Boolean(c && (c.type === "gif" || c.type === "image"));

  const bentoMap = (DESIGN_SYSTEM as unknown as { bento_grids?: Record<string, { slots: readonly BentoSlot[] }> }).bento_grids || {};
  const resolveLayoutKey = (): string => {
    if (chapter.layout && bentoMap[chapter.layout]) return chapter.layout;
    if (n <= 1) return "grid_1_hero";
    if (n === 2) return "grid_2_stack";
    if (n === 3) return isVisual(cards[0]) && isVisual(cards[1]) ? "grid_2_1" : "grid_1_2";
    if (n === 4) return "grid_2x2";
    return "grid_6";
  };

  const layoutKey = resolveLayoutKey();
  const getRect = (idx: number): { left: number; top: number; width: number; height: number; aspect: string } => {
    const spec = bentoMap[layoutKey];
    if (spec && Array.isArray(spec.slots) && spec.slots.length) {
      const s = spec.slots[Math.min(idx, spec.slots.length - 1)];
      const lg = s.x > 0.01 ? gap / 2 : 0;
      const rg = s.x + s.w < 0.99 ? gap / 2 : 0;
      const tg = s.y > 0.01 ? gap / 2 : 0;
      const bgap = s.y + s.h < 0.99 ? gap / 2 : 0;
      const width = s.w * areaW - lg - rg;
      const height = s.h * gridH - tg - bgap;
      const left = padX + s.x * areaW + lg;
      const top = 8 + s.y * gridH + tg;
      const card = cards[idx];
      if (layoutKey === "grid_1_hero" && isVisual(card) && !card.edge_bg && !card.card_bg) {
        const sq = Math.min(436, Math.round(areaW * 0.88));
        return { left: padX + (areaW - sq) / 2, top: 12, width: sq, height: sq, aspect: "square" };
      }
      return { left, top, width, height, aspect: s.aspect || "square" };
    }
    return { left: padX, top: 8, width: areaW, height: gridH, aspect: "square" };
  };

  const rects = cards.map((_, i) => getRect(i));
  const isDark = bg === "dark";
  const isAlert = bg === "alert" || bg === "red";
  const resolveTokenColor = (val: string): string => {
    const raw = String(val || "").trim();
    if (!raw) return "";
    if (raw === "accent") return C.accent;
    if (raw === "yellow") return SURFACE.visualHighlight;
    return raw;
  };
  const isLightHex = (color: string): boolean => {
    const clean = String(color || "").trim().replace(/^#/, "");
    if (clean.length !== 6) return false;
    const r = parseInt(clean.slice(0, 2), 16);
    const g = parseInt(clean.slice(2, 4), 16);
    const b = parseInt(clean.slice(4, 6), 16);
    return 0.299 * r + 0.587 * g + 0.114 * b > 142;
  };

  const clickOv = SURFACE.overlays && n >= 2 ? (chapter.overlays || []).find((ov) => ov.type === "cursor_click") : undefined;
  const clickTargetIdx = clickOv ? Math.max(0, Math.min(n - 1, clickOv.target ?? 0)) : -1;
  const clickAt = clickOv ? chapter.start + (clickOv.at ?? 32) / 30 : chapter.start + 9999;
  const clickPop = usePop(clickAt, 13);
  const clicked = Boolean(clickOv && t >= clickAt);
  const clickEffect = clickOv?.effect || "both";
  const clickTone = clickOv?.tone || "accent";
  const activeScSet = isDark ? SURFACE.screenCards.dark : isAlert ? SURFACE.screenCards.alert : SURFACE.screenCards.paper;
  const useScreenClickAccent = (clickTone === "yellow" || clickTone === "accent") && (isDark || activeScSet.hasCustomAccentCard);
  const customClickBgFill = withCardFill(activeScSet.accentCard, activeScSet.accentCardGradTo, activeScSet.accentCardGradAngle, SURFACE.cardOpacity);
  const yellowAccentTheme = useScreenClickAccent
    ? { bg: customClickBgFill, fg: activeScSet.accentCardInk, border: activeScSet.borderColor || SURFACE.borderColor, glow: `0 14px 32px color-mix(in srgb, ${activeScSet.accentCard} 45%, transparent)` }
    : { bg: SURFACE.visualHighlight, fg: "#111111", border: "#111111", glow: "0 14px 32px rgba(255,230,0,0.45)" };
  const clickColorMap: Record<string, { bg: string; fg: string; border: string; glow: string }> = {
    accent: yellowAccentTheme,
    green: { bg: SURFACE.visualSuccess, fg: "#FFFFFF", border: "#111111", glow: "0 14px 32px rgba(5,196,107,0.45)" },
    yellow: yellowAccentTheme,
    dark: { bg: "#111116", fg: "#FFFFFF", border: SURFACE.visualHighlight, glow: "0 14px 32px rgba(255,230,0,0.28)" },
  };
  const activeClickTheme = clickColorMap[clickTone] || clickColorMap.accent;
  const pressKick = clicked && t < clickAt + 0.22
    ? interpolate(t, [clickAt, clickAt + 0.05, clickAt + 0.22], [0.94, 1.03, 1], clamp)
    : 1;
  const regularOverlays = (SURFACE.overlays ? chapter.overlays || [] : []).filter((ov) => ov.type !== "cursor_click" && !ov.hidden).slice(0, 3);
  const cardPop0 = usePop(chapter.start + (cards[0]?.at ?? 0) / 30);
  const cardPop1 = usePop(chapter.start + (cards[1]?.at ?? 14) / 30);
  const cardPop2 = usePop(chapter.start + (cards[2]?.at ?? 28) / 30);
  const cardPop3 = usePop(chapter.start + (cards[3]?.at ?? 42) / 30);
  const cardPop4 = usePop(chapter.start + (cards[4]?.at ?? 56) / 30);
  const cardPop5 = usePop(chapter.start + (cards[5]?.at ?? 70) / 30);
  const cardPops = [cardPop0, cardPop1, cardPop2, cardPop3, cardPop4, cardPop5];
  const overlayArrowPops = [
    usePop(chapter.start + (regularOverlays[0]?.at ?? 22) / 30),
    usePop(chapter.start + (regularOverlays[1]?.at ?? 40) / 30),
    usePop(chapter.start + (regularOverlays[2]?.at ?? 58) / 30),
  ];
  const overlayBadgePops = [
    usePop(chapter.start + (regularOverlays[0]?.at ?? 24) / 30),
    usePop(chapter.start + (regularOverlays[1]?.at ?? 44) / 30),
    usePop(chapter.start + (regularOverlays[2]?.at ?? 64) / 30),
  ];

  const isCustomCssColor = (val?: string): boolean => {
    const s = String(val || "").trim();
    return /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s) || /^(rgb|hsl)a?\(/i.test(s) || /^linear-gradient\(/i.test(s);
  };
  const resolveExplicitCardBg = (raw?: string): string => {
    const s = String(raw || "").trim();
    if (!s) return "";
    if (isCustomCssColor(s)) return s;
    const low = s.toLowerCase();
    if (low === "white" || low === "paper") return "#FFFFFF";
    if (low === "dark" || low === "black") return "#18181B";
    if (low === "red" || low === "alert" || low === "accent") return C.accent;
    if (low === "yellow") return SURFACE.visualHighlight;
    return "";
  };

  const getCardSurface = (card: PlanCard | undefined, idx: number): "white" | "dark" | "red" => {
    if (!card) return "white";
    const explicitBg = resolveExplicitCardBg(card.card_bg);
    if (explicitBg && isCustomCssColor(explicitBg)) {
      return isLightHex(explicitBg) ? "white" : "dark";
    }
    if (isVisual(card)) {
      const req = (card.card_bg || "").toLowerCase();
      const eb = (card.edge_bg || "").toUpperCase();
      if (req === "dark" || eb === "#121214" || eb === "#18181B" || eb === "#111116") return "dark";
      if (req === "red" || req === "alert" || eb === "#FB2C16" || eb === C.accent.toUpperCase()) return "red";
      return "white";
    }
    if (card.type === "video") return card.card_bg === "white" ? "white" : "dark";
    const hl = !clickOv && (Boolean(card.accent) || (SURFACE.autoHighlight && n >= 2 && idx === n - 1 && !isAlert));
    if (isDark) return hl ? "red" : "dark";
    if (isAlert) return hl ? "dark" : "white";
    return hl ? "dark" : "white";
  };

  return (
    <Stage>
      {cards.map((card, idx) => {
        const rect = rects[idx];
        const atSec = chapter.start + (card.at ?? idx * 14) / 30;
        const p = cardPops[idx];
        const age = Math.max(0, t - atSec);
        const idleY = Math.sin(t * 2.3 + idx * 1.4) * 3.5;
        const idleR = Math.cos(t * 1.8 + idx * 1.1) * 0.7;
        const microPulse = 1 + 0.01 * Math.sin(t * Math.PI * 2 + idx);

        const isClickTarget = Boolean(clickOv && n >= 2 && idx === clickTargetIdx);
        const applyColor = Boolean(isClickTarget && clicked && clickEffect !== "zoom");
        const applyZoom = Boolean(isClickTarget && clicked && clickEffect !== "accent");
        const focusScale = applyZoom
          ? interpolate(clickPop, [0, 1], [1, 1.07], clamp) * pressKick
          : 1;
        const focusOpacity = 1;
        const focusZ = isClickTarget && clicked ? 25 : idx + 2;

        const isHighlight = !clickOv && (Boolean(card.accent) || (SURFACE.autoHighlight && n >= 2 && idx === n - 1 && !isAlert));
        const isGlass = SURFACE.cardSurface === "glass";
        const cardOpacity = SURFACE.cardOpacity;
        const scSet = isDark ? SURFACE.screenCards.dark : isAlert ? SURFACE.screenCards.alert : SURFACE.screenCards.paper;
        const rawNormalBg = scSet.card;
        const rawAccentBg = scSet.accentCard;
        const baseCardBg = isHighlight
          ? withCardFill(rawAccentBg, scSet.accentCardGradTo, scSet.accentCardGradAngle, isGlass ? (cardOpacity ?? 0.85) : cardOpacity)
          : isGlass
            ? (cardOpacity !== undefined
              ? withCardFill(rawNormalBg, scSet.cardGradTo, scSet.cardGradAngle, cardOpacity)
              : (scSet.cardGradTo
                ? withCardFill(rawNormalBg, scSet.cardGradTo, scSet.cardGradAngle, isDark ? 0.22 : isAlert ? 0.14 : 0.72)
                : (rawNormalBg.startsWith("rgba") ? rawNormalBg : isDark ? "rgba(255,255,255,0.08)" : isAlert ? "rgba(255,255,255,0.14)" : "rgba(255,255,255,0.72)")))
            : withCardFill(rawNormalBg, scSet.cardGradTo, scSet.cardGradAngle, cardOpacity);
        const baseCardFg = isHighlight
          ? scSet.accentCardInk
          : (isAlert && isGlass && !SURFACE.screenCards.alert.hasCustomCardInk ? "#FFFFFF" : scSet.cardInk);
        const baseBorderCol = scSet.borderColor || SURFACE.borderColor;

        const explicitCodeBg = resolveExplicitCardBg(card.card_bg);
        const resolvedBaseBg = explicitCodeBg || baseCardBg;
        const resolvedBaseFg = isCustomCssColor(card.card_ink)
          ? String(card.card_ink).trim()
          : (explicitCodeBg ? contrastInkHex(explicitCodeBg) : baseCardFg);

        const cardBg = applyColor ? activeClickTheme.bg : resolvedBaseBg;
        const cardFg = applyColor ? activeClickTheme.fg : resolvedBaseFg;
        const borderCol = applyColor ? activeClickTheme.border : baseBorderCol;
        const cardGlow = applyColor || applyZoom ? activeClickTheme.glow : undefined;

        const transform = `translateY(${(1 - p) * 28 + idleY}px) rotate(${idleR}deg) scale(${(0.86 + 0.14 * p) * microPulse * focusScale})`;

        if (isVisual(card) && card.name) {
          const totalFrames = card.type === "image" ? 1 : Math.max(1, card.frames_count || 9);
          const fpsGif = card.fps || 10;
          const frameIdx = totalFrames === 1 ? 0 : Math.floor(age * fpsGif) % totalFrames;
          const explicitMediaBg = resolveExplicitCardBg(card.card_bg);
          const seamlessBg = explicitMediaBg || card.edge_bg || null;
          const fitMode = card.fit || "contain";
          const isCover = fitMode === "cover";
          const rawZoom = Number(card.media_zoom);
          const hasCustomZoom = Number.isFinite(rawZoom) && rawZoom > 0 && Math.abs(rawZoom - 1) > 0.002;
          const zoomVal = Number.isFinite(rawZoom) && rawZoom > 0 ? Math.min(3.0, Math.max(0.4, rawZoom)) : (isCover ? 1.02 : 1);
          const mxVal = Number.isFinite(Number(card.media_x)) ? Math.min(60, Math.max(-60, Number(card.media_x))) : 0;
          const myVal = Number.isFinite(Number(card.media_y)) ? Math.min(60, Math.max(-60, Number(card.media_y))) : 0;
          const hasMediaShift = Math.abs(mxVal) > 0.1 || Math.abs(myVal) > 0.1;
          const mediaTransform = (hasCustomZoom || hasMediaShift || zoomVal !== 1)
            ? `translate(${mxVal.toFixed(1)}%, ${myVal.toFixed(1)}%) scale(${zoomVal.toFixed(3)})`
            : undefined;
          const edgeToEdge = Boolean(seamlessBg || isCover || hasCustomZoom || hasMediaShift);

          return (
            <div
              key={idx}
              data-wiz-target="card"
              data-card-idx={idx}
              data-card-kind={card.type}
              data-wiz-bg={isAlert ? "alert" : isDark ? "dark" : "paper"}
              style={{
                position: "absolute",
                left: rect.left,
                top: rect.top,
                width: rect.width,
                height: rect.height,
                opacity: Math.min(1, p * 1.4) * focusOpacity,
                zIndex: focusZ,
                transform,
              }}
            >
              <Card
                darkShadow={isDark}
                bgMode={isDark ? "dark" : isAlert ? "alert" : "paper"}
                style={{
                  width: "100%",
                  height: "100%",
                  padding: edgeToEdge ? 0 : SURFACE.mediaPadding,
                  background: seamlessBg || SURFACE.cardMediaFill || "#FFFFFF",
                  border: `${applyColor || applyZoom ? SURFACE.borderWidth + 1 : SURFACE.borderWidth}px solid ${applyColor ? activeClickTheme.bg : baseBorderCol}`,
                  ...(cardGlow ? { boxShadow: cardGlow } : {}),
                  borderRadius: SURFACE.mediaRadius,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  overflow: "hidden",
                  position: "relative",
                }}
              >
                <Img
                  src={staticFile(`gifs/${card.name}/f_${frameIdx}.png`)}
                  style={{
                    width: "100%",
                    height: "100%",
                    objectFit: fitMode,
                    transform: mediaTransform,
                    transformOrigin: "center center",
                    borderRadius: edgeToEdge ? 0 : Math.max(0, SURFACE.mediaRadius - SURFACE.mediaPadding - SURFACE.borderWidth),
                  }}
                />
                {card.badge && (
                  <div
                    data-wiz-target="badge"
                    style={{
                      position: "absolute",
                      left: 10,
                      right: 10,
                      bottom: 8,
                      background: ((card.accent ? scSet.accentBadgeFill : scSet.badgeFill)
                        || (!SURFACE.hasPerScreenBadgeFill ? SURFACE.badgeFill : "")
                        || C.accent),
                      color: ((card.accent ? scSet.accentBadgeInk : scSet.badgeInk)
                        || (!SURFACE.hasPerScreenBadgeInk ? SURFACE.badgeInk : "")
                        || "#FFFFFF"),
                      fontFamily: BEBAS,
                      fontSize: 22,
                      fontWeight: BEBAS_WEIGHT,
                      textAlign: "center",
                      borderRadius: SURFACE.badgeRadius,
                      padding: "3px 10px",
                      letterSpacing: 1.2,
                    }}
                  >
                    {card.badge}
                  </div>
                )}
              </Card>
            </div>
          );
        }

        if (card.type === "video" && card.video_file) {
          const loopFrames = Math.max(30, card.video_frames || 150);
          const startFromF = Math.round((card.start_sec || 0) * 30);
          const padPx = card.frame ? SURFACE.mediaPadding : 0;
          const explicitVideoBg = resolveExplicitCardBg(card.card_bg);
          const vZoomRaw = Number(card.media_zoom);
          const vZoom = Number.isFinite(vZoomRaw) && vZoomRaw > 0 ? Math.min(3.0, Math.max(0.4, vZoomRaw)) : 1;
          const vx = Number.isFinite(Number(card.media_x)) ? Math.min(60, Math.max(-60, Number(card.media_x))) : 0;
          const vy = Number.isFinite(Number(card.media_y)) ? Math.min(60, Math.max(-60, Number(card.media_y))) : 0;
          const vTf = (Math.abs(vZoom - 1) > 0.002 || Math.abs(vx) > 0.1 || Math.abs(vy) > 0.1)
            ? `translate(${vx.toFixed(1)}%, ${vy.toFixed(1)}%) scale(${vZoom.toFixed(3)})`
            : undefined;
          return (
            <div
              key={idx}
              data-wiz-target="card"
              data-card-idx={idx}
              data-card-kind="video"
              data-wiz-bg={isAlert ? "alert" : isDark ? "dark" : "paper"}
              style={{
                position: "absolute",
                left: rect.left,
                top: rect.top,
                width: rect.width,
                height: rect.height,
                opacity: Math.min(1, p * 1.4) * focusOpacity,
                zIndex: focusZ,
                transform,
              }}
            >
              <Card
                darkShadow={isDark}
                bgMode={isDark ? "dark" : isAlert ? "alert" : "paper"}
                style={{
                  width: "100%",
                  height: "100%",
                  padding: padPx,
                  background: explicitVideoBg || (card.card_bg === "white" ? "#FFFFFF" : "#111116"),
                  border: `${applyColor || applyZoom ? SURFACE.borderWidth + 1 : SURFACE.borderWidth}px solid ${applyColor ? activeClickTheme.bg : baseBorderCol}`,
                  ...(cardGlow ? { boxShadow: cardGlow } : {}),
                  borderRadius: SURFACE.mediaRadius,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  overflow: "hidden",
                }}
              >
                <Loop durationInFrames={loopFrames}>
                  <OffthreadVideo
                    muted
                    startFrom={startFromF}
                    src={staticFile(card.video_file)}
                    style={{
                      width: "100%",
                      height: "100%",
                      objectFit: card.fit || "cover",
                      transform: vTf,
                      transformOrigin: "center center",
                      borderRadius: Math.max(0, SURFACE.mediaRadius - padPx - SURFACE.borderWidth),
                    }}
                  />
                </Loop>
              </Card>
            </div>
          );
        }

        const txt = (card.text || "").toUpperCase();
        const isNarrow = rect.width < 205;
        const fs = n === 1 ? 48 : rect.width > 420 ? 38 : isNarrow ? (txt.length > 14 ? 23 : 26) : (txt.length > 16 ? 26 : 32);
        return (
          <div
            data-text-card-bg={bg === "dark" ? "dark" : bg === "red" || String(bg) === "alert" ? "red" : "paper"}
            data-wiz-target={isHighlight || applyColor ? "card-accent" : "card"}
            data-card-idx={idx}
            data-card-kind="code"
            data-wiz-bg={bg === "dark" ? "dark" : bg === "red" || String(bg) === "alert" ? "alert" : "paper"}
            key={idx}
            style={{
              position: "absolute",
              left: rect.left,
              top: rect.top,
              width: rect.width,
              height: rect.height,
              opacity: Math.min(1, p * 1.4) * focusOpacity,
              zIndex: focusZ,
              transform,
            }}
          >
            <Card
              darkShadow={isDark}
              bgMode={isDark ? "dark" : isAlert ? "alert" : "paper"}
              style={{
                width: "100%",
                height: "100%",
                padding: SURFACE.textPadding ?? (isNarrow ? "10px 10px" : "14px 18px"),
                background: cardBg,
                color: cardFg,
                border: `${applyColor ? SURFACE.borderWidth + 1 : SURFACE.borderWidth}px solid ${borderCol}`,
                ...(cardGlow ? { boxShadow: cardGlow } : {}),
                borderRadius: SURFACE.mediaRadius,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                textAlign: "center",
              }}
            >
              {(() => {
                const allowBadges = SURFACE.autoBadges;
                const hasExplicitNum = allowBadges && card.num !== undefined && String(card.num).trim() !== "";
                const extraIcons = Array.isArray(card.icons_svg) ? card.icons_svg : [];
                const hasMultiIcons = extraIcons.length > 0;
                const hasIcon = Boolean(card.icon_svg);
                const isBrandIcon = Boolean(card.icon_is_brand);
                const bMode = SURFACE.badgeStyle || "solid";
                const isAccentVariant = applyColor ? (clickTone === "yellow" || clickTone === "accent") : isHighlight;
                const legacyFill = !SURFACE.hasPerScreenBadgeFill ? SURFACE.badgeFill : undefined;
                const legacyInk = !SURFACE.hasPerScreenBadgeInk ? SURFACE.badgeInk : undefined;
                const customBadgeFill = (isAccentVariant ? scSet.accentBadgeFill : scSet.badgeFill) || legacyFill;
                const customBadgeInk = (isAccentVariant ? scSet.accentBadgeInk : scSet.badgeInk) || legacyInk;
                const hasCustomBadgeFill = Boolean(customBadgeFill && (bMode === "solid" || bMode === "bordered"));
                const plainIcon = isDark && isHighlight && !isBrandIcon && !hasCustomBadgeFill;
                const clickDefaultBadgeBg = (useScreenClickAccent && activeScSet.hasCustomAccentCard)
                  ? SURFACE.visualHighlight
                  : ((clickTone === "yellow" || clickTone === "accent") ? "transparent" : SURFACE.visualHighlight);
                const clickBadgeBg = (bMode === "outline" || bMode === "minimal")
                  ? "transparent"
                  : (customBadgeFill || clickDefaultBadgeBg);
                const isPlainClickIcon = applyColor && !hasCustomBadgeFill && clickBadgeBg === "transparent" && !isBrandIcon;
                const showNumOnly = allowBadges && !hasIcon && !hasMultiIcons && (hasExplicitNum || (n >= 3 && card.num !== ""));
                const badgeBg = applyColor
                  ? clickBadgeBg
                  : (customBadgeFill || (plainIcon ? "transparent" : (isDark || isHighlight ? SURFACE.darkHighlight : C.accent)));
                const badgeFg = customBadgeInk || (applyColor
                  ? (badgeBg === "transparent" ? cardFg : contrastInkHex(badgeBg))
                  : plainIcon ? (SURFACE.screenCards.dark.accentCardInk || "#111111")
                  : customBadgeFill ? contrastInkHex(customBadgeFill)
                  : (isDark || isHighlight ? contrastInkHex(SURFACE.darkHighlight) : "#FFFFFF"));
                const accentInk = isDark && !isHighlight ? SURFACE.darkHighlight : isHighlight ? SURFACE.visualHighlight : C.accent;
                const useAccentGradientBadge = !customBadgeFill && !plainIcon && !applyColor && !isDark && !isHighlight && (bMode === "solid" || bMode === "bordered");
                const resolvedBadgeBg = plainIcon || applyColor
                  ? badgeBg
                  : bMode === "soft_tint"
                    ? (isDark || isHighlight ? "rgba(255,255,255,0.14)" : C.accentSoft)
                    : (bMode === "outline" || bMode === "minimal")
                      ? "transparent"
                      : (useAccentGradientBadge ? SURFACE.accentFill : badgeBg);
                const resolvedBadgeFg = plainIcon || applyColor
                  ? badgeFg
                  : (customBadgeInk || ((bMode === "soft_tint" || bMode === "outline" || bMode === "minimal")
                    ? (isDark && isHighlight ? "#111111" : accentInk)
                    : badgeFg));
                const resolvedBadgeBorder = bMode === "bordered"
                  ? `2.5px solid ${baseBorderCol}`
                  : bMode === "soft_tint"
                    ? (isDark || isHighlight ? "1.5px solid rgba(255,255,255,0.20)" : `1.5px solid ${C.accentGlow}`)
                    : bMode === "outline"
                      ? `2px solid ${resolvedBadgeFg}`
                      : "none";
                const badgePadZero = bMode === "minimal";

                if (hasMultiIcons) {
                  const count = extraIcons.length;
                  const itemSz = !txt
                    ? (count <= 4 ? (isNarrow ? 44 : 62) : (isNarrow ? 38 : 50))
                    : (count <= 4 ? (isNarrow ? 36 : 46) : (isNarrow ? 32 : 40));
                  return (
                    <div
                      data-wiz-target="badge"
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        justifyContent: "center",
                        gap: isNarrow ? 7 : 10,
                        marginBottom: txt ? 14 : 0,
                      }}
                    >
                      {extraIcons.map((ic, iIdx) => (
                        <div
                          key={iIdx}
                          style={
                            ic?.is_brand
                              ? {
                                  width: itemSz,
                                  height: itemSz,
                                  borderRadius: SURFACE.badgeRadius,
                                  background: "#FFFFFF",
                                  border: "1.5px solid rgba(17,17,22,0.14)",
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  padding: Math.round(itemSz * 0.08),
                                  flexShrink: 0,
                                  overflow: "hidden",
                                }
                              : {
                                  width: itemSz,
                                  height: itemSz,
                                  borderRadius: SURFACE.badgeRadius,
                                  background: resolvedBadgeBg,
                                  color: resolvedBadgeFg,
                                  border: resolvedBadgeBorder,
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "center",
                                  padding: badgePadZero ? Math.round(itemSz * 0.08) : Math.round(itemSz * 0.2),
                                  flexShrink: 0,
                                }
                          }
                          dangerouslySetInnerHTML={{ __html: ic?.svg || "" }}
                        />
                      ))}
                    </div>
                  );
                }
                if (hasIcon && !txt) {
                  const heroSz = isNarrow ? 66 : 92;
                  return (
                    <div
                      data-wiz-target="badge"
                      style={
                        isBrandIcon
                          ? {
                              width: heroSz,
                              height: heroSz,
                              borderRadius: SURFACE.badgeRadius,
                              background: "#FFFFFF",
                              border: "2px solid rgba(17,17,22,0.14)",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              padding: Math.round(heroSz * 0.08),
                              overflow: "hidden",
                            }
                          : {
                              width: heroSz,
                              height: heroSz,
                              borderRadius: SURFACE.badgeRadius,
                              background: resolvedBadgeBg,
                              color: resolvedBadgeFg,
                              border: (plainIcon || isPlainClickIcon) ? "none" : (bMode === "solid" ? "2.5px solid #111111" : resolvedBadgeBorder),
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              padding: badgePadZero ? Math.round(heroSz * 0.1) : Math.round(heroSz * 0.22),
                            }
                      }
                      dangerouslySetInnerHTML={{ __html: card.icon_svg || "" }}
                    />
                  );
                }
                if (hasIcon && hasExplicitNum) {
                  const icSz = isNarrow ? 20 : 22;
                  return (
                    <div
                      data-wiz-target="badge"
                      style={{
                        display: "inline-flex",
                        alignItems: "center",
                        gap: 7,
                        fontFamily: BEBAS,
                        fontSize: isNarrow ? 22 : 24,
                        fontWeight: BEBAS_WEIGHT,
                        letterSpacing: 1.5,
                        WebkitTextStroke: IS_CONDENSED_DISPLAY ? "0.7px currentColor" : undefined,
                        paintOrder: "stroke fill",
                        padding: "3px 12px 2px",
                        borderRadius: SURFACE.badgeRadius,
                        background: resolvedBadgeBg,
                        color: resolvedBadgeFg,
                        border: resolvedBadgeBorder,
                        marginBottom: 14,
                      }}
                    >
                      <span
                        style={
                          isBrandIcon
                            ? {
                                width: icSz,
                                height: icSz,
                                display: "inline-flex",
                                alignItems: "center",
                                justifyContent: "center",
                                flexShrink: 0,
                                background: "#FFFFFF",
                                borderRadius: SURFACE.badgeRadius,
                                padding: 2,
                                overflow: "hidden",
                              }
                            : { width: icSz, height: icSz, display: "inline-flex", alignItems: "center", justifyContent: "center", flexShrink: 0 }
                        }
                        dangerouslySetInnerHTML={{ __html: card.icon_svg || "" }}
                      />
                      <span>{card.num}</span>
                    </div>
                  );
                }
                if (hasIcon) {
                  const boxSz = isNarrow ? 46 : 56;
                  return (
                    <div
                      data-wiz-target="badge"
                      style={
                        isBrandIcon
                          ? {
                              width: boxSz,
                              height: boxSz,
                              borderRadius: SURFACE.badgeRadius,
                              background: "#FFFFFF",
                              border: "1.5px solid rgba(17,17,22,0.14)",
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              padding: Math.round(boxSz * 0.08),
                              marginBottom: 14,
                              flexShrink: 0,
                              overflow: "hidden",
                            }
                          : {
                              width: boxSz,
                              height: boxSz,
                              borderRadius: SURFACE.badgeRadius,
                              background: resolvedBadgeBg,
                              color: resolvedBadgeFg,
                              border: resolvedBadgeBorder,
                              display: "flex",
                              alignItems: "center",
                              justifyContent: "center",
                              padding: badgePadZero ? Math.round(boxSz * 0.08) : Math.round(boxSz * 0.21),
                              marginBottom: 14,
                              flexShrink: 0,
                            }
                      }
                      dangerouslySetInnerHTML={{ __html: card.icon_svg || "" }}
                    />
                  );
                }
                if (showNumOnly) {
                  return (
                    <div
                      data-wiz-target="badge"
                      style={{
                        fontFamily: BEBAS,
                        fontSize: isNarrow ? 22 : 24,
                        fontWeight: BEBAS_WEIGHT,
                        letterSpacing: 1.5,
                        WebkitTextStroke: IS_CONDENSED_DISPLAY ? "0.7px currentColor" : undefined,
                        paintOrder: "stroke fill",
                        padding: "3px 12px 2px",
                        borderRadius: SURFACE.badgeRadius,
                        background: resolvedBadgeBg,
                        color: resolvedBadgeFg,
                        border: resolvedBadgeBorder,
                        marginBottom: 14,
                      }}
                    >
                      {card.num || String(idx + 1).padStart(2, "0")}
                    </div>
                  );
                }
                return null;
              })()}
              {txt && (() => {
                const minCardFs = IS_CONDENSED_DISPLAY ? 23 : 19;
                const reqTextScale = Number(card.text_scale);
                const textScale = Number.isFinite(reqTextScale) ? Math.min(1.35, Math.max(0.6, reqTextScale)) : 1;
                const finalFs = Math.max(minCardFs, Math.round(scaleDisplaySize(fs, minCardFs) * textScale));
                return (
                <div
                  data-wiz-target="card-title"
                  style={{
                    fontFamily: BEBAS,
                    fontSize: finalFs,
                    fontWeight: BEBAS_WEIGHT,
                    fontSynthesis: "none",
                    WebkitTextStroke: IS_CONDENSED_DISPLAY ? "0.8px currentColor" : undefined,
                    paintOrder: "stroke fill",
                    lineHeight: DISPLAY_NAME === "Press Start 2P" ? 1.2 : 1.1,
                    letterSpacing: IS_CONDENSED_DISPLAY ? 1.1 : -0.3,
                  }}
                >
                  {txt}
                </div>
                );
              })()}
              {card.kpi && (
                <div
                  data-wiz-target="card-kpi"
                  style={{
                    fontFamily: BEBAS,
                    fontWeight: BEBAS_WEIGHT,
                    fontSize: Math.max(18, Math.round((isNarrow ? 24 : 28) * Math.max(0.64, CARD_FONT_SCALE < 1 ? CARD_FONT_SCALE + 0.14 : 1))),
                    WebkitTextStroke: IS_CONDENSED_DISPLAY ? "0.7px currentColor" : undefined,
                    paintOrder: "stroke fill",
                    letterSpacing: 1.4,
                    color: applyColor
                      ? (useScreenClickAccent ? cardFg : clickTone === "yellow" || clickTone === "accent" ? C.accentDark : clickTone === "green" ? "#FFFFFF" : SURFACE.visualHighlight)
                      : resolveTokenColor(scSet.kpiColor || (!SURFACE.hasPerScreenKpiColor ? SURFACE.kpiColor : "")) || (
                          (isDark && isHighlight) ? C.accentDark
                          : (isDark || isHighlight ? SURFACE.darkHighlight : C.accent)
                        ),
                    marginTop: 8,
                  }}
                >
                  {card.kpi}
                </div>
              )}
            </Card>
          </div>
        );
      })}

      {regularOverlays.map((ov, oi) => {
        if (ov.type === "arrow" || ov.type === "connector" || ov.type === "arrow_pointer") {
          const isPointer = ov.type === "arrow_pointer" || (ov.target !== undefined && ov.from === undefined);
          const atSec = chapter.start + (ov.at ?? 22 + oi * 18) / 30;
          if (t < atSec - 0.05) return null;

          const drawProgress = interpolate(t, [atSec, atSec + 0.38], [0, 1], clamp);
          const p = overlayArrowPops[oi];
          const tone = ov.tone || (isDark ? "yellow" : isAlert ? "white" : "accent");
          const customArrow = resolveTokenColor(activeScSet.arrowColor || (!SURFACE.hasPerScreenArrowColor ? SURFACE.arrowColor : ""));
          const arrowColor = customArrow || (
            tone === "accent"
              ? C.accent
              : tone === "yellow"
                ? SURFACE.visualHighlight
                : tone === "green"
                  ? SURFACE.visualSuccess
                  : tone === "white"
                    ? "#FFFFFF"
                    : isDark ? SURFACE.visualHighlight : "#111116"
          );

          let x1: number, y1: number, x2: number, y2: number, cx: number, cy: number;
          let labelX = 0, labelY = 0;

          if (isPointer) {
            const tIdx = Math.max(0, Math.min(rects.length - 1, ov.target ?? 0));
            const r = rects[tIdx] || { left: 100, top: 100, width: 300, height: 220 };
            const bx = r.left + r.width / 2;
            const by = r.top + r.height / 2;
            const pos = ov.pos || (oi % 2 === 0 ? "tr" : "tl");
            if (pos === "tr") {
              x1 = bx + r.width * 0.40 + 50; y1 = by - r.height * 0.40 - 60;
              x2 = bx + r.width * 0.30; y2 = by - r.height * 0.35;
              cx = x1 - 12; cy = y2 - 40;
              labelX = x1 + 16; labelY = y1 - 20;
            } else if (pos === "tl") {
              x1 = bx - r.width * 0.40 - 50; y1 = by - r.height * 0.40 - 60;
              x2 = bx - r.width * 0.30; y2 = by - r.height * 0.35;
              cx = x1 + 12; cy = y2 - 40;
              labelX = x1 - 16; labelY = y1 - 20;
            } else if (pos === "br") {
              x1 = bx + r.width * 0.40 + 50; y1 = by + r.height * 0.40 + 60;
              x2 = bx + r.width * 0.30; y2 = by + r.height * 0.35;
              cx = x1 - 12; cy = y2 + 40;
              labelX = x1 + 16; labelY = y1 + 20;
            } else {
              x1 = bx - r.width * 0.40 - 50; y1 = by + r.height * 0.40 + 60;
              x2 = bx - r.width * 0.30; y2 = by + r.height * 0.35;
              cx = x1 + 12; cy = y2 + 40;
              labelX = x1 - 16; labelY = y1 + 20;
            }
          } else {
            const fIdx = Math.max(0, Math.min(rects.length - 1, ov.from ?? 0));
            const tIdx = Math.max(0, Math.min(rects.length - 1, ov.to ?? 1));
            const r1 = rects[fIdx] || { left: 50, top: 100, width: 250, height: 200 };
            const r2 = rects[tIdx] || { left: 350, top: 100, width: 250, height: 200 };
            const b1 = { x: r1.left + r1.width / 2, y: r1.top + r1.height / 2, w: r1.width, h: r1.height };
            const b2 = { x: r2.left + r2.width / 2, y: r2.top + r2.height / 2, w: r2.width, h: r2.height };
            const dx = b2.x - b1.x;
            const dy = b2.y - b1.y;
            const dist = Math.hypot(dx, dy) || 1;

            if (Math.abs(dy) < 55) {
              const sgn = Math.sign(dx) || 1;
              x1 = b1.x + sgn * (b1.w * 0.18);
              y1 = b1.y - b1.h * 0.15;
              x2 = b2.x - sgn * (b2.w * 0.18);
              y2 = b2.y - b2.h * 0.15;
              cx = (x1 + x2) / 2;
              cy = Math.min(y1, y2) - 60;
            } else if (Math.abs(dx) < 55) {
              const sgn = Math.sign(dy) || 1;
              x1 = b1.x + b1.w * 0.36;
              y1 = b1.y + sgn * (b1.h * 0.18);
              x2 = b2.x + b2.w * 0.36;
              y2 = b2.y - sgn * (b2.h * 0.18);
              cx = x1 + 75;
              cy = (y1 + y2) / 2;
            } else {
              const ux = dx / dist;
              const uy = dy / dist;
              x1 = b1.x + ux * (b1.w * 0.22);
              y1 = b1.y + uy * (b1.h * 0.22);
              x2 = b2.x - ux * (b2.w * 0.25);
              y2 = b2.y - uy * (b2.h * 0.25);
              const px = -uy;
              const py = ux;
              cx = (x1 + x2) / 2 + px * 45;
              cy = (y1 + y2) / 2 + py * 45;
            }
            labelX = cx + 12;
            labelY = cy - 20;
          }

          const angle = Math.atan2(y2 - cy, x2 - cx);
          const headLen = 20;
          const spread = 0.52;
          const wx1 = x2 - headLen * Math.cos(angle - spread);
          const wy1 = y2 - headLen * Math.sin(angle - spread);
          const wx2 = x2 - headLen * Math.cos(angle + spread);
          const wy2 = y2 - headLen * Math.sin(angle + spread);

          const svgD = `M ${Math.round(x1)} ${Math.round(y1)} Q ${Math.round(cx)} ${Math.round(cy)} ${Math.round(x2)} ${Math.round(y2)} M ${Math.round(wx1)} ${Math.round(wy1)} L ${Math.round(x2)} ${Math.round(y2)} L ${Math.round(wx2)} ${Math.round(wy2)}`;

          if (drawProgress <= 0.001) return null;

          return (
            <React.Fragment key={`ov_arrow_frag_${oi}`}>
              <svg
                width={areaW}
                height={gridH}
                style={{
                  position: "absolute",
                  left: 0,
                  top: 0,
                  overflow: "visible",
                  pointerEvents: "none",
                  zIndex: 48,
                }}
              >
                <path
                  d={svgD}
                  pathLength={100}
                  strokeDasharray="100 100"
                  strokeDashoffset={100 * (1 - drawProgress)}
                  fill="none"
                  stroke={arrowColor}
                  strokeWidth={6}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ filter: "drop-shadow(0 4px 8px rgba(0,0,0,0.35))" }}
                />
                <path
                  d={svgD}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={28}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  data-wiz-target="arrow"
                  style={{ pointerEvents: "visibleStroke" }}
                />
              </svg>
              {ov.text && drawProgress > 0.25 && (
                <div
                  style={{
                    position: "absolute",
                    left: Math.round(labelX),
                    top: Math.round(labelY),
                    transform: `translate(-50%, -50%) scale(${0.88 + 0.12 * Math.min(1, p)})`,
                    fontFamily: HAND,
                    fontSize: 38,
                    fontWeight: HAND_WEIGHT,
                    fontSynthesis: "none",
                    color: arrowColor,
                    whiteSpace: "nowrap",
                    textShadow: "0 2px 8px rgba(0,0,0,0.5)",
                    opacity: interpolate(drawProgress, [0.25, 0.65], [0, 1], clamp),
                    pointerEvents: "none",
                    zIndex: 50,
                  }}
                >
                  {ov.text}
                </div>
              )}
            </React.Fragment>
          );
        }

        const idx = Math.max(0, Math.min(rects.length - 1, ov.target ?? 0));
        const r = rects[idx] || { left: 100, top: 100, width: 300, height: 220 };
        const cardSurface = getCardSurface(cards[idx], idx);
        const pos = ov.pos || (oi % 2 === 0 ? "tr" : "bl");
        let ox = r.left + r.width / 2;
        let oy = r.top + r.height / 2;
        if (pos === "tr") { ox = r.left + r.width * 0.86; oy = r.top - 2; }
        else if (pos === "tl") { ox = r.left + r.width * 0.14; oy = r.top - 2; }
        else if (pos === "br") { ox = r.left + r.width * 0.86; oy = r.top + r.height + 2; }
        else if (pos === "bl") { ox = r.left + r.width * 0.14; oy = r.top + r.height + 2; }
        ox = Math.max(padX + 48, Math.min(padX + areaW - 38, ox));
        const atSec = chapter.start + (ov.at ?? 24 + oi * 20) / 30;
        const p = overlayBadgePops[oi];
        const rot = ov.rot ?? (pos.endsWith("r") ? -6 : 5);
        const isStamp = ov.type === "stamp";
        const tone = ov.tone || "yellow";
        const screenKey = isDark ? "dark" : isAlert ? "alert" : "paper";
        const scStamp = SURFACE.screenStamps[screenKey];
        const stampTone = isStamp ? (ov.tone || scStamp.tone) : tone;
        const customStampBorder = isStamp ? resolveTokenColor(scStamp.color) : "";
        const customStampText = isStamp ? resolveTokenColor(scStamp.textColor) : "";
        const rawStampBg = isStamp ? String(scStamp.bg || "").trim() : "";
        const fgCol = customStampBorder || (
          isStamp
            ? (stampTone === "yellow" ? SURFACE.visualHighlight : stampTone === "accent" ? C.accent : "#FFFFFF")
            : tone === "yellow" ? "#111111" : "#FFFFFF"
        );
        const textCol = customStampText || fgCol;
        let bgCol: string;
        if (isStamp && (rawStampBg === "transparent" || rawStampBg === "none")) {
          bgCol = "transparent";
        } else if (isStamp && isCustomCssColor(rawStampBg)) {
          bgCol = rawStampBg;
        } else if (customStampBorder) {
          bgCol = isLightHex(fgCol) ? "rgba(24,24,29,0.92)" : "rgba(255,255,255,0.94)";
        } else if (isStamp) {
          bgCol = stampTone === "yellow" ? "rgba(24,24,29,0.90)" : cardSurface === "white" ? "rgba(255,255,255,0.93)" : "rgba(17,17,22,0.88)";
        } else {
          bgCol = tone === "accent" ? C.accent : tone === "dark" ? "#111116" : SURFACE.visualHighlight;
        }

        return (
          <div
            key={`ov_${oi}`}
            data-wiz-target={isStamp ? "stamp" : undefined}
            style={{
              position: "absolute",
              left: ox,
              top: oy,
              transform: `translate(-50%, -50%) rotate(${rot}deg) scale(${isStamp ? 1.8 - 0.8 * Math.min(1, p) : Math.max(0.01, p)})`,
              opacity: Math.min(1, p * 1.5),
              zIndex: 45,
              pointerEvents: "none",
              fontFamily: BEBAS,
              fontWeight: IS_CONDENSED_DISPLAY ? 900 : BEBAS_WEIGHT,
              fontSize: isStamp ? 26 : 23,
              WebkitTextStroke: IS_CONDENSED_DISPLAY ? "1.1px currentColor" : undefined,
              paintOrder: "stroke fill",
              letterSpacing: 1.4,
              whiteSpace: "nowrap",
              padding: isStamp ? "4px 14px 2px" : "4px 14px 3px",
              borderRadius: SURFACE.badgeRadius,
              background: bgCol,
              color: textCol,
              border: isStamp ? `4px solid ${fgCol}` : "3px solid #111111",
              outline: isStamp ? `2px solid ${fgCol}` : "none",
              outlineOffset: isStamp ? 3 : 0,
              boxShadow: isStamp ? "none" : "4px 4px 0 #111111",
            }}
          >
            {String(ov.text || "").toUpperCase()}
          </div>
        );
      })}

      {clickOv && clickTargetIdx >= 0 && (() => {
        const tr = rects[clickTargetIdx] || { left: 100, top: 100, width: 300, height: 220 };
        const aimX = tr.left + tr.width * 0.80;
        const aimY = tr.top + tr.height * 0.78;
        const startX = Math.min(areaW + 24, aimX + 115);
        const startY = Math.min(gridH + 34, aimY + 125);
        const endX = Math.min(areaW + 24, aimX + 75);
        const endY = Math.min(gridH + 34, aimY + 85);

        const approachStart = Math.max(chapter.start + 0.12, clickAt - 0.42);
        const approachP = prog(t, approachStart, clickAt, easeInOut);
        const departP = prog(t, clickAt + 0.18, clickAt + 0.50, easeInOut);
        const curX = t <= clickAt
          ? interpolate(approachP, [0, 1], [startX, aimX], clamp)
          : interpolate(departP, [0, 1], [aimX, endX], clamp);
        const curY = t <= clickAt
          ? interpolate(approachP, [0, 1], [startY, aimY], clamp)
          : interpolate(departP, [0, 1], [aimY, endY], clamp);
        const curPress = t >= clickAt - 0.05 && t < clickAt + 0.18
          ? interpolate(t, [clickAt - 0.05, clickAt + 0.03, clickAt + 0.18], [1, 0.82, 1], clamp)
          : 1;
        const curVis =
          prog(t, approachStart, approachStart + 0.12) *
          (1 - prog(t, clickAt + 0.25, clickAt + 0.52));

        const ripP = clicked ? prog(t, clickAt, clickAt + 0.42) : 0;
        const ripColor = clickTone === "yellow" ? SURFACE.visualHighlight : clickTone === "green" ? SURFACE.visualSuccess : C.accent;

        return (
          <>
            {clicked && ripP < 0.99 && (
              <div
                style={{
                  position: "absolute",
                  left: aimX,
                  top: aimY,
                  width: 24 + ripP * 68,
                  height: 24 + ripP * 68,
                  borderRadius: "50%",
                  border: `3px solid ${ripColor}`,
                  opacity: 1 - ripP,
                  transform: "translate(-50%, -50%)",
                  pointerEvents: "none",
                  zIndex: 55,
                }}
              />
            )}
            {curVis > 0.02 && (
              <div
                data-wiz-target="cursor-click"
                style={{
                  position: "absolute",
                  left: curX,
                  top: curY,
                  opacity: curVis,
                  transform: `scale(${curPress})`,
                  pointerEvents: "none",
                  zIndex: 60,
                }}
              >
                <svg width="38" height="38" viewBox="0 0 64 64" style={{ filter: "drop-shadow(0 5px 8px rgba(0,0,0,0.38))" }}>
                  <path d="M4 2 L4 46 L16 35 L25 56 L34 52 L25 32 L42 32 Z" fill="#111116" stroke="#FFFFFF" strokeWidth="4" strokeLinejoin="round" />
                </svg>
              </div>
            )}
          </>
        );
      })()}
    </Stage>
  );
};
