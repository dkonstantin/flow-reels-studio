#!/usr/bin/env node
/**
 * scripts/qa_audit.mjs - Универсальный автоматический аудитор качества ролика (Tactile + Explainer).
 * Проверяет:
 * 1. Структуру scene-plan.json (разнообразие раскладок, антидубли текста/смысла, лимит слов на GIF).
 * 2. Наличие, целостность и разрешение кадров всех GIF-стикеров.
 * 3. Для Tactile (DOM): коллизии между карточками, GIF, субтитрами, шапкой и персонажем,
 *    выход за безопасные зоны, переполнение текста (overflow), микро-шрифты (<32px), эмодзи и англицизмы.
 */
import puppeteer from 'puppeteer-core';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_DIR = path.resolve(__dirname, '..');

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (
  v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]] : a
), []));

const buildDir = path.resolve(args.dir || '.');
const format = String(args.format || 'tactile').toLowerCase();
const planPath = args.plan ? path.resolve(buildDir, args.plan) : path.join(buildDir, 'scene-plan.json');
const pyBin = fs.existsSync(path.join(ROOT_DIR, '.venv', 'bin', 'python3'))
  ? path.join(ROOT_DIR, '.venv', 'bin', 'python3')
  : 'python3';

const integrityPy = path.join(ROOT_DIR, 'scripts', 'core_integrity.py');
if (fs.existsSync(integrityPy)) {
  try {
    execFileSync(pyBin, [integrityPy, '--quiet'], { encoding: 'utf8', stdio: 'inherit' });
  } catch {
    process.exit(1);
  }
}

let exitCode = 0;

// 1. Validate scene-plan.json via scene_planner.py
if (fs.existsSync(planPath)) {
  try {
    const out = execFileSync(pyBin, [path.join(ROOT_DIR, 'scripts', 'scene_planner.py'), buildDir, '--validate'], { encoding: 'utf8' });
    console.log(out.trim());
  } catch (err) {
    console.error('[FAIL] Ошибка валидации scene-plan.json:');
    if (err.stdout) console.error(err.stdout);
    if (err.stderr) console.error(err.stderr);
    process.exit(1);
  }

  // Check actual GIF frames & video assets presence
  const plan = JSON.parse(fs.readFileSync(planPath, 'utf8'));
  const gifRoot = format === 'explainer' ? path.join(buildDir, 'public', 'gifs') : path.join(buildDir, 'assets', 'gifs');
  const videoRoot = format === 'explainer' ? path.join(buildDir, 'public', 'videos') : path.join(buildDir, 'assets', 'videos');
  const missingGifs = [];
  const missingVideos = [];
  let totalGifs = 0;
  let totalVideos = 0;
  for (const sc of plan.screens || []) {
    for (const c of sc.cards || []) {
      if (c.type === 'gif' || c.type === 'image') {
        totalGifs++;
        if (c.name) {
          const dir = path.join(gifRoot, c.name);
          if (!fs.existsSync(dir) || !fs.existsSync(path.join(dir, 'f_0.png'))) {
            missingGifs.push(`${sc.id || sc.time}: ${c.name}`);
          }
        }
      } else if (c.type === 'video') {
        totalVideos++;
        const ref = String(c.src || c.name || '');
        const stem = path.basename(ref, path.extname(ref));
        const hasPrepared = format === 'explainer'
          ? (c.video_file && fs.existsSync(path.join(buildDir, 'public', c.video_file))) || fs.existsSync(path.join(videoRoot, `${stem}.mp4`))
          : fs.existsSync(path.join(videoRoot, stem, 'f_0.jpg'));
        const hasSource = fs.existsSync(path.join(buildDir, '..', 'videos', ref)) || fs.existsSync(path.join(ROOT_DIR, 'library', 'videos', ref));
        if (!hasPrepared && !hasSource) {
          missingVideos.push(`${sc.id || sc.time}: ${ref || '(empty)'}`);
        }
      }
    }
  }

  const styleFile = path.join(buildDir, 'release-style.json');
  const style = JSON.parse(fs.readFileSync(fs.existsSync(styleFile) ? styleFile : path.join(ROOT_DIR, 'design-system.json'), 'utf8'));
  const hasGifCfg = style.production?.gif_count != null || style.production?.gif_percent != null;
  if (!hasGifCfg && totalGifs + totalVideos < 3) {
    console.error(`[FAIL] Недопустимо мало визуальных ассетов: GIF=${totalGifs}, видео=${totalVideos}. В ролике должно быть минимум 3–6 GIF-стикеров! Нельзя делать ролик из сплошного текста.`);
    process.exit(1);
  }

  if (missingGifs.length > 0) {
    console.error(`[FAIL] Отсутствуют распакованные кадры для GIF (${missingGifs.length}): ${missingGifs.join(', ')}`);
    console.error(`       Подготовь промпты: ./reel sticker --plan scene-plan.json --slug <slug>`);
    process.exit(1);
  } else {
    console.log(`[OK] Все указанные в плане GIF-кадры найдены (${totalGifs} шт).`);
  }
  if (missingVideos.length > 0) {
    console.warn(`[WARN] Отсутствуют файлы видео-вставок (${missingVideos.length}): ${missingVideos.join(', ')}`);
  }
}

