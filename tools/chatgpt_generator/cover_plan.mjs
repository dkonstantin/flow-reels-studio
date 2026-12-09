import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const ROOT_DIR = path.resolve(__dirname, '../..');
export const COVER_HISTORY_PATH = path.join(ROOT_DIR, 'memory', 'cover_history.json');

const VALID_HEX = /^#[0-9a-f]{6}$/i;

export const COVER_ARCHETYPES = {
  hero_object: {
    label: 'Dramatic Hero Centerpiece',
    composition: 'DRAMATIC HERO CENTERPIECE: Stage ONE massive, high-impact, sculptural editorial focal scene dominating the upper half (~8%–43% height) with bold depth and strong perspective, anchor the massive bold Russian headline across the center (~41%–60% height) with a crisp accent highlight, and frame a clean minimal bust portrait of the character below.',
    compositionNoChar: 'DRAMATIC HERO CENTERPIECE (NO CHARACTER): Stage ONE oversized, bold, cinematic tactile focal scene dominating the upper half (~8%–44% height) with rich perspective, crisp shadows, and genuine visual tension (NOT a tiny flat icon floating in empty space). Anchor the massive stacked Russian headline strictly in the center band (~41%–60% height) with an unmistakable accent highlight bar behind the punchline words, and ground the lower-middle zone (~64%–75% height, cleanly above the bottom fade) with ONE sleek complementary graphic detail or consequence prop (NO human character).',
  },
  split_vs: {
    label: 'High-Contrast Split Clash',
    composition: 'HIGH-CONTRAST EDITORIAL SPLIT: Build a stark visual confrontation between the upper zone (~9%–39% height) and lower zone, bridged by the giant centered Russian headline (~41%–60% height) with a sharp accent slash, with the character framed cleanly below.',
    compositionNoChar: 'HIGH-CONTRAST SPLIT CLASH (NO CHARACTER): Create a dramatic Before-vs-After or Threat-vs-Solution visual confrontation splitting the poster into a muted/desaturated crisis scene in the UPPER zone (~9%–39% height) and a vivid glowing breakthrough/payoff scene in the LOWER-MIDDLE zone (~64%–76% height, cleanly above the bottom dark fade), bridged dynamically across the middle (~41%–60% height) by the giant centered Russian headline with an accent highlight strip (NO human character).',
  },
  ui_focus: {
    label: 'Perspective Product / Screen Breakout',
    composition: 'SCREEN BREAKOUT FOCUS: Feature ONE bold perspective-angled smartphone, player, or studio UI card in the upper half (~9%–43% height) with an expressive visual event bursting off the glass, giant centered Russian headline (~41%–60% height), and the character framed cleanly below.',
    compositionNoChar: 'SCREEN BREAKOUT FOCUS (NO CHARACTER): Feature ONE bold, dynamic, perspective-tilted dark smartphone or studio software card in the upper zone (~9%–43% height) with a striking visual action breaking off the screen in crisp graphic relief (zero tiny unreadable menus or clutter). Anchor the giant stacked Russian headline strictly in the center (~41%–60% height) with a vivid accent marker bar, and place ONE sleek minimal floating indicator or outcome symbol in the lower-middle zone (~64%–74% height) above the bottom fade (NO human character).',
  },
  macro_type: {
    label: 'Statement Typography + Disruption',
    composition: 'STATEMENT TYPOGRAPHY + PROP DISRUPTION: Let massive stacked Russian display typography dominate the center (~37%–61% height) with an unmistakable accent highlight strip, physically intersected or crowned by ONE striking tactile prop above/around the type, balanced by the character below.',
    compositionNoChar: 'STATEMENT TYPOGRAPHY + PROP DISRUPTION (NO CHARACTER): Let giant, ultra-heavy stacked Russian display typography command the center (~35%–62% height, inside the central 1:1 / 4:5 profile grid crop) with bold poster authority — accented by a vivid highlight block behind the key phrase AND physically interacted with by ONE bold, dramatic focal object (e.g., resting across the top edge, slicing a divider line, or casting a crisp directional beam from ~10%–36% height), plus a sleek subtle graphic anchor below (~65%–74% height). ZERO scattered stickers (NO human character).',
  },
  editorial_action: {
    label: 'Full-Bleed Atmospheric Story Poster',
    composition: 'ATMOSPHERIC STORY POSTER: Stage a rich narrative editorial scene spanning behind the upper and middle zones (~8%–75% height) with a clean high-contrast tonal clearing behind the giant centered Russian headline (~41%–60% height), and frame the character cleanly below.',
    compositionNoChar: 'ATMOSPHERIC STORY POSTER (NO CHARACTER): Compose a full-bleed, magazine-cover narrative scene spanning cleanly across the poster (~8%–76% height) with dramatic scale and depth — keeping a deliberate clean high-contrast tonal clearing / vignette band in the middle (~40%–61% height) so the massive centered Russian headline reads with razor-sharp legibility at thumbnail size (NO busy clutter behind letters, NO human character).',
  },
  bento_duo: {
    label: 'Dynamic Contrast Duo',
    composition: 'DYNAMIC CONTRAST DUO: Stage TWO bold slightly angled high-contrast graphic panels side-by-side in the upper zone (~10%–41% height) showing stark contrast, giant centered Russian headline (~41%–60% height), and the character framed below.',
    compositionNoChar: 'DYNAMIC CONTRAST DUO (NO CHARACTER): In the upper zone (~10%–41% height), stage TWO bold, slightly angled high-contrast editorial panels side-by-side — left muted/dark panel showing the broken/old reality vs right vibrant accent-lit panel showing the sharp breakthrough outcome — each filled with ONE rich expressive visual scene (STRICTLY zero random text/gibberish inside panels). Anchor the massive stacked Russian headline across the center (~42%–60% height) with an accent highlight, and balance the lower-middle zone (~64%–74% height) with ONE sleek directional cue above the bottom fade (NO human character).',
  },
};

export const COVER_POSES = {
  side_lean: 'Frame the character entering asymmetrically from the lower-left or lower-right side margin in a relaxed three-quarter profile, shoulders angled naturally toward center, calm confident look toward the viewer (NO pointing finger gesture).',
  laptop_desk: 'Show the character framed naturally at a sleek minimalist studio desk behind an open minimalist laptop, hands relaxed near the keyboard or chin, calm focused expression looking forward.',
  arms_crossed: 'Frame a mid-torso three-quarter portrait positioned neatly in the bottom-right or bottom-left corner with relaxed folded arms and a composed, self-assured expression (no outstretched hand pointing).',
  holding_prop: 'Show the character in three-quarter view holding a clean topic-related prop at chest height (such as a smartphone, coffee cup, printed card, magnifying glass, or minimal device), calm composed face looking toward the viewer.',
  thinking_chin: 'Show an off-center upper-body portrait with a subtle thoughtful head tilt and one relaxed hand resting lightly near the chin/collar, calm analytical expression and natural gaze.',
  corner_cameo: 'Frame the character as a compact asymmetric corner portrait bust (occupying only ~18–22% of the frame in a bottom corner with clean editorial crop) so the central topic illustration and bold headline dominate the poster.',
};

export const OUTFIT_DESCRIPTIONS = {
  bomber: 'a modern black streetwear bomber jacket over a clean white crewneck t-shirt',
  hoodie: 'a casual heather-grey tech streetwear hoodie',
  shirt: 'a smart casual dark-grey oxford button-down shirt with rolled-up sleeves',
  turtleneck: 'a classic ribbed dark charcoal/black turtleneck sweater',
};

function readJsonSafe(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8'));
    }
  } catch (_) {}
  return null;
}

function readTextSafe(filePath) {
  try {
    if (filePath && fs.existsSync(filePath)) {
      return fs.readFileSync(filePath, 'utf8');
    }
  } catch (_) {}
  return '';
}

function pickHex(...vals) {
  for (const v of vals) {
    const raw = String(v || '').trim();
    if (VALID_HEX.test(raw)) return raw.toUpperCase();
  }
  return '';
}

function hexToRgb(hex) {
  const norm = pickHex(hex);
  if (!norm) return null;
  return [
    parseInt(norm.slice(1, 3), 16),
    parseInt(norm.slice(3, 5), 16),
    parseInt(norm.slice(5, 7), 16),
  ];
}

