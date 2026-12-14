/* theme.js - Universal Color & Theme System for Tactile Kinetic Reels
 * Switch accent colors across the entire reel: presets or custom HEX!
 */
(function () {
  function hexToRgb(hex) {
    hex = hex.replace(/^#/, '');
    if (hex.length === 3) hex = hex.split('').map(c => c + c).join('');
    const num = parseInt(hex, 16);
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  function adjustBrightness(hex, percent) {
    try {
      const { r, g, b } = hexToRgb(hex);
      const adjust = (c) => Math.min(255, Math.max(0, Math.round(c * (1 + percent / 100))));
      const nr = adjust(r).toString(16).padStart(2, '0');
      const ng = adjust(g).toString(16).padStart(2, '0');
      const nb = adjust(b).toString(16).padStart(2, '0');
      return `#${nr}${ng}${nb}`;
    } catch (e) {
      return hex;
    }
  }

  function rgba(hex, alpha) {
    try {
      const raw = String(hex || '').trim();
      const rgbMatch = raw.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
      if (rgbMatch) {
        return `rgba(${rgbMatch[1]}, ${rgbMatch[2]}, ${rgbMatch[3]}, ${alpha})`;
      }
      const { r, g, b } = hexToRgb(raw);
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    } catch (e) {
      return hex;
    }
  }

  const DS = (typeof window !== 'undefined' && window.DESIGN_SYSTEM) ? window.DESIGN_SYSTEM : null;

  const FALLBACK_PRESETS = {
    red: {
      name: 'Красный (Default / Ошибки / Стоп-факты)',
      accent: '#FD3820',
      dark: '#C92A14',
      soft: '#FFF0EE',
      glow: 'rgba(253, 56, 32, 0.45)',
      badgeGlow: 'rgba(253, 56, 32, 0.6)'
    },
    orange: {
      name: 'Неоновый Оранжевый (Энергия / YouTube / Креатив)',
      accent: '#FF5722',
      dark: '#D84315',
      soft: '#FBE9E7',
      glow: 'rgba(255, 87, 34, 0.45)',
      badgeGlow: 'rgba(255, 87, 34, 0.6)'
    },
    amber: {
      name: 'Теплый Янтарный (Деньги / Внимание / Одометры)',
      accent: '#FFB800',
      dark: '#D48800',
      soft: '#FFF9E6',
      glow: 'rgba(255, 184, 0, 0.45)',
      badgeGlow: 'rgba(255, 184, 0, 0.6)'
    },
    green: {
      name: 'Изумрудный Зеленый (Финтех / Рост / Одобрение)',
      accent: '#05C46B',
      dark: '#038B4B',
      soft: '#E8FBF1',
      glow: 'rgba(5, 196, 107, 0.45)',
      badgeGlow: 'rgba(5, 196, 107, 0.6)'
    },
    cyan: {
      name: 'Киберпанк Циан (AI / Технологии / Код)',
      accent: '#00C8FF',
      dark: '#0090B8',
      soft: '#E5F9FF',
      glow: 'rgba(0, 200, 255, 0.45)',
      badgeGlow: 'rgba(0, 200, 255, 0.6)'
    },
    blue: {
      name: 'Электрик Блю (Telegram / Сервисы / Корпоративный)',
      accent: '#2979FF',
      dark: '#1565C0',
      soft: '#EDF4FF',
      glow: 'rgba(41, 121, 255, 0.45)',
      badgeGlow: 'rgba(41, 121, 255, 0.6)'
    },
    purple: {
      name: 'Фиолетовый Ультра (Магия нейросетей / Премиум)',
      accent: '#8B5CF6',
      dark: '#6D28D9',
      soft: '#F5F3FF',
      glow: 'rgba(139, 92, 246, 0.45)',
      badgeGlow: 'rgba(139, 92, 246, 0.6)'
    },
    pink: {
      name: 'Кислотный Розовый / Magenta (Дерзкий / Тренды)',
      accent: '#FF2E93',
      dark: '#C2185B',
      soft: '#FFEBF5',
      glow: 'rgba(255, 46, 147, 0.45)',
      badgeGlow: 'rgba(255, 46, 147, 0.6)'
    }
  };

  const PRESETS = DS?.palettes || FALLBACK_PRESETS;
  const defaultKey = DS?.activeTheme || 'red';
  const defaultPreset = PRESETS[defaultKey] || PRESETS.red;

  function buildGradientCss(color1, gradientCfg) {
    if (gradientCfg && gradientCfg.enabled && gradientCfg.color2) {
      const deg = Number.isFinite(Number(gradientCfg.angle)) ? Number(gradientCfg.angle) : 135;
      return `linear-gradient(${deg}deg, ${color1}, ${gradientCfg.color2})`;
    }
    return color1;
  }

  const THEME = {
    presets: PRESETS,
    current: defaultKey,
    accent: defaultPreset.accent,
    accentGradient: DS?.accentGradient || null,
    accentFill: buildGradientCss(defaultPreset.accent, DS?.accentGradient),
    dark: defaultPreset.dark,
    soft: defaultPreset.soft,
    glow: defaultPreset.glow,
    badgeGlow: defaultPreset.badgeGlow,
    withAlpha: rgba,
    get red() { return this.accent; }, // alias for backward compatibility

    set(presetOrHex) {
      if (!presetOrHex) return;
      const key = String(presetOrHex).toLowerCase();
      if (PRESETS[key]) {
        const p = PRESETS[key];
        this.current = key;
        this.accent = p.accent;
        this.dark = p.dark;
        this.soft = p.soft;
        this.glow = p.glow;
        this.badgeGlow = p.badgeGlow;
      } else if (String(presetOrHex).startsWith('#')) {
        this.current = 'custom';
        this.accent = presetOrHex;
        this.dark = adjustBrightness(presetOrHex, -22);
        this.soft = rgba(presetOrHex, 0.08);
        this.glow = rgba(presetOrHex, 0.45);
        this.badgeGlow = rgba(presetOrHex, 0.6);
      }
      this.accentGradient = DS?.accentGradient || null;
      this.accentFill = buildGradientCss(this.accent, this.accentGradient);
      this.applyToDOM();
    },

    applyToDOM() {
      const root = document.documentElement;
      if (!root) return;
      const safe = DS?.safeZones || {};
      const bgStyle = DS?.backgroundStyle || {};
      const bgPattern = bgStyle.pattern || 'dots';
      const scalePatternDot = (color) => {
        if (bgPattern !== 'dots') return color;
        const raw = String(color || '').trim();
        const m = raw.match(/^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)$/i);
        if (!m) return raw;
        const baseAlpha = m[4] !== undefined ? Number(m[4]) : 1;
        if (!Number.isFinite(baseAlpha) || baseAlpha <= 0) return `rgba(${m[1]},${m[2]},${m[3]},0)`;
        return `rgba(${m[1]},${m[2]},${m[3]},${Math.min(0.78, baseAlpha * 3.6).toFixed(3)})`;
      };
      root.style.setProperty('--content-left', (safe.left_margin ?? 90) + 'px');
      root.style.setProperty('--content-right', (safe.right_ui_margin ?? 105) + 'px');
      const paperDotRaw = DS?.backgrounds?.paper?.dot_color || 'rgba(0,0,0,0.075)';
      const darkDotRaw = DS?.backgrounds?.dark?.dot_color || 'rgba(255,255,255,0.09)';
      const alertDotRaw = DS?.backgrounds?.alert?.dot_color || 'rgba(0,0,0,0.16)';
      root.style.setProperty('--paper-dot', scalePatternDot(paperDotRaw));
      root.style.setProperty('--dark-dot', scalePatternDot(darkDotRaw));
      root.style.setProperty('--alert-dot', scalePatternDot(alertDotRaw));
      if (DS?.backgrounds?.paper) {
        const bg = DS.backgrounds.paper;
        if (bg.bg) root.style.setProperty('--paper', bg.bg);
        if (bg.bg2) root.style.setProperty('--paper-2', bg.bg2);
        if (bg.ink) root.style.setProperty('--ink', bg.ink);
        if (bg.ink2) root.style.setProperty('--ink-2', bg.ink2);
        if (bg.mute) root.style.setProperty('--mute', bg.mute);
        if (bg.faint) root.style.setProperty('--ghost', bg.faint);
        if (bg.line) root.style.setProperty('--line', bg.line);
        if (bg.card) root.style.setProperty('--card-bg', bg.card);
      }
      if (DS?.backgrounds?.dark) {
        const dbg = DS.backgrounds.dark;
        if (dbg.bg) root.style.setProperty('--dark-bg', dbg.bg);
        if (dbg.card) root.style.setProperty('--card-dark-bg', dbg.card);
        if (dbg.highlight) root.style.setProperty('--dark-kw', dbg.highlight);
      }
      if (DS?.backgrounds?.alert) {
        const abg = DS.backgrounds.alert;
        if (abg.bg) root.style.setProperty('--alert-bg', abg.bg);
      }
      root.setAttribute('data-bg-pattern', bgPattern);
      if (bgStyle.pattern_size) root.style.setProperty('--bg-pattern-size', `${bgStyle.pattern_size}px`);
      if (bgStyle.grain_opacity !== undefined) root.style.setProperty('--grain-opacity', String(bgStyle.grain_opacity));
      if (bgStyle.vignette_opacity !== undefined) root.style.setProperty('--vignette-opacity', String(bgStyle.vignette_opacity));
      const bgs = DS?.backgrounds || {};
      const whiteGlowColor = bgStyle.white_glow_color || '#FFFFFF';
      const darkWhiteGlowAlpha = bgStyle.dark_white_glow_opacity !== undefined ? Number(bgStyle.dark_white_glow_opacity) : 0.10;
      const alertWhiteGlowAlpha = bgStyle.alert_white_glow_opacity !== undefined ? Number(bgStyle.alert_white_glow_opacity) : 0.065;
      const hasCustomGlowColor = whiteGlowColor.toUpperCase() !== '#FFFFFF';
      const paperGlowCol = bgs.paper?.glow_color || whiteGlowColor;
      const paperWhiteGlowAlpha = bgs.paper?.glow_opacity != null ? Number(bgs.paper.glow_opacity) : (hasCustomGlowColor ? darkWhiteGlowAlpha : 0);
      const darkGlowCol = bgs.dark?.glow_color || whiteGlowColor;
      const darkGlowAlpha = bgs.dark?.glow_opacity != null ? Number(bgs.dark.glow_opacity) : darkWhiteGlowAlpha;
      const alertGlowCol = bgs.alert?.glow_color || whiteGlowColor;
      const alertGlowAlpha = bgs.alert?.glow_opacity != null ? Number(bgs.alert.glow_opacity) : alertWhiteGlowAlpha;
      root.style.setProperty('--white-glow-center', bgStyle.white_glow_center || '50% 44%');
      root.style.setProperty('--white-glow-radius', bgStyle.white_glow_radius || '68%');
      root.style.setProperty('--paper-white-glow', rgba(paperGlowCol, paperWhiteGlowAlpha));
      root.style.setProperty('--paper-white-glow-mid', rgba(paperGlowCol, Number((paperWhiteGlowAlpha * 0.52).toFixed(3))));
      root.style.setProperty('--dark-white-glow', rgba(darkGlowCol, darkGlowAlpha));
      root.style.setProperty('--dark-white-glow-mid', rgba(darkGlowCol, Number((darkGlowAlpha * 0.52).toFixed(3))));
      root.style.setProperty('--alert-white-glow', rgba(alertGlowCol, alertGlowAlpha));
      root.style.setProperty('--alert-white-glow-mid', rgba(alertGlowCol, Number((alertGlowAlpha * 0.52).toFixed(3))));
      const outroGlowColor = bgStyle.outro_glow_color || this.accent;
      const glowAlpha = bgStyle.outro_glow_opacity !== undefined ? Number(bgStyle.outro_glow_opacity) : 0.16;
      root.style.setProperty('--outro-glow', rgba(outroGlowColor, glowAlpha));

      const cd = DS?.cardDefaults || {};
      const radius = cd.radius !== undefined ? Number(cd.radius) : 26;
      const borderW = cd.border_width !== undefined ? Number(cd.border_width) : 4;
      const borderColor = cd.border_color || '#111111';
      const shadowStyle = cd.shadow_style || 'halftone';
      const shadowOffset = cd.halftone_offset !== undefined ? Number(cd.halftone_offset) : 18;
      const mediaRadius = Number(cd.sticker_card_radius ?? radius);
      const mediaPadding = Number(cd.sticker_card_padding ?? 6);
      root.style.setProperty('--card-radius', radius + 'px');
      root.style.setProperty('--media-radius', mediaRadius + 'px');
      root.style.setProperty('--media-padding', mediaPadding + 'px');
      root.style.setProperty('--card-inner-radius', Math.max(0, mediaRadius - mediaPadding - borderW) + 'px');
      root.style.setProperty('--badge-radius', Number(cd.badge_radius ?? radius) + 'px');
      root.style.setProperty('--badge-fill', cd.badge_fill || this.accentFill || this.accent);
      root.style.setProperty('--badge-ink', cd.badge_ink || '#FFFFFF');
      root.style.setProperty('--card-highlight', DS?.backgrounds?.dark?.highlight || DS?.arrowDefaults?.colors?.yellow || this.accent);
      if (cd.card_opacity !== undefined && cd.card_opacity !== null) {
        root.style.setProperty('--card-opacity', String(cd.card_opacity));
      } else {
        root.style.removeProperty('--card-opacity');
      }
      const fontSpecs = {
        'Bebas Neue Cyrillic': { face: 'Bebas', kwFace: 'Bebas', weight: 400, kwWeight: 400, kwStyle: 'normal' },
        Manrope: { face: 'Grotesk', kwFace: 'Grotesk', weight: 800, kwWeight: 800, kwStyle: 'normal' },
        'JetBrains Mono': { face: 'Mono', kwFace: 'Mono', weight: 700, kwWeight: 700, kwStyle: 'normal' },
        Caveat: { face: 'Hand', kwFace: 'Hand', weight: 700, kwWeight: 700, kwStyle: 'normal' },
        Bitter: { face: 'Bitter', kwFace: 'BitterIt', weight: 800, kwWeight: 800, kwStyle: 'italic' },
        'Press Start 2P': { face: 'PressStart2P', kwFace: 'PressStart2P', weight: 400, kwWeight: 400, kwStyle: 'normal' },
        Pangolin: { face: 'Pangolin', kwFace: 'Pangolin', weight: 400, kwWeight: 400, kwStyle: 'normal' },
      };
      const displaySpec = fontSpecs[DS?.typography?.display] || fontSpecs['Bebas Neue Cyrillic'];
      const sansSpec = fontSpecs[DS?.typography?.sans] || fontSpecs.Manrope;
      const kwSpec = fontSpecs[DS?.captionStyle?.keyword_font] || fontSpecs.Bitter;
      root.style.setProperty('--display-font', displaySpec.face);
      root.style.setProperty('--display-weight', String(displaySpec.weight));
      root.style.setProperty('--sans-font', sansSpec.face);
      root.style.setProperty('--sans-weight', String(sansSpec.weight));
      root.style.setProperty('--kw-font', kwSpec.kwFace);
      root.style.setProperty('--kw-weight', String(kwSpec.kwWeight));
      root.style.setProperty('--kw-style', kwSpec.kwStyle);
      root.setAttribute('data-display-face', displaySpec.face);
      root.setAttribute('data-sans-face', sansSpec.face);
      root.setAttribute('data-kw-face', kwSpec.kwFace);
      root.style.setProperty('--card-border-width', `${borderW}px`);
      root.style.setProperty('--card-border-color', borderColor);
      root.style.setProperty('--shadow-offset', `${shadowOffset}px`);
      const softBlur = cd.soft_shadow_blur !== undefined && cd.soft_shadow_blur !== null
        ? Math.max(2, Math.min(60, Number(cd.soft_shadow_blur)))
        : 20;
      const softOp = cd.soft_shadow_opacity !== undefined && cd.soft_shadow_opacity !== null
        ? Math.max(0.04, Math.min(0.8, Number(cd.soft_shadow_opacity)))
        : 0.20;
      root.style.setProperty('--soft-shadow-blur', `${softBlur}px`);
      root.style.setProperty('--soft-shadow-y', `${Math.max(4, Math.round(softBlur * 0.45))}px`);
      root.style.setProperty('--soft-shadow-card-blur', `${Math.max(4, Math.round(softBlur * 1.4))}px`);
      root.style.setProperty('--soft-shadow-bg', `rgba(10, 12, 18, ${softOp.toFixed(3)})`);
      root.style.setProperty('--soft-shadow-card-c1', `rgba(15, 16, 22, ${(softOp * 0.75).toFixed(3)})`);
      root.style.setProperty('--soft-shadow-card-c2', `rgba(15, 16, 22, ${(softOp * 0.40).toFixed(3)})`);
      root.setAttribute('data-shadow-style', shadowStyle);
      root.setAttribute('data-card-surface', cd.card_surface || 'solid');
      root.setAttribute('data-badge-style', cd.badge_style || 'solid');

      const cs = DS?.captionStyle || {};
      if (cs.font_size) {
        root.style.setProperty('--cap-size', `${cs.font_size}px`);
        root.style.setProperty('--cap-line', `${Math.round(Number(cs.font_size) * 1.185)}px`);
      }
      if (cs.keyword_size) root.style.setProperty('--cap-kw-size', `${cs.keyword_size}px`);
      if (cs.dark_keyword_color) root.style.setProperty('--dark-kw', cs.dark_keyword_color);
      root.style.setProperty('--kw-pill-bg-paper', DS?.backgrounds?.paper?.highlight_bg || 'rgba(120,120,130,.28)');
      root.style.setProperty('--kw-pill-bg-dark', DS?.backgrounds?.dark?.highlight_bg || 'rgba(120,120,130,.28)');
      root.style.setProperty('--kw-pill-bg-red', DS?.backgrounds?.alert?.highlight_bg || 'rgba(120,120,130,.28)');
      root.setAttribute('data-keyword-style', cs.keyword_style || 'italic_accent');

      root.style.setProperty('--accent', this.accent);
      root.style.setProperty('--accent-fill', this.accentFill || this.accent);
      root.style.setProperty('--accent-dark', this.dark);
      root.style.setProperty('--accent-soft', this.soft);
      root.style.setProperty('--accent-glow', this.glow);
      root.style.setProperty('--accent-badge-glow', this.badgeGlow);
      const glowColor = cd.shadow_glow_color || this.accent;
      const glowOpacity = cd.shadow_glow_opacity !== undefined ? Number(cd.shadow_glow_opacity) : 0.45;
      root.style.setProperty('--shadow-glow', rgba(glowColor, glowOpacity));
      // Aliases
      root.style.setProperty('--red', this.accent);
      root.style.setProperty('--red-dark', this.dark);
    },

    init() {
      if (DS) {
        this.set(defaultKey);
        return;
      }
      // 1. Check URL param: ?theme=cyan or ?accent=orange or ?color=%2300C8FF
      if (typeof window !== 'undefined' && window.location) {
        const q = new URLSearchParams(window.location.search);
        const urlTheme = q.get('theme') || q.get('accent') || q.get('color');
        if (urlTheme) {
          this.set(urlTheme);
          return;
        }
      }
      // 2. Check HTML data attribute: <html data-theme="cyan"> or <body data-accent="...">
      if (typeof document !== 'undefined') {
        const htmlTheme = document.documentElement.getAttribute('data-theme') || 
                          document.documentElement.getAttribute('data-accent') ||
                          document.body?.getAttribute('data-theme') ||
                          document.body?.getAttribute('data-accent');
        if (htmlTheme) {
          this.set(htmlTheme);
          return;
        }
      }
      // Default from design-system.json
      this.set(defaultKey);
    }
  };

  window.THEME = THEME;
  // Scene nodes are built by the next inline script, before DOMContentLoaded.
  if (typeof document !== 'undefined') THEME.init();
})();
