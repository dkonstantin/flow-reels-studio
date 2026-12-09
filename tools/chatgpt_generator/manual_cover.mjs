#!/usr/bin/env node
/**
 * tools/chatgpt_generator/manual_cover.mjs
 * Генератор промптов для вертикальных обложек 9:16 и импортер готовых файлов (без браузерной автоматизации).
 */

import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

import {
  ROOT_DIR,
  buildCoverPrompt,
  compactCoverHeadline,
  distillMinimalCoverScene,
  extractReelVisualSignals,
  recordCoverHistory,
  resolveCoverDiversityOptions,
} from './cover_plan.mjs';

function findLatestImageInInbox(inboxDir) {
  if (!fs.existsSync(inboxDir)) return null;
  const exts = new Set(['.png', '.jpg', '.jpeg', '.webp']);
  const files = fs.readdirSync(inboxDir)
    .map((name) => path.join(inboxDir, name))
    .filter((filePath) => {
      try {
        return fs.statSync(filePath).isFile() && exts.has(path.extname(filePath).toLowerCase());
      } catch (_) {
        return false;
      }
    })
    .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
  return files[0] || null;
}

function normalizeCoverImage(srcFile, outFile) {
  const absSrc = path.resolve(srcFile);
  if (!fs.existsSync(absSrc)) {
    throw new Error(`Исходный файл обложки не найден: ${absSrc}`);
  }
  const absOut = path.resolve(outFile);
  fs.mkdirSync(path.dirname(absOut), { recursive: true });

  const pyBin = fs.existsSync(path.join(ROOT_DIR, '.venv', 'bin', 'python3'))
    ? path.join(ROOT_DIR, '.venv', 'bin', 'python3')
    : 'python3';

  const pyNormalize = `
from PIL import Image, ImageOps
im = Image.open(${JSON.stringify(absSrc)}).convert("RGB")
w, h = im.size
target_w, target_h = 1080, 1920
if w > h:
    bg = ImageOps.fit(im, (target_w, target_h), method=Image.Resampling.LANCZOS)
    fg = ImageOps.contain(im, (target_w, target_h), method=Image.Resampling.LANCZOS)
    bg.paste(fg, ((target_w - fg.width)//2, (target_h - fg.height)//2))
    out = bg
else:
    out = ImageOps.fit(im, (target_w, target_h), method=Image.Resampling.LANCZOS, centering=(0.5, 0.5))
out.save(${JSON.stringify(absOut)}, format="PNG", optimize=True)
print(f"SAVED {out.size[0]}x{out.size[1]} (from {w}x{h})")
`;
  const normOut = execFileSync(pyBin, ['-c', pyNormalize], { encoding: 'utf8' }).trim();
  console.log(`[OK] ${normOut} -> ${absOut}`);
  return absOut;
}

