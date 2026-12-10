'use strict';

(() => {
  const byId = id => document.getElementById(id);

  const CHAR_FLOW = ['format', '1', '2', '3', '4', '5', '6'];
  const VIDEO_FLOW = ['format', '1', 'video', 'crop', '3', '4', '6'];
  const DONE_STEP = '7';

  const STEP_META = {
    'format': { tab: 'Формат', title: 'Формат ролика' },
    '1': { tab: 'Название', title: 'Название и шаблон' },
    '2': { tab: 'Персонаж', title: 'Персонаж' },
    'video': { tab: 'Видео', title: 'Видео спикера' },
    'crop': { tab: 'Кадр', title: 'Кадрирование в шаблоне' },
    '3': { tab: 'Фон', title: 'Фон сцен' },
    '4': { tab: 'GIF', title: 'Количество GIF' },
    '5': { tab: 'Озвучка', title: 'Озвучка' },
    '6': { tab: 'Описания', title: 'Описания' },
    '7': { tab: 'Готово', title: 'Выпуск создан' },
  };

  const VOICE_PROVIDERS = {
    lumean: 'Lumean',
    elevenlabs: 'ElevenLabs',
  };

  const DEFAULT_GIF_STYLES = [
    { id: 'illustration', name: '2D Комикс-Ризограф', short: 'Плоский вектор, тушь и растр' },
    { id: 'neon', name: 'Неон на тёмном', short: 'Светящиеся контуры и волны' },
    { id: 'minimal', name: 'Минимализм и линии', short: 'Чистая геометрия и баланс' },
    { id: 'clay', name: 'Тактильный 3D / Clay', short: 'Мягкий матовый пластилин' },
    { id: 'blueprint', name: 'Схемы и Чертёж', short: 'Изометрия, узлы и потоки' },
    { id: 'collage', name: 'Бумажный коллаж', short: 'Слои бумаги и стоп-моушен' },
    { id: 'ui', name: 'Интерфейс и Терминал', short: 'Окна софта, чат и код' },
    { id: 'photo', name: 'Фото-вырезка с растром', short: 'Фото-объекты с полиграфией' },
  ];

  const GIF_STYLE_ICONS = {
    illustration: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 19l7-7 3 3-7 7-3-3z"/><path d="M18 13l-1.5-7.5L2 2l3.5 14.5L13 18l5-5z"/><path d="M2 2l7.586 7.586"/><circle cx="11" cy="11" r="2"/></svg>',
    neon: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="12 3 3 19 21 19"/><path d="M2 13h7l12-3"/><path d="M13.5 13 21 16"/></svg>',
    minimal: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="9.5" cy="9.5" r="5.5"/><rect x="11" y="11" width="9.5" height="9.5" rx="2"/></svg>',
    clay: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16Z"/><path d="m3.3 7 8.7 5 8.7-5"/><path d="M12 22V12"/></svg>',
    blueprint: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="6" height="6" rx="1.5"/><rect x="15" y="4" width="6" height="6" rx="1.5"/><rect x="9" y="15" width="6" height="6" rx="1.5"/><path d="M6 10v2.5a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5V10"/><line x1="12" y1="14" x2="12" y2="15"/></svg>',
    collage: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 4 3 11l7 3 3 7 8-17Z"/><path d="m10 14 11-10"/></svg>',
    ui: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><polyline points="7.5 10 10.5 12.5 7.5 15"/><line x1="12.5" y1="15" x2="16.5" y2="15"/></svg>',
    photo: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m21 15-4.5-4.5L6 20"/></svg>',
  };

  const BG_LABELS = {
    auto: 'Авто · чередование фонов',
    paper: 'Только белый фон',
    dark: 'Только чёрный фон',
    red: 'Только акцентный фон',
  };

  const SLUG_MAP = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'yo', ж: 'zh', з: 'z',
    и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r',
    с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch',
    ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
  };

  const transliterate = text => String(text || '')
    .toLowerCase()
    .split('')
    .map(ch => (ch in SLUG_MAP ? SLUG_MAP[ch] : ch))
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
    .replace(/-+$/g, '');

  const MAX_AUDIO_BYTES = 24 * 1024 * 1024;
  const MAX_VIDEO_BYTES = 500 * 1024 * 1024;

  async function request(url, payload) {
    const isForm = typeof FormData !== 'undefined' && payload instanceof FormData;
    const res = await fetch(url, payload === undefined ? {} : isForm ? {
      method: 'POST',
      body: payload,
    } : {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Error(data.error || `Ошибка запроса (${res.status})`);
    return data;
  }

  function ensureAudioLimit(file) {
    if (file && file.size > MAX_AUDIO_BYTES) {
      throw Error('Выберите аудиофайл до 24 МБ');
    }
  }

  function ensureVideoLimit(file) {
    if (file && file.size > MAX_VIDEO_BYTES) {
      throw Error('Выберите видеофайл до 500 МБ');
    }
  }

  const STUDIO_PRESET_ID = '__studio__';
  const STYLE_PRESETS_ENABLED = false;

  let step = 'format';
  let slugEdited = false;
  let admin = {};
  let tokens = {};
  let stylePresets = [];
  let gifStyles = [...DEFAULT_GIF_STYLES];
  let musicTracks = [];
  let defaultMusicPath = '';
  let defaultGifStyle = 'illustration';
  let defaultGifDirection = '';
  let templateTouched = false;
  let bgModeTouched = false;
  let gifStyleTouched = false;
  let createdResult = null;
  let playingMusicUrl = '';
  const musicPreviewPlayer = new Audio();
  const shouldOpenOnLoad = new URLSearchParams(location.search).get('new') === '1';

  let savedCharVoiceMode = 'text';
  let mainVideoObjectUrl = '';
  let mainVideoMeta = { width: 1080, height: 1920, duration: 0 };
  let cropWidget = null;
  let cropSceneKind = 'content';

  const formState = {
    sourceMode: 'character',
    skinId: '__default__',
    stylePreset: STUDIO_PRESET_ID,
    template: 'tactile',
    bgMode: 'auto',
    gifCount: 8,
    gifStyle: 'illustration',
    gifStyleMode: 'preset',
    gifDirection: '',
    musicTrack: '__none__',
    voiceMode: 'text',
    mainFile: null,
    igFile: null,
    otherFile: null,
    mainVideoFile: null,
    igVideoFile: null,
    otherVideoFile: null,
    speakerCrop: { zoom: 1.0, pos_x: 50, pos_y: 22 },
  };

  const getFlow = () => (formState.sourceMode === 'video' ? VIDEO_FLOW : CHAR_FLOW);

  function setStatus(message = '', info = false) {
    const el = byId('nrwStatus');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('is-info', Boolean(message && info));
  }

  function setMusicStatus(message = '', isError = false) {
    const el = byId('nrwMusicStatus');
    if (!el) return;
    el.textContent = message;
    el.classList.toggle('is-error', Boolean(message && isError));
  }

  function stopMusicPreview() {
    musicPreviewPlayer.pause();
    musicPreviewPlayer.currentTime = 0;
    playingMusicUrl = '';
    byId('nrwMusicList')?.querySelectorAll('.nrw-music-play').forEach(btn => {
      btn.classList.remove('is-playing');
      btn.textContent = 'Слушать';
    });
  }

  musicPreviewPlayer.addEventListener('ended', stopMusicPreview);

  function selectedModalPreset() {
    if (!formState.stylePreset || formState.stylePreset === STUDIO_PRESET_ID) return null;
    return stylePresets.find(item => item.id === formState.stylePreset) || null;
  }

  function effectiveDesignTokens() {
    const preset = selectedModalPreset();
    if (!preset) return tokens;
    if (window.FlowPresetPreview?.resolveDesignSpec) {
      return window.FlowPresetPreview.resolveDesignSpec(tokens, preset);
    }
    return tokens;
  }

  function resolveAccentHex() {
    const eff = effectiveDesignTokens();
    const theme = String(eff.active_theme || 'red').trim();
    if (/^#[0-9a-f]{6}$/i.test(theme)) return theme;
    return eff.palettes?.[theme]?.accent || '#FD3820';
  }

  function syncStepperUi() {
    const flow = getFlow();
    const isDone = step === DONE_STEP;
    const curIdx = flow.indexOf(step);
    const nav = byId('nrwStepsNav');
    if (nav) {
      nav.replaceChildren();
      flow.forEach((paneId, idx) => {
        const meta = STEP_META[paneId] || { tab: paneId };
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'nrw-step-tab';
        if (paneId === step) btn.classList.add('active');
        if (!isDone && curIdx >= 0 && idx < curIdx) btn.classList.add('done');
        btn.dataset.step = paneId;
        btn.innerHTML = `<span class="nrw-step-num">${idx + 1}</span><span>${meta.tab}</span>`;
        nav.append(btn);
      });
    }
    byId('nrwStepLabel').textContent = isDone
      ? 'Готово'
      : `Шаг ${Math.max(1, curIdx + 1)} из ${flow.length}`;
    byId('nrwBarFill').style.width = isDone
      ? '100%'
      : `${Math.round(((Math.max(0, curIdx) + 1) / flow.length) * 100)}%`;
    byId('nrwBackBtn').hidden = isDone || curIdx <= 0;
    byId('nrwSkipDescBtn').hidden = isDone || curIdx !== flow.length - 2;
    byId('nrwNextBtn').hidden = isDone || curIdx >= flow.length - 1;
    byId('nrwCreateBtn').hidden = isDone || curIdx !== flow.length - 1;
  }

  function ensureCropWidget() {
    if (cropWidget || !window.FlowSpeakerCropper) return cropWidget;
    cropWidget = window.FlowSpeakerCropper.createCropWidget({
      stageHost: byId('nrwCropStage'),
      playBtn: byId('nrwCropPlayBtn'),
      scrubEl: byId('nrwCropScrub'),
      timeEl: byId('nrwCropTime'),
      muteBtn: byId('nrwCropMuteBtn'),
      zoomInput: byId('nrwCropZoom'),
      zoomValEl: byId('nrwCropZoomVal'),
      posYInput: byId('nrwCropPosY'),
      posYValEl: byId('nrwCropPosYVal'),
      posXInput: byId('nrwCropPosX'),
      posXValEl: byId('nrwCropPosXVal'),
      onCropChange: next => {
        formState.speakerCrop = next;
      },
    });
    return cropWidget;
  }

  function refreshCropPanePreview() {
    const widget = ensureCropWidget();
    if (!widget) return;
    byId('nrwCropSceneBtns')?.querySelectorAll('[data-crop-scene]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.cropScene === cropSceneKind);
    });
    widget.setCrop(formState.speakerCrop, false);
    widget.setVideoSource(mainVideoObjectUrl, mainVideoMeta);
    widget.loadTemplatePreview({
      template: formState.template,
      sceneKind: cropSceneKind,
      bg: ['paper', 'dark', 'red'].includes(formState.bgMode) ? formState.bgMode : 'paper',
      tokens: effectiveDesignTokens(),
    });
  }

  function syncSourceModeUi() {
    const isVideo = formState.sourceMode === 'video';
    byId('nrwSourceModeCards')?.querySelectorAll('[data-smode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.smode === formState.sourceMode);
    });
    const tSmall = byId('nrwFmtSmallTactile');
    if (tSmall) tSmall.textContent = isVideo ? 'Видео внизу + карточки сверху' : 'Бенто-карточки и 2D-персонаж';
    const eSmall = byId('nrwFmtSmallExplainer');
    if (eSmall) eSmall.textContent = isVideo ? 'Видео в кружочке на рельсе' : 'Рельсы этапов слева + 2D-кружок';
    syncStepperUi();
  }

  function setStep(next, { focus = true } = {}) {
    const target = String(next || 'format');
    if (step === '4' && target !== '4') stopMusicPreview();
    if (step === 'crop' && target !== 'crop') cropWidget?.pause();
    step = target;
    const isDone = step === DONE_STEP;
    const meta = STEP_META[step] || STEP_META.format;

    document.querySelectorAll('#newReelModal .nrw-pane').forEach(p => {
      p.hidden = String(p.dataset.pane) !== step;
    });
    document.querySelector('#newReelModal .nrw-modal')?.classList.toggle('is-wide', step === 'crop');

    byId('nrwTitleHeading').textContent = meta.title;
    byId('nrwProgressBlock').hidden = isDone;
    byId('nrwFooter').hidden = isDone;
    syncStepperUi();

    if (step === 'crop') {
      refreshCropPanePreview();
    }

    if (!focus) return;
    if (step === '1') setTimeout(() => byId('nrwTitle')?.focus(), 40);
    else if (step === '5' && formState.voiceMode === 'text') setTimeout(() => byId('nrwScript')?.focus(), 40);
    else if (step === '6') setTimeout(() => byId('nrwDescIg')?.focus(), 40);
  }

  function renderSkins() {
    const box = byId('nrwSkinGrid');
    if (!box) return;
    box.replaceChildren();
    const skins = admin.skins || [];
    const hasCharAsset = Boolean(skins.length || admin.portrait_url);
    if (!hasCharAsset && formState.skinId === '__default__') {
      formState.skinId = '__none__';
    }
    const options = [
      ...(hasCharAsset ? [{ id: '__default__', name: 'По умолчанию', img: admin.portrait_url || '' }] : []),
      ...skins.map(s => ({ id: s.id, name: s.name, img: s.poses?.[0]?.image || '' })),
      { id: '__none__', name: 'Без персонажа', img: '' },
    ];
    for (const opt of options) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nrw-skin-btn' + (formState.skinId === opt.id ? ' active' : '');

      const avatar = document.createElement('div');
      avatar.className = 'nrw-skin-avatar';
      if (opt.img) {
        const img = document.createElement('img');
        img.src = opt.img;
        img.alt = opt.name;
        avatar.append(img);
      } else {
        avatar.innerHTML = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M5 20a7 7 0 0 1 14 0"/></svg>';
      }

      const label = document.createElement('span');
      label.textContent = opt.name;

      btn.append(avatar, label);
      btn.onclick = () => {
        formState.skinId = opt.id;
        renderSkins();
        renderPresetCards();
      };
      box.append(btn);
    }
    if (!hasCharAsset) {
      const addLink = document.createElement('a');
      addLink.href = '/wizard.html?step=character';
      addLink.className = 'nrw-skin-btn';
      addLink.innerHTML = '<div class="nrw-skin-avatar"><svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg></div><span>Загрузить 4 позы</span>';
      box.prepend(addLink);
    }
  }

  function syncFormatCards() {
    byId('nrwFormatCards')?.querySelectorAll('[data-fmt]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.fmt === formState.template);
    });
  }

  function updatePresetSummary() {
    const el = byId('nrwPresetSummaryVal');
    if (!el) return;
    const chosen = selectedModalPreset();
    el.textContent = chosen ? chosen.name : 'Текущий дизайн студии';
    el.classList.toggle('is-custom', Boolean(chosen));
  }

  function applyModalPreset(presetId) {
    formState.stylePreset = presetId || STUDIO_PRESET_ID;
    const chosen = selectedModalPreset();
    const eff = effectiveDesignTokens();

    if (!templateTouched) {
      const tpl = chosen?.template || eff.default_template || tokens.default_template || 'tactile';
      formState.template = tpl === 'explainer' ? 'explainer' : 'tactile';
      syncFormatCards();
    }
    if (!bgModeTouched) {
      const bgs = eff.animation_preferences?.backgrounds;
      formState.bgMode = (Array.isArray(bgs) && bgs.length === 1 && ['paper', 'dark', 'red'].includes(bgs[0]))
        ? bgs[0]
        : 'auto';
    }
    syncBgCards();

    if (!gifStyleTouched) {
      const prefs = eff.animation_preferences || {};
      defaultGifStyle = String(prefs.style || 'illustration').trim() || 'illustration';
      defaultGifDirection = String(prefs.direction || '').trim();
      formState.gifStyle = defaultGifStyle;
      formState.gifDirection = defaultGifDirection;
      formState.gifStyleMode = defaultGifDirection ? 'custom' : 'preset';
      renderGifStyles();
    }

    byId('nrwPresetGrid')?.querySelectorAll('[data-preset]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.preset === formState.stylePreset);
    });
    updatePresetSummary();
  }

  function renderPresetCards() {
    const details = byId('nrwPresetDetails');
    if (details) details.hidden = !STYLE_PRESETS_ENABLED;
    const grid = byId('nrwPresetGrid');
    if (!STYLE_PRESETS_ENABLED) {
      if (details) details.open = false;
      grid?.replaceChildren();
      return;
    }
    if (!grid) return;
    grid.replaceChildren();

    const customList = stylePresets.filter(item => item.custom);
    const builtinList = stylePresets.filter(item => !item.custom);
    const ordered = [
      {
        id: STUDIO_PRESET_ID,
        name: 'Текущий дизайн студии',
        custom: false,
        isStudio: true,
        tagline: 'Настройки, сохранённые сейчас в мастере',
      },
      ...customList.slice().reverse(),
      ...builtinList,
    ];

    const brandHandle = tokens.brand?.handle || admin.brand?.handle || '@studio';
    const resolveCharUrl = () => {
      if (formState.skinId === '__none__') return '';
      if (formState.skinId && formState.skinId !== '__default__') {
        const hit = (admin.skins || []).find(s => s.id === formState.skinId);
        if (hit?.poses?.[0]?.image) return hit.poses[0].image;
      }
      return admin.portrait_url || (admin.skins?.[0]?.poses?.[0]?.image) || '';
    };
    const charUrl = resolveCharUrl();
    for (const item of ordered) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nrw-preset-card' + (formState.stylePreset === item.id ? ' active' : '');
      btn.dataset.preset = item.id;

      const miniWrap = document.createElement('div');
      miniWrap.className = 'nrw-preset-mini';
      if (window.FlowPresetPreview?.createMiniStage) {
        miniWrap.append(window.FlowPresetPreview.createMiniStage(tokens, item, { brandHandle, charUrl }));
      }
      btn.append(miniWrap);

      const meta = document.createElement('div');
      meta.className = 'nrw-preset-meta';

      const badge = document.createElement('span');
      badge.className = 'nrw-preset-badge' + (item.isStudio ? ' is-studio' : (item.custom ? ' is-custom' : ''));
      badge.textContent = item.isStudio ? 'Студия' : (item.custom ? 'Мой пресет' : 'Встроенный');
      meta.append(badge);

      const title = document.createElement('span');
      title.className = 'nrw-preset-title';
      title.textContent = item.name;
      meta.append(title);

      const facts = document.createElement('span');
      facts.className = 'nrw-preset-facts';
      facts.textContent = window.FlowPresetPreview?.formatFacts
        ? window.FlowPresetPreview.formatFacts(tokens, item, gifStyles)
        : (item.tagline || '');
      meta.append(facts);

      const dots = document.createElement('div');
      dots.className = 'nrw-preset-dots';
      const swatches = window.FlowPresetPreview?.extractSwatches
        ? window.FlowPresetPreview.extractSwatches(tokens, item)
        : [];
      for (const hex of swatches) {
        const dot = document.createElement('span');
        dot.className = 'nrw-preset-dot';
        dot.style.background = hex;
        dots.append(dot);
      }
      meta.append(dots);

      btn.append(meta);
      btn.onclick = () => applyModalPreset(item.id);
      grid.append(btn);
    }
    updatePresetSummary();
  }

  function syncBgCards() {
    const eff = effectiveDesignTokens();
    const bgs = eff.backgrounds || {};
    const accentHex = resolveAccentHex();
    const swatches = {
      paper: {
        bg: bgs.paper?.bg || '#F4F2EE',
        ink: bgs.paper?.ink || '#111111',
        card: bgs.paper?.card || '#FFFFFF',
        dot: accentHex,
      },
      dark: {
        bg: bgs.dark?.bg || '#0E0E12',
        ink: bgs.dark?.ink || '#FFFFFF',
        card: bgs.dark?.card || '#1B1B1C',
        dot: bgs.dark?.highlight || accentHex,
      },
      red: {
        bg: bgs.alert?.bg || accentHex,
        ink: bgs.alert?.ink || '#FFFFFF',
        card: bgs.alert?.card || '#FFFFFF',
        dot: bgs.alert?.highlight || '#FFFFFF',
      },
    };

    const grid = byId('nrwBgGrid');
    if (!grid) return;

    grid.querySelectorAll('[data-bgmode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.bgmode === formState.bgMode);
    });

    grid.querySelectorAll('[data-sw-preview]').forEach(el => {
      const spec = swatches[el.dataset.swPreview];
      if (!spec) return;
      el.style.background = spec.bg;
      el.style.color = spec.ink;
      const card = el.querySelector('.nrw-sw-card');
      const dot = el.querySelector('.nrw-sw-dot');
      if (card) card.style.background = spec.card;
      if (dot) dot.style.background = spec.dot;
    });

    grid.querySelectorAll('.nrw-sw-band[data-sw]').forEach(band => {
      const spec = swatches[band.dataset.sw];
      if (!spec) return;
      band.style.background = spec.bg;
      const card = band.querySelector('.nrw-sw-mini-card');
      const dot = band.querySelector('.nrw-sw-mini-dot');
      if (card) card.style.background = spec.card;
      if (dot) dot.style.background = spec.dot;
    });
  }

  function syncGifPills() {
    byId('nrwGifPills')?.querySelectorAll('[data-gif]').forEach(btn => {
      btn.classList.toggle('active', Number(btn.dataset.gif) === formState.gifCount);
    });
    const rangeEl = byId('nrwGifRange');
    if (rangeEl) rangeEl.value = String(formState.gifCount);
    const customEl = byId('nrwGifCustomInput');
    if (customEl && document.activeElement !== customEl) {
      customEl.value = String(formState.gifCount);
    }
  }

  function resolveSelectedGifStyleName() {
    if (formState.gifStyleMode === 'custom') {
      return formState.gifDirection.trim() ? 'Свой стиль' : 'Свой стиль (не задан)';
    }
    const found = gifStyles.find(item => item.id === formState.gifStyle);
    return found?.name || formState.gifStyle || '2D Комикс-Ризограф';
  }

  function resolveSelectedMusicName() {
    if (!formState.musicTrack || formState.musicTrack === '__none__') return 'Без музыки';
    const found = musicTracks.find(t => t.music === formState.musicTrack || t.id === formState.musicTrack);
    return found?.name || 'Фоновый трек';
  }

  function updateExtraSummary() {
    const el = byId('nrwExtraSummaryVal');
    if (!el) return;
    el.textContent = `${resolveSelectedGifStyleName()} · ${resolveSelectedMusicName()}`;
    const styleChanged = formState.gifStyleMode === 'custom'
      ? (formState.gifDirection.trim() !== defaultGifDirection.trim() || !defaultGifDirection)
      : (Boolean(defaultGifDirection) || formState.gifStyle !== defaultGifStyle);
    const musicChanged = (formState.musicTrack === '__none__' ? '' : formState.musicTrack) !== defaultMusicPath;
    el.classList.toggle('is-custom', styleChanged || musicChanged);
  }

  function renderGifStyles() {
    const grid = byId('nrwGifStyleGrid');
    if (!grid) return;
    grid.replaceChildren();
    const isCustom = formState.gifStyleMode === 'custom';

    for (const st of gifStyles) {
      const active = !isCustom && formState.gifStyle === st.id;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'nrw-gif-style-card' + (active ? ' active' : '');
      btn.dataset.gifStyle = st.id;
      btn.setAttribute('role', 'radio');
      btn.setAttribute('aria-checked', String(active));
      if (st.description) btn.title = st.description;

      const thumb = document.createElement('div');
      thumb.className = 'nrw-gif-style-thumb';
      if (st.has_sample && st.sample_gif) {
        const img = document.createElement('img');
        img.src = st.sample_gif;
        img.alt = st.name || st.id;
        thumb.append(img);
      } else {
        thumb.innerHTML = GIF_STYLE_ICONS[st.id] || GIF_STYLE_ICONS.illustration;
      }

      const meta = document.createElement('div');
      meta.className = 'nrw-gif-style-meta';
      const title = document.createElement('strong');
      title.textContent = st.name || st.id;
      const sub = document.createElement('small');
      sub.textContent = st.short || st.description || '';
      meta.append(title, sub);

      btn.append(thumb, meta);
      btn.onclick = () => {
        gifStyleTouched = true;
        formState.gifStyleMode = 'preset';
        formState.gifStyle = st.id;
        setStatus('');
        renderGifStyles();
      };
      grid.append(btn);
    }

    const toggleBtn = byId('nrwCustomGifToggle');
    const customBox = byId('nrwCustomGifBox');
    const customInput = byId('nrwCustomGifInput');
    if (toggleBtn) toggleBtn.classList.toggle('active', isCustom);
    if (customBox) customBox.hidden = !isCustom;
    if (customInput && document.activeElement !== customInput) {
      customInput.value = formState.gifDirection || '';
    }
    updateExtraSummary();
  }

  async function toggleMusicPreview(url, btn) {
    if (!url) return;
    if (playingMusicUrl === url && !musicPreviewPlayer.paused) {
      stopMusicPreview();
      return;
    }
    stopMusicPreview();
    if (musicPreviewPlayer.dataset.srcKey !== url) {
      musicPreviewPlayer.src = url;
      musicPreviewPlayer.dataset.srcKey = url;
    }
    musicPreviewPlayer.volume = 0.55;
    playingMusicUrl = url;
    btn.classList.add('is-playing');
    btn.textContent = 'Пауза';
    try {
      await musicPreviewPlayer.play();
    } catch {
      stopMusicPreview();
    }
  }

  async function deleteMusicTrack(trackId) {
    setMusicStatus('Удаляем трек…');
    try {
      const res = await request('/api/music-tracks/delete', { id: trackId });
      const prod = res.production || {};
      musicTracks = Array.isArray(prod.music_tracks) ? prod.music_tracks : [];
      defaultMusicPath = prod.music || '';
      if (admin.production) admin.production = prod;
      const stillHasSelected = musicTracks.some(t => t.music === formState.musicTrack || t.id === formState.musicTrack);
      if (!stillHasSelected) {
        stopMusicPreview();
        formState.musicTrack = defaultMusicPath || '__none__';
      }
      renderMusicTracks();
      setMusicStatus('Трек удалён из библиотеки.');
    } catch (err) {
      setMusicStatus(err.message, true);
    }
  }

  function renderMusicTracks() {
    const listEl = byId('nrwMusicList');
    if (!listEl) return;
    listEl.replaceChildren();

    const makeRadioRow = ({ id, name, isActive, isDefault, playUrl, deletableId }) => {
      const row = document.createElement('div');
      row.className = 'nrw-music-row' + (isActive ? ' active' : '');

      const selBtn = document.createElement('button');
      selBtn.type = 'button';
      selBtn.className = 'nrw-music-select';
      selBtn.setAttribute('role', 'radio');
      selBtn.setAttribute('aria-checked', String(isActive));

      const dot = document.createElement('span');
      dot.className = 'nrw-music-radio';
      dot.setAttribute('aria-hidden', 'true');

      const label = document.createElement('span');
      label.className = 'nrw-music-name';
      label.textContent = name;
      label.title = name;

      selBtn.append(dot, label);
      if (isDefault) {
        const badge = document.createElement('span');
        badge.className = 'nrw-music-badge';
        badge.textContent = 'По умолчанию';
        selBtn.append(badge);
      }

      selBtn.onclick = () => {
        formState.musicTrack = id;
        renderMusicTracks();
      };
      row.append(selBtn);

      if (playUrl) {
        const playBtn = document.createElement('button');
        playBtn.type = 'button';
        playBtn.className = 'nrw-music-play' + (playingMusicUrl === playUrl && !musicPreviewPlayer.paused ? ' is-playing' : '');
        playBtn.textContent = playingMusicUrl === playUrl && !musicPreviewPlayer.paused ? 'Пауза' : 'Слушать';
        playBtn.onclick = () => toggleMusicPreview(playUrl, playBtn);
        row.append(playBtn);
      }

      if (deletableId) {
        const delBtn = document.createElement('button');
        delBtn.type = 'button';
        delBtn.className = 'nrw-music-del';
        delBtn.title = 'Удалить трек из библиотеки';
        delBtn.setAttribute('aria-label', `Удалить ${name}`);
        delBtn.innerHTML = '<svg viewBox="0 0 24 24" width="12" height="12" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" aria-hidden="true"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>';
        delBtn.onclick = () => deleteMusicTrack(deletableId);
        row.append(delBtn);
      }

      return row;
    };

    listEl.append(makeRadioRow({
      id: '__none__',
      name: 'Без музыки',
      isActive: !formState.musicTrack || formState.musicTrack === '__none__',
      isDefault: false,
      playUrl: '',
      deletableId: '',
    }));

    for (const track of musicTracks) {
      const url = '/' + String(track.music || '').replace(/^\/+/, '');
      const isActive = formState.musicTrack === track.music || formState.musicTrack === track.id;
      listEl.append(makeRadioRow({
        id: track.music,
        name: track.name || 'Фоновый трек',
        isActive,
        isDefault: Boolean(defaultMusicPath && track.music === defaultMusicPath),
        playUrl: url,
        deletableId: track.id,
      }));
    }

    updateExtraSummary();
  }

  async function uploadMusicFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    const uploadLabel = document.querySelector('label[for="nrwMusicUploadInput"]');
    uploadLabel?.classList.add('is-busy');
    let addedCount = 0;
    let lastAddedMusic = '';
    try {
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        ensureAudioLimit(file);
        setMusicStatus(
          files.length > 1
            ? `Загружаем трек ${i + 1} из ${files.length}: ${file.name}…`
            : `Загружаем трек: ${file.name}…`
        );
        const fd = new FormData();
        fd.append('name', file.name || 'music.wav');
        fd.append('audio', file, file.name || 'music');
        const res = await request('/api/music-tracks', fd);
        const prod = res.production || {};
        musicTracks = Array.isArray(prod.music_tracks) ? prod.music_tracks : [];
        defaultMusicPath = prod.music || '';
        if (admin.production) admin.production = prod;
        if (res.track?.music) lastAddedMusic = res.track.music;
        addedCount += 1;
      }
      if (lastAddedMusic) {
        formState.musicTrack = lastAddedMusic;
      }
      renderMusicTracks();
      setMusicStatus(addedCount > 1 ? `Добавлено треков: ${addedCount}.` : 'Трек добавлен и выбран для ролика.');
    } catch (err) {
      setMusicStatus(err.message, true);
    } finally {
      uploadLabel?.classList.remove('is-busy');
    }
  }

  function syncIgOnlyState() {
    const isAudio = formState.voiceMode === 'audio';
    const igOnly = !isAudio && Boolean(byId('nrwIgOnlyCheck')?.checked);
    const otherCard = byId('nrwOtherCtaCard');
    if (otherCard) otherCard.classList.toggle('is-disabled', igOnly);
    const otherTarget = byId('nrwOtherCtaTarget');
    const otherText = byId('nrwOtherCtaText');
    if (otherTarget) otherTarget.disabled = igOnly;
    if (otherText) otherText.disabled = igOnly;
  }

  let ctaDetailsUserToggled = false;

  function populateVoiceProviders() {
    const select = byId('nrwVoiceProvider');
    const providers = Object.keys(VOICE_PROVIDERS).filter(id => admin.voiceProviders?.[id]);
    select.replaceChildren(...providers.map(id => new Option(VOICE_PROVIDERS[id], id)));
    if (providers.includes(admin.voiceProvider)) select.value = admin.voiceProvider;
  }

  function syncVoiceMode() {
    byId('nrwVoiceTabs')?.querySelectorAll('[data-vmode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.vmode === formState.voiceMode);
    });
    const isAudio = formState.voiceMode === 'audio';
    const hasProviders = Boolean(byId('nrwVoiceProvider').options.length);
    byId('nrwAudioBlock').hidden = !isAudio;
    byId('nrwVoiceProviderWrap').hidden = isAudio || !hasProviders;
    byId('nrwVoiceProviderHint').hidden = isAudio || hasProviders;
    byId('nrwScriptLabel').textContent = isAudio ? 'Основной текст (по желанию)' : 'Вставьте текст озвучки';
    const scriptEl = byId('nrwScript');
    if (scriptEl) {
      scriptEl.classList.toggle('is-compact', isAudio);
      scriptEl.rows = isAudio ? 2 : 5;
      scriptEl.placeholder = isAudio ? 'Текст основной озвучки (необязательно)…' : '';
    }
    const summaryText = byId('nrwCtaSummaryText');
    if (summaryText) {
      summaryText.textContent = isAudio
        ? 'Призыв к действию (аудио и текст, по желанию)'
        : 'Призыв к действию для озвучки ИИ (по желанию)';
    }
    const hintEl = byId('nrwCtaHint');
    if (hintEl) {
      hintEl.textContent = isAudio
        ? 'Прикрепите отдельные аудио призывов для каждой платформы. Если призыв один или не нужен — лишние слоты оставьте пустыми.'
        : 'Основная озвучка и каждый заполненный призыв будут отдельными дорожками. Нужна только основа — оставьте оба поля пустыми.';
    }
    const igTextEl = byId('nrwIgCtaText');
    if (igTextEl) {
      igTextEl.placeholder = isAudio
        ? 'Текст озвучки этого призыва (по желанию)…'
        : 'Например: Напиши слово ГАЙД в комментариях — отправлю в директ.';
    }
    const otherTextEl = byId('nrwOtherCtaText');
    if (otherTextEl) {
      otherTextEl.placeholder = isAudio
        ? 'Текст озвучки этого призыва (по желанию)…'
        : 'Например: Забирай материалы по ссылке в шапке или в описании.';
    }
    document.querySelectorAll('#nrwCtaDetails .nrw-cta-file-actions').forEach(el => {
      el.hidden = !isAudio;
    });
    const igOnlyWrap = byId('nrwIgOnlyWrap');
    if (igOnlyWrap) igOnlyWrap.hidden = isAudio;
    const ctaDetails = byId('nrwCtaDetails');
    if (ctaDetails && !ctaDetailsUserToggled) {
      ctaDetails.open = !isAudio;
    }
    syncIgOnlyState();
  }

  function updateScriptEstimate() {
    const text = byId('nrwScript').value.trim();
    const secs = text ? Math.max(4, Math.round(text.length / 13)) : 0;
    byId('nrwScriptEstimate').textContent = text ? `~${secs} сек` : '';
  }

  function renderCreatedResult(res) {
    createdResult = res;
    const chipsBox = byId('nrwResultChips');
    chipsBox.replaceChildren();
    const stylePresetObj = gifStyles.find(item => item.id === res.gifStyle);
    const gifStyleChip = res.gifStyleLabel && res.gifStyleLabel.includes('свой стиль')
      ? 'Стиль GIF: свой'
      : `Стиль GIF: ${stylePresetObj?.name || res.gifStyle || 'по умолчанию'}`;
    const chosenPreset = selectedModalPreset();
    const musicChip = res.musicName ? `Музыка: ${res.musicName}` : 'Без музыки';
    const items = [
      res.slug,
      ...(chosenPreset ? [`Пресет: ${chosenPreset.name}`] : []),
      res.voiceMode === 'video'
        ? (res.template === 'explainer' ? 'Видео в кружочке (Этапы)' : 'Видео внизу (Bento)')
        : (res.template === 'explainer' ? '2D этапы' : 'Стандартный 2D'),
      res.backgroundLabel || BG_LABELS[res.backgroundMode] || BG_LABELS.auto,
      res.skinLabel,
      `GIF ${res.gifCount} шт`,
      gifStyleChip,
      musicChip,
      ...(res.canStartVoice ? [VOICE_PROVIDERS[res.voiceProvider]] : []),
    ];
    for (const text of items) {
      const chip = document.createElement('span');
      chip.className = 'nrw-chip';
      chip.textContent = text;
      chipsBox.append(chip);
    }

    byId('nrwPromptOutput').value = res.prompt || '';

    const bgBtn = byId('nrwAutoVoiceBtn');
    if (bgBtn) {
      bgBtn.hidden = !res.canStartVoice;
      bgBtn.disabled = false;
    }
    const matBtn = byId('nrwAutoMaterialsBtn');
    if (matBtn) {
      matBtn.hidden = !res.canStartMaterials;
      matBtn.disabled = false;
    }
    byId('nrwResultStatus').textContent = '';
    setStep(DONE_STEP, { focus: false });
  }

  const CTA_SLOTS = {
    ig: {
      stateKey: 'igFile',
      inputId: 'nrwIgCtaInput',
      pickId: 'nrwIgCtaPick',
      labelId: 'nrwIgCtaLabel',
      clearId: 'nrwIgCtaClear',
      targetId: 'nrwIgCtaTarget',
      textId: 'nrwIgCtaText',
    },
    other: {
      stateKey: 'otherFile',
      inputId: 'nrwOtherCtaInput',
      pickId: 'nrwOtherCtaPick',
      labelId: 'nrwOtherCtaLabel',
      clearId: 'nrwOtherCtaClear',
      targetId: 'nrwOtherCtaTarget',
      textId: 'nrwOtherCtaText',
    },
  };

  function updateCtaSlot(kind, file) {
    const cfg = CTA_SLOTS[kind];
    if (!cfg) return;
    formState[cfg.stateKey] = file || null;
    const input = byId(cfg.inputId);
    const pick = byId(cfg.pickId);
    const label = byId(cfg.labelId);
    const clearBtn = byId(cfg.clearId);
    if (!file && input) input.value = '';
    if (pick) {
      pick.classList.toggle('has-file', Boolean(file));
      if (file) pick.title = file.name;
      else pick.removeAttribute('title');
    }
    if (label) label.textContent = file ? file.name : 'Выбрать аудио';
    if (clearBtn) clearBtn.hidden = !file;
  }

  function bindCtaSlot(kind) {
    const cfg = CTA_SLOTS[kind];
    if (!cfg) return;
    const input = byId(cfg.inputId);
    const clearBtn = byId(cfg.clearId);
    if (input) {
      input.onchange = () => {
        const file = input.files?.[0] || null;
        if (file && file.size > 24 * 1024 * 1024) {
          input.value = '';
          setStatus('Аудиофайл должен быть до 24 МБ');
          return;
        }
        setStatus('');
        updateCtaSlot(kind, file);
      };
    }
    if (clearBtn) {
      clearBtn.onclick = () => updateCtaSlot(kind, null);
    }
  }

  const VIDEO_CTA_SLOTS = {
    ig: {
      stateKey: 'igVideoFile',
      inputId: 'nrwVideoIgCtaInput',
      pickId: 'nrwVideoIgCtaPick',
      labelId: 'nrwVideoIgCtaLabel',
      clearId: 'nrwVideoIgCtaClear',
      targetId: 'nrwVideoIgCtaTarget',
    },
    other: {
      stateKey: 'otherVideoFile',
      inputId: 'nrwVideoOtherCtaInput',
      pickId: 'nrwVideoOtherCtaPick',
      labelId: 'nrwVideoOtherCtaLabel',
      clearId: 'nrwVideoOtherCtaClear',
      targetId: 'nrwVideoOtherCtaTarget',
    },
  };

  function updateVideoCtaSlot(kind, file) {
    const cfg = VIDEO_CTA_SLOTS[kind];
    if (!cfg) return;
    formState[cfg.stateKey] = file || null;
    const input = byId(cfg.inputId);
    const pick = byId(cfg.pickId);
    const label = byId(cfg.labelId);
    const clearBtn = byId(cfg.clearId);
    if (!file && input) input.value = '';
    if (pick) {
      pick.classList.toggle('has-file', Boolean(file));
      if (file) pick.title = file.name;
      else pick.removeAttribute('title');
    }
    if (label) label.textContent = file ? file.name : 'Выбрать видео';
    if (clearBtn) clearBtn.hidden = !file;
  }

  function bindVideoCtaSlot(kind) {
    const cfg = VIDEO_CTA_SLOTS[kind];
    if (!cfg) return;
    const input = byId(cfg.inputId);
    const clearBtn = byId(cfg.clearId);
    if (input) {
      input.onchange = () => {
        const file = input.files?.[0] || null;
        if (file && file.size > MAX_VIDEO_BYTES) {
          input.value = '';
          setStatus('Видеофайл должен быть до 500 МБ');
          return;
        }
        setStatus('');
        updateVideoCtaSlot(kind, file);
      };
    }
    if (clearBtn) {
      clearBtn.onclick = () => updateVideoCtaSlot(kind, null);
    }
  }

  function setMainVideoFile(file) {
    if (!file) {
      if (mainVideoObjectUrl) {
        URL.revokeObjectURL(mainVideoObjectUrl);
        mainVideoObjectUrl = '';
      }
      formState.mainVideoFile = null;
      mainVideoMeta = { width: 1080, height: 1920, duration: 0 };
      if (byId('nrwMainVideoInput')) byId('nrwMainVideoInput').value = '';
      if (byId('nrwMainVideoLabel')) byId('nrwMainVideoLabel').textContent = 'Основное видео со звуком речи';
      if (byId('nrwMainVideoMeta')) byId('nrwMainVideoMeta').textContent = 'MP4, MOV, M4V, WEBM · до 500 МБ · звук будет извлечён автоматически';
      cropWidget?.setVideoSource('', mainVideoMeta);
      return;
    }
    if (file.size > MAX_VIDEO_BYTES) {
      setStatus('Видеофайл должен быть до 500 МБ');
      return;
    }
    if (mainVideoObjectUrl) URL.revokeObjectURL(mainVideoObjectUrl);
    mainVideoObjectUrl = URL.createObjectURL(file);
    formState.mainVideoFile = file;
    mainVideoMeta = { width: 1080, height: 1920, duration: 0 };
    if (byId('nrwMainVideoLabel')) byId('nrwMainVideoLabel').textContent = file.name;
    const sizeMb = (file.size / (1024 * 1024)).toFixed(1);
    if (byId('nrwMainVideoMeta')) byId('nrwMainVideoMeta').textContent = `${sizeMb} МБ · определяем параметры видео…`;
    setStatus('');

    const probe = document.createElement('video');
    probe.preload = 'metadata';
    probe.src = mainVideoObjectUrl;
    probe.onloadedmetadata = () => {
      mainVideoMeta = {
        width: probe.videoWidth || 1080,
        height: probe.videoHeight || 1920,
        duration: probe.duration || 0,
      };
      const m = Math.floor(mainVideoMeta.duration / 60);
      const s = Math.floor(mainVideoMeta.duration % 60);
      if (byId('nrwMainVideoMeta')) {
        byId('nrwMainVideoMeta').textContent = `${mainVideoMeta.width}×${mainVideoMeta.height} · ${m}:${String(s).padStart(2, '0')} · ${sizeMb} МБ · готово к кадрированию`;
      }
      cropWidget?.setVideoSource(mainVideoObjectUrl, mainVideoMeta);
    };
    probe.onerror = () => {
      if (byId('nrwMainVideoMeta')) byId('nrwMainVideoMeta').textContent = `${sizeMb} МБ · формат проверится на сервере при загрузке`;
    };
  }

  function bindVideoDropzone() {
    const zone = byId('nrwVideoDropzone');
    const input = byId('nrwMainVideoInput');
    if (!zone || !input) return;
    input.onchange = () => { if (input.files?.[0]) setMainVideoFile(input.files[0]); };
    zone.ondragover = e => { e.preventDefault(); zone.classList.add('dragover'); };
    zone.ondragleave = () => zone.classList.remove('dragover');
    zone.ondrop = e => {
      e.preventDefault();
      zone.classList.remove('dragover');
      if (e.dataTransfer?.files?.[0]) setMainVideoFile(e.dataTransfer.files[0]);
    };
  }

  async function openModal() {
    const modal = byId('newReelModal');
    if (!modal) return;
    createdResult = null;
    slugEdited = false;
    savedCharVoiceMode = 'text';
    formState.sourceMode = 'character';
    formState.voiceMode = 'text';
    formState.mainFile = null;
    cropSceneKind = 'content';
    formState.speakerCrop = { zoom: 1.0, pos_x: 50, pos_y: 22 };
    setMainVideoFile(null);
    byId('nrwVoiceProvider').replaceChildren();
    byId('nrwTitle').value = '';
    byId('nrwSlug').value = '';
    byId('nrwScript').value = '';
    if (byId('nrwVideoScript')) byId('nrwVideoScript').value = '';
    if (byId('nrwDescIg')) byId('nrwDescIg').value = '';
    if (byId('nrwDescOther')) byId('nrwDescOther').value = '';
    byId('nrwMainAudioInput').value = '';
    byId('nrwMainAudioLabel').textContent = 'Основная озвучка';
    Object.keys(CTA_SLOTS).forEach(kind => {
      updateCtaSlot(kind, null);
      const targetEl = byId(CTA_SLOTS[kind].targetId);
      if (targetEl) targetEl.value = '';
      const textEl = byId(CTA_SLOTS[kind].textId);
      if (textEl) textEl.value = '';
    });
    Object.keys(VIDEO_CTA_SLOTS).forEach(kind => {
      updateVideoCtaSlot(kind, null);
      const targetEl = byId(VIDEO_CTA_SLOTS[kind].targetId);
      if (targetEl) targetEl.value = '';
    });
    if (byId('nrwVideoCtaDetails')) byId('nrwVideoCtaDetails').open = false;
    const igOnlyCheck = byId('nrwIgOnlyCheck');
    if (igOnlyCheck) igOnlyCheck.checked = false;
    ctaDetailsUserToggled = false;
    const presetDetails = byId('nrwPresetDetails');
    if (presetDetails) {
      presetDetails.open = false;
      presetDetails.hidden = !STYLE_PRESETS_ENABLED;
    }
    const ctaDetails = byId('nrwCtaDetails');
    if (ctaDetails) ctaDetails.open = true;
    const extraDetails = byId('nrwExtraDetails');
    if (extraDetails) extraDetails.open = false;
    templateTouched = false;
    bgModeTouched = false;
    gifStyleTouched = false;
    stopMusicPreview();
    setMusicStatus('');
    setStatus('');
    updateScriptEstimate();
    syncSourceModeUi();
    syncVoiceMode();
    setStep('format', { focus: false });
    modal.hidden = false;

    try {
      const [tokensRes, adminRes, gifStylesRes, presetsRes] = await Promise.all([
        request('/api/tokens'),
        request('/api/admin'),
        request('/api/gif-styles').catch(() => ({ styles: [] })),
        STYLE_PRESETS_ENABLED ? request('/api/style-presets').catch(() => ({ presets: [] })) : Promise.resolve({ presets: [] }),
      ]);
      tokens = tokensRes;
      admin = adminRes;
      populateVoiceProviders();
      gifStyles = Array.isArray(gifStylesRes?.styles) && gifStylesRes.styles.length
        ? gifStylesRes.styles
        : [...DEFAULT_GIF_STYLES];
      stylePresets = Array.isArray(presetsRes?.presets) ? presetsRes.presets : [];
      formState.stylePreset = STUDIO_PRESET_ID;
      formState.template = tokens.default_template || 'tactile';
      if (tokens.speaker_video_defaults && typeof tokens.speaker_video_defaults === 'object') {
        formState.speakerCrop = {
          zoom: Number(tokens.speaker_video_defaults.zoom || 1.0),
          pos_x: Number(tokens.speaker_video_defaults.pos_x ?? 50),
          pos_y: Number(tokens.speaker_video_defaults.pos_y ?? 22),
        };
      }
      if (tokens.default_speaker_mode === 'real_video') {
        formState.sourceMode = 'video';
        formState.voiceMode = 'video';
      }
      const studioBgs = tokens.animation_preferences?.backgrounds;
      formState.bgMode = (Array.isArray(studioBgs) && studioBgs.length === 1 && ['paper', 'dark', 'red'].includes(studioBgs[0]))
        ? studioBgs[0]
        : 'auto';
      formState.gifCount = admin.production?.gif_count != null
        ? Number(admin.production.gif_count)
        : (admin.production?.gif_percent != null ? Math.round(14 * Number(admin.production.gif_percent) / 100) : 8);

      defaultGifStyle = String(tokens.animation_preferences?.style || 'illustration').trim() || 'illustration';
      defaultGifDirection = String(tokens.animation_preferences?.direction || '').trim();
      formState.gifStyle = defaultGifStyle;
      formState.gifDirection = defaultGifDirection;
      formState.gifStyleMode = defaultGifDirection ? 'custom' : 'preset';

      const prod = admin.production || {};
      musicTracks = Array.isArray(prod.music_tracks) ? prod.music_tracks : [];
      defaultMusicPath = prod.music || '';
      formState.musicTrack = defaultMusicPath || '__none__';

      formState.skinId = admin.characterEnabled === false ? '__none__' : '__default__';
      renderSkins();
      renderPresetCards();
      syncFormatCards();
      syncBgCards();
      syncGifPills();
      renderGifStyles();
      renderMusicTracks();
      syncSourceModeUi();
      syncVoiceMode();
    } catch (err) {
      setStatus(err.message);
    }
  }

  function closeModal() {
    stopMusicPreview();
    cropWidget?.destroy();
    cropWidget = null;
    if (mainVideoObjectUrl) {
      URL.revokeObjectURL(mainVideoObjectUrl);
      mainVideoObjectUrl = '';
    }
    const modal = byId('newReelModal');
    if (modal) modal.hidden = true;
  }

  function bindDropzone() {
    const zone = byId('nrwDropzone');
    const input = byId('nrwMainAudioInput');
    if (!zone || !input) return;
    const setFile = file => {
      if (!file) return;
      if (file.size > 24 * 1024 * 1024) {
        setStatus('Аудиофайл должен быть до 24 МБ');
        return;
      }
      formState.mainFile = file;
      byId('nrwMainAudioLabel').textContent = file.name;
      setStatus('');
    };
    input.onchange = () => setFile(input.files[0]);
    zone.ondragover = e => { e.preventDefault(); zone.classList.add('dragover'); };
    zone.ondragleave = () => zone.classList.remove('dragover');
    zone.ondrop = e => {
      e.preventDefault();
      zone.classList.remove('dragover');
      if (e.dataTransfer?.files?.[0]) setFile(e.dataTransfer.files[0]);
    };
  }

  function validateStep(targetStep) {
    const id = String(targetStep || '');
    if (id === '1') {
      if (!byId('nrwTitle').value.trim()) {
        setStatus('Введите тему или название ролика.');
        byId('nrwTitle').focus();
        return false;
      }
    } else if (id === 'video') {
      if (!formState.mainVideoFile) {
        setStatus('Загрузите видео со звуком речи.');
        return false;
      }
    } else if (id === '4') {
      if (formState.gifStyleMode === 'custom' && !formState.gifDirection.trim()) {
        setStatus('Опишите свой стиль GIF или выберите готовый стиль.');
        const extraDetails = byId('nrwExtraDetails');
        if (extraDetails) extraDetails.open = true;
        byId('nrwCustomGifInput')?.focus();
        return false;
      }
    } else if (id === '5' && formState.sourceMode !== 'video') {
      if (formState.voiceMode === 'audio' && !formState.mainFile) {
        setStatus('Загрузите основной аудиофайл.');
        return false;
      }
      if (formState.voiceMode !== 'audio' && !byId('nrwScript').value.trim()) {
        setStatus('Вставьте текст озвучки.');
        byId('nrwScript').focus();
        return false;
      }
    }
    setStatus('');
    return true;
  }

  function goToStep(targetStep) {
    const target = String(targetStep || '');
    if (target === step) return;
    const flow = getFlow();
    const curIdx = flow.indexOf(step);
    const tgtIdx = flow.indexOf(target);
    if (tgtIdx < 0) return;
    if (tgtIdx < curIdx) {
      setStatus('');
      setStep(target);
      return;
    }
    for (let i = curIdx; i < tgtIdx; i += 1) {
      const s = flow[i];
      if (!validateStep(s)) {
        if (s !== step) setStep(s, { focus: false });
        validateStep(s);
        return;
      }
    }
    setStep(target);
  }

  function nextFromCurrentStep() {
    if (!validateStep(step)) return;
    const flow = getFlow();
    const idx = flow.indexOf(step);
    if (idx >= 0 && idx < flow.length - 1) setStep(flow[idx + 1]);
  }

  async function submitCreate() {
    const flow = getFlow();
    const checkList = formState.sourceMode === 'video' ? ['1', 'video', '4'] : ['1', '4', '5'];
    for (const reqStep of checkList) {
      if (!validateStep(reqStep)) {
        setStep(reqStep);
        return;
      }
    }
    stopMusicPreview();
    cropWidget?.pause();

    const createBtn = byId('nrwCreateBtn');
    const skipBtn = byId('nrwSkipDescBtn');
    const backBtn = byId('nrwBackBtn');
    createBtn.disabled = true;
    skipBtn.disabled = true;
    backBtn.disabled = true;
    setStatus(
      formState.sourceMode === 'video'
        ? 'Загружаем видео и извлекаем звук…'
        : (formState.voiceMode === 'audio' ? 'Загружаем аудио…' : 'Создаём ролик…'),
      true,
    );

    try {
      const isVideoMode = formState.sourceMode === 'video';
      const payload = {
        title: byId('nrwTitle').value.trim(),
        slug: byId('nrwSlug').value.trim(),
        stylePreset: formState.stylePreset,
        template: formState.template,
        backgroundMode: formState.bgMode,
        skinId: isVideoMode ? '__none__' : formState.skinId,
        gifCount: formState.gifCount,
        gifStyle: formState.gifStyle,
        gifStyleMode: formState.gifStyleMode,
        gifDirection: formState.gifStyleMode === 'custom' ? formState.gifDirection.trim() : '',
        musicMode: !formState.musicTrack || formState.musicTrack === '__none__' ? 'none' : 'track',
        musicTrack: formState.musicTrack || '__none__',
        voiceMode: isVideoMode ? 'video' : formState.voiceMode,
        script: isVideoMode ? (byId('nrwVideoScript')?.value.trim() || '') : byId('nrwScript').value.trim(),
        descInstagram: byId('nrwDescIg')?.value.trim() || '',
        descOther: byId('nrwDescOther')?.value.trim() || '',
      };

      if (isVideoMode) {
        payload.speakerCrop = cropWidget ? cropWidget.getCrop() : formState.speakerCrop;
        const igTarget = byId('nrwVideoIgCtaTarget')?.value.trim() || '';
        const otherTarget = byId('nrwVideoOtherCtaTarget')?.value.trim() || '';
        if (igTarget) payload.igCtaTarget = igTarget;
        if (otherTarget) payload.otherCtaTarget = otherTarget;
      } else {
        const voiceProvider = byId('nrwVoiceProvider').value;
        if (formState.voiceMode === 'text' && voiceProvider) payload.voiceProvider = voiceProvider;
        const igOnly = formState.voiceMode !== 'audio' && Boolean(byId('nrwIgOnlyCheck')?.checked);
        const igCtaText = byId('nrwIgCtaText')?.value.trim() || '';
        const otherCtaText = igOnly ? '' : (byId('nrwOtherCtaText')?.value.trim() || '');
        const igCtaTarget = byId('nrwIgCtaTarget')?.value.trim() || '';
        const otherCtaTarget = igOnly ? '' : (byId('nrwOtherCtaTarget')?.value.trim() || '');
        if (igCtaText) payload.igCtaText = igCtaText;
        if (otherCtaText) payload.otherCtaText = otherCtaText;
        if (igCtaTarget) payload.igCtaTarget = igCtaTarget;
        if (otherCtaTarget) payload.otherCtaTarget = otherCtaTarget;
        if (igOnly) payload.igOnly = true;
      }

      let bodyPayload = payload;
      if (isVideoMode) {
        ensureVideoLimit(formState.mainVideoFile);
        ensureVideoLimit(formState.igVideoFile);
        ensureVideoLimit(formState.otherVideoFile);
        const fd = new FormData();
        fd.append('meta', JSON.stringify(payload));
        fd.append('mainVideo', formState.mainVideoFile, formState.mainVideoFile.name || 'speaker_main.mp4');
        if (formState.igVideoFile) fd.append('igCtaVideo', formState.igVideoFile, formState.igVideoFile.name || 'speaker_cta_ig.mp4');
        if (formState.otherVideoFile) fd.append('otherCtaVideo', formState.otherVideoFile, formState.otherVideoFile.name || 'speaker_cta_other.mp4');
        bodyPayload = fd;
      } else if (formState.voiceMode === 'audio') {
        ensureAudioLimit(formState.mainFile);
        ensureAudioLimit(formState.igFile);
        ensureAudioLimit(formState.otherFile);

        const fd = new FormData();
        fd.append('meta', JSON.stringify(payload));
        fd.append('mainAudio', formState.mainFile, formState.mainFile.name || 'main');
        if (formState.igFile) fd.append('igCtaAudio', formState.igFile, formState.igFile.name || 'ig');
        if (formState.otherFile) fd.append('otherCtaAudio', formState.otherFile, formState.otherFile.name || 'other');
        bodyPayload = fd;
      }
      const res = await request('/api/intake/wizard', bodyPayload);
      setStatus('');
      renderCreatedResult(res);
      window.flowOnReelCreated?.(res.slug);
    } catch (err) {
      setStatus(err.message);
    } finally {
      createBtn.disabled = false;
      skipBtn.disabled = false;
      backBtn.disabled = false;
    }
  }

  function init() {
    const modal = byId('newReelModal');
    if (!modal) return;

    byId('openNewReelBtn')?.addEventListener('click', openModal);
    byId('welcomeNewReelBtn')?.addEventListener('click', openModal);
    byId('nrwCloseBtn')?.addEventListener('click', closeModal);
    modal.addEventListener('click', e => { if (e.target === modal) closeModal(); });
    window.addEventListener('keydown', e => {
      if (e.key === 'Escape' && !modal.hidden) closeModal();
    });

    modal.addEventListener('keydown', e => {
      if (e.key !== 'Enter') return;
      const target = e.target;
      if (!target || target.tagName !== 'INPUT' || target.type === 'file') return;
      const flow = getFlow();
      const idx = flow.indexOf(step);
      if (idx >= 0 && idx < flow.length - 1) {
        e.preventDefault();
        nextFromCurrentStep();
      }
    });

    byId('nrwStepsNav')?.addEventListener('click', e => {
      const tab = e.target.closest('[data-step]');
      if (!tab) return;
      goToStep(tab.dataset.step);
    });

    byId('nrwSourceModeCards')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-smode]');
      if (!btn) return;
      const mode = btn.dataset.smode === 'video' ? 'video' : 'character';
      if (formState.sourceMode === mode) return;
      if (formState.sourceMode === 'character' && formState.voiceMode !== 'video') {
        savedCharVoiceMode = formState.voiceMode;
      }
      formState.sourceMode = mode;
      formState.voiceMode = mode === 'video' ? 'video' : savedCharVoiceMode;
      setStatus('');
      syncSourceModeUi();
    });

    byId('nrwSourceModeCards')?.addEventListener('dblclick', e => {
      if (step !== 'format') return;
      if (e.target.closest('[data-smode]')) nextFromCurrentStep();
    });

    byId('nrwCropSceneBtns')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-crop-scene]');
      if (!btn) return;
      cropSceneKind = btn.dataset.cropScene === 'cta' ? 'cta' : 'content';
      byId('nrwCropSceneBtns')?.querySelectorAll('[data-crop-scene]').forEach(el => {
        el.classList.toggle('active', el.dataset.cropScene === cropSceneKind);
      });
      cropWidget?.setSceneKind(cropSceneKind);
    });

    document.querySelectorAll('#newReelModal [data-crop-py]').forEach(btn => {
      btn.addEventListener('click', () => {
        cropWidget?.setCrop({ pos_y: Number(btn.dataset.cropPy) }, true);
      });
    });

    byId('nrwCropResetBtn')?.addEventListener('click', () => {
      cropWidget?.setCrop({ zoom: 1.0, pos_x: 50, pos_y: 22 }, true);
    });

    byId('nrwTitle').oninput = e => {
      if (!slugEdited) byId('nrwSlug').value = transliterate(e.target.value);
      if (e.target.value.trim()) setStatus('');
    };
    byId('nrwSlug').oninput = e => {
      slugEdited = Boolean(e.target.value.trim());
    };

    byId('nrwFormatCards')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-fmt]');
      if (!btn) return;
      templateTouched = true;
      formState.template = btn.dataset.fmt === 'explainer' ? 'explainer' : 'tactile';
      syncFormatCards();
    });

    byId('nrwBgGrid')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-bgmode]');
      if (!btn) return;
      const mode = btn.dataset.bgmode;
      if (['auto', 'paper', 'dark', 'red'].includes(mode)) {
        bgModeTouched = true;
        formState.bgMode = mode;
        syncBgCards();
      }
    });

    byId('nrwGifPills')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-gif]');
      if (!btn) return;
      formState.gifCount = Number(btn.dataset.gif);
      syncGifPills();
    });

    byId('nrwGifRange')?.addEventListener('input', e => {
      const raw = Number(e.target.value);
      if (!Number.isFinite(raw)) return;
      formState.gifCount = Math.max(0, Math.min(14, Math.round(raw)));
      syncGifPills();
    });

    byId('nrwGifCustomInput')?.addEventListener('input', e => {
      const raw = Number(e.target.value);
      if (!Number.isFinite(raw)) return;
      formState.gifCount = Math.max(0, Math.min(14, Math.round(raw)));
      syncGifPills();
    });

    byId('nrwCustomGifToggle')?.addEventListener('click', () => {
      gifStyleTouched = true;
      formState.gifStyleMode = formState.gifStyleMode === 'custom' ? 'preset' : 'custom';
      setStatus('');
      renderGifStyles();
      if (formState.gifStyleMode === 'custom') {
        setTimeout(() => byId('nrwCustomGifInput')?.focus(), 30);
      }
    });

    byId('nrwCustomGifInput')?.addEventListener('input', e => {
      gifStyleTouched = true;
      formState.gifDirection = e.target.value;
      if (formState.gifDirection.trim()) setStatus('');
      updateExtraSummary();
    });

    byId('nrwMusicUploadInput')?.addEventListener('change', async e => {
      const files = e.target.files;
      if (!files || !files.length) return;
      await uploadMusicFiles(files);
      e.target.value = '';
    });

    byId('nrwVoiceTabs')?.addEventListener('click', e => {
      const btn = e.target.closest('[data-vmode]');
      if (!btn) return;
      formState.voiceMode = btn.dataset.vmode;
      savedCharVoiceMode = formState.voiceMode;
      setStatus('');
      syncVoiceMode();
    });

    byId('nrwScript').oninput = () => {
      updateScriptEstimate();
      if (byId('nrwScript').value.trim()) setStatus('');
    };
    Object.keys(CTA_SLOTS).forEach(bindCtaSlot);
    Object.keys(VIDEO_CTA_SLOTS).forEach(bindVideoCtaSlot);
    byId('nrwIgOnlyCheck')?.addEventListener('change', syncIgOnlyState);
    byId('nrwCtaDetails')?.querySelector('summary')?.addEventListener('click', () => {
      ctaDetailsUserToggled = true;
    });
    byId('nrwCopyIgToOtherBtn')?.addEventListener('click', () => {
      const igVal = byId('nrwDescIg')?.value || '';
      if (byId('nrwDescOther')) byId('nrwDescOther').value = igVal;
    });

    bindDropzone();
    bindVideoDropzone();

    byId('nrwNextBtn').onclick = nextFromCurrentStep;
    byId('nrwBackBtn').onclick = () => {
      const flow = getFlow();
      const idx = flow.indexOf(step);
      if (idx > 0) {
        setStatus('');
        setStep(flow[idx - 1]);
      }
    };
    byId('nrwSkipDescBtn').onclick = submitCreate;
    byId('nrwCreateBtn').onclick = submitCreate;

    byId('nrwCopyPromptBtn').onclick = async () => {
      const btn = byId('nrwCopyPromptBtn');
      const status = byId('nrwResultStatus');
      const text = byId('nrwPromptOutput').value;
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = 'Скопировано';
        status.textContent = 'Вставьте промпт в чат с агентом.';
        setTimeout(() => { btn.textContent = 'Скопировать промпт'; }, 1800);
      } catch {
        byId('nrwPromptOutput').select();
        status.textContent = 'Выделите и скопируйте текст.';
      }
    };

    byId('nrwAutoVoiceBtn').onclick = async () => {
      if (!createdResult) return;
      const btn = byId('nrwAutoVoiceBtn');
      const status = byId('nrwResultStatus');
      btn.disabled = true;
      status.textContent = 'Запускаем озвучку…';
      try {
        await request('/api/batch', { slugs: [createdResult.slug], action: 'voice' });
        closeModal();
        window.flowOnReelCreated?.(createdResult.slug);
      } catch (err) {
        status.textContent = err.message;
        btn.disabled = false;
      }
    };

    const autoMaterialsBtn = byId('nrwAutoMaterialsBtn');
    if (autoMaterialsBtn) {
      autoMaterialsBtn.onclick = async () => {
        if (!createdResult) return;
        const status = byId('nrwResultStatus');
        autoMaterialsBtn.disabled = true;
        status.textContent = 'Запускаем разметку речи и сцен…';
        try {
          await request('/api/batch', { slugs: [createdResult.slug], action: 'materials' });
          closeModal();
          window.flowOnReelCreated?.(createdResult.slug);
        } catch (err) {
          status.textContent = err.message;
          autoMaterialsBtn.disabled = false;
        }
      };
    }

    byId('nrwOpenReelBtn').onclick = () => {
      if (createdResult) window.flowOnReelCreated?.(createdResult.slug);
      closeModal();
    };

    if (shouldOpenOnLoad) {
      const cleanUrl = new URL(location.href);
      if (cleanUrl.searchParams.has('new')) {
        cleanUrl.searchParams.delete('new');
        history.replaceState({}, '', cleanUrl);
      }
      openModal();
    }
  }

  document.addEventListener('DOMContentLoaded', init);
})();
