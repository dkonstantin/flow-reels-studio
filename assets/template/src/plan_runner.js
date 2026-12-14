/* plan_runner.js - Data-driven Tactile Kinetic scene builder driven by window.SCENE_PLAN.
 * Builds dynamic 1/2/3/4 card layouts, GIF stickers with halftone backing, background shifts
 * (paper/dark/red), constant idle micro-motion, kinetic captions, inline lipsync character,
 * and platform-specific CTA outros (instagram / youtube / tiktok).
 */
(function () {
  if (!window.SCENE_PLAN) return;

  const { el, tf, spring, SPR, clamp, lerp, interp, ease, idle, shake, sfx, noise } = E;

  const surface = window.DESIGN_SYSTEM?.cardDefaults || {};
  const backgrounds = window.DESIGN_SYSTEM?.backgrounds || {};
  const arrowDefaults = window.DESIGN_SYSTEM?.arrowDefaults || {};
  const arrowColors = arrowDefaults.colors || {};
  const highlight = window.DESIGN_SYSTEM?.backgrounds?.dark?.highlight || arrowColors.yellow || '#FFE600';
  const getAccent = () => (window.THEME ? window.THEME.accent : '#FD3820');
  const getAccentFill = () => (window.THEME ? (window.THEME.accentFill || window.THEME.accent) : '#FD3820');
  const getSoft = () => (window.THEME ? window.THEME.soft : '#FFF0EE');
  const resolveTokenColor = (val) => {
    const raw = String(val || '').trim();
    if (!raw) return '';
    if (raw === 'accent') return getAccent();
    if (raw === 'yellow') return highlight;
    return raw;
  };

  const isVisualCard = (c) => Boolean(c && (c.type === 'gif' || c.type === 'image'));
  const isCustomCssColor = (val) => {
    const s = String(val || '').trim();
    return /^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i.test(s) || /^(rgb|hsl)a?\(/i.test(s) || /^linear-gradient\(/i.test(s);
  };
  const resolveExplicitCardBg = (raw) => {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (isCustomCssColor(s)) return s;
    const low = s.toLowerCase();
    if (low === 'white' || low === 'paper') return '#FFFFFF';
    if (low === 'dark' || low === 'black') return '#18181B';
    if (low === 'red' || low === 'alert' || low === 'accent') return getAccent();
    if (low === 'yellow') return highlight;
    return '';
  };
  const escapeHtml = (s) => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const previewSpeakerVideo = window.DESIGN_SYSTEM?.previewSpeakerVideo || null;
  const speakerVideoCfg = window.SCENE_PLAN?.speaker_video?.enabled
    ? window.SCENE_PLAN.speaker_video
    : (previewSpeakerVideo?.enabled ? previewSpeakerVideo : null);
  const hasSpeakerVideo = Boolean(speakerVideoCfg && speakerVideoCfg.enabled);

  function computeCoverRect(boxW, boxH, srcW, srcH, zoom, posX, posY) {
    const sw = Math.max(1, Number(srcW) || boxW);
    const sh = Math.max(1, Number(srcH) || boxH);
    const z = clamp(Number(zoom) || 1, 1, 3);
    const px = clamp(Number(posX ?? 50), 0, 100);
    const py = clamp(Number(posY ?? 22), 0, 100);
    const scale = Math.max(boxW / sw, boxH / sh) * z;
    const drawW = sw * scale;
    const drawH = sh * scale;
    const left = -(px / 100) * Math.max(0, drawW - boxW);
    const top = -(py / 100) * Math.max(0, drawH - boxH);
    return { left, top, width: drawW, height: drawH };
  }

  function resolveBentoKey(cards, layout) {
    const grids = (window.DESIGN_SYSTEM && window.DESIGN_SYSTEM.bentoGrids) || {};
    if (layout && grids[layout]) return layout;
    const n = cards.length;
    if (n === 1) return 'grid_1_hero';
    if (n === 2) return 'grid_2_stack';
    if (n === 3) return isVisualCard(cards[0]) && isVisualCard(cards[1]) ? 'grid_2_1' : 'grid_1_2';
    if (n === 4) return 'grid_2x2';
    if (n >= 5) return 'grid_6';
    return 'grid_1_hero';
  }

  function getLayoutBoxes(cards, bg, hasChar, layout) {
    const grids = (window.DESIGN_SYSTEM && window.DESIGN_SYSTEM.bentoGrids) || {};
    const key = resolveBentoKey(cards, layout);
    const spec = grids[key];
    const safe = window.DESIGN_SYSTEM?.safeZones || {};
    const stageX = safe.left_margin ?? 90;
    const stageW = 1080 - stageX - (safe.right_ui_margin ?? 105);
    const stageY = hasSpeakerVideo ? 534 : 554;
    const stageH = 716;
    const gap = Number(surface.gap ?? 24);

    if (spec && Array.isArray(spec.slots) && spec.slots.length) {
      return cards.map((c, idx) => {
        const s = spec.slots[Math.min(idx, spec.slots.length - 1)];
        const leftGap = s.x > 0.01 ? gap / 2 : 0;
        const rightGap = (s.x + s.w) < 0.99 ? gap / 2 : 0;
        const topGap = s.y > 0.01 ? gap / 2 : 0;
        const botGap = (s.y + s.h) < 0.99 ? gap / 2 : 0;
        let rx = stageX + s.x * stageW + leftGap;
        let rw = s.w * stageW - leftGap - rightGap;
        let ry = stageY + s.y * stageH + topGap;
        let rh = s.h * stageH - topGap - botGap;
        // For solo 1:1 GIF/image inside hero block keep near-top compact placement directly under captions
        if (key === 'grid_1_hero' && isVisualCard(c) && !c.edge_bg && (!c.card_bg || c.card_bg === 'white')) {
          const sq = 650;
          return { x: 540, y: Math.round(stageY + sq / 2 + 12), w: sq, h: sq, aspect: 'square', role: key };
        }
        const fullWidth = s.x <= 0.01 && s.x + s.w >= 0.99;
        return {
          x: fullWidth ? rx + rw / 2 : Math.round(rx + rw / 2),
          y: Math.round(ry + rh / 2),
          fullWidth,
          w: Math.round(rw),
          h: Math.round(rh),
          aspect: s.aspect || 'square',
          role: key,
        };
      });
    }

    return [{ x: 540, y: 825, w: 580, h: 580, aspect: 'square', role: 'fallback' }];
  }

  function buildMediaNode(parent, box, card, bg) {
    const isVideo = card.type === 'video';
    const isImage = card.type === 'image';
    const ext = card.frame_ext || (isVideo ? 'jpg' : 'png');
    const count = isImage ? 1 : Math.max(1, Number(card.frames_count || (isVideo ? 1 : 9)));
    const prefix = card.frames_dir || `${isVideo ? 'assets/videos' : 'assets/gifs'}/${card.name}`;
    const frames = Array.from({ length: count }, (_, i) => `${prefix}/f_${i}.${ext}`);
    const sticker = C.gifSticker(parent, box.x, box.y, box.w, box.h, frames, { fps: isImage ? 1 : (card.fps || (isVideo ? 24 : 10)), z: 30 });

    const reqBg = String(card.card_bg || '').trim();
    const explicitMediaBg = resolveExplicitCardBg(reqBg);
    const seamlessBg = isVideo ? (explicitMediaBg || null) : (explicitMediaBg || card.edge_bg || null);
    const fitMode = card.fit || 'contain';
    const rawZoom = Number(card.media_zoom);
    const hasCustomZoom = Number.isFinite(rawZoom) && rawZoom > 0 && Math.abs(rawZoom - 1) > 0.002;
    const zoomVal = Number.isFinite(rawZoom) && rawZoom > 0 ? clamp(rawZoom, 0.4, 3.0) : (fitMode === 'cover' ? 1.02 : 1);
    const mxVal = Number.isFinite(Number(card.media_x)) ? clamp(Number(card.media_x), -60, 60) : 0;
    const myVal = Number.isFinite(Number(card.media_y)) ? clamp(Number(card.media_y), -60, 60) : 0;
    const hasMediaShift = Math.abs(mxVal) > 0.1 || Math.abs(myVal) > 0.1;
    const mediaTransform = (hasCustomZoom || hasMediaShift || zoomVal !== 1)
      ? `translate(${mxVal.toFixed(1)}%, ${myVal.toFixed(1)}%) scale(${zoomVal.toFixed(3)})`
      : '';

    if (isVideo) {
      sticker.card.style.background = explicitMediaBg || (reqBg === 'white' ? '#FFFFFF' : '#111116');
      sticker.card.style.padding = card.frame ? 'var(--media-padding)' : '0px';
      sticker.card.style.overflow = 'hidden';
      sticker.img.style.borderRadius = 'var(--card-inner-radius)';
      sticker.img.style.objectFit = card.fit || 'cover';
      sticker.img.style.objectPosition = card.fit_pos || card.object_position || '50% 0%';
      if (mediaTransform) sticker.img.style.transform = mediaTransform;
    } else if (seamlessBg || fitMode === 'cover' || hasCustomZoom || hasMediaShift) {
      sticker.card.style.background = seamlessBg || surface.media_fill || surface.sticker_card_bg || '#FFFFFF';
      sticker.card.style.padding = '0px';
      sticker.card.style.overflow = 'hidden';
      sticker.img.style.borderRadius = '0px';
      sticker.img.style.objectFit = fitMode;
      sticker.img.style.transformOrigin = 'center center';
      if (mediaTransform) sticker.img.style.transform = mediaTransform;
    } else {
      sticker.card.style.background = surface.media_fill || surface.sticker_card_bg || '#FFFFFF';
      sticker.card.style.padding = 'var(--media-padding)';
      sticker.card.style.overflow = 'hidden';
      sticker.img.style.borderRadius = 'var(--card-inner-radius, 18px)';
      sticker.img.style.objectFit = 'contain';
    }

    const screenKey = bg === 'red' || bg === 'alert' ? 'alert' : bg === 'dark' ? 'dark' : 'paper';
    const shCfg = getScreenShadowCfg(bg);
    sticker.card.dataset.wizTarget = 'card';
    sticker.card.dataset.cardKind = isVideo ? 'video' : (isImage ? 'image' : 'gif');
    sticker.card.dataset.wizBg = screenKey;
    sticker.card.style.borderRadius = 'var(--media-radius)';
    sticker.shadow.style.borderRadius = 'var(--media-radius)';
    applyShadowLayout(sticker.shadow, box.w, box.h, shCfg.style);
    if (shCfg.style === 'soft' || shCfg.style === 'none' || shCfg.style === 'glow') {
      sticker.card.style.boxShadow = '';
    }
    sticker.card.style.border = 'var(--card-border-width, 4px) solid var(--card-border-color, #111111)';
    if (bg === 'dark') {
      if (shCfg.style === 'halftone' || shCfg.style === 'hard') {
        sticker.card.style.boxShadow = '0 22px 54px rgba(0,0,0,0.45)';
      }
      sticker.shadow.classList.add('dark');
    }

    if (card.badge) {
      const mBadgeCfg = getScreenBadgeCfg(bg, Boolean(card.accent));
      const badge = el(sticker.card, 'div', 'bebas-bold card-badge', escapeHtml(card.badge), {
        position: 'absolute', left: '16px', right: '16px', bottom: '12px',
        background: mBadgeCfg.fill || 'var(--badge-fill)',
        color: mBadgeCfg.ink || (mBadgeCfg.fill ? clickTextColor(mBadgeCfg.fill, bg) : 'var(--badge-ink)'),
        fontSize: '36px', textAlign: 'center',
        borderRadius: 'var(--badge-radius)', padding: '4px 12px', letterSpacing: '1.5px',
      });
      sticker.badgeEl = badge;
    }
    return { kind: isVideo ? 'video' : (isImage ? 'image' : 'gif'), obj: sticker, anchor: sticker.anchor, card: sticker.card, box };
  }

  function resolveBadgeStyle(badgeBg, badgeFg, isDarkTheme, isHighlight, solidOverride, customInk = '') {
    const mode = surface.badge_style || 'solid';
    const darkHighlightInk = backgrounds.dark?.accent_card_ink
      || clickTextColor(backgrounds.dark?.accent_card || highlight, 'dark');
    const accentFg = (isDarkTheme && !isHighlight) ? highlight : (isHighlight ? highlight : getAccent());
    const fillBg = solidOverride || badgeBg;
    if (mode === 'bordered') {
      const b = '3px solid var(--card-border-color, #111111)';
      return { bg: fillBg, fg: badgeFg, border: b, borderHero: '3.5px solid var(--card-border-color, #111111)', padZero: false };
    }
    if (mode === 'soft_tint') {
      const tintBg = (isDarkTheme || isHighlight) ? 'rgba(255,255,255,0.13)' : getSoft();
      const tintFg = customInk || (isHighlight && isDarkTheme ? darkHighlightInk : accentFg);
      const b = (isDarkTheme || isHighlight) ? '1.5px solid rgba(255,255,255,0.20)' : `1.5px solid ${getAccent()}44`;
      return { bg: tintBg, fg: tintFg, border: b, borderHero: b, padZero: false };
    }
    if (mode === 'outline') {
      const fg = customInk || (isHighlight && isDarkTheme ? darkHighlightInk : accentFg);
      return { bg: 'transparent', fg, border: '2.5px solid currentColor', borderHero: '3px solid currentColor', padZero: false };
    }
    if (mode === 'minimal') {
      const fg = customInk || (isHighlight && isDarkTheme ? darkHighlightInk : accentFg);
      return { bg: 'transparent', fg, border: 'none', borderHero: 'none', padZero: true };
    }
    return { bg: fillBg, fg: badgeFg, border: 'none', borderHero: '3.5px solid #111111', padZero: false };
  }

  const CARD_FONT_SCALE = {
    'Bebas Neue Cyrillic': 1.0,
    Caveat: 0.94,
    Pangolin: 0.84,
    'JetBrains Mono': 0.76,
    Manrope: 0.72,
    Bitter: 0.70,
    'Press Start 2P': 0.48,
  };
  function getDisplayMetrics() {
    const displayName = window.DESIGN_SYSTEM?.typography?.display || '';
    const scale = CARD_FONT_SCALE[displayName] ?? 1.0;
    return {
      displayName,
      scale,
      isCondensed: !displayName || displayName === 'Bebas Neue Cyrillic',
      isPixel: displayName === 'Press Start 2P',
      scalePx: (base, minPx = 18) => Math.max(minPx, Math.round(base * scale)),
    };
  }

  function applyCardAlpha(color, opacity) {
    if (opacity === undefined || opacity === null || !Number.isFinite(Number(opacity))) return color;
    const op = Math.max(0, Math.min(1, Number(opacity)));
    if (op >= 0.999) return color;
    return (window.THEME && typeof window.THEME.withAlpha === 'function')
      ? window.THEME.withAlpha(color, op)
      : color;
  }

  function buildCardFill(baseColor, gradTo, gradAngle, opacity) {
    const c1 = applyCardAlpha(baseColor, opacity);
    if (gradTo && String(gradTo).trim()) {
      const deg = Number.isFinite(Number(gradAngle)) ? Number(gradAngle) : 135;
      const c2 = applyCardAlpha(gradTo, opacity);
      return `linear-gradient(${deg}deg, ${c1}, ${c2})`;
    }
    return c1;
  }

  function getScreenKey(bg) {
    return (bg === 'red' || bg === 'alert') ? 'alert' : (bg === 'dark' ? 'dark' : 'paper');
  }

  function getScreenShadowCfg(bg) {
    const key = getScreenKey(bg);
    const scBucket = backgrounds[key] || {};
    const style = scBucket.shadow_style || surface.shadow_style || 'halftone';
    const glowColor = scBucket.shadow_glow_color || surface.shadow_glow_color || getAccent();
    const glowOpacity = scBucket.shadow_glow_opacity != null
      ? Number(scBucket.shadow_glow_opacity)
      : (surface.shadow_glow_opacity != null ? Number(surface.shadow_glow_opacity) : 0.45);
    const softBlur = scBucket.soft_shadow_blur != null
      ? Math.max(2, Math.min(60, Number(scBucket.soft_shadow_blur)))
      : (surface.soft_shadow_blur != null ? Math.max(2, Math.min(60, Number(surface.soft_shadow_blur))) : 20);
    const softOpacity = scBucket.soft_shadow_opacity != null
      ? Math.max(0.04, Math.min(0.8, Number(scBucket.soft_shadow_opacity)))
      : (surface.soft_shadow_opacity != null ? Math.max(0.04, Math.min(0.8, Number(surface.soft_shadow_opacity))) : 0.20);
    return { key, style, glowColor, glowOpacity, softBlur, softOpacity };
  }

  const hasPerScreenBadgeFill = ['paper', 'dark', 'alert'].some((k) =>
    Boolean(backgrounds[k]?.badge_fill || backgrounds[k]?.accent_badge_fill));
  const hasPerScreenBadgeInk = ['paper', 'dark', 'alert'].some((k) =>
    Boolean(backgrounds[k]?.badge_ink || backgrounds[k]?.accent_badge_ink));

  const hasPerScreenArrowColor = ['paper', 'dark', 'alert'].some((k) => Boolean(backgrounds[k]?.arrow_color));
  const hasPerScreenKpiColor = ['paper', 'dark', 'alert'].some((k) => Boolean(backgrounds[k]?.kpi_color));
  const hasPerScreenLetteringColor = ['paper', 'dark', 'alert'].some((k) => Boolean(backgrounds[k]?.lettering_color));
  const hasPerScreenBorderColor = ['paper', 'dark', 'alert'].some((k) => Boolean(backgrounds[k]?.border_color));

  function getScreenBorderColor(bg) {
    const key = getScreenKey(bg);
    const scBucket = backgrounds[key] || {};
    if (scBucket.border_color) return scBucket.border_color;
    if (!hasPerScreenBorderColor && surface.border_color) return surface.border_color;
    if (surface.card_surface === 'glass') {
      if (key === 'dark') return 'rgba(255,255,255,0.22)';
      if (key === 'alert') return 'rgba(255,255,255,0.28)';
      return '#111111';
    }
    return key === 'dark' ? 'rgba(255,255,255,0.22)' : '#111111';
  }

  function getScreenBadgeCfg(bg, isAccent) {
    const key = getScreenKey(bg);
    const scBucket = backgrounds[key] || {};
    const fill = isAccent
      ? (scBucket.accent_badge_fill || (!hasPerScreenBadgeFill ? surface.badge_fill : '') || '')
      : (scBucket.badge_fill || (!hasPerScreenBadgeFill ? surface.badge_fill : '') || '');
    const ink = isAccent
      ? (scBucket.accent_badge_ink || (!hasPerScreenBadgeInk ? surface.badge_ink : '') || '')
      : (scBucket.badge_ink || (!hasPerScreenBadgeInk ? surface.badge_ink : '') || '');
    return { key, fill, ink };
  }

  function applyShadowLayout(shadowEl, w, h, shadowStyle) {
    if (!shadowEl) return;
    if (shadowStyle === 'soft' || shadowStyle === 'glow') {
      shadowEl.style.left = (-w / 2) + 'px';
      shadowEl.style.top = (-h / 2) + 'px';
    } else {
      const baseOff = Number(surface.halftone_offset || 0);
      const off = baseOff > 0 ? baseOff : (shadowStyle === 'hard' ? 14 : 18);
      shadowEl.style.left = (-w / 2 + off) + 'px';
      shadowEl.style.top = (-h / 2 + off) + 'px';
    }
  }

  function buildCodeCardNode(parent, box, card, bg, idx, total, hasCursorClick) {
    const { anchor, card: cardEl, shadow } = C.htCard(parent, box.x, box.y, box.w, box.h, 'card');
    const shCfg = getScreenShadowCfg(bg);
    applyShadowLayout(shadow, box.w, box.h, shCfg.style);
    const isDarkTheme = bg === 'dark';
    const isRedTheme = bg === 'red' || bg === 'alert';
    const isGlass = surface.card_surface === 'glass';
    const hasOpacityOverride = surface.card_opacity !== undefined && surface.card_opacity !== null;
    const cardOpacity = hasOpacityOverride ? Number(surface.card_opacity) : null;
    const isHighlight = !hasCursorClick && (Boolean(card.accent) || (surface.auto_highlight !== false && total >= 2 && idx === total - 1 && !isRedTheme));
    cardEl.dataset.wizTarget = isHighlight ? 'card-accent' : 'card';
    cardEl.dataset.wizBg = isRedTheme ? 'alert' : isDarkTheme ? 'dark' : 'paper';

    // Accent card on a dark scene: yellow fill with black ink instead of red
    const isYellowAccent = isDarkTheme && isHighlight;

    if (isDarkTheme) {
      const darkNormalBg = backgrounds.dark?.card || '#18181b';
      const darkAccentBg = backgrounds.dark?.accent_card || highlight;
      const darkGradTo = backgrounds.dark?.card_grad_to;
      const darkAccentGradTo = backgrounds.dark?.accent_card_grad_to;
      const baseBg = isHighlight
        ? buildCardFill(darkAccentBg, darkAccentGradTo, backgrounds.dark?.accent_card_grad_angle, isGlass ? (cardOpacity ?? 0.85) : cardOpacity)
        : (isGlass
          ? (hasOpacityOverride
            ? buildCardFill(darkNormalBg, darkGradTo, backgrounds.dark?.card_grad_angle, cardOpacity)
            : (darkGradTo
              ? buildCardFill(darkNormalBg, darkGradTo, backgrounds.dark?.card_grad_angle, 0.22)
              : (String(darkNormalBg).startsWith('rgba') ? darkNormalBg : 'rgba(255,255,255,0.075)')))
          : buildCardFill(darkNormalBg, darkGradTo, backgrounds.dark?.card_grad_angle, cardOpacity));
      cardEl.style.background = baseBg;
      cardEl.style.border = isGlass
        ? 'var(--card-border-width, 2px) solid var(--card-border-color, rgba(255,255,255,0.18))'
        : 'var(--card-border-width, 4px) solid var(--card-border-color, #111111)';
      cardEl.style.color = isHighlight
        ? (backgrounds.dark?.accent_card_ink || clickTextColor(darkAccentBg, bg))
        : (backgrounds.dark?.card_ink || '#FFFFFF');
      shadow.classList.add('dark');
    } else if (isRedTheme) {
      const alertNormalBg = backgrounds.alert?.card || '#FFFFFF';
      const alertAccentBg = backgrounds.alert?.accent_card || '#111111';
      const alertGradTo = backgrounds.alert?.card_grad_to;
      const alertAccentGradTo = backgrounds.alert?.accent_card_grad_to;
      const baseBg = isHighlight
        ? buildCardFill(alertAccentBg, alertAccentGradTo, backgrounds.alert?.accent_card_grad_angle, cardOpacity)
        : (isGlass
          ? (hasOpacityOverride
            ? buildCardFill(alertNormalBg, alertGradTo, backgrounds.alert?.card_grad_angle, cardOpacity)
            : (alertGradTo ? buildCardFill(alertNormalBg, alertGradTo, backgrounds.alert?.card_grad_angle, 0.14) : 'rgba(255,255,255,0.14)'))
          : buildCardFill(alertNormalBg, alertGradTo, backgrounds.alert?.card_grad_angle, cardOpacity));
      cardEl.style.background = baseBg;
      cardEl.style.border = isGlass && !isHighlight ? 'var(--card-border-width, 2px) solid var(--card-border-color, rgba(255,255,255,0.28))' : 'var(--card-border-width, 4px) solid var(--card-border-color, #111111)';
      cardEl.style.color = isHighlight
        ? (backgrounds.alert?.accent_card_ink || clickTextColor(alertAccentBg, bg))
        : (backgrounds.alert?.card_ink || (isGlass ? '#FFFFFF' : clickTextColor(alertNormalBg, bg)));
    } else {
      const paperNormalBg = backgrounds.paper?.card || '#FFFFFF';
      const paperAccentBg = backgrounds.paper?.accent_card || backgrounds.dark?.card || '#141416';
      const paperGradTo = backgrounds.paper?.card_grad_to;
      const paperAccentGradTo = backgrounds.paper?.accent_card_grad_to;
      const baseBg = isHighlight
        ? buildCardFill(paperAccentBg, paperAccentGradTo, backgrounds.paper?.accent_card_grad_angle, cardOpacity)
        : (isGlass
          ? (hasOpacityOverride
            ? buildCardFill(paperNormalBg, paperGradTo, backgrounds.paper?.card_grad_angle, cardOpacity)
            : (paperGradTo ? buildCardFill(paperNormalBg, paperGradTo, backgrounds.paper?.card_grad_angle, 0.72) : 'rgba(255,255,255,0.72)'))
          : buildCardFill(paperNormalBg, paperGradTo, backgrounds.paper?.card_grad_angle, cardOpacity));
      cardEl.style.background = baseBg;
      cardEl.style.border = 'var(--card-border-width, 4px) solid var(--card-border-color, #111111)';
      cardEl.style.color = isHighlight
        ? (backgrounds.paper?.accent_card_ink || clickTextColor(paperAccentBg, bg))
        : (backgrounds.paper?.card_ink || clickTextColor(paperNormalBg, bg));
    }

    cardEl.dataset.cardKind = 'code';
    const customCodeBg = resolveExplicitCardBg(card.card_bg);
    if (customCodeBg) {
      cardEl.style.background = customCodeBg;
      cardEl.style.color = isCustomCssColor(card.card_ink) ? String(card.card_ink).trim() : clickTextColor(customCodeBg, bg);
    } else if (isCustomCssColor(card.card_ink)) {
      cardEl.style.color = String(card.card_ink).trim();
    }

    cardEl.style.display = 'flex';
    cardEl.style.flexDirection = 'column';
    cardEl.style.alignItems = 'center';
    cardEl.style.justifyContent = 'center';
    cardEl.style.padding = surface.text_padding == null ? '20px 28px' : surface.text_padding + 'px';
    cardEl.style.textAlign = 'center';

    const txt = (card.text || '').trim().toUpperCase();
    const len = txt.length;
    const isNarrowCol = box.w <= 320;
    const { displayName, scale: fontScale, scalePx } = getDisplayMetrics();
    let fs = 64;
    if (total === 1) fs = len <= 16 ? 96 : len <= 28 ? 76 : 58;
    else if (box.w > 700) fs = len <= 22 ? 78 : len <= 34 ? 58 : 46;
    else if (isNarrowCol) fs = len <= 10 ? 48 : len <= 18 ? 40 : 35;
    else fs = len <= 12 ? 58 : len <= 22 ? 46 : 38;
    const reqTextScale = Number(card.text_scale);
    const cardTextScale = Number.isFinite(reqTextScale) ? clamp(reqTextScale, 0.6, 1.35) : 1;
    const minCardFs = displayName === 'Bebas Neue Cyrillic' ? 35 : 32;
    fs = Math.max(minCardFs, Math.round(scalePx(fs, minCardFs) * cardTextScale));

    const badgeCfg = getScreenBadgeCfg(bg, isHighlight);
    const badgeBg = badgeCfg.fill || (isYellowAccent ? '#111111' : ((isDarkTheme || isHighlight) ? highlight : getAccent()));
    const useAccentGradBadge = !badgeCfg.fill && !isYellowAccent && !isDarkTheme && !isHighlight;
    const autoHighlightInk = clickTextColor(badgeBg, bg);
    const badgeFg = badgeCfg.ink || (badgeCfg.fill ? clickTextColor(badgeCfg.fill, bg) : (isYellowAccent ? '#FFFFFF' : ((isDarkTheme || isHighlight) ? autoHighlightInk : '#FFFFFF')));
    const bStyle = resolveBadgeStyle(badgeBg, badgeFg, isDarkTheme, isHighlight, useAccentGradBadge ? getAccentFill() : badgeBg, badgeCfg.ink);
    const allowBadges = surface.auto_badges !== false;
    const hasExplicitNum = allowBadges && card.num !== undefined && String(card.num).trim() !== '';
    const extraIcons = Array.isArray(card.icons_svg) ? card.icons_svg : [];
    const hasMultiIcons = extraIcons.length > 0;
    const hasIcon = Boolean(card.icon_svg);
    const isBrandIcon = Boolean(card.icon_is_brand);
    const hasCustomFill = Boolean(badgeCfg.fill && ['solid', 'bordered'].includes(surface.badge_style || 'solid'));
    const plainIcon = isYellowAccent && !isBrandIcon && !hasCustomFill;
    const plainInkColor = badgeCfg.ink || backgrounds.dark?.accent_card_ink || clickTextColor(backgrounds.dark?.accent_card || highlight, 'dark');
    const showNumOnly = allowBadges && !hasIcon && !hasMultiIcons && (hasExplicitNum || (total >= 3 && card.num !== ''));

    let badgeHtml = '';
    if (hasMultiIcons) {
      const count = extraIcons.length;
      const itemSz = !txt
        ? (count <= 4 ? (isNarrowCol ? 68 : 94) : (isNarrowCol ? 56 : 74))
        : (count <= 4 ? (isNarrowCol ? 52 : 68) : (isNarrowCol ? 44 : 56));
      const itemsHtml = extraIcons.map((ic) => {
        const brand = Boolean(ic && ic.is_brand);
        const svgStr = (ic && ic.svg) || '';
        if (brand) {
          return `<div style="width:${itemSz}px;height:${itemSz}px;border-radius:var(--badge-radius);background:#FFFFFF;border:2px solid rgba(17,17,22,0.14);display:flex;align-items:center;justify-content:center;padding:${Math.round(itemSz * 0.08)}px;box-sizing:border-box;overflow:hidden;flex:none">${svgStr}</div>`;
        }
        if (plainIcon) {
          return `<div style="width:${itemSz}px;height:${itemSz}px;display:flex;align-items:center;justify-content:center;color:${plainInkColor};padding:${Math.round(itemSz * 0.12)}px;box-sizing:border-box;flex:none">${svgStr}</div>`;
        }
        const pad = bStyle.padZero ? Math.round(itemSz * 0.08) : Math.round(itemSz * 0.2);
        return `<div style="width:${itemSz}px;height:${itemSz}px;border-radius:var(--badge-radius);background:${bStyle.bg};color:${bStyle.fg};border:${bStyle.border};display:flex;align-items:center;justify-content:center;padding:${pad}px;box-sizing:border-box;flex:none">${svgStr}</div>`;
      }).join('');
      badgeHtml = `<div class="card-badge" style="display:flex;flex-wrap:wrap;align-items:center;justify-content:center;gap:${isNarrowCol ? 10 : 14}px;max-width:${box.w - 44}px;margin-bottom:${txt ? 18 : 0}px">${itemsHtml}</div>`;
    } else if (hasIcon && !txt) {
      const heroSz = isNarrowCol ? 96 : (box.w > 700 ? 150 : 128);
      if (isBrandIcon) {
        badgeHtml = `<div class="card-badge" style="width:${heroSz}px;height:${heroSz}px;border-radius:var(--badge-radius);background:#FFFFFF;display:flex;align-items:center;justify-content:center;padding:${Math.round(heroSz * 0.08)}px;border:3px solid rgba(17,17,22,0.14);box-sizing:border-box;overflow:hidden">${card.icon_svg}</div>`;
      } else if (plainIcon) {
        badgeHtml = `<div class="card-badge" style="width:${heroSz}px;height:${heroSz}px;display:flex;align-items:center;justify-content:center;color:${plainInkColor}">${card.icon_svg}</div>`;
      } else {
        const pad = bStyle.padZero ? Math.round(heroSz * 0.1) : Math.round(heroSz * 0.22);
        badgeHtml = `<div class="card-badge" style="width:${heroSz}px;height:${heroSz}px;border-radius:var(--badge-radius);background:${bStyle.bg};color:${bStyle.fg};display:flex;align-items:center;justify-content:center;padding:${pad}px;border:${bStyle.borderHero};box-sizing:border-box">${card.icon_svg}</div>`;
      }
    } else if (hasIcon && hasExplicitNum) {
      const numFs = isNarrowCol ? 34 : 38;
      const icSz = isNarrowCol ? 30 : 34;
      const icWrap = isBrandIcon
        ? `<span style="width:${icSz}px;height:${icSz}px;display:inline-flex;align-items:center;justify-content:center;flex:none;background:#FFFFFF;border-radius:var(--badge-radius);padding:3px;box-sizing:border-box;overflow:hidden">${card.icon_svg}</span>`
        : `<span style="width:${icSz}px;height:${icSz}px;display:inline-flex;align-items:center;justify-content:center;flex:none">${card.icon_svg}</span>`;
      const pillBg = bStyle.padZero ? 'transparent' : bStyle.bg;
      const pillBorder = bStyle.border;
      badgeHtml = `<div class="bebas-bold card-badge" style="display:inline-flex;align-items:center;gap:10px;font-size:${numFs}px;line-height:1;padding:6px 18px 5px;border-radius:var(--badge-radius);background:${pillBg};color:${bStyle.fg};border:${pillBorder};margin-bottom:18px;letter-spacing:2px">${icWrap}<span>${card.num}</span></div>`;
    } else if (hasIcon) {
      const boxSz = isNarrowCol ? 68 : 82;
      if (isBrandIcon) {
        badgeHtml = `<div class="card-badge" style="width:${boxSz}px;height:${boxSz}px;border-radius:var(--badge-radius);background:#FFFFFF;border:2px solid rgba(17,17,22,0.14);display:flex;align-items:center;justify-content:center;padding:${Math.round(boxSz * 0.08)}px;margin-bottom:18px;box-sizing:border-box;overflow:hidden">${card.icon_svg}</div>`;
      } else if (plainIcon) {
        badgeHtml = `<div class="card-badge" style="width:${boxSz}px;height:${boxSz}px;display:flex;align-items:center;justify-content:center;color:${plainInkColor};margin-bottom:18px">${card.icon_svg}</div>`;
      } else {
        const pad = bStyle.padZero ? Math.round(boxSz * 0.08) : Math.round(boxSz * 0.21);
        badgeHtml = `<div class="card-badge" style="width:${boxSz}px;height:${boxSz}px;border-radius:var(--badge-radius);background:${bStyle.bg};color:${bStyle.fg};border:${bStyle.border};display:flex;align-items:center;justify-content:center;padding:${pad}px;margin-bottom:18px;box-sizing:border-box">${card.icon_svg}</div>`;
      }
    } else if (showNumOnly) {
      const nStr = card.num || String(idx + 1).padStart(2, '0');
      const numFs = isNarrowCol ? 34 : 38;
      badgeHtml = `<div class="bebas-bold card-badge" style="font-size:${numFs}px;line-height:1;padding:6px 18px 4px;border-radius:var(--badge-radius);background:${bStyle.bg};color:${bStyle.fg};border:${bStyle.border};margin-bottom:18px;letter-spacing:2px">${nStr}</div>`;
    }

    const kpiScKey = getScreenKey(bg);
    const kpiScBucket = backgrounds[kpiScKey] || {};
    const paperHighlight = backgrounds.paper?.highlight || getAccent();
    const alertHighlight = backgrounds.alert?.highlight || '#FFFFFF';
    const customKpiColor = resolveTokenColor(kpiScBucket.kpi_color || (!hasPerScreenKpiColor ? surface.kpi_color : '') || '');
    const accentWordColor = customKpiColor || (
      isYellowAccent
        ? getAccent()
        : (isDarkTheme && !isHighlight)
          ? highlight
          : isRedTheme
            ? (isHighlight ? alertHighlight : getAccent())
            : paperHighlight
    );
    const baseKpiFs = isNarrowCol ? 38 : 48;
    const kpiFs = fontScale < 1 ? Math.max(32, Math.round(baseKpiFs * Math.max(0.68, fontScale))) : baseKpiFs;
    cardEl.innerHTML = `
      ${badgeHtml}
      ${txt ? `<div class="bebas-bold card-text" style="font-family:var(--display-font),sans-serif;font-size:${fs}px;line-height:1.12;letter-spacing:1.5px;word-break:break-word;white-space:pre-line;">${escapeHtml(txt)}</div>` : ''}
      ${card.kpi ? `<div class="bebas-bold card-kpi" style="font-size:${kpiFs}px;color:${accentWordColor};margin-top:8px;letter-spacing:2px">${escapeHtml(String(card.kpi).toUpperCase())}</div>` : ''}
    `;

    return { kind: 'code', anchor, card: cardEl, shadow, box };
  }

  function getPlatKey() {
    const qPlat = typeof location !== 'undefined' ? new URLSearchParams(location.search).get('platform') : '';
    const dsPlat = window.DESIGN_SYSTEM?.cta?.preview_platform;
    return String(qPlat || window.PLATFORM || dsPlat || 'instagram').toLowerCase();
  }

  function buildPlatformOutro(root, S, sc, plan, activeCaptions) {
    const plat = getPlatKey();
    const ctaCfg = window.DESIGN_SYSTEM?.cta || {};
    const outroContrastInk = (bg) => {
      const lum = colorLuminance(String(bg || '').trim());
      return Number.isFinite(lum) && lum > 0.36 ? '#111116' : '#FFFFFF';
    };
    const cardAlpha = surface.cardOpacity;
    const rawCardBg = ctaCfg.card_bg || '#FFFFFF';
    const ctaCardBg = applyCardAlpha(rawCardBg, cardAlpha);
    const ctaCardInk = outroContrastInk(rawCardBg);
    const ctaBarBg = ctaCfg.bar_bg || '#111116';
    const ctaBarInk = outroContrastInk(ctaBarBg);
    const ctaBtnBg = ctaCfg.button_bg || getAccent();
    const ctaBtnFill = ctaCfg.button_bg || getAccentFill();
    const ctaBtnInk = outroContrastInk(ctaBtnBg);
    const ctaDoneBg = ctaCfg.done_bg || arrowColors.green || getAccent();
    const ctaDoneInk = outroContrastInk(ctaDoneBg);
    const ctaBadgeBg = ctaCfg.badge_bg || highlight;
    const ctaBadgeInk = outroContrastInk(ctaBadgeBg);
    const ctaConfettiEnabled = ctaCfg.confetti !== false;
    const cta = plan.cta || {};
    const igWord = (cta.instagram || 'ГАЙД').toUpperCase();
    const durF = Math.max(45, sc.end - sc.start);

    let clickF = Math.min(durF - 20, Math.max(32, Math.round(durF * 0.55)));
    let endTypingF = Math.min(durF - 24, Math.max(24, Math.round(durF * 0.48)));

    const ctaCaps = Array.isArray(activeCaptions)
      ? activeCaptions.filter((c) => Number(c.f || 0) >= sc.start - 5)
      : [];
    const hitTargets = plat === 'instagram'
      ? ['пришлю', 'отправлю', 'напиши', 'комментариях', 'ссылка', 'шапке', 'профиле', 'переходи']
      : [
          'ссылка', 'шапке', 'профиля', 'нажимай', 'находи', 'бота', 'телеграм', 'забирай',
          'сайте', 'сайт', 'описании', 'закрепе', 'комментариях', 'ватсап', 'переходи', 'подписывайся',
        ];
    let matchedF = null;
    for (const cap of ctaCaps) {
      const toks = (cap.lines || []).join(' ').replace(/\*/g, '').split(/\s+/).filter(Boolean);
      const times = Array.isArray(cap.times) ? cap.times : [];
      for (let wi = 0; wi < toks.length; wi++) {
        const norm = toks[wi].toLowerCase().replace(/[^a-zа-яё0-9]/gi, '');
        if (hitTargets.includes(norm)) {
          const wf = Number(cap.f || 0) + Number(times[wi] ?? wi * 5) - sc.start;
          if (wf >= 18) {
            matchedF = wf;
            break;
          }
        }
      }
      if (matchedF !== null) break;
    }
    if (matchedF !== null) {
      if (plat === 'instagram') {
        endTypingF = Math.min(durF - 24, Math.max(26, matchedF - 4));
        clickF = Math.min(durF - 16, endTypingF + 5);
      } else {
        clickF = Math.min(durF - 16, Math.max(26, matchedF + 4));
        endTypingF = Math.min(clickF - 4, Math.max(20, clickF - 6));
      }
    }

    S.outroElems = [];

    // Subtle central paper highlight matching Explainer Outro
    el(S.cam, 'div', 'layer', '', {
      background: 'radial-gradient(circle at 50% 48%, var(--outro-glow, rgba(253,56,32,0.16)) 0%, transparent 62%)',
      zIndex: 1,
    });

    const effectiveOutroBg = (ctaCfg.bg && !window._forcedPreviewBg) ? ctaCfg.bg : sc.bg;
    const isDarkOrAlertOutro = effectiveOutroBg === 'dark' || effectiveOutroBg === 'red' || effectiveOutroBg === 'alert';
    const confettiFourthCol = isDarkOrAlertOutro ? '#FFFFFF' : ctaBarBg;
    const accentGradCol2 = !ctaCfg.button_bg && window.THEME?.accentGradient?.enabled ? window.THEME.accentGradient.color2 : null;
    const confettiColors = accentGradCol2
      ? [ctaBtnBg, accentGradCol2, ctaBadgeBg, ctaDoneBg, confettiFourthCol]
      : [ctaBtnBg, ctaBadgeBg, ctaDoneBg, confettiFourthCol];
    const confetti = ctaConfettiEnabled
      ? C.confetti(S.cam, 540, hasSpeakerVideo ? 825 : 960, 72, 11, confettiColors, { radial: true })
      : null;
    if (confetti) confetti.a.style.zIndex = 5;

    const hasAnyAvatar = Boolean(
      window.DESIGN_SYSTEM?.previewCharacterUrl
      || window.MOUTH_ENVELOPE
      || window.DESIGN_SYSTEM?.characterDefaults?.skin
      || window.DESIGN_SYSTEM?.characterDefaults?.portrait
    );
    const outroCharEnabled = !hasSpeakerVideo && hasAnyAvatar && window.CHAR_CONFIG?.enabled !== false && window.DESIGN_SYSTEM?.characterDefaults?.enabled !== false;
    if (outroCharEnabled) {
      const avatarRingCol = (effectiveOutroBg === 'red' || effectiveOutroBg === 'alert') ? '#FFFFFF' : ctaBtnBg;
      // Centered circular speaker avatar with dashed accent ring (matches 2nd format Outro)
      const avWrap = el(S.cam, 'div', 'abs outro-avatar-wrap', '', {
        left: '438px',
        top: '530px',
        width: '204px',
        height: '204px',
        padding: '7px',
        borderRadius: '50%',
        border: `4.5px dashed ${avatarRingCol}`,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 12,
        transformOrigin: 'center center',
      });
      avWrap.dataset.wizTarget = 'character';
      const avCircle = el(avWrap, 'div', '', '', {
        width: '100%',
        height: '100%',
        borderRadius: '50%',
        overflow: 'hidden',
        background: getSoft(),
        boxShadow: '0 0 0 4.5px #FFFFFF, 0 6px 21px rgba(0,0,0,0.18)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      });
      const avImg = el(avCircle, 'img', '', '', {
        width: '100%',
        height: '100%',
        objectFit: 'cover',
        objectPosition: '50% 0%',
        transform: 'translate(2.5%, 4%) scale(1.42)',
        transformOrigin: '50% 0%',
        display: 'block',
      });
      avImg.src = window.DESIGN_SYSTEM?.previewCharacterUrl || 'assets/avatar/avatar_mouth_0.png';
      S.outroAvatarWrap = avWrap;
      S.outroAvatarImg = avImg;
    } else {
      S.outroAvatarWrap = null;
      S.outroAvatarImg = null;
    }

    const cleanBrandTarget = (val) => {
      const s = String(val || '').trim().replace(/^https?:\/\//i, '');
      const low = s.replace(/\/+$/, '').toLowerCase();
      if (!low || low === 't.me/your_bot' || low === '@your_bot' || low === 'your_bot' || low === 't.me/ваш_бот' || low === '@ваш_бот' || low === 'ваш_бот') {
        return '';
      }
      return s;
    };
    const brandUrlForProfile = (
      cleanBrandTarget(window.DESIGN_SYSTEM?.brand?.telegram_url)
      || cleanBrandTarget(window.DESIGN_SYSTEM?.brand?.telegram_bot)
    );
    const rawCardR = Number(window.DESIGN_SYSTEM?.cardDefaults?.radius ?? 26);
    const ctaCardR = rawCardR <= 0 ? 0 : rawCardR;
    const ctaDoneR = rawCardR <= 0 ? 0 : rawCardR;
    const ctaInnerR = rawCardR <= 0 ? 0 : Math.max(3, Math.round(rawCardR * 0.58));

    // Unified macOS CTA box: Instagram keyword, custom link, or profile destination
    const isIg = plat === 'instagram';
    const brandUrl = brandUrlForProfile;
    const ctaVoiceBlob = [
      cta[`${plat}_voice`],
      cta.voice_other,
      ...(Array.isArray(activeCaptions)
        ? activeCaptions
            .filter((c) => Number(c.f || 0) >= sc.start - 15)
            .map((c) => (c.lines || []).join(' ').replace(/\*/g, ''))
        : []),
    ].filter(Boolean).join(' ').toLowerCase();
    const explicitOtherTarget = String(cta[plat] || cta.other || cta.youtube || cta.tiktok || '').trim();
    const looksLikeTgStr = (val) => {
      const u = String(val || '').trim();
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
    const otherContext = !isIg && !isOtherTg
      ? (/(?:описан|закреп)/i.test(ctaVoiceBlob)
          ? 'desc'
          : (/(?:коммент)/i.test(ctaVoiceBlob) ? 'comments' : 'link'))
      : 'tg';

    let typedWord = '';
    if (isIg) {
      typedWord = String(cta.instagram || (igUsesComments ? igWord : (brandUrl || 'ССЫЛКА В ШАПКЕ'))).trim().toUpperCase();
    } else {
      const defaultOtherWord = otherContext === 'desc'
        ? 'В ОПИСАНИИ'
        : (otherContext === 'comments' ? 'В КОММЕНТАРИЯХ' : 'ССЫЛКА В ШАПКЕ');
      const canUseBrandUrl = Boolean(brandUrl) && (otherContext === 'tg' || (otherContext === 'link' && !looksLikeTgStr(brandUrl)));
      typedWord = String(explicitOtherTarget || (canUseBrandUrl ? brandUrl : '') || defaultOtherWord).trim().toUpperCase();
    }

    let barTitle = 'ССЫЛКА В ПРОФИЛЕ';
    let promptTitle = 'ССЫЛКА В ШАПКЕ ПРОФИЛЯ';
    let btnDefaultText = 'ПЕРЕЙТИ';
    let doneLeftHtml = 'ЗАБИРАЙ МАТЕРИАЛЫ<br/>ПО ССЫЛКЕ В ШАПКЕ';
    if (isIg) {
      if (igUsesComments) {
        barTitle = 'КОММЕНТАРИИ';
        promptTitle = 'НАПИШИ В КОММЕНТАРИЯХ СЛОВО';
        btnDefaultText = 'ОТПРАВИТЬ';
        doneLeftHtml = 'МАТЕРИАЛЫ<br/>ОТПРАВЛЕНЫ В ДИРЕКТ';
      } else {
        promptTitle = mentionsTgVoice ? 'ПЕРЕХОДИ В ТЕЛЕГРАМ' : 'ССЫЛКА В ШАПКЕ ПРОФИЛЯ';
        doneLeftHtml = mentionsTgVoice ? 'ПЕРЕХОДИ В ТЕЛЕГРАМ<br/>ПО ССЫЛКЕ В ШАПКЕ' : 'ЗАБИРАЙ МАТЕРИАЛЫ<br/>ПО ССЫЛКЕ В ШАПКЕ';
      }
    } else if (cta.other_done) {
      doneLeftHtml = String(cta.other_done);
    } else if (otherContext === 'tg') {
      doneLeftHtml = 'ПЕРЕХОДИ В ТЕЛЕГРАМ<br/>ПО ССЫЛКЕ В ШАПКЕ';
    } else if (otherContext === 'desc') {
      barTitle = 'ОПИСАНИЕ ПОД ВИДЕО';
      promptTitle = 'ССЫЛКА В ОПИСАНИИ';
      doneLeftHtml = 'ЗАБИРАЙ МАТЕРИАЛЫ<br/>В ОПИСАНИИ ПОД ВИДЕО';
    } else if (otherContext === 'comments') {
      barTitle = 'КОММЕНТАРИИ';
      promptTitle = 'ПИШИ В КОММЕНТАРИЯХ';
      doneLeftHtml = 'ЗАБИРАЙ МАТЕРИАЛЫ<br/>В КОММЕНТАРИЯХ';
    }
    const btnDoneText = 'ГОТОВО';
    const { isCondensed, isPixel, scalePx } = getDisplayMetrics();
    const titleLs = (bebasLs, otherLs = 0.6) => (isCondensed ? bebasLs : (isPixel ? Math.min(otherLs, 0.3) : otherLs));
    const barFs = scalePx(isPixel ? 38 : 32, isPixel ? 18 : 32);
    const promptFs = scalePx(50, isPixel ? 23 : 32);
    const baseInputFs = typedWord.length > 14 ? 44 : typedWord.length > 10 ? 52 : 66;
    const inputFs = scalePx(baseInputFs, isPixel ? 21 : 32);
    const inputLs = titleLs(typedWord.length > 14 ? 2 : typedWord.length > 10 ? 2.8 : 4.5, 0.8);
    const ctaBtnFs = scalePx(42, isPixel ? 20 : 32);
    const doneLeftFs = scalePx(42, isPixel ? 18 : 32);
    const doneBadgeFs = scalePx(typedWord.length > 14 ? 28 : 35, isPixel ? 16 : (typedWord.length > 14 ? 28 : 32));

    const outroCardY = Number(sc.card_y || (hasSpeakerVideo ? 810 : 955));
    const outroDoneY = outroCardY + (hasSpeakerVideo ? 292 : 300);
    const pillBg = ctaCardInk === '#FFFFFF' ? 'rgba(255,255,255,0.12)' : 'var(--paper-2)';
    const pillBorder = ctaCardInk === '#FFFFFF' ? '4px solid rgba(255,255,255,0.3)' : '4.5px solid #111116';
    const { anchor: cardA, card } = C.htCard(S.cam, 540, outroCardY, 840, 390, 'card');
    cardA.style.zIndex = 12;
    card.dataset.wizTarget = 'cta-card';
    card.style.background = ctaCardBg;
    card.style.borderRadius = `${ctaCardR}px`;
    card.style.padding = '0';
    card.style.overflow = 'hidden';
    card.style.display = 'flex';
    card.style.flexDirection = 'column';
    card.innerHTML = `
      <div data-wiz-target="cta-bar" style="height:62px;background:${ctaBarBg};padding:0 28px;display:flex;align-items:center;justify-content:space-between;flex-shrink:0">
        <div style="display:flex;gap:10px;align-items:center">
          <span style="width:15px;height:15px;border-radius:50%;background:#FF5F57"></span>
          <span style="width:15px;height:15px;border-radius:50%;background:#FEBC2E"></span>
          <span style="width:15px;height:15px;border-radius:50%;background:#28C840"></span>
        </div>
        <div class="bebas-bold" style="font-size:${barFs}px;color:${ctaBarInk};letter-spacing:${titleLs(2.6, 0.8)}px;line-height:1">${barTitle}</div>
        <div style="width:65px"></div>
      </div>
      <div style="flex:1;padding:0 34px;display:flex;flex-direction:column;justify-content:center">
        <div class="bebas-bold" style="font-size:${promptFs}px;letter-spacing:${titleLs(2.4, 0.4)}px;color:${ctaCardInk};text-align:center;margin-bottom:${isPixel ? 16 : 20}px;line-height:${isPixel ? 1.24 : 1.04}">${promptTitle}</div>
        <div style="height:114px;border-radius:var(--card-radius);background:${pillBg};border:${pillBorder};display:flex;align-items:center;padding:0 15px 0 26px;gap:18px">
          <div class="bebas-bold" data-wiz-target="cta-input-wrap" style="flex:1;min-width:0;font-size:${inputFs}px;letter-spacing:${inputLs}px;color:${ctaCardInk};line-height:1;padding-top:4px;white-space:nowrap;overflow:hidden"><span class="ig-typed"></span><span class="ig-caret" style="color:${ctaBtnBg}">|</span></div>
          <div class="cta-btn bebas-bold" data-wiz-target="cta-button" style="position:relative;padding:15px 30px 12px;border-radius:var(--badge-radius);background:${ctaBtnFill};border:4px solid #111116;color:${ctaBtnInk};font-size:${ctaBtnFs}px;letter-spacing:${titleLs(2.6, 0.6)}px;line-height:1;flex-shrink:0">
            <span class="cta-btn-label">${btnDefaultText}</span>
            <div class="cta-btn-ripple" style="position:absolute;inset:0;border-radius:var(--badge-radius);border:4px solid ${ctaBtnBg};opacity:0;pointer-events:none"></div>
          </div>
        </div>
      </div>
    `;

    const { anchor: doneA, card: doneCard } = C.htCard(S.cam, 540, outroDoneY, 840, 148, 'card');
    doneA.style.zIndex = 12;
    doneCard.dataset.wizTarget = 'cta-done';
    doneCard.style.background = ctaDoneBg;
    doneCard.style.borderRadius = `${ctaDoneR}px`;
    doneCard.style.padding = '16px 28px';
    doneCard.style.display = 'flex';
    doneCard.style.alignItems = 'center';
    doneCard.style.justifyContent = 'space-between';
    doneCard.style.gap = '18px';
    doneCard.innerHTML = `
      <div style="display:flex;align-items:center;gap:18px;min-width:0;flex:1">
        <div style="width:56px;height:56px;border-radius:${ctaInnerR}px;background:#FFFFFF;border:4px solid #111116;display:grid;place-items:center;flex-shrink:0">
          <svg width="30" height="30" viewBox="0 0 24 24" fill="none" stroke="#111116" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">
            <polyline points="20 6 9 17 4 12" />
          </svg>
        </div>
        <div class="bebas-bold cta-done-text" data-wiz-target="cta-done-text" style="flex:1;min-width:0;font-size:${doneLeftFs}px;letter-spacing:${titleLs(2.0, 0.35)}px;line-height:${isPixel ? 1.28 : 1.16};padding:3px 0;color:${ctaDoneInk};white-space:nowrap">
          ${doneLeftHtml}
        </div>
      </div>
      <div class="bebas-bold" data-wiz-target="cta-badge" style="padding:8px 22px 6px;border-radius:var(--badge-radius);background:${ctaBadgeBg};border:4px solid #111116;font-size:${doneBadgeFs}px;color:${ctaBadgeInk};letter-spacing:${titleLs(2.0, 0.6)}px;flex-shrink:0;max-width:${typedWord.length > 14 ? 360 : 300}px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;line-height:1.12">${typedWord}</div>
    `;
    const fitOutroDoneRow = () => {
      if (!doneCard.clientWidth) return false;
      const inputWrapEl = card.querySelector('[data-wiz-target="cta-input-wrap"]');
      const typedProbeEl = card.querySelector('.ig-typed');
      if (inputWrapEl && typedProbeEl && inputWrapEl.clientWidth > 0) {
        const prevTyped = typedProbeEl.textContent;
        typedProbeEl.textContent = typedWord;
        let iFs = inputFs;
        let iLs = inputLs;
        const iMinFs = isPixel ? 14 : 18;
        const iMinLs = isCondensed ? 0.5 : 0.2;
        inputWrapEl.style.fontSize = `${iFs}px`;
        inputWrapEl.style.letterSpacing = `${iLs}px`;
        while (inputWrapEl.scrollWidth > inputWrapEl.clientWidth + 2 && iFs > iMinFs) {
          if (iLs > iMinLs + 0.25) {
            iLs = Math.max(iMinLs, +(iLs - 0.35).toFixed(2));
            inputWrapEl.style.letterSpacing = `${iLs}px`;
          } else {
            iFs -= 1;
            inputWrapEl.style.fontSize = `${iFs}px`;
          }
        }
        typedProbeEl.textContent = prevTyped;
      }
      const doneLeftEl = doneCard.querySelector('[data-wiz-target="cta-done-text"]');
      const doneBadgeEl = doneCard.querySelector('[data-wiz-target="cta-badge"]');
      if (doneBadgeEl) {
        let bFs = doneBadgeFs;
        let bLs = titleLs(2.0, 0.6);
        const bMin = isPixel ? 11 : 12;
        const bMinLs = isCondensed ? 0.4 : 0.2;
        doneBadgeEl.style.fontSize = `${bFs}px`;
        doneBadgeEl.style.letterSpacing = `${bLs}px`;
        while (doneBadgeEl.scrollWidth > doneBadgeEl.clientWidth + 2 && bFs > bMin) {
          if (bLs > bMinLs + 0.25) {
            bLs = Math.max(bMinLs, +(bLs - 0.35).toFixed(2));
            doneBadgeEl.style.letterSpacing = `${bLs}px`;
          } else {
            bFs -= 1;
            doneBadgeEl.style.fontSize = `${bFs}px`;
          }
        }
      }
      if (doneLeftEl) {
        let lFs = doneLeftFs;
        const lMin = isPixel ? 18 : 26;
        const maxCardH = Math.max(40, doneCard.clientHeight - 36);
        doneLeftEl.style.fontSize = `${lFs}px`;
        while (
          (doneLeftEl.scrollWidth > doneLeftEl.clientWidth + 2
            || doneLeftEl.scrollHeight > doneLeftEl.clientHeight + 2
            || doneLeftEl.scrollHeight > maxCardH)
          && lFs > lMin
        ) {
          lFs -= 1;
          doneLeftEl.style.fontSize = `${lFs}px`;
        }
      }
      return true;
    };
    S.fitOutroDoneRow = fitOutroDoneRow;
    S.doneFitted = fitOutroDoneRow();
    if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        S.doneFitted = false;
        if (doneCard.clientWidth) S.doneFitted = fitOutroDoneRow();
      });
    }

    S.outroCard = cardA;
    S.doneCard = doneA;
    S.doneAlwaysVisible = false;
    S.igWord = typedWord;
    S.btnDefaultText = btnDefaultText;
    S.btnDoneText = btnDoneText;
    S.endTypingF = endTypingF;
    S.ctaBtnDefaultBg = ctaBtnFill;
    S.ctaBtnDefaultInk = ctaBtnInk;
    S.ctaBtnDoneBg = ctaDoneBg;
    S.ctaBtnDoneInk = ctaDoneInk;
    S.igTypedEl = card.querySelector('.ig-typed');
    S.igCaretEl = card.querySelector('.ig-caret');
    S.ctaBtn = card.querySelector('.cta-btn');
    S.ctaBtnLabel = card.querySelector('.cta-btn-label');
    S.ctaBtnRipple = card.querySelector('.cta-btn-ripple');
    S.cursor = C.cursor(S.cam);
    S.cursor.a.style.zIndex = 60;
    S.confetti = confetti;
    S.clickF = clickF;
    S.clickX = 835;
    S.clickY = outroCardY + 66;
    S.isIgOutro = true;
    sfx(sc.start + clickF, 'click', 1.0);
    sfx(sc.start + clickF + 2, 'ding', 0.9);
    sfx(sc.start + clickF + 4, 'confetti', 1.1);
  }

  function buildInlineCharacter(stage, charCfg, envData, platCta, outroStart) {
    if (hasSpeakerVideo || window.DESIGN_SYSTEM?.characterDefaults?.enabled === false) return;
    const previewUrl = window.DESIGN_SYSTEM?.previewCharacterUrl;
    const hideAtF = Number.isFinite(outroStart) ? outroStart : 999999;
    if ((!charCfg || charCfg.enabled === false) && !previewUrl) return;
    if ((!envData || !Array.isArray(envData.mouth)) && previewUrl && charCfg?.enabled !== false) {
      const wrap = el(stage, 'div', 'abs char-overlay', '', {
        zIndex: 70, pointerEvents: 'none', right: '24px', bottom: '-20px',
        width: '540px', height: '610px', display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
      });
      wrap.dataset.wizTarget = 'character';
      const img = el(wrap, 'img', '', '', { display: 'block', maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' });
      img.src = previewUrl;
      E.global((f) => {
        wrap.style.opacity = f >= hideAtF ? 0 : 1;
      });
      return;
    }
    if (!charCfg || charCfg.enabled === false || !envData || !Array.isArray(envData.mouth)) return;
    const mode = charCfg.mode || (charCfg.character && charCfg.character.mode) || 'corner';
    const sched = (charCfg.schedule && charCfg.schedule.length) ? charCfg.schedule : [[0, '1']];
    const levels = Number(charCfg.levels || 9);

    const wrap = el(stage, 'div', 'abs char-overlay', '', { zIndex: 70, pointerEvents: 'none' });
    wrap.dataset.wizTarget = 'character';
    const img = el(wrap, 'img', '', '', { display: 'block' });

    // Preload used character sprites so mouth transitions never stall frame capture
    if (E.preload) {
      const usedPoses = Array.from(new Set(sched.map(([, p]) => String(p))));
      for (const pid of usedPoses) {
        for (let lv = 0; lv < levels; lv++) {
          const url = charCfg.studio_portrait ? `assets/avatar/avatar_mouth_${lv}.png` : `char/sprites/pose${pid}_mouth_${lv}.png`;
          E.preload(url);
        }
      }
      if (Array.isArray(envData.shapes)) {
        const uniqShapes = Array.from(new Set(envData.shapes.filter(Boolean)));
        for (const pid of usedPoses) {
          const pk = charCfg.studio_portrait ? '1' : String(pid);
          if (charCfg.calibrated_poses?.includes(pk)) {
            for (const sh of uniqShapes) {
              E.preload(charCfg.studio_portrait ? `assets/avatar/avatar_${sh}.png` : `char/sprites/pose${pid}_${sh}.png`);
            }
          }
        }
      }
    }

    if (mode === 'badge') {
      Object.assign(wrap.style, {
        right: '54px', bottom: '150px', width: '280px', height: '280px',
        borderRadius: '50%', overflow: 'hidden', background: getSoft(),
        border: `6px solid ${getAccent()}`,
        boxShadow: '0 18px 42px rgba(0,0,0,0.28)',
      });
      Object.assign(img.style, { width: '100%', height: '100%', objectFit: 'cover' });
    } else {
      Object.assign(wrap.style, {
        right: '24px', bottom: '-20px', width: '540px', height: '610px',
        display: 'flex', alignItems: 'flex-end', justifyContent: 'center',
        transformOrigin: 'center bottom',
      });
      Object.assign(img.style, { maxWidth: '100%', maxHeight: '100%', objectFit: 'contain' });
    }

    E.global((f) => {
      if (f >= hideAtF) {
        wrap.style.opacity = 0;
        return;
      }
      wrap.style.opacity = 1;
      const t = f / E.FPS;
      let st = sched[0][0], pid = sched[0][1];
      for (const [s, p] of sched) {
        if (s <= t) { st = s; pid = p; }
      }
      let mVal = envData.mouth[Math.min(f, envData.mouth.length - 1)] || 0;
      if (platCta && Array.isArray(platCta.mouth_tail) && platCta.mouth_tail.length && f >= platCta.voice_start_frame) {
        const ti = Math.min(f - platCta.voice_start_frame, platCta.mouth_tail.length - 1);
        mVal = platCta.mouth_tail[Math.max(0, ti)] || 0;
      }
      const lvl = Math.min(levels - 1, Math.max(0, Math.round(mVal * (levels - 1))));
      const useTail = platCta?.mouth_tail?.length && f >= platCta.voice_start_frame;
      const poseKey = charCfg.studio_portrait ? '1' : String(pid);
      const shape = !useTail && charCfg.calibrated_poses?.includes(poseKey) && envData.shapes?.[f];
      const mouth = shape || `mouth_${lvl}`;
      const nextSrc = charCfg.studio_portrait ? `assets/avatar/avatar_${mouth}.png` : `char/sprites/pose${pid}_${mouth}.png`;
      if (img.dataset.src !== nextSrc) {
        img.dataset.src = nextSrc;
        img.src = nextSrc;
      }
      let popScale = 1.0;
      let riseY = 0;
      if (st > 0 && t - st < 0.32) {
        const p = spring((t - st) * E.FPS, SPR.pop);
        popScale = 0.94 + 0.06 * p;
        // Энергичный вход снизу вверх: персонаж выныривает снизу вверх, нижний срез всегда скрыт за экраном
        riseY = (1 - p) * 36;
      }
      const bobY = Math.sin(t * 2.4) * 6 + Math.sin(t * 4.9) * 2;
      const swayX = Math.sin(t * 1.6) * 4;
      const rot = Math.sin(t * 1.8) * 1.1;
      tf(wrap, { x: swayX, y: bobY + riseY, r: rot, s: popScale });
    });
  }

  const plan = window.SCENE_PLAN;
  const platKey = getPlatKey();
  const platCta = (window.PLATFORM_CTA && window.PLATFORM_CTA[platKey]) || null;
  const ctaDesignBg = window.DESIGN_SYSTEM?.cta?.bg;
  let screens = (plan.screens || []).map((sc) => ({ ...sc }));
  if (platCta?.disable_outro) {
    screens = screens.filter((sc) => !(sc.cta_platform_outro || sc.id === 'cta' || sc.scene === 'Outro'));
    if (screens.length && platCta.duration_frames) {
      screens[screens.length - 1].end = Number(platCta.duration_frames);
    }
  } else if (platCta?.append_outro && screens.length) {
    const startF = Number(platCta.outro_start_frame || screens[screens.length - 1].end || 0);
    const endF = Math.max(startF + 45, Number(platCta.duration_frames || startF));
    screens[screens.length - 1].end = startF;
    screens.push({
      id: 'cta',
      label: `${String(screens.length + 1).padStart(2, '0')} · финал`,
      start: startF,
      end: endF,
      bg: ctaDesignBg || 'paper',
      layout: 'cta',
      cards: [{ type: 'code', text: '' }],
      overlays: [],
      lettering: null,
      cta_platform_outro: true,
    });
  }
  screens = screens.map((sc) => {
    const next = { ...sc };
    if (next.cta_platform_outro && ctaDesignBg && !window._forcedPreviewBg) {
      next.bg = ctaDesignBg;
    }
    return next;
  });
  if (platCta && !platCta.disable_outro && !platCta.append_outro && screens.length) {
    const lastSc = screens[screens.length - 1];
    if (lastSc.cta_platform_outro || lastSc.id === 'cta' || lastSc.scene === 'Outro') {
      lastSc.end = Math.max(lastSc.end || 0, platCta.duration_frames || 0);
    }
  }
  const totalDur = (platCta && platCta.duration_frames) || plan.duration_frames || Math.max(...screens.map(s => s.end || 0), 300);
  const rawCaptions = (platCta && Array.isArray(platCta.captions) && platCta.captions.length) ? platCta.captions : (plan.captions || []);
  const activeCaptions = rawCaptions.map((cap) => {
    const c = { ...cap };
    const mid = ((c.f || 0) + (c.end || c.f || 0)) / 2;
    const sc = screens.find((s) => mid >= s.start && mid < s.end);
    if (sc && !window._forcedPreviewBg) {
      c.dark = sc.bg === 'dark';
      c.red = sc.bg === 'red' || sc.bg === 'alert';
    }
    return c;
  });

  const hasChar = !(window.CHAR_CONFIG && window.CHAR_CONFIG.enabled === false);

  function getCardSurface(card, idx, total, bg) {
    if (!card) return 'white';
    const customBg = resolveExplicitCardBg(card.card_bg);
    if (customBg && isCustomCssColor(customBg)) {
      const lum = colorLuminance(customBg);
      if (Number.isFinite(lum)) return lum < 0.32 ? 'dark' : 'white';
    }
    if (isVisualCard(card)) {
      const req = String(card.card_bg || '').toLowerCase();
      const eb = String(card.edge_bg || '').toUpperCase();
      if (req === 'dark' || eb === '#121214' || eb === '#18181B' || eb === '#111116') return 'dark';
      if (req === 'red' || req === 'alert' || eb === '#FB2C16' || eb === getAccent().toUpperCase()) return 'red';
      return 'white';
    }
    if (card.type === 'video') return card.card_bg === 'white' ? 'white' : 'dark';
    const isRedTheme = bg === 'red' || bg === 'alert';
    const isHighlight = Boolean(card.accent) || (total >= 2 && idx === total - 1 && !isRedTheme);
    if (bg === 'dark') return isHighlight ? 'red' : 'dark';
    return isHighlight ? 'dark' : 'white';
  }

  function resolveArrowColor(tone, sceneBg) {
    if (tone === 'accent' || arrowColors[tone] === '{accent}') return getAccent();
    if (tone === 'dark') return arrowColors.dark || '#111116';
    if (tone === 'white') return arrowColors.white || '#FFFFFF';
    if (arrowColors[tone]) return arrowColors[tone];
    if (sceneBg === 'dark') return backgrounds.dark?.ink || getAccent();
    if (sceneBg === 'red' || sceneBg === 'alert') return backgrounds.alert?.ink || getAccent();
    return getAccent();
  }

  function colorLuminance(color) {
    if (!/^#[\da-f]{6}$/i.test(color)) return NaN;
    const [red, green, blue] = color.slice(1).match(/.{2}/g).map((channel) => {
      const value = parseInt(channel, 16) / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  }

  function clickTextColor(bg, sceneBg) {
    const lightInk = '#FFFFFF';
    const darkInk = '#111111';
    const background = colorLuminance(bg) + 0.05;
    const contrast = (ink) => {
      const foreground = colorLuminance(ink) + 0.05;
      return Math.max(background, foreground) / Math.min(background, foreground);
    };
    return contrast(darkInk) > contrast(lightInk) ? darkInk : lightInk;
  }

  function buildOverlays(parent, sc, boxes) {
    if (surface.overlays === false) return [];
    const raw = (Array.isArray(sc.overlays) ? sc.overlays : []).filter((ov) => ov && ov.type !== 'cursor_click' && !ov.hidden).slice(0, 3);
    const cards = sc.cards || [];
    return raw.map((ov, oi) => {
      if (ov.type === 'arrow' || ov.type === 'connector' || ov.type === 'arrow_pointer') {
        const isPointer = ov.type === 'arrow_pointer' || (ov.target !== undefined && ov.from === undefined);
        const at = Number(ov.at ?? 22 + oi * 18);
        const ovScKey = getScreenKey(sc.bg);
        const ovScBucket = backgrounds[ovScKey] || {};
        const customArrowColor = resolveTokenColor(ovScBucket.arrow_color || (!hasPerScreenArrowColor ? arrowDefaults.color : '') || '');
        const color = customArrowColor || resolveArrowColor(ov.tone, sc.bg);

        let x1 = 0, y1 = 0, x2 = 0, y2 = 0, cx = 0, cy = 0;
        let labelX = 0, labelY = 0;
        const pos = ov.pos || (oi % 2 === 0 ? 'tr' : 'tl');

        if (isPointer) {
          const tIdx = Math.max(0, Math.min(boxes.length - 1, Number(ov.target ?? 0)));
          const b = boxes[tIdx] || { x: 512, y: 865, w: 440, h: 350 };
          if (pos === 'tr') {
            x1 = b.x + b.w * 0.40 + 60; y1 = b.y - b.h * 0.40 - 70;
            x2 = b.x + b.w * 0.30; y2 = b.y - b.h * 0.35;
            cx = x1 - 15; cy = y2 - 45;
            labelX = x1 + 20; labelY = y1 - 25;
          } else if (pos === 'tl') {
            x1 = b.x - b.w * 0.40 - 60; y1 = b.y - b.h * 0.40 - 70;
            x2 = b.x - b.w * 0.30; y2 = b.y - b.h * 0.35;
            cx = x1 + 15; cy = y2 - 45;
            labelX = x1 - 20; labelY = y1 - 25;
          } else if (pos === 'br') {
            x1 = b.x + b.w * 0.40 + 60; y1 = b.y + b.h * 0.40 + 70;
            x2 = b.x + b.w * 0.30; y2 = b.y + b.h * 0.35;
            cx = x1 - 15; cy = y2 + 45;
            labelX = x1 + 20; labelY = y1 + 25;
          } else {
            x1 = b.x - b.w * 0.40 - 60; y1 = b.y + b.h * 0.40 + 70;
            x2 = b.x - b.w * 0.30; y2 = b.y + b.h * 0.35;
            cx = x1 + 15; cy = y2 + 45;
            labelX = x1 - 20; labelY = y1 + 25;
          }
        } else {
          const fIdx = Math.max(0, Math.min(boxes.length - 1, Number(ov.from ?? 0)));
          const tIdx = Math.max(0, Math.min(boxes.length - 1, Number(ov.to ?? 1)));
          const b1 = boxes[fIdx] || { x: 300, y: 700, w: 350, h: 250 };
          const b2 = boxes[tIdx] || { x: 700, y: 700, w: 350, h: 250 };
          const dx = b2.x - b1.x;
          const dy = b2.y - b1.y;
          const dist = Math.hypot(dx, dy) || 1;

          if (Math.abs(dy) < 60) {
            const sgn = Math.sign(dx) || 1;
            x1 = b1.x + sgn * (b1.w * 0.18);
            y1 = b1.y - b1.h * 0.15;
            x2 = b2.x - sgn * (b2.w * 0.18);
            y2 = b2.y - b2.h * 0.15;
            cx = (x1 + x2) / 2;
            cy = Math.min(y1, y2) - 65;
          } else if (Math.abs(dx) < 60) {
            const sgn = Math.sign(dy) || 1;
            x1 = b1.x + b1.w * 0.36;
            y1 = b1.y + sgn * (b1.h * 0.18);
            x2 = b2.x + b2.w * 0.36;
            y2 = b2.y - sgn * (b2.h * 0.18);
            cx = x1 + 80;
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
          labelX = cx + 15;
          labelY = cy - 24;
        }

        const angle = Math.atan2(y2 - cy, x2 - cx);
        const headLen = 22;
        const spread = 0.52;
        const wx1 = x2 - headLen * Math.cos(angle - spread);
        const wy1 = y2 - headLen * Math.sin(angle - spread);
        const wx2 = x2 - headLen * Math.cos(angle + spread);
        const wy2 = y2 - headLen * Math.sin(angle + spread);

        const svgD = `M ${Math.round(x1)} ${Math.round(y1)} Q ${Math.round(cx)} ${Math.round(cy)} ${Math.round(x2)} ${Math.round(y2)} M ${Math.round(wx1)} ${Math.round(wy1)} L ${Math.round(x2)} ${Math.round(y2)} L ${Math.round(wx2)} ${Math.round(wy2)}`;

        const anchor = el(parent, 'div', 'abs arrow-overlay', '', {
          left: '0px', top: '0px', width: '1080px', height: '1920px',
          pointerEvents: 'none', zIndex: 60,
        });

        const svg = E.svg(anchor, `<path d="${svgD}" fill="none" stroke="${color}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round" style="filter: drop-shadow(0 4px 10px rgba(0,0,0,0.40))"/><path d="${svgD}" fill="none" stroke="transparent" stroke-width="34" stroke-linecap="round" stroke-linejoin="round" data-wiz-target="arrow"/>`, {
          width: 1080, height: 1920, viewBox: '0 0 1080 1920',
          style: 'position:absolute;left:0;top:0;overflow:visible;',
        });
        svg.dataset.wizArrowSvg = '1';
        const path = svg.querySelector('path');
        if (path) {
          const L = path.getTotalLength();
          path.style.strokeDasharray = `${L} ${L}`;
          path.style.strokeDashoffset = `${L}`;
        }

        let labelEl = null;
        if (ov.text) {
          const rot = isPointer ? (pos === 'tr' || pos === 'br' ? 6 : -6) : -4;
          labelEl = el(anchor, 'div', 'arrow-label hand-lettering', String(ov.text), {
            position: 'absolute',
            left: `${Math.round(labelX)}px`,
            top: `${Math.round(labelY)}px`,
            transform: `translate(-50%, -50%) rotate(${rot}deg)`,
            fontFamily: "'Caveat', 'Hand', cursive",
            fontSize: '44px',
            fontWeight: '700',
            lineHeight: '1',
            color: color,
            whiteSpace: 'nowrap',
            textShadow: '0 2px 8px rgba(0,0,0,0.5)',
            opacity: '0',
          });
        }

        sfx(sc.start + at + 1, 'whoosh', 0.65);
        return { kind: 'arrow', at, anchor, path, label: labelEl };
      }

      const idx = Math.max(0, Math.min(boxes.length - 1, Number(ov.target ?? 0)));
      const b = boxes[idx] || { x: 512, y: 865, w: 440, h: 350 };
      const cardSurface = getCardSurface(cards[idx], idx, cards.length, sc.bg);
      const pos = ov.pos || (oi % 2 === 0 ? 'tr' : 'bl');
      let ox = b.x, oy = b.y;
      if (pos === 'tr') { ox = b.x + b.w * 0.42; oy = b.y - b.h * 0.48; }
      else if (pos === 'tl') { ox = b.x - b.w * 0.42; oy = b.y - b.h * 0.48; }
      else if (pos === 'br') { ox = b.x + b.w * 0.40; oy = b.y + b.h * 0.46; }
      else if (pos === 'bl') { ox = b.x - b.w * 0.40; oy = b.y + b.h * 0.46; }
      else if (pos === 'tc') { ox = b.x; oy = b.y - b.h * 0.49; }
      ox = Math.max(125, Math.min(905, Math.round(ox)));
      oy = Math.max(485, Math.min(1230, Math.round(oy)));

      const at = Number(ov.at ?? 26 + oi * 22);
      const rot = Number(ov.rot ?? (pos.endsWith('r') ? -6 : 5));
      const text = String(ov.text || '').toUpperCase();

      if (ov.type === 'stamp') {
        const st = C.stamp(parent, ox, oy, text, { size: 46, rot, z: 55 });
        const inner = st.a.querySelector('.stamp');
        if (inner) {
          const screenKey = getScreenKey(sc.bg);
          const scBucket = backgrounds[screenKey] || {};
          const customStampColor = resolveTokenColor(scBucket.stamp_color || surface.stamp_color);
          const sceneStampTone = scBucket.stamp_tone || (screenKey === 'paper' ? 'accent' : 'yellow');
          const stampTone = ov.tone || sceneStampTone;
          const borderColor = customStampColor || resolveArrowColor(stampTone, cardSurface);
          const customTextColor = resolveTokenColor(scBucket.stamp_text_color || surface.stamp_text_color);
          const textColor = customTextColor || borderColor;
          const rawBgCol = String(scBucket.stamp_bg || surface.stamp_bg || '').trim();
          let fill;
          if (rawBgCol === 'transparent' || rawBgCol === 'none') {
            fill = 'transparent';
          } else if (isCustomCssColor(rawBgCol)) {
            fill = rawBgCol;
          } else if (customStampColor) {
            const lum = colorLuminance(borderColor);
            fill = Number.isFinite(lum) && lum > 0.42 ? 'rgba(24,24,29,0.92)' : 'rgba(255,255,255,0.94)';
          } else {
            fill = stampTone === 'yellow' ? 'rgba(24,24,29,0.92)' : (cardSurface === 'white' ? backgrounds.paper?.card : backgrounds.dark?.card);
          }
          inner.style.color = textColor;
          inner.style.borderColor = borderColor;
          inner.style.outlineColor = borderColor;
          inner.style.webkitTextStrokeColor = textColor;
          inner.style.background = fill || 'var(--paper)';
          inner.style.filter = 'none';
        }
        sfx(sc.start + at + 1, 'stamp', 0.9);
        return { kind: 'stamp', at, rot, obj: st, anchor: st.a };
      }

      const anchor = C.anchor(parent, ox, oy, 55);
      const tone = ov.tone || 'yellow';
      const pillBg = tone === 'accent' ? getAccent() : tone === 'dark' ? '#111116' : highlight;
      const pillFg = tone === 'yellow' ? '#111111' : '#FFFFFF';
      const pill = el(anchor, 'div', 'mini-pill', text, {
        transform: 'translate(-50%,-50%)',
        background: pillBg,
        color: pillFg,
        fontSize: '36px',
        boxShadow: '6px 6px 0 #111111',
      });
      if (sc.bg === 'dark' && tone === 'dark') pill.style.borderColor = highlight;
      sfx(sc.start + at + 1, 'pop', 0.8);
      return { kind: 'pill', at, rot, anchor, pill };
    });
  }

  function buildCursorFocus(parent, sc, items, boxes) {
    if (!items || items.length < 2) return null;
    const ov = (surface.overlays !== false && Array.isArray(sc.overlays) ? sc.overlays : []).find((o) => o && o.type === 'cursor_click');
    if (!ov) return null;

    const targetIdx = Math.max(0, Math.min(items.length - 1, Number(ov.target ?? 0)));
    const b = boxes[targetIdx] || { x: 512, y: 865, w: 440, h: 350 };
    const at = Number(ov.at ?? 32);
    const effect = ov.effect || 'both';
    const tone = ov.tone || 'yellow';

    const aimX = Math.min(935, Math.round(b.x + b.w * 0.30));
    const aimY = Math.min(1260, Math.round(b.y + b.h * 0.28));
    const startX = Math.min(980, aimX + 190);
    const startY = Math.min(1420, aimY + 210);
    const endX = Math.min(960, aimX + 135);
    const endY = Math.min(1380, aimY + 150);

    const targetItem = items[targetIdx];
    const cardNode = targetItem && targetItem.card;
    const badgeNode = cardNode ? cardNode.querySelector('.card-badge') : null;
    const kpiNode = cardNode ? cardNode.querySelector('.card-kpi') : null;
    const origCardStyle = cardNode ? {
      background: cardNode.style.background,
      color: cardNode.style.color,
      border: cardNode.style.border,
      boxShadow: cardNode.style.boxShadow,
      zIndex: targetItem.anchor.style.zIndex || '',
      wizTarget: cardNode.dataset.wizTarget || 'card',
      badgeBg: badgeNode ? badgeNode.style.background : '',
      badgeFg: badgeNode ? badgeNode.style.color : '',
      kpiColor: kpiNode ? kpiNode.style.color : '',
    } : null;

    const screenKey = (sc.bg === 'red' || sc.bg === 'alert') ? 'alert' : (sc.bg === 'dark' ? 'dark' : 'paper');
    const scBucket = backgrounds[screenKey] || {};
    const hasScreenAccentOverride = Boolean(scBucket.accent_card || scBucket.accent_card_grad_to);
    const baseBg = resolveArrowColor(tone, sc.bg);
    const baseFg = tone === 'yellow' ? resolveArrowColor('dark', sc.bg) : clickTextColor(baseBg, sc.bg);
    const useScreenAccent = (tone === 'yellow' || tone === 'accent') && (screenKey === 'dark' || hasScreenAccentOverride);
    const defaultAccentFallback = screenKey === 'dark'
      ? (backgrounds.dark?.highlight || baseBg)
      : (screenKey === 'alert' ? '#111111' : (backgrounds.dark?.card || '#141416'));
    const flatAccent = useScreenAccent ? (scBucket.accent_card || defaultAccentFallback) : baseBg;
    const bg = useScreenAccent
      ? buildCardFill(flatAccent, scBucket.accent_card_grad_to, scBucket.accent_card_grad_angle, null)
      : baseBg;
    const fg = useScreenAccent ? (scBucket.accent_card_ink || clickTextColor(flatAccent, sc.bg)) : baseFg;
    const paper = backgrounds.paper?.card || 'var(--paper)';
    const softBadge = `linear-gradient(${getSoft()}, ${getSoft()}), ${paper}`;
    const clickIsAccent = tone === 'yellow' || tone === 'accent';
    const clickBadgeCfg = getScreenBadgeCfg(sc.bg, clickIsAccent);
    const bModeClick = surface.badge_style || 'solid';
    const clickPlainBadge = bModeClick === 'minimal' || bModeClick === 'outline';
    const defaultClickBadgeBg = (tone === 'yellow' && !hasScreenAccentOverride)
      ? 'transparent'
      : (tone === 'yellow' ? highlight : softBadge);
    const resolvedClickBadgeBg = clickPlainBadge ? 'transparent' : (clickBadgeCfg.fill || defaultClickBadgeBg);
    const clickInkDefault = clickPlainBadge || resolvedClickBadgeBg === 'transparent'
      ? fg
      : clickTextColor(clickBadgeCfg.fill || (tone === 'yellow' && hasScreenAccentOverride ? highlight : paper), sc.bg);
    const palette = {
      bg, fg,
      ripple: tone === 'dark' ? getAccent() : flatAccent,
      glow: `0 18px 42px color-mix(in srgb, ${flatAccent} 45%, transparent)`,
      badgeBg: resolvedClickBadgeBg,
      badgeFg: clickBadgeCfg.ink || clickInkDefault,
      borderColor: getScreenBorderColor(sc.bg) || surface.border_color || bg,
    };

    const cursor = C.cursor(parent);
    cursor.a.dataset.wizTarget = 'cursor-click';
    cursor.a.style.zIndex = 65;
    tf(cursor.a, { o: 0 });

    const ripple = el(parent, 'div', 'abs', '', {
      left: `${aimX}px`,
      top: `${aimY}px`,
      width: '32px',
      height: '32px',
      borderRadius: '50%',
      border: `5px solid ${palette.ripple}`,
      transform: 'translate(-50%, -50%) scale(0.5)',
      opacity: 0,
      zIndex: 62,
      pointerEvents: 'none',
    });

    sfx(sc.start + at, 'click', 0.92);
    return {
      targetIdx,
      at,
      effect,
      aimX,
      aimY,
      startX,
      startY,
      endX,
      endY,
      cursor,
      ripple,
      origCardStyle,
      badgeNode,
      kpiNode,
      palette,
    };
  }

  function splitLetteringLines(raw) {
    const clean = String(raw || '').replace(/\*/g, '').replace(/\r/g, '').trim();
    if (!clean) return [];
    const capFirst = (arr) => {
      if (arr.length && arr[0].length) arr[0] = arr[0].charAt(0).toUpperCase() + arr[0].slice(1);
      return arr;
    };
    const explicit = clean.split('\n').map((s) => s.trim()).filter(Boolean);
    if (explicit.length >= 2) return capFirst(explicit.slice(0, 3));
    const words = clean.split(/\s+/).filter(Boolean);
    if (words.length <= 1) return capFirst(words);
    if (words.length === 2) return capFirst([words[0], words[1]]);
    if (words.length === 3) {
      return capFirst(
        clean.length >= 16 || words[1].length >= 7
          ? [words[0], words[1], words[2]]
          : [words[0], `${words[1]} ${words[2]}`]
      );
    }
    const targetRows = 3;
    const totalChars = words.reduce((a, w) => a + w.length, 0) + (words.length - 1);
    const ideal = totalChars / targetRows;
    const rows = [];
    let cur = [];
    let curLen = 0;
    for (let i = 0; i < words.length; i++) {
      const w = words[i];
      const remWords = words.length - i;
      const remRows = targetRows - rows.length;
      if (cur.length > 0 && (curLen + 1 + w.length > ideal * 1.18 || remWords === remRows - 1) && rows.length < targetRows - 1) {
        rows.push(cur.join(' '));
        cur = [w];
        curLen = w.length;
      } else {
        cur.push(w);
        curLen += (cur.length > 1 ? 1 : 0) + w.length;
      }
    }
    if (cur.length) rows.push(cur.join(' '));
    return capFirst(rows.slice(0, 3));
  }

  function buildLettering(parent, sc, bg) {
    if (hasSpeakerVideo || surface.hand_lettering === false || !sc.lettering) return null;
    const cfg = typeof sc.lettering === 'string' ? { text: sc.lettering } : sc.lettering;
    const lines = splitLetteringLines(cfg.text);
    if (!lines.length) return null;
    const lDef = window.DESIGN_SYSTEM?.letteringDefaults || {};
    const isDark = bg === 'dark';
    const isRed = bg === 'red' || bg === 'alert';
    let color = isDark
      ? (backgrounds.dark?.highlight || highlight)
      : isRed
        ? (backgrounds.alert?.ink || '#FFFFFF')
        : (backgrounds.paper?.ink || '#111111');
    const lScKey = getScreenKey(bg);
    const lScBucket = backgrounds[lScKey] || {};
    const customLTok = lScBucket.lettering_color || (!hasPerScreenLetteringColor ? lDef.color : '') || '';
    if (customLTok === 'accent') color = getAccent();
    else if (customLTok === 'yellow') color = highlight;
    else if (typeof customLTok === 'string' && customLTok.startsWith('#')) color = customLTok;
    const fontMap = {
      Caveat: { family: "'Hand', cursive", weight: 700, style: 'normal', lh: '0.96' },
      Manrope: { family: "'Grotesk', sans-serif", weight: 800, style: 'normal', lh: '1.05' },
      'Bebas Neue Cyrillic': { family: "'Bebas', sans-serif", weight: 400, style: 'normal', lh: '1.02' },
      'JetBrains Mono': { family: "'Mono', monospace", weight: 700, style: 'normal', lh: '1.08' },
      Bitter: { family: "'Bitter', serif", weight: 800, style: 'normal', lh: '1.05' },
      'Press Start 2P': { family: "'PressStart2P', monospace", weight: 400, style: 'normal', lh: '1.22' },
      Pangolin: { family: "'Pangolin', cursive", weight: 400, style: 'normal', lh: '1.04' },
    };
    const lSpec = fontMap[lDef.font] || fontMap.Caveat;
    const rawBaseSize = Number(lDef.size_px || 62);
    const scaleFactor = lDef.font === 'Press Start 2P' ? 0.56 : 1;
    const baseSize = Math.round(rawBaseSize * scaleFactor);
    const lSize = lines.length >= 3 ? Math.round(baseSize * 0.92) : baseSize;
    const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const topPos = lines.length >= 3 ? '1445px' : '1480px';
    const anchor = el(parent, 'div', 'abs lettering-box', '', {
      left: '74px', top: topPos, width: '430px', height: '245px',
      zIndex: 60, pointerEvents: 'none',
    });
    const rot = Number(cfg.rot ?? lDef.rot_deg ?? -4.0);
    const label = el(anchor, 'div', 'hand-lettering', '', {
      color,
      fontFamily: lSpec.family,
      fontWeight: lSpec.weight,
      fontStyle: lSpec.style,
      fontSize: `${lSize}px`,
      lineHeight: lSpec.lh,
      transform: `rotate(${rot}deg)`, transformOrigin: 'left center',
      whiteSpace: 'nowrap',
    });
    label.innerHTML = lines.map(esc).join('<br>');

    const arrowMode = cfg.arrow || 'none';
    let arrowPath = null;
    if (arrowMode !== 'none') {
      const svgD = arrowMode === 'right'
        ? 'M 20 55 Q 110 85 210 38 M 192 26 L 214 37 L 198 58'
        : 'M 28 84 Q 120 76 168 16 M 148 26 L 170 14 L 180 38';
      const svg = E.svg(anchor, `<path d="${svgD}" fill="none" stroke="${color}" stroke-width="5.5" stroke-linecap="round" stroke-linejoin="round"/>`, {
        width: 240, height: 105, viewBox: '0 0 240 105',
        style: 'position:relative;margin-top:8px;overflow:visible;',
      });
      arrowPath = svg.querySelector('path');
    }
    return { anchor, at: Number(cfg.at ?? 10), rot, arrowPath };
  }

  screens.forEach((sc, idx) => {
    const bgClass = sc.bg === 'dark' ? 'bg-dark' : (sc.bg === 'red' || sc.bg === 'alert') ? 'bg-red' : 'bg-paper';
    E.scene({
      id: sc.id || `s_${idx + 1}`,
      start: sc.start,
      end: sc.end,
      build(root, S) {
        root.style.zIndex = 4 + idx;
        S.wrap = el(root, 'div', 'layer scene-layer');
        const shCfg = getScreenShadowCfg(sc.bg);
        S.wrap.dataset.shadowStyle = shCfg.style;
        const scBorderColor = getScreenBorderColor(sc.bg);
        if (scBorderColor) S.wrap.style.setProperty('--card-border-color', scBorderColor);
        if (window.THEME && typeof window.THEME.withAlpha === 'function') {
          S.wrap.style.setProperty('--shadow-glow', window.THEME.withAlpha(shCfg.glowColor, shCfg.glowOpacity));
        }
        S.wrap.style.setProperty('--soft-shadow-blur', `${shCfg.softBlur}px`);
        S.wrap.style.setProperty('--soft-shadow-y', `${Math.max(4, Math.round(shCfg.softBlur * 0.45))}px`);
        S.wrap.style.setProperty('--soft-shadow-card-blur', `${Math.max(4, Math.round(shCfg.softBlur * 1.4))}px`);
        S.wrap.style.setProperty('--soft-shadow-bg', `rgba(10, 12, 18, ${shCfg.softOpacity.toFixed(3)})`);
        S.wrap.style.setProperty('--soft-shadow-card-c1', `rgba(15, 16, 22, ${(shCfg.softOpacity * 0.75).toFixed(3)})`);
        S.wrap.style.setProperty('--soft-shadow-card-c2', `rgba(15, 16, 22, ${(shCfg.softOpacity * 0.40).toFixed(3)})`);
        S.bgNode = el(S.wrap, 'div', bgClass);
        S.bgNode.dataset.wizTarget = sc.cta_platform_outro ? 'cta-bg' : 'bg';
        S.bgNode.dataset.wizBg = shCfg.key;
        S.cam = el(S.wrap, 'div', 'layer');

        if (sc.cta_platform_outro) {
          sfx(sc.start + 2, 'whoosh', 0.8);
          buildPlatformOutro(root, S, sc, plan, activeCaptions);
          S.overlays = [];
          S.lettering = getPlatKey() === 'instagram' ? buildLettering(S.cam, sc, sc.bg) : null;
          return;
        }

        const cards = sc.cards || [];
        const hasCursorClick = (sc.overlays || []).some((ov) => ov && ov.type === 'cursor_click');
        const boxes = getLayoutBoxes(cards, sc.bg, hasChar, sc.layout);
        S.items = cards.map((card, ci) => {
          const box = boxes[Math.min(ci, boxes.length - 1)];
          const at = Number(card.at ?? ci * 16);
          const item = (isVisualCard(card) || card.type === 'video')
            ? buildMediaNode(S.cam, box, card, sc.bg)
            : buildCodeCardNode(S.cam, box, card, sc.bg, ci, cards.length, hasCursorClick);
          if (item.card) {
            item.card.dataset.sceneIdx = String(idx);
            item.card.dataset.cardIdx = String(ci);
          }
          item.at = at;
          item.rot0 = (ci % 2 === 0 ? -4 : 4);
          sfx(sc.start + at + 1, card.type === 'code' ? 'pop' : 'paper', 0.75);
          return item;
        });
        S.overlays = buildOverlays(S.cam, sc, boxes);
        S.cursorFocus = buildCursorFocus(S.cam, sc, S.items, boxes);
        S.lettering = buildLettering(S.cam, sc, sc.bg);
        if (idx > 0) sfx(sc.start + 1, 'whoosh', 0.75);
      },
      update(lf, f, S) {
        const dur = sc.end - sc.start;
        const exP = clamp((lf - (dur - 7)) / 7);
        const exY = 90 * Math.pow(exP, 2);
        const exS = 1 - 0.14 * exP;
        const exO = 1 - exP;

        if (S.lettering) {
          const locF = lf - S.lettering.at;
          if (locF < 0) {
            S.lettering.anchor.style.opacity = 0;
          } else {
            const p = spring(locF, SPR.pop);
            S.lettering.anchor.style.opacity = clamp(locF / 4) * exO;
            S.lettering.anchor.style.transform = `translateY(${(1 - p) * 26}px) scale(${0.9 + 0.1 * p})`;
            if (S.lettering.arrowPath) C.draw(S.lettering.arrowPath, clamp((locF - 5) / 14));
          }
        }

        if (sc.cta_platform_outro) {
          if (!S.doneFitted && S.fitOutroDoneRow) {
            S.doneFitted = S.fitOutroDoneRow();
          }
          const sec = lf / E.FPS;
          const enterP = spring(lf, SPR.pop);
          const enterY = (1 - enterP) * 90;
          const floatY = Math.sin(sec * 2.4) * 5;
          const clicked = lf >= S.clickF;
          const dtClickF = Math.max(0, lf - S.clickF);
          const cardPop = (clicked && dtClickF < 11)
            ? (1 + 0.025 * Math.sin((dtClickF / 11) * Math.PI))
            : 1;

          if (S.outroAvatarWrap) {
            tf(S.outroAvatarWrap, {
              y: enterY + floatY,
              s: 0.92 + 0.08 * Math.min(1, enterP),
              o: clamp(lf / 4),
            });
          }
          if (!window.DESIGN_SYSTEM?.previewCharacterUrl && S.outroAvatarImg && window.MOUTH_ENVELOPE && Array.isArray(window.MOUTH_ENVELOPE.mouth)) {
            let mVal = window.MOUTH_ENVELOPE.mouth[Math.min(f, window.MOUTH_ENVELOPE.mouth.length - 1)] || 0;
            if (platCta && Array.isArray(platCta.mouth_tail) && platCta.mouth_tail.length && f >= platCta.voice_start_frame) {
              const ti = Math.min(f - platCta.voice_start_frame, platCta.mouth_tail.length - 1);
              mVal = platCta.mouth_tail[Math.max(0, ti)] || 0;
            }
            const lvl = Math.min(8, Math.max(0, Math.round(mVal * 8)));
            const avSrc = `assets/avatar/avatar_mouth_${lvl}.png`;
            if (S.outroAvatarImg.dataset.src !== avSrc) {
              S.outroAvatarImg.dataset.src = avSrc;
              S.outroAvatarImg.src = avSrc;
            }
          }

          tf(S.outroCard, {
            y: enterY + floatY,
            s: (0.94 + 0.06 * Math.min(1, enterP)) * cardPop,
            o: clamp(lf / 4),
          });

          if (S.isIgOutro && S.igTypedEl) {
            const typP = clamp((lf - 6) / Math.max(1, S.endTypingF - 6));
            const typedLen = Math.round(S.igWord.length * typP);
            S.igTypedEl.textContent = S.igWord.slice(0, typedLen);
            if (S.igCaretEl) {
              if (typedLen < S.igWord.length) {
                S.igCaretEl.style.display = 'inline';
                S.igCaretEl.style.opacity = Math.sin(sec * 14) > 0 ? 1 : 0.2;
              } else {
                S.igCaretEl.style.display = 'none';
              }
            }
            if (S.ctaBtn) {
              S.ctaBtn.style.background = clicked ? (S.ctaBtnDoneBg || arrowColors.green || getAccent()) : (S.ctaBtnDefaultBg || getAccent());
              S.ctaBtn.style.color = clicked ? (S.ctaBtnDoneInk || '#FFFFFF') : (S.ctaBtnDefaultInk || '#FFFFFF');
            }
            if (S.ctaBtnLabel) {
              S.ctaBtnLabel.textContent = clicked ? (S.btnDoneText || 'ГОТОВО') : (S.btnDefaultText || 'ОТПРАВИТЬ');
            }
            if (S.ctaBtnRipple) {
              if (clicked && dtClickF < 14) {
                const rp = clamp(dtClickF / 14);
                S.ctaBtnRipple.style.inset = `${-24 * rp}px`;
                S.ctaBtnRipple.style.opacity = 1 - rp;
              } else {
                S.ctaBtnRipple.style.opacity = 0;
              }
            }
          }

          if (S.cursor) {
            const cStart = Math.max(8, S.clickF - 18);
            const cEnd = S.clickF + 24;
            if (lf >= cStart && lf <= cEnd) {
              const fadeIn = clamp((lf - cStart) / 5);
              const fadeOut = lf > S.clickF + 12 ? 1 - clamp((lf - (S.clickF + 12)) / 12) : 1;
              S.cursor.update(lf, [
                { f: cStart, x: 910, y: 1320 },
                { f: S.clickF, x: S.clickX ?? 540, y: S.clickY ?? 960 },
                { f: cEnd, x: 870, y: 1280 },
              ], [S.clickF]);
              S.cursor.a.style.opacity = clamp(fadeIn * fadeOut);
            } else {
              tf(S.cursor.a, { o: 0 });
            }
          }

          if (S.ctaBtn) {
            const pScale = (lf >= S.clickF - 2 && lf < S.clickF + 8)
              ? C.press(lf, S.clickF)
              : (1 + 0.025 * Math.sin(sec * 6));
            const targetScale = S.ctaBtn.tagName === 'IMG'
              ? ((clicked && dtClickF < 9) ? 1.015 : 1)
              : pScale;
            S.ctaBtn.style.transform = `scale(${targetScale})`;
          }

          if (S.doneCard) {
            if (S.doneAlwaysVisible) {
              const kick = clicked ? spring(dtClickF, SPR.pop) : 1;
              const sVal = clicked ? (0.96 + 0.04 * kick) : (0.94 + 0.06 * Math.min(1, enterP));
              tf(S.doneCard, { y: enterY + floatY, s: sVal, o: clamp(lf / 4) });
            } else if (lf >= S.clickF + 2) {
              const dp = spring(lf - (S.clickF + 2), SPR.pop);
              tf(S.doneCard, { y: (1 - dp) * 38 + floatY, s: 0.92 + 0.08 * dp, o: clamp((lf - S.clickF) / 3) });
            } else {
              tf(S.doneCard, { o: 0 });
            }
          }

          if (S.confetti) S.confetti.update(lf - (S.clickF + 2));
          return;
        }

        const cf = S.cursorFocus;
        const cfClicked = Boolean(cf && lf >= cf.at);
        const cfPop = cfClicked ? spring(lf - cf.at, SPR.pop) : 0;
        const cfPress = (cf && lf >= cf.at - 1 && lf < cf.at + 6) ? C.press(lf, cf.at) : 1;

        if (cf) {
          const approachStart = Math.max(2, cf.at - 14);
          if (lf >= approachStart && lf <= cf.at + 16) {
            const fadeIn = clamp((lf - approachStart) / 4);
            const fadeOut = lf > cf.at + 8 ? 1 - clamp((lf - (cf.at + 8)) / 8) : 1;
            cf.cursor.update(lf, [
              { f: approachStart, x: cf.startX, y: cf.startY },
              { f: cf.at, x: cf.aimX, y: cf.aimY },
              { f: cf.at + 15, x: cf.endX, y: cf.endY },
            ], [cf.at]);
            cf.cursor.a.style.opacity = clamp(fadeIn * fadeOut) * exO;
          } else {
            tf(cf.cursor.a, { o: 0 });
          }

          if (cfClicked && lf < cf.at + 14) {
            const rp = clamp((lf - cf.at) / 14);
            cf.ripple.style.opacity = (1 - rp) * exO;
            cf.ripple.style.transform = `translate(-50%, -50%) scale(${0.6 + rp * 2.6})`;
          } else {
            cf.ripple.style.opacity = 0;
          }

          const tItem = S.items[cf.targetIdx];
          if (tItem && tItem.card && cf.origCardStyle) {
            if (cfClicked) {
              tItem.anchor.style.zIndex = 45;
              if (cf.effect !== 'zoom') {
                tItem.card.dataset.wizTarget = 'card-accent';
                if (tItem.kind === 'code') {
                  tItem.card.style.background = cf.palette.bg;
                  tItem.card.style.color = cf.palette.fg;
                  tItem.card.style.borderColor = cf.palette.borderColor || surface.border_color || cf.palette.bg;
                  if (cf.badgeNode) {
                    cf.badgeNode.style.background = cf.palette.badgeBg;
                    cf.badgeNode.style.color = cf.palette.badgeFg;
                  }
                  if (cf.kpiNode) {
                    cf.kpiNode.style.color = cf.palette.fg;
                  }
                } else {
                  tItem.card.style.borderColor = cf.palette.ripple;
                }
                tItem.card.style.boxShadow = cf.palette.glow;
              }
            } else {
              tItem.anchor.style.zIndex = cf.origCardStyle.zIndex;
              tItem.card.dataset.wizTarget = cf.origCardStyle.wizTarget;
              tItem.card.style.background = cf.origCardStyle.background;
              tItem.card.style.color = cf.origCardStyle.color;
              tItem.card.style.border = cf.origCardStyle.border;
              tItem.card.style.boxShadow = cf.origCardStyle.boxShadow;
              if (cf.badgeNode) {
                cf.badgeNode.style.background = cf.origCardStyle.badgeBg;
                cf.badgeNode.style.color = cf.origCardStyle.badgeFg;
              }
              if (cf.kpiNode) {
                cf.kpiNode.style.color = cf.origCardStyle.kpiColor;
              }
            }
          }
        }

        S.items.forEach((item, ci) => {
          const locF = lf - item.at;
          if (locF < 0) {
            tf(item.anchor, { o: 0, s: 0.7 });
            return;
          }
          const t = C.toss(locF, { fromX: 0, fromY: 64, rot0: item.rot0, rot1: 0, cfg: SPR.snappy });
          const idl = idle(lf, (idx + 1) * 17 + ci * 13, 3.2, 0.045);
          const microPulse = 1 + 0.012 * Math.sin((lf / E.FPS) * Math.PI * 2 + ci);
          let fScale = 1;
          const fAlpha = 1;
          if (cf && cfClicked && ci === cf.targetIdx) {
            const nearEdge = item.box && (item.box.x + item.box.w > 940 || item.box.x < 80);
            const clickBump = item.box && item.box.w > 700 ? 0.012 : nearEdge ? 0.005 : item.box && item.box.w > 400 ? 0.052 : 0.07;
            fScale = (cf.effect === 'accent' ? 1 : (1 + clickBump * Math.min(1.08, cfPop))) * cfPress;
          }
          const fullWidth = item.box.fullWidth;
          const scale = t.s * fScale * exS;
          const nearEdgeClick = cf && cfClicked && ci === cf.targetIdx && item.box && (item.box.x + item.box.w > 940 || item.box.x < 80);
          tf(item.anchor, {
            x: fullWidth ? 0 : t.x + idl.x,
            y: t.y + idl.y + exY,
            r: fullWidth ? 0 : t.r + idl.r * 0.5,
            s: fullWidth ? Math.min(1, scale) : (nearEdgeClick ? scale : scale * microPulse),
            o: t.o * fAlpha * exO,
          });
          if (item.kind === 'gif' || item.kind === 'image' || item.kind === 'video') {
            item.obj.update(locF);
          }
        });

        (S.overlays || []).forEach((ov, oi) => {
          const locF = lf - ov.at;
          if (locF < 0) {
            tf(ov.anchor, { o: 0, s: 0.5 });
            return;
          }
          if (ov.kind === 'stamp') {
            ov.obj.update(locF);
            ov.anchor.style.opacity = clamp(locF / 2) * exO;
          } else if (ov.kind === 'arrow') {
            const p = spring(locF, SPR.pop);
            C.draw(ov.path, clamp(locF / 12));
            tf(ov.anchor, { o: clamp(locF / 3) * exO });
            if (ov.label) {
              ov.label.style.opacity = clamp((locF - 4) / 6) * exO;
              ov.label.style.transform = `translate(-50%, -50%) scale(${0.88 + 0.12 * Math.min(1, p)})`;
            }
          } else {
            const p = spring(locF, SPR.pop);
            const idl = idle(lf, 200 + oi * 19, 2.5, 0.05);
            tf(ov.anchor, { x: idl.x * 0.6, y: idl.y * 0.6 + exY, r: ov.rot + idl.r * 0.3, s: Math.max(0, p) * exS, o: clamp(locF / 3) * exO });
          }
        });
      },
    });
  });

  window.buildGlobals = (stage) => {
    el(stage, 'div', 'layer', '', {
      background: 'url(assets/grain.png)', backgroundSize: '540px 960px',
      mixBlendMode: 'multiply', opacity: 'var(--grain-opacity, .52)', zIndex: 80,
    });

    el(stage, 'div', 'layer vignette', '', {
      background: 'radial-gradient(ellipse, transparent 55%, rgba(60,40,20,var(--vignette-opacity,.14)))',
      zIndex: 80,
    });

    const headerSections = screens.map((sc) => ({
      f: sc.start,
      label: sc.label || sc.id,
      dark: sc.bg === 'dark',
      red: sc.bg === 'red' || sc.bg === 'alert',
    }));
    const brandName = (window.DESIGN_SYSTEM && window.DESIGN_SYSTEM.brand && window.DESIGN_SYSTEM.brand.name) || 'FLOW REELS';
    C.header(stage, headerSections, { brand: brandName });

    if (Array.isArray(activeCaptions) && activeCaptions.length) {
      C.captions(stage, activeCaptions, totalDur);
    }

    // Halftone wipes on background transitions
    const wipes = [];
    for (let i = 1; i < screens.length; i++) {
      if (plan.background_transition !== "cut" && screens[i].bg !== screens[i - 1].bg) {
        wipes.push({ f: Math.max(0, screens[i].start - 8), ox: 540, oy: 940 });
      }
    }
    if (wipes.length) C.halftone(stage, wipes);

    if (hasSpeakerVideo) {
      buildSpeakerVideoPanel(stage, platCta);
    } else if ((window.MOUTH_ENVELOPE || window.DESIGN_SYSTEM?.previewCharacterUrl) && window.CHAR_CONFIG) {
      const outroSc = screens.find((s) => s.cta_platform_outro || s.id === 'cta' || s.scene === 'Outro');
      const outroStart = outroSc ? Number(outroSc.start || 999999) : 999999;
      buildInlineCharacter(stage, window.CHAR_CONFIG, window.MOUTH_ENVELOPE, platCta, outroStart);
    }
  };

  function buildSpeakerVideoPanel(stage, platCta) {
    if (!hasSpeakerVideo) return;
    const boxW = 1080;
    const boxH = 500;
    const panel = el(stage, 'div', 'abs speaker-video-panel', '', {
      left: '0px',
      top: '1420px',
      width: `${boxW}px`,
      height: `${boxH}px`,
      background: '#808084',
      overflow: 'hidden',
      zIndex: 82,
    });
    panel.dataset.wizTarget = 'speaker-video';
    el(panel, 'div', '', '', {
      position: 'absolute',
      inset: '0',
      borderTop: '6px solid var(--card-border-color, #111111)',
      boxSizing: 'border-box',
      pointerEvents: 'none',
      zIndex: 3,
    });

    if (window.__HEADLESS_RENDER__) {
      panel.style.background = '#111116';
      return;
    }

    const previewUrl = speakerVideoCfg.preview_url || speakerVideoCfg.image_url || '';
    const videoUrl = (platCta && platCta.speaker_url) || speakerVideoCfg.main_url || '';

    if (!videoUrl && previewUrl) {
      const img = el(panel, 'img', '', '', {
        position: 'absolute',
        left: '0px',
        top: '0px',
        maxWidth: 'none',
        maxHeight: 'none',
        display: 'block',
        zIndex: 1,
      });
      const applyImgRect = () => {
        const sw = img.naturalWidth || speakerVideoCfg.src_width || boxW;
        const sh = img.naturalHeight || speakerVideoCfg.src_height || boxH;
        const r = computeCoverRect(boxW, boxH, sw, sh, speakerVideoCfg.zoom, speakerVideoCfg.pos_x, speakerVideoCfg.pos_y);
        img.style.left = `${r.left.toFixed(1)}px`;
        img.style.top = `${r.top.toFixed(1)}px`;
        img.style.width = `${r.width.toFixed(1)}px`;
        img.style.height = `${r.height.toFixed(1)}px`;
      };
      img.onload = applyImgRect;
      img.src = previewUrl;
      applyImgRect();
      return;
    }

    if (!videoUrl || speakerVideoCfg.preview_only) {
      el(panel, 'div', '', '', {
        width: '100%',
        height: '100%',
        background: 'linear-gradient(180deg, #8A8B92 0%, #6D6E76 100%)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      }).innerHTML = `
        <svg width="96" height="96" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.88)" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M20 21a8 8 0 0 0-16 0"></path>
          <circle cx="12" cy="8" r="4.5"></circle>
        </svg>
      `;
      return;
    }

    panel.style.background = '#111116';
    const vid = el(panel, 'video', '', '', {
      position: 'absolute',
      left: '0px',
      top: '0px',
      maxWidth: 'none',
      maxHeight: 'none',
      display: 'block',
      pointerEvents: 'none',
      zIndex: 1,
    });
    vid.muted = true;
    vid.playsInline = true;
    vid.preload = 'auto';
    const applyVidRect = () => {
      const sw = vid.videoWidth || speakerVideoCfg.src_width || boxW;
      const sh = vid.videoHeight || speakerVideoCfg.src_height || boxH;
      const r = computeCoverRect(boxW, boxH, sw, sh, speakerVideoCfg.zoom, speakerVideoCfg.pos_x, speakerVideoCfg.pos_y);
      vid.style.left = `${r.left.toFixed(1)}px`;
      vid.style.top = `${r.top.toFixed(1)}px`;
      vid.style.width = `${r.width.toFixed(1)}px`;
      vid.style.height = `${r.height.toFixed(1)}px`;
    };
    vid.addEventListener('loadedmetadata', applyVidRect);
    vid.src = videoUrl;
    applyVidRect();

    let lastSeekReq = -1;
    E.global((f) => {
      if (vid.readyState < 1) return;
      const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? vid.duration : 9999;
      const targetSec = Math.min(Math.max(0, dur - 0.04), Math.max(0, f / E.FPS));
      if (window.__STILLS_MODE__) {
        if (Math.abs(vid.currentTime - targetSec) > 0.015) {
          vid.currentTime = targetSec;
        }
      } else if (!vid.seeking && Math.abs(vid.currentTime - targetSec) > 0.08 && Math.abs(lastSeekReq - targetSec) > 0.04) {
        lastSeekReq = targetSec;
        vid.currentTime = targetSec;
      }
    });
  }
})();
