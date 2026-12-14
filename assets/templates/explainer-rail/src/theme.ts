import { staticFile } from "remotion";
import { DESIGN_SYSTEM, PALETTES, ACTIVE_THEME, CUSTOM_ACCENT_HEX } from "./theme_tokens";

type FontSpec = {
  family: string;
  kwFamily: string;
  weight: number;
  kwWeight: number;
  kwStyle: "normal" | "italic";
};

const FONT_SPECS: Record<string, FontSpec> = {
  "Bebas Neue Cyrillic": { family: "'BebasCyrillic', sans-serif", kwFamily: "'BebasCyrillic', sans-serif", weight: 400, kwWeight: 400, kwStyle: "normal" },
  Manrope: { family: "'ManropeLocal', sans-serif", kwFamily: "'ManropeLocal', sans-serif", weight: 800, kwWeight: 800, kwStyle: "normal" },
  "JetBrains Mono": { family: "'JetBrainsMonoLocal', monospace", kwFamily: "'JetBrainsMonoLocal', monospace", weight: 700, kwWeight: 700, kwStyle: "normal" },
  Caveat: { family: "'CaveatHand', cursive", kwFamily: "'CaveatHand', cursive", weight: 700, kwWeight: 700, kwStyle: "normal" },
  Bitter: { family: "'BitterLocal', serif", kwFamily: "'BitterItalicLocal', serif", weight: 800, kwWeight: 800, kwStyle: "italic" },
  "Press Start 2P": { family: "'PressStart2PLocal', monospace", kwFamily: "'PressStart2PLocal', monospace", weight: 400, kwWeight: 400, kwStyle: "normal" },
  Pangolin: { family: "'PangolinLocal', cursive", kwFamily: "'PangolinLocal', cursive", weight: 400, kwWeight: 400, kwStyle: "normal" },
};

const dsRoot = DESIGN_SYSTEM as Record<string, any>;
const sansSpec = FONT_SPECS[DESIGN_SYSTEM.typography.sans] || FONT_SPECS.Manrope;
const displayName: string = DESIGN_SYSTEM.typography.display || "Bebas Neue Cyrillic";
const displaySpec = FONT_SPECS[displayName] || FONT_SPECS["Bebas Neue Cyrillic"];
const kwFontName: string = dsRoot.caption_style?.keyword_font || DESIGN_SYSTEM.typography.serif_italic || "Bitter";
const kwSpec = FONT_SPECS[kwFontName] || FONT_SPECS.Bitter;
const handFontName: string = dsRoot.lettering_defaults?.font || DESIGN_SYSTEM.typography.handwriting || "Caveat";
const handSpec = FONT_SPECS[handFontName] || FONT_SPECS.Caveat;

export const SANS = sansSpec.family;
export const SANS_WEIGHT = sansSpec.weight;
export const SANS_NAME: string = DESIGN_SYSTEM.typography.sans || "Manrope";
export const BEBAS = displaySpec.family;
export const BEBAS_WEIGHT = displaySpec.weight;
export const DISPLAY_NAME = displayName;
export const SERIF = kwSpec.kwFamily;
export const SERIF_WEIGHT = kwSpec.kwWeight;
export const SERIF_STYLE = kwSpec.kwStyle;
export const MONO = FONT_SPECS["JetBrains Mono"].family;
export const HAND = handSpec.family;
export const HAND_WEIGHT = handSpec.weight;
export const IS_CONDENSED_DISPLAY = displayName === "Bebas Neue Cyrillic";

const DISPLAY_CARD_FONT_SCALE: Record<string, number> = {
  "Bebas Neue Cyrillic": 1.0,
  Caveat: 0.94,
  Pangolin: 0.84,
  "JetBrains Mono": 0.76,
  Manrope: 0.72,
  Bitter: 0.70,
  "Press Start 2P": 0.48,
};
export const CARD_FONT_SCALE = DISPLAY_CARD_FONT_SCALE[displayName] ?? 1.0;
export const scaleDisplaySize = (basePx: number, minPx = 12): number =>
  Math.max(minPx, Math.round(basePx * CARD_FONT_SCALE));

