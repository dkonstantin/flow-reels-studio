// render.mjs - fast frame-accurate single-browser multi-tab renderer with hardware H.264 & scene-cache support
// usage:
//   node render.mjs                           -> out/video.mp4 (+ out/cues.json)
//   node render.mjs --stills 0,150,300        -> out/still_<f>.jpg (fast visual QA)
//   node render.mjs --from 300 --to 600       -> partial render (out/part.mp4)
//   node render.mjs --segments manifest.json  -> incremental scene-cached render
//   node render.mjs --encoder-sig             -> prints detected video encoder signature and exits
import puppeteer from 'puppeteer-core';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (
  v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]] : a
), []));
const root = path.dirname(fileURLToPath(import.meta.url));
fs.mkdirSync(path.join(root, 'out'), { recursive: true });

const chromePath = process.env.CHROME || process.env.ASSEMBLER_CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const platform = String(args.platform || 'instagram');
const jpegQuality = Math.max(70, Math.min(98, Number(process.env.FLOW_JPEG_QUALITY || 88)));

function computeDefaultWorkers(totalFrames = 1500) {
  const envW = Number(process.env.FLOW_RENDER_WORKERS || 0);
  if (envW > 0) return Math.max(1, Math.min(8, Math.round(envW)));
  const cpus = Math.max(1, os.cpus().length);
  const memGB = os.totalmem() / (1024 ** 3);
  let maxW = 3;
  if (memGB <= 9 || cpus <= 4) maxW = 2;
  else if (cpus >= 8 && memGB >= 14) maxW = totalFrames >= 500 ? 6 : (totalFrames >= 200 ? 4 : 2);
  else if (cpus >= 6 && memGB >= 12) maxW = totalFrames >= 300 ? 4 : 2;
  if (totalFrames < 90) return 1;
  return Math.max(1, Math.min(maxW, Math.ceil(totalFrames / 85)));
}

function probeFfmpegEncoder(codec, extraArgs) {
  try {
    const res = spawnSync('ffmpeg', [
      '-hide_banner', '-v', 'error',
      '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=0.04:r=30',
      '-c:v', codec, ...extraArgs,
      '-pix_fmt', 'yuv420p',
      '-f', 'null', '-',
    ], { stdio: 'ignore', timeout: 4000 });
    return res.status === 0;
  } catch {
    return false;
  }
}

function detectVideoEncoder(workersCount = 1) {
  const req = String(process.env.FLOW_VIDEO_ENCODER || 'auto').trim().toLowerCase();
  const cpus = Math.max(1, os.cpus().length);
  const memGB = os.totalmem() / (1024 ** 3);
  const commonTail = ['-r', '30', '-video_track_timescale', '15360', '-movflags', '+faststart'];

  if ((req === 'auto' || req === 'videotoolbox' || req === 'h264_videotoolbox') && process.platform === 'darwin') {
    const vtArgs = ['-q:v', '68', '-allow_sw', '1', '-profile:v', 'high'];
    if (probeFfmpegEncoder('h264_videotoolbox', vtArgs)) {
      return {
        name: 'h264_videotoolbox',
        sig: 'vt_q68_h30',
        args: ['-c:v', 'h264_videotoolbox', ...vtArgs, '-pix_fmt', 'yuv420p', ...commonTail],
      };
    }
  }

  if (req === 'auto' || req === 'nvenc' || req === 'h264_nvenc') {
    const nvArgs = ['-preset', 'p4', '-cq', '19', '-profile:v', 'high'];
    if (process.platform !== 'darwin' && probeFfmpegEncoder('h264_nvenc', nvArgs)) {
      return {
        name: 'h264_nvenc',
        sig: 'nv_p4_cq19_h30',
        args: ['-c:v', 'h264_nvenc', ...nvArgs, '-pix_fmt', 'yuv420p', ...commonTail],
      };
    }
  }

  if (req === 'auto' || req === 'qsv' || req === 'h264_qsv') {
    const qsvArgs = ['-global_quality', '20', '-profile:v', 'high'];
    if (process.platform !== 'darwin' && probeFfmpegEncoder('h264_qsv', qsvArgs)) {
      return {
        name: 'h264_qsv',
        sig: 'qsv_q20_h30',
        args: ['-c:v', 'h264_qsv', ...qsvArgs, '-pix_fmt', 'yuv420p', ...commonTail],
      };
    }
  }

  const preset = String(process.env.FLOW_X264_PRESET || (cpus <= 4 || memGB <= 9 ? 'veryfast' : 'fast')).trim();
  const threads = Math.max(1, Math.min(4, Math.floor(cpus / Math.max(1, workersCount)) || 1));
  return {
    name: `libx264(${preset})`,
    sig: `x264_${preset}_crf18_h30`,
    args: [
      '-c:v', 'libx264', '-preset', preset, '-crf', '18',
      '-pix_fmt', 'yuv420p', '-profile:v', 'high',
      '-threads', String(threads),
      ...commonTail,
    ],
  };
}