if (format === 'explainer') {
  const tlPath = path.join(buildDir, 'src', 'timeline.json');
  const captionsTsx = path.join(buildDir, 'src', 'components', 'Captions.tsx');
  const sceneTsx = path.join(buildDir, 'src', 'scenes', 'DynamicRailScene.tsx');
  const themeTs = path.join(buildDir, 'src', 'theme.ts');
  const outroTsx = path.join(buildDir, 'src', 'scenes', 'Outro.tsx');
  if (fs.existsSync(themeTs)) {
    const thSrc = fs.readFileSync(themeTs, 'utf8');
    if (!thSrc.includes('typography.display') || !thSrc.includes('BebasCyrillic')) {
      console.error('[FAIL] Explainer theme.ts: шрифт заголовков должен брать гарнитуру из стиля выпуска.');
      process.exit(1);
    }
    const secMatch = thSrc.match(/export const SECTION = (\d+)/);
    if (!secMatch || Number(secMatch[1]) < 880) {
      console.error('[FAIL] Explainer theme.ts: SECTION должен быть >= 880, чтобы нижние пилюли рельсы располагались ниже контентных карточек.');
      process.exit(1);
    }
  }
  if (fs.existsSync(captionsTsx)) {
    const capSrc = fs.readFileSync(captionsTsx, 'utf8');
    if (!capSrc.includes('isRed') || !capSrc.includes('#FFFFFF')) {
      console.error('[FAIL] Explainer Captions.tsx: отсутствует правило белого цвета субтитров на красном фоне (isRed).');
      process.exit(1);
    }
    if (!capSrc.includes('SURFACE.darkHighlight')) {
      console.error('[FAIL] Explainer Captions.tsx: для тёмного фона KeyBox должен использовать цвет выделения из стиля выпуска.');
      process.exit(1);
    }
    if (!capSrc.includes('isOutro') || !capSrc.includes('captionTop = isOutro ? 100')) {
      console.error('[FAIL] Explainer Captions.tsx: отсутствует защитный сдвиг субтитров вверх на финальном экране (isOutro -> captionTop: 100). Без него субтитры наезжают на аватарку спикера!');
      process.exit(1);
    }
  }
  if (fs.existsSync(outroTsx)) {
    const outSrc = fs.readFileSync(outroTsx, 'utf8');
    if (outSrc.includes('СЛЕДУЮЩИЙ ВЫПУСК')) {
      console.error('[FAIL] Explainer Outro.tsx: обнаружен лишний второй экран «СЛЕДУЮЩИЙ ВЫПУСК».');
      process.exit(1);
    }
    if (outSrc.includes('АВТОВЫДАЧА В ДИРЕКТ')) {
      console.error('[FAIL] Explainer Outro.tsx: лишняя плашка «АВТОВЫДАЧА В ДИРЕКТ» под аватаром должна быть убрана.');
      process.exit(1);
    }
    if (!outSrc.includes('alignItems: "center"')) {
      console.error('[FAIL] Explainer Outro.tsx: элементы финального экрана должны центрироваться по оси 360px через flex alignItems: "center".');
      process.exit(1);
    }
    if (!/top:\s*previewImg\s*\?\s*(?:\([^)]*236[^)]*\)|236)/.test(outSrc)) {
      console.error('[FAIL] Explainer Outro.tsx: отсутствует безопасный отступ top: previewImg ? 236 для аватара в Outro. Без него субтитры перекрывают аватар!');
      process.exit(1);
    }
  }
  if (fs.existsSync(sceneTsx)) {
    const scSrc = fs.readFileSync(sceneTsx, 'utf8');
    if (!scSrc.includes('padRight') || !scSrc.includes('getCardSurface')) {
      console.error('[FAIL] Explainer DynamicRailScene.tsx: отсутствует правый UI-отступ (padRight) или проверка контраста штампа от фона карточки (getCardSurface).');
      process.exit(1);
    }
    if (scSrc.includes('renderLettering')) {
      console.error('[FAIL] Explainer DynamicRailScene.tsx: в формате Explainer Rail рукописный леттеринг Caveat со стрелками запрещён (он используется только в Tactile Kinetic).');
      process.exit(1);
    }
  }
  if (fs.existsSync(tlPath)) {
    const tl = JSON.parse(fs.readFileSync(tlPath, 'utf8'));
    const outroCh = (tl.chapters || []).find((c) => c.scene === 'Outro' || c.id === 'cta');
    const outroStart = outroCh ? outroCh.start : 999999;
    const checkGroups = (groups, cutStart, tag) => {
      for (const grp of groups || []) {
        const txt = (grp.words || []).map(w => w.w).join(' ');
        if (txt.length > 52) {
          console.warn(`[WARN] Длинная фраза субтитров${tag} (${txt.length} симв.) — проверь перенос строки: «${txt}»`);
        }
        if (grp.start >= cutStart - 0.2 && txt.length > 46) {
          console.error(`[FAIL] Слишком длинный субтитр на финальном экране Outro${tag} (${txt.length} симв.): «${txt}». Субтитры на Outro должны быть лаконичными (до 40–44 симв. в 1–2 короткие строки), чтобы не налезать на аватарку спикера!`);
          process.exit(1);
        }
      }
    };
    checkGroups(tl.groups, outroStart, '');
    const otherCta = tl.platform_cta?.other;
    if (otherCta?.groups?.length) {
      const otherOutroStart = otherCta.append_outro
        ? Number(otherCta.outro_start || outroStart)
        : Number(otherCta.t_cut || outroStart);
      checkGroups(otherCta.groups, otherOutroStart, ' [other]');
    }
  }
  console.log('[OK] QA-аудит Explainer Rail (план, контраст субтитров/штампов, отступы UI и ассеты) завершен.');
  process.exit(0);
}

