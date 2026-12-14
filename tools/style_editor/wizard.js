'use strict';

(() => {
  const byId = id => document.getElementById(id);

  async function request(url, payload) {
    const res = await fetch(url, payload === undefined ? {} : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json();
    if (!res.ok) throw Error(data.error || 'Ошибка запроса');
    return data;
  }

  function readMediaDataUrl(file, maxMb, errText) {
    if (file.size > maxMb * 1024 * 1024) return Promise.reject(Error(errText));
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result);
      reader.onerror = () => reject(Error('Не удалось прочитать файл'));
      reader.readAsDataURL(file);
    });
  }

  const readImage = file => readMediaDataUrl(file, 8, 'Выберите изображение до 8 МБ');
  const readAudioBase64 = async file => (await readMediaDataUrl(file, 24, 'Выберите аудио до 24 МБ')).split(',')[1];

  const STUDIO_FONTS = [
    { id: 'Bebas Neue Cyrillic', label: 'BEBAS', css: "'WizBebas', sans-serif", weight: 400, size: '15px', spacing: '.04em', desc: 'Исходный акцидентный' },
    { id: 'Manrope', label: 'Manrope', css: "'WizManrope', sans-serif", weight: 800, desc: 'ExtraBold 800 · Современный гротеск' },
    { id: 'JetBrains Mono', label: 'Mono', css: "'WizMono', monospace", weight: 700, desc: 'Исходный моноширинный' },
    { id: 'Caveat', label: 'Caveat', css: "'WizCaveat', cursive", weight: 700, size: '15px', desc: 'Исходный рукописный' },
    { id: 'Bitter', label: 'Bitter', css: "'WizBitter', serif", kwCss: "'WizBitterIt', serif", weight: 800, kwWeight: 800, kwStyle: 'italic', desc: 'ExtraBold 800 / Italic · Массивный, декоративный' },
    { id: 'Press Start 2P', label: 'Press Start', css: "'WizPressStart2P', monospace", weight: 400, size: '10px', desc: 'Regular 400 · Пиксельный, ретро' },
    { id: 'Pangolin', label: 'Pangolin', css: "'WizPangolin', cursive", weight: 400, size: '14.5px', desc: 'Regular 400 · Рукописный, неформальный' },
  ];

  const STUDIO_FONT_IDS = new Set(STUDIO_FONTS.map(f => f.id));
  const normalizeFontChoice = (val, fallback) => (STUDIO_FONT_IDS.has(val) ? val : fallback);
  const FONT_FAMILY_CSS = Object.fromEntries(STUDIO_FONTS.map(f => [f.id, f.css]));

  function renderFontPills() {
    const groups = [
      { id: 'fontPills', attr: 'data-font', italicMode: false },
      { id: 'sansFontPills', attr: 'data-sans', italicMode: false },
      { id: 'keywordFontPills', attr: 'data-kwfont', italicMode: true },
      { id: 'letteringFontPills', attr: 'data-lfont', italicMode: false },
    ];
    for (const grp of groups) {
      const box = byId(grp.id);
      if (!box) continue;
      box.replaceChildren();
      for (const f of STUDIO_FONTS) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'choice-pill font-sample';
        btn.setAttribute(grp.attr, f.id);
        btn.textContent = f.label;
        btn.title = `${f.id} (${f.desc})`;
        const w = grp.italicMode ? (f.kwWeight ?? f.weight) : f.weight;
        const st = grp.italicMode ? (f.kwStyle || 'normal') : 'normal';
        btn.style.fontFamily = grp.italicMode ? (f.kwCss || f.css) : f.css;
        btn.style.fontWeight = String(w);
        btn.style.fontStyle = st;
        btn.style.setProperty('--pill-fw', String(w));
        if (f.size) btn.style.fontSize = f.size;
        if (f.spacing) btn.style.letterSpacing = f.spacing;
        box.append(btn);
      }
    }
  }

  const WELCOME_STEP = 0;
  const STYLE_STEP = 2;
  const GIF_STEP = 3;
  const CHAR_STEP = 4;
  const VOICE_STEP = 5;
  const DONE_STEP = 6;
  const FORM_STEPS = [CHAR_STEP, STYLE_STEP, GIF_STEP, VOICE_STEP, DONE_STEP];
  const ORDERED_STEPS = [WELCOME_STEP, CHAR_STEP, STYLE_STEP, GIF_STEP, VOICE_STEP, DONE_STEP];
  const TOTAL_STEPS = FORM_STEPS.length;

  const STYLE_PRESETS_ENABLED = true;
  let presets = [];
  let gifStyles = [];
  let baseTokens = {};
  let adminData = {};
  let onboardingState = { setupComplete: true, reelsCount: 0 };
  let currentStep = STYLE_STEP;
  const emptyPoseItem = () => ({
    imageDataUrl: '',
    detected: false,
    adjusted: false,
    width: 0,
    height: 0,
    calibration: window.FlowMouthEditor?.defaultCalibration() || null,
    testCache: null,
  });
  let poseItems = Array.from({ length: 4 }, emptyPoseItem);
  let uploadedPoses = [null, null, null, null];
  let uploadedNewSkin = false;
  let wizardMouthEditor = null;
  let initialPreviewSeekDone = false;
  let draftReady = false;
  let savedStyleSnapshot = '';
  let isStyleDirty = false;
  let saveMsgTimer = 0;
  let knownTokensVersion = '';
  let isSelfSaving = false;
  let pendingExternalData = null;
  let externalSyncBusy = false;

  let wizElevenVoices = [];
  let wizElevenLoading = false;
  let wizElevenVoicesLoaded = false;

  const DRAFT_STORAGE_KEY = 'flow_wizard_style_draft_v1';
  const STYLE_DRAFT_KEYS = [
    'presetId', 'template', 'activeTheme', 'accentGradEnabled', 'accentGradColor2', 'accentGradAngle',
    'backgrounds', 'allowedBackgrounds',
    'radius', 'badgeRadius', 'badgeStyle', 'badgeFill', 'badgeInk',
    'cardSurface', 'cardOpacity', 'cardGap', 'autoBadges', 'autoHighlight',
    'shadowStyle', 'shadowGlowColor', 'shadowGlowOpacity', 'softShadowBlur', 'softShadowOpacity',
    'kpiColor', 'stampColor', 'stampBg', 'stampTextColor', 'arrowColor',
    'halftoneOffset', 'borderWidth', 'borderColor',
    'pattern', 'patternSize', 'patternOpacity', 'grainOpacity', 'vignetteOpacity',
    'whiteGlowColor', 'glowOpacity', 'alertGlowOpacity', 'outroGlowColor', 'outroGlowOpacity',
    'displayFont', 'sansFont', 'letteringFont', 'letteringSize', 'letteringRot', 'letteringColor',
    'keywordStyle', 'keywordFont', 'captionSize',
    'arrows', 'stamps', 'iconsEnabled', 'clicks', 'handLettering', 'showHeader', 'showBrand', 'transition',
    'gifStyle', 'gifDirection', 'mediaMode', 'styleMix', 'imageDirection', 'gifAllowed', 'gifMode',
    'ctaProfileMode', 'ctaBg', 'ctaCardBg', 'ctaBarBg', 'ctaButtonBg', 'ctaDoneBg', 'ctaBadgeBg', 'ctaConfetti',
    'brandName', 'brandHandle', 'brandTelegramUrl', 'brandTelegramBot',
    'characterMode', 'skinId', 'gifCount', 'voiceMode', 'lumeanTemplate', 'elevenlabsVoiceId',
  ];

  const state = {
    presetId: 'tactile-signature',
    template: 'tactile',
    activeTheme: 'red',
    accentGradEnabled: false,
    accentGradColor2: '#FF8A00',
    accentGradAngle: 135,
    backgrounds: {},
    allowedBackgrounds: ['paper', 'dark', 'red'],
    radius: 16,
    badgeRadius: 16,
    badgeStyle: 'solid',
    badgeFill: '',
    badgeInk: '',
    cardSurface: 'solid',
    cardOpacity: 1,
    cardGap: 24,
    autoBadges: true,
    autoHighlight: true,
    shadowStyle: 'halftone',
    shadowGlowColor: '',
    shadowGlowOpacity: 0.45,
    softShadowBlur: 20,
    softShadowOpacity: 0.20,
    kpiColor: '',
    stampColor: '',
    stampBg: '',
    stampTextColor: '',
    arrowColor: '',
    halftoneOffset: 18,
    borderWidth: 0,
    borderColor: '#111111',
    pattern: 'grid',
    patternSize: 36,
    patternOpacity: 0.15,
    grainOpacity: 0.5,
    vignetteOpacity: 0.14,
    whiteGlowColor: '',
    glowOpacity: 0.18,
    alertGlowOpacity: 0.18,
    outroGlowColor: '',
    outroGlowOpacity: 0.08,
    displayFont: 'Bebas Neue Cyrillic',
    sansFont: 'Manrope',
    letteringFont: 'Caveat',
    letteringSize: 58,
    letteringRot: -4.5,
    letteringColor: '',
    keywordStyle: 'italic_accent',
    keywordFont: 'Bitter',
    captionSize: 58,
    arrows: true,
    stamps: true,
    iconsEnabled: true,
    clicks: true,
    handLettering: true,
    showHeader: true,
    showBrand: true,
    transition: 'animated',
    ctaProfileMode: 'link_input',
    ctaBg: '',
    ctaCardBg: '',
    ctaBarBg: '',
    ctaButtonBg: '',
    ctaDoneBg: '',
    ctaBadgeBg: '',
    ctaConfetti: true,
    ctaPreviewPlatform: 'instagram',
    brandName: 'МОЯ СТУДИЯ',
    brandHandle: '@studio',
    brandTelegramUrl: '',
    brandTelegramBot: '',
    characterMode: 'skin',
    skinId: '',
    gifStyle: 'illustration',
    gifDirection: '',
    mediaMode: 'gif',
    styleMix: 'mix',
    imageDirection: '',
    gifAllowed: ['character', 'text', 'diagrams', 'interfaces', 'photo'],
    gifCount: 8,
    gifMode: 'manual',
    musicPath: '',
    musicName: '',
    musicPendingBase64: '',
    musicPendingUrl: '',
    musicRemoved: false,
    voiceMode: 'manual',
    lumeanTemplate: 'Константин',
    elevenlabsVoiceId: '',
    voiceApiKey: '',
    kieApiKey: '',
    previewBg: '',
    activeTab: 'base',
  };
  const wizardMusicAudio = new Audio();
  const ALLOWED_UI_CHIPS = ['character', 'text', 'diagrams', 'interfaces', 'photo'];

  function normalizeGifAllowed(rawAllowed) {
    if (Array.isArray(rawAllowed)) {
      const s = new Set(rawAllowed);
      if (s.has('charts')) s.add('diagrams');
      if (s.has('icons')) s.add('objects');
      return ALLOWED_UI_CHIPS.filter(k => s.has(k));
    }
    return [...ALLOWED_UI_CHIPS];
  }

  const ICON_ZAP_MINI = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/></svg>';
  const ICON_SPARK_MINI = '<svg viewBox="0 0 24 24" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/></svg>';

  function normalizeHex(raw) {
    const clean = String(raw || '').trim().replace(/^#/, '');
    if (/^[0-9a-fA-F]{6}$/.test(clean)) return '#' + clean.toUpperCase();
    if (/^[0-9a-fA-F]{3}$/.test(clean)) {
      return '#' + clean.split('').map(c => c + c).join('').toUpperCase();
    }
    return null;
  }

  function toHex6(color, fallback = '#111111') {
    const raw = String(color || '').trim();
    const hex = normalizeHex(raw);
    if (hex) return hex;
    const m = raw.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) {
      return '#' + [m[1], m[2], m[3]]
        .map(n => Math.max(0, Math.min(255, Number(n))).toString(16).padStart(2, '0'))
        .join('').toUpperCase();
    }
    return fallback;
  }

  function inferPatternOpacity(bgs) {
    const sample = bgs?.paper?.dot_color || bgs?.dark?.dot_color || bgs?.alert?.dot_color || '';
    const m = String(sample).match(/rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([0-9.]+)\s*\)/i);
    if (m) {
      const alpha = Number(m[1]);
      if (Number.isFinite(alpha)) {
        return Math.max(0, Math.min(1, Math.round((alpha / 0.28) * 100) / 100));
      }
    }
    return 0.16;
  }

  function applyPatternOpacityToBgs(opacity) {
    state.patternOpacity = Math.max(0, Math.min(1, Number(opacity) || 0));
    const alpha = Number((state.patternOpacity * 0.28).toFixed(3));
    const defaultsRgb = { paper: '0,0,0', dark: '255,255,255', alert: '0,0,0' };
    for (const key of ['paper', 'dark', 'alert']) {
      const bucket = ensureBgBucket(key);
      const m = String(bucket.dot_color || '').match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
      const rgb = m ? `${m[1]},${m[2]},${m[3]}` : defaultsRgb[key];
      bucket.dot_color = `rgba(${rgb},${alpha})`;
    }
  }

  let lastSeekScreen = '';

  function syncSeekTrack() {
    const t = byId('releaseTime');
    if (!t) return;
    const max = Number(t.max) || 0;
    const val = Number(t.value) || 0;
    const pct = max > 0 ? Math.max(0, Math.min(100, (val / max) * 100)) : 0;
    t.style.setProperty('--seek-pct', pct.toFixed(1) + '%');

    const sceneIdx = val >= 270 ? 3 : val >= 180 ? 2 : val >= 90 ? 1 : 0;
    byId('previewSceneSwitch')?.querySelectorAll('[data-scene-idx]').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.sceneIdx) === sceneIdx);
    });
    const curScreen = getActiveEditScreen();
    if (!state.previewBg && curScreen !== lastSeekScreen) {
      lastSeekScreen = curScreen;
      syncScreenColorControls();
    }
  }

  function syncRangeTrack(inputEl, outputEl, suffix) {
    if (!inputEl) return;
    const min = Number(inputEl.min || 0);
    const max = Number(inputEl.max || 100);
    const val = Number(inputEl.value || 0);
    const pct = max > min ? ((val - min) / (max - min)) * 100 : 0;
    inputEl.style.setProperty('--range-pct', Math.max(0, Math.min(100, pct)).toFixed(1) + '%');
    if (outputEl) outputEl.textContent = `${val}${suffix}`;
  }

  const player = releasePlayer(
    msg => { const el = byId('playerStatus'); if (el) el.textContent = msg; },
    () => {
      const pStatus = byId('playerStatus');
      if (pStatus) pStatus.textContent = '';
      if (!initialPreviewSeekDone) {
        initialPreviewSeekDone = true;
        player.seek(36);
      }
      syncSeekTrack();
    }
  );

  function selectedPortraitUrl() {
    if (state.characterMode === 'none') return '';
    if (state.characterMode === 'new_skin' && uploadedPoses[0]) return uploadedPoses[0];
    const skin = (adminData.skins || []).find(s => s.id === state.skinId);
    if (skin?.poses?.[0]?.image) return skin.poses[0].image;
    return adminData.portrait_url || '';
  }

  function buildFramePayload() {
    const autoBg = state.allowedBackgrounds[0] === 'dark'
      ? 'dark'
      : (!state.allowedBackgrounds.includes('paper') ? state.allowedBackgrounds[0] : undefined);
    const darkHighlight = state.backgrounds?.dark?.highlight;
    const portrait = selectedPortraitUrl();
    const hasCharAsset = Boolean(portrait || adminData.portrait_url || (adminData.skins || []).length);
    const isRealVideo = state.characterMode === 'real_video';
    const cardOpacityVal = (state.cardSurface === 'solid' && state.cardOpacity >= 0.999)
      ? ''
      : Number(state.cardOpacity.toFixed(2));
    return {
      presetId: state.presetId,
      active_theme: state.activeTheme,
      accent_gradient: state.accentGradEnabled
        ? { enabled: true, color2: state.accentGradColor2, angle: state.accentGradAngle }
        : { enabled: false },
      default_template: state.template,
      default_speaker_mode: isRealVideo ? 'real_video' : (state.characterMode === 'none' ? 'none' : 'character'),
      preview_template: state.template,
      preview_background: state.previewBg || autoBg,
      preview_character_url: isRealVideo ? '' : portrait,
      preview_speaker_video: isRealVideo
        ? {
            enabled: true,
            preview_only: !state.speakerSampleUrl,
            preview_url: state.speakerSampleUrl || '',
            zoom: 1.0,
            pos_x: 50,
            pos_y: 22,
          }
        : { enabled: false },
      character_defaults: {
        enabled: !isRealVideo && state.characterMode !== 'none' && hasCharAsset,
      },
      backgrounds: state.backgrounds,
      background_style: {
        pattern: state.pattern,
        pattern_size: state.patternSize,
        pattern_opacity: Number(state.patternOpacity.toFixed(2)),
        grain_opacity: Number(state.grainOpacity.toFixed(2)),
        vignette_opacity: Number(state.vignetteOpacity.toFixed(2)),
        white_glow_color: state.whiteGlowColor,
        dark_white_glow_opacity: Number(resolveScreenBgGlow('dark').opacity.toFixed(2)),
        alert_white_glow_opacity: Number(resolveScreenBgGlow('alert').opacity.toFixed(2)),
        outro_glow_color: state.outroGlowColor,
        outro_glow_opacity: Number(state.outroGlowOpacity.toFixed(2)),
      },
      typography: {
        display: state.displayFont,
        sans: state.sansFont,
      },
      lettering_defaults: {
        font: state.letteringFont,
        size_px: state.letteringSize,
        rot_deg: state.letteringRot,
        color: state.letteringColor,
      },
      card_defaults: {
        radius: state.radius,
        sticker_card_radius: state.radius,
        badge_radius: state.badgeRadius,
        badge_style: state.badgeStyle,
        badge_fill: state.badgeFill,
        badge_ink: state.badgeInk,
        card_surface: state.cardSurface,
        card_opacity: cardOpacityVal,
        gap: state.cardGap,
        auto_badges: state.autoBadges,
        auto_highlight: state.autoHighlight,
        hand_lettering: state.handLettering,
        shadow_style: state.shadowStyle,
        shadow_glow_color: state.shadowGlowColor,
        shadow_glow_opacity: Number(state.shadowGlowOpacity.toFixed(2)),
        soft_shadow_blur: Math.round(state.softShadowBlur),
        soft_shadow_opacity: Number(state.softShadowOpacity.toFixed(2)),
        kpi_color: state.kpiColor,
        stamp_color: state.stampColor,
        stamp_bg: state.stampBg,
        stamp_text_color: state.stampTextColor,
        halftone_offset: state.halftoneOffset,
        border_width: state.borderWidth,
        border_color: state.borderColor,
      },
      arrow_defaults: {
        color: state.arrowColor,
      },
      caption_style: {
        keyword_style: state.keywordStyle,
        keyword_font: state.keywordFont,
        font_size: state.captionSize,
        ...(darkHighlight ? { dark_keyword_color: darkHighlight } : {}),
      },
      animation_preferences: {
        backgrounds: state.allowedBackgrounds,
        transition: state.transition,
        arrows: state.arrows,
        stamps: state.stamps,
        icons: state.iconsEnabled,
        clicks: state.clicks,
        show_header: state.showHeader !== false,
        show_brand: state.showBrand !== false,
        style: state.gifStyle || 'illustration',
        media_mode: state.mediaMode || 'gif',
        style_mix: state.gifStyleMix === 'strict' ? 'strict' : 'mix',
        direction: (state.gifDirection || '').trim(),
        image_direction: (state.imageDirection || '').trim(),
        allowed: [...new Set([
          ...(Array.isArray(state.gifAllowed) ? state.gifAllowed : []),
          ...(Array.isArray(state.gifAllowed) && state.gifAllowed.includes('diagrams') ? ['charts'] : []),
          'objects', 'icons', 'arrows',
        ])],
      },
      cta: {
        profile_mode: state.ctaProfileMode,
        bg: state.ctaBg,
        card_bg: state.ctaCardBg,
        bar_bg: state.ctaBarBg,
        button_bg: state.ctaButtonBg,
        done_bg: state.ctaDoneBg,
        badge_bg: state.ctaBadgeBg,
        confetti: state.ctaConfetti,
        preview_platform: state.ctaPreviewPlatform,
      },
      brand: {
        name: state.brandName || 'МОЯ СТУДИЯ',
        handle: state.brandHandle || '@studio',
        telegram_url: state.brandTelegramUrl,
        telegram_bot: state.brandTelegramBot,
      },
    };
  }

  function serializeStyleDraft() {
    const out = {};
    for (const k of STYLE_DRAFT_KEYS) out[k] = state[k];
    return JSON.stringify(out);
  }

  function hasEphemeralChanges() {
    return Boolean(
      state.musicPendingBase64
      || state.musicRemoved
      || state.voiceApiKey.trim()
      || (state.characterMode === 'new_skin' && uploadedPoses.some(Boolean))
    );
  }

  function updateSaveFooterUI(customMsg = '', tone = '') {
    const styleBtn = byId('saveStyleBtn');
    const discardBtn = byId('discardDraftBtn');
    const status = byId('wizardSaveStatus');
    if (styleBtn) {
      styleBtn.hidden = currentStep === VOICE_STEP || currentStep === DONE_STEP || currentStep === WELCOME_STEP || (currentStep !== STYLE_STEP && !isStyleDirty);
      styleBtn.classList.toggle('has-changes', isStyleDirty);
    }
    if (discardBtn) discardBtn.hidden = !isStyleDirty;
    if (!status) return;
    if (customMsg) {
      status.textContent = customMsg;
      status.classList.toggle('is-ok', tone === 'ok');
      status.classList.toggle('is-dirty', tone === 'dirty');
    } else if (isStyleDirty) {
      status.textContent = 'Есть несохранённые правки';
      status.classList.remove('is-ok');
      status.classList.add('is-dirty');
    } else if (!status.classList.contains('is-ok')) {
      status.textContent = '';
      status.classList.remove('is-dirty');
    }
  }

  function syncDraftPersistence() {
    if (!draftReady) return;
    const nowJson = serializeStyleDraft();
    const fieldsDirty = nowJson !== savedStyleSnapshot;
    isStyleDirty = fieldsDirty || hasEphemeralChanges();
    try {
      if (fieldsDirty) {
        localStorage.setItem(DRAFT_STORAGE_KEY, JSON.stringify({
          baseHash: savedStyleSnapshot,
          step: currentStep,
          data: JSON.parse(nowJson),
        }));
      } else {
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      }
    } catch { /* ignore storage quota errors */ }
    clearTimeout(saveMsgTimer);
    updateSaveFooterUI();
  }

  function refreshLivePreview() {
    syncDraftPersistence();
    player.update(buildFramePayload);
  }

  function ensureBgBucket(key) {
    const defaults = {
      paper: { bg: '#F4F2EE', card: '#FFFFFF', ink: '#111111' },
      dark: { bg: '#0E0E12', card: '#1B1B1C', ink: '#FFFFFF', highlight: '#FFE600' },
      alert: { bg: '#E62A14', ink: '#FFFFFF', highlight: '#FFFFFF' },
    };
    if (!state.backgrounds || typeof state.backgrounds !== 'object') state.backgrounds = {};
    if (!state.backgrounds[key] || typeof state.backgrounds[key] !== 'object') {
      state.backgrounds[key] = { ...(defaults[key] || {}) };
    } else {
      state.backgrounds[key] = { ...(defaults[key] || {}), ...state.backgrounds[key] };
    }
    return state.backgrounds[key];
  }

  const SCREEN_META = {
    paper: { key: 'paper', pbg: 'paper', label: 'Светлый', bgFlag: 'paper' },
    dark:  { key: 'dark',  pbg: 'dark',  label: 'Тёмный',  bgFlag: 'dark' },
    alert: { key: 'alert', pbg: 'red',   label: 'Акцентный', bgFlag: 'red' },
  };

  function bgModeToScreenKey(bg) {
    return (bg === 'red' || bg === 'alert') ? 'alert' : bg === 'dark' ? 'dark' : 'paper';
  }

  function getActiveEditScreen() {
    if (state.previewBg) return bgModeToScreenKey(state.previewBg);
    const f = Number(byId('releaseTime')?.value || 0);
    const allowed = state.allowedBackgrounds.length ? state.allowedBackgrounds : ['paper', 'dark', 'red'];
    if (f >= 270) {
      const rawCta = state.ctaBg || (allowed.includes('paper') ? 'paper' : allowed[0]);
      return bgModeToScreenKey(rawCta);
    }
    const rawSceneBg = f >= 180 ? 'red' : f >= 90 ? 'dark' : 'paper';
    if (allowed.includes(rawSceneBg)) return bgModeToScreenKey(rawSceneBg);
    return bgModeToScreenKey(allowed.includes('dark') ? 'dark' : allowed[0]);
  }

  let inspBadgeContext = '';

  function resolveScreenPropHex(screenKey, prop) {
    const accentHex = resolveAccentHex(state.activeTheme);
    const paper = state.backgrounds?.paper || {};
    const dark = state.backgrounds?.dark || {};
    const alertBg = state.backgrounds?.alert || {};
    const paperInk = toHex6(paper.ink, '#111111');
    const paperCard = toHex6(paper.card, '#FFFFFF');
    const darkCard = toHex6(dark.card, '#1B1B1C');
    const darkHl = toHex6(dark.highlight, '#FFE600');
    const alertInk = toHex6(alertBg.ink, '#FFFFFF');
    const paperAccentCard = toHex6(paper.accent_card || darkCard, '#141416');
    const darkAccentCard = toHex6(dark.accent_card || darkHl, darkHl);
    const alertAccentCard = toHex6(alertBg.accent_card, '#111111');
    const autoInkFor = bgHex => (relativeLuminance(bgHex) > 0.55 ? '#111111' : '#FFFFFF');
    const map = {
      paper: {
        bg: toHex6(paper.bg, '#F4F2EE'),
        ink: paperInk,
        highlight: toHex6(paper.highlight || accentHex, accentHex),
        highlight_bg: toHex6(paper.highlight_bg, '#D3D2D5'),
        mute: toHex6(paper.mute, '#9A978F'),
        card: paperCard,
        card_ink: toHex6(paper.card_ink, autoInkFor(paperCard)),
        accent_card: paperAccentCard,
        accent_card_ink: toHex6(paper.accent_card_ink, autoInkFor(paperAccentCard)),
      },
      dark: {
        bg: toHex6(dark.bg, '#0E0E12'),
        ink: toHex6(dark.ink, '#FFFFFF'),
        highlight: darkHl,
        highlight_bg: toHex6(dark.highlight_bg, '#3F3F46'),
        mute: toHex6(dark.mute, '#BDBAA8'),
        card: darkCard,
        card_ink: toHex6(dark.card_ink, '#FFFFFF'),
        accent_card: darkAccentCard,
        accent_card_ink: toHex6(dark.accent_card_ink, autoInkFor(darkAccentCard)),
      },
      alert: {
        bg: toHex6(alertBg.bg, '#E62A14'),
        ink: alertInk,
        highlight: toHex6(alertBg.highlight || alertInk, '#FFFFFF'),
        highlight_bg: toHex6(alertBg.highlight_bg, '#B84A42'),
        mute: toHex6(alertBg.mute, '#FFFFFF'),
        card: toHex6(alertBg.card, '#FFFFFF'),
        card_ink: toHex6(alertBg.card_ink, autoInkFor(toHex6(alertBg.card, '#FFFFFF'))),
        accent_card: alertAccentCard,
        accent_card_ink: toHex6(alertBg.accent_card_ink, autoInkFor(alertAccentCard)),
      },
    };
    return map[screenKey]?.[prop] || '#111111';
  }

  function resolveScreenBgGlow(screenKey) {
    const bucket = state.backgrounds?.[screenKey] || {};
    const accentHex = resolveAccentHex(state.activeTheme);
    const legacyCol = state.whiteGlowColor || '#FFFFFF';
    const hasCustomLegacyCol = legacyCol.toUpperCase() !== '#FFFFFF';
    const legacyOp = screenKey === 'paper'
      ? (hasCustomLegacyCol ? state.glowOpacity : 0)
      : (screenKey === 'alert' ? (state.alertGlowOpacity ?? state.glowOpacity) : state.glowOpacity);
    const opacity = bucket.glow_opacity != null ? Number(bucket.glow_opacity) : legacyOp;
    const defaultCol = bucket.glow_color || state.whiteGlowColor || (screenKey === 'paper' ? accentHex : '#FFFFFF');
    return {
      color: toHex6(defaultCol, '#FFFFFF'),
      opacity: Math.max(0, Math.min(0.6, Number.isFinite(opacity) ? opacity : 0)),
      isCustom: Boolean(bucket.glow_color || bucket.glow_opacity != null),
    };
  }

  function resolveScreenShadow(screenKey) {
    const bucket = state.backgrounds?.[screenKey] || {};
    const accentHex = resolveAccentHex(state.activeTheme);
    const overrideStyle = bucket.shadow_style || '';
    const style = overrideStyle || state.shadowStyle || 'halftone';
    const glowColorRaw = bucket.shadow_glow_color || state.shadowGlowColor || '';
    const glowOpacity = bucket.shadow_glow_opacity != null ? Number(bucket.shadow_glow_opacity) : state.shadowGlowOpacity;
    const softBlur = bucket.soft_shadow_blur != null ? Number(bucket.soft_shadow_blur) : state.softShadowBlur;
    const softOpacity = bucket.soft_shadow_opacity != null ? Number(bucket.soft_shadow_opacity) : state.softShadowOpacity;
    return {
      overrideStyle,
      style,
      glowColorRaw,
      glowColorHex: toHex6(glowColorRaw || accentHex, accentHex),
      glowOpacity: Math.max(0.05, Math.min(1, Number.isFinite(glowOpacity) ? glowOpacity : 0.45)),
      softBlur: Math.max(4, Math.min(44, Number.isFinite(softBlur) ? softBlur : 20)),
      softOpacity: Math.max(0.08, Math.min(0.6, Number.isFinite(softOpacity) ? softOpacity : 0.20)),
    };
  }

  function resolveStampTokenPreview(rawToken, fallbackHex) {
    const accentHex = resolveAccentHex(state.activeTheme);
    const darkHlHex = toHex6(state.backgrounds?.dark?.highlight, '#FFE600');
    if (rawToken === 'accent') return accentHex;
    if (rawToken === 'yellow') return darkHlHex;
    return toHex6(rawToken, fallbackHex);
  }

  function resolveScreenStamp(screenKey) {
    const bucket = state.backgrounds?.[screenKey] || {};
    const accentHex = resolveAccentHex(state.activeTheme);
    const darkHlHex = toHex6(state.backgrounds?.dark?.highlight, '#FFE600');
    const borderToken = bucket.stamp_color !== undefined ? bucket.stamp_color : state.stampColor;
    const bgToken = bucket.stamp_bg !== undefined ? bucket.stamp_bg : state.stampBg;
    const textToken = bucket.stamp_text_color !== undefined ? bucket.stamp_text_color : state.stampTextColor;
    const autoBorderHex = screenKey === 'paper'
      ? (bucket.stamp_tone === 'yellow' ? darkHlHex : (bucket.stamp_tone === 'white' ? '#FFFFFF' : accentHex))
      : (bucket.stamp_tone === 'accent' ? accentHex : (bucket.stamp_tone === 'white' ? '#FFFFFF' : darkHlHex));
    const borderHex = resolveStampTokenPreview(borderToken, autoBorderHex);
    const autoBgHex = relativeLuminance(borderHex) > 0.42 ? '#18181D' : '#FFFFFF';
    const bgHex = bgToken === 'transparent' ? 'transparent' : toHex6(bgToken, autoBgHex);
    const textHex = resolveStampTokenPreview(textToken, borderHex);
    return { borderToken, bgToken, textToken, borderHex, bgHex, textHex };
  }

  function resolveScreenTokenChoice(screenKey, bucketKey, globalKey, autoHexFn) {
    const bucket = state.backgrounds?.[screenKey] || {};
    const hasPerScreen = ['paper', 'dark', 'alert'].some(k => Boolean(state.backgrounds?.[k]?.[bucketKey]));
    const token = bucket[bucketKey] !== undefined
      ? bucket[bucketKey]
      : (!hasPerScreen ? (state[globalKey] || '') : '');
    const autoHex = autoHexFn(screenKey);
    return {
      token,
      hex: resolveStampTokenPreview(token, autoHex),
      autoHex,
    };
  }

  function resolveScreenArrow(screenKey) {
    const accentHex = resolveAccentHex(state.activeTheme);
    const darkHlHex = toHex6(state.backgrounds?.dark?.highlight, '#FFE600');
    return resolveScreenTokenChoice(screenKey, 'arrow_color', 'arrowColor', k =>
      k === 'dark' ? darkHlHex : (k === 'alert' ? resolveScreenPropHex('alert', 'ink') : accentHex)
    );
  }

  function resolveScreenLettering(screenKey) {
    const darkHlHex = toHex6(state.backgrounds?.dark?.highlight, '#FFE600');
    return resolveScreenTokenChoice(screenKey, 'lettering_color', 'letteringColor', k =>
      k === 'dark' ? darkHlHex : (k === 'alert' ? resolveScreenPropHex('alert', 'ink') : resolveScreenPropHex('paper', 'ink'))
    );
  }

  function resolveScreenKpi(screenKey) {
    const darkHlHex = toHex6(state.backgrounds?.dark?.highlight, '#FFE600');
    return resolveScreenTokenChoice(screenKey, 'kpi_color', 'kpiColor', k =>
      k === 'dark' ? darkHlHex : (k === 'alert' ? resolveScreenPropHex('alert', 'highlight') : resolveScreenPropHex('paper', 'highlight'))
    );
  }

  function resolveScreenBorder(screenKey) {
    const bucket = state.backgrounds?.[screenKey] || {};
    const hasPerScreen = ['paper', 'dark', 'alert'].some(k => Boolean(state.backgrounds?.[k]?.border_color));
    const raw = bucket.border_color || (!hasPerScreen ? state.borderColor : '') || '';
    const autoColor = state.cardSurface === 'glass'
      ? (screenKey === 'dark' ? 'rgba(255,255,255,0.22)' : (screenKey === 'alert' ? 'rgba(255,255,255,0.28)' : '#111111'))
      : (screenKey === 'dark' ? 'rgba(255,255,255,0.22)' : '#111111');
    const effective = raw || autoColor;
    return {
      raw: bucket.border_color || '',
      effective,
      hex: toHex6(effective, '#111111'),
    };
  }

  function migrateLegacyGlobalKey(bucketKey, globalKey) {
    const legacyVal = state[globalKey];
    if (!legacyVal) return;
    const hasAny = ['paper', 'dark', 'alert'].some(m => Boolean(state.backgrounds?.[m]?.[bucketKey]));
    if (!hasAny) {
      for (const m of ['paper', 'dark', 'alert']) {
        const b = ensureBgBucket(m);
        if (!b[bucketKey]) b[bucketKey] = legacyVal;
      }
    }
    state[globalKey] = '';
  }

  function setPreviewBg(bgKey) {
    state.previewBg = bgKey;
    byId('previewBgSwitch')?.querySelectorAll('.bg-tab').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.pbg === state.previewBg);
    });
  }

  function setActiveWizTab(tabKey) {
    const nextTab = tabKey || 'base';
    const changed = nextTab !== state.activeTab;
    state.activeTab = nextTab;
    byId('wizardStep2Tabs')?.querySelectorAll('.wiz-tab-btn').forEach(btn => {
      const on = btn.dataset.wtab === state.activeTab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', String(on));
    });
    const panels = byId('wizardTabPanels');
    panels?.querySelectorAll('.wiz-pane').forEach(pane => {
      pane.hidden = pane.dataset.wpane !== state.activeTab;
    });
    if (changed && panels) panels.scrollTop = 0;
  }

  function syncPreviewBoxSize() {
    const zoomBox = byId('previewZoomBox');
    const split = document.querySelector('.customize-split');
    if (!zoomBox || !split) return;
    if (window.innerWidth <= 960 || window.innerHeight < 520) {
      zoomBox.style.removeProperty('--preview-w');
      return;
    }
    if (zoomBox.classList.contains('is-zoomed') || !split.clientHeight) return;
    const barH = byId('liveControls')?.offsetHeight || 44;
    const statusEl = byId('playerStatus');
    const statusH = statusEl && statusEl.offsetHeight ? statusEl.offsetHeight + 10 : 0;
    const availH = Math.max(0, split.clientHeight - barH - 10 - statusH);
    const w = Math.max(200, Math.min(372, Math.floor(availH * 9 / 16)));
    zoomBox.style.setProperty('--preview-w', w + 'px');
  }

  function resolveAccentHex(keyOrHex) {
    if (String(keyOrHex || '').startsWith('#')) return keyOrHex.toUpperCase();
    return (baseTokens?.palettes?.[keyOrHex]?.accent || '#FD3820').toUpperCase();
  }

  function resolveAccentSoft(keyOrHex) {
    if (String(keyOrHex || '').startsWith('#')) return keyOrHex + '22';
    return baseTokens?.palettes?.[keyOrHex]?.soft || '#FFF0EE';
  }

  function applyPreset(presetId, preserveColors = false) {
    const preset = presets.find(p => p.id === presetId);
    if (!preset) return;
    const patch = preset.design_patch || {};
    state.presetId = preset.id;
    state.template = preset.template || patch.default_template || 'tactile';
    if (!preserveColors) {
      if (patch.palettes && typeof patch.palettes === 'object' && baseTokens && typeof baseTokens === 'object') {
        baseTokens.palettes = { ...(baseTokens.palettes || {}), ...patch.palettes };
      }
      state.activeTheme = preset.default_theme || 'red';
      const ag = patch.accent_gradient || {};
      state.accentGradEnabled = Boolean(ag.enabled && ag.color2);
      state.accentGradColor2 = ag.color2 ? ag.color2.toUpperCase() : '#FF8A00';
      state.accentGradAngle = Number.isFinite(Number(ag.angle)) ? Number(ag.angle) : 135;
    }
    state.backgrounds = patch.backgrounds ? JSON.parse(JSON.stringify(patch.backgrounds)) : {};
    if (patch.caption_style?.dark_keyword_color && !state.backgrounds?.dark?.highlight) {
      state.backgrounds.dark = { ...(state.backgrounds.dark || {}), highlight: patch.caption_style.dark_keyword_color };
    }
    const prefs = patch.animation_preferences || {};
    state.allowedBackgrounds = [...(prefs.backgrounds || ['paper', 'dark', 'red'])];
    state.transition = prefs.transition || 'animated';
    state.arrows = prefs.arrows !== false;
    state.stamps = prefs.stamps !== false;
    state.iconsEnabled = prefs.icons !== false;
    state.clicks = prefs.clicks !== false;
    state.showHeader = prefs.show_header !== false;
    state.showBrand = prefs.show_brand !== false;
    if (prefs.style) state.gifStyle = prefs.style;
    if (prefs.media_mode) state.mediaMode = prefs.media_mode;
    if (prefs.style_mix) state.gifStyleMix = prefs.style_mix === 'strict' ? 'strict' : 'mix';
    state.gifDirection = typeof prefs.direction === 'string' ? prefs.direction : '';
    state.imageDirection = typeof prefs.image_direction === 'string' ? prefs.image_direction : '';
    if (prefs.allowed !== undefined) {
      state.gifAllowed = prefs.allowed === false ? [] : normalizeGifAllowed(prefs.allowed);
    }

    const bs = patch.background_style || {};
    state.pattern = bs.pattern || 'grid';
    state.patternSize = Number(bs.pattern_size ?? 36);
    state.patternOpacity = bs.pattern_opacity != null ? Number(bs.pattern_opacity) : inferPatternOpacity(state.backgrounds);
    state.grainOpacity = Number(bs.grain_opacity ?? 0.5);
    state.vignetteOpacity = Number(bs.vignette_opacity ?? 0.14);
    state.whiteGlowColor = (bs.white_glow_color && bs.white_glow_color.toUpperCase() !== '#FFFFFF') ? bs.white_glow_color.toUpperCase() : '';
    state.glowOpacity = Number(bs.dark_white_glow_opacity ?? 0.18);
    state.alertGlowOpacity = Number(bs.alert_white_glow_opacity ?? state.glowOpacity);
    state.outroGlowColor = bs.outro_glow_color || '';
    state.outroGlowOpacity = Number(bs.outro_glow_opacity ?? 0.08);

    state.displayFont = normalizeFontChoice(patch.typography?.display, 'Bebas Neue Cyrillic');
    state.sansFont = normalizeFontChoice(patch.typography?.sans, 'Manrope');

    const ld = patch.lettering_defaults || {};
    state.letteringFont = normalizeFontChoice(ld.font, 'Caveat');
    state.letteringSize = Number(ld.size_px ?? 58);
    state.letteringRot = Number(ld.rot_deg ?? -4.5);
    state.letteringColor = ld.color || '';

    const cd = patch.card_defaults || {};
    state.radius = Number(cd.radius ?? 16);
    state.badgeRadius = Number(cd.badge_radius ?? state.radius);
    state.badgeStyle = cd.badge_style || 'solid';
    state.badgeFill = cd.badge_fill || '';
    state.badgeInk = cd.badge_ink || '';
    state.cardSurface = cd.card_surface || 'solid';
    state.cardOpacity = cd.card_opacity != null ? Number(cd.card_opacity) : (state.cardSurface === 'glass' ? 0.22 : 1);
    state.cardGap = Number(cd.gap ?? 24);
    state.autoBadges = cd.auto_badges !== false;
    state.autoHighlight = cd.auto_highlight !== false;
    state.handLettering = cd.hand_lettering !== false;
    state.shadowStyle = cd.shadow_style || 'halftone';
    state.shadowGlowColor = cd.shadow_glow_color || '';
    state.shadowGlowOpacity = cd.shadow_glow_opacity != null ? Number(cd.shadow_glow_opacity) : 0.45;
    state.softShadowBlur = cd.soft_shadow_blur != null ? Number(cd.soft_shadow_blur) : 20;
    state.softShadowOpacity = cd.soft_shadow_opacity != null ? Number(cd.soft_shadow_opacity) : 0.20;
    state.kpiColor = cd.kpi_color || '';
    state.stampColor = cd.stamp_color || '';
    state.stampBg = cd.stamp_bg || '';
    state.stampTextColor = cd.stamp_text_color || '';
    state.arrowColor = patch.arrow_defaults?.color || '';
    state.halftoneOffset = Number(cd.halftone_offset ?? 18);
    state.borderWidth = Number(cd.border_width ?? 0);
    state.borderColor = cd.border_color || '#111111';

    state.keywordStyle = patch.caption_style?.keyword_style || 'italic_accent';
    state.keywordFont = normalizeFontChoice(patch.caption_style?.keyword_font, 'Bitter');
    state.captionSize = Number(patch.caption_style?.font_size ?? 58);

    const ctaPatch = patch.cta || {};
    state.ctaProfileMode = 'link_input';
    state.ctaBg = ctaPatch.bg || '';
    state.ctaCardBg = ctaPatch.card_bg || '';
    state.ctaBarBg = ctaPatch.bar_bg || '';
    state.ctaButtonBg = ctaPatch.button_bg || '';
    state.ctaDoneBg = ctaPatch.done_bg || '';
    state.ctaBadgeBg = ctaPatch.badge_bg || '';
    state.ctaConfetti = ctaPatch.confetti !== false;

    renderGifStyleStep();
    syncControlsUI();
    renderPresetGrid();
    refreshLivePreview();
  }

  function updatePresetCounter() {
    const counter = byId('presetCounter');
    if (!counter || !presets.length) return;
    const idx = presets.findIndex(p => p.id === state.presetId);
    counter.textContent = `${idx >= 0 ? idx + 1 : 1} / ${presets.length}`;
  }

  function renderPresetQuickPills() {
    const rowWrap = byId('presetQuickRow');
    if (rowWrap) rowWrap.hidden = !STYLE_PRESETS_ENABLED;
    const row = byId('presetQuickPills');
    if (!row) return;
    row.replaceChildren();
    if (!STYLE_PRESETS_ENABLED) return;
    for (const preset of presets) {
      if (preset.custom) continue;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'choice-pill' + (state.presetId === preset.id ? ' active' : '');
      btn.dataset.qpreset = preset.id;
      btn.textContent = preset.name;
      btn.onclick = () => applyPreset(preset.id, false);
      row.append(btn);
    }
  }

  async function deleteCustomPreset(preset, delBtn) {
    if (!preset?.id) return;
    if (!window.confirm(`Удалить сохранённый пресет «${preset.name}»?`)) return;
    if (delBtn) delBtn.disabled = true;
    try {
      const res = await request('/api/style-presets/delete', { id: preset.id });
      presets = Array.isArray(res?.presets) ? res.presets : presets.filter(p => p.id !== preset.id);
      if (state.presetId === preset.id) {
        state.presetId = '';
      }
      renderPresetGrid();
      updateSaveFooterUI(`Пресет «${preset.name}» удалён`, 'ok');
      clearTimeout(saveMsgTimer);
      saveMsgTimer = setTimeout(() => {
        if (!isStyleDirty) updateSaveFooterUI('', '');
      }, 3600);
    } catch (err) {
      updateSaveFooterUI(err.message || 'Не удалось удалить пресет', '');
    } finally {
      if (delBtn) delBtn.disabled = false;
    }
  }

  function renderCustomPresetsGrid() {
    const box = byId('customPresetsBox');
    if (box) box.hidden = !STYLE_PRESETS_ENABLED;
    const grid = byId('customPresetsGrid');
    const countEl = byId('customPresetsCount');
    if (!grid) return;
    if (!STYLE_PRESETS_ENABLED) {
      grid.replaceChildren();
      return;
    }
    const customList = presets.filter(p => p.custom);
    if (countEl) countEl.textContent = String(customList.length);
    grid.replaceChildren();
    if (!customList.length) {
      const empty = document.createElement('div');
      empty.className = 'custom-presets-empty';
      empty.textContent = 'Сохранённых пресетов пока нет — нажмите «+ Сохранить как пресет», чтобы зафиксировать текущий дизайн и выбирать его при создании ролика.';
      grid.append(empty);
      return;
    }

    const handleText = (state.brandHandle || baseTokens?.brand?.handle || '@studio').trim();
    const charUrl = selectedPortraitUrl();
    for (const preset of customList) {
      const card = document.createElement('div');
      card.className = 'custom-preset-item' + (state.presetId === preset.id ? ' is-active' : '');
      card.dataset.customPreset = preset.id;

      const applyBtn = document.createElement('button');
      applyBtn.type = 'button';
      applyBtn.className = 'cp-apply-btn';
      applyBtn.title = `Применить пресет «${preset.name}»`;
      applyBtn.onclick = () => applyPreset(preset.id, false);

      const miniWrap = document.createElement('div');
      miniWrap.className = 'cp-mini-wrap';
      if (window.FlowPresetPreview?.createMiniStage) {
        miniWrap.append(window.FlowPresetPreview.createMiniStage(baseTokens, preset, {
          brandHandle: handleText,
          charUrl,
        }));
      }
      applyBtn.append(miniWrap);

      const info = document.createElement('div');
      info.className = 'cp-info';
      const title = document.createElement('span');
      title.className = 'cp-title';
      title.textContent = preset.name;
      info.append(title);

      const facts = document.createElement('span');
      facts.className = 'cp-facts';
      facts.textContent = window.FlowPresetPreview?.formatFacts
        ? window.FlowPresetPreview.formatFacts(baseTokens, preset, gifStyles)
        : (preset.tagline || '');
      info.append(facts);

      const dots = document.createElement('div');
      dots.className = 'cp-dots';
      const swatches = window.FlowPresetPreview?.extractSwatches
        ? window.FlowPresetPreview.extractSwatches(baseTokens, preset)
        : [];
      for (const hex of swatches) {
        const dot = document.createElement('span');
        dot.className = 'cp-dot';
        dot.style.background = hex;
        dots.append(dot);
      }
      info.append(dots);
      applyBtn.append(info);

      const delBtn = document.createElement('button');
      delBtn.type = 'button';
      delBtn.className = 'cp-del-btn';
      delBtn.setAttribute('aria-label', `Удалить пресет ${preset.name}`);
      delBtn.title = 'Удалить пресет';
      delBtn.textContent = '×';
      delBtn.onclick = e => {
        e.stopPropagation();
        deleteCustomPreset(preset, delBtn);
      };

      card.append(applyBtn, delBtn);
      grid.append(card);
    }
  }

  function renderPresetGrid() {
    renderPresetQuickPills();
    renderCustomPresetsGrid();
    const grid = byId('presetGrid');
    if (!grid) return;
    grid.replaceChildren();
    if (!STYLE_PRESETS_ENABLED) return;
    const charUrl = selectedPortraitUrl();
    for (const preset of presets) {
      const patch = preset.design_patch || {};
      const cd = patch.card_defaults || {};
      const bgs = patch.backgrounds || {};
      const preferDark = (patch.animation_preferences?.backgrounds || [])[0] === 'dark';
      const canvas = preferDark ? (bgs.dark || {}) : (bgs.paper || {});
      const accent = resolveAccentHex(preset.default_theme);
      const soft = resolveAccentSoft(preset.default_theme);
      const pattern = patch.background_style?.pattern || 'grid';
      const dotCol = canvas.dot_color || (preferDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)');
      let bgImg = 'none';
      let bgSize = '16px 16px';
      if (pattern === 'grid') bgImg = `linear-gradient(${dotCol} 1px, transparent 1px), linear-gradient(90deg, ${dotCol} 1px, transparent 1px)`;
      else if (pattern === 'dots') {
        const mDot = String(dotCol).match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([0-9.]+))?\s*\)/i);
        const dotPreview = mDot
          ? `rgba(${mDot[1]},${mDot[2]},${mDot[3]},${Math.min(0.75, (mDot[4] !== undefined ? Number(mDot[4]) : 1) * 3.0).toFixed(3)})`
          : dotCol;
        bgImg = `radial-gradient(${dotPreview} 1.5px, transparent 1.7px)`;
        bgSize = '12px 12px';
      }
      else if (pattern === 'diagonal') bgImg = `repeating-linear-gradient(45deg, transparent, transparent 10px, ${dotCol} 10px, ${dotCol} 11px)`;

      const cardRadius = Math.max(4, Math.round(Number(cd.radius ?? 16) * 0.5));
      const badgeRadius = cd.badge_radius >= 999 ? '999px' : `${Math.max(4, Math.round(Number(cd.badge_radius ?? 16) * 0.5))}px`;
      const isGlass = cd.card_surface === 'glass';
      const cardFill = isGlass ? (preferDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.78)') : (canvas.card || '#FFFFFF');
      const cardInk = preferDark ? '#FFFFFF' : (canvas.ink || '#111111');
      const cardBorder = Number(cd.border_width || 0) > 0
        ? `${Math.max(1, Math.round(Number(cd.border_width) * 0.5))}px solid ${cd.border_color || '#111111'}`
        : '1px solid rgba(128,128,128,0.16)';
      const shStyle = cd.shadow_style || 'halftone';
      let boxShadow = 'none';
      if (shStyle === 'halftone' || shStyle === 'hard') boxShadow = `3px 3px 0 ${cd.border_color || 'rgba(17,17,17,0.75)'}`;
      else if (shStyle === 'soft') boxShadow = '0 6px 16px rgba(0,0,0,0.12)';
      else if (shStyle === 'glow') boxShadow = `0 0 18px ${accent}55`;

      const bMode = cd.badge_style || 'solid';
      let badgeBg = accent;
      let badgeFg = '#FFFFFF';
      let badgeBorder = 'none';
      if (bMode === 'soft_tint') {
        badgeBg = preferDark ? 'rgba(255,255,255,0.14)' : soft;
        badgeFg = preferDark ? (canvas.highlight || accent) : accent;
        badgeBorder = `1px solid ${preferDark ? 'rgba(255,255,255,0.2)' : accent + '44'}`;
      } else if (bMode === 'outline') {
        badgeBg = 'transparent';
        badgeFg = preferDark ? (canvas.highlight || accent) : accent;
        badgeBorder = `1.5px solid ${badgeFg}`;
      } else if (bMode === 'minimal') {
        badgeBg = 'transparent';
        badgeFg = preferDark ? (canvas.highlight || accent) : accent;
      } else if (bMode === 'bordered') {
        badgeBorder = `1.5px solid ${cd.border_color || '#111111'}`;
      }

      const kwStyle = patch.caption_style?.keyword_style || 'italic_accent';
      const kwCol = preferDark ? (canvas.highlight || accent) : accent;
      const kwBg = canvas.highlight_bg || 'rgba(128,128,136,0.28)';
      let kwCss = `color:${kwCol};font-family:'WizSerifIt',serif;font-style:italic;`;
      if (kwStyle === 'highlight_pill') kwCss = `background:${kwBg};padding:0 5px;border-radius:4px;color:${kwCol};`;
      else if (kwStyle === 'outline_box') kwCss = `outline:1px solid ${kwCol};padding:0 4px;border-radius:3px;color:${kwCol};`;

      const displayCss = FONT_FAMILY_CSS[patch.typography?.display || 'Bebas Neue Cyrillic'] || "'WizBebas', sans-serif";
      const isSelected = state.presetId === preset.id;
      const isRail = preset.template === 'explainer';

      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'preset-card' + (isSelected ? ' selected' : '');
      btn.dataset.preset = preset.id;
      btn.innerHTML = `
        <div class="preset-mini" style="background-color:${canvas.bg || '#f4f2ee'};background-image:${bgImg};background-size:${bgSize};color:${canvas.ink || '#111111'}">
          <div>
            <div class="preset-mini-hdr"><span>01</span><span>${isRail ? 'RAIL' : 'BENTO'}</span></div>
            <div class="preset-mini-cap">Яркий <span style="${kwCss}">акцент</span><br>в кадре</div>
          </div>
          <div class="preset-mini-body">
            ${isRail ? '<div class="preset-mini-rail"><i class="on"></i><i></i><i></i></div>' : ''}
            <div class="preset-mini-cards ${isRail ? 'is-rail' : ''}">
              <div class="mini-box mini-hero" style="background:${cardFill};color:${cardInk};border-radius:${cardRadius}px;border:${cardBorder};box-shadow:${boxShadow}">
                <span class="mini-badge" style="background:${badgeBg};color:${badgeFg};border:${badgeBorder};border-radius:${badgeRadius}">${ICON_ZAP_MINI}</span>
                <span class="mini-title" style="font-family:${displayCss};font-weight:700">КАРТОЧКИ</span>
              </div>
              <div class="mini-box" style="background:${cardFill};color:${cardInk};border-radius:${cardRadius}px;border:${cardBorder};box-shadow:${boxShadow}">
                <span class="mini-badge" style="background:${badgeBg};color:${badgeFg};border:${badgeBorder};border-radius:${badgeRadius}">${ICON_ZAP_MINI}</span>
                <span class="mini-title" style="font-family:${displayCss};font-weight:700">ИДЕЯ</span>
              </div>
              <div class="mini-box" style="background:${preferDark ? (canvas.highlight || accent) : '#141416'};color:${preferDark ? '#111111' : '#FFFFFF'};border-radius:${cardRadius}px;border:${cardBorder};box-shadow:${boxShadow}">
                <span class="mini-badge" style="background:${preferDark ? '#111111' : accent};color:#FFFFFF;border-radius:${badgeRadius}">${ICON_SPARK_MINI}</span>
                <span class="mini-title" style="font-family:${displayCss};font-weight:700">СТАРТ</span>
              </div>
            </div>
          </div>
          <div class="preset-mini-footer">
            <div class="preset-mini-subs">${state.brandHandle || '@studio'}</div>
            ${charUrl ? `<img class="preset-mini-char" src="${charUrl}" alt="">` : ''}
          </div>
        </div>
        <div class="preset-meta">
          <strong>${preset.name}</strong>
          <span class="preset-tag">${isSelected ? 'Выбран' : (isRail ? 'Rail' : 'Bento')}</span>
        </div>`;
      btn.onclick = () => {
        applyPreset(preset.id, false);
        const target = byId('presetGrid').querySelector(`[data-preset="${preset.id}"]`);
        target?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
      };
      grid.append(btn);
    }
    updatePresetCounter();
  }

  function hexToRgbObj(hex) {
    const clean = toHex6(hex, '#111111').slice(1);
    const num = parseInt(clean, 16);
    return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
  }

  function rgbObjToHex(r, g, b) {
    return '#' + [r, g, b]
      .map(v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0'))
      .join('').toUpperCase();
  }

  function relativeLuminance(hex) {
    const { r, g, b } = hexToRgbObj(hex);
    const lin = c => {
      const v = c / 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    };
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
  }

  function mixHex(hexA, hexB, t) {
    const a = hexToRgbObj(hexA);
    const b = hexToRgbObj(hexB);
    return rgbObjToHex(
      a.r + (b.r - a.r) * t,
      a.g + (b.g - a.g) * t,
      a.b + (b.b - a.b) * t,
    );
  }

  function isChromaticHex(hex) {
    if (!normalizeHex(hex)) return false;
    const { r, g, b } = hexToRgbObj(hex);
    return Math.max(r, g, b) - Math.min(r, g, b) >= 24;
  }

  function resolveAutoBadgeFillFor(screenKey, variant) {
    const accentHex = resolveAccentHex(state.activeTheme);
    const darkHlHex = toHex6(state.backgrounds?.dark?.highlight, '#FFE600');
    if (variant === 'accent') {
      return screenKey === 'dark' ? '#111111' : darkHlHex;
    }
    return screenKey === 'dark' ? darkHlHex : accentHex;
  }

  function resolveAutoBadgeInkFor(screenKey, variant, explicitFillHex = '') {
    const accentHex = resolveAccentHex(state.activeTheme);
    const darkHlHex = toHex6(state.backgrounds?.dark?.highlight, '#FFE600');
    const contrastOn = hex => (relativeLuminance(hex) > 0.55 ? '#111111' : '#FFFFFF');
    if (state.badgeStyle === 'solid' || state.badgeStyle === 'bordered') {
      if (explicitFillHex) return contrastOn(explicitFillHex);
      if (variant === 'accent') {
        return screenKey === 'dark'
          ? resolveScreenPropHex('dark', 'accent_card_ink')
          : contrastOn(darkHlHex);
      }
      return screenKey === 'dark' ? contrastOn(darkHlHex) : '#FFFFFF';
    }
    if (variant === 'accent' && screenKey === 'dark') {
      return resolveScreenPropHex('dark', 'accent_card_ink');
    }
    return screenKey === 'dark' ? darkHlHex : (variant === 'accent' ? darkHlHex : accentHex);
  }

  function resolveScreenBadge(screenKey, variant) {
    const bucket = state.backgrounds?.[screenKey] || {};
    const fillKey = variant === 'accent' ? 'accent_badge_fill' : 'badge_fill';
    const inkKey = variant === 'accent' ? 'accent_badge_ink' : 'badge_ink';
    const hasAnyFill = ['paper', 'dark', 'alert'].some(
      k => Boolean(state.backgrounds?.[k]?.badge_fill || state.backgrounds?.[k]?.accent_badge_fill)
    );
    const hasAnyInk = ['paper', 'dark', 'alert'].some(
      k => Boolean(state.backgrounds?.[k]?.badge_ink || state.backgrounds?.[k]?.accent_badge_ink)
    );
    const fillRaw = bucket[fillKey] || (!hasAnyFill ? state.badgeFill : '') || '';
    const inkRaw = bucket[inkKey] || (!hasAnyInk ? state.badgeInk : '') || '';
    const autoFillHex = resolveAutoBadgeFillFor(screenKey, variant);
    const fillHex = toHex6(fillRaw || autoFillHex, autoFillHex);
    const autoInkHex = resolveAutoBadgeInkFor(screenKey, variant, fillRaw ? fillHex : '');
    const inkHex = toHex6(inkRaw || autoInkHex, autoInkHex);
    return { fillRaw, inkRaw, fillHex, inkHex };
  }

  function migrateLegacyBadgeChannel(channel) {
    const kNorm = channel === 'fill' ? 'badge_fill' : 'badge_ink';
    const kAcc = channel === 'fill' ? 'accent_badge_fill' : 'accent_badge_ink';
    const legacyKey = channel === 'fill' ? 'badgeFill' : 'badgeInk';
    const legacyVal = state[legacyKey];
    if (!legacyVal) return;
    const hasAnyPerScreen = ['paper', 'dark', 'alert'].some(
      m => Boolean(state.backgrounds?.[m]?.[kNorm] || state.backgrounds?.[m]?.[kAcc])
    );
    if (!hasAnyPerScreen) {
      for (const m of ['paper', 'dark', 'alert']) {
        const b = ensureBgBucket(m);
        if (!b[kNorm]) b[kNorm] = legacyVal;
        if (!b[kAcc]) b[kAcc] = legacyVal;
      }
    }
    state[legacyKey] = '';
  }

  function deriveAlertBgHex(keyOrHex, nextAccentHex) {
    const preset = presets.find(p => p.id === state.presetId);
    const presetAlertBg = preset?.design_patch?.backgrounds?.alert?.bg || '';
    const curAlertBg = state.backgrounds?.alert?.bg || presetAlertBg || '';
    const isDarkAlertPreset = presetAlertBg
      && relativeLuminance(presetAlertBg) < 0.055
      && (!curAlertBg || relativeLuminance(curAlertBg) < 0.08);
    if (isDarkAlertPreset) return mixHex('#0D1017', nextAccentHex, 0.28);
    if (String(keyOrHex).toLowerCase() === 'red' && nextAccentHex === '#FD3820') return '#E62A14';
    return nextAccentHex;
  }

  function applyAccentThemeColor(keyOrHex) {
    const prevAccentHex = resolveAccentHex(state.activeTheme);
    const nextAccentHex = resolveAccentHex(keyOrHex);
    state.activeTheme = keyOrHex;

    const samePrev = v => Boolean(v && normalizeHex(v) && toHex6(v, '') === prevAccentHex);
    const contrastOn = bg => (relativeLuminance(bg) > 0.44 ? '#111111' : '#FFFFFF');

    const alertBucket = ensureBgBucket('alert');
    const nextAlertBg = deriveAlertBgHex(keyOrHex, nextAccentHex);
    alertBucket.bg = nextAlertBg;
    const alertInk = contrastOn(nextAlertBg);
    const curAlertInk = toHex6(alertBucket.ink, '#FFFFFF');
    if (curAlertInk === '#FFFFFF' || curAlertInk === '#111111') {
      alertBucket.ink = alertInk;
      alertBucket.highlight = alertInk;
      alertBucket.mute = alertInk === '#111111' ? '#242424' : '#FFFFFF';
    }
    if (alertBucket.highlight_bg) {
      alertBucket.highlight_bg = alertInk === '#111111'
        ? mixHex(nextAlertBg, '#FFFFFF', 0.36)
        : mixHex(nextAlertBg, '#111111', 0.26);
    }
    if (samePrev(alertBucket.accent_card)) {
      alertBucket.accent_card = nextAccentHex;
      alertBucket.accent_card_ink = contrastOn(nextAccentHex);
    } else if (isChromaticHex(alertBucket.accent_card)) {
      alertBucket.accent_card = mixHex(nextAlertBg, '#0E0E12', 0.48);
      alertBucket.accent_card_ink = '#FFFFFF';
    }

    const paperBucket = ensureBgBucket('paper');
    if (samePrev(paperBucket.highlight)) paperBucket.highlight = '';
    if (samePrev(paperBucket.card)) paperBucket.card = nextAccentHex;
    if (samePrev(paperBucket.accent_card) || isChromaticHex(paperBucket.accent_card)) {
      paperBucket.accent_card = nextAccentHex;
      paperBucket.accent_card_ink = contrastOn(nextAccentHex);
    }
    if (paperBucket.highlight_bg && isChromaticHex(paperBucket.highlight_bg)) {
      paperBucket.highlight_bg = mixHex('#FFFFFF', nextAccentHex, 0.22);
    }

    const darkBucket = ensureBgBucket('dark');
    const preset = presets.find(p => p.id === state.presetId);
    const presetDarkHl = preset?.design_patch?.backgrounds?.dark?.highlight || '';
    const presetDarkHlUsesAccent = Boolean(
      presetDarkHl
      && toHex6(presetDarkHl, '') !== '#FFE600'
      && isChromaticHex(presetDarkHl)
    );
    const prevDarkHl = toHex6(darkBucket.highlight, '');
    if (samePrev(prevDarkHl) || (presetDarkHlUsesAccent && prevDarkHl === toHex6(presetDarkHl, ''))) {
      darkBucket.highlight = relativeLuminance(nextAccentHex) < 0.22
        ? mixHex(nextAccentHex, '#FFFFFF', 0.32)
        : nextAccentHex;
    }
    if (darkBucket.accent_card && (samePrev(darkBucket.accent_card) || (isChromaticHex(darkBucket.accent_card) && toHex6(darkBucket.accent_card, '') !== '#FFE600'))) {
      darkBucket.accent_card = nextAccentHex;
      darkBucket.accent_card_ink = contrastOn(nextAccentHex);
    }
    if (darkBucket.highlight_bg && isChromaticHex(darkBucket.highlight_bg)) {
      darkBucket.highlight_bg = mixHex('#18181B', nextAccentHex, 0.28);
    }

    for (const field of ['badgeFill', 'shadowGlowColor', 'outroGlowColor', 'ctaButtonBg', 'kpiColor', 'stampColor', 'stampTextColor', 'arrowColor']) {
      if (samePrev(state[field])) state[field] = '';
    }
    for (const bucket of Object.values(state.backgrounds || {})) {
      if (!bucket || typeof bucket !== 'object') continue;
      for (const bk of ['shadow_glow_color', 'stamp_color', 'stamp_text_color', 'badge_fill', 'badge_ink', 'accent_badge_fill', 'accent_badge_ink', 'arrow_color', 'lettering_color', 'kpi_color']) {
        if (samePrev(bucket[bk])) bucket[bk] = '';
      }
    }
    for (const field of ['letteringColor', 'ctaDoneBg', 'ctaBadgeBg']) {
      if (samePrev(state[field])) state[field] = nextAccentHex;
    }
  }

  function updateAccentThemeUI(hexVal) {
    const picker = byId('customColorInput');
    const hexInput = byId('customColorHexInput');
    if (picker) picker.value = hexVal;
    if (hexInput && document.activeElement !== hexInput) {
      hexInput.value = hexVal;
      hexInput.classList.remove('invalid');
    }
    syncScreenColorControls();
  }

  function renderSwatches() {
    const row = byId('swatchRow');
    if (!row) return;
    row.replaceChildren();
    for (const [key, pal] of Object.entries(baseTokens.palettes || {})) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'swatch-btn' + (state.activeTheme === key ? ' active' : '');
      btn.style.background = pal.accent;
      btn.title = pal.name || key;
      btn.setAttribute('aria-label', pal.name || key);
      btn.onclick = () => {
        applyAccentThemeColor(key);
        syncControlsUI();
        refreshLivePreview();
      };
      row.append(btn);
    }

    const hexBox = document.createElement('div');
    hexBox.className = 'accent-hex-box';
    const hexVal = resolveAccentHex(state.activeTheme);
    hexBox.innerHTML = `
      <input type="color" id="customColorInput" value="${hexVal}" title="Выбрать палитрой" aria-label="Выбрать акцентный цвет палитрой">
      <input type="text" id="customColorHexInput" class="hex-input" value="${hexVal}" maxlength="7" spellcheck="false" autocomplete="off" title="Введите HTML-код цвета, например #FD3820" aria-label="HTML-код акцентного цвета">`;
    row.append(hexBox);

    const picker = hexBox.querySelector('#customColorInput');
    const hexField = hexBox.querySelector('#customColorHexInput');

    const applyCustomAccent = hex => {
      applyAccentThemeColor(hex);
      row.querySelectorAll('.swatch-btn').forEach(b => b.classList.remove('active'));
      updateAccentThemeUI(hex);
      refreshLivePreview();
    };

    picker.oninput = e => {
      applyCustomAccent(e.target.value.toUpperCase());
    };

    hexField.oninput = e => {
      const raw = e.target.value.trim();
      const norm = normalizeHex(raw);
      const isFull = /^#?[0-9a-fA-F]{6}$/.test(raw);
      if (isFull && norm) {
        hexField.classList.remove('invalid');
        applyCustomAccent(norm);
      } else {
        hexField.classList.toggle('invalid', raw.length >= 4 && !norm);
      }
    };

    const commitHex = () => {
      const norm = normalizeHex(hexField.value);
      if (norm) {
        hexField.value = norm;
        hexField.classList.remove('invalid');
        applyCustomAccent(norm);
      } else {
        hexField.value = resolveAccentHex(state.activeTheme);
        hexField.classList.remove('invalid');
      }
    };
    hexField.onblur = commitHex;
    hexField.onkeydown = e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        commitHex();
        hexField.blur();
      }
    };
  }

  const GIF_COUNT_PRESETS = [4, 8, 12, 14];
  const ICON_GIF_CHECK = '<svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3.5 8.5 6.5 11.5 12.5 4.5"/></svg>';
  const GIF_STYLE_ICONS = {
    illustration: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="M2 2l7.586 7.586"/><circle cx="11" cy="11" r="2"/></svg>',
    neon: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 3 3 19 21 19"/><path d="M2 13h7l12-3"/><path d="M13.5 13 21 16"/></svg>',
    minimal: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9.5" cy="9.5" r="5.5"/><rect x="11" y="11" width="9.5" height="9.5" rx="2"/></svg>',
    ui: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><polyline points="7.5 10 10.5 12.5 7.5 15"/><line x1="12.5" y1="15" x2="16.5" y2="15"/></svg>',
    clay: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
    photo: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-4.5-4.5L6 20"/></svg>',
    blueprint: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="6" height="6" rx="1.5"/><rect x="15" y="4" width="6" height="6" rx="1.5"/><rect x="9" y="15" width="6" height="6" rx="1.5"/><path d="M6 10v2.5a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5V10"/><line x1="12" y1="14" x2="12" y2="15"/></svg>',
    collage: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 4 3 11l7 3 3 7 8-17Z"/><path d="m10 14 11-10"/></svg>',
  };

  function syncGifCountUI({ fromInput = false } = {}) {
    const isPreset = GIF_COUNT_PRESETS.includes(state.gifCount);
    byId('gifCountPills')?.querySelectorAll('[data-gif]').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.gif) === state.gifCount);
    });
    const customInput = byId('gifCustomInput');
    const customWrap = byId('gifCustomWrap');
    if (customInput && !fromInput && document.activeElement !== customInput) {
      customInput.value = isPreset ? '' : String(state.gifCount);
    }
    const hasVal = Boolean(customInput && customInput.value.trim() !== '');
    if (customWrap) {
      customWrap.classList.toggle('active', !isPreset);
      customWrap.classList.toggle('has-value', !isPreset || hasVal);
    }
  }

  function renderGifStyleStep() {
    const mode = ['gif', 'mixed', 'image'].includes(state.mediaMode) ? state.mediaMode : 'gif';
    const styleMix = state.gifStyleMix === 'strict' ? 'strict' : 'mix';
    const hasCustomGifDir = Boolean(state.gifDirection && state.gifDirection.trim());
    const hasCustomImgDir = Boolean(state.imageDirection && state.imageDirection.trim());

    byId('gifMediaModeSwitch')?.querySelectorAll('[data-mmode]').forEach(btn => {
      const active = btn.dataset.mmode === mode;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', String(active));
    });

    byId('gifStyleMixSwitch')?.querySelectorAll('[data-smix]').forEach(btn => {
      const active = btn.dataset.smix === styleMix;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-checked', String(active));
    });

    const countLabel = byId('gifCountLabel');
    if (countLabel) {
      countLabel.textContent = mode === 'image'
        ? 'Количество картинок за ролик'
        : (mode === 'mixed' ? 'Количество вставок (GIF + картинки)' : 'Количество GIF за ролик');
    }
    const allowedLabel = byId('gifAllowedLabel');
    if (allowedLabel) {
      allowedLabel.textContent = mode === 'image'
        ? 'Что разрешено на картинках'
        : (mode === 'mixed' ? 'Что разрешено во вставках' : 'Что разрешено внутри GIF');
    }

    const customBtn = byId('openCustomGifStyleBtn');
    const customBtnText = byId('customGifStyleBtnText');
    if (customBtn) {
      customBtn.classList.toggle('active', hasCustomGifDir);
      customBtn.title = hasCustomGifDir ? state.gifDirection : 'Описать свой стиль GIF';
    }
    if (customBtnText) {
      customBtnText.textContent = hasCustomGifDir ? 'Свой стиль GIF · активен' : 'Свой стиль GIF';
    }

    const customImgBtn = byId('openCustomImageStyleBtn');
    const customImgBtnText = byId('customImageStyleBtnText');
    if (customImgBtn) {
      customImgBtn.classList.toggle('active', hasCustomImgDir);
      customImgBtn.title = hasCustomImgDir ? state.imageDirection : 'Описать стиль изображений';
    }
    if (customImgBtnText) {
      customImgBtnText.textContent = hasCustomImgDir ? 'Стиль картинок · активен' : 'Стиль картинок';
    }

    const grid = byId('gifStyleGrid');
    if (grid) {
      grid.replaceChildren();
      const list = (gifStyles.length ? gifStyles : [
        { id: 'illustration', name: '2D Комикс-Ризограф', description: 'Плоский вектор, тушь и растр' },
        { id: 'neon', name: 'Неон на тёмном', description: 'Светящиеся контуры и волны' },
        { id: 'minimal', name: 'Минимализм и линии', description: 'Чистая геометрия и баланс' },
        { id: 'clay', name: 'Тактильный 3D / Clay', description: 'Мягкий матовый пластилин' },
        { id: 'blueprint', name: 'Схемы и Чертёж', description: 'Изометрия, узлы и потоки' },
        { id: 'collage', name: 'Бумажный коллаж', description: 'Слои бумаги и стоп-моушен' },
      ]).slice(0, 6);
      const hasAnySample = list.some(st => st.has_sample && st.sample_gif);
      grid.classList.toggle('is-compact', !hasAnySample);
      const presetClearedByCustom = mode === 'image' ? hasCustomImgDir : hasCustomGifDir;
      list.forEach((st, idx) => {
        const active = !presetClearedByCustom && state.gifStyle === st.id;
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'gif-style-card' + (active ? ' active' : '');
        btn.dataset.gifStyle = st.id;
        btn.setAttribute('role', 'radio');
        btn.setAttribute('aria-checked', String(active));
        const iconSvg = GIF_STYLE_ICONS[st.id] || GIF_STYLE_ICONS.illustration;
        const sub = st.short || st.description || '';
        if (hasAnySample) {
          const mediaHtml = st.has_sample && st.sample_gif
            ? `<img src="${st.sample_gif}" alt="${st.name}">`
            : `<span class="gif-card-icon">${iconSvg}</span>`;
          btn.innerHTML = `<div class="gif-style-preview">${mediaHtml}</div>
            <div class="gif-style-body">
              <div class="gif-style-text"><strong>${st.name}</strong><span>${sub}</span></div>
              <span class="gif-card-check" aria-hidden="true">${ICON_GIF_CHECK}</span>
            </div>`;
        } else {
          btn.innerHTML = `<div class="gif-card-top">
              <span class="gif-card-icon">${iconSvg}</span>
              <span class="gif-card-check" aria-hidden="true">${ICON_GIF_CHECK}</span>
            </div>
            <div class="gif-style-body"><strong>${st.name}</strong><span>${sub}</span></div>`;
        }
        const pickStyle = id => {
          state.gifStyle = id;
          if (state.mediaMode === 'image') state.imageDirection = '';
          else state.gifDirection = '';
          renderGifStyleStep();
          syncDraftPersistence();
        };
        btn.onclick = () => pickStyle(st.id);
        btn.onkeydown = e => {
          const delta = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
          if (!delta) return;
          e.preventDefault();
          const next = list[(idx + delta + list.length) % list.length];
          pickStyle(next.id);
          grid.querySelector(`[data-gif-style="${next.id}"]`)?.focus();
        };
        grid.append(btn);
      });
    }

    const allowedSet = new Set(Array.isArray(state.gifAllowed) ? state.gifAllowed : []);
    byId('gifAllowedChecks')?.querySelectorAll('[data-allow]').forEach(btn => {
      const on = allowedSet.has(btn.dataset.allow);
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-pressed', String(on));
    });
  }

  function updatePoseSlotUI(index) {
    const slots = byId('poseUploadGrid')?.querySelectorAll('.pose-slot');
    const slot = slots?.[index];
    const item = poseItems[index] || emptyPoseItem();
    const dropArea = slot?.querySelector('.pose-drop-area');
    const ph = slot?.querySelector('.pose-drop-placeholder');
    const img = slot?.querySelector('img');
    const badge = slot?.querySelector('.pose-cal-badge');
    const btn = slot?.querySelector('.pose-cal-btn');
    const clearBtn = slot?.querySelector('.pose-clear-btn');
    if (img) {
      if (item.imageDataUrl) {
        img.src = item.imageDataUrl;
        img.hidden = false;
        dropArea?.classList.add('has-img');
        if (ph) ph.hidden = true;
      } else {
        img.hidden = true;
        img.removeAttribute('src');
        dropArea?.classList.remove('has-img');
        if (ph) ph.hidden = false;
      }
    }
    if (clearBtn) clearBtn.hidden = !item.imageDataUrl;
    if (badge && btn) {
      if (!item.imageDataUrl) {
        badge.hidden = true;
        btn.hidden = true;
      } else {
        badge.hidden = false;
        btn.hidden = false;
        badge.className = 'pose-cal-badge';
        if (item.adjusted) {
          badge.textContent = 'Настроен';
          badge.classList.add('is-ok');
        } else if (item.detected) {
          badge.textContent = 'Рот найден';
          badge.classList.add('is-ok');
        } else {
          badge.textContent = 'Наведите рот';
          badge.classList.add('is-warn');
        }
      }
    }
    const openBtn = byId('openWizardMouthEditorBtn');
    if (openBtn) openBtn.disabled = !poseItems.some(p => p.imageDataUrl);
  }

  function openWizardMouthEditorAt(startIndex = 0) {
    if (!window.FlowMouthEditor) return;
    wizardMouthEditor ||= window.FlowMouthEditor.create();
    wizardMouthEditor.open(poseItems, startIndex, updated => {
      updated.forEach((item, idx) => {
        poseItems[idx] = item;
        uploadedPoses[idx] = item.imageDataUrl || null;
        updatePoseSlotUI(idx);
      });
      syncDraftPersistence();
    });
  }

  function calFingerprint(cal) {
    if (!cal) return '';
    return JSON.stringify({
      left: (cal.left || []).map(n => Number(Number(n).toFixed(4))),
      right: (cal.right || []).map(n => Number(Number(n).toFixed(4))),
      bend: Number(Number(cal.bend || 0).toFixed(4)),
      opening: Number(Number(cal.opening ?? 1).toFixed(3)),
    });
  }

  async function saveUpdatedSavedCharacter(updatedPoses, initialFingerprints, { skinId = '', isSinglePortrait = false } = {}) {
    const hasChanges = updatedPoses.some((item, idx) => (
      Boolean(item.replacedImageBase64) || calFingerprint(item.calibration) !== initialFingerprints[idx]
    ));
    if (!hasChanges) return;
    const anyReplaced = updatedPoses.some(item => Boolean(item.replacedImageBase64));
    updateSaveFooterUI('Сохраняем изменения персонажа…', '');
    try {
      isSelfSaving = true;
      let res;
      if (isSinglePortrait) {
        const p = updatedPoses[0];
        res = await request('/api/admin/portrait/update', {
          ...(p.replacedImageBase64 ? { image: p.replacedImageBase64 } : {}),
          calibration: p.calibration,
        });
      } else {
        res = await request('/api/admin/skin/update', {
          skinId,
          setActive: true,
          poses: updatedPoses.map(item => ({
            ...(item.replacedImageBase64 ? { image: item.replacedImageBase64 } : { key: item.portraitKey }),
            calibration: item.calibration,
          })),
        });
      }
      const [tokensRes, adminRes, verRes] = await Promise.all([
        request('/api/tokens'),
        request('/api/admin'),
        request('/api/tokens/version').catch(() => ({})),
      ]);
      baseTokens = tokensRes;
      adminData = adminRes;
      if (verRes?.version) knownTokensVersion = verRes.version;
      if (!isSinglePortrait) {
        state.skinId = res.skinId || res.activeSkin || adminData.active_skin || state.skinId;
      }
      try {
        const snap = JSON.parse(savedStyleSnapshot || '{}');
        snap.skinId = state.skinId;
        if (state.characterMode === 'skin' && snap.characterMode !== 'none') {
          snap.characterMode = 'skin';
        }
        savedStyleSnapshot = JSON.stringify(snap);
      } catch {
        savedStyleSnapshot = serializeStyleDraft();
      }
      isStyleDirty = serializeStyleDraft() !== savedStyleSnapshot || hasEphemeralChanges();
      renderSkins();
      renderPresetGrid();
      refreshLivePreview();
      if (!isStyleDirty) {
        updateSaveFooterUI(anyReplaced ? 'Картинка и липсинк обновлены' : 'Липсинк обновлён', 'ok');
        clearTimeout(saveMsgTimer);
        saveMsgTimer = setTimeout(() => {
          if (!isStyleDirty) updateSaveFooterUI('', '');
        }, 3500);
      }
    } catch (err) {
      updateSaveFooterUI(err.message, '');
      alert(err.message);
    } finally {
      isSelfSaving = false;
    }
  }

  function renderSavedSkinCalibration() {
    const row = byId('savedSkinCalRow');
    if (!row) return;
    row.replaceChildren();
    row.classList.remove('is-single');
    if (state.characterMode !== 'skin') {
      row.hidden = true;
      return;
    }
    const skins = adminData.skins || [];
    const skin = skins.find(s => s.id === state.skinId);
    const isSinglePortrait = Boolean(!skins.length && adminData.portrait_url && adminData.portrait_key);
    const rawPoses = skin?.poses?.length
      ? skin.poses
      : (isSinglePortrait
        ? [{
          key: adminData.portrait_key,
          image: adminData.portrait_url,
          calibration: adminData.portrait_calibration || '',
          params: adminData.portrait_params || null,
          detected: Boolean(adminData.portrait_detected),
          width: Number(adminData.portrait_width || 0),
          height: Number(adminData.portrait_height || 0),
        }]
        : []);
    if (!rawPoses.length) {
      row.hidden = true;
      return;
    }
    row.hidden = false;
    row.classList.toggle('is-single', rawPoses.length === 1);

    const buildSavedItems = () => rawPoses.map(pose => ({
      portraitKey: pose.key || '',
      imageDataUrl: pose.image,
      detected: Boolean(pose.detected),
      adjusted: false,
      width: Number(pose.width || 0),
      height: Number(pose.height || 0),
      calibration: window.FlowMouthEditor ? window.FlowMouthEditor.cloneCalibration(pose.params) : pose.params,
      replacedImageBase64: '',
      testCache: null,
    }));

    const openSavedMouthEditor = (startIndex, preparedItems = null) => {
      if (!window.FlowMouthEditor) return;
      const items = preparedItems || buildSavedItems();
      const initialFingerprints = rawPoses.map((pose, idx) => (
        calFingerprint(window.FlowMouthEditor.cloneCalibration(pose.params))
      ));
      wizardMouthEditor ||= window.FlowMouthEditor.create();
      wizardMouthEditor.open(items, startIndex, updated => {
        saveUpdatedSavedCharacter(updated, initialFingerprints, {
          skinId: skin?.id || '',
          isSinglePortrait,
        });
      }, {
        saveOnDoneOnly: true,
        labelPrefix: 'Поза',
        singleLabel: 'Портрет',
      });
    };

    const ICON_SWAP_PHOTO = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 2.5a1.8 1.8 0 0 1 2.5 2.5L5.5 13.5 2 14.5l1-3.5Z"/></svg>';

    rawPoses.forEach((pose, index) => {
      const card = document.createElement('div');
      card.className = 'saved-skin-cal-item';

      const thumbWrap = document.createElement('div');
      thumbWrap.className = 'saved-pose-thumb-wrap';
      const img = document.createElement('img');
      img.src = pose.image;
      img.alt = isSinglePortrait ? 'Портрет персонажа' : `Поза ${index + 1}`;
      const replaceLbl = document.createElement('label');
      replaceLbl.className = 'saved-pose-replace-btn';
      replaceLbl.title = isSinglePortrait ? 'Заменить картинку персонажа' : `Заменить картинку позы ${index + 1}`;
      replaceLbl.innerHTML = ICON_SWAP_PHOTO;
      const replaceInput = document.createElement('input');
      replaceInput.type = 'file';
      replaceInput.accept = 'image/png,image/jpeg,image/webp';
      replaceInput.hidden = true;
      replaceInput.onchange = async () => {
        const file = replaceInput.files?.[0];
        if (!file) return;
        try {
          const dataUrl = await readImage(file);
          const b64 = dataUrl.split(',')[1];
          const items = buildSavedItems();
          items[index].imageDataUrl = dataUrl;
          items[index].replacedImageBase64 = b64;
          items[index].portraitKey = '';
          items[index].width = 0;
          items[index].height = 0;
          items[index].adjusted = true;
          updateSaveFooterUI('Ищем губы на новой картинке…', '');
          try {
            const det = await request('/api/admin/pose/detect', { image: b64 });
            items[index].detected = Boolean(det.detected);
            items[index].width = Number(det.width || 0);
            items[index].height = Number(det.height || 0);
            if (det.params && window.FlowMouthEditor) {
              items[index].calibration = window.FlowMouthEditor.cloneCalibration(det.params);
            }
          } catch {
            items[index].detected = false;
          }
          if (!isStyleDirty) updateSaveFooterUI('', '');
          openSavedMouthEditor(index, items);
        } catch (err) {
          alert(err.message);
        } finally {
          replaceInput.value = '';
        }
      };
      replaceLbl.append(replaceInput);
      thumbWrap.append(img, replaceLbl);
      card.append(thumbWrap);

      const foot = document.createElement('div');
      foot.className = 'saved-skin-cal-foot';
      if (pose.calibration) {
        const a = document.createElement('a');
        a.href = pose.calibration;
        a.target = '_blank';
        a.rel = 'noopener';
        a.textContent = isSinglePortrait ? 'Раскадровка' : `Раскадровка · ${index + 1}`;
        foot.append(a);
      } else {
        const num = document.createElement('span');
        num.className = 'saved-pose-num';
        num.textContent = isSinglePortrait ? 'Портрет' : `Поза ${index + 1}`;
        foot.append(num);
      }
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'pose-cal-btn';
      editBtn.textContent = 'Рот и тест';
      editBtn.onclick = () => openSavedMouthEditor(index);
      foot.append(editBtn);

      card.append(foot);
      row.append(card);
    });
  }

  function renderSkins() {
    const container = byId('skinCards');
    if (!container) return;
    container.replaceChildren();
    const skins = adminData.skins || [];
    const hasSavedChar = Boolean(skins.length || adminData.portrait_url);
    const box = byId('newSkinBox');

    const selectMode = (mode, skinId = '') => {
      state.characterMode = mode;
      if (mode === 'skin') state.skinId = skinId;
      syncControlsUI();
      renderSkins();
      renderPresetGrid();
      refreshLivePreview();
    };

    const ICON_REAL_VID = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2" y="5" width="14" height="14" rx="2.5"/><polygon points="16 10 22 7 22 17 16 14 16 10"/></svg>';

    if (!hasSavedChar) {
      container.classList.add('is-empty-mode');
      const makeModeCard = (title, sub, mode) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'skin-mode-card' + (state.characterMode === mode ? ' active' : '');
        btn.innerHTML = `<strong>${title}</strong><span>${sub}</span>`;
        btn.onclick = () => selectMode(mode);
        container.append(btn);
      };
      const cnt = uploadedPoses.filter(Boolean).length;
      makeModeCard('Добавить персонажа', cnt ? `Загружено ${cnt} из 4 поз` : 'Новый персонаж или скин', 'new_skin');
      makeModeCard('Реальное видео', 'Спикер в кадре + звук из видео', 'real_video');
      makeModeCard('Без персонажа', 'Скрыть во всех сценах', 'none');
    } else {
      container.classList.remove('is-empty-mode');
      const deleteSkinCard = async skin => {
        if (!window.confirm(`Удалить персонажа «${skin.name}»?`)) return;
        try {
          isSelfSaving = true;
          const delRes = await request('/api/admin/skin/delete', { skin: skin.id });
          const [tokensRes, adminRes, verRes] = await Promise.all([
            request('/api/tokens'),
            request('/api/admin'),
            request('/api/tokens/version').catch(() => ({})),
          ]);
          baseTokens = tokensRes;
          adminData = adminRes;
          if (verRes?.version) knownTokensVersion = verRes.version;
          const remaining = adminData.skins || [];
          if (!remaining.length && !adminData.portrait_url) {
            state.skinId = '';
            if (state.characterMode === 'skin') state.characterMode = 'new_skin';
          } else {
            state.skinId = delRes.activeSkin || adminData.active_skin || remaining[0]?.id || '';
            if (state.characterMode !== 'none') state.characterMode = 'skin';
          }
          savedStyleSnapshot = serializeStyleDraft();
          isStyleDirty = hasEphemeralChanges();
          renderSkins();
          renderPresetGrid();
          refreshLivePreview();
          updateSaveFooterUI('Персонаж удалён', 'ok');
          clearTimeout(saveMsgTimer);
          saveMsgTimer = setTimeout(() => {
            if (!isStyleDirty) updateSaveFooterUI('', '');
          }, 3500);
        } catch (err) {
          updateSaveFooterUI(err.message, '');
        } finally {
          isSelfSaving = false;
        }
      };

      const ICON_ADD_CHAR = '<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
      const ICON_NO_CHAR = '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/></svg>';

      const makeCard = (id, title, subTag, imgUrl, mode, skinObj = null, { isAdd = false } = {}) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const active = state.characterMode === mode && (mode !== 'skin' || state.skinId === id);
        btn.className = 'skin-card' + (isAdd ? ' is-add-card' : '') + (active ? ' active' : '');
        const thumbBody = imgUrl
          ? `<img src="${imgUrl}" alt="${title}">`
          : (mode === 'real_video' ? ICON_REAL_VID : (isAdd ? ICON_ADD_CHAR : ICON_NO_CHAR));
        btn.innerHTML = `<div class="skin-thumb">${thumbBody}</div><span>${title}</span>${subTag ? `<small class="skin-sub-tag">${subTag}</small>` : ''}`;
        btn.onclick = () => selectMode(mode, id);

        if (skinObj) {
          const wrap = document.createElement('div');
          wrap.className = 'skin-card-wrap';
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'skin-card-del';
          delBtn.setAttribute('aria-label', `Удалить персонажа ${skinObj.name}`);
          delBtn.title = 'Удалить персонажа';
          delBtn.innerHTML = '<svg viewBox="0 0 16 16" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3.5" y1="3.5" x2="12.5" y2="12.5"/><line x1="12.5" y1="3.5" x2="3.5" y2="12.5"/></svg>';
          delBtn.onclick = e => {
            e.stopPropagation();
            deleteSkinCard(skinObj);
          };
          wrap.append(btn, delBtn);
          container.append(wrap);
        } else {
          container.append(btn);
        }
      };
      if (!skins.length) {
        makeCard('', 'Персонаж студии', 'Активный портрет', adminData.portrait_url || '', 'skin');
      } else {
        skins.forEach(s => makeCard(s.id, s.name, '4 позы · липсинк', s.poses?.[0]?.image || '', 'skin', s));
      }
      const cnt = uploadedPoses.filter(Boolean).length;
      makeCard('__new__', 'Добавить персонажа', cnt ? `Загружено ${cnt} из 4 поз` : 'Новый персонаж или скин', '', 'new_skin', null, { isAdd: true });
      makeCard('__real_video__', 'Реальное видео', 'Спикер в кадре', '', 'real_video');
      makeCard('__none__', 'Без персонажа', 'Скрыть во всех сценах', '', 'none');
    }

    if (box) {
      box.hidden = state.characterMode !== 'new_skin';
      if (!box.hidden) setupPoseUploads();
    }
    renderSavedSkinCalibration();
  }

  function setupPoseUploads() {
    const grid = byId('poseUploadGrid');
    if (!grid || grid.children.length) return;
    for (let i = 0; i < 4; i++) {
      const slot = document.createElement('div');
      slot.className = 'pose-slot';
      slot.innerHTML = `<label class="pose-drop-area">
          <input type="file" accept="image/png,image/jpeg,image/webp" hidden>
          <span class="pose-drop-placeholder">
            <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>
          </span>
          <img alt="Поза ${i + 1}" hidden>
          <span class="pose-cal-badge" hidden></span>
          <button type="button" class="pose-clear-btn" aria-label="Убрать позу ${i + 1}" title="Убрать фото" hidden><svg viewBox="0 0 16 16" width="11" height="11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3.5" y1="3.5" x2="12.5" y2="12.5"/><line x1="12.5" y1="3.5" x2="3.5" y2="12.5"/></svg></button>
        </label>
        <div class="pose-slot-foot">
          <span class="pose-slot-num">Поза ${i + 1}</span>
          <button type="button" class="pose-cal-btn" hidden>Рот и тест</button>
        </div>`;
      const input = slot.querySelector('input');
      const badge = slot.querySelector('.pose-cal-badge');
      const calBtn = slot.querySelector('.pose-cal-btn');
      const clearBtn = slot.querySelector('.pose-clear-btn');
      calBtn.onclick = () => openWizardMouthEditorAt(i);
      clearBtn.onclick = e => {
        e.preventDefault();
        e.stopPropagation();
        input.value = '';
        uploadedPoses[i] = null;
        poseItems[i] = emptyPoseItem();
        updatePoseSlotUI(i);
        renderSkins();
        refreshLivePreview();
        syncDraftPersistence();
      };
      input.onchange = async () => {
        const file = input.files[0];
        if (!file) {
          uploadedPoses[i] = null;
          poseItems[i] = emptyPoseItem();
          updatePoseSlotUI(i);
          syncDraftPersistence();
          return;
        }
        try {
          const dataUrl = await readImage(file);
          if (input.files[0] !== file) return;
          uploadedPoses[i] = dataUrl;
          poseItems[i] = { ...emptyPoseItem(), imageDataUrl: dataUrl };
          state.characterMode = 'new_skin';
          updatePoseSlotUI(i);
          if (badge) {
            badge.hidden = false;
            badge.className = 'pose-cal-badge';
            badge.textContent = 'Поиск…';
          }
          renderSkins();
          refreshLivePreview();
          try {
            const det = await request('/api/admin/pose/detect', { image: dataUrl.split(',')[1] });
            if (input.files[0] !== file) return;
            poseItems[i].detected = Boolean(det.detected);
            poseItems[i].width = Number(det.width || 0);
            poseItems[i].height = Number(det.height || 0);
            if (det.params && window.FlowMouthEditor) {
              poseItems[i].calibration = window.FlowMouthEditor.cloneCalibration(det.params);
            }
          } catch {
            if (input.files[0] !== file) return;
          }
          updatePoseSlotUI(i);
          syncDraftPersistence();
        } catch (err) {
          if (input.files[0] !== file) return;
          input.value = '';
          alert(err.message);
        }
      };
      grid.append(slot);
    }
    const openBtn = byId('openWizardMouthEditorBtn');
    if (openBtn && !openBtn.dataset.bound) {
      openBtn.dataset.bound = '1';
      openBtn.onclick = () => {
        const firstValid = Math.max(0, poseItems.findIndex(p => p.imageDataUrl));
        openWizardMouthEditorAt(firstValid);
      };
    }
  }

  function setColorWithHex(id, val) {
    const hex = toHex6(val, '#111111');
    const el = byId(id);
    if (el && document.activeElement !== el) el.value = hex;
    const textEl = document.querySelector(`.hex-input[data-hex-for="${id}"]`);
    if (textEl && document.activeElement !== textEl) {
      textEl.value = hex;
      textEl.classList.remove('invalid');
    }
  }

  function syncScreenColorControls() {
    const activeScreen = getActiveEditScreen();
    const meta = SCREEN_META[activeScreen] || SCREEN_META.paper;
    const screenBgHex = resolveScreenPropHex(activeScreen, 'bg');
    lastSeekScreen = activeScreen;

    byId('previewBgSwitch')?.querySelectorAll('.bg-tab').forEach(btn => {
      const pbg = btn.dataset.pbg;
      btn.classList.toggle('active', pbg === state.previewBg);
      const isOff = Boolean(pbg && !state.allowedBackgrounds.includes(pbg));
      btn.classList.toggle('is-disabled-screen', isOff);
      if (pbg) {
        btn.title = isOff ? 'Экран выключен в «Основе» (нажмите, чтобы посмотреть)' : `Показать экран: ${btn.textContent}`;
      }
    });

    const resetScreenBtn = byId('resetScreenColorsBtn');
    if (resetScreenBtn) {
      resetScreenBtn.textContent = `Сбросить: ${meta.label}`;
      resetScreenBtn.title = STYLE_PRESETS_ENABLED
        ? `Вернуть цвета экрана «${meta.label}» по пресету`
        : `Вернуть цвета экрана «${meta.label}» по умолчанию`;
    }

    const syncBadgeAndDots = (cardEl, activeScreen, dotColorFn) => {
      if (!cardEl) return;
      const metaCur = SCREEN_META[activeScreen] || SCREEN_META.paper;
      const bgCur = resolveScreenPropHex(activeScreen, 'bg');
      const nameEl = cardEl.querySelector('[data-sc-name]');
      const dotEl = cardEl.querySelector('.sc-badge-dot');
      if (nameEl) nameEl.textContent = metaCur.label;
      if (dotEl) dotEl.style.background = bgCur;
      cardEl.querySelectorAll('.sc-dot[data-sc-switch]').forEach(dotBtn => {
        const sKey = dotBtn.dataset.scSwitch;
        const sMeta = SCREEN_META[sKey];
        dotBtn.style.background = dotColorFn(sKey);
        dotBtn.classList.toggle('active', sKey === activeScreen);
        dotBtn.classList.toggle('is-off', Boolean(sMeta && !state.allowedBackgrounds.includes(sMeta.bgFlag)));
      });
    };

    document.querySelectorAll('.sc-color-card[data-sc-prop]').forEach(card => {
      const prop = card.dataset.scProp;
      if (prop === 'glow_color') return;
      const colorInput = card.querySelector(`[data-sc-input="${prop}"]`);
      if (colorInput?.id) {
        setColorWithHex(colorInput.id, resolveScreenPropHex(activeScreen, prop));
      }
      syncBadgeAndDots(card, activeScreen, sKey => resolveScreenPropHex(sKey, prop));
    });

    // Свечение фона по экранам
    const bgGlow = resolveScreenBgGlow(activeScreen);
    setColorWithHex('screenBgGlowColor', bgGlow.color);
    byId('resetScreenGlowBtn')?.classList.toggle('active', !bgGlow.isCustom);
    const bgGlowRangeEl = byId('screenBgGlowRange');
    if (bgGlowRangeEl) {
      bgGlowRangeEl.value = String(Math.round(bgGlow.opacity * 100));
      syncRangeTrack(bgGlowRangeEl, byId('screenBgGlowVal'), '%');
    }
    syncBadgeAndDots(byId('screenGlowCard'), activeScreen, sKey => {
      const g = resolveScreenBgGlow(sKey);
      return g.opacity > 0.005 ? g.color : resolveScreenPropHex(sKey, 'bg');
    });

    // Тень карточек по экранам, мягкая тень и свечение карточек
    const scrShadow = resolveScreenShadow(activeScreen);
    byId('screenShadowPills')?.querySelectorAll('[data-scr-shadow]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.scrShadow === scrShadow.overrideStyle);
    });
    syncBadgeAndDots(byId('screenShadowCard'), activeScreen, sKey => resolveScreenPropHex(sKey, 'bg'));

    const shadowOffsetRowEl = byId('shadowOffsetRow');
    if (shadowOffsetRowEl) shadowOffsetRowEl.hidden = !(scrShadow.style === 'halftone' || scrShadow.style === 'hard');
    const softShadowRowEl = byId('softShadowRow');
    if (softShadowRowEl) softShadowRowEl.hidden = scrShadow.style !== 'soft';
    const softBlurEl = byId('softShadowBlurRange');
    if (softBlurEl) {
      softBlurEl.value = String(Math.round(scrShadow.softBlur));
      syncRangeTrack(softBlurEl, byId('softShadowBlurVal'), ' px');
    }
    const softOpEl = byId('softShadowOpacityRange');
    if (softOpEl) {
      softOpEl.value = String(Math.round(scrShadow.softOpacity * 100));
      syncRangeTrack(softOpEl, byId('softShadowOpacityVal'), '%');
    }
    const curBgBucket = state.backgrounds?.[activeScreen] || {};
    byId('resetSoftShadowBtn')?.classList.toggle(
      'active',
      curBgBucket.soft_shadow_blur == null && curBgBucket.soft_shadow_opacity == null && state.softShadowBlur === 20 && Math.abs(state.softShadowOpacity - 0.2) < 0.005
    );
    syncBadgeAndDots(softShadowRowEl, activeScreen, sKey => resolveScreenPropHex(sKey, 'bg'));

    const shadowGlowRowEl = byId('shadowGlowRow');
    if (shadowGlowRowEl) shadowGlowRowEl.hidden = scrShadow.style !== 'glow';
    setColorWithHex('shadowGlowColorInput', scrShadow.glowColorHex);
    byId('resetShadowGlowBtn')?.classList.toggle('active', !scrShadow.glowColorRaw);
    const shGlowOpEl = byId('shadowGlowOpacityRange');
    if (shGlowOpEl) {
      shGlowOpEl.value = String(Math.round(scrShadow.glowOpacity * 100));
      syncRangeTrack(shGlowOpEl, byId('shadowGlowOpacityVal'), '%');
    }
    syncBadgeAndDots(shadowGlowRowEl, activeScreen, sKey => {
      const sh = resolveScreenShadow(sKey);
      return sh.style === 'glow' ? sh.glowColorHex : resolveScreenPropHex(sKey, 'bg');
    });

    // Печати по экранам (рамка, фон внутри, текст внутри)
    const scrStamp = resolveScreenStamp(activeScreen);
    byId('stampColorPills')?.querySelectorAll('[data-scol]').forEach(btn => {
      btn.classList.toggle('active', scrStamp.borderToken === btn.dataset.scol);
    });
    setColorWithHex('stampColorInput', scrStamp.borderHex);
    syncBadgeAndDots(byId('stampBorderCard'), activeScreen, sKey => resolveScreenStamp(sKey).borderHex);

    byId('stampBgPills')?.querySelectorAll('[data-sbg]').forEach(btn => {
      btn.classList.toggle('active', scrStamp.bgToken === btn.dataset.sbg);
    });
    setColorWithHex('stampBgColorInput', scrStamp.bgHex === 'transparent' ? '#FFFFFF' : scrStamp.bgHex);
    syncBadgeAndDots(byId('stampBgCard'), activeScreen, sKey => {
      const st = resolveScreenStamp(sKey);
      return st.bgHex === 'transparent' ? resolveScreenPropHex(sKey, 'bg') : st.bgHex;
    });

    byId('stampTextPills')?.querySelectorAll('[data-stcol]').forEach(btn => {
      btn.classList.toggle('active', scrStamp.textToken === btn.dataset.stcol);
    });
    setColorWithHex('stampTextColorInput', scrStamp.textHex);
    syncBadgeAndDots(byId('stampTextCard'), activeScreen, sKey => resolveScreenStamp(sKey).textHex);

    // Значки и цвет иконок по экранам и типам карточек (обычная / акцентная)
    const hasBadgeFill = state.badgeStyle === 'solid' || state.badgeStyle === 'bordered';
    const badgeFillGridEl = byId('badgeFillGrid');
    if (badgeFillGridEl) badgeFillGridEl.hidden = !hasBadgeFill;
    [
      ['badgeFillNormalCard', 'badgeFillColor', 'resetBadgeFillBtn', 'normal', 'fill'],
      ['badgeFillAccentCard', 'accentBadgeFillColor', 'resetAccentBadgeFillBtn', 'accent', 'fill'],
      ['badgeInkNormalCard', 'badgeInkColor', 'resetBadgeInkBtn', 'normal', 'ink'],
      ['badgeInkAccentCard', 'accentBadgeInkColor', 'resetAccentBadgeInkBtn', 'accent', 'ink'],
    ].forEach(([cardId, inputId, resetBtnId, variant, kind]) => {
      const curBadge = resolveScreenBadge(activeScreen, variant);
      const hex = kind === 'fill' ? curBadge.fillHex : curBadge.inkHex;
      const raw = kind === 'fill' ? curBadge.fillRaw : curBadge.inkRaw;
      setColorWithHex(inputId, hex);
      byId(resetBtnId)?.classList.toggle('active', !raw);
      syncBadgeAndDots(byId(cardId), activeScreen, sKey => {
        const sb = resolveScreenBadge(sKey, variant);
        return kind === 'fill' ? sb.fillHex : sb.inkHex;
      });
    });

    // Обводка, доп. текст, леттеринг и стрелки по экранам
    const scrBorder = resolveScreenBorder(activeScreen);
    setColorWithHex('borderColorInput', scrBorder.hex);
    byId('resetBorderColorBtn')?.classList.toggle('active', !scrBorder.raw);
    syncBadgeAndDots(byId('borderColorCard'), activeScreen, sKey => resolveScreenBorder(sKey).hex);

    [
      ['kpiColorCard', 'kpiColorPills', 'kpicol', 'kpiColorInput', resolveScreenKpi],
      ['letteringColorCard', 'letteringColorPills', 'lcol', 'letteringColorInput', resolveScreenLettering],
      ['arrowColorCard', 'arrowColorPills', 'acol', 'arrowColorInput', resolveScreenArrow],
    ].forEach(([cardId, pillsId, attr, inputId, resolver]) => {
      const cur = resolver(activeScreen);
      byId(pillsId)?.querySelectorAll(`[data-${attr}]`).forEach(btn => {
        btn.classList.toggle('active', cur.token === btn.dataset[attr]);
      });
      setColorWithHex(inputId, cur.hex);
      syncBadgeAndDots(byId(cardId), activeScreen, sKey => resolver(sKey).hex);
    });

    const hlResetBtn = byId('resetHighlightAutoBtn');
    if (hlResetBtn) {
      hlResetBtn.hidden = activeScreen !== 'paper';
      hlResetBtn.classList.toggle('active', !state.backgrounds?.paper?.highlight);
    }

    const activeBucket = state.backgrounds?.[activeScreen] || {};
    byId('resetHighlightBgAutoBtn')?.classList.toggle('active', !activeBucket.highlight_bg);
    const plaqueDefaults = {
      card: { paper: '#E8E4DA', dark: '#2D2D38', alert: '#EAE6DF' },
      accent_card: { paper: '#2E2E3A', dark: '#FF9F00', alert: '#2D2D38' },
    };
    const plaqueInputMap = { card: 'screenCardGradColor', accent_card: 'screenAccentCardGradColor' };
    for (const prop of ['card', 'accent_card']) {
      const gradVal = activeBucket[`${prop}_grad_to`] || '';
      const angVal = Number.isFinite(Number(activeBucket[`${prop}_grad_angle`])) ? Number(activeBucket[`${prop}_grad_angle`]) : 135;
      const defCol = plaqueDefaults[prop][activeScreen] || '#2D2D38';
      document.querySelector(`[data-plaque-grad="${prop}"]`)?.classList.toggle('active', Boolean(gradVal));
      const rowEl = byId(`plaqueGradRow_${prop}`);
      if (rowEl) rowEl.hidden = !gradVal;
      setColorWithHex(plaqueInputMap[prop], toHex6(gradVal || defCol, defCol));
      document.querySelectorAll(`[data-plaque-angle="${prop}"] [data-angle]`).forEach(btn => {
        btn.classList.toggle('active', Number(btn.dataset.angle) === angVal);
      });
    }
  }

  function syncControlsUI() {
    renderSwatches();
    const accentHex = resolveAccentHex(state.activeTheme);
    const darkHlHex = toHex6(state.backgrounds?.dark?.highlight, '#FFE600');

    byId('accentGradModePills')?.querySelectorAll('[data-agrad]').forEach(btn => {
      btn.classList.toggle('active', (btn.dataset.agrad === 'gradient') === state.accentGradEnabled);
    });
    const agRow = byId('accentGradRow');
    if (agRow) agRow.hidden = !state.accentGradEnabled;
    setColorWithHex('accentGradColor2', toHex6(state.accentGradColor2 || '#FF8A00', '#FF8A00'));
    byId('accentGradAnglePills')?.querySelectorAll('[data-angle]').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.angle) === Number(state.accentGradAngle));
    });

    setActiveWizTab(state.activeTab || 'base');
    syncScreenColorControls();
    byId('templatePills')?.querySelectorAll('[data-tpl]').forEach(btn => btn.classList.toggle('active', btn.dataset.tpl === state.template));
    const curSpMode = state.characterMode === 'real_video'
      ? 'real_video'
      : (state.characterMode === 'none' ? 'none' : 'character');
    byId('speakerPreviewModePills')?.querySelectorAll('[data-spmode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.spmode === curSpMode);
    });
    const sampleRow = byId('speakerDefaultSampleRow');
    if (sampleRow) sampleRow.hidden = curSpMode !== 'real_video';
    const sampleLbl = byId('speakerPreviewSampleLabel');
    if (sampleLbl) sampleLbl.textContent = state.speakerSampleName || 'Примерить фото/видео';
    const sampleClr = byId('speakerPreviewSampleClear');
    if (sampleClr) sampleClr.hidden = !state.speakerSampleUrl;
    byId('bgPills')?.querySelectorAll('[data-bg]').forEach(btn => btn.classList.toggle('active', state.allowedBackgrounds.includes(btn.dataset.bg)));

    byId('surfacePills')?.querySelectorAll('[data-surface]').forEach(btn => btn.classList.toggle('active', btn.dataset.surface === state.cardSurface));
    const cardOpEl = byId('cardOpacityRange');
    if (cardOpEl) {
      cardOpEl.value = String(Math.round(state.cardOpacity * 100));
      syncRangeTrack(cardOpEl, byId('cardOpacityVal'), '%');
    }
    byId('radiusPills')?.querySelectorAll('[data-radius]').forEach(btn => btn.classList.toggle('active', Number(btn.dataset.radius) === state.radius));
    byId('cardGapPills')?.querySelectorAll('[data-gap]').forEach(btn => btn.classList.toggle('active', Number(btn.dataset.gap) === state.cardGap));
    byId('shadowPills')?.querySelectorAll('[data-shadow]').forEach(btn => btn.classList.toggle('active', btn.dataset.shadow === state.shadowStyle));
    const setRowHidden = (id, hidden) => {
      const el = byId(id);
      if (el) el.hidden = Boolean(hidden);
    };
    byId('shadowOffsetPills')?.querySelectorAll('[data-offset]').forEach(btn => btn.classList.toggle('active', Number(btn.dataset.offset) === state.halftoneOffset));
    byId('borderWidthPills')?.querySelectorAll('[data-bw]').forEach(btn => btn.classList.toggle('active', Number(btn.dataset.bw) === state.borderWidth));

    setRowHidden('arrowColorRow', !state.arrows);
    setRowHidden('stampColorRow', !state.stamps);

    byId('badgeStylePills')?.querySelectorAll('[data-badge]').forEach(btn => btn.classList.toggle('active', btn.dataset.badge === state.badgeStyle));
    byId('badgeRadiusPills')?.querySelectorAll('[data-bradius]').forEach(btn => btn.classList.toggle('active', Number(btn.dataset.bradius) === state.badgeRadius));
    byId('badgeLogicPills')?.querySelectorAll('[data-blogic]').forEach(btn => {
      const k = btn.dataset.blogic;
      btn.classList.toggle('active', k === 'icons' ? state.iconsEnabled : k === 'auto_badges' ? state.autoBadges : state.autoHighlight);
    });

    byId('patternPills')?.querySelectorAll('[data-pattern]').forEach(btn => btn.classList.toggle('active', btn.dataset.pattern === state.pattern));
    const isCleanPattern = state.pattern === 'clean';
    setRowHidden('patternSizeRow', isCleanPattern);
    setRowHidden('patternOpacityRow', isCleanPattern);
    byId('patternSizePills')?.querySelectorAll('[data-psize]').forEach(btn => btn.classList.toggle('active', Number(btn.dataset.psize) === state.patternSize));

    const patOpEl = byId('patternOpacityRange');
    if (patOpEl) {
      patOpEl.value = String(Math.round(state.patternOpacity * 100));
      syncRangeTrack(patOpEl, byId('patternOpacityVal'), '%');
    }
    const grainEl = byId('grainRange');
    if (grainEl) {
      grainEl.value = String(Math.round(state.grainOpacity * 100));
      syncRangeTrack(grainEl, byId('grainVal'), '%');
    }
    const vigEl = byId('vignetteRange');
    if (vigEl) {
      vigEl.value = String(Math.round(state.vignetteOpacity * 100));
      syncRangeTrack(vigEl, byId('vignetteVal'), '%');
    }
    setColorWithHex('outroGlowColorInput', toHex6(state.outroGlowColor || accentHex, accentHex));
    const outroEl = byId('outroGlowRange');
    if (outroEl) {
      outroEl.value = String(Math.round(state.outroGlowOpacity * 100));
      syncRangeTrack(outroEl, byId('outroGlowVal'), '%');
    }

    byId('fontPills')?.querySelectorAll('[data-font]').forEach(btn => btn.classList.toggle('active', btn.dataset.font === state.displayFont));
    byId('sansFontPills')?.querySelectorAll('[data-sans]').forEach(btn => btn.classList.toggle('active', btn.dataset.sans === state.sansFont));
    byId('letteringFontPills')?.querySelectorAll('[data-lfont]').forEach(btn => btn.classList.toggle('active', btn.dataset.lfont === state.letteringFont));
    const letSzEl = byId('letteringSizeRange');
    if (letSzEl) {
      letSzEl.value = String(state.letteringSize);
      syncRangeTrack(letSzEl, byId('letteringSizeVal'), ' px');
    }

    byId('keywordStylePills')?.querySelectorAll('[data-kw]').forEach(btn => btn.classList.toggle('active', btn.dataset.kw === state.keywordStyle));
    const isPillKw = state.keywordStyle === 'highlight_pill';
    setRowHidden('keywordPillBgRow', !isPillKw);
    const kwTitleEl = byId('keywordColorTitle');
    if (kwTitleEl) kwTitleEl.textContent = isPillKw ? 'Цвет текста плашки' : 'Цвет выделения слов';
    byId('keywordFontPills')?.querySelectorAll('[data-kwfont]').forEach(btn => btn.classList.toggle('active', btn.dataset.kwfont === state.keywordFont));
    byId('captionSizePills')?.querySelectorAll('[data-capsize]').forEach(btn => btn.classList.toggle('active', Number(btn.dataset.capsize) === state.captionSize));

    document.querySelectorAll('.fx-row[data-fx]').forEach(btn => {
      const fx = btn.dataset.fx;
      const active = fx === 'arrows' ? state.arrows
        : fx === 'stamps' ? state.stamps
        : fx === 'clicks' ? state.clicks
        : fx === 'header' ? state.showHeader !== false
        : fx === 'brand' ? state.showBrand !== false
        : state.handLettering;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    });
    const letWrap = byId('letteringDetailsWrap');
    if (letWrap) letWrap.hidden = !state.handLettering;
    byId('transitionPills')?.querySelectorAll('[data-trans]').forEach(btn => btn.classList.toggle('active', btn.dataset.trans === state.transition));

    const normPlat = state.ctaPreviewPlatform === 'instagram' ? 'instagram' : 'other';
    byId('ctaPlatformPills')?.querySelectorAll('[data-cplat]').forEach(btn => btn.classList.toggle('active', btn.dataset.cplat === normPlat));
    byId('ctaBgPills')?.querySelectorAll('[data-ctabg]').forEach(btn => btn.classList.toggle('active', btn.dataset.ctabg === state.ctaBg));
    byId('ctaConfettiPills')?.querySelectorAll('[data-confetti]').forEach(btn => btn.classList.toggle('active', (btn.dataset.confetti === 'true') === state.ctaConfetti));
    setColorWithHex('ctaCardBgColor', toHex6(state.ctaCardBg || '#FFFFFF', '#FFFFFF'));
    byId('resetCtaCardBgBtn')?.classList.toggle('active', !state.ctaCardBg);
    setColorWithHex('ctaBarBgColor', toHex6(state.ctaBarBg || '#111116', '#111116'));
    byId('resetCtaBarBgBtn')?.classList.toggle('active', !state.ctaBarBg);
    setColorWithHex('ctaButtonBgColor', toHex6(state.ctaButtonBg || accentHex, accentHex));
    byId('resetCtaButtonBgBtn')?.classList.toggle('active', !state.ctaButtonBg);
    const defaultDoneHex = toHex6((state.backgrounds?.arrow_colors?.green || baseTokens.arrow_defaults?.colors?.green || '#05C46B'), '#05C46B');
    setColorWithHex('ctaDoneBgColor', toHex6(state.ctaDoneBg || defaultDoneHex, defaultDoneHex));
    byId('resetCtaDoneBgBtn')?.classList.toggle('active', !state.ctaDoneBg);
    const defaultBadgeHex = toHex6(darkHlHex || '#FFE600', '#FFE600');
    setColorWithHex('ctaBadgeBgColor', toHex6(state.ctaBadgeBg || defaultBadgeHex, defaultBadgeHex));
    byId('resetCtaBadgeBgBtn')?.classList.toggle('active', !state.ctaBadgeBg);

    byId('brandName').value = state.brandName;
    byId('brandHandle').value = state.brandHandle;
    if (byId('brandTelegramUrl') && document.activeElement !== byId('brandTelegramUrl')) {
      byId('brandTelegramUrl').value = state.brandTelegramUrl;
    }
    syncGifCountUI();
    byId('voiceModeCards')?.querySelectorAll('[data-vmode]').forEach(btn => btn.classList.toggle('active', btn.dataset.vmode === state.voiceMode));
    byId('voiceConfigBox').hidden = state.voiceMode === 'manual';
    byId('lumeanTplWrap').hidden = state.voiceMode !== 'lumean';
    byId('elevenVoiceWrap').hidden = state.voiceMode !== 'elevenlabs';
    byId('apiKeyLabel').textContent = state.voiceMode === 'elevenlabs' ? 'Ключ ElevenLabs API' : 'Ключ Lumean API';
    byId('lumeanTemplate').value = state.lumeanTemplate;
    renderElevenVoicesSelect(wizElevenVoices, state.elevenlabsVoiceId);
    if (byId('voiceApiKey') && document.activeElement !== byId('voiceApiKey')) {
      byId('voiceApiKey').value = state.voiceApiKey;
    }
    byId('wizGifModeCards')?.querySelectorAll('[data-gmode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.gmode === state.gifMode);
    });
    const kieBox = byId('kieConfigBox');
    if (kieBox) kieBox.hidden = state.gifMode !== 'kie';
    const kieInput = byId('kieApiKey');
    if (kieInput) {
      kieInput.placeholder = adminData?.keys?.KIE_API_KEY ? 'Ключ сохранён (введите новый для замены)' : 'Введите KIE_API_KEY';
      if (document.activeElement !== kieInput) kieInput.value = state.kieApiKey;
    }
    const kieStatus = byId('wizKieStatus');
    if (state.gifMode === 'kie' && adminData?.keys?.KIE_API_KEY && kieStatus && !kieStatus.dataset.loaded) {
      kieStatus.dataset.loaded = '1';
      checkWizardKieBalance();
    }
    renderGifStyleStep();
    syncWizardMusicUI();
  }

  function renderElevenVoicesSelect(voices, selected) {
    const sel = byId('elevenVoiceId');
    if (!sel) return;
    sel.replaceChildren(new Option('Выберите голос', ''));
    for (const [label, isClone] of [['Голоса', false], ['Клоны голосов', true]]) {
      const group = document.createElement('optgroup');
      group.label = label;
      for (const voice of voices || []) {
        const clone = ['cloned', 'professional'].includes(voice.category);
        if (clone === isClone) group.append(new Option(voice.name, voice.id));
      }
      if (group.children.length) sel.append(group);
    }
    const selId = selected || '';
    if (selId && !Array.from(sel.options).some(o => o.value === selId)) {
      sel.add(new Option(`Сохранённый голос (${selId})`, selId));
    }
    sel.value = selId;
  }

  async function loadWizardElevenVoices() {
    const statusEl = byId('wizElevenStatus');
    const loadBtn = byId('wizLoadElevenVoicesBtn');
    if (wizElevenLoading) return;
    const typedKey = state.voiceApiKey.trim();
    const hasSavedKey = Boolean(adminData?.keys?.ELEVENLABS_API_KEY);
    if (!hasSavedKey && !typedKey) {
      renderElevenVoicesSelect(wizElevenVoices, state.elevenlabsVoiceId);
      if (statusEl) statusEl.textContent = 'Введите ключ ElevenLabs API справа и нажмите «Обновить».';
      return;
    }
    wizElevenLoading = true;
    if (loadBtn) loadBtn.disabled = true;
    if (statusEl) statusEl.textContent = 'Загружаем голоса…';
    try {
      if (typedKey) {
        await request('/api/admin/keys', { ELEVENLABS_API_KEY: typedKey });
        adminData.keys = adminData.keys || {};
        adminData.keys.ELEVENLABS_API_KEY = true;
        state.voiceApiKey = '';
        if (byId('voiceApiKey')) byId('voiceApiKey').value = '';
        syncDraftPersistence();
      }
      const { voices = [] } = await request('/api/admin/elevenlabs/voices', {});
      wizElevenVoices = voices;
      wizElevenVoicesLoaded = true;
      renderElevenVoicesSelect(wizElevenVoices, state.elevenlabsVoiceId);
      if (statusEl) statusEl.textContent = voices.length ? '' : 'В аккаунте нет доступных голосов.';
    } catch (err) {
      if (statusEl) statusEl.textContent = err.message;
    } finally {
      wizElevenLoading = false;
      if (loadBtn) loadBtn.disabled = false;
    }
  }

  let wizKieChecking = false;
  async function checkWizardKieBalance() {
    const statusEl = byId('wizKieStatus');
    const btn = byId('wizCheckKieBtn');
    if (wizKieChecking) return;
    const typedKey = state.kieApiKey.trim();
    const hasSavedKey = Boolean(adminData?.keys?.KIE_API_KEY);
    if (!hasSavedKey && !typedKey) {
      if (statusEl) statusEl.textContent = 'Введите ключ Kie.ai API и нажмите «Проверить баланс».';
      return;
    }
    wizKieChecking = true;
    if (btn) btn.disabled = true;
    if (statusEl) statusEl.textContent = 'Проверяем баланс…';
    try {
      const res = await request('/api/admin/kie/test', typedKey ? { key: typedKey } : {});
      if (statusEl) statusEl.textContent = res.ok ? res.message : `Ошибка: ${res.message}`;
    } catch (err) {
      if (statusEl) statusEl.textContent = err.message;
    } finally {
      wizKieChecking = false;
      if (btn) btn.disabled = false;
    }
  }

  function stopWizardMusicPreview() {
    wizardMusicAudio.pause();
    wizardMusicAudio.currentTime = 0;
    const playBtn = byId('wizardMusicPlayBtn');
    if (playBtn) playBtn.textContent = 'Прослушать';
  }

  function syncWizardMusicUI() {
    const nameEl = byId('wizardMusicName');
    const subEl = byId('wizardMusicSub');
    const btnText = byId('wizardMusicBtnText');
    const playBtn = byId('wizardMusicPlayBtn');
    const removeBtn = byId('wizardMusicRemoveBtn');
    const hasMusic = Boolean(!state.musicRemoved && (state.musicPendingBase64 || state.musicPath));
    if (nameEl) nameEl.textContent = hasMusic ? (state.musicName || 'Фоновый трек') : 'Музыка не выбрана';
    if (subEl) {
      subEl.textContent = hasMusic
        ? (state.musicPendingBase64 ? 'Выбран новый трек — сохранится при нажатии «Сохранить»' : 'Трек активен для новых роликов')
        : 'MP3, WAV, M4A или OGG до 24 МБ';
    }
    if (btnText) btnText.textContent = hasMusic ? 'Заменить' : 'Выбрать трек';
    if (playBtn) {
      const src = state.musicPendingUrl || (state.musicPath ? '/' + state.musicPath.replace(/^\/+/, '') : '');
      playBtn.hidden = !hasMusic || !src;
      if (playBtn.hidden) stopWizardMusicPreview();
      else playBtn.textContent = wizardMusicAudio.paused ? 'Прослушать' : 'Пауза';
    }
    if (removeBtn) removeBtn.hidden = !hasMusic;
  }

  function goToStep(step) {
    currentStep = ORDERED_STEPS.includes(step) ? step : STYLE_STEP;
    byId('quizShell').dataset.step = String(currentStep);
    document.querySelectorAll('.quiz-stage').forEach(p => {
      p.hidden = Number(p.dataset.panel) !== currentStep;
    });
    const isWelcome = currentStep === WELCOME_STEP;
    const isDone = currentStep === DONE_STEP;
    const formIdx = FORM_STEPS.indexOf(currentStep);
    const visibleStep = formIdx >= 0 ? formIdx + 1 : 1;
    byId('quizFooter').hidden = isDone || isWelcome;
    byId('quizStepLabel').textContent = isDone ? 'Готово' : `${visibleStep} / ${TOTAL_STEPS}`;
    byId('quizBarFill').style.width = isDone ? '100%' : `${Math.round((visibleStep / TOTAL_STEPS) * 100)}%`;
    byId('quizStepper')?.querySelectorAll('[data-go-step]').forEach(btn => {
      const target = Number(btn.dataset.goStep);
      const tIdx = FORM_STEPS.indexOf(target);
      btn.classList.toggle('active', target === currentStep);
      btn.classList.toggle('is-done', !isWelcome && tIdx >= 0 && tIdx < formIdx);
    });
    byId('prevStepBtn').disabled = isWelcome;
    byId('nextStepBtn').hidden = currentStep === VOICE_STEP || isDone || isWelcome;
    byId('saveWizardBtn').hidden = currentStep !== VOICE_STEP;
    updateSaveFooterUI();
    if (draftReady && isStyleDirty) syncDraftPersistence();
    if (currentStep !== STYLE_STEP) {
      byId('previewZoomBox')?.classList.remove('is-zoomed');
      const zoomBtn = byId('zoomPreviewBtn');
      if (zoomBtn) zoomBtn.setAttribute('aria-pressed', 'false');
    }
    if (currentStep !== VOICE_STEP) stopWizardMusicPreview();
    if (currentStep === STYLE_STEP) {
      refreshLivePreview();
      requestAnimationFrame(syncPreviewBoxSize);
    }
    if (currentStep === GIF_STEP) {
      renderGifStyleStep();
    }
    if (currentStep === CHAR_STEP) {
      renderSkins();
    }
    if (currentStep === VOICE_STEP && state.voiceMode === 'elevenlabs' && !wizElevenVoicesLoaded && adminData?.keys?.ELEVENLABS_API_KEY) {
      loadWizardElevenVoices();
    }
  }

  async function saveWizardConfig({ advanceToDone = false } = {}) {
    const styleBtn = byId('saveStyleBtn');
    const saveAllBtn = byId('saveWizardBtn');
    const status = byId('wizardSaveStatus');
    if (styleBtn) styleBtn.disabled = true;
    if (saveAllBtn) saveAllBtn.disabled = true;
    clearTimeout(saveMsgTimer);
    if (status) {
      status.className = 'wiz-status';
      status.textContent = 'Сохраняем…';
    }
    isSelfSaving = true;
    try {
      const payload = buildFramePayload();
      payload.gifCount = state.gifCount;
      payload.gifMode = state.gifMode;
      if (advanceToDone) payload.completeOnboarding = true;
      if (state.characterMode === 'new_skin') {
        if (poseItems.some(p => !p.imageDataUrl)) {
          if (advanceToDone || currentStep === CHAR_STEP) {
            throw Error('Загрузите все 4 позы вашего персонажа или выберите «Без персонажа»');
          }
        } else {
          payload.characterMode = 'new_skin';
          payload.newSkinName = byId('newSkinName')?.value.trim() || 'Персонаж';
          payload.newSkinPoses = poseItems.map(item => ({
            image: item.imageDataUrl.split(',')[1],
            calibration: item.calibration || undefined,
          }));
          uploadedNewSkin = true;
        }
      } else {
        payload.characterMode = state.characterMode;
        if (state.characterMode === 'skin') payload.skinId = state.skinId;
      }
      if (state.voiceMode !== 'manual') {
        payload.voiceMode = state.voiceMode;
        payload.voiceTemplate = state.lumeanTemplate.trim() || 'Константин';
        payload.elevenlabsVoiceId = state.elevenlabsVoiceId.trim();
        if (state.voiceApiKey.trim()) {
          const keyName = state.voiceMode === 'elevenlabs' ? 'ELEVENLABS_API_KEY' : 'LUMEAN_API_KEY';
          payload.keys = { ...(payload.keys || {}), [keyName]: state.voiceApiKey.trim() };
        }
      }
      if (state.gifMode === 'kie' && state.kieApiKey.trim()) {
        payload.keys = { ...(payload.keys || {}), KIE_API_KEY: state.kieApiKey.trim() };
      }
      if (state.musicRemoved) {
        payload.removeMusic = true;
      } else if (state.musicPendingBase64) {
        payload.musicAudio = state.musicPendingBase64;
        payload.musicName = state.musicName;
      }
      const saved = await request('/api/wizard/save', payload);
      const [tokensRes, adminRes, verRes] = await Promise.all([
        request('/api/tokens'),
        request('/api/admin'),
        request('/api/tokens/version').catch(() => ({})),
      ]);
      baseTokens = tokensRes;
      adminData = adminRes;
      if (verRes?.version) knownTokensVersion = verRes.version;
      pendingExternalData = null;
      const extBtn = byId('applyExternalStyleBtn');
      if (extBtn) extBtn.hidden = true;
      if (saved.activeSkin) state.skinId = saved.activeSkin;
      if (payload.characterMode === 'new_skin') {
        for (let i = 0; i < 4; i++) {
          uploadedPoses[i] = null;
          poseItems[i] = emptyPoseItem();
          updatePoseSlotUI(i);
        }
        byId('poseUploadGrid')?.querySelectorAll('input[type="file"]').forEach(inp => { inp.value = ''; });
        if (byId('newSkinName')) byId('newSkinName').value = '';
        const box = byId('newSkinBox');
        if (box) box.hidden = true;
      }
      state.characterMode = saved.defaultSpeakerMode === 'real_video'
        ? 'real_video'
        : (saved.characterEnabled ? 'skin' : 'none');
      state.voiceApiKey = '';
      if (byId('voiceApiKey')) byId('voiceApiKey').value = '';
      state.kieApiKey = '';
      if (byId('kieApiKey')) byId('kieApiKey').value = '';
      state.musicPath = adminData.production?.music || '';
      state.musicName = adminData.production?.music_name || '';
      state.musicPendingBase64 = '';
      if (state.musicPendingUrl) {
        URL.revokeObjectURL(state.musicPendingUrl);
        state.musicPendingUrl = '';
      }
      state.musicRemoved = false;
      syncWizardMusicUI();
      savedStyleSnapshot = serializeStyleDraft();
      isStyleDirty = false;
      try { localStorage.removeItem(DRAFT_STORAGE_KEY); } catch {}
      renderSkins();

      if (advanceToDone) {
        if (status) status.textContent = '';
        const templateLabel = state.template === 'explainer' ? 'Этапы Rail' : 'Карточки Bento';
        const presetName = STYLE_PRESETS_ENABLED
          ? (presets.find(p => p.id === state.presetId)?.name || state.presetId)
          : templateLabel;
        const skinName = state.characterMode === 'real_video'
          ? 'реальное видео спикера'
          : (state.characterMode === 'none'
            ? 'без персонажа'
            : ((adminData.skins || []).find(s => s.id === state.skinId)?.name || 'персонаж'));
        const mediaStyleName = state.mediaMode === 'image'
          ? (state.imageDirection ? 'свой стиль картинок' : ((gifStyles.find(s => s.id === state.gifStyle)?.name) || state.gifStyle))
          : (state.gifDirection ? 'свой стиль GIF' : ((gifStyles.find(s => s.id === state.gifStyle)?.name) || state.gifStyle));
        const mediaKindLabel = state.mediaMode === 'image'
          ? 'Картинки'
          : (state.mediaMode === 'mixed' ? 'GIF + картинки' : 'GIF');
        const musicLabel = state.musicPath ? ` · музыка: ${state.musicName || 'вкл'}` : '';
        const gifModeLabel = state.gifMode === 'kie' ? 'Kie.ai API' : 'ручной режим';
        byId('doneSummaryLine').textContent = `${presetName} · ${resolveAccentHex(state.activeTheme)} · ${mediaKindLabel} ${state.gifCount} шт (${mediaStyleName}, ${gifModeLabel}) · ${skinName}${musicLabel}`;
        goToStep(DONE_STEP);
      } else {
        updateSaveFooterUI('Настройки сохранены', 'ok');
        saveMsgTimer = setTimeout(() => {
          if (!isStyleDirty && status) {
            status.textContent = '';
            status.classList.remove('is-ok');
          }
        }, 3800);
      }
    } catch (err) {
      updateSaveFooterUI(err.message, '');
    } finally {
      isSelfSaving = false;
      if (styleBtn) styleBtn.disabled = false;
      if (saveAllBtn) saveAllBtn.disabled = false;
    }
  }

  function bindColorHexInputs() {
    document.querySelectorAll('.hex-input[data-hex-for]').forEach(textInput => {
      const colorId = textInput.dataset.hexFor;
      const colorInput = byId(colorId);
      if (!colorInput) return;

      textInput.addEventListener('input', () => {
        const raw = textInput.value.trim();
        const norm = normalizeHex(raw);
        if (/^#?[0-9a-fA-F]{6}$/.test(raw) && norm) {
          textInput.classList.remove('invalid');
          colorInput.value = norm;
          colorInput.dispatchEvent(new Event('input', { bubbles: true }));
        } else {
          textInput.classList.toggle('invalid', raw.length >= 4 && !norm);
        }
      });

      const commit = (forceIfAuto = false) => {
        const norm = normalizeHex(textInput.value);
        if (norm) {
          textInput.value = norm;
          textInput.classList.remove('invalid');
          const isAutoActive = Boolean(forceIfAuto && textInput.closest('.color-card')?.querySelector('.mini-reset-link.active'));
          if (colorInput.value.toUpperCase() !== norm || isAutoActive) {
            colorInput.value = norm;
            colorInput.dispatchEvent(new Event('input', { bubbles: true }));
          }
        } else {
          textInput.value = colorInput.value.toUpperCase();
          textInput.classList.remove('invalid');
        }
      };

      textInput.addEventListener('blur', () => commit(false));
      textInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') {
          e.preventDefault();
          commit(true);
          textInput.blur();
        }
      });
    });
  }

  function bindEvents() {
    byId('quizStepper')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-go-step]');
      if (btn) goToStep(Number(btn.dataset.goStep));
    });

    byId('welcomeSteps')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-go-step]');
      if (btn) goToStep(Number(btn.dataset.goStep));
    });

    byId('startOnboardingBtn')?.addEventListener('click', () => {
      goToStep(CHAR_STEP);
    });

    byId('skipOnboardingBtn')?.addEventListener('click', async () => {
      try { await request('/api/onboarding/complete', {}); } catch {}
      location.href = '/review.html';
    });

    byId('wizardStep2Tabs')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-wtab]');
      if (!btn) return;
      const tabKey = btn.dataset.wtab;
      setActiveWizTab(tabKey);
      const curF = Number(byId('releaseTime')?.value || 0);
      if (tabKey === 'cta') {
        player.pause();
        player.seek(324);
        syncSeekTrack();
      } else if (curF >= 270) {
        player.pause();
        player.seek(tabKey === 'effects' ? 122 : 36);
        syncSeekTrack();
      }
      syncScreenColorControls();
    });

    byId('prevStepBtn').onclick = () => {
      const idx = ORDERED_STEPS.indexOf(currentStep);
      if (idx > 0) goToStep(ORDERED_STEPS[idx - 1]);
    };
    byId('nextStepBtn').onclick = () => {
      const idx = ORDERED_STEPS.indexOf(currentStep);
      if (idx >= 0 && idx < ORDERED_STEPS.length - 1) goToStep(ORDERED_STEPS[idx + 1]);
    };
    byId('saveStyleBtn')?.addEventListener('click', () => saveWizardConfig({ advanceToDone: false }));
    byId('discardDraftBtn')?.addEventListener('click', () => {
      if (!savedStyleSnapshot) return;
      stopWizardMusicPreview();
      try {
        Object.assign(state, JSON.parse(savedStyleSnapshot));
        localStorage.removeItem(DRAFT_STORAGE_KEY);
      } catch {}
      state.musicPath = adminData?.production?.music || '';
      state.musicName = adminData?.production?.music_name || '';
      state.musicPendingBase64 = '';
      if (state.musicPendingUrl) {
        URL.revokeObjectURL(state.musicPendingUrl);
        state.musicPendingUrl = '';
      }
      state.musicRemoved = false;
      state.voiceApiKey = '';
      if (byId('voiceApiKey')) byId('voiceApiKey').value = '';
      if (byId('wizardMusicInput')) byId('wizardMusicInput').value = '';
      for (let i = 0; i < 4; i++) {
        uploadedPoses[i] = null;
        poseItems[i] = emptyPoseItem();
        updatePoseSlotUI(i);
      }
      byId('poseUploadGrid')?.querySelectorAll('input[type="file"]').forEach(inp => { inp.value = ''; });
      isStyleDirty = false;
      renderPresetGrid();
      renderSkins();
      syncControlsUI();
      refreshLivePreview();
      updateSaveFooterUI('Правки отменены', '');
    });
    byId('saveWizardBtn').onclick = () => saveWizardConfig({ advanceToDone: true });
    window.addEventListener('beforeunload', e => {
      if (isStyleDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    });

    const sliderEl = byId('presetGrid');
    const stepPreset = delta => {
      if (!STYLE_PRESETS_ENABLED || !presets.length) return;
      const idx = Math.max(0, presets.findIndex(p => p.id === state.presetId));
      const nextIdx = (idx + delta + presets.length) % presets.length;
      const next = presets[nextIdx];
      applyPreset(next.id, false);
      sliderEl?.querySelector(`[data-preset="${next.id}"]`)?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    };
    if (byId('presetPrevBtn')) byId('presetPrevBtn').onclick = () => stepPreset(-1);
    if (byId('presetNextBtn')) byId('presetNextBtn').onclick = () => stepPreset(1);
    sliderEl?.addEventListener('wheel', e => {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        sliderEl.scrollLeft += e.deltaY;
        e.preventDefault();
      }
    }, { passive: false });

    const timeEl = byId('releaseTime');
    const clockEl = byId('releaseClock');
    if (timeEl) timeEl.addEventListener('input', syncSeekTrack);
    if (clockEl) new MutationObserver(syncSeekTrack).observe(clockEl, { childList: true, characterData: true, subtree: true });
    let rafTrack = 0;
    const pumpSeek = () => {
      syncSeekTrack();
      if (byId('playRelease')?.querySelector('.icon-pause')) {
        rafTrack = requestAnimationFrame(pumpSeek);
      }
    };
    byId('playRelease')?.addEventListener('click', () => {
      cancelAnimationFrame(rafTrack);
      requestAnimationFrame(pumpSeek);
    });

    const ensureContentSceneVisible = () => {
      const val = Number(byId('releaseTime')?.value || 0);
      if (val >= 270) {
        player.pause();
        player.seek(36);
        syncSeekTrack();
      }
    };

    byId('previewBgSwitch')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-pbg]');
      if (!btn) return;
      setPreviewBg(btn.dataset.pbg);
      syncScreenColorControls();
      refreshLivePreview();
    });

    byId('previewSceneSwitch')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-scene-frame]');
      if (!btn) return;
      const f = Number(btn.dataset.sceneFrame);
      player.pause();
      player.seek(f);
      syncSeekTrack();
    });

    byId('templatePills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-tpl]');
      if (!btn) return;
      state.template = btn.dataset.tpl;
      syncControlsUI();
      refreshLivePreview();
    });

    byId('speakerPreviewModePills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-spmode]');
      if (!btn) return;
      const mode = btn.dataset.spmode;
      if (mode === 'real_video') {
        state.characterMode = 'real_video';
      } else if (mode === 'none') {
        state.characterMode = 'none';
      } else {
        const hasAnySavedChar = Boolean((adminData.skins || []).length || adminData.portrait_url);
        state.characterMode = hasAnySavedChar ? 'skin' : 'new_skin';
      }
      syncControlsUI();
      renderSkins();
      refreshLivePreview();
    });

    byId('speakerPreviewSampleInput')?.addEventListener('change', e => {
      const file = e.target.files?.[0];
      if (!file) return;
      const paintCanvas = (mediaEl, w, h) => {
        const scale = Math.min(1, 640 / Math.max(1, w, h));
        const cw = Math.max(2, Math.round(w * scale));
        const ch = Math.max(2, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        canvas.getContext('2d').drawImage(mediaEl, 0, 0, cw, ch);
        state.speakerSampleUrl = canvas.toDataURL('image/jpeg', 0.85);
        state.speakerSampleName = file.name.slice(0, 22);
        syncControlsUI();
        refreshLivePreview();
      };
      if (file.type.startsWith('video/')) {
        const url = URL.createObjectURL(file);
        const v = document.createElement('video');
        v.muted = true;
        v.playsInline = true;
        v.preload = 'auto';
        v.onloadeddata = () => {
          v.currentTime = Math.min(0.4, (v.duration || 1) * 0.15);
        };
        v.onseeked = () => {
          paintCanvas(v, v.videoWidth || 640, v.videoHeight || 640);
          URL.revokeObjectURL(url);
        };
        v.onerror = () => URL.revokeObjectURL(url);
        v.src = url;
      } else {
        const reader = new FileReader();
        reader.onload = () => {
          const img = new Image();
          img.onload = () => paintCanvas(img, img.naturalWidth || 640, img.naturalHeight || 640);
          img.src = reader.result;
        };
        reader.readAsDataURL(file);
      }
    });

    byId('speakerPreviewSampleClear')?.addEventListener('click', () => {
      state.speakerSampleUrl = '';
      state.speakerSampleName = '';
      if (byId('speakerPreviewSampleInput')) byId('speakerPreviewSampleInput').value = '';
      syncControlsUI();
      refreshLivePreview();
    });

    byId('bgPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-bg]');
      if (!btn) return;
      const bg = btn.dataset.bg;
      const has = state.allowedBackgrounds.includes(bg);
      if (has && state.allowedBackgrounds.length <= 1) return;
      state.allowedBackgrounds = has
        ? state.allowedBackgrounds.filter(x => x !== bg)
        : ['paper', 'dark', 'red'].filter(x => x === bg || state.allowedBackgrounds.includes(x));
      if (state.previewBg && !state.allowedBackgrounds.includes(state.previewBg)) {
        setPreviewBg('');
      }
      syncControlsUI();
      refreshLivePreview();
    });

    document.querySelectorAll('[data-sc-input]').forEach(inputEl => {
      const prop = inputEl.dataset.scInput;
      const applyScVal = e => {
        const val = e.target.value.toUpperCase();
        const activeScreen = getActiveEditScreen();
        ensureBgBucket(activeScreen)[prop] = val;
        if (inputEl.id) setColorWithHex(inputEl.id, val);
        if (prop === 'highlight' && activeScreen === 'paper') {
          byId('resetHighlightAutoBtn')?.classList.remove('active');
        }
        syncScreenColorControls();
        refreshLivePreview();
      };
      inputEl.addEventListener('input', applyScVal);
      inputEl.addEventListener('change', applyScVal);
    });

    document.querySelectorAll('.sc-dot[data-sc-switch]').forEach(btn => {
      btn.addEventListener('click', () => {
        const targetScreen = btn.dataset.scSwitch;
        const meta = SCREEN_META[targetScreen];
        if (!meta) return;
        setPreviewBg(meta.pbg);
        ensureContentSceneVisible();
        syncControlsUI();
        refreshLivePreview();
      });
    });

    document.querySelectorAll('.mini-apply-all[data-apply-all]').forEach(btn => {
      btn.addEventListener('click', () => {
        const prop = btn.dataset.applyAll;
        const srcScreen = getActiveEditScreen();
        const srcBucket = ensureBgBucket(srcScreen);
        const val = resolveScreenPropHex(srcScreen, prop);
        for (const m of ['paper', 'dark', 'alert']) {
          const b = ensureBgBucket(m);
          b[prop] = val;
          if (prop === 'card' || prop === 'accent_card') {
            b[`${prop}_grad_to`] = srcBucket[`${prop}_grad_to`] || '';
            b[`${prop}_grad_angle`] = srcBucket[`${prop}_grad_angle`] || 135;
          }
        }
        btn.classList.add('is-applied');
        btn.textContent = 'Готово';
        clearTimeout(btn._applyTimer);
        btn._applyTimer = setTimeout(() => {
          btn.classList.remove('is-applied');
          btn.textContent = 'На все';
        }, 1200);
        syncControlsUI();
        refreshLivePreview();
      });
    });

    byId('resetHighlightAutoBtn')?.addEventListener('click', () => {
      ensureBgBucket('paper').highlight = '';
      syncControlsUI();
      refreshLivePreview();
    });

    byId('resetHighlightBgAutoBtn')?.addEventListener('click', () => {
      const activeScreen = getActiveEditScreen();
      ensureBgBucket(activeScreen).highlight_bg = '';
      syncControlsUI();
      refreshLivePreview();
    });

    byId('resetScreenColorsBtn')?.addEventListener('click', () => {
      migrateLegacyBadgeChannel('fill');
      migrateLegacyBadgeChannel('ink');
      migrateLegacyGlobalKey('arrow_color', 'arrowColor');
      migrateLegacyGlobalKey('lettering_color', 'letteringColor');
      migrateLegacyGlobalKey('kpi_color', 'kpiColor');
      migrateLegacyGlobalKey('border_color', 'borderColor');
      const preset = presets.find(p => p.id === state.presetId);
      const screenKey = getActiveEditScreen();
      const presetBgs = preset?.design_patch?.backgrounds || baseTokens?.backgrounds || {};
      const src = presetBgs[screenKey] ? JSON.parse(JSON.stringify(presetBgs[screenKey])) : null;
      if (src) {
        const curDot = state.backgrounds?.[screenKey]?.dot_color;
        state.backgrounds[screenKey] = src;
        if (curDot) state.backgrounds[screenKey].dot_color = curDot;
      } else {
        delete state.backgrounds[screenKey];
        ensureBgBucket(screenKey);
      }
      if (screenKey === 'paper') ensureBgBucket('paper').highlight = '';
      for (const optKey of [
        'highlight_bg', 'card_ink', 'accent_card', 'accent_card_ink',
        'card_grad_to', 'card_grad_angle', 'accent_card_grad_to', 'accent_card_grad_angle',
        'shadow_style', 'shadow_glow_color', 'shadow_glow_opacity',
        'soft_shadow_blur', 'soft_shadow_opacity',
        'glow_color', 'glow_opacity',
        'stamp_color', 'stamp_bg', 'stamp_text_color',
        'badge_fill', 'badge_ink', 'accent_badge_fill', 'accent_badge_ink',
        'arrow_color', 'lettering_color', 'kpi_color', 'border_color',
      ]) {
        if (!src || !(optKey in src)) ensureBgBucket(screenKey)[optKey] = '';
      }
      syncControlsUI();
      refreshLivePreview();
    });

    byId('accentGradModePills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-agrad]');
      if (!btn) return;
      state.accentGradEnabled = btn.dataset.agrad === 'gradient';
      ensureContentSceneVisible();
      syncControlsUI();
      refreshLivePreview();
    });
    byId('accentGradColor2')?.addEventListener('input', e => {
      const val = e.target.value.toUpperCase();
      state.accentGradColor2 = val;
      state.accentGradEnabled = true;
      ensureContentSceneVisible();
      setColorWithHex('accentGradColor2', val);
      refreshLivePreview();
    });
    byId('accentGradAnglePills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-angle]');
      if (!btn) return;
      state.accentGradAngle = Number(btn.dataset.angle);
      ensureContentSceneVisible();
      syncControlsUI();
      refreshLivePreview();
    });

    const plaqueGradSpecs = [
      ['card', 'screenCardGradColor', { paper: '#E8E4DA', dark: '#2D2D38', alert: '#EAE6DF' }],
      ['accent_card', 'screenAccentCardGradColor', { paper: '#2E2E3A', dark: '#FF9F00', alert: '#2D2D38' }],
    ];
    for (const [prop, gradInputId, defaultCols] of plaqueGradSpecs) {
      const gradKey = `${prop}_grad_to`;
      const angKey = `${prop}_grad_angle`;
      document.querySelector(`[data-plaque-grad="${prop}"]`)?.addEventListener('click', () => {
        const screenKey = getActiveEditScreen();
        const bucket = ensureBgBucket(screenKey);
        if (bucket[gradKey]) {
          bucket[gradKey] = '';
        } else {
          bucket[gradKey] = defaultCols[screenKey] || '#2D2D38';
          if (!bucket[angKey]) bucket[angKey] = 135;
        }
        ensureContentSceneVisible();
        syncControlsUI();
        refreshLivePreview();
      });
      byId(gradInputId)?.addEventListener('input', e => {
        const val = e.target.value.toUpperCase();
        const screenKey = getActiveEditScreen();
        const bucket = ensureBgBucket(screenKey);
        bucket[gradKey] = val;
        if (!bucket[angKey]) bucket[angKey] = 135;
        ensureContentSceneVisible();
        setColorWithHex(gradInputId, val);
        refreshLivePreview();
      });
      document.querySelector(`[data-plaque-angle="${prop}"]`)?.addEventListener('click', e => {
        const btn = e.target.closest('[data-angle]');
        if (!btn) return;
        const screenKey = getActiveEditScreen();
        ensureBgBucket(screenKey)[angKey] = Number(btn.dataset.angle);
        ensureContentSceneVisible();
        syncControlsUI();
        refreshLivePreview();
      });
    }

    byId('surfacePills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-surface]');
      if (!btn) return;
      state.cardSurface = btn.dataset.surface;
      if (state.cardSurface === 'glass') {
        if (state.cardOpacity >= 0.99) state.cardOpacity = 0.22;
        if (state.shadowStyle === 'halftone' || state.shadowStyle === 'hard') state.shadowStyle = 'soft';
        if (state.borderWidth === 0) {
          state.borderWidth = 2;
          state.borderColor = 'rgba(255,255,255,0.22)';
        }
      } else {
        state.cardOpacity = 1;
        if (state.borderColor.startsWith('rgba(')) state.borderColor = '#111111';
      }
      syncControlsUI();
      refreshLivePreview();
    });

    byId('cardOpacityRange')?.addEventListener('input', e => {
      state.cardOpacity = Math.max(0.1, Math.min(1, Number(e.target.value) / 100));
      syncRangeTrack(e.target, byId('cardOpacityVal'), '%');
      refreshLivePreview();
    });

    byId('radiusPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-radius]');
      if (!btn) return;
      state.radius = Number(btn.dataset.radius);
      syncControlsUI();
      refreshLivePreview();
    });

    byId('cardGapPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-gap]');
      if (!btn) return;
      state.cardGap = Number(btn.dataset.gap);
      syncControlsUI();
      refreshLivePreview();
    });

    const flashApplyAllBtn = btn => {
      if (!btn) return;
      btn.classList.add('is-applied');
      btn.textContent = 'Готово';
      clearTimeout(btn._applyTimer);
      btn._applyTimer = setTimeout(() => {
        btn.classList.remove('is-applied');
        btn.textContent = 'На все';
      }, 1200);
    };

    byId('shadowPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-shadow]');
      if (!btn) return;
      state.shadowStyle = btn.dataset.shadow;
      const scr = getActiveEditScreen();
      if (state.backgrounds?.[scr]?.shadow_style) state.backgrounds[scr].shadow_style = '';
      if (state.shadowStyle === 'halftone' && state.halftoneOffset === 0) state.halftoneOffset = 18;
      if (state.shadowStyle === 'hard' && state.halftoneOffset === 0) state.halftoneOffset = 14;
      syncControlsUI();
      refreshLivePreview();
    });

    byId('screenShadowPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-scr-shadow]');
      if (!btn) return;
      const val = btn.dataset.scrShadow;
      const scr = getActiveEditScreen();
      ensureBgBucket(scr).shadow_style = val;
      if (val === 'halftone' && state.halftoneOffset === 0) state.halftoneOffset = 18;
      if (val === 'hard' && state.halftoneOffset === 0) state.halftoneOffset = 14;
      syncControlsUI();
      refreshLivePreview();
    });

    byId('applyAllShadowBtn')?.addEventListener('click', e => {
      const scr = getActiveEditScreen();
      const cur = resolveScreenShadow(scr);
      state.shadowStyle = cur.style;
      state.shadowGlowColor = cur.glowColorRaw;
      state.shadowGlowOpacity = cur.glowOpacity;
      state.softShadowBlur = cur.softBlur;
      state.softShadowOpacity = cur.softOpacity;
      for (const m of ['paper', 'dark', 'alert']) {
        const b = ensureBgBucket(m);
        b.shadow_style = '';
        b.shadow_glow_color = cur.glowColorRaw;
        b.shadow_glow_opacity = cur.glowOpacity;
        b.soft_shadow_blur = cur.softBlur;
        b.soft_shadow_opacity = cur.softOpacity;
      }
      flashApplyAllBtn(e.currentTarget);
      syncControlsUI();
      refreshLivePreview();
    });

    byId('shadowOffsetPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-offset]');
      if (!btn) return;
      state.halftoneOffset = Number(btn.dataset.offset);
      syncControlsUI();
      refreshLivePreview();
    });

    const updateActiveSoftShadow = (field, bucketKey, val) => {
      const scr = getActiveEditScreen();
      if (state.backgrounds?.[scr]?.shadow_style) {
        ensureBgBucket(scr)[bucketKey] = val;
      } else {
        state[field] = val;
        if (state.backgrounds?.[scr]) state.backgrounds[scr][bucketKey] = '';
      }
    };

    byId('softShadowBlurRange')?.addEventListener('input', e => {
      const val = Math.max(4, Math.min(44, Number(e.target.value)));
      updateActiveSoftShadow('softShadowBlur', 'soft_shadow_blur', val);
      syncRangeTrack(e.target, byId('softShadowBlurVal'), ' px');
      byId('resetSoftShadowBtn')?.classList.remove('active');
      refreshLivePreview();
    });

    byId('softShadowOpacityRange')?.addEventListener('input', e => {
      const val = Math.max(0.08, Math.min(0.6, Number(e.target.value) / 100));
      updateActiveSoftShadow('softShadowOpacity', 'soft_shadow_opacity', val);
      syncRangeTrack(e.target, byId('softShadowOpacityVal'), '%');
      byId('resetSoftShadowBtn')?.classList.remove('active');
      refreshLivePreview();
    });

    byId('resetSoftShadowBtn')?.addEventListener('click', () => {
      const scr = getActiveEditScreen();
      if (state.backgrounds?.[scr]?.shadow_style) {
        ensureBgBucket(scr).soft_shadow_blur = '';
        ensureBgBucket(scr).soft_shadow_opacity = '';
      } else {
        state.softShadowBlur = 20;
        state.softShadowOpacity = 0.20;
        if (state.backgrounds?.[scr]) {
          state.backgrounds[scr].soft_shadow_blur = '';
          state.backgrounds[scr].soft_shadow_opacity = '';
        }
      }
      syncControlsUI();
      refreshLivePreview();
    });

    byId('applyAllSoftShadowBtn')?.addEventListener('click', e => {
      const cur = resolveScreenShadow(getActiveEditScreen());
      state.softShadowBlur = cur.softBlur;
      state.softShadowOpacity = cur.softOpacity;
      for (const m of ['paper', 'dark', 'alert']) {
        const b = ensureBgBucket(m);
        b.soft_shadow_blur = cur.softBlur;
        b.soft_shadow_opacity = cur.softOpacity;
      }
      flashApplyAllBtn(e.currentTarget);
      syncControlsUI();
      refreshLivePreview();
    });

    byId('shadowGlowColorInput')?.addEventListener('input', e => {
      const val = e.target.value.toUpperCase();
      ensureBgBucket(getActiveEditScreen()).shadow_glow_color = val;
      setColorWithHex('shadowGlowColorInput', val);
      byId('resetShadowGlowBtn')?.classList.remove('active');
      syncScreenColorControls();
      refreshLivePreview();
    });

    byId('resetShadowGlowBtn')?.addEventListener('click', () => {
      const scr = getActiveEditScreen();
      ensureBgBucket(scr).shadow_glow_color = '';
      if (state.shadowGlowColor) {
        for (const m of ['paper', 'dark', 'alert']) {
          if (m !== scr && !state.backgrounds?.[m]?.shadow_glow_color) {
            ensureBgBucket(m).shadow_glow_color = state.shadowGlowColor;
          }
        }
        state.shadowGlowColor = '';
      }
      syncControlsUI();
      refreshLivePreview();
    });

    byId('shadowGlowOpacityRange')?.addEventListener('input', e => {
      const val = Math.max(0.1, Math.min(1, Number(e.target.value) / 100));
      ensureBgBucket(getActiveEditScreen()).shadow_glow_opacity = val;
      syncRangeTrack(e.target, byId('shadowGlowOpacityVal'), '%');
      refreshLivePreview();
    });

    byId('applyAllShadowGlowBtn')?.addEventListener('click', e => {
      const cur = resolveScreenShadow(getActiveEditScreen());
      state.shadowGlowColor = cur.glowColorRaw;
      state.shadowGlowOpacity = cur.glowOpacity;
      for (const m of ['paper', 'dark', 'alert']) {
        const b = ensureBgBucket(m);
        b.shadow_glow_color = cur.glowColorRaw;
        b.shadow_glow_opacity = cur.glowOpacity;
      }
      flashApplyAllBtn(e.currentTarget);
      syncControlsUI();
      refreshLivePreview();
    });

    byId('borderWidthPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-bw]');
      if (!btn) return;
      state.borderWidth = Number(btn.dataset.bw);
      syncControlsUI();
      refreshLivePreview();
    });

    byId('borderColorInput')?.addEventListener('input', e => {
      const val = e.target.value.toUpperCase();
      migrateLegacyGlobalKey('border_color', 'borderColor');
      const scr = getActiveEditScreen();
      ensureBgBucket(scr).border_color = val;
      ensureContentSceneVisible();
      syncControlsUI();
      refreshLivePreview();
    });
    byId('resetBorderColorBtn')?.addEventListener('click', () => {
      migrateLegacyGlobalKey('border_color', 'borderColor');
      const scr = getActiveEditScreen();
      ensureBgBucket(scr).border_color = '';
      ensureContentSceneVisible();
      syncControlsUI();
      refreshLivePreview();
    });
    byId('applyAllBorderColorBtn')?.addEventListener('click', e => {
      migrateLegacyGlobalKey('border_color', 'borderColor');
      const scr = getActiveEditScreen();
      const applyVal = resolveScreenBorder(scr).effective;
      for (const m of ['paper', 'dark', 'alert']) {
        ensureBgBucket(m).border_color = applyVal;
      }
      flashApplyAllBtn(e.currentTarget);
      syncControlsUI();
      refreshLivePreview();
    });

    byId('badgeStylePills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-badge]');
      if (!btn) return;
      state.badgeStyle = btn.dataset.badge;
      syncControlsUI();
      refreshLivePreview();
    });

    byId('badgeRadiusPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-bradius]');
      if (!btn) return;
      state.badgeRadius = Number(btn.dataset.bradius);
      syncControlsUI();
      refreshLivePreview();
    });

    const bindScreenBadgeControl = (inputId, propKey, channel, resetBtnId, applyAllBtnId, variant) => {
      const inp = byId(inputId);
      const applyColorHex = hex => {
        migrateLegacyBadgeChannel(channel);
        const scr = getActiveEditScreen();
        ensureBgBucket(scr)[propKey] = hex.toUpperCase();
        ensureContentSceneVisible();
        syncControlsUI();
        refreshLivePreview();
      };
      if (inp) {
        const applyVal = e => applyColorHex(e.target.value);
        inp.addEventListener('input', applyVal);
        inp.addEventListener('change', applyVal);
      }
      byId(resetBtnId)?.addEventListener('click', () => {
        migrateLegacyBadgeChannel(channel);
        const scr = getActiveEditScreen();
        ensureBgBucket(scr)[propKey] = '';
        ensureContentSceneVisible();
        syncControlsUI();
        refreshLivePreview();
      });
      byId(applyAllBtnId)?.addEventListener('click', e => {
        migrateLegacyBadgeChannel(channel);
        const scr = getActiveEditScreen();
        const sb = resolveScreenBadge(scr, variant);
        const applyVal = channel === 'fill' ? (sb.fillRaw || sb.fillHex) : (sb.inkRaw || sb.inkHex);
        for (const m of ['paper', 'dark', 'alert']) {
          ensureBgBucket(m)[propKey] = applyVal;
        }
        flashApplyAllBtn(e.currentTarget);
        syncControlsUI();
        refreshLivePreview();
      });
    };
    bindScreenBadgeControl('badgeFillColor', 'badge_fill', 'fill', 'resetBadgeFillBtn', 'applyAllBadgeFillBtn', 'normal');
    bindScreenBadgeControl('accentBadgeFillColor', 'accent_badge_fill', 'fill', 'resetAccentBadgeFillBtn', 'applyAllAccentBadgeFillBtn', 'accent');
    bindScreenBadgeControl('badgeInkColor', 'badge_ink', 'ink', 'resetBadgeInkBtn', 'applyAllBadgeInkBtn', 'normal');
    bindScreenBadgeControl('accentBadgeInkColor', 'accent_badge_ink', 'ink', 'resetAccentBadgeInkBtn', 'applyAllAccentBadgeInkBtn', 'accent');

    byId('badgeLogicPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-blogic]');
      if (!btn) return;
      const k = btn.dataset.blogic;
      if (k === 'icons') state.iconsEnabled = !state.iconsEnabled;
      else if (k === 'auto_badges') state.autoBadges = !state.autoBadges;
      else if (k === 'auto_highlight') state.autoHighlight = !state.autoHighlight;
      syncControlsUI();
      refreshLivePreview();
    });

    byId('patternPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-pattern]');
      if (!btn) return;
      state.pattern = btn.dataset.pattern;
      syncControlsUI();
      refreshLivePreview();
    });

    byId('patternSizePills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-psize]');
      if (!btn) return;
      state.patternSize = Number(btn.dataset.psize);
      syncControlsUI();
      refreshLivePreview();
    });

    byId('patternOpacityRange')?.addEventListener('input', e => {
      applyPatternOpacityToBgs(Number(e.target.value) / 100);
      syncRangeTrack(e.target, byId('patternOpacityVal'), '%');
      refreshLivePreview();
    });

    byId('grainRange')?.addEventListener('input', e => {
      state.grainOpacity = Number(e.target.value) / 100;
      syncRangeTrack(e.target, byId('grainVal'), '%');
      refreshLivePreview();
    });

    byId('vignetteRange')?.addEventListener('input', e => {
      state.vignetteOpacity = Number(e.target.value) / 100;
      syncRangeTrack(e.target, byId('vignetteVal'), '%');
      refreshLivePreview();
    });

    const focusCtaScene = () => {
      const timeEl = byId('releaseTime');
      if (Number(timeEl?.value || 0) < 270) {
        player.pause();
        player.seek(324);
        syncSeekTrack();
      }
    };

    byId('screenBgGlowColor')?.addEventListener('input', e => {
      const val = e.target.value.toUpperCase();
      const scr = getActiveEditScreen();
      const bucket = ensureBgBucket(scr);
      const cur = resolveScreenBgGlow(scr);
      bucket.glow_color = val;
      if (cur.opacity <= 0.005) bucket.glow_opacity = scr === 'paper' ? 0.22 : 0.18;
      else if (bucket.glow_opacity == null) bucket.glow_opacity = cur.opacity;
      syncControlsUI();
      refreshLivePreview();
    });

    byId('screenBgGlowRange')?.addEventListener('input', e => {
      const val = Math.max(0, Math.min(0.6, Number(e.target.value) / 100));
      const scr = getActiveEditScreen();
      const bucket = ensureBgBucket(scr);
      if (!bucket.glow_color) bucket.glow_color = resolveScreenBgGlow(scr).color;
      bucket.glow_opacity = val;
      syncRangeTrack(e.target, byId('screenBgGlowVal'), '%');
      byId('resetScreenGlowBtn')?.classList.remove('active');
      syncScreenColorControls();
      refreshLivePreview();
    });

    byId('resetScreenGlowBtn')?.addEventListener('click', () => {
      const scr = getActiveEditScreen();
      const bucket = ensureBgBucket(scr);
      bucket.glow_color = '';
      bucket.glow_opacity = '';
      syncControlsUI();
      refreshLivePreview();
    });

    byId('applyAllBgGlowBtn')?.addEventListener('click', e => {
      const cur = resolveScreenBgGlow(getActiveEditScreen());
      state.whiteGlowColor = cur.color === '#FFFFFF' ? '' : cur.color;
      state.glowOpacity = cur.opacity;
      state.alertGlowOpacity = cur.opacity;
      for (const m of ['paper', 'dark', 'alert']) {
        const b = ensureBgBucket(m);
        b.glow_color = cur.color;
        b.glow_opacity = cur.opacity;
      }
      flashApplyAllBtn(e.currentTarget);
      syncControlsUI();
      refreshLivePreview();
    });

    byId('outroGlowColorInput')?.addEventListener('input', e => {
      state.outroGlowColor = e.target.value.toUpperCase();
      if (state.outroGlowOpacity <= 0.005) state.outroGlowOpacity = 0.12;
      focusCtaScene();
      syncControlsUI();
      refreshLivePreview();
    });
    byId('outroGlowRange')?.addEventListener('input', e => {
      state.outroGlowOpacity = Math.max(0, Math.min(0.6, Number(e.target.value) / 100));
      syncRangeTrack(e.target, byId('outroGlowVal'), '%');
      focusCtaScene();
      refreshLivePreview();
    });

    byId('fontPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-font]');
      if (!btn) return;
      state.displayFont = btn.dataset.font;
      syncControlsUI();
      refreshLivePreview();
    });

    byId('sansFontPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-sans]');
      if (!btn) return;
      state.sansFont = btn.dataset.sans;
      syncControlsUI();
      refreshLivePreview();
    });

    byId('letteringFontPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-lfont]');
      if (!btn) return;
      state.letteringFont = btn.dataset.lfont;
      syncControlsUI();
      refreshLivePreview();
    });

    byId('letteringSizeRange')?.addEventListener('input', e => {
      state.letteringSize = Number(e.target.value);
      syncRangeTrack(e.target, byId('letteringSizeVal'), ' px');
      refreshLivePreview();
    });

    byId('keywordStylePills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-kw]');
      if (!btn) return;
      state.keywordStyle = btn.dataset.kw;
      syncControlsUI();
      refreshLivePreview();
    });

    byId('keywordFontPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-kwfont]');
      if (!btn) return;
      state.keywordFont = btn.dataset.kwfont;
      syncControlsUI();
      refreshLivePreview();
    });

    byId('captionSizePills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-capsize]');
      if (!btn) return;
      state.captionSize = Number(btn.dataset.capsize);
      syncControlsUI();
      refreshLivePreview();
    });

    document.querySelectorAll('.fx-row[data-fx]').forEach(btn => {
      btn.addEventListener('click', () => {
        const fx = btn.dataset.fx;
        if (fx === 'arrows') state.arrows = !state.arrows;
        else if (fx === 'stamps') state.stamps = !state.stamps;
        else if (fx === 'clicks') {
          state.clicks = !state.clicks;
          if (state.clicks) {
            player.pause();
            player.seek(122);
            syncSeekTrack();
          }
        } else if (fx === 'lettering') {
          state.handLettering = !state.handLettering;
        } else if (fx === 'header') {
          state.showHeader = state.showHeader === false;
        } else if (fx === 'brand') {
          state.showBrand = state.showBrand === false;
        }
        syncControlsUI();
        refreshLivePreview();
      });
    });

    byId('transitionPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-trans]');
      if (!btn) return;
      state.transition = btn.dataset.trans;
      syncControlsUI();
      refreshLivePreview();
    });

    const screenTokenBindings = [
      ['stampColorPills', 'scol', 'stampColorInput', 'stamp_color', 'stampColor', 'applyAllStampBorderBtn', s => { const st = resolveScreenStamp(s); return st.borderToken || st.borderHex; }],
      ['stampBgPills', 'sbg', 'stampBgColorInput', 'stamp_bg', 'stampBg', 'applyAllStampBgBtn', s => resolveScreenStamp(s).bgToken],
      ['stampTextPills', 'stcol', 'stampTextColorInput', 'stamp_text_color', 'stampTextColor', 'applyAllStampTextBtn', s => { const st = resolveScreenStamp(s); return st.textToken || st.textHex; }],
      ['kpiColorPills', 'kpicol', 'kpiColorInput', 'kpi_color', 'kpiColor', 'applyAllKpiColorBtn', s => { const k = resolveScreenKpi(s); return k.token || k.hex; }],
      ['letteringColorPills', 'lcol', 'letteringColorInput', 'lettering_color', 'letteringColor', 'applyAllLetteringColorBtn', s => { const l = resolveScreenLettering(s); return l.token || l.hex; }],
      ['arrowColorPills', 'acol', 'arrowColorInput', 'arrow_color', 'arrowColor', 'applyAllArrowColorBtn', s => { const a = resolveScreenArrow(s); return a.token || a.hex; }],
    ];
    for (const [pillsId, attr, inputId, bucketKey, globalKey, applyBtnId, getApplyAllVal] of screenTokenBindings) {
      const setScreenTokenVal = val => {
        migrateLegacyGlobalKey(bucketKey, globalKey);
        const scr = getActiveEditScreen();
        ensureBgBucket(scr)[bucketKey] = val;
        ensureContentSceneVisible();
        syncControlsUI();
        refreshLivePreview();
      };
      byId(pillsId)?.addEventListener('click', e => {
        const btn = e.target.closest(`[data-${attr}]`);
        if (!btn) return;
        setScreenTokenVal(btn.dataset[attr]);
      });
      byId(inputId)?.addEventListener('input', e => {
        setScreenTokenVal(e.target.value.toUpperCase());
      });
      byId(applyBtnId)?.addEventListener('click', e => {
        migrateLegacyGlobalKey(bucketKey, globalKey);
        const val = getApplyAllVal(getActiveEditScreen());
        for (const m of ['paper', 'dark', 'alert']) {
          ensureBgBucket(m)[bucketKey] = val;
        }
        flashApplyAllBtn(e.currentTarget);
        syncControlsUI();
        refreshLivePreview();
      });
    }

    byId('ctaPlatformPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-cplat]');
      if (!btn) return;
      state.ctaPreviewPlatform = btn.dataset.cplat;
      focusCtaScene();
      syncControlsUI();
      refreshLivePreview();
    });

    byId('ctaBgPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-ctabg]');
      if (!btn) return;
      state.ctaBg = btn.dataset.ctabg;
      if (state.previewBg) setPreviewBg('');
      focusCtaScene();
      syncControlsUI();
      refreshLivePreview();
    });

    const ctaColorBindings = [
      ['ctaCardBgColor', 'ctaCardBg', 'resetCtaCardBgBtn'],
      ['ctaBarBgColor', 'ctaBarBg', 'resetCtaBarBgBtn'],
      ['ctaButtonBgColor', 'ctaButtonBg', 'resetCtaButtonBgBtn'],
      ['ctaDoneBgColor', 'ctaDoneBg', 'resetCtaDoneBgBtn'],
      ['ctaBadgeBgColor', 'ctaBadgeBg', 'resetCtaBadgeBgBtn'],
    ];
    for (const [inputId, field, resetBtnId] of ctaColorBindings) {
      byId(inputId)?.addEventListener('input', e => {
        const val = e.target.value.toUpperCase();
        state[field] = val;
        setColorWithHex(inputId, val);
        byId(resetBtnId)?.classList.remove('active');
        focusCtaScene();
        refreshLivePreview();
      });
      byId(resetBtnId)?.addEventListener('click', () => {
        state[field] = '';
        focusCtaScene();
        syncControlsUI();
        refreshLivePreview();
      });
    }

    byId('ctaConfettiPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-confetti]');
      if (!btn) return;
      state.ctaConfetti = btn.dataset.confetti === 'true';
      focusCtaScene();
      syncControlsUI();
      refreshLivePreview();
    });

    byId('brandName').oninput = e => { state.brandName = e.target.value; refreshLivePreview(); };
    byId('brandHandle').oninput = e => { state.brandHandle = e.target.value; refreshLivePreview(); };
    byId('brandTelegramUrl')?.addEventListener('input', e => {
      const val = e.target.value.trim();
      state.brandTelegramUrl = val;
      const m = val.match(/(?:t\.me|telegram\.me)\/([A-Za-z0-9_]+)/i);
      if (m) state.brandTelegramBot = '@' + m[1];
      else if (val.startsWith('@')) state.brandTelegramBot = val;
      if (val && state.ctaPreviewPlatform === 'instagram') {
        state.ctaPreviewPlatform = 'other';
        syncControlsUI();
      }
      focusCtaScene();
      refreshLivePreview();
    });

    byId('copyFourPosesPromptBtn')?.addEventListener('click', () => {
      const prompt = [
        'Сгенерируй 4 позы одного и того же персонажа для вертикального видео на однородном нейтральном или прозрачном фоне, строго одинакового размера, фронтально по грудь:',
        '1) Поза 1 (explain): спокойное нейтральное выражение, лёгкий объясняющий жест руки рядом с корпусом.',
        '2) Поза 2 (think): задумчивый взгляд, рука у подбородка или в лёгком вопросе.',
        '3) Поза 3 (alert): энергичное предупреждение, палец вверх или акцентный жест.',
        '4) Поза 4 (point): уверенная улыбка и приглашающий жест рукой к центру экрана.',
        '',
        'Обязательные требования:',
        '- Рот в каждой позе должен быть полностью ЗАКРЫТ (спокойная горизонтальная линия губ).',
        '- Голова, плечи и кисти целиком внутри кадра, справа от плеча и руки оставить достаточный отступ до края изображения.',
        '- Одинаковый масштаб головы и положение глаз на всех четырёх картинках.',
      ].join('\n');
      copyPromptWithFeedback(prompt, byId('wizardSaveStatus'), 'Промпт для генерации 4 поз скопирован');
    });

    byId('wizGifModeCards')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-gmode]');
      if (!btn) return;
      state.gifMode = btn.dataset.gmode === 'kie' ? 'kie' : 'manual';
      syncControlsUI();
      syncDraftPersistence();
    });

    byId('kieApiKey')?.addEventListener('input', e => {
      state.kieApiKey = e.target.value;
    });

    byId('wizCheckKieBtn')?.addEventListener('click', () => checkWizardKieBalance());

    byId('gifMediaModeSwitch')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-mmode]');
      if (!btn) return;
      const next = btn.dataset.mmode;
      if (!['gif', 'mixed', 'image'].includes(next)) return;
      state.mediaMode = next;
      renderGifStyleStep();
      syncDraftPersistence();
    });

    byId('gifStyleMixSwitch')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-smix]');
      if (!btn) return;
      const next = btn.dataset.smix;
      if (!['mix', 'strict'].includes(next)) return;
      state.gifStyleMix = next;
      renderGifStyleStep();
      syncDraftPersistence();
    });

    byId('gifAllowedChecks')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-allow]');
      if (!btn) return;
      const key = btn.dataset.allow;
      const cur = Array.isArray(state.gifAllowed) ? [...state.gifAllowed] : [];
      const idx = cur.indexOf(key);
      if (idx >= 0) cur.splice(idx, 1);
      else cur.push(key);
      state.gifAllowed = cur;
      renderGifStyleStep();
      syncDraftPersistence();
    });

    byId('gifCountPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-gif]');
      if (!btn) return;
      state.gifCount = Number(btn.dataset.gif);
      syncGifCountUI();
      syncDraftPersistence();
    });

    byId('gifCustomInput')?.addEventListener('input', e => {
      const trimmed = e.target.value.trim();
      if (!trimmed) {
        syncGifCountUI({ fromInput: true });
        return;
      }
      const raw = Number(trimmed);
      if (!Number.isFinite(raw)) return;
      state.gifCount = Math.max(0, Math.min(14, Math.round(raw)));
      syncGifCountUI({ fromInput: true });
      syncDraftPersistence();
    });

    byId('gifCustomInput')?.addEventListener('blur', () => {
      syncGifCountUI();
    });

    const customModal = byId('customGifStyleModal');
    const customModalTitle = byId('customGifStyleTitle');
    const customStyleInput = byId('customGifStyleInput');
    const customStyleHint = byId('customGifStyleHint');
    const clearCustomBtn = byId('clearCustomGifStyleBtn');
    const CUSTOM_STYLE_META = {
      gif: {
        field: 'gifDirection',
        title: 'Свой стиль GIF',
        placeholder: 'Опишите желаемый стиль GIF: палитра, графика, настроение и детали',
        hint: 'Описание сохранится и будет использоваться при генерации GIF вместо выбранного пресета.',
      },
      image: {
        field: 'imageDirection',
        title: 'Стиль изображений',
        placeholder: 'Опишите стиль картинок: иллюстрация, фотореализм, палитра, фактура и детали',
        hint: 'Описание сохранится и будет использоваться при генерации статичных изображений вместо пресета.',
      },
    };
    let customStyleTarget = 'gif';
    const openCustomModal = target => {
      if (!customModal) return;
      customStyleTarget = target === 'image' ? 'image' : 'gif';
      const cfg = CUSTOM_STYLE_META[customStyleTarget];
      const curVal = state[cfg.field] || '';
      if (customModalTitle) customModalTitle.textContent = cfg.title;
      if (customStyleInput) {
        customStyleInput.placeholder = cfg.placeholder;
        customStyleInput.value = curVal;
      }
      if (customStyleHint) {
        customStyleHint.textContent = cfg.hint;
        customStyleHint.classList.remove('is-error');
      }
      if (clearCustomBtn) clearCustomBtn.hidden = !curVal.trim();
      customModal.showModal();
      customStyleInput?.focus();
    };
    byId('openCustomGifStyleBtn')?.addEventListener('click', () => openCustomModal('gif'));
    byId('openCustomImageStyleBtn')?.addEventListener('click', () => openCustomModal('image'));
    byId('closeCustomGifStyleBtn')?.addEventListener('click', () => customModal?.close());
    byId('cancelCustomGifStyleBtn')?.addEventListener('click', () => customModal?.close());
    customModal?.addEventListener('click', e => {
      if (e.target === customModal) customModal.close();
    });
    customStyleInput?.addEventListener('input', () => {
      if (customStyleHint?.classList.contains('is-error')) {
        customStyleHint.textContent = CUSTOM_STYLE_META[customStyleTarget].hint;
        customStyleHint.classList.remove('is-error');
      }
    });
    clearCustomBtn?.addEventListener('click', async () => {
      state[CUSTOM_STYLE_META[customStyleTarget].field] = '';
      customModal?.close();
      renderGifStyleStep();
      syncDraftPersistence();
      await saveWizardConfig({ advanceToDone: false });
    });
    byId('customGifStyleForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const val = (customStyleInput?.value || '').trim();
      if (!val) {
        if (customStyleHint) {
          customStyleHint.textContent = 'Введите описание стиля или нажмите «Отмена».';
          customStyleHint.classList.add('is-error');
        }
        customStyleInput?.focus();
        return;
      }
      state[CUSTOM_STYLE_META[customStyleTarget].field] = val;
      customModal?.close();
      renderGifStyleStep();
      syncDraftPersistence();
      await saveWizardConfig({ advanceToDone: false });
    });

    byId('voiceModeCards').addEventListener('click', e => {
      const btn = e.target.closest('[data-vmode]');
      if (!btn) return;
      state.voiceMode = btn.dataset.vmode;
      syncControlsUI();
      syncDraftPersistence();
      if (state.voiceMode === 'elevenlabs' && !wizElevenVoicesLoaded) {
        loadWizardElevenVoices();
      }
    });

    byId('lumeanTemplate').oninput = e => { state.lumeanTemplate = e.target.value; syncDraftPersistence(); };
    byId('elevenVoiceId').onchange = e => { state.elevenlabsVoiceId = e.target.value; syncDraftPersistence(); };
    byId('wizLoadElevenVoicesBtn')?.addEventListener('click', () => loadWizardElevenVoices());
    byId('voiceApiKey').oninput = e => { state.voiceApiKey = e.target.value; syncDraftPersistence(); };

    byId('wizardMusicInput')?.addEventListener('change', async e => {
      const file = e.target.files?.[0];
      if (!file) return;
      const statusEl = byId('wizardSaveStatus');
      try {
        const b64 = await readAudioBase64(file);
        stopWizardMusicPreview();
        if (state.musicPendingUrl) URL.revokeObjectURL(state.musicPendingUrl);
        state.musicPendingUrl = URL.createObjectURL(file);
        state.musicPendingBase64 = b64;
        state.musicName = file.name;
        state.musicRemoved = false;
        syncWizardMusicUI();
        syncDraftPersistence();
      } catch (err) {
        e.target.value = '';
        if (statusEl) statusEl.textContent = err.message;
      }
    });

    byId('wizardMusicRemoveBtn')?.addEventListener('click', () => {
      stopWizardMusicPreview();
      if (state.musicPendingUrl) {
        URL.revokeObjectURL(state.musicPendingUrl);
        state.musicPendingUrl = '';
      }
      state.musicPendingBase64 = '';
      state.musicRemoved = true;
      const inp = byId('wizardMusicInput');
      if (inp) inp.value = '';
      syncWizardMusicUI();
      syncDraftPersistence();
    });

    byId('wizardMusicPlayBtn')?.addEventListener('click', async () => {
      const src = state.musicPendingUrl || (state.musicPath ? '/' + state.musicPath.replace(/^\/+/, '') : '');
      if (!src) return;
      if (!wizardMusicAudio.paused) {
        stopWizardMusicPreview();
        return;
      }
      if (wizardMusicAudio.dataset.srcKey !== src) {
        wizardMusicAudio.src = src;
        wizardMusicAudio.dataset.srcKey = src;
      }
      wizardMusicAudio.volume = 0.55;
      try {
        await wizardMusicAudio.play();
        byId('wizardMusicPlayBtn').textContent = 'Пауза';
      } catch {
        stopWizardMusicPreview();
      }
    });
    wizardMusicAudio.addEventListener('ended', stopWizardMusicPreview);

    const zoomBox = byId('previewZoomBox');
    const zoomBtn = byId('zoomPreviewBtn');
    const closeZoomBtn = byId('closeZoomBtn');
    const SVG_ZOOM_IN = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16" y2="16"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></svg>';
    const SVG_ZOOM_OUT = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><line x1="20" y1="20" x2="16" y2="16"/><line x1="8" y1="11" x2="14" y2="11"/></svg>';
    const setZoom = open => {
      if (!zoomBox) return;
      zoomBox.classList.toggle('is-zoomed', open);
      if (zoomBtn) {
        zoomBtn.setAttribute('aria-pressed', String(open));
        zoomBtn.title = open ? 'Свернуть (Esc)' : 'Открыть на весь экран';
        zoomBtn.innerHTML = open ? SVG_ZOOM_OUT : SVG_ZOOM_IN;
      }
      if (!open) requestAnimationFrame(syncPreviewBoxSize);
    };
    zoomBtn?.addEventListener('click', () => setZoom(!zoomBox?.classList.contains('is-zoomed')));
    closeZoomBtn?.addEventListener('click', () => setZoom(false));
    zoomBox?.addEventListener('click', e => {
      if (zoomBox.classList.contains('is-zoomed') && e.target === zoomBox) setZoom(false);
    });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && zoomBox?.classList.contains('is-zoomed')) setZoom(false);
    });

    byId('createFirstReelBtn')?.addEventListener('click', async () => {
      try { await request('/api/onboarding/complete', {}); } catch {}
      location.href = '/review.html?new=1';
    });

    async function copyPromptWithFeedback(promptText, statusEl, msg) {
      let copied = false;
      try {
        await navigator.clipboard.writeText(promptText);
        copied = true;
      } catch {
        try {
          const ta = document.createElement('textarea');
          ta.value = promptText;
          ta.setAttribute('readonly', '');
          ta.style.cssText = 'position:fixed;top:-9999px;left:-9999px;opacity:0;';
          document.body.appendChild(ta);
          ta.select();
          copied = document.execCommand('copy');
          ta.remove();
        } catch {
          copied = false;
        }
      }
      if (!copied && statusEl?.id !== 'nextActionStatus') {
        try { window.prompt('Скопируйте промпт (Cmd+C):', promptText); } catch {}
      }
      if (statusEl) {
        statusEl.className = copied ? 'wiz-status is-ok' : 'wiz-status';
        statusEl.textContent = copied ? msg : (statusEl.id === 'nextActionStatus' ? promptText : 'Скопируйте промпт из диалогового окна');
      }
      if (statusEl && statusEl.id === 'wizardSaveStatus') {
        clearTimeout(saveMsgTimer);
        saveMsgTimer = setTimeout(() => {
          if (!isStyleDirty) {
            statusEl.textContent = '';
            statusEl.classList.remove('is-ok');
          } else {
            updateSaveFooterUI();
          }
        }, 4200);
      }
    }

    const savePresetModal = byId('savePresetModal');
    const savePresetNameInput = byId('savePresetNameInput');
    const savePresetTaglineInput = byId('savePresetTaglineInput');
    const savePresetError = byId('savePresetError');
    const openSavePresetBtn = byId('openSavePresetModalBtn');
    if (openSavePresetBtn) openSavePresetBtn.hidden = !STYLE_PRESETS_ENABLED;
    if (savePresetModal) savePresetModal.hidden = !STYLE_PRESETS_ENABLED;
    const openSavePresetModal = () => {
      if (!STYLE_PRESETS_ENABLED || !savePresetModal) return;
      const frame = buildFramePayload();
      const previewSpec = {
        id: '__current__',
        template: state.template,
        default_theme: state.activeTheme,
        design_patch: frame,
      };
      const previewBox = byId('savePresetPreviewBox');
      if (previewBox) {
        previewBox.replaceChildren();
        if (window.FlowPresetPreview?.createMiniStage) {
          previewBox.append(window.FlowPresetPreview.createMiniStage(baseTokens, previewSpec, {
            brandHandle: state.brandHandle || baseTokens?.brand?.handle,
            charUrl: selectedPortraitUrl(),
          }));
        }
      }
      const factsEl = byId('savePresetPreviewFacts');
      if (factsEl && window.FlowPresetPreview?.formatFacts) {
        factsEl.textContent = window.FlowPresetPreview.formatFacts(baseTokens, previewSpec, gifStyles);
      }
      if (savePresetNameInput) savePresetNameInput.value = '';
      if (savePresetTaglineInput) savePresetTaglineInput.value = '';
      if (savePresetError) {
        savePresetError.hidden = true;
        savePresetError.textContent = '';
      }
      savePresetModal.showModal();
      setTimeout(() => savePresetNameInput?.focus(), 0);
    };
    byId('openSavePresetModalBtn')?.addEventListener('click', openSavePresetModal);
    byId('closeSavePresetModalBtn')?.addEventListener('click', () => savePresetModal?.close());
    byId('cancelSavePresetBtn')?.addEventListener('click', () => savePresetModal?.close());
    savePresetModal?.addEventListener('click', e => {
      if (e.target === savePresetModal) savePresetModal.close();
    });
    savePresetNameInput?.addEventListener('input', () => {
      if (savePresetError && !savePresetError.hidden) {
        savePresetError.hidden = true;
        savePresetError.textContent = '';
      }
    });
    byId('savePresetForm')?.addEventListener('submit', async e => {
      e.preventDefault();
      const name = (savePresetNameInput?.value || '').trim();
      const tagline = (savePresetTaglineInput?.value || '').trim();
      if (!name) {
        if (savePresetError) {
          savePresetError.textContent = 'Введите название пресета.';
          savePresetError.hidden = false;
        }
        savePresetNameInput?.focus();
        return;
      }
      const submitBtn = byId('confirmSavePresetBtn');
      if (submitBtn) submitBtn.disabled = true;
      try {
        const res = await request('/api/style-presets', {
          name,
          tagline,
          design: buildFramePayload(),
        });
        if (Array.isArray(res?.presets)) {
          presets = res.presets;
        }
        if (res?.preset?.id) {
          state.presetId = res.preset.id;
        }
        savePresetModal?.close();
        renderPresetGrid();
        updateSaveFooterUI(`Пресет «${res?.preset?.name || name}» сохранён`, 'ok');
        clearTimeout(saveMsgTimer);
        saveMsgTimer = setTimeout(() => {
          if (!isStyleDirty) updateSaveFooterUI('', '');
        }, 4200);
      } catch (err) {
        if (savePresetError) {
          savePresetError.textContent = err.message || 'Не удалось сохранить пресет';
          savePresetError.hidden = false;
        }
      } finally {
        if (submitBtn) submitBtn.disabled = false;
      }
    });

    byId('resetFactoryWizardBtn')?.addEventListener('click', async () => {
      if (!window.confirm('Сбросить оформление роликов и стиль GIF до заводских настроек? Персонаж, бренд и ключи сохранятся.')) return;
      const btn = byId('resetFactoryWizardBtn');
      if (btn) btn.disabled = true;
      isSelfSaving = true;
      try {
        await request('/api/style/reset', {});
        const [tokensRes, adminRes, verRes] = await Promise.all([
          request('/api/tokens'),
          request('/api/admin'),
          request('/api/tokens/version').catch(() => ({})),
        ]);
        knownTokensVersion = verRes?.version || '';
        pendingExternalData = null;
        const extBtn = byId('applyExternalStyleBtn');
        if (extBtn) extBtn.hidden = true;
        applyLoadedDesign(tokensRes, adminRes);
        savedStyleSnapshot = serializeStyleDraft();
        isStyleDirty = false;
        try { localStorage.removeItem(DRAFT_STORAGE_KEY); } catch {}
        renderPresetGrid();
        renderSkins();
        syncControlsUI();
        refreshLivePreview();
        updateSaveFooterUI('Стиль сброшен до заводских настроек', 'ok');
        clearTimeout(saveMsgTimer);
        saveMsgTimer = setTimeout(() => {
          if (!isStyleDirty) updateSaveFooterUI('', '');
        }, 4000);
      } catch (err) {
        updateSaveFooterUI(err.message, '');
      } finally {
        isSelfSaving = false;
        if (btn) btn.disabled = false;
      }
    });

    byId('applyExternalStyleBtn')?.addEventListener('click', async () => {
      if (!pendingExternalData) return;
      await applyExternalPayload(pendingExternalData);
    });

    const INSPECTOR_TARGETS = {
      arrow:          { tab: 'effects', sel: '#arrowColorCard',      fallbackSel: '#fxToggleList', label: 'Стрелка' },
      stamp:          { tab: 'effects', sel: '#stampColorRow',       fallbackSel: '#fxToggleList', label: 'Печать' },
      'cursor-click': { tab: 'effects', sel: '[data-fx="clicks"]',   label: 'Клик курсора' },
      'caption-kw':   { tab: 'text',    sel: '#keywordGroup',        label: 'Акцент слова: стиль и цвет' },
      caption:        { tab: 'text',    sel: '#captionGroup',        label: 'Субтитры: шрифт и цвет' },
      'cta-badge':    { tab: 'cta',     sel: '#ctaBadgeBgColor',     label: 'Плашка слова CTA' },
      'cta-button':   { tab: 'cta',     sel: '#ctaButtonBgColor',    label: 'Кнопка CTA' },
      'cta-bar':      { tab: 'cta',     sel: '#ctaBarBgColor',       label: 'Планка сверху CTA' },
      'cta-done':     { tab: 'cta',     sel: '#ctaDoneBgColor',      label: 'Плашка «После нажатия»' },
      'cta-card':     { tab: 'cta',     sel: '#ctaCardBgColor',      label: 'Окно CTA' },
      'cta-bg':       { tab: 'cta',     sel: '#ctaBgPills',          label: 'Фон сцены CTA', isBg: true },
      badge:          { tab: 'cards',   sel: '#cardBadgesGroup',     label: 'Значок и иконка' },
      'card-kpi':     { tab: 'cards',   sel: '#kpiColorCard',        label: 'Доп. текст карточки' },
      'card-title':   { tab: 'cards',   sel: '#cardTextGroup',       label: 'Текст карточек: шрифт и цвет' },
      lettering:      { tab: 'text',    sel: '#letteringGroup',      label: 'Заметка (леттеринг)' },
      rail:           { tab: 'base',    sel: '#templatePills',       label: 'Шаблон и рельса' },
      'speaker-video':{ tab: 'base',    sel: '#speakerPreviewModePills', label: 'Видео спикера в кадре' },
      'hdr-mute':     { tab: 'base',    sel: '#screenMuteRow',       label: 'Шапка и подписи' },
      brand:          { tab: 'base',    sel: '#brandName',           label: 'Бренд в шапке' },
      'card-accent':  { tab: 'cards',   sel: '#cardAccentPlaqueRow', label: 'Акцентная плашка · цвет' },
      card:           { tab: 'cards',   sel: '#cardShapeGroup',      label: 'Карточка · форма и тень' },
      bg:             { tab: 'base',    sel: '#screenBgRow',         label: 'Фон экрана', isBg: true },
    };

    const INSPECTOR_HIT_SELECTORS = [
      ['arrow',        '[data-wiz-target="arrow"]'],
      ['stamp',        '[data-wiz-target="stamp"], .stamp'],
      ['cursor-click', '[data-wiz-target="cursor-click"]'],
      ['caption-kw',   '[data-wiz-target="caption-kw"], .cap .w.k'],
      ['caption',      '[data-wiz-target="caption"], .cap .w'],
      ['cta-badge',    '[data-wiz-target="cta-badge"]'],
      ['cta-button',   '[data-wiz-target="cta-button"], .cta-btn'],
      ['cta-bar',      '[data-wiz-target="cta-bar"]'],
      ['cta-done',     '[data-wiz-target="cta-done"]'],
      ['cta-card',     '[data-wiz-target="cta-card"]'],
      ['badge',        '[data-wiz-target="badge"], .card-badge'],
      ['card-kpi',     '[data-wiz-target="card-kpi"], .card-kpi'],
      ['card-title',   '[data-wiz-target="card-title"], .card-text'],
      ['lettering',    '[data-wiz-target="lettering"], .lettering-box, .arrow-label'],
      ['rail',         '[data-wiz-target="rail"], .mini-pill'],
      ['speaker-video','[data-wiz-target="speaker-video"], .speaker-video-panel'],
      ['hdr-mute',     '[data-wiz-target="hdr-mute"], .hdr-roll'],
      ['brand',        '[data-wiz-target="brand"], .hdr-brand'],
      ['card-accent',  '[data-wiz-target="card-accent"]'],
      ['card',         '[data-wiz-target="card"], .card'],
      ['cta-bg',       '[data-wiz-target="cta-bg"]'],
      ['bg',           '[data-wiz-target="bg"], .bg-paper, .bg-dark, .bg-red, .bg-accent'],
    ];

    const inspAlphaCanvas = document.createElement('canvas');
    inspAlphaCanvas.width = 1;
    inspAlphaCanvas.height = 1;
    const inspAlphaCtx = inspAlphaCanvas.getContext('2d', { willReadFrequently: true });
    let inspFlashTimer = null;
    let inspFlashEl = null;
    let inspLastOpenedKey = '';

    function ensureInspectorCss(doc) {
      if (!doc || doc.getElementById('wizInspectorHitCss')) return;
      const st = doc.createElement('style');
      st.id = 'wizInspectorHitCss';
      st.textContent = `
        .card, .card-badge, .card-text, .card-title, .card-kpi,
        .cap .w, .cap .w.k, .stamp, .mini-pill, .lettering-box, .arrow-label, .hdr-roll, .hdr-brand,
        .bg-paper, .bg-dark, .bg-red, .bg-accent,
        .char-overlay, .outro-avatar-wrap, [data-wiz-target] {
          pointer-events: auto !important;
        }
        .cap {
          pointer-events: none !important;
        }
        svg:has(> path[data-wiz-target="arrow"]) {
          pointer-events: none !important;
        }
        path[data-wiz-target="arrow"] {
          pointer-events: stroke !important;
        }
      `;
      (doc.head || doc.documentElement).appendChild(st);
    }

    function isVisibleInPreview(node, win) {
      let cur = node;
      while (cur && cur.nodeType === 1 && cur !== win.document.documentElement) {
        const cs = win.getComputedStyle(cur);
        if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.02) {
          return false;
        }
        cur = cur.parentElement;
      }
      return true;
    }

    function isOpaqueCharacterPixel(charEl, fx, fy, win) {
      const rRadius = parseFloat(win.getComputedStyle(charEl).borderTopLeftRadius) || 0;
      if (charEl.classList.contains('outro-avatar-wrap') || rRadius >= 40) return true;
      const img = charEl.tagName === 'IMG' ? charEl : charEl.querySelector('img');
      if (!img || !img.complete || !img.naturalWidth || !inspAlphaCtx) return false;
      const r = img.getBoundingClientRect();
      if (!r.width || !r.height || fx < r.left || fx > r.right || fy < r.top || fy > r.bottom) return false;
      const fit = win.getComputedStyle(img).objectFit || 'fill';
      const nw = img.naturalWidth;
      const nh = img.naturalHeight;
      let dw = r.width, dh = r.height, ox = 0, oy = 0;
      if (fit === 'contain' || fit === 'scale-down') {
        const sc = Math.min(r.width / nw, r.height / nh);
        dw = nw * sc;
        dh = nh * sc;
        ox = (r.width - dw) / 2;
        oy = (r.height - dh) / 2;
      } else if (fit === 'cover') {
        const sc = Math.max(r.width / nw, r.height / nh);
        dw = nw * sc;
        dh = nh * sc;
        ox = (r.width - dw) / 2;
        oy = (r.height - dh) / 2;
      }
      const lx = fx - r.left - ox;
      const ly = fy - r.top - oy;
      if (lx < 0 || ly < 0 || lx >= dw || ly >= dh) return false;
      const sx = Math.max(0, Math.min(nw - 1, Math.floor((lx / dw) * nw)));
      const sy = Math.max(0, Math.min(nh - 1, Math.floor((ly / dh) * nh)));
      try {
        inspAlphaCtx.clearRect(0, 0, 1, 1);
        inspAlphaCtx.drawImage(img, sx, sy, 1, 1, 0, 0, 1, 1);
        return inspAlphaCtx.getImageData(0, 0, 1, 1).data[3] > 20;
      } catch {
        return true;
      }
    }

    function resolvePreviewPalTab(node) {
      const bgNode = node?.closest?.('[data-wiz-bg], .bg-paper, .bg-dark, .bg-red, .bg-accent');
      if (!bgNode) return null;
      const raw = bgNode.dataset?.wizBg || '';
      if (raw === 'paper' || bgNode.classList.contains('bg-paper')) return 'paper';
      if (raw === 'dark' || bgNode.classList.contains('bg-dark')) return 'dark';
      if (raw === 'red' || raw === 'alert' || raw === 'accent' || bgNode.classList.contains('bg-red') || bgNode.classList.contains('bg-accent')) {
        return 'alert';
      }
      return null;
    }

    function hitTestPreview(clientX, clientY) {
      const inspEl = byId('previewInspector');
      const frame = byId('releaseFrame');
      const doc = frame?.contentDocument;
      const win = frame?.contentWindow;
      if (!inspEl || !doc || !win) return null;
      const inspRect = inspEl.getBoundingClientRect();
      if (!inspRect.width || !inspRect.height) return null;
      ensureInspectorCss(doc);
      const fx = ((clientX - inspRect.left) / inspRect.width) * 1080;
      const fy = ((clientY - inspRect.top) / inspRect.height) * 1920;
      const stack = doc.elementsFromPoint(fx, fy) || [];
      for (const el of stack) {
        if (!el || el === doc.documentElement || el === doc.body) continue;
        if (!isVisibleInPreview(el, win)) continue;
        const charEl = el.closest('[data-wiz-target="character"], .char-overlay, .outro-avatar-wrap');
        if (charEl && isVisibleInPreview(charEl, win) && isOpaqueCharacterPixel(charEl, fx, fy, win)) {
          return { type: 'character' };
        }
        for (const [type, selector] of INSPECTOR_HIT_SELECTORS) {
          const match = el.closest(selector);
          if (!match || !isVisibleInPreview(match, win)) continue;
          let rawRect = null;
          if (type === 'arrow') {
            const visArrow = match.closest('svg')?.querySelector('path') || match;
            rawRect = visArrow.getBoundingClientRect();
          } else if (type === 'caption' && match.classList.contains('w')) {
            const capRoot = match.closest('.cap');
            const words = capRoot ? Array.from(capRoot.querySelectorAll('.w')).filter(w => isVisibleInPreview(w, win)) : [match];
            let l = Infinity, t = Infinity, rMax = -Infinity, bMax = -Infinity;
            for (const w of words) {
              const wr = w.getBoundingClientRect();
              if (!wr.width || !wr.height) continue;
              if (wr.left < l) l = wr.left;
              if (wr.top < t) t = wr.top;
              if (wr.right > rMax) rMax = wr.right;
              if (wr.bottom > bMax) bMax = wr.bottom;
            }
            rawRect = rMax > l ? { left: l, top: t, right: rMax, bottom: bMax } : match.getBoundingClientRect();
          } else {
            rawRect = match.getBoundingClientRect();
          }
          const pad = (type === 'arrow' || type === 'caption') ? 6 : 0;
          const left = Math.max(0, rawRect.left - pad);
          const top = Math.max(0, rawRect.top - pad);
          const right = Math.min(1080, rawRect.right + pad);
          const bottom = Math.min(1920, rawRect.bottom + pad);
          if (right <= left || bottom <= top) continue;
          let palTab = resolvePreviewPalTab(match) || resolvePreviewPalTab(el);
          if (!palTab) {
            for (const s of stack) {
              if (!s || s === doc.documentElement || s === doc.body || !isVisibleInPreview(s, win)) continue;
              palTab = resolvePreviewPalTab(s);
              if (palTab) break;
            }
          }
          return {
            type,
            palTab,
            inAccentCard: type === 'badge' && Boolean(match.closest('[data-wiz-target="card-accent"]')),
            rect: { left, top, width: right - left, height: bottom - top },
          };
        }
      }
      return null;
    }

    function hideInspectorOverlay() {
      const inspEl = byId('previewInspector');
      const boxEl = byId('inspectorBox');
      const hintEl = byId('inspectorBgHint');
      if (inspEl) inspEl.classList.remove('is-interactive');
      if (boxEl) boxEl.hidden = true;
      if (hintEl) hintEl.hidden = true;
    }

    function isTabCurrentlyOpen(tabKey) {
      return currentStep === 2 && state.activeTab === tabKey;
    }

    function resolveInspectorAction(hit) {
      const cfg = INSPECTOR_TARGETS[hit?.type];
      if (!cfg) return null;
      const screenKey = hit.palTab || getActiveEditScreen();
      if (hit.type === 'card-accent') {
        const key = `card-accent:${screenKey}`;
        if (isTabCurrentlyOpen('cards') && inspLastOpenedKey === key) {
          return { tab: 'cards', sel: '#cardShapeGroup', label: 'Акцентная плашка · форма и тень', toggleKey: 'card-accent:shape' };
        }
        return { tab: 'cards', sel: '#cardAccentPlaqueRow', label: 'Акцентная плашка · цвет', toggleKey: key };
      }
      if (hit.type === 'card') {
        if (isTabCurrentlyOpen('cards') && inspLastOpenedKey === 'card:shape') {
          return { tab: 'cards', sel: '#cardNormalPlaqueRow', label: 'Обычная плашка · цвет', toggleKey: `card:${screenKey}` };
        }
        return { tab: 'cards', sel: '#cardShapeGroup', label: 'Карточка · форма и тень', toggleKey: 'card:shape' };
      }
      if (hit.type === 'badge') {
        const isAcc = Boolean(hit.inAccentCard);
        const key = `badge:${isAcc ? 'accent' : 'normal'}:${screenKey}`;
        const hasFill = state.badgeStyle === 'solid' || state.badgeStyle === 'bordered';
        const inkSel = isAcc ? '#badgeInkAccentCard' : '#badgeInkNormalCard';
        const fillSel = isAcc ? '#badgeFillAccentCard' : '#badgeFillNormalCard';
        if (hasFill && isTabCurrentlyOpen('cards') && inspLastOpenedKey === key) {
          return {
            tab: 'cards',
            sel: fillSel,
            fallbackSel: inkSel,
            label: isAcc ? 'Фон значка · акцентная' : 'Фон значка · обычная',
            toggleKey: `badge-fill:${isAcc ? 'accent' : 'normal'}:${screenKey}`,
          };
        }
        return {
          tab: 'cards',
          sel: inkSel,
          fallbackSel: '#cardBadgesGroup',
          label: isAcc ? 'Иконка · акцентная' : 'Иконка · обычная',
          toggleKey: key,
        };
      }
      if (hit.type === 'bg') {
        if (isTabCurrentlyOpen('base') && inspLastOpenedKey === `bg:${screenKey}`) {
          return { tab: 'base', sel: '#baseTextureGroup', label: 'Узор и фактура', isBg: true, toggleKey: 'bg:texture' };
        }
        return { tab: 'base', sel: '#screenBgRow', label: 'Фон экрана', isBg: true, toggleKey: `bg:${screenKey}` };
      }
      return {
        tab: cfg.tab,
        sel: cfg.sel,
        fallbackSel: cfg.fallbackSel,
        label: cfg.label,
        isBg: cfg.isBg,
        toggleKey: `${hit.type}:${screenKey}`,
      };
    }

    function showInspectorHover(hit) {
      const inspEl = byId('previewInspector');
      const boxEl = byId('inspectorBox');
      const tagEl = byId('inspectorTag');
      const hintEl = byId('inspectorBgHint');
      if (!inspEl || !boxEl || !tagEl || !hintEl) return;
      if (!hit || hit.type === 'character') {
        hideInspectorOverlay();
        return;
      }
      const action = resolveInspectorAction(hit);
      if (!action) {
        hideInspectorOverlay();
        return;
      }
      inspEl.classList.add('is-interactive');
      if (action.isBg) {
        boxEl.hidden = true;
        hintEl.textContent = `Нажмите: ${action.label}`;
        hintEl.hidden = false;
        return;
      }
      hintEl.hidden = true;
      const leftPct = (hit.rect.left / 1080) * 100;
      const topPct = (hit.rect.top / 1920) * 100;
      const widthPct = (hit.rect.width / 1080) * 100;
      const heightPct = (hit.rect.height / 1920) * 100;
      boxEl.style.left = leftPct.toFixed(2) + '%';
      boxEl.style.top = topPct.toFixed(2) + '%';
      boxEl.style.width = widthPct.toFixed(2) + '%';
      boxEl.style.height = heightPct.toFixed(2) + '%';
      tagEl.textContent = action.label;
      tagEl.classList.toggle('inside-top', topPct < 5);
      tagEl.classList.toggle('align-right', leftPct > 60);
      boxEl.hidden = false;
    }

    function openTabSection(tabKey, targetSelector, fallbackSelector = '') {
      if (tabKey) setActiveWizTab(tabKey);
      const rawTarget = (targetSelector && document.querySelector(targetSelector)) || null;
      const isVisible = rawTarget && !rawTarget.hidden && rawTarget.offsetParent !== null;
      const targetNode = isVisible ? rawTarget : (fallbackSelector ? document.querySelector(fallbackSelector) : null);
      if (!targetNode) return;
      const flashEl = targetNode.closest('.sc-color-card, .color-card, .acc-row, .fx-row, .brand-inline-grid, .acc-group') || targetNode;

      if (inspFlashTimer) clearTimeout(inspFlashTimer);
      if (inspFlashEl) {
        inspFlashEl.classList.remove('wiz-flash-target');
        inspFlashEl = null;
      }
      requestAnimationFrame(() => {
        const panels = byId('wizardTabPanels');
        if (panels && panels.scrollHeight > panels.clientHeight) {
          const pRect = panels.getBoundingClientRect();
          const fRect = flashEl.getBoundingClientRect();
          const delta = (fRect.top - pRect.top) - (panels.clientHeight - fRect.height) / 2;
          const maxScroll = panels.scrollHeight - panels.clientHeight;
          const targetTop = Math.max(0, Math.min(maxScroll, panels.scrollTop + delta));
          panels.scrollTo({ top: targetTop, behavior: 'smooth' });
        }
        flashEl.classList.remove('wiz-flash-target');
        void flashEl.offsetWidth;
        flashEl.classList.add('wiz-flash-target');
        inspFlashEl = flashEl;
        if (targetNode.matches('input[type="text"]')) {
          targetNode.focus({ preventScroll: true });
        }
        inspFlashTimer = setTimeout(() => {
          flashEl.classList.remove('wiz-flash-target');
          if (inspFlashEl === flashEl) inspFlashEl = null;
          inspFlashTimer = null;
        }, 1500);
      });
    }

    function openInspectorTarget(hit) {
      if (!hit || hit.type === 'character') return;
      const action = resolveInspectorAction(hit);
      if (!action) return;
      if (zoomBox?.classList.contains('is-zoomed')) setZoom(false);
      if (currentStep !== 2) goToStep(2);
      if (typeof player?.pause === 'function') player.pause();
      if (hit.palTab && state.previewBg && state.previewBg !== SCREEN_META[hit.palTab]?.pbg) {
        setPreviewBg(SCREEN_META[hit.palTab].pbg);
      }
      inspBadgeContext = hit.type === 'badge' ? (hit.inAccentCard ? 'accent' : 'normal') : '';
      inspLastOpenedKey = action.toggleKey || '';
      openTabSection(action.tab, action.sel, action.fallbackSel);
      syncControlsUI();
    }

    const previewInspectorEl = byId('previewInspector');
    previewInspectorEl?.addEventListener('pointermove', e => {
      if (e.pointerType === 'touch') return;
      showInspectorHover(hitTestPreview(e.clientX, e.clientY));
    });
    previewInspectorEl?.addEventListener('pointerleave', hideInspectorOverlay);
    byId('releaseFrame')?.addEventListener('load', hideInspectorOverlay);
    byId('releaseTime')?.addEventListener('input', hideInspectorOverlay);
    byId('previewSceneSwitch')?.addEventListener('click', hideInspectorOverlay);
    previewInspectorEl?.addEventListener('click', e => {
      const hit = hitTestPreview(e.clientX, e.clientY);
      if (!hit || hit.type === 'character') return;
      openInspectorTarget(hit);
    });

    bindColorHexInputs();
  }

  function applyLoadedDesign(tokensRes, adminRes) {
    baseTokens = tokensRes || {};
    adminData = adminRes || {};

    state.presetId = baseTokens.style_preset || presets[0]?.id || 'tactile-signature';
    state.template = baseTokens.default_template || 'tactile';
    state.activeTheme = baseTokens.active_theme || 'red';
    const agTok = baseTokens.accent_gradient || {};
    state.accentGradEnabled = Boolean(agTok.enabled && agTok.color2);
    state.accentGradColor2 = agTok.color2 ? String(agTok.color2).toUpperCase() : '#FF8A00';
    state.accentGradAngle = Number.isFinite(Number(agTok.angle)) ? Number(agTok.angle) : 135;
    state.backgrounds = baseTokens.backgrounds || {};
    if (state.backgrounds.dark && !state.backgrounds.dark.highlight && baseTokens.arrow_defaults?.colors?.yellow) {
      state.backgrounds.dark.highlight = baseTokens.arrow_defaults.colors.yellow;
    }
    const prefs = baseTokens.animation_preferences || {};
    state.allowedBackgrounds = prefs.backgrounds || ['paper', 'dark', 'red'];
    state.transition = prefs.transition || 'animated';
    state.arrows = prefs.arrows !== false;
    state.stamps = prefs.stamps !== false;
    state.iconsEnabled = prefs.icons !== false;
    state.clicks = prefs.clicks !== false;
    state.showHeader = prefs.show_header !== false;
    state.showBrand = prefs.show_brand !== false;
    state.gifStyle = typeof prefs.style === 'string' && prefs.style.trim() ? prefs.style.trim() : 'illustration';
    state.mediaMode = ['gif', 'mixed', 'image'].includes(prefs.media_mode) ? prefs.media_mode : 'gif';
    state.gifStyleMix = prefs.style_mix === 'strict' ? 'strict' : 'mix';
    state.gifDirection = typeof prefs.direction === 'string' ? prefs.direction.trim() : '';
    state.imageDirection = typeof prefs.image_direction === 'string' ? prefs.image_direction.trim() : '';
    state.gifAllowed = normalizeGifAllowed(prefs.allowed);

    const bs = baseTokens.background_style || {};
    state.pattern = bs.pattern || 'grid';
    state.patternSize = Number(bs.pattern_size ?? 36);
    state.patternOpacity = bs.pattern_opacity != null ? Number(bs.pattern_opacity) : inferPatternOpacity(state.backgrounds);
    state.grainOpacity = Number(bs.grain_opacity ?? 0.5);
    state.vignetteOpacity = Number(bs.vignette_opacity ?? 0.14);
    state.whiteGlowColor = (bs.white_glow_color && bs.white_glow_color.toUpperCase() !== '#FFFFFF') ? bs.white_glow_color.toUpperCase() : '';
    state.glowOpacity = Number(bs.dark_white_glow_opacity ?? 0.18);
    state.alertGlowOpacity = Number(bs.alert_white_glow_opacity ?? state.glowOpacity);
    state.outroGlowColor = bs.outro_glow_color || '';
    state.outroGlowOpacity = Number(bs.outro_glow_opacity ?? 0.08);

    state.displayFont = normalizeFontChoice(baseTokens.typography?.display, 'Bebas Neue Cyrillic');
    state.sansFont = normalizeFontChoice(baseTokens.typography?.sans, 'Manrope');

    const ld = baseTokens.lettering_defaults || {};
    state.letteringFont = normalizeFontChoice(ld.font, 'Caveat');
    state.letteringSize = Number(ld.size_px ?? 58);
    state.letteringRot = Number(ld.rot_deg ?? -4.5);
    state.letteringColor = ld.color || '';

    const cd = baseTokens.card_defaults || {};
    state.radius = Number(cd.radius ?? 16);
    state.badgeRadius = Number(cd.badge_radius ?? state.radius);
    state.badgeStyle = cd.badge_style || 'solid';
    state.badgeFill = cd.badge_fill || '';
    state.badgeInk = cd.badge_ink || '';
    state.cardSurface = cd.card_surface || 'solid';
    state.cardOpacity = cd.card_opacity != null ? Number(cd.card_opacity) : (state.cardSurface === 'glass' ? 0.22 : 1);
    state.cardGap = Number(cd.gap ?? 24);
    state.autoBadges = cd.auto_badges !== false;
    state.autoHighlight = cd.auto_highlight !== false;
    state.handLettering = cd.hand_lettering !== false;
    state.shadowStyle = cd.shadow_style || 'halftone';
    state.shadowGlowColor = cd.shadow_glow_color || '';
    state.shadowGlowOpacity = cd.shadow_glow_opacity != null ? Number(cd.shadow_glow_opacity) : 0.45;
    state.softShadowBlur = cd.soft_shadow_blur != null ? Number(cd.soft_shadow_blur) : 20;
    state.softShadowOpacity = cd.soft_shadow_opacity != null ? Number(cd.soft_shadow_opacity) : 0.20;
    state.kpiColor = cd.kpi_color || '';
    state.stampColor = cd.stamp_color || '';
    state.stampBg = cd.stamp_bg || '';
    state.stampTextColor = cd.stamp_text_color || '';
    state.arrowColor = baseTokens.arrow_defaults?.color || '';
    state.halftoneOffset = Number(cd.halftone_offset ?? 18);
    state.borderWidth = Number(cd.border_width ?? 0);
    state.borderColor = cd.border_color || '#111111';

    state.keywordStyle = baseTokens.caption_style?.keyword_style || 'italic_accent';
    state.keywordFont = normalizeFontChoice(baseTokens.caption_style?.keyword_font, 'Bitter');
    state.captionSize = Number(baseTokens.caption_style?.font_size ?? 58);

    const ctaTok = baseTokens.cta || {};
    state.ctaProfileMode = 'link_input';
    state.ctaBg = ctaTok.bg || '';
    state.ctaCardBg = ctaTok.card_bg || '';
    state.ctaBarBg = ctaTok.bar_bg || '';
    state.ctaButtonBg = ctaTok.button_bg || '';
    state.ctaDoneBg = ctaTok.done_bg || '';
    state.ctaBadgeBg = ctaTok.badge_bg || '';
    state.ctaConfetti = ctaTok.confetti !== false;

    state.brandName = adminData.brand?.name || 'МОЯ СТУДИЯ';
    state.brandHandle = adminData.brand?.handle || '@studio';
    state.brandTelegramUrl = adminData.brand?.telegram_url || '';
    state.brandTelegramBot = adminData.brand?.telegram_bot || '';
    const hasAnySavedChar = Boolean((adminData.skins || []).length || adminData.portrait_url);
    state.skinId = adminData.active_skin || '';
    state.characterMode = baseTokens.default_speaker_mode === 'real_video'
      ? 'real_video'
      : (adminData.characterEnabled === false
        ? 'none'
        : (hasAnySavedChar ? 'skin' : 'new_skin'));
    state.gifCount = adminData.production?.gif_count != null
      ? Number(adminData.production.gif_count)
      : (adminData.production?.gif_percent != null ? Math.round(14 * Number(adminData.production.gif_percent) / 100) : 8);
    state.gifMode = adminData.gifMode === 'kie' ? 'kie' : 'manual';
    state.musicPath = adminData.production?.music || '';
    state.musicName = adminData.production?.music_name || '';
    state.musicPendingBase64 = '';
    if (state.musicPendingUrl) {
      URL.revokeObjectURL(state.musicPendingUrl);
      state.musicPendingUrl = '';
    }
    state.musicRemoved = false;
    state.lumeanTemplate = adminData.voice || 'Константин';
    state.elevenlabsVoiceId = adminData.elevenlabsVoiceId || '';
    state.voiceMode = (adminData.keys?.LUMEAN_API_KEY || adminData.keys?.ELEVENLABS_API_KEY)
      ? (adminData.voiceProvider === 'elevenlabs' ? 'elevenlabs' : 'lumean')
      : 'manual';
    if (state.voiceMode === 'elevenlabs' && adminData.keys?.ELEVENLABS_API_KEY && !wizElevenVoicesLoaded) {
      loadWizardElevenVoices();
    }
  }

  async function applyExternalPayload({ tokensRes, adminRes, version }) {
    if (!tokensRes) return;
    if (version) knownTokensVersion = version;
    pendingExternalData = null;
    const extBtn = byId('applyExternalStyleBtn');
    if (extBtn) extBtn.hidden = true;
    applyLoadedDesign(tokensRes, adminRes);
    savedStyleSnapshot = serializeStyleDraft();
    isStyleDirty = false;
    try { localStorage.removeItem(DRAFT_STORAGE_KEY); } catch {}
    renderPresetGrid();
    renderSkins();
    syncControlsUI();
    refreshLivePreview();
    const picEl = byId('picture');
    if (picEl) {
      picEl.classList.remove('wiz-flash-target');
      void picEl.offsetWidth;
      picEl.classList.add('wiz-flash-target');
      setTimeout(() => picEl.classList.remove('wiz-flash-target'), 1400);
    }
    updateSaveFooterUI('Стиль обновлён агентом', 'ok');
    clearTimeout(saveMsgTimer);
    saveMsgTimer = setTimeout(() => {
      if (!isStyleDirty) updateSaveFooterUI('', '');
    }, 4500);
  }

  function startExternalStyleSync() {
    const checkDisk = async () => {
      if (document.visibilityState === 'hidden' || isSelfSaving || externalSyncBusy) return;
      externalSyncBusy = true;
      try {
        const verRes = await request('/api/tokens/version');
        const ver = verRes?.version || '';
        if (!ver || !knownTokensVersion || ver === knownTokensVersion) return;
        knownTokensVersion = ver;
        const [tokensRes, adminRes] = await Promise.all([request('/api/tokens'), request('/api/admin')]);
        if (isSelfSaving) return;
        if (isStyleDirty) {
          pendingExternalData = { tokensRes, adminRes, version: ver };
          const extBtn = byId('applyExternalStyleBtn');
          if (extBtn) extBtn.hidden = false;
          return;
        }
        await applyExternalPayload({ tokensRes, adminRes, version: ver });
      } catch {
        /* server restarting or transient write */
      } finally {
        externalSyncBusy = false;
      }
    };
    setInterval(checkDisk, 1400);
    window.addEventListener('focus', checkDisk);
  }

  async function init() {
    try {
      const [presetRes, gifRes, tokensRes, adminRes, verRes, onboardingRes] = await Promise.all([
        request('/api/style-presets'),
        request('/api/gif-styles').catch(() => ({ styles: [] })),
        request('/api/tokens'),
        request('/api/admin'),
        request('/api/tokens/version').catch(() => ({})),
        request('/api/onboarding').catch(() => ({})),
      ]);
      presets = presetRes.presets || [];
      gifStyles = gifRes.styles || [];
      knownTokensVersion = verRes?.version || '';
      onboardingState = onboardingRes || {};
      applyLoadedDesign(tokensRes, adminRes);

      savedStyleSnapshot = serializeStyleDraft();
      let startStep = STYLE_STEP;
      let restoredDraft = false;
      try {
        const rawDraft = localStorage.getItem(DRAFT_STORAGE_KEY);
        if (rawDraft) {
          const parsed = JSON.parse(rawDraft);
          if (parsed && parsed.baseHash === savedStyleSnapshot && parsed.data) {
            const candidate = {};
            for (const k of STYLE_DRAFT_KEYS) {
              if (k in parsed.data) candidate[k] = parsed.data[k];
            }
            Object.assign(state, candidate);
            if (serializeStyleDraft() !== savedStyleSnapshot) {
              isStyleDirty = true;
              restoredDraft = true;
              startStep = ORDERED_STEPS.includes(parsed.step) && parsed.step !== WELCOME_STEP && parsed.step !== DONE_STEP
                ? parsed.step
                : CHAR_STEP;
            } else {
              localStorage.removeItem(DRAFT_STORAGE_KEY);
            }
          } else {
            localStorage.removeItem(DRAFT_STORAGE_KEY);
          }
        }
      } catch { /* ignore broken local draft */ }

      const params = new URLSearchParams(location.search);
      const stepParam = (params.get('step') || '').toLowerCase();
      const stepAlias = {
        '0': WELCOME_STEP,
        welcome: WELCOME_STEP,
        style: STYLE_STEP,
        '2': STYLE_STEP,
        gif: GIF_STEP,
        '3': GIF_STEP,
        character: CHAR_STEP,
        char: CHAR_STEP,
        '4': CHAR_STEP,
        voice: VOICE_STEP,
        '5': VOICE_STEP,
        done: DONE_STEP,
        '6': DONE_STEP,
      };
      if (params.get('welcome') === '1') {
        startStep = WELCOME_STEP;
      } else if (stepParam in stepAlias) {
        startStep = stepAlias[stepParam];
      } else if (!restoredDraft && !onboardingState.setupComplete && Number(onboardingState.reelsCount || 0) === 0) {
        startStep = WELCOME_STEP;
      }

      draftReady = true;
      renderFontPills();
      renderPresetGrid();
      renderSkins();
      syncControlsUI();
      bindEvents();
      const splitEl = document.querySelector('.customize-split');
      if (splitEl && typeof ResizeObserver !== 'undefined') {
        new ResizeObserver(syncPreviewBoxSize).observe(splitEl);
      }
      const pStatusEl = byId('playerStatus');
      if (pStatusEl && typeof MutationObserver !== 'undefined') {
        new MutationObserver(syncPreviewBoxSize).observe(pStatusEl, { childList: true, characterData: true, subtree: true });
      }
      window.addEventListener('resize', syncPreviewBoxSize);
      goToStep(startStep);
      if (restoredDraft) updateSaveFooterUI('Восстановлен несохранённый черновик', 'dirty');
      await player.open(null, buildFramePayload);
      startExternalStyleSync();
    } catch (err) {
      const el = byId('playerStatus');
      if (el) el.textContent = err.message;
    }
  }

  init();
})();