if (args['encoder-sig']) {
  const enc = detectVideoEncoder(computeDefaultWorkers());
  process.stdout.write(enc.sig + '\n');
  process.exit(0);
}

async function closeBrowserSafely(browser) {
  if (!browser) return;
  try {
    await Promise.race([browser.close(), new Promise((r) => setTimeout(r, 1500))]);
  } catch {}
  try {
    const proc = browser.process?.();
    if (proc && !proc.killed) proc.kill('SIGKILL');
  } catch {}
}

async function launchBrowser() {
  const gpuPref = String(process.env.FLOW_RENDER_GPU || '0').trim().toLowerCase();
  const baseArgs = [
    '--no-sandbox',
    '--allow-file-access-from-files',
    '--hide-scrollbars',
    '--font-render-hinting=none',
    '--disable-dev-shm-usage',
    '--disable-background-timer-throttling',
    '--disable-renderer-backgrounding',
  ];
  const tryMetal = process.platform === 'darwin' && (gpuPref === '1' || gpuPref === 'true' || gpuPref === 'metal');
  if (tryMetal) {
    try {
      return await puppeteer.launch({
        executablePath: chromePath,
        headless: true,
        args: [
          ...baseArgs,
          '--use-gl=angle',
          '--use-angle=metal',
          '--enable-gpu-rasterization',
          '--ignore-gpu-blocklist',
        ],
      });
    } catch (err) {
      console.warn('[render] Metal GPU unavailable, falling back to software rasterizer:', err.message);
    }
  }
  return puppeteer.launch({
    executablePath: chromePath,
    headless: true,
    args: [...baseArgs, '--disable-gpu'],
  });
}

async function openReadyPage(browser, plat, stillsMode = false) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1080, height: 1920, deviceScaleFactor: 1 });
  await page.evaluateOnNewDocument((stills) => {
    if (stills) {
      window.__STILLS_MODE__ = true;
    } else {
      window.__HEADLESS_RENDER__ = true;
    }
  }, stillsMode);
  page.on('pageerror', (e) => {
    console.error('[page error]', e.message);
    process.exitCode = 1;
  });
  await page.goto('file://' + path.join(root, 'index.html') + '?platform=' + encodeURIComponent(plat), {
    waitUntil: 'load',
  });
  await page.evaluate(() => window.READY);
  return page;
}