// Локальные TTF для всех 7 студийных шрифтов (полная кириллица + оффлайн-детерминизм)
if (typeof document !== "undefined") {
  const fontStyle = document.createElement("style");
  fontStyle.textContent = `
    @font-face { font-family: 'BebasCyrillic'; src: url('${staticFile("fonts/BebasNeue-Cyrillic.ttf")}') format('truetype'); font-weight: 100 900; }
    @font-face { font-family: 'ManropeLocal'; src: url('${staticFile("fonts/Manrope[wght].ttf")}') format('truetype'); font-weight: 200 800; }
    @font-face { font-family: 'JetBrainsMonoLocal'; src: url('${staticFile("fonts/JetBrainsMono[wght].ttf")}') format('truetype'); font-weight: 100 800; }
    @font-face { font-family: 'CaveatHand'; src: url('${staticFile("fonts/Caveat[wght].ttf")}') format('truetype'); font-weight: 100 900; }
    @font-face { font-family: 'PressStart2PLocal'; src: url('${staticFile("fonts/PressStart2P-Regular.ttf")}') format('truetype'); font-weight: 100 900; font-style: normal; }
    @font-face { font-family: 'BitterLocal'; src: url('${staticFile("fonts/Bitter-ExtraBold.ttf")}') format('truetype'); font-weight: 100 900; font-style: normal; }
    @font-face { font-family: 'BitterItalicLocal'; src: url('${staticFile("fonts/Bitter-ExtraBoldItalic.ttf")}') format('truetype'); font-weight: 100 900; font-style: italic; }
    @font-face { font-family: 'PangolinLocal'; src: url('${staticFile("fonts/Pangolin-Regular.ttf")}') format('truetype'); font-weight: 100 900; font-style: normal; }
  `;
  document.head.appendChild(fontStyle);
}

export { DESIGN_SYSTEM, PALETTES, ACTIVE_THEME };