function main() {
  const args = process.argv.slice(2);
  let outPath = '';
  let destDir = '';
  let slug = '';
  let promptText = '';
  let headline = '';
  let subtitle = '';
  let sceneIdea = '';
  let title = '';
  let bg = 'auto';
  let layout = 'auto';
  let pose = 'none';
  let refArg = '';
  let withChar = false;
  let outfit = 'turtleneck';
  let variant = null;
  let importPath = null;
  let importAuto = false;

  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--out' && args[i + 1]) outPath = args[++i];
    else if (args[i] === '--dest' && args[i + 1]) destDir = args[++i];
    else if (args[i] === '--slug' && args[i + 1]) slug = args[++i];
    else if (args[i] === '--prompt' && args[i + 1]) promptText = args[++i];
    else if (args[i] === '--headline' && args[i + 1]) headline = args[++i];
    else if (args[i] === '--subtitle' && args[i + 1]) subtitle = args[++i];
    else if (args[i] === '--scene' && args[i + 1]) sceneIdea = args[++i];
    else if (args[i] === '--title' && args[i + 1]) title = args[++i];
    else if (args[i] === '--bg' && args[i + 1]) bg = args[++i];
    else if (args[i] === '--layout' && args[i + 1]) layout = args[++i];
    else if (args[i] === '--pose' && args[i + 1]) pose = args[++i];
    else if (args[i] === '--ref' && args[i + 1]) refArg = args[++i];
    else if (args[i] === '--outfit' && args[i + 1]) outfit = args[++i];
    else if (args[i] === '--variant' && args[i + 1]) variant = Number(args[++i]);
    else if (args[i] === '--with-char') withChar = true;
    else if (args[i] === '--no-ref') { withChar = false; pose = 'none'; refArg = ''; }
    else if (args[i] === '--import') {
      const next = args[i + 1];
      if (next && !next.startsWith('--')) {
        importPath = args[++i];
      } else {
        importAuto = true;
      }
    }
  }

  const inboxDir = destDir
    ? path.join(destDir, 'cover-inbox')
    : (outPath ? path.join(path.dirname(outPath), 'cover-inbox') : '');
  const metaPath = inboxDir ? path.join(inboxDir, 'meta.json') : '';

  if (importPath || importAuto) {
    if (!outPath) {
      throw new Error('Для режима --import требуется указать --out path/to/cover_9x16.png');
    }
    const sourceFile = importPath || (inboxDir ? findLatestImageInInbox(inboxDir) : null);
    if (!sourceFile) {
      throw new Error(`Файл обложки не найден. Положите PNG/JPG в ${inboxDir || 'cover-inbox'} или передайте путь: --import /path/to/cover.png`);
    }

    const saved = normalizeCoverImage(sourceFile, outPath);

    let savedMeta = {};
    if (metaPath && fs.existsSync(metaPath)) {
      try {
        savedMeta = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      } catch (_) {}
    }

    recordCoverHistory({
      out: path.basename(saved),
      slug: slug || savedMeta.slug || path.basename(path.dirname(path.dirname(saved))) || path.basename(saved),
      title: savedMeta.title || title || '',
      headline: savedMeta.headline || compactCoverHeadline(headline, title) || '',
      bg: savedMeta.bg || (bg !== 'auto' ? bg : 'paper'),
      layout: savedMeta.layout || layout || 'hero_object',
      pose: savedMeta.pose || pose || 'none',
      outfit: savedMeta.outfit || outfit || 'turtleneck',
      ref: savedMeta.ref || (refArg && refArg !== 'auto' ? path.basename(refArg) : 'none'),
    });
    return;
  }

  let prevVariant = 0;
  if (metaPath && fs.existsSync(metaPath)) {
    try {
      const prev = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (!slug || prev?.slug === slug) {
        prevVariant = Number(prev?.variant || 0) + 1;
      }
    } catch (_) {}
  }
  const effectiveVariant = Number.isFinite(variant) ? variant : prevVariant;

  const stylePath = slug ? path.join(ROOT_DIR, 'reels', slug, 'release-style.json') : undefined;
  const diversity = resolveCoverDiversityOptions({
    slug,
    destDir,
    stylePath,
    title,
    headline,
    subtitle,
    sceneIdea,
    bg,
    layout,
    pose,
    refArg,
    withChar,
    outfit,
    variant: effectiveVariant,
  });

  const ctx = diversity.context || {};
  const signals = extractReelVisualSignals(ctx);
  const effectiveTitle = title || ctx.plan?.title || ctx.meta?.title || '';
  const explicitHeadlineSource = signals.explicitCoverHeadline || headline || ctx.meta?.cover_headline || '';
  const compactHeadline = compactCoverHeadline(explicitHeadlineSource, effectiveTitle);
  const resolvedScene = sceneIdea || distillMinimalCoverScene('', {
    title: effectiveTitle,
    headline: compactHeadline,
    layout: diversity.layout,
    context: ctx,
  });

  const prompt = promptText || buildCoverPrompt({
    slug,
    destDir,
    stylePath,
    title: effectiveTitle,
    headline: compactHeadline,
    subtitle,
    sceneIdea,
    bg: diversity.bg,
    layout: diversity.layout,
    pose: diversity.pose,
    includeCharacter: diversity.includeCharacter,
    outfit: diversity.outfit,
    refAttached: Boolean(diversity.refPath),
    context: ctx,
  });

  const relRef = diversity.refPath ? path.relative(ROOT_DIR, diversity.refPath) : 'none';
  const lines = [
    '# Промпт обложки 9:16',
    '',
    diversity.includeCharacter
      ? `Параметры: layout=${diversity.layout}, pose=${diversity.pose}, bg=${diversity.bg}, style=${signals.mediaStyle || 'illustration'}, outfit=${diversity.outfit}`
      : `Параметры: layout=${diversity.layout}, pose=none (без персонажа), bg=${diversity.bg}, style=${signals.mediaStyle || 'illustration'}`,
  ];
  if (diversity.refPath) {
    lines.push(`Референс персонажа (приложи к запросу): ${diversity.refPath} (${relRef})`);
  } else {
    lines.push('Референс персонажа: не требуется (обложка без персонажа)');
  }
  if (inboxDir) {
    lines.push(`Папка для готовой обложки: ${inboxDir}`);
  }
  lines.push('', '```text', prompt, '```', '');
  const markdown = lines.join('\n');

  if (inboxDir) {
    fs.mkdirSync(inboxDir, { recursive: true });
    fs.writeFileSync(path.join(inboxDir, 'prompt.md'), markdown, 'utf8');
    fs.writeFileSync(metaPath, JSON.stringify({
      slug: slug || '',
      title: effectiveTitle,
      headline: compactHeadline,
      subtitle: subtitle || signals.explicitCover?.subtitle || '',
      scene: resolvedScene,
      bg: diversity.bg,
      media_style: signals.mediaStyle || 'illustration',
      layout: diversity.layout,
      pose: diversity.pose,
      no_ref: !diversity.includeCharacter,
      outfit: diversity.outfit,
      variant: effectiveVariant,
      prompt_version: 2,
      ref: diversity.refPath ? path.basename(diversity.refPath) : 'none',
      ref_path: diversity.refPath || '',
      prompt,
      created_at: new Date().toISOString(),
    }, null, 2), 'utf8');
  }

  console.log(markdown);
}

try {
  main();
} catch (error) {
  console.error(`[ERR] ${error.message}`);
  process.exit(1);
}