function darkenHex(hex, factor = 0.78) {
  const rgb = hexToRgb(hex);
  if (!rgb) return '';
  return '#' + rgb
    .map((c) => Math.max(0, Math.min(255, Math.round(c * factor))).toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
}

function relativeLuminance(hex) {
  const rgb = hexToRgb(hex);
  if (!rgb) return 0;
  const norm = rgb.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * norm[0] + 0.7152 * norm[1] + 0.0722 * norm[2];
}

function describeHexHue(hex, fallback = 'vibrant accent') {
  const rgb = hexToRgb(hex);
  if (!rgb) return fallback;
  const [r, g, b] = rgb.map((c) => c / 255);
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  const d = max - min;
  if (d < 0.08) {
    if (l < 0.16) return 'deep obsidian charcoal';
    if (l < 0.4) return 'slate graphite';
    if (l > 0.88) return 'warm off-white';
    return 'neutral studio grey';
  }
  let h = 0;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  const tone = l < 0.28 ? 'deep ' : (l > 0.68 ? 'bright ' : 'vibrant ');
  if (h < 16 || h >= 342) return `${tone}crimson red`;
  if (h < 38) return `${tone}electric orange`;
  if (h < 64) return `${tone}golden yellow`;
  if (h < 158) return `${tone}emerald green`;
  if (h < 198) return `${tone}cyber cyan`;
  if (h < 252) return `${tone}electric cobalt blue`;
  if (h < 296) return `${tone}ultraviolet purple`;
  return `${tone}neon magenta pink`;
}

const THEME_COLOR_NAMES = {
  red: 'vibrant studio red',
  orange: 'electric neon orange',
  amber: 'warm amber gold',
  green: 'emerald green',
  cyan: 'electric cyber cyan',
  blue: 'vibrant electric blue',
  purple: 'ultraviolet purple',
  pink: 'neon magenta pink',
};

export function normalizeBgKey(raw) {
  const low = String(raw || '').trim().toLowerCase();
  if (!low || low === 'auto') return 'auto';
  if (low === 'white' || low === 'paper') return 'paper';
  if (low === 'dark' || low === 'black') return 'dark';
  if (low === 'red' || low === 'alert' || low === 'accent') return 'red';
  return 'paper';
}

export function loadReelCoverContext({ slug = '', destDir = '', stylePath = '' } = {}) {
  const cleanSlug = String(slug || '').trim();
  const buildLink = cleanSlug ? path.join(ROOT_DIR, 'reels', cleanSlug) : '';
  let buildDir = '';
  if (buildLink && fs.existsSync(buildLink)) {
    try {
      buildDir = fs.realpathSync(buildLink);
    } catch (_) {
      buildDir = buildLink;
    }
  }
  const absDest = destDir ? path.resolve(destDir) : '';
  const assetsDir = absDest || (buildDir ? path.dirname(buildDir) : '');
  if (!buildDir && assetsDir && fs.existsSync(path.join(assetsDir, 'build'))) {
    buildDir = path.join(assetsDir, 'build');
  }
  const releaseDir = assetsDir ? path.dirname(assetsDir) : (buildDir ? path.dirname(path.dirname(buildDir)) : '');

  const styleCandidates = [
    stylePath,
    buildDir ? path.join(buildDir, 'release-style.json') : '',
    assetsDir ? path.join(assetsDir, 'release-style.json') : '',
    path.join(ROOT_DIR, 'design-system.json'),
  ].filter(Boolean);
  const resolvedStylePath = styleCandidates.find((p) => fs.existsSync(p)) || path.join(ROOT_DIR, 'design-system.json');
  const ds = readJsonSafe(resolvedStylePath) || {};

  const planCandidates = [
    assetsDir ? path.join(assetsDir, 'scene-plan.json') : '',
    buildDir ? path.join(buildDir, 'scene-plan.json') : '',
    buildLink ? path.join(buildLink, 'scene-plan.json') : '',
  ].filter(Boolean);
  const plan = planCandidates.map(readJsonSafe).find(Boolean) || null;

  const metaCandidates = [
    releaseDir ? path.join(releaseDir, 'meta.json') : '',
    assetsDir ? path.join(assetsDir, 'meta.json') : '',
    buildDir ? path.join(buildDir, 'meta.json') : '',
  ].filter(Boolean);
  const meta = metaCandidates.map(readJsonSafe).find(Boolean) || {};

  const scriptCandidates = [
    assetsDir ? path.join(assetsDir, 'script.txt') : '',
    buildDir ? path.join(buildDir, 'script.txt') : '',
  ].filter(Boolean);
  const script = scriptCandidates.map(readTextSafe).find((t) => Boolean(t.trim())) || '';

  const prevInboxMetaPath = assetsDir ? path.join(assetsDir, 'cover-inbox', 'meta.json') : '';
  const prevInboxMeta = readJsonSafe(prevInboxMetaPath) || null;

  return {
    slug: cleanSlug,
    assetsDir,
    buildDir,
    releaseDir,
    stylePath: resolvedStylePath,
    ds,
    plan,
    meta,
    script,
    prevInboxMeta,
  };
}

export function resolveCoverPalette(ds = {}) {
  const activeTheme = String(ds?.active_theme || 'red').trim() || 'red';
  const pal = ds?.palettes?.[activeTheme] || {};
  const bgs = ds?.backgrounds || {};
  const paper = bgs.paper || {};
  const dark = bgs.dark || {};
  const alert = bgs.alert || {};

  const accentHex = pickHex(pal.accent, activeTheme.startsWith('#') ? activeTheme : '', '#FD3820');
  const accentDarkHex = pickHex(pal.dark, darkenHex(accentHex, 0.78), '#C92A14');
  const accentName = THEME_COLOR_NAMES[activeTheme.toLowerCase()] || describeHexHue(accentHex, 'vibrant accent');

  const paperBg = pickHex(paper.bg, '#F4F2EE');
  const paperInk = pickHex(paper.ink, '#111116');
  const paperCard = pickHex(paper.card, '#FFFFFF');

  const darkBg = pickHex(dark.bg, '#0E0E12');
  const darkInk = pickHex(dark.ink, '#FFFFFF');
  const darkCard = pickHex(dark.card, '#1B1B1C');
  const darkHighlight = pickHex(dark.highlight, ds?.caption_style?.dark_keyword_color, ds?.arrow_defaults?.colors?.yellow, '#FFE600');
  const highlightName = describeHexHue(darkHighlight, 'bright highlight');

  const alertBgRaw = pickHex(alert.bg, accentDarkHex, '#E62A14');
  // If theme is non-red and alert.bg was never customized away from stock #E62A14, honor alert.bg only if video uses it,
  // OR wait: theme.js renders .bg-red using alert.bg directly! Describe its real hue so prompt matches video accurately.
  const alertBg = alertBgRaw;
  const alertBgName = describeHexHue(alertBg, accentName);
  const alertInk = pickHex(alert.ink, relativeLuminance(alertBg) > 0.55 ? '#111116' : '#FFFFFF');
  const alertHighlight = pickHex(alert.highlight, darkHighlight, '#FFE600');

  const pattern = String(ds?.background_style?.pattern || 'grid').toLowerCase();
  const patternDesc = pattern === 'dots'
    ? 'subtle fine tactile Risograph halftone dot texture'
    : (pattern === 'diagonal'
        ? 'subtle crisp diagonal editorial print lines'
        : (pattern === 'clean'
            ? 'smooth ultra-clean matte studio surface without grid lines'
            : 'ultra-faint thin architectural studio micro-grid lines (~5% opacity)'));

  return {
    activeTheme,
    accentHex,
    accentDarkHex,
    accentName,
    paperBg,
    paperInk,
    paperCard,
    darkBg,
    darkInk,
    darkCard,
    darkHighlight,
    highlightName,
    alertBg,
    alertBgName,
    alertInk,
    alertHighlight,
    pattern,
    patternDesc,
  };
}

export function readCoverHistory() {
  try {
    if (!fs.existsSync(COVER_HISTORY_PATH)) return [];
    const parsed = JSON.parse(fs.readFileSync(COVER_HISTORY_PATH, 'utf8'));
    return Array.isArray(parsed?.items) ? parsed.items : [];
  } catch (_) {
    return [];
  }
}

export function recordCoverHistory(entry) {
  try {
    fs.mkdirSync(path.dirname(COVER_HISTORY_PATH), { recursive: true });
    const items = readCoverHistory();
    items.push({ ...entry, created_at: new Date().toISOString() });
    const trimmed = items.slice(-30);
    const tmp = `${COVER_HISTORY_PATH}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify({ version: '1.0', items: trimmed }, null, 2), 'utf8');
    fs.renameSync(tmp, COVER_HISTORY_PATH);
  } catch (_) {}
}

function stableHash(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function pickNonRepeating(keys, recentValues, seedStr, excludeImmediate = '') {
  const recentWindow = recentValues.slice(-2);
  const last1 = excludeImmediate || recentValues[recentValues.length - 1];
  const fresh = keys.filter((k) => k !== excludeImmediate && !recentWindow.includes(k));
  const pool = fresh.length ? fresh : keys.filter((k) => k !== excludeImmediate && k !== last1);
  const usePool = pool.length ? pool : keys;
  const idx = stableHash(`${seedStr}:${recentValues.length}`) % usePool.length;
  return usePool[idx];
}

export function listAvailableCharRefs(outfit = 'turtleneck') {
  const cleanOutfit = String(outfit || 'turtleneck').toLowerCase().trim();
  const outfitDir = path.join(ROOT_DIR, 'char', 'outfits', cleanOutfit);
  if (fs.existsSync(outfitDir)) {
    const cands = ['pose1.png', 'pose2.png', 'pose3.png', 'pose4.png']
      .map((f) => path.join(outfitDir, f))
      .filter((p) => fs.existsSync(p));
    if (cands.length) return cands;
  }
  const charDir = path.join(ROOT_DIR, 'char');
  return ['pose1.png', 'pose2.png', 'pose3.png', 'pose4.png']
    .map((f) => path.join(charDir, f))
    .filter((p) => fs.existsSync(p));
}

function loadDesignStyle(stylePath) {
  try {
    const resolved = stylePath && fs.existsSync(stylePath) ? stylePath : path.join(ROOT_DIR, 'design-system.json');
    if (fs.existsSync(resolved)) return JSON.parse(fs.readFileSync(resolved, 'utf8'));
  } catch { /* ignore */ }
  return {};
}

export function compactCoverHeadline(headline = '', title = '') {
  const rawInput = String(headline || '').trim();
  const rawTitle = String(title || '').trim();
  const stripEmojis = (s) => String(s || '')
    .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const cleanHeadline = stripEmojis(rawInput);
  const cleanTitle = stripEmojis(rawTitle);
  const raw = (cleanHeadline || cleanTitle || 'ИИ-АГЕНТ')
    .replace(/^[«"'`]+(.+?)[»"'`]+$/, '$1')
    .trim();
  if (!raw) return 'ИИ-АГЕНТ';

  const normalizeEnd = (s) => s
    .replace(/^[«"'`]+(.+?)[»"'`]+$/, '$1')
    .replace(/\s+vs\s+/gi, ' VS ')
    .replace(/[.,;:…]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

  const explicitHeadline = Boolean(cleanHeadline)
    && cleanHeadline.toLowerCase() !== cleanTitle.toLowerCase();

  // Explicit cover headline: NEVER amputate meaningful phrases.
  if (explicitHeadline) {
    if (raw.length <= 82) {
      return normalizeEnd(raw);
    }
    const noParens = raw.replace(/\s*\([^)]{6,}\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
    return normalizeEnd(noParens || raw);
  }

  // Raw title fallback: preserve complete sentences/questions up to 64 chars / 9 words.
  const words0 = raw.split(/\s+/).filter(Boolean);
  if (raw.length <= 62 && words0.length <= 9) {
    return normalizeEnd(raw);
  }

  let candidate = raw;
  // 1. Strip trailing/embedded parenthetical explanations like "(от идеи до готового ролика)" or "(и как остаться с клиентами)"
  const withoutParens = candidate.replace(/\s*\([^)]+\)\s*/g, ' ').replace(/\s+/g, ' ').trim();
  if (withoutParens.length >= 20 && withoutParens.split(/\s+/).length >= 3) {
    candidate = withoutParens;
  }

  // 2. Strip generic editorial subtitles after ": " or " — " (never split range dashes like "50–80к"!)
  const colonSplit = candidate.match(/^(.{20,}?)\s*(?::\s+|\s+(?:—|–)\s+)(.+)$/);
  if (colonSplit) {
    const left = colonSplit[1].trim();
    const right = colonSplit[2].trim();
    const isMetaSuffix = /^(?:честн|пошагов|разбира|главн|инструкц|обзор|гайд|секрет|от\s+идеи)/i.test(right)
      || candidate.length > 62;
    if (isMetaSuffix && left.split(/\s+/).length >= 3) {
      candidate = left;
    }
  }

  if (candidate.length <= 64 && candidate.split(/\s+/).length <= 9) {
    return normalizeEnd(candidate);
  }

  // 3. Preserve "A vs B" full contrast without chopping either side
  const vsMatch = candidate.match(/^(.+?)\s+vs\s+(.+)$/i);
  if (vsMatch) {
    const trimSide = (side) => side
      .replace(/(?:^|\s)(?:реально|честно|просто|вообще)(?=\s|$)/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const left = trimSide(vsMatch[1]);
    const right = trimSide(vsMatch[2]);
    if (left && right) {
      return normalizeEnd(`${left} VS ${right}`);
    }
  }

  // 4. Trim only soft adverb fluff without removing grammatical subject/object
  const fillers = new Set(['реально', 'действительно', 'честно', 'просто', 'вообще', 'абсолютно', 'прямо']);
  let words = candidate.split(/\s+/).filter(Boolean);
  if (words.length > 7) {
    const pruned = words.filter((w) => !fillers.has(w.toLowerCase().replace(/[«»"'`,?!.]+/g, '')));
    if (pruned.length >= 5) words = pruned;
  }
  candidate = words.join(' ');
  if (candidate.length <= 66 && words.length <= 10) {
    return normalizeEnd(candidate);
  }

  // 5. Compact double platform/audience pairs only when still very long (> 66 chars)
  candidate = candidate
    .replace(/\bReels\s+и\s+Shorts\b/gi, 'Reels')
    .replace(/(?:^|\s)экспертов\s+и\s+фрилансеров(?=\s|$)/gi, ' экспертов')
    .replace(/\s+через\s+AI-студию$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (candidate.length <= 68 && candidate.split(/\s+/).length <= 10) {
    return normalizeEnd(candidate);
  }

  // 6. Clean subordinate clause boundary ONLY if main clause is already a complete standalone hook (>= 24 chars, >= 4 words)
  const clauseMatch = candidate.match(/^(.{24,}?)(?:,\s*(?:чтобы|если|когда|потому|хотя|пока|из-за\s+которых|которые|который)\b|\s+(?:чтобы|пока)\b)/i);
  if (clauseMatch && clauseMatch[1].trim().split(/\s+/).length >= 4) {
    return normalizeEnd(clauseMatch[1].trim());
  }

  return normalizeEnd(candidate);
}

export function pickHeadlineHighlightPhrase(headline = '') {
  const words = String(headline || '')
    .replace(/[«»"'`]+/g, '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (words.length <= 1) return words[0] || '';
  const vsIdx = words.findIndex((w) => w.toUpperCase() === 'VS');
  if (vsIdx >= 0 && words[vsIdx + 1]) {
    return words.slice(vsIdx, words.length).join(' ');
  }
  const cleanTok = (w) => w.replace(/[?!.,:;«»"'`]+/g, '').toUpperCase();
  const isNumLike = (w) => /^(?:\d+(?:[.,–-]\d+)?(?:[%₽КK]|-Й|-Я|-Е)?|202\d|24\/7|50[–-]80К|ПАРУ)$/i.test(cleanTok(w));
  const isGlue = (w) => /^(?:БЕЗ|НЕ|ЗА|НА|В|ДО|ПОД|ОТ|К|ИЗ|ПО|ДЛЯ|ЧЕРЕЗ|ПРОСИЛИ|ПРИНОСЯТ|КЛОН)$/i.test(cleanTok(w));
  const unitAfterNum = /^(?:₽|ГОДУ|ДНЕЙ|СЕКУНД|СЕКУНДЕ|МИНУТ|МИНУТЫ|НЕДЕЛИ|МЕСЯЦ|МЕСЯЦА|ВЕЧЕРА|ВЕЧЕРОВ|КЛИЕНТОВ|РОЛИКОВ|000)$/i;
  const punchRe = /^(?:\d+[%₽]?|\d+-\й|202\d|24\/7|50[–-]80К|СВАЙПАЮТ|СОКРАТИТ|КЛИЕНТОВ|ДЕНЬГИ|ДЕНЕГ|ТРАФИКА|ЗАЯВКИ|ЗАВОД|КОНВЕЙЕР|ДВОЙНИКА|ПРОДАЁТ|ОШИБКИ|АВТОПИЛОТЕ|СЕКУНД[ЫУ]?|СЕКУНДЕ|МЕСЯЦ[АЕ]?|ВЕЧЕР[АОВ]*|ССЫЛКУ|МИНУТ[ЫУ]?|ДНЕЙ|НЕДЕЛИ|СМОТРИТ|ГОЛОСА)$/i;

  for (let i = words.length - 1; i >= 0; i--) {
    const clean = cleanTok(words[i]);
    if (punchRe.test(clean)) {
      let start = i;
      let end = i + 1;
      // If we landed on a unit ("СЕКУНДЕ", "ДНЕЙ", "МЕСЯЦ", "ВЕЧЕРОВ") or "МЕСЯЦ" after "В", pull adjacent number/modifier backward
      if (start > 0 && cleanTok(words[start]) === 'МЕСЯЦ' && cleanTok(words[start - 1]) === 'В') {
        start--;
      }
      if (start > 0 && (isNumLike(words[start - 1]) || /^(?:2-Й|30|45|2|3|1|80|900|50[–-]80К)$/i.test(cleanTok(words[start - 1])))) {
        start--;
      }
      // Expand forward for units/currency/verbs
      while (end < words.length && (isNumLike(words[end - 1]) || isGlue(words[end - 1]) || unitAfterNum.test(cleanTok(words[end])) || /^(?:ПРОДАЁТ|СМОТРИТ|ПРИНОСЯТ)$/i.test(cleanTok(words[end])))) {
        end++;
        if (end - start >= 4) break;
      }
      if (start > 0 && isGlue(words[start - 1]) && end - start < 4) {
        start--;
      }
      if (cleanTok(words[end - 1]) === '000' && end < words.length && cleanTok(words[end]) === '₽') {
        end++;
      }
      return words.slice(start, end).join(' ');
    }
  }
  return words.slice(-Math.min(2, words.length)).join(' ');
}

const NOISE_COVER_ICONS = new Set([
  'x', 'x-circle', 'ban', 'alert-triangle', 'alert-circle', 'sparkles', 'zap',
  'flame', 'check', 'check-circle', 'arrow-right', 'arrow-up-right', 'info',
  'help-circle', 'trash-2', 'mouse-pointer', 'file-text', 'heart', 'star', 'layers',
]);

const ICON_TO_VISUAL_PROP = {
  'bot-message-square': 'a bold glowing AI chat-bot dialogue node',
  bot: 'a sleek sculptural AI robot-core module',
  'message-circle': 'a sharp floating incoming message bubble',
  send: 'a sleek high-speed paper-plane trajectory',
  mic: 'a sculpted studio condenser microphone with glowing soundwave rings',
  coins: 'a bold metallic coin stack',
  wallet: 'a crisp dark minimalist wallet',
  banknote: 'crisp floating currency bills',
  receipt: 'an itemized printed studio invoice',
  clock: 'a taut glowing stopwatch dial',
  timer: 'a high-contrast countdown stopwatch',
  'alarm-clock-off': 'a silenced dark alarm clock',
  'trending-up': 'a sharp surging growth trajectory arrow',
  'trending-down': 'a steep crashing red downward line',
  'bar-chart-3': 'a rising studio bar-chart sculpture',
  clapperboard: 'a heavy studio film clapperboard',
  video: 'a glowing vertical video reel frame',
  'video-off': 'a shuttered studio camera lens with a bold cross-bar',
  smartphone: 'a sleek angled dark smartphone screen',
  scissors: 'heavy steel editorial scissors cutting cleanly across a strip',
  'shield-check': 'a razor-sharp armored geometric shield',
  'shield-lock': 'an armored digital vault shield',
  'user-x': 'a faded crossed-out client silhouette',
  users: 'a stark contrast between a fading crowd and one standout spotlight figure',
  'calendar-x': 'a torn red-crossed desk calendar page',
  inbox: 'an overflowing glowing lead inbox tray',
  rocket: 'a sleek launch capsule with directional thrust',
  target: 'a sharp laser-locked target crosshairs',
  cpu: 'an illuminated AI microchip processor',
  gpt: 'a clean OpenAI-style geometric knot emblem',
  claude: 'a crisp geometric AI-spark emblem',
  deepseek: 'a sleek AI wave emblem',
  qwen: 'a geometric AI star emblem',
};

const SCAFFOLD_GIF_MARKERS = [
  'illustrate one concrete object or action from this line',
  'illustrate one symbolic object or geometric icon mechanism from this line',
  'isolate the key physical object that explains this scene',
  'animate one clean visual diagram or chart node flow explaining this line',
  'hold a stable portrait framing throughout, with one subtle change',
];

function cleanGifPromptForCover(rawPrompt = '') {
  let s = String(rawPrompt || '').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  if (SCAFFOLD_GIF_MARKERS.some((m) => low.includes(m))) return '';
  // 1. Strip aspect ratios, FPS, and framing markers first so no dangling "1:" or "9:" remain
  s = s
    .replace(/\b\d+\s*:\s*\d+\b/g, '')
    .replace(/\b\d+\s*FPS\b/gi, '')
    .replace(/\b(?:square|wide\s+horizontal|vertical\s+portrait|composition)\b/gi, '');
  // 2. Remove leading medium/style preamble & background-color boilerplate
  s = s
    .replace(/^(?:Квадратн(?:ый|ая)|Широк(?:ий|ая)|Вертикальн(?:ый|ая)|Многослойн(?:ый|ая)|Тактильн(?:ый|ая)|Крупный\s+план\s+в\s+стиле|Tactile\s+3D|Clay\s+3D|Paper\s+collage|2D\s+(?:retro[- ]?)?comic[^.:]{0,80}|Animated|Static|Crisp|Clean|Bold)[^.:]{0,160}(?:до\s+краёв|edge-to-edge|background|коллаж[^.:]{0,40}|композиция|стикер|sticker|diorama|animation(?:\s*\([^)]*\))?|illustration|чертёж\s+и\s+схема|effect)[^.:]*[.:]\s*/gi, '')
    .replace(/^(?:Tactile\s+3D\s+claymorphism\s+miniature\s+diorama|Paper\s+collage\s+cutout\s+animation|Квадратный\s+технический\s+чертёж\s+и\s+схема)[^.:]*[.:,]?\s*/gi, '')
    .replace(/(?:на|on|against)\s+(?:сплошном|чистом|ровном|pure(?:\s+flat)?|solid(?:\s+uniform)?|flat)?\s*(?:белом|тёмном|красном|графитовом|white|dark|graphite|solid)[^,.:;)]*(?:#[0-9a-f]{6})?[^,.:;)]*(?:до\s+краёв|edge-to-edge)?/gi, '')
    .replace(/#[0-9A-Fa-f]{6}/g, '')
    .replace(/«[^»]{1,45}»|'[^']{1,45}'|"[^"]{1,45}"/g, '')
    .replace(/\b(?:with|and)\s+a\s+(?:bold|crisp|clean|clay|red|white)?\s*(?:[a-z]+\s+)?(?:sign|plaque|badge|banner|label|tag)\s+(?:reading|with|that\s+says)?\s*[А-ЯЁA-Z0-9_-]{0,30}/gi, '')
    .replace(/(?:под\s+строгой\s+чертёжной\s+биркой|с\s+единственной\s+кириллической\s+надписью|читаемой\s+надписью|чёткая\s+крупная\s+печать|никакого\s+текста[^.]*|без\s+текста\s+и\s+букв[^.]*)/gi, '')
    .replace(/\b(?:exact\s+Cyrillic(?:\s+uppercase)?(?:\s+text)?|embossed\s+with|reading|stamped\s+with\s+clean\s+Russian\s+uppercase\s+text|absolutely\s+NO\s+text[^.]*|only\s+exact\s+Cyrillic[^.]*|no\s+English\s+letters[^.]*)/gi, '')
    .replace(/(?:,\s*)?(?:затем\s+цикл[^.]*|then\s+(?:bouncing\s+back\s+and\s+)?(?:smoothly\s+)?reset(?:s|ting)[^.]*|looping\s+smoothly[^.]*|Soft\s+(?:studio\s+)?(?:clay|matte)[^.]*|Pure\s+dark\s+neon\s+aesthetic[^.]*)/gi, '')
    .replace(/\b(?:an?\s+)?(?:exhausted\s+)?stylized\s+(?:comic\s+)?character\b/gi, 'an overloaded figure silhouette')
    .replace(/\s+([,.;:])/g, '$1')
    .replace(/,\s*,+/g, ',')
    .replace(/^(?:\d+\s*[:.]\s*)+/, '')
    .replace(/^[.,:;\s-]+|[.,:;\s-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  return s.slice(0, 260);
}

export function extractReelVisualSignals(ctx = {}) {
  const plan = ctx.plan || {};
  const meta = ctx.meta || {};
  const ds = ctx.ds || {};
  const screens = (plan.screens || []).filter((s) => !s.cta_platform_outro && s.id !== 'cta');
  const s1 = screens[0] || null;
  const s2 = screens[1] || null;

  const thoughts = [];
  const cardTexts = [];
  const numAnchors = [];
  const gifScenes = [];
  const icons = [];
  const cardStyles = [];

  for (let i = 0; i < screens.length; i++) {
    const sc = screens[i];
    const th = String(sc.thought || '').trim();
    if (th) thoughts.push(th);
    for (const ov of sc.overlays || []) {
      const t = String(ov.text || '').trim();
      if (t && !cardTexts.includes(t)) cardTexts.push(t);
    }
    for (const c of sc.cards || []) {
      if (c.style) cardStyles.push(String(c.style).toLowerCase());
      const ic = String(c.icon || '').trim().toLowerCase();
      if (ic && !NOISE_COVER_ICONS.has(ic) && !icons.includes(ic)) icons.push(ic);
      for (const mic of c.icons || []) {
        const m = String(mic || '').trim().toLowerCase();
        if (m && !NOISE_COVER_ICONS.has(m) && !icons.includes(m)) icons.push(m);
      }
      const num = String(c.num || '').trim();
      const txt = String(c.text || '').trim();
      const kpi = String(c.kpi || '').trim();
      if (num && txt) numAnchors.push(`${num} ${txt}`.trim());
      if (txt && !cardTexts.includes(txt)) cardTexts.push(txt);
      if (kpi && !cardTexts.includes(kpi)) cardTexts.push(kpi);
      if ((c.type === 'gif' || c.type === 'image') && c.prompt) {
        const cleaned = cleanGifPromptForCover(c.prompt);
        if (cleaned && cleaned.length >= 24) {
          gifScenes.push({ screenIndex: i, text: txt, prompt: cleaned });
        }
      }
    }
  }

  let dominantCardStyle = '';
  if (cardStyles.length) {
    const freq = new Map();
    for (const st of cardStyles) freq.set(st, (freq.get(st) || 0) + 1);
    dominantCardStyle = [...freq.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }

  const mediaStyle = String(
    plan?.cover?.style
    || meta?.gif_style
    || ds?.animation_preferences?.style
    || dominantCardStyle
    || 'illustration',
  ).toLowerCase().trim();

  const scriptSentences = String(ctx.script || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 2);

  return {
    explicitCover: plan?.cover && typeof plan.cover === 'object' ? plan.cover : {},
    explicitCoverHeadline: String(plan?.cover?.headline || plan?.cover_headline || '').trim(),
    hookThought: String(s1?.thought || thoughts[0] || scriptSentences[0] || '').trim(),
    secondThought: String(s2?.thought || thoughts[1] || scriptSentences[1] || '').trim(),
    hookGifScene: gifScenes.find((g) => g.screenIndex === 0)?.prompt || gifScenes[0]?.prompt || '',
    contrastGifScene: gifScenes.find((g) => g.screenIndex >= 1)?.prompt || gifScenes[1]?.prompt || '',
    cardTexts: cardTexts.slice(0, 6),
    numAnchors: numAnchors.slice(0, 4),
    icons: icons.slice(0, 5),
    mediaStyle,
    template: String(plan?.template || meta?.template || ds?.default_template || 'tactile').toLowerCase(),
  };
}

function buildSemanticMetaphor({
  title = '',
  headline = '',
  layout = 'hero_object',
  signals = {},
  palette = {},
}) {
  // Match strictly against title + headline + s1 hook (NEVER generic later-scene CTA words!)
  const fullContext = `${title} ${headline} ${signals.hookThought || ''}`.toLowerCase();
  const accent = `${palette.accentName || 'vibrant accent'} (${palette.accentHex || '#FD3820'})`;
  const hl = `${palette.highlightName || 'bright highlight'} (${palette.darkHighlight || '#FFE600'})`;
  const muted = 'muted weathered slate-grey';

  // 1. Swipe-away / retention errors / 2nd second drop-off
  if (/свайп|2-й\s*секунд|на\s*2\s*сек|в\s*начале\s*reels|никто\s*не\s*смотр|идеальн.*ролик/.test(fullContext)) {
    if (layout === 'ui_focus') {
      return `Upper zone: a dramatic perspective-tilted dark smartphone screen frozen at a critical glitch, with a bold ${accent} diagonal stop-slash and a sharp thumb gesture violently swiping a cracked video frame downward off the glass. Lower-middle zone: a crisp minimal ${hl} flatlined retention pulse above the bottom fade.`;
    }
    if (layout === 'split_vs') {
      return `Upper zone: a cracked, tilted ${muted} vertical video player card being swiped away into shadow by a sharp geometric thumb silhouette. Lower-middle zone: a razor-sharp glowing ${accent} and ${hl} hook prism snapping attention upright like a magnet.`;
    }
    if (layout === 'macro_type') {
      return `Massive central typography physically slashed across its top edge by a dramatic ${accent} warning bolt beside a tilted cracked smartphone frame frozen mid-swipe, grounded below by a tiny crisp ${hl} timer spark.`;
    }
    return `A bold dramatic editorial centerpiece: a tilted dark smartphone video card mid-swipe with shattered glass stress lines and a sharp ${accent} warning slash cutting across the frame, paired with a glowing ${hl} retention hook pulse below.`;
  }

  // 2. Layoffs / losing clients / market shakeout
  if (/сократ|без\s*клиент|уйдёт.*клиент|клиент\s*ушёл|режут\s*бюджет|останется\s*без|защитить\s*себя/.test(fullContext)) {
    if (layout === 'split_vs') {
      return `Upper zone: ${muted} collapsing dominoes / empty studio desk chair and a torn client contract shadowed by heavy editorial scissors. Lower-middle zone: ONE razor-sharp glowing ${accent} armored AI prism / VIP shield illuminated by ${hl} energy, standing immovable.`;
    }
    if (layout === 'bento_duo') {
      return `Upper zone two panels side-by-side: left dark panel shows faded ghosted dominoes falling off a cliff edge under a ${muted} storm; right vivid panel shows a single luminous ${accent} geometric core pulling steady ${hl} lead beams safely inside.`;
    }
    if (layout === 'macro_type') {
      return `Commanding stacked typography crowned directly above by heavy steel scissors cutting a frayed thread beside a falling empty chair silhouette, with a glowing ${accent} and ${hl} armored shield wedge anchoring the bottom edge.`;
    }
    return `A stark, high-tension visual metaphor: a row of faded ${muted} silhouettes / dominoes toppling backward into shadow while ONE bold, sharp ${accent} geometric figure/shield stands illuminated in a crisp ${hl} spotlight cone, grounded by a glowing lead-anchor below.`;
  }

  // 3. Pricing / specialist vs AI comparison
  if (/\bvs\b|сравнен|рилсмейкер|80\s*000|продавать.*клиент|50[–-]80/.test(fullContext)) {
    if (layout === 'split_vs' || layout === 'bento_duo') {
      return `Sharp high-contrast clash: on one side a bloated, tangled ${muted} pile of studio tripods, clocks, and heavy paper invoices; on the opposite side ONE sleek, razor-sharp ${accent} glowing AI studio core radiating crisp ${hl} velocity sparks.`;
    }
    return `An asymmetrical editorial balance beam tipping dramatically: a clunky ${muted} vintage film reel and tangled studio cables thrown upward against ONE compact, hyper-dense ${accent} and ${hl} AI processor cube.`;
  }

  // 4. Content batching / conveyor / 2 months / 45 seconds
  if (/закрыть\s*контент|2\s*месяц|пару\s*вечер|конвейер|контент-завод|45\s*секунд|аврал/.test(fullContext)) {
    if (layout === 'bento_duo') {
      return `Left panel: a frantic, crumpled ${muted} desk calendar tearing apart in chaos beside a shuttered camera. Right panel: a sleek illuminated ${accent} conveyor locking crisp glowing video-reel cassettes neatly into an ordered calendar grid with ${hl} sparks.`;
    }
    if (layout === 'ui_focus') {
      return `An angled dark studio conveyor-timeline interface where a glowing ${accent} automation core stacks finished vertical video cassettes into clean calendar slots, while a tiny ${hl} progress spark anchors the lower-middle zone.`;
    }
    return `A striking editorial automation scene: an old tangled camera tripod in ${muted} shadow replaced by a sleek ${accent} conveyor track locking luminous vertical video cassettes cleanly into a grid with ${hl} kinetic sparks.`;
  }

  // 5. Digital twin / avatar / voice clone / faceless / shy on camera
  if (/двойник|аватар|персонаж|клон\s*голос|без\s*лица|стыдно\s*снимать|нейроанимац/.test(fullContext)) {
    if (layout === 'bento_duo') {
      return `Left dark panel: a turned-off studio camera lens locked behind a crossed shutter in ${muted} shadow. Right vivid panel: a sleek sculptural geometric digital-twin bust & studio condenser mic projecting crisp ${accent} and ${hl} light waves.`;
    }
    return `Dramatic creator-tech metaphor: a closed dark studio camera shutter in the background while a sculpted geometric digital-twin prism and studio condenser mic project crisp ${accent} and ${hl} soundwave ribbons forward (clean stylized geometry, no realistic human portrait).`;
  }

  // 6. Explicit Chatbot / Direct funnel (ONLY when genuinely about bots/Direct/links)
  if (/(?:прикрутить\s*бот|чат-?бот|бот[ау]?\s+к\s+reels|директ|просили\s*ссылк|кодов)/.test(fullContext)) {
    if (layout === 'ui_focus') {
      return `A sharp perspective-tilted dark smartphone screen with an oversized tactile ${accent} chat-bot core magnetizing glowing ${hl} incoming DM message bubbles off the glass, paired with a sleek floating paper-plane signal pill below.`;
    }
    return `A sleek tilted dark UI card plugging into a bold ${accent} robot-core hub that pulls a stream of glowing ${hl} Direct message bubbles cleanly from a play frame.`;
  }

  // 7. Portfolio / resumes dead
  if (/портфолио/.test(fullContext)) {
    return `Contrast tension scene: a thick dusty ${muted} binder/portfolio folder cracked open and crossed out by a sharp ${accent} slash, while a live glowing stream of vertical video cards radiates ${hl} attention beams forward.`;
  }

  // 8. Parsing / scraping leads from chats
  if (/спарс|баз[уы]\s*клиент/.test(fullContext)) {
    return `A dramatic precision-extraction scene: a dense chaotic cloud of ${muted} chat bubbles pierced by a razor-sharp ${accent} radar beam funneling bright glowing ${hl} target-client orbs cleanly into an organized database tray.`;
  }

  // 9. Views -> money / zero-account traffic / holidays autopilot
  if (/200\s*просмотр|приносят\s*деньг|нулевого\s*аккаунт|новогодн.*праздник|трафик/.test(fullContext)) {
    if (layout === 'split_vs' || layout === 'bento_duo') {
      return `Upper/left side: a deflated ${muted} megaphone or quiet sleeping dark screen; lower/right side: a sharp ${accent} signal pulse triggering a clean vertical burst of glowing ${hl} incoming client notifications and value coins.`;
    }
    return `A high-impact visual hook: a tiny brilliant ${hl} spark igniting a ${accent} magnetic pulse that turns a small quiet screen into a bright stream of glowing incoming lead orbs.`;
  }

  // 10. Edits / speed without editor
  if (/правк|монтажёр|перерендер|30\s*секунд/.test(fullContext)) {
    return `A sleek tilted timeline track where a single glowing ${accent} precision cursor snaps a clean replacement block right into place with ${hl} sparks, while heavy tangled editing scissors sit discarded in ${muted} shadow.`;
  }

  return '';
}

function buildContextualSceneDescription({ title = '', headline = '', sceneIdea = '', signals = {}, layout = 'hero_object', palette = {} }) {
  const explicitScene = String(signals.explicitCover?.scene || '').trim();
  if (explicitScene) return explicitScene;

  const rawArg = String(sceneIdea || '').trim();
  const isLegacyBeatDump = /key beats:|stylized comic icons|featured in the reel:/i.test(rawArg);
  if (rawArg && !isLegacyBeatDump) {
    return rawArg
      .replace(/\bfrom the (?:attached )?reference image\b/gi, '')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }

  const hookVisual = signals.hookGifScene || '';
  const contrastVisual = signals.contrastGifScene || '';
  const semanticScene = buildSemanticMetaphor({ title, headline, layout, signals, palette });

  // Priority 1: Use the reel's OWN unique directed scenes (from scene-plan.json GIF prompts!) when rich & concrete!
  if (hookVisual && contrastVisual && (layout === 'split_vs' || layout === 'bento_duo')) {
    return `Stage a high-tension visual contrast directly from this reel's scenes — FIRST/PROBLEM STATE: ${hookVisual}; SECOND/CONTRASTING STATE: ${contrastVisual}. Bold editorial scale in ${palette.accentName} (${palette.accentHex}) and ${palette.highlightName} (${palette.darkHighlight}).`;
  }
  if (hookVisual && semanticScene) {
    return `Primary visual centerpiece directly from this reel's opening scene: ${hookVisual}. Frame it with dramatic poster energy: ${semanticScene}`;
  }
  if (hookVisual) {
    return `Dramatic editorial cover centerpiece directly staging this reel's opening visual metaphor: ${hookVisual}. Amplified scale, bold depth shadows, and striking ${palette.accentName} (${palette.accentHex}) & ${palette.highlightName} (${palette.darkHighlight}) highlights.`;
  }
  if (semanticScene) {
    return semanticScene;
  }

  const mappedProps = (signals.icons || [])
    .map((ic) => ICON_TO_VISUAL_PROP[ic])
    .filter(Boolean);
  const topicAnchor = signals.hookThought || title || headline;
  if (mappedProps.length >= 2 && (layout === 'split_vs' || layout === 'bento_duo')) {
    return `High-contrast visual tension illustrating "${topicAnchor}": ${mappedProps[0]} in muted contrast vs ${mappedProps[1]} highlighted in ${palette.accentName} (${palette.accentHex}) and ${palette.highlightName} (${palette.darkHighlight}).`;
  }
  if (mappedProps.length >= 1) {
    return `Bold dramatic editorial visual staging "${topicAnchor}" around ${mappedProps[0]} with dynamic perspective, strong shadows, and ${palette.accentName} (${palette.accentHex}) focal lighting.`;
  }
  return `Bold, high-tension magazine-cover visual metaphor directly staging "${topicAnchor}" with dramatic scale, crisp tactile depth, and ${palette.accentName} (${palette.accentHex}) spotlight contrast.`;
}

export function distillMinimalCoverScene(sceneIdea = '', { title = '', headline = '', layout = 'hero_object', context = null } = {}) {
  const signals = context ? extractReelVisualSignals(context) : {};
  const palette = context ? resolveCoverPalette(context.ds || {}) : resolveCoverPalette({});
  return buildContextualSceneDescription({ title, headline, sceneIdea, signals, layout, palette });
}

function inferReelBackground({ bg = 'auto', context = {}, variant = 0 }) {
  const explicit = normalizeBgKey(bg);
  if (explicit !== 'auto') return explicit;

  const { plan, meta, ds } = context;
  const coverBg = normalizeBgKey(plan?.cover?.bg);
  if (coverBg !== 'auto') return coverBg;

  const rawAllowed = ds?.animation_preferences?.backgrounds || meta?.backgrounds || ['paper', 'dark', 'red'];
  const allowed = [...new Set(rawAllowed.map(normalizeBgKey).filter((x) => x !== 'auto'))];
  const allowedPool = allowed.length ? allowed : ['paper', 'dark', 'red'];

  const metaBgMode = normalizeBgKey(meta?.background_mode);
  if (metaBgMode !== 'auto' && meta?.background_mode !== 'preset') {
    return metaBgMode;
  }
  if (allowedPool.length === 1) {
    return allowedPool[0];
  }

  const screens = (plan?.screens || []).filter((s) => !s.cta_platform_outro && s.id !== 'cta');
  if (screens.length) {
    const scores = { paper: 0, dark: 0, red: 0 };
    const counts = { paper: 0, dark: 0, red: 0 };
    let totalWeight = 0;
    for (const sc of screens) {
      const k = normalizeBgKey(sc.bg);
      if (k === 'auto' || !allowedPool.includes(k)) continue;
      const dur = Number(sc.end) > Number(sc.start) ? (Number(sc.end) - Number(sc.start)) : 90;
      scores[k] += dur;
      counts[k] += 1;
      totalWeight += dur;
    }
    const hookBg = normalizeBgKey(screens[0]?.bg);
    const ranked = [...allowedPool]
      .filter((k) => counts[k] > 0)
      .sort((a, b) => {
        if (scores[b] !== scores[a]) return scores[b] - scores[a];
        if (a === hookBg) return -1;
        if (b === hookBg) return 1;
        return 0;
      });
    if (ranked.length) {
      const top = ranked[0];
      const second = ranked[1];
      const topShare = totalWeight > 0 ? scores[top] / totalWeight : 1;
      // If one background clearly dominates the reel, match it; otherwise honor the hook (s1) color!
      if (!second || topShare >= 0.52 || (counts[top] - counts[second] >= 2)) {
        return top;
      }
      if (hookBg !== 'auto' && allowedPool.includes(hookBg)) {
        // On later variants (>1) allow exploring the second dominant reel bg if mixed
        if (variant >= 3 && second && variant % 2 === 1) return second;
        return hookBg;
      }
      return top;
    }
  }

  // Fallback if no scene-plan yet: default to studio dark if dark is first in allowed, else paper
  return allowedPool.includes('paper') ? 'paper' : allowedPool[0];
}

function buildMediaStyleDirective(mediaStyle = 'illustration', bgMode = 'paper', palette = {}) {
  const accentDesc = `${palette.accentName} (${palette.accentHex})`;
  const hlDesc = `${palette.highlightName} (${palette.darkHighlight})`;
  const surfaceBg = bgMode === 'dark' ? palette.darkBg : (bgMode === 'red' ? palette.alertBg : palette.paperBg);

  switch (String(mediaStyle || 'illustration').toLowerCase()) {
    case 'clay':
      return `Sculpted matte 3D claymorphism editorial poster style: rich tactile volumetric focal objects with soft studio rim lighting, subtle drop shadows against ${surfaceBg} with ${palette.patternDesc}, paired with ultra-crisp flat condensed display typography`;
    case 'neon':
      return `Sleek dark-tech cyber-editorial poster style: crisp luminous vector/neon light-stroke objects with controlled localized bloom in ${accentDesc} and ${hlDesc}, set cleanly against ${surfaceBg} with ${palette.patternDesc}`;
    case 'blueprint':
      return `Precision isometric architectural/engineering blueprint poster style: crisp structural schematics, geometric node modules, luminous callout lines in ${accentDesc} and ${hlDesc}, layered over ${surfaceBg} with ${palette.patternDesc}`;
    case 'collage':
      return `Bold tactile editorial cut-paper collage poster style: crisp die-cut layered paper shapes with realistic soft cast shadows, craft paper texture, and bold ink contrast on ${surfaceBg} with ${palette.patternDesc}`;
    case 'ui':
      return `Sharp modern digital product & SaaS editorial poster style: crisp perspective-angled dark UI glass/slate panels (#18181D) with vibrant ${accentDesc} and ${hlDesc} focal accents against ${surfaceBg} with ${palette.patternDesc}`;
    case 'photo':
      return `High-contrast editorial photo-collage poster style: dramatic studio-lit isolated physical objects with subtle magazine halftone print grain and bold ${accentDesc} graphic accents on ${surfaceBg} with ${palette.patternDesc}`;
    case 'minimal':
      return `Bold Swiss brutalist minimalist poster style: razor-sharp architectural geometry, dramatic scale contrast, and crisp negative space on ${surfaceBg} with ${palette.patternDesc}`;
    default:
      return `High-impact modern editorial poster & tactile Risograph screenprint aesthetic: confident ink silhouettes, crisp offset depth, rich tonal contrast in ${accentDesc} and ${hlDesc} against ${surfaceBg} with ${palette.patternDesc}`;
  }
}

export function resolveCoverDiversityOptions({
  slug = '',
  destDir = '',
  stylePath = '',
  title = '',
  headline = '',
  subtitle = '',
  sceneIdea = '',
  bg = 'auto',
  layout = 'auto',
  pose = 'none',
  refArg = '',
  withChar = false,
  outfit = 'turtleneck',
  variant = 0,
}) {
  const history = readCoverHistory();
  const context = loadReelCoverContext({ slug, destDir, stylePath });
  const ds = context.ds || loadDesignStyle(stylePath);
  const characterEnabled = ds?.character_defaults?.enabled !== false;

  const prevMeta = context.prevInboxMeta;
  const effVariant = Number.isFinite(Number(variant)) && Number(variant) > 0
    ? Number(variant)
    : (prevMeta && prevMeta.slug === slug ? (Number(prevMeta.variant || 0)) : 0);
  const prevLayout = prevMeta && prevMeta.slug === slug ? String(prevMeta.layout || '') : '';
  const seed = `${slug}|${title}|${headline}|${sceneIdea}|v=${effVariant}`;

  const layoutKeys = Object.keys(COVER_ARCHETYPES);
  const explicitLayout = layout && layout !== 'auto' && COVER_ARCHETYPES[layout]
    ? layout
    : (context.plan?.cover?.layout && COVER_ARCHETYPES[context.plan.cover.layout] ? context.plan.cover.layout : '');
  const chosenLayout = explicitLayout || pickNonRepeating(
    layoutKeys,
    history.map((h) => h.layout).filter(Boolean),
    `layout:${seed}`,
    prevLayout,
  );

  const rawPose = String(pose || 'none').toLowerCase().trim();
  const rawRef = String(refArg || '').trim();
  const explicitPose = rawPose !== '' && rawPose !== 'none' && rawPose !== 'auto' && Boolean(COVER_POSES[rawPose]);
  const explicitRef = Boolean(rawRef) && rawRef !== 'auto' && rawRef !== 'none';
  const wantsChar = Boolean(withChar) || explicitPose || explicitRef;
  const noRefRequested = !wantsChar || (!characterEnabled && !withChar && !explicitPose && !explicitRef);
  const posePool = Object.keys(COVER_POSES);
  let chosenPose;
  if (noRefRequested) {
    chosenPose = 'none';
  } else if (explicitPose) {
    chosenPose = rawPose;
  } else {
    chosenPose = pickNonRepeating(posePool, history.map((h) => h.pose).filter(Boolean), `pose:${seed}`);
  }
  const includeCharacter = chosenPose !== 'none';

  const chosenBg = inferReelBackground({ bg, context, variant: effVariant });

  let chosenRef = '';
  if (includeCharacter) {
    chosenRef = rawRef || 'auto';
    if (chosenRef === 'auto') {
      const refs = listAvailableCharRefs(outfit);
      if (refs.length) {
        const chosenName = pickNonRepeating(
          refs.map((p) => path.basename(p)),
          history.map((h) => h.ref).filter(Boolean),
          `ref:${seed}`,
        );
        chosenRef = refs.find((p) => path.basename(p) === chosenName) || refs[0];
      } else {
        chosenRef = '';
      }
    } else if (chosenRef && !path.isAbsolute(chosenRef)) {
      chosenRef = path.resolve(ROOT_DIR, chosenRef);
    }
  }

  return {
    layout: chosenLayout,
    pose: chosenPose,
    includeCharacter,
    bg: chosenBg,
    refPath: chosenRef,
    outfit: String(outfit || 'turtleneck').toLowerCase().trim(),
    variant: effVariant,
    context,
  };
}

export function buildCoverPrompt({
  slug = '',
  destDir = '',
  stylePath = '',
  title = '',
  headline = '',
  subtitle = '',
  sceneIdea = '',
  refAttached = false,
  includeCharacter = false,
  bg = 'auto',
  layout = 'hero_object',
  pose = 'none',
  outfit = 'turtleneck',
  context = null,
}) {
  const ctx = context || loadReelCoverContext({ slug, destDir, stylePath });
  const ds = ctx.ds || loadDesignStyle(stylePath);
  const palette = resolveCoverPalette(ds);
  const signals = extractReelVisualSignals(ctx);

  const effectiveTitle = title || ctx.plan?.title || ctx.meta?.title || '';
  const explicitHeadlineSource = signals.explicitCoverHeadline || headline || ctx.meta?.cover_headline || '';
  const safeHeadline = compactCoverHeadline(explicitHeadlineSource, effectiveTitle);
  const safeSub = String(subtitle || signals.explicitCover?.subtitle || '').trim().toUpperCase();
  const highlightWords = pickHeadlineHighlightPhrase(safeHeadline);

  const bgMode = normalizeBgKey(bg) === 'auto'
    ? inferReelBackground({ bg: 'auto', context: ctx, variant: 0 })
    : normalizeBgKey(bg);
  const archSpec = COVER_ARCHETYPES[layout] || COVER_ARCHETYPES.hero_object;
  const hasChar = Boolean(includeCharacter) && String(pose || '').toLowerCase().trim() !== 'none';
  const poseSpec = COVER_POSES[pose] || COVER_POSES.side_lean;
  const cleanOutfit = String(outfit || 'turtleneck').toLowerCase().trim();
  const clothingDesc = OUTFIT_DESCRIPTIONS[cleanOutfit] || OUTFIT_DESCRIPTIONS.turtleneck;

  const sceneDescription = buildContextualSceneDescription({
    title: effectiveTitle,
    headline: safeHeadline,
    sceneIdea,
    signals,
    layout,
    palette,
  });

  const mediaStyleDirective = buildMediaStyleDirective(signals.mediaStyle, bgMode, palette);

  let colorPalette;
  let line1Style;
  let line2Style;
  let bottomFadeBlock;
  if (bgMode === 'dark') {
    colorPalette = `COLOR PALETTE (DARK MODE MATCHING REEL): Rich deep studio dark background (${palette.darkBg}) across the full frame with ${palette.patternDesc}, massive crisp ${palette.darkInk} and electric ${palette.highlightName} (${palette.darkHighlight}) display typography, and high-contrast ${palette.accentName} (${palette.accentHex}) focal lighting & graphics.`;
    line1Style = `massive ultra-bold condensed display typography in crisp ${palette.darkInk} with a sharp ${palette.darkHighlight} or ${palette.accentHex} accent highlight bar behind "${highlightWords}"`;
    line2Style = `clean small restrained subtitle text inside a simple flat ${palette.accentHex} pill`;
    bottomFadeBlock = 'BOTTOM DARK FADE (MANDATORY FOR PLATFORM VIEW COUNTERS): Ensure the bottom 18%–22% of the frame transitions smoothly into a deep dark charcoal/black gradient vignette (#060609 at ~92% opacity along the bottom edge fading upward into transparent), with NO bright cards or shapes near the bottom edge, so white platform view counts remain crisp and readable.';
  } else if (bgMode === 'red') {
    colorPalette = `COLOR PALETTE (ACCENT MODE MATCHING REEL): Bold saturated ${palette.alertBgName} studio background (${palette.alertBg}) across the upper and middle 78% with ${palette.patternDesc}, sharp pure ${palette.alertInk} display typography, high-contrast deep charcoal (#111116) shadows, and vibrant ${palette.highlightName} (${palette.alertHighlight}) focal accents.`;
    line1Style = `massive ultra-bold condensed display typography in crisp ${palette.alertInk} with sharp graphic shadow depth and a bold #111116 or ${palette.alertHighlight} underline/highlight bar behind "${highlightWords}"`;
    line2Style = `clean small restrained ${palette.alertHighlight} text inside a crisp dark #111116 pill`;
    bottomFadeBlock = 'BOTTOM DARK FADE (MANDATORY FOR PLATFORM VIEW COUNTERS): Apply a smooth, soft dark gradient vignette across the bottom 18%–22% of the frame fading seamlessly from deep dark charcoal/black (#09090D at ~90% opacity) along the bottom edge upward into transparent over the accent background, so white platform view counts and UI icons remain crisp and readable.';
  } else {
    colorPalette = `COLOR PALETTE (PAPER MODE MATCHING REEL): Warm tactile studio paper background (${palette.paperBg}) across the upper and middle 78% with ${palette.patternDesc}, massive bold deep ink (${palette.paperInk}) condensed display typography, vibrant ${palette.accentName} (${palette.accentHex}) hero focal accents, and selective ${palette.highlightName} (${palette.darkHighlight}) marker highlights.`;
    line1Style = `massive ultra-bold condensed display typography in deep ink (${palette.paperInk}) with a crisp ${palette.darkHighlight} or ${palette.accentHex} editorial highlight bar behind "${highlightWords}"`;
    line2Style = `clean restrained flat accent pill (${palette.accentHex} or ${palette.paperInk}) with straight horizontal alignment`;
    bottomFadeBlock = 'BOTTOM DARK FADE (MANDATORY FOR PLATFORM VIEW COUNTERS): Apply a smooth, soft dark gradient vignette across the bottom 18%–22% of the frame fading seamlessly from deep dark charcoal/black (#0E0E12 at ~88% opacity) along the bottom edge upward into transparent over the paper background, so white platform view counts and UI icons remain crisp and highly readable at the bottom of the thumbnail.';
  }

  const textBlock = safeSub
    ? `CRITICAL RUSSIAN CYRILLIC TEXT (BOLD CENTERED HERO TYPOGRAPHY, ONLY TEXT IN FRAME): Render ONLY this exact complete headline and 1-line subtitle stacked cleanly in bold condensed uppercase across the center of the 9:16 poster (~38%–62% vertical zone) without cutting off a single word:\nLINE 1 (${line1Style}): "${safeHeadline}"\nLINE 2 (${line2Style}): "${safeSub}"`
    : `CRITICAL RUSSIAN CYRILLIC TEXT (BOLD CENTERED HERO TYPOGRAPHY, ONLY TEXT IN FRAME): Render ONLY this exact complete Russian Cyrillic headline stacked cleanly in 2–4 balanced lines of massive condensed uppercase across the center of the 9:16 poster (~38%–62% vertical zone) without dropping or truncating a single word (${line1Style}): "${safeHeadline}"`;

  const textPurityBlock = safeSub
    ? 'TEXT PURITY (ZERO GIBBERISH): The ONLY readable words anywhere in the entire image are LINE 1 and LINE 2 above. Strictly FORBIDDEN: random filler labels, tiny UI micro-text, fake captions, price stickers, watermarks, or gibberish letters inside illustrated objects.'
    : 'TEXT PURITY (ZERO GIBBERISH): The ONLY readable words anywhere in the entire image is that exact centered headline above. Strictly FORBIDDEN: random filler labels, secondary subtitles, tiny UI micro-text, fake captions, speech bubbles, or gibberish letters inside illustrated objects.';

  const calmRule = 'Calm, composed, natural confident facial expression with a relaxed closed mouth or subtle slight smirk (STRICTLY NO exaggerated emotions, NO open-mouth shock, NO surprised/raised eyebrows, NO shouting or cartoonish grimaces).';

  const charBlock = hasChar
    ? (refAttached
        ? `CHARACTER: IDENTITY & CLOTHING FROM ATTACHED REFERENCE: Preserve the identity, facial features, proportions, colors and clothing of the supplied character. Use this new pose and framing: ${poseSpec} ${calmRule}`
        : `CHARACTER: Include a stylized minimalist 2D editorial tech creator character wearing ${clothingDesc}, clean flat cel shading and crisp lines. POSE & FRAMING: ${poseSpec} ${calmRule}`)
    : 'NO CHARACTER: Pure minimalist editorial poster without any human speaker portrait or talking-head avatar in the frame — let the dramatic focal visual metaphor and giant centered typography carry the hook.';

  const brandName = ds?.brand?.name || 'brand';

  return [
    'Generate a single vertical 9:16 portrait image immediately (do NOT ask questions or ask for reference files). Full bleed edge-to-edge editorial poster with NO white outer borders or phone frames.',
    `VISUAL STYLE: Scroll-stopping modern vertical Reels cover poster in ${brandName} aesthetic — ${mediaStyleDirective}. Strong dramatic scale, unmistakable visual hook at small feed-grid thumbnail size, bold depth, and zero clip-art boredom.`,
    hasChar ? archSpec.composition : (archSpec.compositionNoChar || archSpec.composition),
    colorPalette,
    `HERO VISUAL METAPHOR (SCROLL-STOPPING & SPECIFIC TO THIS VIDEO): ${sceneDescription}`,
    bottomFadeBlock,
    charBlock,
    hasChar
      ? 'COMPOSITION & SAFE ZONES (CENTERED TEXT RULE): The centered Russian headline MUST sit strictly in the middle band (~38%–62% vertical band so it stays 100% readable inside the central 1:1 / 4:5 Instagram Reels profile grid crop). Keep clean breathing room around letters and keep key elements inside safe margins (8% top, 14% bottom, 8% sides).'
      : 'COMPOSITION & SAFE ZONES (1:1 / 4:5 GRID CROP SAFE): All lines of the Russian headline MUST sit inside the central vertical band (~38%–62% height) with generous side margins (at least 8% from left/right edges) so nothing is clipped in the 1:1 / 4:5 profile grid crop. Keep the lower 18%–22% smooth and dark for view counters.',
    textBlock,
    textPurityBlock,
    hasChar
      ? 'STRICT CONSTRAINTS: High-impact scroll-stopping editorial craft, crisp accurate Russian Cyrillic spelling with ZERO typos, NO emojis, NO watermarks, NO UI chrome.'
      : 'STRICT CONSTRAINTS: High-impact scroll-stopping editorial craft — bold, memorable, visually tied to the video topic (NOT a dull generic placeholder icon). Crisp accurate Russian Cyrillic spelling with ZERO typos, NO emojis, NO watermarks, NO UI chrome, and NO human portrait.',
  ].join('\n\n');
}