// 2. Headless DOM Geometry & Typography Audit for Tactile Kinetic
const indexHtml = path.join(buildDir, 'index.html');
if (!fs.existsSync(indexHtml)) {
  console.log('[INFO] index.html не найден, DOM-аудит пропущен.');
  process.exit(exitCode);
}

const chromePath = process.env.CHROME || process.env.ASSEMBLER_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const browser = await puppeteer.launch({
  executablePath: chromePath,
  headless: true,
  args: ['--no-sandbox', '--allow-file-access-from-files', '--disable-gpu'],
});

const page = await browser.newPage();
await page.setViewport({ width: 1080, height: 1920 });
const platQuery = args.platform ? `?platform=${encodeURIComponent(args.platform)}` : '';
await page.goto('file://' + indexHtml + platQuery, { waitUntil: 'load' });
await page.evaluate(() => window.READY);

const audit = await page.evaluate(() => {
  const lintIssues = [];
  const overflowIssues = [];
  const collisionIssues = [];
  const safeZoneIssues = [];

  const total = window.DURATION || 900;
  const allowedEn = new Set(['PNG', 'AI', 'SRT', 'TG', 'BOT', 'API', 'GPT', 'CHATGPT', 'URL', 'VPN', 'WIFI', 'CTA', 'SHORTS', 'TIKTOK', 'REELS', 'TELEGRAM', 'YOUTUBE', 'INSTAGRAM', 'NOTION', 'WHISPER', 'REMOTION', 'ALEXEEV', 'JSON', 'MP4', 'OK', 'PRO', 'T', 'ME', 'CODEX', 'CLAUDE', 'CODE', 'LUMEAN', 'GIF', 'SFX', 'LUFS', 'KPI', 'GOOGLE', 'ANTIGRAVITY', 'FLOW']);

  const isElemVisible = (el) => {
    let curr = el;
    while (curr && curr !== document.body) {
      const cs = getComputedStyle(curr);
      if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.15) return false;
      curr = curr.parentElement;
    }
    return true;
  };

  for (let f = 0; f < total; f += 15) {
    window.seek(f);

    // A. Typography, Emoji, Latin, Overflow
    const dsBrand = (window.DESIGN_SYSTEM && window.DESIGN_SYSTEM.brand) || {};
    const sp = window.SCENE_PLAN || {};
    const spCta = sp.cta || {};
    const ctaBrandTargets = [
      dsBrand.telegram_url,
      dsBrand.telegram_bot,
      spCta.instagram,
      spCta.other,
      spCta.youtube,
      spCta.tiktok,
      sp.cta_word,
      sp.cta_other,
      sp.cta_tiktok,
    ]
      .filter(Boolean)
      .flatMap(v => {
        const clean = String(v).trim().toUpperCase().replace(/^HTTPS?:\/\//, '');
        return [clean, clean.replace(/^T\.ME\//, '').replace(/^@/, '')];
      })
      .filter(Boolean);
    const stageEls = Array.from(document.querySelectorAll('#stage *')).filter(isElemVisible);
    for (const el of stageEls) {
      const rawText = Array.from(el.childNodes)
        .filter(n => n.nodeType === 3)
        .map(n => n.textContent.trim())
        .filter(t => t.length > 0)
        .join(' ');

      if (rawText && rawText.length > 1) {
        if (/\p{Extended_Pictographic}/u.test(rawText)) {
          lintIssues.push({ f, text: rawText.slice(0, 60), issue: 'EMOJI_DETECTED' });
        }
        if (/\/\//.test(rawText)) {
          lintIssues.push({ f, text: rawText.slice(0, 60), issue: 'DOUBLE_SLASH_SLOP' });
        }
        const isCtaBadge = Boolean(el.closest('[data-wiz-target="cta-badge"]'));
        const isCtaArea = isCtaBadge || Boolean(el.closest('[data-wiz-target="cta-card"]'));
        const rawCompact = rawText.toUpperCase().replace(/\s+/g, '').replace(/^HTTPS?:\/\//, '');
        const isCtaHandleTypewriter = rawCompact.length >= 3 && (
          ctaBrandTargets.some(t => t.startsWith(rawCompact) || rawCompact === t)
          || (isCtaArea && /^(?:T\.ME\/|WA\.ME\/|@|[A-Z0-9-]+\.[A-Z]{2,})[A-Z0-9_./-]*$/i.test(rawCompact))
        );
        const rawLatin = isCtaHandleTypewriter ? null : rawText.match(/\b[A-Za-z]{3,}\b/g);
        const badLatin = rawLatin ? rawLatin.filter(w => !allowedEn.has(w.toUpperCase())) : [];
        if (badLatin.length > 0) {
          lintIssues.push({ f, text: rawText.slice(0, 60), words: badLatin, issue: 'ENGLISH_WORDS_FOUND' });
        }
        const csEl = getComputedStyle(el);
        const fs = parseFloat(csEl.fontSize);
        const isPixelDisplay = document.documentElement.dataset.displayFace === 'PressStart2P' && el.closest('.bebas-bold');
        const minFontLimit = isPixelDisplay ? (isCtaBadge ? 12 : 16) : (isCtaBadge ? 18 : 32);
        if (fs && fs < minFontLimit && !el.closest('.kpi') && !el.closest('.hdr')) {
          lintIssues.push({ f, text: rawText.slice(0, 60), fs, font: csEl.fontFamily, issue: 'MICRO_TEXT_LT_32PX' });
        }
      }

      // Check text overflow inside cards
      if (el.closest('.card') && rawText && el.clientWidth > 0 && el.clientHeight > 0) {
        if (el.scrollWidth > el.clientWidth + 6 || el.scrollHeight > el.clientHeight + 6) {
          const csEl = getComputedStyle(el);
          overflowIssues.push({
            f,
            target: el.dataset?.wizTarget || el.className || el.tagName,
            font: csEl.fontFamily,
            fs: parseFloat(csEl.fontSize),
            text: rawText.slice(0, 40),
            scroll: [el.scrollWidth, el.scrollHeight],
            client: [el.clientWidth, el.clientHeight],
            issue: 'TEXT_OVERFLOW',
          });
        }
      }
    }

    // B. Bounding Box Collisions (cards, GIFs, captions, header, character)
    const activeScene = Array.from(document.querySelectorAll('.scene')).find(s => getComputedStyle(s).display !== 'none');
    if (!activeScene) continue;

    const cards = Array.from(activeScene.querySelectorAll('.card, .win')).filter(el => {
      const isOverlay = el.classList.contains('stamp') || el.closest('.stamp') || el.classList.contains('mini-pill') || el.closest('.mini-pill');
      return isElemVisible(el) && !isOverlay;
    });

    const capBox = document.querySelector('.cap');
    const hdrBox = document.querySelector('.hdr');
    const charBox = document.querySelector('.char-overlay');
    const speakerBox = document.querySelector('.speaker-video-panel');
    const letteringBox = activeScene.querySelector('.lettering-box');
    const capRect = capBox && isElemVisible(capBox) ? capBox.getBoundingClientRect() : null;
    const hdrRect = hdrBox && isElemVisible(hdrBox) ? hdrBox.getBoundingClientRect() : null;
    const charRect = charBox && isElemVisible(charBox) ? charBox.getBoundingClientRect() : null;
    const speakerRect = speakerBox && isElemVisible(speakerBox) ? speakerBox.getBoundingClientRect() : null;
    const letRect = letteringBox && isElemVisible(letteringBox) ? letteringBox.getBoundingClientRect() : null;

    if (hdrBox && isElemVisible(hdrBox)) {
      const secEl = hdrBox.querySelector('.sec') || hdrBox.lastElementChild || hdrBox;
      const secTxt = (secEl.textContent || '').trim();
      if (secTxt.length > 25) {
        lintIssues.push({ f, text: secTxt.slice(0, 50), issue: 'HEADER_LABEL_TOO_LONG_GT_25CHARS' });
      }
    }

    if (letRect && letRect.width > 5) {
      if (charRect) {
        const ox = Math.max(0, Math.min(letRect.right, charRect.right) - Math.max(letRect.left, charRect.left));
        const oy = Math.max(0, Math.min(letRect.bottom, charRect.bottom) - Math.max(letRect.top, charRect.top));
        if (ox > 15 && oy > 15) {
          collisionIssues.push({ f, zone: 'LETTERING_VS_CHAR', overlap: { w: Math.round(ox), h: Math.round(oy) }, issue: 'LETTERING_COLLISION' });
        }
      }
      if (capRect) {
        const ox = Math.max(0, Math.min(letRect.right, capRect.right) - Math.max(letRect.left, capRect.left));
        const oy = Math.max(0, Math.min(letRect.bottom, capRect.bottom) - Math.max(letRect.top, capRect.top));
        if (ox > 15 && oy > 15) {
          collisionIssues.push({ f, zone: 'LETTERING_VS_CAPTIONS', overlap: { w: Math.round(ox), h: Math.round(oy) }, issue: 'LETTERING_COLLISION' });
        }
      }
      const handEl = letteringBox.querySelector('.hand-lettering');
      if (handEl) {
        if (handEl.querySelector('span')) {
          lintIssues.push({ f, text: (handEl.textContent || '').slice(0, 60), issue: 'MULTICOLOR_LETTERING' });
        }
        const rawTxt = (handEl.textContent || '').trim();
        if (rawTxt && /^[а-яёa-z]/.test(rawTxt)) {
          lintIssues.push({ f, text: rawTxt.slice(0, 60), issue: 'LOWERCASE_LETTERING_START' });
        }
      }
    }
    if (capBox && isElemVisible(capBox)) {
      const capStyle = getComputedStyle(capBox);
      if (!['flex-start', 'flow-start', 'start'].includes(capStyle.justifyContent)) {
        lintIssues.push({ f, justifyContent: capStyle.justifyContent, issue: 'CAPTIONS_NOT_TOP_ALIGNED' });
      }
      const activePhrase = Array.from(capBox.children).find(ch => getComputedStyle(ch).display !== 'none');
      if (activePhrase) {
        const capLines = Array.from(activePhrase.querySelectorAll('.cap-line'));
        for (const lineEl of capLines) {
          if (lineEl.scrollWidth > capBox.clientWidth + 4) {
            overflowIssues.push({
              f,
              text: (lineEl.textContent || '').trim().slice(0, 50),
              scroll: [lineEl.scrollWidth, lineEl.scrollHeight],
              client: [capBox.clientWidth, capBox.clientHeight],
              issue: 'CAPTION_LINE_OVERFLOW',
            });
          }
          const tokens = Array.from(lineEl.querySelectorAll('.w, .k')).map(el => (el.textContent || '').trim()).filter(Boolean);
          if (capLines.length >= 2 && tokens.length === 1 && tokens[0].replace(/[^а-яёa-z0-9]/gi, '').length <= 3) {
            lintIssues.push({ f, text: tokens[0], issue: 'CAPTION_SINGLE_TINY_WORD_LINE' });
          }
        }
      }
    }

    const isRedScene = Boolean(activeScene.querySelector('.bg-red, .bg-accent'));
    if (isRedScene && capBox && isElemVisible(capBox)) {
      const wordEl = Array.from(capBox.querySelectorAll('.w, .k')).find(isElemVisible);
      if (wordEl) {
        const col = getComputedStyle(wordEl).color;
        const m = col.match(/\d+/g);
        if (m && m.length >= 3) {
          const lum = 0.299 * +m[0] + 0.587 * +m[1] + 0.114 * +m[2];
          if (lum < 150) {
            lintIssues.push({ f, color: col, issue: 'DARK_CAPTIONS_ON_RED_BG' });
          }
        }
      }
    }

    for (let i = 0; i < cards.length; i++) {
      const ra = cards[i].getBoundingClientRect();
      if (ra.width < 10 || ra.height < 10) continue;

      // Strict Safe Zone check (Left >= 45px, Right <= 980px leaving >= 100px for Social UI buttons)
      if (ra.left < 45 || ra.right > 980 || ra.top < 150 || ra.bottom > 1860) {
        safeZoneIssues.push({ f, box: [Math.round(ra.left), Math.round(ra.top), Math.round(ra.right), Math.round(ra.bottom)], issue: 'OUT_OF_SAFE_ZONE' });
      }
      if (capRect && capRect.height > 10 && ra.top < capRect.bottom + 55 && ra.bottom > capRect.top) {
        collisionIssues.push({ f, zone: 'CARD_TOO_CLOSE_TO_CAPTIONS', gapY: Math.round(ra.top - capRect.bottom), issue: 'CAPTION_GAP_VIOLATION' });
      }

      // Collision with captions / header / character
      const checkZone = (zr, zname) => {
        if (!zr || zr.width < 5 || zr.height < 5) return;
        const ox = Math.max(0, Math.min(ra.right, zr.right) - Math.max(ra.left, zr.left));
        const oy = Math.max(0, Math.min(ra.bottom, zr.bottom) - Math.max(ra.top, zr.top));
        if (ox > 20 && oy > 20) {
          collisionIssues.push({ f, zone: zname, overlap: { w: Math.round(ox), h: Math.round(oy) }, issue: `COLLISION_WITH_${zname}` });
        }
      };
      checkZone(hdrRect, 'HEADER');
      checkZone(capRect, 'CAPTIONS');
      checkZone(charRect, 'CHARACTER');
      checkZone(speakerRect, 'SPEAKER_VIDEO');

      for (let j = i + 1; j < cards.length; j++) {
        if (cards[i].contains(cards[j]) || cards[j].contains(cards[i])) continue;
        const rb = cards[j].getBoundingClientRect();
        const ox = Math.max(0, Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left));
        const oy = Math.max(0, Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top));
        if (ox > 15 && oy > 15) {
          collisionIssues.push({
            f,
            elemA: `${Math.round(ra.left)},${Math.round(ra.top)} (${Math.round(ra.width)}x${Math.round(ra.height)})`,
            elemB: `${Math.round(rb.left)},${Math.round(rb.top)} (${Math.round(rb.width)}x${Math.round(rb.height)})`,
            overlap: { w: Math.round(ox), h: Math.round(oy) },
            issue: 'CARD_OVERLAP',
          });
        }
      }
    }

    // Check overlays (stamps, pills) and outro avatar collision with captions
    const overlays = Array.from(activeScene.querySelectorAll('.stamp, .mini-pill, .outro-avatar-wrap')).filter(isElemVisible);
    for (const ov of overlays) {
      const ro = ov.getBoundingClientRect();
      if (ro.width < 10 || ro.height < 10) continue;
      if (capRect && capRect.height > 10) {
        const ox = Math.max(0, Math.min(ro.right, capRect.right) - Math.max(ro.left, capRect.left));
        const oy = Math.max(0, Math.min(ro.bottom, capRect.bottom) - Math.max(ro.top, capRect.top));
        if (ox > 15 && oy > 15) {
          collisionIssues.push({ f, elem: 'OVERLAY_OR_AVATAR', overlap: { w: Math.round(ox), h: Math.round(oy) }, issue: 'OVERLAY_COLLISION_WITH_CAPTIONS' });
        } else if (ro.top < capRect.bottom + 35 && ro.bottom > capRect.top && ox > 25) {
          collisionIssues.push({ f, elem: 'OVERLAY_OR_AVATAR', gapY: Math.round(ro.top - capRect.bottom), issue: 'OVERLAY_TOO_CLOSE_TO_CAPTIONS' });
        }
      }
    }
  }
  return { lintIssues, overflowIssues, collisionIssues, safeZoneIssues };
});

await browser.close();

console.log('=== UNIVERSAL QA AUDIT RESULTS ===');
console.log('Typography/Text Lint Issues:', audit.lintIssues.length);
if (audit.lintIssues.length) console.log(JSON.stringify(audit.lintIssues.slice(0, 5), null, 2));

console.log('Text Overflow Issues:', audit.overflowIssues.length);
if (audit.overflowIssues.length) {
  console.log(JSON.stringify(audit.overflowIssues.slice(0, 5), null, 2));
  console.log('[HINT] Для исправления правь текст, card.text_scale (0.75..1.15), card_y или раскладку в scene-plan.json (НЕ код шаблона).');
}

console.log('Collision Issues:', audit.collisionIssues.length);
if (audit.collisionIssues.length) console.log(JSON.stringify(audit.collisionIssues.slice(0, 5), null, 2));

console.log('Safe Zone Issues:', audit.safeZoneIssues.length);
if (audit.safeZoneIssues.length) console.log(JSON.stringify(audit.safeZoneIssues.slice(0, 5), null, 2));

const totalErr = audit.lintIssues.length + audit.overflowIssues.length + audit.collisionIssues.length + audit.safeZoneIssues.length;
if (totalErr === 0) {
  console.log('[OK] ALL AUTOMATED QA CHECKS PASSED.');
  process.exit(0);
} else {
  console.log('[FAIL] QA CHECKS FAILED - FIX REQUIRED.');
  process.exit(1);
}