function adjustHexBrightness(hex: string, pct: number): string {
  const clean = hex.replace(/^#/, "");
  if (clean.length !== 6) return hex;
  const n = parseInt(clean, 16);
  const clampC = (v: number) => Math.max(0, Math.min(255, Math.round(v)));
  const r = clampC(((n >> 16) & 255) * (1 + pct / 100));
  const g = clampC(((n >> 8) & 255) * (1 + pct / 100));
  const b = clampC((n & 255) * (1 + pct / 100));
  return `#${r.toString(16).padStart(2, "0")}${g.toString(16).padStart(2, "0")}${b.toString(16).padStart(2, "0")}`;
}

export function hexToRgba(hex: string, alpha: number): string {
  const raw = String(hex || "").trim();
  const rgbMatch = raw.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
  if (rgbMatch) return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${alpha})`;
  let clean = raw.replace(/^#/, "");
  if (clean.length === 3) clean = clean.split("").map((c) => c + c).join("");
  if (clean.length !== 6) return raw || `rgba(253, 56, 32, ${alpha})`;
  const n = parseInt(clean, 16);
  return `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`;
}

export function contrastInkHex(color: string, light = "#FFFFFF", dark = "#111111"): string {
  const clean = String(color || "").trim().replace(/^#/, "");
  const full = clean.length === 3 ? clean.split("").map((c) => c + c).join("") : clean;
  if (full.length !== 6) return dark;
  const n = parseInt(full, 16);
  const lum = (0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255)) / 255;
  return lum > 0.56 ? dark : light;
}

export function withCardOpacity(color: string, opacity?: number): string {
  if (opacity === undefined || opacity === null || !Number.isFinite(opacity)) return color;
  const op = Math.max(0, Math.min(1, opacity));
  if (op >= 0.999) return color;
  return hexToRgba(color, op);
}

export function withCardFill(color: string, gradTo?: string, gradAngle?: number, opacity?: number): string {
  const c1 = withCardOpacity(color, opacity);
  if (gradTo && String(gradTo).trim()) {
    const deg = Number.isFinite(Number(gradAngle)) ? Number(gradAngle) : 135;
    const c2 = withCardOpacity(gradTo, opacity);
    return `linear-gradient(${deg}deg, ${c1}, ${c2})`;
  }
  return c1;
}

const P = CUSTOM_ACCENT_HEX
  ? {
      accent: CUSTOM_ACCENT_HEX,
      soft: hexToRgba(CUSTOM_ACCENT_HEX, 0.12),
      dark: adjustHexBrightness(CUSTOM_ACCENT_HEX, -22),
      glow: hexToRgba(CUSTOM_ACCENT_HEX, 0.45),
      name: "Пользовательский",
    }
  : (PALETTES[ACTIVE_THEME] || PALETTES.red);

const dsAny = DESIGN_SYSTEM as Record<string, any>;
const dsBgStyle = dsAny.background_style || {};
const dsCard = dsAny.card_defaults || {};
const dsArrows = dsAny.arrow_defaults || {};
const dsCap = dsAny.caption_style || {};
const dsChar = dsAny.character_defaults || {};
const dsBrand = dsAny.brand || {};
const dsAccentGrad = dsAny.accent_gradient || {};
const accentGradEnabled = Boolean(dsAccentGrad.enabled && dsAccentGrad.color2);
const accentGradColor2 = (dsAccentGrad.color2 as string) || "";
const accentGradAngle = Number.isFinite(Number(dsAccentGrad.angle)) ? Number(dsAccentGrad.angle) : 135;
const accentFillCss = accentGradEnabled
  ? `linear-gradient(${accentGradAngle}deg, ${P.accent}, ${accentGradColor2})`
  : P.accent;

export const BRAND = {
  name: (dsBrand.name as string) || "FLOW REELS",
  handle: (dsBrand.handle as string) || "@flow.reels",
  telegramBot: (dsBrand.telegram_bot as string) || "@your_bot",
  telegramUrl: (dsBrand.telegram_url as string) || "t.me/your_bot",
};

const hasPerScreenBorderColor = (["paper", "dark", "alert"] as const).some((mode) =>
  Boolean(dsAny.backgrounds?.[mode]?.border_color));
const hasPerScreenArrowColor = (["paper", "dark", "alert"] as const).some((mode) =>
  Boolean(dsAny.backgrounds?.[mode]?.arrow_color));
const hasPerScreenKpiColor = (["paper", "dark", "alert"] as const).some((mode) =>
  Boolean(dsAny.backgrounds?.[mode]?.kpi_color));

const resolveScreenShadow = (mode: "paper" | "dark" | "alert") => {
  const bucket = dsAny.backgrounds?.[mode] || {};
  const shadowStyle = (bucket.shadow_style as "halftone" | "hard" | "soft" | "glow" | "none")
    || (dsCard.shadow_style as "halftone" | "hard" | "soft" | "glow" | "none")
    || "halftone";
  const shadowGlowColor = (bucket.shadow_glow_color as string) || (dsCard.shadow_glow_color as string) || P.accent;
  const shadowGlowOpacity = bucket.shadow_glow_opacity != null
    ? Number(bucket.shadow_glow_opacity)
    : (dsCard.shadow_glow_opacity != null ? Number(dsCard.shadow_glow_opacity) : 0.45);
  const softShadowBlur = bucket.soft_shadow_blur != null
    ? Math.max(2, Math.min(60, Number(bucket.soft_shadow_blur)))
    : (dsCard.soft_shadow_blur != null ? Math.max(2, Math.min(60, Number(dsCard.soft_shadow_blur))) : 20);
  const softShadowOpacity = bucket.soft_shadow_opacity != null
    ? Math.max(0.04, Math.min(0.8, Number(bucket.soft_shadow_opacity)))
    : (dsCard.soft_shadow_opacity != null ? Math.max(0.04, Math.min(0.8, Number(dsCard.soft_shadow_opacity))) : 0.20);
  const isGlassMode = dsCard.card_surface === "glass";
  const autoBorderCol = isGlassMode
    ? (mode === "dark" ? "rgba(255,255,255,0.22)" : (mode === "alert" ? "rgba(255,255,255,0.28)" : "#111111"))
    : (mode === "dark" ? "rgba(255,255,255,0.22)" : "#111111");
  const borderColor = (bucket.border_color as string)
    || (!hasPerScreenBorderColor ? (dsCard.border_color as string) : "")
    || autoBorderCol;
  return {
    shadowStyle,
    shadowGlowColor,
    shadowGlowOpacity,
    shadowGlowCss: hexToRgba(shadowGlowColor, shadowGlowOpacity),
    softShadowBlur,
    softShadowOpacity,
    badgeFill: (bucket.badge_fill as string) || "",
    badgeInk: (bucket.badge_ink as string) || "",
    accentBadgeFill: (bucket.accent_badge_fill as string) || "",
    accentBadgeInk: (bucket.accent_badge_ink as string) || "",
    arrowColor: (bucket.arrow_color as string) || "",
    kpiColor: (bucket.kpi_color as string) || "",
    borderColor,
  };
};

const hasPerScreenBadgeFill = (["paper", "dark", "alert"] as const).some((mode) =>
  Boolean(dsAny.backgrounds?.[mode]?.badge_fill || dsAny.backgrounds?.[mode]?.accent_badge_fill));
const hasPerScreenBadgeInk = (["paper", "dark", "alert"] as const).some((mode) =>
  Boolean(dsAny.backgrounds?.[mode]?.badge_ink || dsAny.backgrounds?.[mode]?.accent_badge_ink));

const legacyWhiteGlowColor = (dsBgStyle.white_glow_color as string) || "#FFFFFF";
const legacyHasCustomGlow = legacyWhiteGlowColor.toUpperCase() !== "#FFFFFF";
const legacyDarkGlowOp = Number(dsBgStyle.dark_white_glow_opacity ?? 0.10);
const legacyAlertGlowOp = Number(dsBgStyle.alert_white_glow_opacity ?? 0.065);

export const SURFACE = {
  accentFill: accentFillCss,
  accentGradient: {
    enabled: accentGradEnabled,
    color2: accentGradColor2,
    angle: accentGradAngle,
  },
  radius: Number(dsCard.radius ?? 26) / 1.5,
  mediaRadius: Number(dsCard.sticker_card_radius ?? dsCard.radius ?? 26) / 1.5,
  mediaPadding: Number(dsCard.sticker_card_padding ?? 6) / 1.5,
  badgeRadius: Number(dsCard.badge_radius ?? dsCard.radius ?? 26) / 1.5,
  badgeFill: dsCard.badge_fill as string | undefined,
  badgeInk: dsCard.badge_ink as string | undefined,
  hasPerScreenBadgeFill,
  hasPerScreenBadgeInk,
  hasPerScreenBorderColor,
  hasPerScreenArrowColor,
  hasPerScreenKpiColor,
  cardMediaFill: (dsCard.media_fill || dsCard.sticker_card_bg) as string | undefined,
  accentText: (dsCard.badge_ink || "#FFFFFF") as string,
  cardGap: Number(dsCard.gap ?? 21) / 1.5,
  textPadding: dsCard.text_padding != null ? Number(dsCard.text_padding) / 1.5 : undefined,
  overlays: dsCard.overlays !== false,
  autoBadges: dsCard.auto_badges !== false,
  autoHighlight: dsCard.auto_highlight !== false,
  borderWidth: Math.round((Number(dsCard.border_width ?? 4)) * 0.75 * 10) / 10,
  borderColor: (dsCard.border_color as string) || "#111111",
  shadowStyle: (dsCard.shadow_style as "halftone" | "hard" | "soft" | "glow" | "none") || "halftone",
  shadowGlowColor: (dsCard.shadow_glow_color as string) || P.accent,
  shadowGlowOpacity: dsCard.shadow_glow_opacity != null ? Number(dsCard.shadow_glow_opacity) : 0.45,
  shadowGlowCss: hexToRgba((dsCard.shadow_glow_color as string) || P.accent, dsCard.shadow_glow_opacity != null ? Number(dsCard.shadow_glow_opacity) : 0.45),
  softShadowBlur: dsCard.soft_shadow_blur != null ? Math.max(2, Math.min(60, Number(dsCard.soft_shadow_blur))) : 20,
  softShadowOpacity: dsCard.soft_shadow_opacity != null ? Math.max(0.04, Math.min(0.8, Number(dsCard.soft_shadow_opacity))) : 0.20,
  cardSurface: (dsCard.card_surface as "solid" | "glass") || "solid",
  cardOpacity: dsCard.card_opacity != null ? Number(dsCard.card_opacity) : undefined,
  badgeStyle: (dsCard.badge_style as "solid" | "bordered" | "soft_tint" | "outline" | "minimal") || "solid",
  shadowOffset: Math.round((Number(dsCard.halftone_offset ?? 18)) * 0.67),
  bgPattern: (dsBgStyle.pattern as "dots" | "grid" | "diagonal" | "clean") || "dots",
  patternSize: Math.max(16, Math.round(Number(dsBgStyle.pattern_size ?? 36))),
  paperDot: (dsAny.backgrounds?.paper?.dot_color as string) || "rgba(0,0,0,.08)",
  darkDot: (dsAny.backgrounds?.dark?.dot_color as string) || "rgba(255,255,255,.09)",
  alertDot: (dsAny.backgrounds?.alert?.dot_color as string) || "rgba(0,0,0,.16)",
  paperInk: (dsAny.backgrounds?.paper?.ink as string) || "#111111",
  paperHighlight: (dsAny.backgrounds?.paper?.highlight as string) || "",
  paperHighlightBg: (dsAny.backgrounds?.paper?.highlight_bg as string) || "",
  darkInk: (dsAny.backgrounds?.dark?.ink as string) || "#FFFFFF",
  darkHighlightBg: (dsAny.backgrounds?.dark?.highlight_bg as string) || "",
  alertInk: (dsAny.backgrounds?.alert?.ink as string) || "#FFFFFF",
  alertHighlight: (dsAny.backgrounds?.alert?.highlight as string) || "#FFFFFF",
  alertHighlightBg: (dsAny.backgrounds?.alert?.highlight_bg as string) || "",
  screenCards: {
    paper: {
      card: (dsAny.backgrounds?.paper?.card as string) || "#FFFFFF",
      cardInk: (dsAny.backgrounds?.paper?.card_ink as string) || contrastInkHex((dsAny.backgrounds?.paper?.card as string) || "#FFFFFF"),
      cardGradTo: (dsAny.backgrounds?.paper?.card_grad_to as string) || "",
      cardGradAngle: Number(dsAny.backgrounds?.paper?.card_grad_angle ?? 135),
      hasCustomAccentCard: Boolean(dsAny.backgrounds?.paper?.accent_card || dsAny.backgrounds?.paper?.accent_card_grad_to),
      accentCard: (dsAny.backgrounds?.paper?.accent_card as string) || (dsAny.backgrounds?.dark?.card as string) || "#141416",
      accentCardInk: (dsAny.backgrounds?.paper?.accent_card_ink as string) || contrastInkHex((dsAny.backgrounds?.paper?.accent_card as string) || (dsAny.backgrounds?.dark?.card as string) || "#141416"),
      accentCardGradTo: (dsAny.backgrounds?.paper?.accent_card_grad_to as string) || "",
      accentCardGradAngle: Number(dsAny.backgrounds?.paper?.accent_card_grad_angle ?? 135),
      ...resolveScreenShadow("paper"),
    },
    dark: {
      card: (dsAny.backgrounds?.dark?.card as string) || "#18181b",
      cardInk: (dsAny.backgrounds?.dark?.card_ink as string) || "#FFFFFF",
      cardGradTo: (dsAny.backgrounds?.dark?.card_grad_to as string) || "",
      cardGradAngle: Number(dsAny.backgrounds?.dark?.card_grad_angle ?? 135),
      hasCustomAccentCard: Boolean(dsAny.backgrounds?.dark?.accent_card || dsAny.backgrounds?.dark?.accent_card_grad_to),
      accentCard: (dsAny.backgrounds?.dark?.accent_card as string) || (dsAny.backgrounds?.dark?.highlight as string) || "#FFE600",
      accentCardInk: (dsAny.backgrounds?.dark?.accent_card_ink as string) || contrastInkHex((dsAny.backgrounds?.dark?.accent_card as string) || (dsAny.backgrounds?.dark?.highlight as string) || "#FFE600"),
      accentCardGradTo: (dsAny.backgrounds?.dark?.accent_card_grad_to as string) || "",
      accentCardGradAngle: Number(dsAny.backgrounds?.dark?.accent_card_grad_angle ?? 135),
      ...resolveScreenShadow("dark"),
    },
    alert: {
      card: (dsAny.backgrounds?.alert?.card as string) || "#FFFFFF",
      cardInk: (dsAny.backgrounds?.alert?.card_ink as string) || contrastInkHex((dsAny.backgrounds?.alert?.card as string) || "#FFFFFF"),
      cardGradTo: (dsAny.backgrounds?.alert?.card_grad_to as string) || "",
      cardGradAngle: Number(dsAny.backgrounds?.alert?.card_grad_angle ?? 135),
      hasCustomCardInk: Boolean(dsAny.backgrounds?.alert?.card_ink),
      hasCustomAccentCard: Boolean(dsAny.backgrounds?.alert?.accent_card || dsAny.backgrounds?.alert?.accent_card_grad_to),
      accentCard: (dsAny.backgrounds?.alert?.accent_card as string) || "#111111",
      accentCardInk: (dsAny.backgrounds?.alert?.accent_card_ink as string) || contrastInkHex((dsAny.backgrounds?.alert?.accent_card as string) || "#111111"),
      accentCardGradTo: (dsAny.backgrounds?.alert?.accent_card_grad_to as string) || "",
      accentCardGradAngle: Number(dsAny.backgrounds?.alert?.accent_card_grad_angle ?? 135),
      ...resolveScreenShadow("alert"),
    },
  },
  screenStamps: {
    paper: {
      tone: (dsAny.backgrounds?.paper?.stamp_tone as string) || "accent",
      color: (dsAny.backgrounds?.paper?.stamp_color as string) || (dsCard.stamp_color as string) || "",
      bg: (dsAny.backgrounds?.paper?.stamp_bg as string) || (dsCard.stamp_bg as string) || "",
      textColor: (dsAny.backgrounds?.paper?.stamp_text_color as string) || (dsCard.stamp_text_color as string) || "",
    },
    dark: {
      tone: (dsAny.backgrounds?.dark?.stamp_tone as string) || "yellow",
      color: (dsAny.backgrounds?.dark?.stamp_color as string) || (dsCard.stamp_color as string) || "",
      bg: (dsAny.backgrounds?.dark?.stamp_bg as string) || (dsCard.stamp_bg as string) || "",
      textColor: (dsAny.backgrounds?.dark?.stamp_text_color as string) || (dsCard.stamp_text_color as string) || "",
    },
    alert: {
      tone: (dsAny.backgrounds?.alert?.stamp_tone as string) || "yellow",
      color: (dsAny.backgrounds?.alert?.stamp_color as string) || (dsCard.stamp_color as string) || "",
      bg: (dsAny.backgrounds?.alert?.stamp_bg as string) || (dsCard.stamp_bg as string) || "",
      textColor: (dsAny.backgrounds?.alert?.stamp_text_color as string) || (dsCard.stamp_text_color as string) || "",
    },
  },
  bgGlow: {
    paper: {
      color: (dsAny.backgrounds?.paper?.glow_color as string) || legacyWhiteGlowColor,
      opacity: dsAny.backgrounds?.paper?.glow_opacity != null ? Number(dsAny.backgrounds.paper.glow_opacity) : (legacyHasCustomGlow ? legacyDarkGlowOp : 0),
    },
    dark: {
      color: (dsAny.backgrounds?.dark?.glow_color as string) || legacyWhiteGlowColor,
      opacity: dsAny.backgrounds?.dark?.glow_opacity != null ? Number(dsAny.backgrounds.dark.glow_opacity) : legacyDarkGlowOp,
    },
    alert: {
      color: (dsAny.backgrounds?.alert?.glow_color as string) || legacyWhiteGlowColor,
      opacity: dsAny.backgrounds?.alert?.glow_opacity != null ? Number(dsAny.backgrounds.alert.glow_opacity) : legacyAlertGlowOp,
    },
  },
  stampTonePaper: (dsAny.backgrounds?.paper?.stamp_tone as string) || "accent",
  stampToneDark: (dsAny.backgrounds?.dark?.stamp_tone as string) || "yellow",
  stampToneAlert: (dsAny.backgrounds?.alert?.stamp_tone as string) || "yellow",
  kpiColor: (dsCard.kpi_color as string) || "",
  stampColor: (dsCard.stamp_color as string) || "",
  arrowColor: (dsArrows.color as string) || "",
  whiteGlowColor: legacyWhiteGlowColor,
  whiteGlowCenter: (dsBgStyle.white_glow_center as string) || "50% 44%",
  whiteGlowRadius: (dsBgStyle.white_glow_radius as string) || "68%",
  darkWhiteGlowOpacity: legacyDarkGlowOp,
  alertWhiteGlowOpacity: legacyAlertGlowOp,
  visualHighlight: dsAny.backgrounds?.dark?.highlight as string || dsAny.arrow_defaults?.colors?.yellow as string || "#FFE600",
  visualSuccess: dsAny.arrow_defaults?.colors?.green as string || "#05C46B",
  darkHighlight: (dsAny.backgrounds?.dark?.highlight as string) || (dsCap.dark_keyword_color as string) || "#FFE600",
  captionScale: Number(dsCap.font_size || 54) / 54,
  keywordStyle: (dsCap.keyword_style as "italic_accent" | "highlight_pill" | "outline_box") || "italic_accent",
  characterEnabled: dsChar.enabled !== false && (
    typeof window === "undefined"
    || !("preview_character_url" in dsAny)
    || Boolean(dsAny.preview_character_url)
    || Boolean(dsChar.skin)
    || Boolean(dsChar.portrait)
  ),
  previewCharacterUrl: (dsAny.preview_character_url as string) || "",
  previewSpeakerVideo: (dsAny.preview_speaker_video as { enabled?: boolean; preview_only?: boolean; preview_url?: string; image_url?: string; zoom?: number; pos_x?: number; pos_y?: number } | undefined) || undefined,
  speakerVideoDefaults: (dsAny.speaker_video_defaults as { zoom?: number; pos_x?: number; pos_y?: number } | undefined) || undefined,
  outroGlowColor: (dsBgStyle.outro_glow_color as string) || P.accent,
  outroGlowOpacity: Number(dsBgStyle.outro_glow_opacity ?? 0.08),
  cta: {
    bg: ((dsAny.cta?.bg as string) || "") as "" | "paper" | "dark" | "red",
    cardBg: (dsAny.cta?.card_bg as string) || "#FFFFFF",
    barBg: (dsAny.cta?.bar_bg as string) || "#111116",
    buttonBg: (dsAny.cta?.button_bg as string) || P.accent,
    doneBg: (dsAny.cta?.done_bg as string) || (dsAny.arrow_defaults?.colors?.green as string) || "#05C46B",
    badgeBg: (dsAny.cta?.badge_bg as string) || "",
    confetti: dsAny.cta?.confetti !== false,
    profileMode: (dsAny.cta?.profile_mode as string) || "auto",
    previewPlatform: (dsAny.cta?.preview_platform as "instagram" | "youtube" | "tiktok" | "other" | "clean") || "instagram",
  },
};

export const C = {
  // Brand Backgrounds (synced from design-system.json)
  paper: DESIGN_SYSTEM.backgrounds.paper.bg,
  paper2: DESIGN_SYSTEM.backgrounds.paper.bg2,
  bgDark: DESIGN_SYSTEM.backgrounds.dark.bg,
  bgAlert: DESIGN_SYSTEM.backgrounds.alert.bg,

  // Theme Accent
  accent: P.accent,
  accentSoft: P.soft,
  accentDark: P.dark,
  accentGlow: P.glow,

  // Text & neutral
  ink: DESIGN_SYSTEM.backgrounds.paper.ink,
  ink2: DESIGN_SYSTEM.backgrounds.paper.ink2,
  muted: DESIGN_SYSTEM.backgrounds.paper.mute,
  faint: DESIGN_SYSTEM.backgrounds.paper.faint,
  card: DESIGN_SYSTEM.backgrounds.paper.card,
  line: DESIGN_SYSTEM.backgrounds.paper.line,

  // Backward-compatible aliases
  blue: P.accent,
  blueSoft: P.soft,
  blueInk: P.dark,
  red: PALETTES.red.accent,
  green: PALETTES.green.accent,
};

export const W = 720, H = 1280;
export const RAIL_X = 84;
export const HEAD_Y = 190;
export const SECTION = 900;
export const CAPTION_Y = 320;
export const STAGE = { left: 148, right: 695, top: 420, bottom: 1030 };
export const SHADOW = "0 12px 28px rgba(30, 20, 10, .14), 0 3px 6px rgba(30, 20, 10, .07)";
