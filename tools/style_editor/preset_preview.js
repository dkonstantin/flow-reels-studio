(function () {
  'use strict';

  const STAGE_W = 270;
  const STAGE_H = 435;

  const DEFAULT_BG = {
    paper: { bg: '#F4F2EE', card: '#FFFFFF', ink: '#111111', mute: '#9A978F', dot_color: 'rgba(0,0,0,0.032)' },
    dark: { bg: '#0E0E12', card: '#1B1B1C', ink: '#FFFFFF', highlight: '#FFE600', highlight_bg: '#3F3F46', mute: '#BDBAA8', dot_color: 'rgba(255,255,255,0.035)' },
    alert: { bg: '#E62A14', card: '#FFFFFF', ink: '#FFFFFF', highlight: '#FFFFFF', highlight_bg: 'rgba(0,0,0,0.22)', mute: '#FFFFFF', dot_color: 'rgba(0,0,0,0.045)' },
  };

  const FONT_CSS_MAP = {
    'Bebas Neue Cyrillic': "'WizBebas', sans-serif",
    Manrope: "'WizManrope', sans-serif",
    'JetBrains Mono': "'WizMono', monospace",
    Caveat: "'WizCaveat', cursive",
    Bitter: "'WizBitter', serif",
    'Press Start 2P': "'WizPressStart2P', monospace",
    Pangolin: "'WizPangolin', cursive",
  };

  const KW_FONT_CSS_MAP = {
    'Bebas Neue Cyrillic': "'WizBebas', sans-serif",
    Manrope: "'WizManrope', sans-serif",
    'JetBrains Mono': "'WizMono', monospace",
    Caveat: "'WizCaveat', cursive",
    Bitter: "'WizBitterIt', serif",
    'Press Start 2P': "'WizPressStart2P', monospace",
    Pangolin: "'WizPangolin', cursive",
  };

  const SVG_NS = 'http://www.w3.org/2000/svg';

  function createMiniIcon(kind) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', '12');
    svg.setAttribute('height', '12');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2.4');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');
    const path = document.createElementNS(SVG_NS, 'path');
    if (kind === 'spark') {
      path.setAttribute('d', 'M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z');
    } else {
      path.setAttribute('d', 'M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z');
    }
    svg.appendChild(path);
    return svg;
  }

  function isPlainObject(v) {
    return !!v && typeof v === 'object' && !Array.isArray(v);
  }

  function deepMerge(target, source) {
    const out = isPlainObject(target) ? Object.assign({}, target) : {};
    if (!isPlainObject(source)) return out;
    Object.keys(source).forEach(key => {
      const val = source[key];
      if (isPlainObject(val) && isPlainObject(out[key])) {
        out[key] = deepMerge(out[key], val);
      } else if (Array.isArray(val)) {
        out[key] = val.slice();
      } else if (isPlainObject(val)) {
        out[key] = deepMerge({}, val);
      } else {
        out[key] = val;
      }
    });
    return out;
  }

  function toHex6(val, fallback) {
    const clean = String(val || '').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(clean)) return clean.toUpperCase();
    if (/^#[0-9a-fA-F]{3}$/.test(clean)) {
      return ('#' + clean[1] + clean[1] + clean[2] + clean[2] + clean[3] + clean[3]).toUpperCase();
    }
    return fallback;
  }

  function hexToRgb(hex) {
    const m = /^#([0-9a-fA-F]{6})$/.exec(toHex6(hex, '#111111'));
    if (!m) return [17, 17, 17];
    const n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }

  function relativeLuminance(hex) {
    const [r, g, b] = hexToRgb(hex).map(v => {
      const s = v / 255;
      return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  }

  function resolveDesignSpec(baseTokens, preset) {
    const base = isPlainObject(baseTokens) ? baseTokens : {};
    if (!preset || preset.id === '__studio__' || !isPlainObject(preset.design_patch)) {
      return deepMerge({}, base);
    }
    const merged = deepMerge(base, preset.design_patch);
    if (!preset.design_patch.active_theme && preset.default_theme) {
      merged.active_theme = preset.default_theme;
    }
    if (!preset.design_patch.default_template && preset.template) {
      merged.default_template = preset.template;
    }
    return merged;
  }

  function resolveColors(spec) {
    const palettes = isPlainObject(spec.palettes) ? spec.palettes : {};
    const active = String(spec.active_theme || 'red').trim();
    const pal = isPlainObject(palettes[active]) ? palettes[active] : {};
    const isHex = /^#[0-9a-fA-F]{6}$/.test(active);
    const accent = isHex ? active.toUpperCase() : toHex6(pal.accent, '#FD3820');
    const soft = pal.soft || '#FFF0EE';

    const bgs = isPlainObject(spec.backgrounds) ? spec.backgrounds : {};
    const paper = Object.assign({}, DEFAULT_BG.paper, bgs.paper || {});
    const dark = Object.assign({}, DEFAULT_BG.dark, bgs.dark || {});
    const alert = Object.assign({}, DEFAULT_BG.alert, bgs.alert || bgs.red || {});
    if (!bgs.alert?.bg && !bgs.red?.bg) {
      alert.bg = accent;
    }

    const allowed = Array.isArray(spec.animation_preferences?.backgrounds) && spec.animation_preferences.backgrounds.length
      ? spec.animation_preferences.backgrounds
      : ['paper', 'dark', 'red'];
    const primaryKey = allowed[0] || 'paper';
    const preferDark = primaryKey === 'dark';
    const preferRed = primaryKey === 'red';
    const canvas = preferDark ? dark : (preferRed ? alert : paper);
    const highlight = toHex6(dark.highlight, '#FFE600');

    const ag = isPlainObject(spec.accent_gradient) ? spec.accent_gradient : {};
    const accentFill = (ag.enabled && ag.color2)
      ? `linear-gradient(${Number(ag.angle) || 135}deg, ${accent}, ${toHex6(ag.color2, '#FF8A00')})`
      : accent;

    const card = isPlainObject(spec.card_defaults) ? spec.card_defaults : {};
    const caption = isPlainObject(spec.caption_style) ? spec.caption_style : {};
    const bgStyle = isPlainObject(spec.background_style) ? spec.background_style : {};
    const typo = isPlainObject(spec.typography) ? spec.typography : {};

    return {
      template: String(spec.default_template || 'tactile'),
      accent,
      accentFill,
      soft,
      highlight,
      paper,
      dark,
      red: alert,
      canvas,
      allowed,
      primaryKey,
      preferDark,
      preferRed,
      primary: { bg: canvas.bg, text: canvas.ink || '#111111' },
      card,
      caption,
      bgStyle,
      typo,
    };
  }

  function extractSwatches(baseTokens, preset) {
    const spec = resolveDesignSpec(baseTokens, preset);
    const c = resolveColors(spec);
    return [c.canvas.bg, c.accent, c.allowed.includes('dark') && !c.preferDark ? c.dark.bg : c.highlight];
  }

  function buildPatternStyle(c) {
    const pattern = c.bgStyle.pattern || 'grid';
    const opacity = c.bgStyle.opacity != null ? Number(c.bgStyle.opacity) : null;
    let dotCol = c.canvas.dot_color || (c.preferDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.055)');
    if (opacity != null && Number.isFinite(opacity)) {
      const alpha = Math.max(0.02, Math.min(0.28, opacity));
      dotCol = c.preferDark || c.preferRed
        ? `rgba(255,255,255,${alpha.toFixed(3)})`
        : `rgba(0,0,0,${alpha.toFixed(3)})`;
    }
    if (pattern === 'none') return { image: 'none', size: 'auto' };
    if (pattern === 'dots') {
      return {
        image: `radial-gradient(${dotCol} 1.6px, transparent 1.8px)`,
        size: '12px 12px',
      };
    }
    if (pattern === 'diagonal') {
      return {
        image: `repeating-linear-gradient(45deg, transparent, transparent 10px, ${dotCol} 10px, ${dotCol} 11px)`,
        size: 'auto',
      };
    }
    if (pattern === 'radial') {
      return {
        image: `radial-gradient(circle at 75% 22%, ${dotCol}, transparent 60%)`,
        size: 'cover',
      };
    }
    return {
      image: `linear-gradient(${dotCol} 1px, transparent 1px), linear-gradient(90deg, ${dotCol} 1px, transparent 1px)`,
      size: '16px 16px',
    };
  }

  function injectStyles() {
    if (document.getElementById('flowPresetPreviewStyles')) return;
    const style = document.createElement('style');
    style.id = 'flowPresetPreviewStyles';
    style.textContent = [
      "@font-face { font-family: 'WizBebas'; src: url('/fonts/BebasNeue-Cyrillic.ttf') format('truetype'); font-weight: 100 900; }",
      "@font-face { font-family: 'WizManrope'; src: url('/fonts/Manrope[wght].ttf') format('truetype'); font-weight: 200 800; }",
      "@font-face { font-family: 'WizMono'; src: url('/fonts/JetBrainsMono[wght].ttf') format('truetype'); font-weight: 100 800; }",
      "@font-face { font-family: 'WizCaveat'; src: url('/fonts/Caveat[wght].ttf') format('truetype'); font-weight: 100 900; }",
      "@font-face { font-family: 'WizPressStart2P'; src: url('/fonts/PressStart2P-Regular.ttf') format('truetype'); font-weight: 100 900; }",
      "@font-face { font-family: 'WizBitter'; src: url('/fonts/Bitter-ExtraBold.ttf') format('truetype'); font-weight: 100 900; }",
      "@font-face { font-family: 'WizBitterIt'; src: url('/fonts/Bitter-ExtraBoldItalic.ttf') format('truetype'); font-weight: 100 900; font-style: italic; }",
      "@font-face { font-family: 'WizPangolin'; src: url('/fonts/Pangolin-Regular.ttf') format('truetype'); font-weight: 100 900; }",
      `.fpv-frame{position:relative;width:var(--fpv-w,92px);height:var(--fpv-h,148px);border-radius:10px;overflow:hidden;border:1px solid rgba(255,255,255,0.16);background:#121318;flex-shrink:0;box-shadow:0 4px 12px rgba(0,0,0,0.28);}`,
      `.fpv-stage{position:absolute;top:0;left:0;width:${STAGE_W}px;height:${STAGE_H}px;transform:scale(var(--fpv-scale,0.34074));transform-origin:top left;padding:16px 15px 12px;display:flex;flex-direction:column;justify-content:space-between;box-sizing:border-box;overflow:hidden;font-family:'WizManrope',system-ui,sans-serif;user-select:none;}`,
      '.fpv-hdr{display:flex;align-items:center;justify-content:space-between;font-size:11px;font-weight:800;letter-spacing:0.08em;opacity:0.62;text-transform:uppercase;}',
      '.fpv-cap{font-size:21px;font-weight:800;line-height:1.15;letter-spacing:-0.02em;margin:8px 0 12px;}',
      '.fpv-body{display:flex;gap:10px;align-items:stretch;flex:1;min-height:0;}',
      '.fpv-rail{width:6px;display:flex;flex-direction:column;justify-content:space-around;align-items:center;border-radius:99px;background:rgba(128,128,128,0.26);padding:8px 0;}',
      '.fpv-rail i{display:block;width:10px;height:10px;border-radius:50%;background:currentColor;opacity:0.3;}',
      '.fpv-rail i.on{opacity:1;transform:scale(1.28);}',
      '.fpv-cards{flex:1;display:grid;grid-template-columns:1fr 1fr;grid-template-rows:auto auto;gap:10px;align-content:start;}',
      '.fpv-cards.is-rail{grid-template-columns:1fr;grid-template-rows:auto auto auto;}',
      '.fpv-box{padding:11px 10px;display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;gap:8px;min-height:76px;box-sizing:border-box;}',
      '.fpv-cards.is-rail .fpv-box{flex-direction:row;align-items:center;justify-content:flex-start;gap:11px;min-height:58px;padding:10px 12px;}',
      '.fpv-cards:not(.is-rail) .fpv-box.is-hero{grid-column:1 / -1;flex-direction:row;align-items:center;justify-content:flex-start;gap:11px;min-height:62px;}',
      '.fpv-badge{width:28px;height:28px;display:grid;place-items:center;flex-shrink:0;}',
      '.fpv-title{font-size:17px;line-height:1.05;letter-spacing:0.02em;font-weight:800;}',
      '.fpv-footer{display:flex;align-items:flex-end;justify-content:space-between;gap:8px;margin-top:8px;position:relative;min-height:58px;}',
      '.fpv-handle{font-size:12px;font-weight:700;line-height:1.25;opacity:0.86;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:150px;}',
      '.fpv-char{width:88px;height:88px;object-fit:cover;object-position:top center;border-radius:12px 12px 0 0;margin-bottom:-12px;flex-shrink:0;pointer-events:none;filter:drop-shadow(0 4px 12px rgba(0,0,0,0.3));}',
    ].join('\n');
    document.head.appendChild(style);
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function createMiniStage(baseTokens, preset, options) {
    injectStyles();
    const opts = options || {};
    const spec = resolveDesignSpec(baseTokens, preset);
    const c = resolveColors(spec);

    const frame = el('div', 'fpv-frame');
    const stage = el('div', 'fpv-stage');
    stage.style.backgroundColor = c.canvas.bg || '#F4F2EE';
    const pat = buildPatternStyle(c);
    stage.style.backgroundImage = pat.image;
    stage.style.backgroundSize = pat.size;
    stage.style.color = c.canvas.ink || '#111111';

    const topWrap = el('div');
    const hdr = el('div', 'fpv-hdr');
    hdr.appendChild(el('span', '', '01'));
    const isRail = c.template === 'explainer';
    hdr.appendChild(el('span', '', isRail ? 'RAIL' : 'BENTO'));
    topWrap.appendChild(hdr);

    const cap = el('div', 'fpv-cap');
    cap.style.fontFamily = FONT_CSS_MAP[c.typo.sans || 'Manrope'] || "'WizManrope', sans-serif";
    cap.appendChild(document.createTextNode('Яркий '));

    const kwSpan = el('span', '', 'акцент');
    const kwStyle = c.caption.keyword_style || 'italic_accent';
    const kwFontId = c.caption.keyword_font || 'Bitter';
    const kwFontCss = KW_FONT_CSS_MAP[kwFontId] || "'WizBitterIt', serif";
    const kwColor = c.preferDark
      ? toHex6(c.caption.dark_keyword_color || c.highlight, '#FFE600')
      : (c.preferRed ? '#FFFFFF' : c.accent);
    kwSpan.style.fontFamily = kwFontCss;
    if (kwFontId === 'Bitter') kwSpan.style.fontStyle = 'italic';

    if (kwStyle === 'highlight_pill') {
      const pillBg = c.preferDark
        ? toHex6(c.dark.highlight_bg, '#3F3F46')
        : (c.preferRed ? 'rgba(0,0,0,0.28)' : toHex6(c.paper.highlight_bg, '#E2E0DC'));
      const textOnPill = pillBg.startsWith('#') && relativeLuminance(pillBg) > 0.6
        ? '#111111'
        : kwColor;
      kwSpan.style.background = pillBg;
      kwSpan.style.color = textOnPill;
      kwSpan.style.padding = '0 6px';
      kwSpan.style.borderRadius = '5px';
    } else if (kwStyle === 'outline_box') {
      kwSpan.style.outline = `1.5px solid ${kwColor}`;
      kwSpan.style.padding = '0 5px';
      kwSpan.style.borderRadius = '4px';
      kwSpan.style.color = kwColor;
    } else {
      kwSpan.style.color = kwColor;
    }

    cap.appendChild(kwSpan);
    cap.appendChild(el('br'));
    cap.appendChild(document.createTextNode('в кадре'));
    topWrap.appendChild(cap);
    stage.appendChild(topWrap);

    const cd = c.card;
    const cardRadius = Math.max(4, Math.round(Number(cd.radius ?? 16) * 0.5));
    const rawBadgeRad = Number(cd.badge_radius ?? cd.radius ?? 16);
    const badgeRadius = rawBadgeRad >= 999 ? '999px' : `${Math.max(4, Math.round(rawBadgeRad * 0.5))}px`;
    const isGlass = Boolean(cd.glass) || cd.card_surface === 'glass';
    const cardFill = isGlass
      ? (c.preferDark ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.74)')
      : (c.preferRed ? '#FFFFFF' : (c.canvas.card || (c.preferDark ? '#1B1B1C' : '#FFFFFF')));
    const cardInk = c.preferDark
      ? toHex6(c.dark.card_ink, '#FFFFFF')
      : toHex6(c.canvas.card_ink, relativeLuminance(toHex6(cardFill, '#FFFFFF')) > 0.55 ? '#111111' : '#FFFFFF');
    const cardBorder = Number(cd.border_width || 0) > 0
      ? `${Math.max(1, Math.round(Number(cd.border_width) * 0.5))}px solid ${cd.border_color || '#111111'}`
      : (c.preferDark ? '1px solid rgba(255,255,255,0.14)' : '1px solid rgba(17,17,17,0.14)');
    const shStyle = cd.shadow_style || cd.shadow || 'halftone';
    let boxShadow = 'none';
    if (shStyle === 'halftone' || shStyle === 'hard') {
      const off = Math.max(2, Math.round(Number(cd.halftone_offset ?? 16) * 0.25));
      boxShadow = `${off}px ${off}px 0 ${cd.border_color || (c.preferDark ? 'rgba(255,255,255,0.22)' : 'rgba(17,17,17,0.8)')}`;
    } else if (shStyle === 'soft') {
      boxShadow = '0 6px 16px rgba(0,0,0,0.16)';
    } else if (shStyle === 'glow') {
      boxShadow = `0 0 18px ${cd.shadow_glow_color || c.accent}66`;
    }

    const bMode = cd.badge_style || 'solid';
    const hasPerScreenFill = [c.paper, c.dark, c.red].some(b => Boolean(b && (b.badge_fill || b.accent_badge_fill)));
    const hasPerScreenInk = [c.paper, c.dark, c.red].some(b => Boolean(b && (b.badge_ink || b.accent_badge_ink)));
    const resolveMiniBadge = isAcc => {
      const customFill = (isAcc ? c.canvas.accent_badge_fill : c.canvas.badge_fill) || (!hasPerScreenFill ? cd.badge_fill : '') || '';
      const customInk = (isAcc ? c.canvas.accent_badge_ink : c.canvas.badge_ink) || (!hasPerScreenInk ? cd.badge_ink : '') || '';
      const autoSolidBg = isAcc
        ? (c.preferDark ? '#111111' : c.accentFill)
        : (c.preferDark ? c.highlight : c.accentFill);
      const autoSolidFg = isAcc
        ? (c.preferDark ? '#FFFFFF' : '#FFFFFF')
        : (c.preferDark ? '#111111' : '#FFFFFF');
      const fillBg = customFill || autoSolidBg;
      const fillFg = customInk || (customFill
        ? (relativeLuminance(toHex6(customFill, '#111111')) > 0.55 ? '#111111' : '#FFFFFF')
        : autoSolidFg);
      if (bMode === 'soft_tint') {
        const bg = (c.preferDark || isAcc) ? 'rgba(255,255,255,0.14)' : c.soft;
        const fg = customInk || (c.preferDark ? c.highlight : c.accent);
        const border = `1px solid ${(c.preferDark || isAcc) ? 'rgba(255,255,255,0.22)' : `${c.accent}44`}`;
        return { bg, fg, border };
      }
      if (bMode === 'outline') {
        const fg = customInk || (c.preferDark ? c.highlight : c.accent);
        return { bg: 'transparent', fg, border: `1.5px solid ${fg}` };
      }
      if (bMode === 'minimal') {
        const fg = customInk || (c.preferDark ? c.highlight : c.accent);
        return { bg: 'transparent', fg, border: 'none' };
      }
      const border = bMode === 'bordered' ? `1.5px solid ${cd.border_color || '#111111'}` : 'none';
      return { bg: fillBg, fg: fillFg, border };
    };

    const displayCss = FONT_CSS_MAP[c.typo.display || 'Bebas Neue Cyrillic'] || "'WizBebas', sans-serif";

    const body = el('div', 'fpv-body');
    if (isRail) {
      const rail = el('div', 'fpv-rail');
      for (let i = 0; i < 3; i++) {
        const dot = el('i', i === 0 ? 'on' : '');
        if (i === 0) dot.style.color = c.preferDark ? c.highlight : c.accent;
        rail.appendChild(dot);
      }
      body.appendChild(rail);
    }

    const cardsWrap = el('div', `fpv-cards${isRail ? ' is-rail' : ''}`);
    const cardSpecs = [
      { label: 'КАРТОЧКИ', hero: true, accentCard: false, icon: 'zap' },
      { label: 'ИДЕЯ', hero: false, accentCard: false, icon: 'zap' },
      { label: 'СТАРТ', hero: false, accentCard: true, icon: 'spark' },
    ];

    for (const item of cardSpecs) {
      const box = el('div', `fpv-box${item.hero ? ' is-hero' : ''}`);
      if (item.accentCard) {
        const accBg = c.preferDark
          ? c.highlight
          : (c.preferRed ? '#141416' : (c.paper.accent_card || '#141416'));
        box.style.background = accBg;
        box.style.color = relativeLuminance(toHex6(accBg, '#141416')) > 0.55 ? '#111111' : '#FFFFFF';
      } else {
        box.style.background = cardFill;
        box.style.color = cardInk;
        if (isGlass) box.style.backdropFilter = 'blur(8px)';
      }
      box.style.borderRadius = `${cardRadius}px`;
      box.style.border = cardBorder;
      box.style.boxShadow = boxShadow;

      const badge = el('span', 'fpv-badge');
      badge.style.borderRadius = badgeRadius;
      const bSty = resolveMiniBadge(item.accentCard);
      badge.style.background = bSty.bg;
      badge.style.color = bSty.fg;
      badge.style.border = bSty.border;
      badge.appendChild(createMiniIcon(item.icon));

      const title = el('span', 'fpv-title', item.label);
      title.style.fontFamily = displayCss;

      box.appendChild(badge);
      box.appendChild(title);
      cardsWrap.appendChild(box);
    }

    body.appendChild(cardsWrap);
    stage.appendChild(body);

    const footer = el('div', 'fpv-footer');
    const brandText = String(opts.brandHandle || spec.brand?.handle || '@studio').trim() || '@studio';
    footer.appendChild(el('div', 'fpv-handle', brandText));

    const charUrl = String(opts.charUrl || '').trim();
    if (charUrl) {
      const img = el('img', 'fpv-char');
      img.src = charUrl;
      img.alt = '';
      footer.appendChild(img);
    }
    stage.appendChild(footer);

    frame.appendChild(stage);
    return frame;
  }

  function formatFacts(baseTokens, preset, gifStyles) {
    const spec = resolveDesignSpec(baseTokens, preset);
    const c = resolveColors(spec);
    const tpl = c.template === 'explainer' ? 'Explainer Rail' : 'Tactile Kinetic';
    const bgNames = { paper: 'Светлый', dark: 'Тёмный', red: 'Акцент' };
    const bgLabel = c.allowed.length === 1
      ? (bgNames[c.allowed[0]] || 'Свой фон')
      : `${c.allowed.length} фона`;
    const gifId = spec.animation_preferences?.style || 'illustration';
    const customDir = String(spec.animation_preferences?.direction || '').trim();
    const matchedGif = Array.isArray(gifStyles) ? gifStyles.find(g => g.id === gifId) : null;
    const gifLabel = customDir
      ? 'Свой стиль GIF'
      : (matchedGif?.name || matchedGif?.label || gifId);
    return `${tpl} · ${bgLabel} · ${gifLabel}`;
  }

  window.FlowPresetPreview = {
    resolveDesignSpec,
    resolveColors,
    extractSwatches,
    createMiniStage,
    formatFacts,
  };
})();