async function captureRangeOnPage(page, cdp, from, to, outAbs, encoder, label) {
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  const tmpOut = `${outAbs}.tmp_${process.pid}_${Math.random().toString(36).slice(2, 7)}.mp4`;
  const ff = spawn('ffmpeg', [
    '-y', '-v', 'error',
    '-f', 'image2pipe', '-framerate', '30', '-c:v', 'mjpeg', '-i', '-',
    ...encoder.args,
    tmpOut,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });

  let ffErr = null;
  ff.on('error', (e) => { ffErr = e; });
  const closePromise = new Promise((res, rej) => {
    ff.on('close', (code) => (code === 0 ? res() : rej(new Error(`ffmpeg exited ${code} (${label})`))));
  });

  const t0 = Date.now();
  try {
    for (let f = from; f < to; f++) {
      if (ffErr) throw ffErr;
      await page.evaluate((frame) => window.seek(frame), f);
      const { data } = await cdp.send('Page.captureScreenshot', {
        format: 'jpeg',
        quality: jpegQuality,
        optimizeForSpeed: true,
      });
      const buf = Buffer.from(data, 'base64');
      if (!ff.stdin.write(buf)) {
        await new Promise((r) => ff.stdin.once('drain', r));
      }
      if ((f - from) > 0 && (f - from) % 120 === 0) {
        console.log(`[render ${label}] frame ${f}/${to} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
      }
    }
    ff.stdin.end();
    await closePromise;
    fs.renameSync(tmpOut, outAbs);
  } catch (err) {
    try { ff.stdin.destroy(); } catch {}
    try { ff.kill('SIGKILL'); } catch {}
    try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
    throw err;
  }
}

async function concatChunks(chunkAbsList, outAbs, cleanupChunks = false) {
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  if (chunkAbsList.length === 1) {
    if (path.resolve(chunkAbsList[0]) !== path.resolve(outAbs)) {
      fs.copyFileSync(chunkAbsList[0], outAbs);
    }
    if (cleanupChunks && path.resolve(chunkAbsList[0]) !== path.resolve(outAbs)) {
      try { fs.unlinkSync(chunkAbsList[0]); } catch {}
    }
    return;
  }
  const listPath = path.join(root, 'out', `.concat_${process.pid}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}.txt`);
  const esc = (p) => p.replace(/'/g, "'\\''");
  fs.writeFileSync(listPath, chunkAbsList.map((p) => `file '${esc(p)}'`).join('\n'));
  const tmpOut = `${outAbs}.concat_${process.pid}.mp4`;
  try {
    await new Promise((resolve, reject) => {
      const ff = spawn('ffmpeg', [
        '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listPath,
        '-c', 'copy', '-movflags', '+faststart', tmpOut,
      ], { stdio: 'inherit' });
      ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`concat failed (${code})`))));
    });
    fs.renameSync(tmpOut, outAbs);
  } finally {
    try { fs.unlinkSync(listPath); } catch {}
    try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
    if (cleanupChunks) {
      for (const p of chunkAbsList) {
        try { fs.unlinkSync(p); } catch {}
      }
    }
  }
}

async function runPoolInSingleBrowser(tasks, plat, requestedWorkers, encoder) {
  // Каждому воркеру выделяем отдельный headless Chromium: у каждого свой Viz-композитор (~2.3x быстрее общих вкладок)
  const workerCount = Math.max(1, Math.min(requestedWorkers, Math.max(1, tasks.length)));
  const browsers = await Promise.all(Array.from({ length: workerCount }, () => launchBrowser()));
  try {
    const pages = await Promise.all(browsers.map((b) => openReadyPage(b, plat)));
    const firstPage = pages[0];
    const total = await firstPage.evaluate(() => window.DURATION);
    const cues = await firstPage.evaluate(() => window.CUES);
    const cuesJson = JSON.stringify(cues);
    fs.writeFileSync(path.join(root, 'out/cues.json'), cuesJson);
    fs.writeFileSync(path.join(root, `out/cues_${plat}.json`), cuesJson);

    if (!tasks.length) {
      return { total, cues };
    }

    let nextIdx = 0;
    const workers = pages.map(async (page, wIdx) => {
      const cdp = await page.createCDPSession();
      try {
        while (true) {
          const i = nextIdx++;
          if (i >= tasks.length) break;
          const task = tasks[i];
          await captureRangeOnPage(
            page,
            cdp,
            task.from,
            task.to,
            task.outAbs,
            encoder,
            task.label || `w${wIdx}:${task.from}-${task.to}`,
          );
        }
      } finally {
        try { await cdp.detach(); } catch {}
      }
    });
    await Promise.all(workers);
    return { total, cues };
  } finally {
    await Promise.all(browsers.map((b) => closeBrowserSafely(b)));
  }
}

async function runStillsMode() {
  const browser = await launchBrowser();
  try {
    const page = await openReadyPage(browser, platform, true);
    const total = await page.evaluate(() => window.DURATION);
    const cues = await page.evaluate(() => window.CUES);
    fs.writeFileSync(path.join(root, 'out/cues.json'), JSON.stringify(cues));
    if (args.stills !== '0' && args.stills !== 0 && args.stills !== true) {
      const stage = await page.$('#stage');
      const frameList = String(args.stills).split(',').map(Number).filter((n) => !Number.isNaN(n));
      for (const f of frameList) {
        await page.evaluate(async (frame) => {
          window.seek(frame);
          const vids = Array.from(document.querySelectorAll('video'));
          await Promise.all(vids.map((v) => new Promise((res) => {
            const done = () => res();
            const timer = setTimeout(done, 900);
            const settleSeek = () => {
              const target = Math.min(Math.max(0, (v.duration || 9999) - 0.04), Math.max(0, frame / (window.E?.FPS || 30)));
              if (Math.abs(v.currentTime - target) > 0.015) v.currentTime = target;
              if (!v.seeking && v.readyState >= 2) { clearTimeout(timer); done(); return; }
              v.addEventListener('seeked', () => { clearTimeout(timer); done(); }, { once: true });
            };
            if (v.readyState >= 1) settleSeek();
            else v.addEventListener('loadedmetadata', settleSeek, { once: true });
          })));
        }, f);
        const buf = await stage.screenshot({ type: 'jpeg', quality: 92 });
        fs.writeFileSync(path.join(root, `out/still_${f}.jpg`), buf);
      }
      console.log('stills done:', frameList.length);
    }
    return total;
  } finally {
    await closeBrowserSafely(browser);
  }
}

async function runSegmentsMode(manifestPath) {
  const t0 = Date.now();
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const plat = String(manifest.platform || platform);
  const segs = Array.isArray(manifest.segments) ? manifest.segments : [];
  if (!segs.length) throw new Error('Empty segments manifest');

  const cuesPlatPath = path.join(root, `out/cues_${plat}.json`);
  const cuesPath = path.join(root, 'out/cues.json');
  const resolved = segs.map((s) => ({
    ...s,
    from: Number(s.from),
    to: Number(s.to),
    outAbs: path.isAbsolute(s.out) ? s.out : path.join(root, s.out),
  }));

  const isValidChunk = (p) => {
    try {
      return fs.existsSync(p) && fs.statSync(p).size > 1024;
    } catch {
      return false;
    }
  };

  const missing = resolved.filter((s) => !isValidChunk(s.outAbs) && s.to > s.from);
  const cachedCount = resolved.length - missing.length;
  const totalMissingFrames = missing.reduce((acc, s) => acc + (s.to - s.from), 0);
  const requestedWorkers = Math.max(1, Math.min(8, Number(args.workers || computeDefaultWorkers(totalMissingFrames))));
  const encoder = detectVideoEncoder(requestedWorkers);
  const needCues = !fs.existsSync(cuesPlatPath);

  if (missing.length === 0 && !needCues) {
    try { fs.copyFileSync(cuesPlatPath, cuesPath); } catch {}
    console.log(`[render] Scene cache 100% HIT (${cachedCount}/${resolved.length} scenes, 0 frames to render)`);
  } else {
    // Expand large dirty segments into subchunks when we have spare workers
    const renderTasks = [];
    const postCombine = [];
    const shouldSubsplit = missing.length < requestedWorkers && totalMissingFrames >= 140;

    for (const seg of missing) {
      const span = seg.to - seg.from;
      const desiredSplits = shouldSubsplit
        ? Math.min(requestedWorkers, Math.max(1, Math.round((span / Math.max(1, totalMissingFrames)) * requestedWorkers)))
        : 1;
      if (desiredSplits > 1 && span >= 100) {
        const step = Math.ceil(span / desiredSplits);
        const parts = [];
        for (let i = 0; i < desiredSplits; i++) {
          const cf = seg.from + i * step;
          const ct = Math.min(seg.to, cf + step);
          if (cf >= ct) break;
          const partAbs = path.join(root, 'out', `.seg_${seg.id || 's'}_${cf}_${ct}_${process.pid}.mp4`);
          parts.push(partAbs);
          renderTasks.push({ from: cf, to: ct, outAbs: partAbs, label: `${seg.id || 's'}:${cf}-${ct}` });
        }
        postCombine.push({ parts, targetAbs: seg.outAbs });
      } else {
        renderTasks.push({ from: seg.from, to: seg.to, outAbs: seg.outAbs, label: `${seg.id || 's'}:${seg.from}-${seg.to}` });
      }
    }

    const activeWorkers = Math.max(1, Math.min(requestedWorkers, Math.max(1, renderTasks.length)));
    console.log(
      `[render] Cache: ${cachedCount}/${resolved.length} hit, rendering ${missing.length} scene(s) ` +
      `(${totalMissingFrames} frames) across ${activeWorkers} worker(s) · encoder=${encoder.name}`,
    );
    await runPoolInSingleBrowser(renderTasks, plat, activeWorkers, encoder);
    for (const item of postCombine) {
      await concatChunks(item.parts, item.targetAbs, true);
    }
  }

  if (manifest.concat_out) {
    const outAbs = path.isAbsolute(manifest.concat_out) ? manifest.concat_out : path.join(root, manifest.concat_out);
    const nonEmpty = resolved.filter((s) => s.to > s.from).map((s) => s.outAbs);
    await concatChunks(nonEmpty, outAbs, false);
    console.log(`[render] Assembled ${path.relative(root, outAbs)} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  }
}

async function runRangeOrFullMode() {
  const t0 = Date.now();
  const isPartial = args.from !== undefined || args.to !== undefined;
  const requestedWorkers = Math.max(1, Math.min(8, Number(args.workers || computeDefaultWorkers())));

  let total = args.to !== undefined ? Number(args.to) : 0;
  const from = Number(args.from || 0);
  const outRel = String(args.out || (isPartial ? 'out/part.mp4' : 'out/video.mp4'));
  const outAbs = path.isAbsolute(outRel) ? outRel : path.join(root, outRel);

  const browser = await launchBrowser();
  try {
    const firstPage = await openReadyPage(browser, platform);
    const pageDur = await firstPage.evaluate(() => window.DURATION);
    const cues = await firstPage.evaluate(() => window.CUES);
    fs.writeFileSync(path.join(root, 'out/cues.json'), JSON.stringify(cues));

    const to = args.to !== undefined ? Number(args.to) : pageDur;
    total = Math.max(0, to - from);
    if (total <= 0) return;

    const workers = total < 120 ? 1 : Math.min(requestedWorkers, Math.max(1, Math.ceil(total / 90)));
    const encoder = detectVideoEncoder(workers);
    console.log(`[render] Single-browser pool: ${workers} tab(s), frames ${from}..${to} (${total}), encoder=${encoder.name}`);

    const pages = [firstPage];
    if (workers > 1) {
      const extraPages = await Promise.all(
        Array.from({ length: workers - 1 }, () => openReadyPage(browser, platform)),
      );
      pages.push(...extraPages);
    }

    if (workers === 1) {
      const cdp = await firstPage.createCDPSession();
      try {
        await captureRangeOnPage(firstPage, cdp, from, to, outAbs, encoder, `${from}-${to}`);
      } finally {
        try { await cdp.detach(); } catch {}
      }
    } else {
      const chunkSize = Math.ceil(total / workers);
      const chunks = [];
      const jobs = [];
      for (let w = 0; w < workers; w++) {
        const cFrom = from + w * chunkSize;
        const cTo = Math.min(to, cFrom + chunkSize);
        if (cFrom >= cTo) break;
        const cAbs = path.join(root, 'out', `.chunk_${platform}_${cFrom}_${cTo}_${process.pid}.mp4`);
        chunks.push(cAbs);
        const page = pages[w];
        jobs.push((async () => {
          const cdp = await page.createCDPSession();
          try {
            await captureRangeOnPage(page, cdp, cFrom, cTo, cAbs, encoder, `${cFrom}-${cTo}`);
          } finally {
            try { await cdp.detach(); } catch {}
          }
        })());
      }
      await Promise.all(jobs);
      await concatChunks(chunks, outAbs, true);
    }
    console.log(`[render] Completed ${outRel} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  } finally {
    await closeBrowserSafely(browser);
  }
}

if (args.stills !== undefined) {
  await runStillsMode();
} else if (args.segments) {
  await runSegmentsMode(String(args.segments));
} else {
  await runRangeOrFullMode();
}
process.exit(process.exitCode || 0);
