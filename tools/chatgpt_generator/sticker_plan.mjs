import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '../..');
const DESIGN_SYSTEM_PATH = path.join(ROOT_DIR, 'design-system.json');

const words = (text) => text.normalize('NFKC').match(/[\p{L}\p{N}]+(?:[-‐‑][\p{L}\p{N}]+)*/gu) ?? [];
const normalize = (text) => (text.normalize('NFKC').toLocaleLowerCase('ru').replaceAll('ё', 'е')
  .match(/[\p{L}\p{N}]+/gu) ?? []).join(' ');

const hasOverlapMeaning = (a, b) => {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.includes(b) || b.includes(a))) return true;
  const wa = new Set(a.split(' ').filter(w => w.length >= 4));
  const wb = new Set(b.split(' ').filter(w => w.length >= 4));
  if (!wa.size || !wb.size) return false;
  let shared = 0;
  for (const w of wa) if (wb.has(w)) shared++;
  return shared > 0 && shared >= Math.min(wa.size, wb.size);
};

export function loadDesignProfile(buildDir) {
  const local = buildDir && [buildDir, path.join(buildDir, 'build')]
    .map(dir => path.join(dir, 'release-style.json')).find(file => fs.existsSync(file));
  const source = local || DESIGN_SYSTEM_PATH;
  if (!fs.existsSync(source)) return null;
  const ds = JSON.parse(fs.readFileSync(source, 'utf8'));
  const activeKey = String(ds.active_theme || 'red');
  const preset = ds.palettes?.[activeKey] || ds.palettes?.red || {
    name: 'Фирменный красный',
    accent: activeKey.startsWith('#') ? activeKey : '#FD3820',
    dark: '#C92A14',
  };
  const custom = /^#[a-f0-9]{6}$/i.test(activeKey);
  const dark = custom ? '#' + activeKey.slice(1).match(/../g).map(x => Math.round(parseInt(x, 16) * .78).toString(16).padStart(2, '0')).join('') : preset.dark;
  return { ds, activeKey, preset: custom ? {name:'Пользовательский', accent:activeKey, dark} : preset, profile: ds.gif_prompt_profile || {} };
}

const VALID_HEX = /^#[0-9a-f]{6}$/i;
const MAX_EXTRA_ACCENTS = 4;

function pickHex(...vals) {
  return vals.find(v => VALID_HEX.test(String(v || '').trim()))?.trim().toUpperCase() || '';
}

function parseHexRgb(hex) {
  const norm = pickHex(hex);
  if (!norm) return null;
  return [
    parseInt(norm.slice(1, 3), 16),
    parseInt(norm.slice(3, 5), 16),
    parseInt(norm.slice(5, 7), 16),
  ];
}

function isChromaticHex(hex) {
  const rgb = parseHexRgb(hex);
  if (!rgb) return false;
  return Math.max(...rgb) - Math.min(...rgb) >= 24;
}

function resolveColorToken(val, accentHex, highlightHex) {
  const raw = String(val || '').trim();
  if (!raw) return '';
  if (raw === 'accent') return accentHex;
  if (raw === 'yellow') return highlightHex;
  return pickHex(raw);
}

function applyPaletteTokens(tpl, tokens) {
  const highlightList = tokens.extraAccents?.length
    ? tokens.extraAccents.join(', ')
    : (tokens.highlight || tokens.accent);
  let out = String(tpl || '')
    .replaceAll('{card}', tokens.card)
    .replaceAll('{bg}', tokens.bg)
    .replaceAll('{ink}', tokens.ink)
    .replaceAll('{accent}', tokens.accent)
    .replaceAll('{accent_dark}', tokens.accentDark)
    .replaceAll('{dark}', tokens.accentDark)
    .replaceAll('{accent_name}', tokens.accentName || '');
  if ((tokens.extraAccents?.length || 0) > 1) {
    out = out.replace(/,\s*and\s*\{highlight\}/gi, `, ${highlightList}`);
  }
  return out.replaceAll('{highlight}', highlightList);
}

