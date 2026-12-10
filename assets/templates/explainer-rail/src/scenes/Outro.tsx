import React from "react";
import { AbsoluteFill, Img, interpolate, spring, staticFile, useVideoConfig } from "remotion";
import tl from "../timeline.json";
import { C, SURFACE, SANS, MONO, BEBAS, BEBAS_WEIGHT, DISPLAY_NAME, IS_CONDENSED_DISPLAY, CARD_FONT_SCALE, scaleDisplaySize, BRAND, hexToRgba, withCardOpacity } from "../theme";
import { Avatar } from "../components/Avatar";
import { Background, BackgroundMode } from "../components/Background";
import { Card } from "../components/Card";
import { clamp, useT, prog, wordAt, chapter, easeInOut } from "../lib";

function contrastInk(color: string): string {
  const clean = String(color || "").trim().replace(/^#/, "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  if (full.length !== 6) return "#111116";
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.62 ? "#111116" : "#FFFFFF";
}

function estimateDisplayTextWidth(
  text: string,
  fontSize: number,
  letterSpacing: number,
  condensed: boolean,
  strokePx: number,
): number {
  const s = String(text || "");
  if (!s) return 0;
  let units = 0;
  for (const ch of s) {
    if ("I1.,/|:;! ".includes(ch)) units += condensed ? 0.34 : 0.45;
    else if ("МШЩЖЮФЫ@WMW%".includes(ch)) units += condensed ? 0.72 : 0.96;
    else units += condensed ? 0.54 : 0.76;
  }
  const strokeExtra = strokePx > 0 ? s.length * strokePx * 0.45 : 0;
  return units * fontSize + Math.max(0, s.length - 1) * letterSpacing + strokeExtra;
}

function fitCtaDisplayMetrics(
  text: string,
  baseFs: number,
  baseLs: number,
  maxWidthPx: number,
  minFs: number,
  condensed: boolean,
  strokePx: number,
): { fontSize: number; letterSpacing: number } {
  let fs = baseFs;
  let ls = baseLs;
  const minLs = condensed ? 0.4 : 0.15;
  while (fs > minFs) {
    if (estimateDisplayTextWidth(text, fs, ls, condensed, strokePx) <= maxWidthPx) break;
    if (ls > minLs + 0.25) {
      ls = Math.max(minLs, +(ls - 0.35).toFixed(2));
    } else {
      fs -= 1;
    }
  }
  return { fontSize: fs, letterSpacing: ls };
}

export type OutroPlatform = "instagram" | "youtube" | "tiktok" | "other" | "clean";

interface OutroProps {
  platform?: OutroPlatform;
}

/**
 * Multi-Platform CTA Outro:
 * Centered 360px geometric axis in 720x1280 space using flex layout (never offset).
 * Features textured Risograph paper surface, tactile halftone Cards, cursor click,
 * confetti celebration burst, and subtle continuous idle motion.
 */
export const Outro: React.FC<OutroProps> = ({ platform = "instagram" }) => {
  const t = useT();
  const { fps } = useVideoConfig();
  const platOv = platform !== "instagram" ? (tl as any).platform_cta?.[platform] : null;
  const ch = platOv?.append_outro
    ? { id: "cta", scene: "Outro", start: platOv.outro_start, end: platOv.duration, bg: platOv.outro_bg || "paper" }
    : chapter("cta");
  const chEnd = platOv?.duration || ch.end;
  const activeWords = (platOv?.words || tl.words) as Array<{ w: string; s: number; ch: number }>;

  const bg = prog(t, ch.start - 0.15, Math.max(ch.start + 0.15, ch.start + 0.45));
  const enterP = spring({
    frame: Math.max(0, Math.round((t - ch.start) * fps)),
    fps,
    config: { damping: 14, stiffness: 135, mass: 0.9 },
  });
  const enterY = (1 - enterP) * 70;
  const floatY = Math.sin(t * 2.4) * 3.5;

  const kw = (tl.cta_word || "ГАЙД").toUpperCase();
  const isIg = platform === "instagram";
  const ctaCfg = SURFACE.cta;
  const useLinkInputOutro = true;
  const cleanBrandTarget = (val?: string) => {
    const s = String(val || "").trim().replace(/^https?:\/\//i, "");
    const low = s.replace(/\/+$/, "").toLowerCase();
    if (!low || low === "t.me/your_bot" || low === "@your_bot" || low === "your_bot" || low === "t.me/ваш_бот" || low === "@ваш_бот" || low === "ваш_бот") {
      return "";
    }
    return s;
  };
  const brandUrl = cleanBrandTarget(BRAND.telegramUrl) || cleanBrandTarget(BRAND.telegramBot);
  const tlCta = ((tl as any).cta || {}) as Record<string, string>;
  const ctaVoiceBlob = [
    tlCta[`${platform}_voice`],
    tlCta.voice_other,
    ...activeWords.filter((w) => w.s >= ch.start - 0.5).map((w) => w.w),
  ].filter(Boolean).join(" ").toLowerCase();
  const explicitOtherTarget = String(
    tlCta[platform] || tlCta.other || (!isIg ? (tl as any).cta_other : "") || tlCta.youtube || ""
  ).trim();
  const looksLikeTgStr = (val?: string) => {
    const u = String(val || "").trim();
    return Boolean(u) && !/YOUR_BOT|ВАШ_БОТ/i.test(u) && /^(?:HTTPS?:\/\/)?(?:T\.ME\/|TELEGRAM\.|@)|(?:TELEGRAM|ТЕЛЕГРАМ)/i.test(u);
  };
  const mentionsTgVoice = /(?:телеграм|telegram|\bтг\b|бот[ауеы]?)/i.test(ctaVoiceBlob);
  const mentionsNonTgVoice = /(?:сайт[ауе]?|описан\w*|закреп\w*|коммент\w*|whatsapp|ватсап\w*|анкет\w*|форм\w*|директ\w*)/i.test(ctaVoiceBlob);
  const igUsesComments = !isIg
    ? false
    : (/(?:коммент|директ|кодов|слово)/i.test(ctaVoiceBlob) || !/(?:ссылк|шапк|профил|сайт|описан|телеграм)/i.test(ctaVoiceBlob));
  const isOtherTg = !isIg && (
    mentionsTgVoice
    || (explicitOtherTarget ? looksLikeTgStr(explicitOtherTarget) : (!mentionsNonTgVoice && looksLikeTgStr(brandUrl)))
  );
  const otherContext: "tg" | "desc" | "comments" | "link" = !isIg && !isOtherTg
    ? (/(?:описан|закреп)/i.test(ctaVoiceBlob)
        ? "desc"
        : (/(?:коммент)/i.test(ctaVoiceBlob) ? "comments" : "link"))
    : "tg";
  const defaultOtherWord = otherContext === "desc" ? "В ОПИСАНИИ" : (otherContext === "comments" ? "В КОММЕНТАРИЯХ" : "ССЫЛКА В ШАПКЕ");
  const canUseBrandUrl = Boolean(brandUrl) && (otherContext === "tg" || (otherContext === "link" && !looksLikeTgStr(brandUrl)));
  const displayInputWord = isIg
    ? String(tlCta.instagram || (igUsesComments ? kw : (brandUrl || "ССЫЛКА В ШАПКЕ"))).trim().toUpperCase()
    : String(explicitOtherTarget || (canUseBrandUrl ? brandUrl : "") || defaultOtherWord).trim().toUpperCase();
  const barTitle = isIg
    ? (igUsesComments ? "КОММЕНТАРИИ" : "ССЫЛКА В ПРОФИЛЕ")
    : (otherContext === "desc" ? "ОПИСАНИЕ ПОД ВИДЕО" : otherContext === "comments" ? "КОММЕНТАРИИ" : "ССЫЛКА В ПРОФИЛЕ");
  const promptTitle = isIg
    ? (igUsesComments ? "НАПИШИ В КОММЕНТАРИЯХ СЛОВО" : (mentionsTgVoice ? "ПЕРЕХОДИ В ТЕЛЕГРАМ" : "ССЫЛКА В ШАПКЕ ПРОФИЛЯ"))
    : (otherContext === "desc" ? "ССЫЛКА В ОПИСАНИИ" : otherContext === "comments" ? "ПИШИ В КОММЕНТАРИЯХ" : "ССЫЛКА В ШАПКЕ ПРОФИЛЯ");
  const btnDefaultText = isIg ? (igUsesComments ? "ОТПРАВИТЬ" : "ПЕРЕЙТИ") : "ПЕРЕЙТИ";

  const cardBgColor = withCardOpacity(ctaCfg.cardBg || "#FFFFFF", SURFACE.cardOpacity);
  const cardInk = contrastInk(ctaCfg.cardBg || "#FFFFFF");
  const barBgColor = ctaCfg.barBg || "#111116";
  const barInk = contrastInk(barBgColor);
  const buttonBgColor = ctaCfg.buttonBg || C.accent;
  const buttonBgFill = ctaCfg.buttonBg || SURFACE.accentFill;
  const buttonInk = contrastInk(buttonBgColor);
  const doneBgColor = ctaCfg.doneBg || SURFACE.visualSuccess;
  const doneInk = contrastInk(doneBgColor);
  const badgeBgColor = ctaCfg.badgeBg || SURFACE.visualHighlight;
  const badgeInk = contrastInk(badgeBgColor);
  const pillBg = cardInk === "#FFFFFF" ? "rgba(255,255,255,0.10)" : "#F4F2EE";
  const pillBorder = cardInk === "#FFFFFF" ? "2.5px solid rgba(255,255,255,0.28)" : "3px solid #111116";
  const forcedPreviewBg = typeof window !== "undefined" ? (window as any).releaseStyle?.preview_background : undefined;
  const rawOutroBg = forcedPreviewBg || ctaCfg.bg || (ch as any)?.bg || "paper";
  const outroBgMode: BackgroundMode = rawOutroBg === "red" || rawOutroBg === "alert" ? "alert" : rawOutroBg === "dark" ? "dark" : "paper";
  const avatarRingColor = outroBgMode === "alert" ? "#FFFFFF" : C.accent;
  const rBase = Number(SURFACE.radius ?? 17.33);
  const rBadge = Number(SURFACE.badgeRadius ?? rBase);
  const ctaCardRadius = rBase <= 0 ? 0 : Math.round(rBase);
  const ctaPreviewRadius = rBase <= 0 ? 0 : Math.round(rBase);
  const ctaDoneRadius = rBase <= 0 ? 0 : Math.round(rBase);
  const ctaInnerRadius = rBase <= 0 ? 0 : Math.round(rBase);
  const ctaSmallRadius = rBase <= 0 ? 0 : Math.max(3, Math.round(rBase * 0.58));
  const ctaMicroRadius = rBase <= 0 ? 0 : Math.max(3, Math.round(rBase * 0.46));
  const ctaBtnRadius = rBase <= 0 && rBadge <= 0 ? 0 : Math.min(20, Math.round(rBadge));
  const ctaWordBadgeRadius = rBase <= 0 && rBadge <= 0 ? 0 : Math.min(18, Math.round(rBadge));

  const hitSend = Math.max(ch.start + 0.95, wordAt("cta", ["пришлю", "send", "отправлю", "канала", "профиля"]));
  const platTargets = [
    "ссылка", "шапке", "профиля", "нажимай", "находи", "бота", "телеграм", "забирай",
    "сайте", "сайт", "описании", "закрепе", "комментариях", "ватсап", "переходи", "подписывайся",
  ];
  const platHitWord = activeWords.find((w) => {
    if (w.s < ch.start + 0.6) return false;
    const norm = w.w.toLowerCase().replace(/[^a-zа-яё0-9]/gi, "");
    return platTargets.includes(norm);
  });
  const clickAt = isIg
    ? Math.min(chEnd - 0.55, Math.min(chEnd - 0.85, Math.max(ch.start + 1.05, hitSend - 0.15)) + 0.16)
    : Math.min(chEnd - 0.55, Math.max(ch.start + 1.0, platHitWord ? platHitWord.s + 0.15 : ch.start + (chEnd - ch.start) * 0.52));
  const endTyping = isIg
    ? Math.min(chEnd - 0.85, Math.max(ch.start + 1.05, hitSend - 0.15))
    : Math.min(clickAt - 0.14, Math.max(ch.start + 0.85, clickAt - 0.18));

  const typed = Math.round(displayInputWord.length * prog(t, ch.start + 0.2, endTyping, (x) => x));
  const clicked = t >= clickAt;
  const dtClick = Math.max(0, t - clickAt);

  // Tactile click press + card kick + ripple
  const pressScale =
    t >= clickAt - 0.06 && t < clickAt + 0.25
      ? interpolate(t, [clickAt - 0.06, clickAt + 0.04, clickAt + 0.25], [1, 0.90, 1], clamp)
      : 1 + 0.03 * Math.sin(t * 6);
  const cardPopScale =
    clicked && dtClick < 0.35
      ? interpolate(dtClick, [0, 0.08, 0.35], [1, 1.025, 1], clamp)
      : 1;
  const rippleP = clicked ? prog(t, clickAt, clickAt + 0.45) : 0;

  const previewImg = (tl as any).preview_image || (ch as any)?.preview_image;
  const hasSpeaker = SURFACE.characterEnabled || Boolean((tl as any).speaker_video?.enabled || SURFACE.previewSpeakerVideo?.enabled);

  const [doneLine1, doneLine2] = isIg
    ? (igUsesComments
      ? ["МАТЕРИАЛЫ", "ОТПРАВЛЕНЫ В ДИРЕКТ"]
      : mentionsTgVoice
        ? ["ПЕРЕХОДИ В ТЕЛЕГРАМ", "ПО ССЫЛКЕ В ШАПКЕ"]
        : ["ЗАБИРАЙ МАТЕРИАЛЫ", "ПО ССЫЛКЕ В ШАПКЕ"])
    : otherContext === "tg"
      ? ["ПЕРЕХОДИ В ТЕЛЕГРАМ", "ПО ССЫЛКЕ В ШАПКЕ"]
      : otherContext === "desc"
        ? ["ЗАБИРАЙ МАТЕРИАЛЫ", "В ОПИСАНИИ ПОД ВИДЕО"]
        : otherContext === "comments"
          ? ["ЗАБИРАЙ МАТЕРИАЛЫ", "В КОММЕНТАРИЯХ"]
          : ["ЗАБИРАЙ МАТЕРИАЛЫ", "ПО ССЫЛКЕ В ШАПКЕ"];

  const baseInputFs = scaleDisplaySize(
    displayInputWord.length > 14 ? (previewImg ? 28 : 32) : displayInputWord.length > 10 ? (previewImg ? 34 : 38) : (previewImg ? 40 : 46),
    14,
  );
  const baseInputLs = IS_CONDENSED_DISPLAY
    ? (displayInputWord.length > 14 ? 1.8 : displayInputWord.length > 10 ? 2.4 : 3.6)
    : (CARD_FONT_SCALE < 0.6 ? 0.3 : 0.7);
  const inputMaxW = previewImg ? 275 : 300;
  const inputFit = fitCtaDisplayMetrics(
    displayInputWord,
    baseInputFs,
    baseInputLs,
    inputMaxW,
    12,
    IS_CONDENSED_DISPLAY,
    IS_CONDENSED_DISPLAY ? 2.1 : 0,
  );

  const badgeMaxW = displayInputWord.length > 14 ? (previewImg ? 236 : 256) : 190;
  const baseBadgeFs = scaleDisplaySize(displayInputWord.length > 14 ? 19 : 23, 12);
  const baseBadgeLs = IS_CONDENSED_DISPLAY ? 1.8 : (CARD_FONT_SCALE < 0.6 ? 0.2 : 0.5);
  const badgeFit = fitCtaDisplayMetrics(
    displayInputWord,
    baseBadgeFs,
    baseBadgeLs,
    badgeMaxW - 34,
    10,
    IS_CONDENSED_DISPLAY,
    IS_CONDENSED_DISPLAY ? 1.1 : 0,
  );

  const doneCardW = previewImg ? 530 : 560;
  const doneCardPadX = previewImg ? 36 : 40;
  const doneLeftMaxW = Math.max(150, doneCardW - doneCardPadX - 38 - 14 - 12 - badgeMaxW);
  const longestDoneLine = doneLine1.length >= doneLine2.length ? doneLine1 : doneLine2;
  const baseDoneLeftFs = scaleDisplaySize(28, 12);
  const baseDoneLeftLs = IS_CONDENSED_DISPLAY ? 1.7 : (CARD_FONT_SCALE < 0.6 ? 0.2 : 0.5);
  const doneLeftFit = fitCtaDisplayMetrics(
    longestDoneLine,
    baseDoneLeftFs,
    baseDoneLeftLs,
    doneLeftMaxW,
    14,
    IS_CONDENSED_DISPLAY,
    IS_CONDENSED_DISPLAY ? 1.4 : 0,
  );

  // Cursor aiming at the Send/Open button (IG or link_input)
  const targetCursorX = previewImg ? 542 : 558;
  const targetCursorY = previewImg ? 839 : 658;
  const cursorApproach = prog(t, Math.max(ch.start + 0.35, clickAt - 0.6), clickAt, easeInOut);
  const cursorX = interpolate(cursorApproach, [0, 1], [625, targetCursorX], clamp);
  const cursorY = interpolate(cursorApproach, [0, 1], [840, targetCursorY], clamp);
  const cursorVis =
    prog(t, Math.max(ch.start + 0.25, clickAt - 0.65), Math.max(ch.start + 0.4, clickAt - 0.45)) *
    (1 - prog(t, clickAt + 0.45, clickAt + 0.8));

  // Direct toast spring entrance
  const sentPop = spring({
    frame: Math.max(0, Math.round((t - (clickAt + 0.08)) * fps)),
    fps,
    config: { damping: 12, stiffness: 170, mass: 0.75 },
  });

  // Confetti burst radiating OUTWARD from behind the CTA card edges (never occludes card text)
  const confettiFourthCol = outroBgMode === "dark" || outroBgMode === "alert" ? "#FFFFFF" : barBgColor;
  const accentGradCol2 = !ctaCfg.buttonBg && SURFACE.accentGradient.enabled ? [SURFACE.accentGradient.color2] : [];
  const confettiPalette = [buttonBgColor, ...accentGradCol2, badgeBgColor, doneBgColor, confettiFourthCol];
  const confettiCount = 68;
  const particles = ctaCfg.confetti === false ? [] : Array.from({ length: confettiCount }, (_, i) => {
    const ring = i % 2;
    const angle = (i / confettiCount) * Math.PI * 2 + ((i % 5) - 2) * 0.08 + ring * 0.11;
    const speed = (ring === 0 ? 190 : 285) + (i % 6) * 46;
    const baseR = ring === 0 ? 155 : 210;
    const travel = baseR + speed * Math.pow(Math.min(1.05, dtClick), 0.7);
    const px = 360 + Math.cos(angle) * (travel * 1.38);
    const py = 620 + Math.sin(angle) * (travel * 1.12) + 165 * dtClick * dtClick;
    const op = clicked ? interpolate(dtClick, [0, 0.05, 0.90, 1.45], [0, 1, 0.92, 0], clamp) : 0;
    const sz = 11 + (i % 4) * 3.2;
    const shape = i % 3;
    return {
      key: i,
      x: px,
      y: py,
      op,
      sz,
      rot: i * 41 + dtClick * (220 + (i % 3) * 70),
      col: confettiPalette[i % confettiPalette.length],
      round: shape === 0,
      ribbon: shape === 2,
    };
  });

  return (
    <AbsoluteFill style={{ opacity: bg }}>
      <Background mode={outroBgMode} wizTarget="cta-bg" />
      {SURFACE.outroGlowOpacity > 0 && (
        <AbsoluteFill
          style={{
            background: `radial-gradient(circle at 50% 48%, ${hexToRgba(SURFACE.outroGlowColor || C.accent, SURFACE.outroGlowOpacity)} 0%, transparent 62%)`,
            pointerEvents: "none",
          }}
        />
      )}

      {/* Confetti celebration particles on button click */}
      {particles.map((pt) =>
        pt.op > 0.01 ? (
          <div
            key={pt.key}
            style={{
              position: "absolute",
              left: pt.x,
              top: pt.y,
              width: pt.ribbon ? Math.round(pt.sz * 1.25) : pt.sz,
              height: pt.round ? pt.sz : pt.ribbon ? Math.round(pt.sz * 0.48) : Math.round(pt.sz * 0.65),
              background: pt.col,
              borderRadius: pt.round ? "50%" : 3,
              opacity: pt.op,
              transform: `translate(-50%, -50%) rotate(${pt.rot}deg)`,
              pointerEvents: "none",
              zIndex: 5,
            }}
          />
        ) : null
      )}

      {/* Dead-center vertical stack (exact x = 360px center) */}
      <div
        style={{
          position: "absolute",
          left: 0,
          right: 0,
          top: previewImg ? (hasSpeaker ? 236 : 380) : (hasSpeaker ? 280 : 478),
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: previewImg ? 14 : 24,
          transform: `translateY(${enterY + floatY}px)`,
          opacity: Math.min(1, enterP * 1.4),
          zIndex: 10,
        }}
      >
        {useLinkInputOutro && (
          <>
            {/* Avatar inside dashed accent ring */}
            {hasSpeaker && (
              <div style={{ position: "relative", display: "flex", flexDirection: "column", alignItems: "center" }}>
                <div
                  style={{
                    position: "relative",
                    padding: previewImg ? 5 : 6,
                    borderRadius: "50%",
                    border: `3px dashed ${avatarRingColor}`,
                  }}
                >
                  <Avatar size={previewImg ? 124 : 156} talking zoomFace platform={platform} />
                </div>
              </div>
            )}

            {/* Video Preview Card (between avatar and comment card) */}
            {previewImg && (
              <div style={{ transform: `scale(${cardPopScale})` }}>
                <Card
                  style={{
                    width: 530,
                    padding: 0,
                    background: cardBgColor,
                    borderRadius: ctaPreviewRadius,
                    overflow: "hidden",
                    boxShadow: "0 10px 26px rgba(0,0,0,0.18)",
                  }}
                >
                  <div
                    style={{
                      height: 34,
                      background: barBgColor,
                      padding: "0 16px",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                    }}
                  >
                    <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                      <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#FF5F57" }} />
                      <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#FEBC2E" }} />
                      <span style={{ width: 8, height: 8, borderRadius: "50%", background: "#28C840" }} />
                    </div>
                    <div style={{ fontFamily: SANS, fontSize: 13, fontWeight: 800, color: barInk, letterSpacing: 1.4 }}>
                      9-МИНУТНЫЙ РАЗБОР · ВИДЕО
                    </div>
                    <div style={{ width: 30 }} />
                  </div>
                  <div style={{ position: "relative", width: "100%", height: 280, background: "#000" }}>
                    <Img
                      src={staticFile(previewImg)}
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: "cover",
                        display: "block",
                      }}
                    />
                    <div
                      style={{
                        position: "absolute",
                        bottom: 10,
                        right: 12,
                        background: "rgba(17, 17, 22, 0.88)",
                        border: "2px solid rgba(255,255,255,0.3)",
                        borderRadius: ctaMicroRadius,
                        padding: "3px 8px",
                        display: "flex",
                        alignItems: "center",
                        gap: 6,
                      }}
                    >
                      <div style={{ width: 0, height: 0, borderTop: "4px solid transparent", borderBottom: "4px solid transparent", borderLeft: "7px solid #FF0000" }} />
                      <span style={{ fontFamily: MONO, fontSize: 12, fontWeight: 700, color: "#FFF", letterSpacing: 0.5 }}>09:15</span>
                    </div>
                  </div>
                </Card>
              </div>
            )}

            {/* Interactive Comment Card (pure 560px/530px centered cleanly at 360px) */}
            <div data-wiz-target="cta-card" style={{ transform: `scale(${cardPopScale})` }}>
              <Card
                style={{
                  width: previewImg ? 530 : 560,
                  padding: previewImg ? "0 0 16px" : "0 0 24px",
                  background: cardBgColor,
                  borderRadius: ctaCardRadius,
                  overflow: "hidden",
                }}
              >
                {/* Top macOS/Reels bar inside card */}
                <div
                  data-wiz-target="cta-bar"
                  style={{
                    height: 44,
                    background: barBgColor,
                    padding: "0 20px",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                  }}
                >
                  <div style={{ display: "flex", gap: 7, alignItems: "center" }}>
                    <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#FF5F57" }} />
                    <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#FEBC2E" }} />
                    <span style={{ width: 10, height: 10, borderRadius: "50%", background: "#28C840" }} />
                  </div>
                  <div style={{ fontFamily: SANS, fontSize: 15, fontWeight: 800, color: barInk, letterSpacing: 1.8 }}>
                    {barTitle}
                  </div>
                  <div style={{ width: 42 }} />
                </div>

                <div style={{ padding: previewImg ? "14px 20px 0" : "20px 24px 0" }}>
                  <div
                    style={{
                      fontFamily: BEBAS,
                      fontWeight: BEBAS_WEIGHT,
                      fontSynthesis: "none",
                      fontSize: scaleDisplaySize(previewImg ? 30 : 34, 15),
                      letterSpacing: IS_CONDENSED_DISPLAY ? 1.9 : (CARD_FONT_SCALE < 0.6 ? 0.2 : 0.6),
                      lineHeight: DISPLAY_NAME === "Press Start 2P" ? 1.24 : 1.08,
                      color: cardInk,
                      textAlign: "center",
                      marginBottom: previewImg ? 10 : 14,
                      WebkitTextStroke: IS_CONDENSED_DISPLAY ? "1.7px currentColor" : undefined,
                      paintOrder: "stroke fill",
                    }}
                  >
                    {promptTitle}
                  </div>

                  {/* Input pill with typing effect & pulsing Send/Open button */}
                  <div
                    style={{
                      height: previewImg ? 66 : 76,
                      borderRadius: ctaInnerRadius,
                      background: pillBg,
                      border: pillBorder,
                      display: "flex",
                      alignItems: "center",
                      padding: "0 10px 0 18px",
                      gap: 12,
                    }}
                  >
                    <div
                      style={{
                        flex: 1,
                        minWidth: 0,
                        fontFamily: BEBAS,
                        fontWeight: BEBAS_WEIGHT,
                        fontSynthesis: "none",
                        fontSize: inputFit.fontSize,
                        letterSpacing: inputFit.letterSpacing,
                        color: cardInk,
                        lineHeight: 1,
                        paddingTop: 3,
                        whiteSpace: "nowrap",
                        overflow: "hidden",
                        WebkitTextStroke: IS_CONDENSED_DISPLAY ? `${Math.max(1.0, +(inputFit.fontSize * 0.055).toFixed(2))}px currentColor` : undefined,
                        paintOrder: "stroke fill",
                      }}
                    >
                      {displayInputWord.slice(0, typed)}
                      {typed < displayInputWord.length && (
                        <span style={{ color: buttonBgColor, opacity: Math.sin(t * 14) > 0 ? 1 : 0.2 }}>|</span>
                      )}
                    </div>

                    <div
                      data-wiz-target="cta-button"
                      style={{
                        position: "relative",
                        padding: previewImg ? "9px 18px 7px" : "11px 22px 9px",
                        borderRadius: ctaBtnRadius,
                        background: clicked ? doneBgColor : buttonBgFill,
                        border: "2.5px solid #111116",
                        color: clicked ? doneInk : buttonInk,
                        fontFamily: BEBAS,
                        fontWeight: BEBAS_WEIGHT,
                        fontSynthesis: "none",
                        fontSize: scaleDisplaySize(previewImg ? 26 : 29, 13),
                        letterSpacing: IS_CONDENSED_DISPLAY ? 2.1 : (CARD_FONT_SCALE < 0.6 ? 0.2 : 0.6),
                        WebkitTextStroke: IS_CONDENSED_DISPLAY ? "1.5px currentColor" : undefined,
                        paintOrder: "stroke fill",
                        flexShrink: 0,
                        transform: `scale(${pressScale})`,
                      }}
                    >
                      {clicked ? "ГОТОВО" : btnDefaultText}
                      {clicked && rippleP < 0.99 && (
                        <div
                          style={{
                            position: "absolute",
                            inset: -16 * rippleP,
                            borderRadius: ctaBtnRadius,
                            border: `3px solid ${buttonBgColor}`,
                            opacity: 1 - rippleP,
                            pointerEvents: "none",
                          }}
                        />
                      )}
                    </div>
                  </div>
                </div>
              </Card>
            </div>

            {/* Animated Direct Notification Card */}
            {clicked && (
              <div
                data-wiz-target="cta-done"
                style={{
                  transform: `translateY(${(1 - sentPop) * 26}px) scale(${0.92 + 0.08 * sentPop})`,
                  opacity: Math.min(1, sentPop * 1.5),
                }}
              >
                <Card
                  style={{
                    width: previewImg ? 530 : 560,
                    padding: previewImg ? "12px 18px" : "16px 20px",
                    background: doneBgColor,
                    borderRadius: ctaDoneRadius,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 14, flex: 1, minWidth: 0 }}>
                    <div
                      style={{
                        width: 38,
                        height: 38,
                        borderRadius: ctaSmallRadius,
                        background: "#FFFFFF",
                        border: "2.5px solid #111116",
                        display: "grid",
                        placeItems: "center",
                        flexShrink: 0,
                      }}
                    >
                      <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#111116" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                        <polyline points="20 6 9 17 4 12" />
                      </svg>
                    </div>
                    <div
                      style={{
                        minWidth: 0,
                        fontFamily: BEBAS,
                        fontWeight: BEBAS_WEIGHT,
                        fontSynthesis: "none",
                        fontSize: doneLeftFit.fontSize,
                        letterSpacing: doneLeftFit.letterSpacing,
                        lineHeight: DISPLAY_NAME === "Press Start 2P" ? 1.24 : 1.14,
                        color: doneInk,
                        whiteSpace: "nowrap",
                        WebkitTextStroke: IS_CONDENSED_DISPLAY ? `${Math.max(0.8, +(doneLeftFit.fontSize * 0.05).toFixed(2))}px currentColor` : undefined,
                        paintOrder: "stroke fill",
                      }}
                    >
                      {doneLine1}
                      <br />
                      {doneLine2}
                    </div>
                  </div>
                  <div
                    data-wiz-target="cta-badge"
                    style={{
                      padding: "5px 14px 3px",
                      borderRadius: ctaWordBadgeRadius,
                      background: badgeBgColor,
                      border: "2.5px solid #111116",
                      fontFamily: BEBAS,
                      fontWeight: BEBAS_WEIGHT,
                      fontSynthesis: "none",
                      fontSize: badgeFit.fontSize,
                      color: badgeInk,
                      letterSpacing: badgeFit.letterSpacing,
                      WebkitTextStroke: IS_CONDENSED_DISPLAY ? `${Math.max(0.6, +(badgeFit.fontSize * 0.05).toFixed(2))}px currentColor` : undefined,
                      paintOrder: "stroke fill",
                      flexShrink: 0,
                      maxWidth: badgeMaxW,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {displayInputWord}
                  </div>
                </Card>
              </div>
            )}
          </>
        )}
      </div>

      {/* Pointer Cursor gliding onto CTA target */}
      {cursorVis > 0.02 && (
        <div
          style={{
            position: "absolute",
            left: cursorX,
            top: cursorY,
            opacity: cursorVis,
            transform: `scale(${pressScale})`,
            pointerEvents: "none",
            zIndex: 40,
          }}
        >
          <svg width="42" height="42" viewBox="0 0 64 64" style={{ filter: "drop-shadow(0 6px 8px rgba(0,0,0,0.35))" }}>
            <path d="M4 2 L4 46 L16 35 L25 56 L34 52 L25 32 L42 32 Z" fill="#111116" stroke="#FFFFFF" strokeWidth="4" strokeLinejoin="round" />
          </svg>
        </div>
      )}
    </AbsoluteFill>
  );
};