export function resolveGifThemePalette(design, cardBg = 'white') {
  const ds = design?.ds || {};
  const preset = design?.preset || {};
  const bgs = ds.backgrounds || {};
  const paper = bgs.paper || {};
  const darkBg = bgs.dark || {};
  const alertBg = bgs.alert || {};
  const accent = pickHex(preset.accent, paper.highlight, '#FD3820');
  const accentDark = pickHex(preset.dark, accent);
  const mediaFill = pickHex(ds.card_defaults?.media_fill);
  const bgKey = String(cardBg || 'white').toLowerCase();

  let bg;
  let card;
  let ink;
  let modeHighlight = '';

  if (VALID_HEX.test(bgKey)) {
    bg = bgKey.toUpperCase();
    card = bg;
    ink = pickHex(paper.ink, '#111116');
    modeHighlight = pickHex(paper.highlight);
  } else if (bgKey === 'dark') {
    bg = pickHex(darkBg.bg, '#121216');
    card = pickHex(darkBg.card, bg, '#18181B');
    ink = pickHex(darkBg.card_ink, darkBg.ink, '#FAF6F2');
    modeHighlight = pickHex(darkBg.highlight, ds.caption_style?.dark_keyword_color);
  } else if (bgKey === 'red' || bgKey === 'alert') {
    bg = pickHex(alertBg.bg, accent);
    card = pickHex(alertBg.card, bg);
    const sameAsAlertBg = card === bg;
    ink = sameAsAlertBg ? pickHex(alertBg.ink, '#FFFFFF') : pickHex(alertBg.card_ink, paper.ink, '#111116');
    modeHighlight = pickHex(alertBg.highlight);
  } else {
    bg = pickHex(paper.bg, '#F4F2EE');
    card = pickHex(mediaFill, paper.card, '#FFFFFF');
    ink = pickHex(paper.card_ink, paper.ink, '#111116');
    modeHighlight = pickHex(paper.highlight);
  }

  const globalDarkHighlight = pickHex(darkBg.highlight, ds.caption_style?.dark_keyword_color);
  const globalHighlight = globalDarkHighlight || pickHex(ds.arrow_defaults?.colors?.yellow);
  const blocked = new Set([card, ink, accent, accentDark].filter(Boolean));
  const extraAccents = [];
  const pushExtra = (rawVal, { requireChromatic = true } = {}) => {
    if (extraAccents.length >= MAX_EXTRA_ACCENTS) return;
    const hex = pickHex(rawVal);
    if (!hex || blocked.has(hex) || extraAccents.includes(hex)) return;
    if (requireChromatic && !isChromaticHex(hex)) return;
    extraAccents.push(hex);
  };

  if (ds.accent_gradient && typeof ds.accent_gradient === 'object' && ds.accent_gradient.enabled) {
    pushExtra(ds.accent_gradient.color2, { requireChromatic: false });
  }
  pushExtra(modeHighlight, { requireChromatic: bgKey === 'red' || bgKey === 'alert' });
  pushExtra(globalHighlight, { requireChromatic: true });
  pushExtra(ds.caption_style?.dark_keyword_color, { requireChromatic: true });
  pushExtra(paper.highlight, { requireChromatic: true });
  pushExtra(alertBg.highlight, { requireChromatic: true });

  const screenOrder = bgKey === 'dark' ? ['dark', 'paper'] : ['paper', 'dark'];
  for (const mode of screenOrder) {
    const bucket = bgs[mode] || {};
    pushExtra(bucket.accent_card, { requireChromatic: true });
    pushExtra(bucket.accent_card_grad_to, { requireChromatic: true });
    pushExtra(bucket.card_grad_to, { requireChromatic: true });
  }

  const cardDef = ds.card_defaults || {};
  pushExtra(cardDef.badge_fill, { requireChromatic: true });
  pushExtra(resolveColorToken(ds.arrow_defaults?.color, accent, globalHighlight), { requireChromatic: true });
  pushExtra(resolveColorToken(cardDef.stamp_color, accent, globalHighlight), { requireChromatic: true });
  pushExtra(resolveColorToken(cardDef.kpi_color, accent, globalHighlight), { requireChromatic: true });
  pushExtra(ds.lettering_defaults?.color, { requireChromatic: true });
  pushExtra(cardDef.badge_ink, { requireChromatic: true });
  pushExtra(cardDef.shadow_glow_color, { requireChromatic: true });
  pushExtra(ds.background_style?.outro_glow_color, { requireChromatic: true });
  pushExtra(ds.background_style?.white_glow_color, { requireChromatic: true });
  pushExtra(ds.cta?.badge_bg, { requireChromatic: true });
  pushExtra(ds.cta?.button_bg, { requireChromatic: true });
  pushExtra(ds.cta?.done_bg, { requireChromatic: true });

  const highlight = extraAccents[0] || pickHex(modeHighlight, globalHighlight, accent);
  const accents = [accent, accentDark, ...extraAccents]
    .filter((c, i, arr) => c && c !== card && c !== ink && arr.indexOf(c) === i);

  return {
    bg,
    card,
    ink,
    accent,
    accentDark,
    accentName: preset.name || '',
    highlight,
    extraAccents,
    accents,
    paperBg: pickHex(paper.bg, '#F4F2EE'),
    paperInk: pickHex(paper.ink, '#111116'),
    darkCard: pickHex(darkBg.card, darkBg.bg, '#18181B'),
  };
}

function formatPaletteColors(tokens) {
  const source = Array.isArray(tokens.accents) && tokens.accents.length
    ? tokens.accents
    : [tokens.accent, tokens.accentDark, tokens.highlight, ...(tokens.extraAccents || [])];
  const seen = new Set();
  const list = [];
  for (const c of source) {
    if (c && c !== tokens.card && c !== tokens.ink && !seen.has(c)) {
      seen.add(c);
      list.push(c);
    }
  }
  return list.length ? list.join(', ') : tokens.accent;
}

function compactArtStyle(template, tokens) {
  let line = applyPaletteTokens(template, tokens)
    .replace(/\s*isolated on a (?:deep )?solid uniform #[0-9A-Fa-f]{6}(?: dark)? background\s*:?/gi, ':')
    .replace(/\s*framed cleanly inside a solid uniform #[0-9A-Fa-f]{6} background\s*:?/gi, ':')
    .replace(/\s*on a solid uniform #[0-9A-Fa-f]{6} background\s*:?/gi, ':')
    .replace(/\s*Centered clean composition filling \d+-\d+% of the frame with NO cluttered room scenery\.?/gi, '')
    .replace(/\s*Clean silhouette, no edges touching borders\.?/gi, '')
    .replace(/\s*:\s*/g, ': ')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const used = new Set();
  line = line.replace(/#[0-9A-Fa-f]{6}/g, (hex) => {
    const up = hex.toUpperCase();
    if (used.has(up)) return '__DUP_HEX__';
    used.add(up);
    return up;
  });
  line = line
    .replace(/(?:,\s*and\s+|\s+and\s+|,\s*)__DUP_HEX__/gi, '')
    .replace(/__DUP_HEX__\s*(?:,\s*|and\s+)/gi, '')
    .replace(/__DUP_HEX__/g, '')
    .replace(/\s+,/g, ',')
    .replace(/,\s*\./g, '.')
    .replace(/\s{2,}/g, ' ')
    .replace(/[:\s.]+$/, '');
  return line;
}

const LOOP_ARCHETYPES = {
  ping_pong: {
    composition: 'centered bold composition with clean outer margins',
    loop: 'Seamless action loop: distinct starting pose, crisp peak action with comic impact lines or squash-and-stretch, brief hold on the result, and smooth return to frame 1; fixed camera.',
  },
  conveyor: {
    composition: 'directional conveyor composition filling the width inside clean outer margins',
    loop: 'Continuous endless flow loop (NO backward reverse): elements enter smoothly from one side, transform cleanly in the center, and exit the opposite edge as the next cycle begins.',
  },
  split: {
    composition: 'bold 50/50 split-screen comparative composition inside clean outer margins',
    loop: 'Contrast transformation loop: one side holds the chaotic problem state while the opposite side reveals the clean active solution (or an animated wipe reveals the result across the frame).',
  },
  closeup: {
    composition: 'dynamic macro close-up framing focused tightly on hands or the main interactive detail',
    loop: 'Crisp tactile close-up loop: energetic micro-action with impact accents and subtle punch-in emphasis while outer edges stay clean.',
  },
  xray: {
    composition: 'cutaway X-ray cross-section composition revealing the inner mechanism cleanly',
    loop: 'Internal flow loop: outer shell stays steady while gears, signal pulses, and data packets circulate continuously inside.',
  },
  kinetic_type: {
    composition: 'bold typographic poster composition where the lettering itself is the physical centerpiece',
    loop: 'Kinetic typography loop: physical stamp impact, mechanical flip-counter, or squash-and-stretch lettering action on a static flat background.',
  },
  morph: {
    composition: 'clean central transformation stage with generous breathing room around the silhouette',
    loop: 'Fluid metamorphosis loop: the starting shape compresses with squash-and-stretch and unfolds seamlessly into the resulting form, then resets cleanly.',
  },
};

const LOOP_ALIASES = {
  wipe: 'split',
  macro: 'closeup',
  cutaway: 'xray',
  type: 'kinetic_type',
};

export function resolveLoopArchetype(rawMode, rawPrompt = '') {
  const key = String(rawMode || '').trim().toLowerCase();
  const normalized = LOOP_ALIASES[key] || key;
  if (normalized && LOOP_ARCHETYPES[normalized]) return normalized;
  const p = String(rawPrompt || '');
  if (/\bsplit[- ]?screen\b|\b50\/50\b|\bwipe\b|шторк|раздел[её]нн/i.test(p)) return 'split';
  if (/\bconveyor\b|конвейер|enter.*from.*left.*exit.*right|бесконечн.*поток/i.test(p)) return 'conveyor';
  if (/\bx-?ray\b|\bcutaway\b|в разрезе|рентген/i.test(p)) return 'xray';
  if (/\bmacro\b|\bclose-?up\b|макро|крупным планом/i.test(p)) return 'closeup';
  if (/\bmorph\b|превращ|перетекает/i.test(p)) return 'morph';
  return 'ping_pong';
}

export function composeStickerPrompt(basePrompt, text, design = loadDesignProfile(), opts = {}) {
  const cleanPrompt = String(basePrompt || '').trim().replace(/\.+$/, '');
  const cleanText = String(text || '').trim();
  const aspect = opts.aspect || 'square';
  const cardBg = opts.cardBg || 'white';
  const style = opts.style || 'illustration';
  const mediaType = opts.mediaType === 'image' ? 'image' : 'gif';
  const isImage = mediaType === 'image';
  const loopMode = resolveLoopArchetype(opts.loopMode, cleanPrompt);
  const loopMeta = LOOP_ARCHETYPES[loopMode] || LOOP_ARCHETYPES.ping_pong;

  if (!design) {
    const inst = cleanText
      ? `Render ONLY this exact Russian Cyrillic uppercase text: ${JSON.stringify(cleanText.toUpperCase())}.`
      : 'No text, letters, or numbers.';
    return isImage
      ? `Static single-frame image (PNG).\nSubject: ${cleanPrompt}.\n${inst}`
      : `Animated looping GIF sticker (9 FPS).\nSubject & Motion: ${cleanPrompt}. ${loopMeta.loop}\n${inst}`;
  }

  const { profile } = design;
  const preferences = design.ds?.animation_preferences || {};
  const direction = typeof preferences?.direction === 'string' ? preferences.direction.trim() : '';
  const imageDirection = typeof preferences?.image_direction === 'string' ? preferences.image_direction.trim() : '';
  const catalogPath = path.join(ROOT_DIR, 'tools/style_editor/gif_presets.json');
  const catalog = fs.existsSync(catalogPath) ? JSON.parse(fs.readFileSync(catalogPath, 'utf8')).styles || [] : [];
  const preferredStyleId = typeof preferences?.style === 'string' && preferences.style.trim() ? preferences.style.trim() : '';
  const styleMix = preferences?.style_mix === 'strict' ? 'strict' : 'mix';
  const allowed = preferences?.allowed;
  const photoAllowed = !Array.isArray(allowed) || allowed.includes('photo');
  const uiAllowed = !Array.isArray(allowed) || allowed.includes('interfaces');
  const isSpecializedStyle = (style === 'photo' && (photoAllowed || preferredStyleId === 'photo'))
    || (style === 'ui' && (uiAllowed || preferredStyleId === 'ui'));
  const hasExplicitMixOverride = styleMix === 'mix' && Boolean(opts.explicitStyle) && opts.explicitStyle !== preferredStyleId;
  const effectiveDirection = isImage
    ? (imageDirection || (isSpecializedStyle || hasExplicitMixOverride ? '' : direction))
    : (isSpecializedStyle || hasExplicitMixOverride ? '' : direction);
  const targetStyleId = (isSpecializedStyle || hasExplicitMixOverride) ? style : (preferredStyleId || style || 'illustration');
  const chosen = !effectiveDirection ? (catalog.find(item => item.id === targetStyleId) || catalog.find(item => item.id === style)) : null;

  const elements = {
    character: 'characters or people',
    text: 'text or lettering',
    diagrams: 'diagrams or flowcharts',
    charts: 'charts or graphs',
    objects: 'objects or symbols',
    icons: 'icons',
    interfaces: 'software UI elements',
    arrows: 'arrows',
    photo: 'photorealistic photography or real-life camera photos',
  };
  const excludedElements = Array.isArray(allowed)
    ? Object.entries(elements)
        .filter(([id]) => !(id === 'charts' && allowed.includes('diagrams')) && !(id === 'icons' && allowed.includes('objects')))
        .filter(([id]) => !(id === 'photo' && style === 'photo') && !(id === 'interfaces' && style === 'ui'))
        .filter(([id]) => !allowed.includes(id))
        .map(([, label]) => label)
    : [];

  const styleProfiles = profile.style_profiles || {};
  const activeStyle = styleProfiles[targetStyleId] || styleProfiles[style] || styleProfiles.illustration || {};
  const tokens = resolveGifThemePalette(design, cardBg);

  const ratioMap = {
    wide: '16:9 horizontal',
    portrait: '3:4 vertical',
    square: '1:1 square',
  };
  const ratioLabel = ratioMap[aspect] || '1:1 square';

  const rawStyleTemplate = effectiveDirection || chosen?.prompt_template || activeStyle.art_style || profile.art_style || '';
  const artStyleTemplate = isImage
    ? rawStyleTemplate.replace(/motion graphic/gi, 'illustration').replace(/stop-motion collage/gi, 'collage').replace(/\banimated\b/gi, 'static')
    : rawStyleTemplate;
  const artStyleLine = compactArtStyle(artStyleTemplate, tokens);

  const primaryList = [tokens.accent, tokens.accentDark]
    .filter((c, i, arr) => c && c !== tokens.card && c !== tokens.ink && arr.indexOf(c) === i);
  const secondaryList = (tokens.extraAccents || [])
    .filter(c => c && c !== tokens.card && c !== tokens.ink && !primaryList.includes(c));
  const accentDesc = primaryList.length && secondaryList.length
    ? `primary ${primaryList.join(', ')}; secondary accents ${secondaryList.join(', ')}`
    : `accents ${formatPaletteColors(tokens)}`;
  const paletteLine = `Palette: 100% solid flat ${tokens.card} edge-to-edge static background (no vignette, gradients, or borders); ink ${tokens.ink}; ${accentDesc}.`;

  const textAllowed = !Array.isArray(allowed) || allowed.includes('text');
  const textLine = cleanText && textAllowed
    ? `Text: Render ONLY this bold, crisp Russian Cyrillic uppercase text integrated cleanly into the scene: ${JSON.stringify(cleanText.toUpperCase())}. No English, no Latin letters, no typos.`
    : 'Text: No text, no letters, no numbers, no labels anywhere.';

  const rawNegative = effectiveDirection ? '' : applyPaletteTokens(activeStyle.negative_rules ?? profile.negative_rules ?? '', tokens);
  const cleanedNegative = rawNegative.replace(/^FORBIDDEN:\s*/i, '').replace(/\.+$/, '').trim();
  const avoidParts = [cleanedNegative, ...excludedElements].filter(Boolean);
  const avoidLine = avoidParts.length ? `Avoid: ${avoidParts.join(', ')}.` : '';

  if (isImage) {
    return [
      `Static single-frame editorial artwork (PNG, ${ratioLabel}, centered composition with ~10% clean margins, single frame only — NO sprite sheet or animation).`,
      `Subject: ${cleanPrompt}.`,
      artStyleLine ? `Art style: ${artStyleLine}.` : '',
      paletteLine,
      textLine,
      avoidLine,
    ].filter(Boolean).join('\n');
  }

  return [
    `Animated looping GIF sticker (9 FPS, ${ratioLabel}, ${loopMeta.composition}).`,
    `Subject & Motion: ${cleanPrompt}. ${loopMeta.loop}`,
    artStyleLine ? `Art style: ${artStyleLine}.` : '',
    paletteLine,
    textLine,
    avoidLine,
  ].filter(Boolean).join('\n');
}

function resolveSlotAspect(design, screen, index, total) {
  const explicit = screen.cards?.[index]?.aspect;
  if (explicit) return explicit;
  const grids = design?.ds?.bento_grids || {};
  const layoutKey = screen.layout;
  const grid = grids[layoutKey];
  if (grid && Array.isArray(grid.slots) && grid.slots[index]?.aspect) {
    return grid.slots[index].aspect;
  }
  return 'square';
}

export function loadStickerPlan(filename, buildDir = path.dirname(filename)) {
  const plan = JSON.parse(fs.readFileSync(filename, 'utf8'));
  if (!Array.isArray(plan?.screens) || !plan.screens.length) {
    throw new Error('В плане нужен непустой массив screens.');
  }

  const design = loadDesignProfile(buildDir);
  const allowedCounts = new Set(design?.ds?.motion_dynamics?.allowed_card_counts || [1, 2, 3, 4, 6]);
  const errors = [];
  const stickers = new Map();
  let prevLayoutKey = null;
  let sameStreak = 0;

  for (const [screenIndex, screen] of plan.screens.entries()) {
    const location = `Экран ${screenIndex + 1}${screen?.time ? ` (${screen.time})` : ''}`;
    if (!Array.isArray(screen?.cards) || !allowedCounts.has(screen.cards.length)) {
      errors.push(`${location}: допустимо 1, 2, 3, 4 или 6 плашек в сетке (сейчас ${screen?.cards?.length ?? 0}).`);
      continue;
    }

    const layoutKey = `${screen.layout || ''}_${screen.cards.length}`;
    if (prevLayoutKey === layoutKey) {
      sameStreak++;
      if (sameStreak >= 2) {
        errors.push(`${location}: раскладка ${layoutKey} повторяется 3 экрана подряд — чередуй bento-сетки.`);
      }
    } else {
      sameStreak = 0;
    }
    prevLayoutKey = layoutKey;

    const seen = new Map();
    for (const [index, card] of screen.cards.entries()) {
      const label = `${location}, плашка ${index + 1}`;
      if (!['code', 'gif', 'image', 'video'].includes(card?.type) || typeof card.text !== 'string') {
        errors.push(`${label}: укажи type (code, gif, image или video) и строку text. Для плашки без текста используй "".`);
        continue;
      }

      const normalized = normalize(card.text);
      if (normalized) {
        for (const [prevNorm, prevIdx] of seen.entries()) {
          if (hasOverlapMeaning(normalized, prevNorm)) {
            errors.push(`${label}: «${card.text}» дублирует или повторяет текст плашки ${prevIdx}.`);
          }
        }
        seen.set(normalized, index + 1);
      }

      if (!['gif', 'image'].includes(card.type)) continue;
      const mediaType = card.type === 'image' ? 'image' : 'gif';
      const mediaKindLabel = mediaType === 'image' ? 'картинке' : 'GIF';

      if (screen.cards.length >= 3 && words(card.text).length > 2) {
        errors.push(`${label}: в ${mediaKindLabel} на экране с 3–6 плашками максимум два слова, сейчас «${card.text}».`);
      }

      if (typeof card.name !== 'string' || !/^[a-z0-9_-]+$/i.test(card.name)) {
        errors.push(`${label}: укажи имя ассета (латиница, цифры, дефис или подчеркивание).`);
        continue;
      }

      if (card.prompt !== undefined && (typeof card.prompt !== 'string' || !card.prompt.trim())) {
        errors.push(`${label}: prompt должен содержать описание нового визуала.`);
        continue;
      }

      const aspect = resolveSlotAspect(design, screen, index, screen.cards.length);
      const screenBg = screen.bg === 'dark' ? 'dark' : (['red', 'alert'].includes(screen.bg) ? 'red' : 'white');
      const cardBg = card.card_bg || screenBg;
      const prefStyle = typeof design?.ds?.animation_preferences?.style === 'string'
        ? design.ds.animation_preferences.style.trim()
        : '';
      const styleMix = design?.ds?.animation_preferences?.style_mix === 'strict' ? 'strict' : 'mix';
      const allowedElems = Array.isArray(design?.ds?.animation_preferences?.allowed)
        ? design.ds.animation_preferences.allowed
        : null;
      const uiAllowed = !allowedElems || allowedElems.includes('interfaces');
      const photoAllowed = !allowedElems || allowedElems.includes('photo');
      const promptLower = ((card.prompt || '') + ' ' + (card.text || '')).toLowerCase();
      const isUi = uiAllowed
        && /интерфейс|терминал|ui\b|mockup|dashboard|macos|консоль|vscode|cli\b|окно|code\b|код|скрипт|промпт|chatgpt|claude|notion|telegram|бот|чат|browser|браузер|сайт|веб|приложени|софт|таблиц/i.test(promptLower);
      const isPhoto = photoAllowed
        && /фото|портрет|photo\b|альтман|маск|хуанг|джобс|чип\b|сервер|смартфон|устройство|процессор|микросхем|плата|nvidia|apple|стойка|железо|hardware|цод/i.test(promptLower);
      const detectedStyle = isUi ? 'ui' : (isPhoto ? 'photo' : 'illustration');
      const explicitStyle = typeof card.style === 'string' ? card.style.trim() : '';
      let style;
      if (explicitStyle === 'photo') {
        style = (photoAllowed || prefStyle === 'photo') ? 'photo' : (prefStyle || 'illustration');
      } else if (explicitStyle === 'ui') {
        style = (uiAllowed || prefStyle === 'ui') ? 'ui' : (prefStyle || 'illustration');
      } else if (styleMix === 'mix' && explicitStyle) {
        style = explicitStyle;
      } else {
        style = prefStyle || explicitStyle || detectedStyle;
      }
      const loopMode = resolveLoopArchetype(card.loop_mode || card.framing, card.prompt || '');
      const frames = card.frames ? String(card.frames).trim() : '';
      const cardText = (!allowedElems || allowedElems.includes('text')) ? card.text.trim() : '';
      const previous = stickers.get(card.name);
      if (previous && previous.text !== cardText) {
        errors.push(`${label}: ассет «${card.name}» уже указан с другой надписью.`);
      } else if (previous?.prompt && card.prompt && previous.prompt !== card.prompt) {
        errors.push(`${label}: для ассета «${card.name}» заданы разные промпты.`);
      } else if (!previous || card.prompt) {
        stickers.set(card.name, { type: mediaType, text: cardText, prompt: card.prompt, aspect, cardBg, style, explicitStyle, loopMode, frames });
      }
    }
  }

  if (errors.length) throw new Error(`Проверь план GIF и картинок:\n${errors.join('\n')}`);

  const items = [];
  for (const [name, { type, text, prompt, aspect, cardBg, style, explicitStyle, loopMode, frames }] of stickers) {
    if (!prompt) continue;
    const palette = design ? resolveGifThemePalette(design, cardBg) : null;
    items.push({
      name,
      type,
      text,
      aspect,
      cardBg,
      style,
      loopMode,
      ...(frames ? { frames } : {}),
      rawPrompt: prompt,
      palette,
      prompt: composeStickerPrompt(prompt, text, design, { aspect, cardBg, style, explicitStyle, loopMode, mediaType: type }),
    });
  }
  return items;
}
