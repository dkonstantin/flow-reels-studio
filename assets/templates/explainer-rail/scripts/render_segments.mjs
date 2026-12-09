// render_segments.mjs - Fast single-browser chapter-cached Remotion renderer for Explainer Rail
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const args = Object.fromEntries(process.argv.slice(2).reduce((a, v, i, arr) => (
  v.startsWith('--') ? [...a, [v.slice(2), arr[i + 1] && !arr[i + 1].startsWith('--') ? arr[i + 1] : true]] : a
), []));

const cwd = process.cwd();
const require = createRequire(path.join(cwd, 'package.json'));
const { openBrowser, selectComposition, renderMedia } = require('@remotion/renderer');

function detectHwSupport() {
  if (String(process.env.FLOW_VIDEO_ENCODER || 'auto').toLowerCase() === 'libx264') {
    return false;
  }
  if (process.platform === 'darwin') {
    try {
      const res = spawnSync('ffmpeg', [
        '-hide_banner', '-v', 'error',
        '-f', 'lavfi', '-i', 'color=c=black:s=64x64:d=0.04:r=30',
        '-c:v', 'h264_videotoolbox', '-b:v', '8M', '-pix_fmt', 'yuv420p', '-f', 'null', '-',
      ], { stdio: 'ignore', timeout: 4000 });
      return res.status === 0;
    } catch {
      return false;
    }
  }
  return false;
}

if (args['encoder-sig']) {
  const hw = detectHwSupport();
  const cpus = Math.max(1, os.cpus().length);
  const memGB = os.totalmem() / (1024 ** 3);
  const preset = process.env.FLOW_X264_PRESET || (cpus <= 4 || memGB <= 9 ? 'veryfast' : 'fast');
  process.stdout.write((hw ? 'rem_vt_10m' : `rem_x264_${preset}_crf18`) + '\n');
  process.exit(0);
}

async function concatChunks(chunkAbsList, outAbs) {
  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  if (chunkAbsList.length === 1) {
    if (path.resolve(chunkAbsList[0]) !== path.resolve(outAbs)) {
      fs.copyFileSync(chunkAbsList[0], outAbs);
    }
    return;
  }
  const listPath = path.join(cwd, 'out', `.rem_concat_${process.pid}_${Date.now()}.txt`);
  const esc = (p) => p.replace(/'/g, "'\\''");
  fs.writeFileSync(listPath, chunkAbsList.map((p) => `file '${esc(p)}'`).join('\n'));
  const tmpOut = `${outAbs}.concat_${process.pid}.mp4`;
  try {
    await new Promise((resolve, reject) => {
      const ff = spawn('ffmpeg', [
        '-y', '-v', 'error', '-f', 'concat', '-safe', '0', '-i', listPath,
        '-c', 'copy', '-movflags', '+faststart', tmpOut,
      ], { stdio: 'inherit' });
      ff.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg concat failed (${code})`))));
    });
    fs.renameSync(tmpOut, outAbs);
  } finally {
    try { fs.unlinkSync(listPath); } catch {}
    try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
  }
}

async function main() {
  const t0 = Date.now();
  const bundleDir = path.resolve(String(args.bundle || 'out/.bundle'));
  const compId = String(args.composition || 'Reel-Instagram');
  const manifestPath = path.resolve(String(args.manifest));
  const outAbs = path.resolve(String(args.out));
  const concurrency = Math.max(1, Math.min(12, Number(args.concurrency || 4)));
  const browserExecutable = args.browser && args.browser !== true ? String(args.browser) : undefined;
  const jpegQuality = Math.max(70, Math.min(98, Number(process.env.FLOW_JPEG_QUALITY || 88)));

  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  const segs = (manifest.segments || []).map((s) => ({
    ...s,
    from: Number(s.from),
    to: Number(s.to),
    outAbs: path.isAbsolute(s.out) ? s.out : path.join(cwd, s.out),
  })).filter((s) => s.to > s.from);

  if (!segs.length) throw new Error('Empty chapter manifest for Explainer Rail');

  const isValid = (p) => {
    try {
      return fs.existsSync(p) && fs.statSync(p).size > 1024;
    } catch {
      return false;
    }
  };

  const missing = segs.filter((s) => !isValid(s.outAbs));
  const cachedCount = segs.length - missing.length;

  if (missing.length === 0) {
    console.log(`[remotion] Chapter cache 100% HIT (${cachedCount}/${segs.length} chapters, 0 frames to render)`);
  } else {
    const useHw = detectHwSupport();
    const cpus = Math.max(1, os.cpus().length);
    const memGB = os.totalmem() / (1024 ** 3);
    const x264Preset = process.env.FLOW_X264_PRESET || (cpus <= 4 || memGB <= 9 ? 'veryfast' : 'fast');
    const totalMissingFrames = missing.reduce((acc, s) => acc + (s.to - s.from), 0);
    console.log(
      `[remotion] Cache: ${cachedCount}/${segs.length} hit, rendering ${missing.length} chapter(s) ` +
      `(${totalMissingFrames} frames) · concurrency=${concurrency} · ${useHw ? 'VideoToolbox(10M)' : `x264(${x264Preset})`}`,
    );

    const browserInstance = await openBrowser('chrome', {
      browserExecutable,
      chromiumOptions: {
        disableWebSecurity: true,
      },
    });
    try {
      const composition = await selectComposition({
        serveUrl: bundleDir,
        id: compId,
        browserInstance,
      });

      for (const seg of missing) {
        fs.mkdirSync(path.dirname(seg.outAbs), { recursive: true });
        const tmpOut = `${seg.outAbs}.tmp_${process.pid}.mp4`;
        const segT0 = Date.now();
        try {
          await renderMedia({
            composition,
            serveUrl: bundleDir,
            codec: 'h264',
            imageFormat: 'jpeg',
            jpegQuality,
            muted: true,
            concurrency,
            frameRange: [seg.from, seg.to - 1],
            browserInstance,
            outputLocation: tmpOut,
            ...(useHw
              ? { hardwareAcceleration: 'if-possible', videoBitrate: '10M' }
              : { crf: 18, x264Preset }),
          });
          fs.renameSync(tmpOut, seg.outAbs);
          console.log(
            `[remotion] chapter ${seg.id} (${seg.from}..${seg.to - 1}) done in ${((Date.now() - segT0) / 1000).toFixed(1)}s`,
          );
        } catch (err) {
          try { if (fs.existsSync(tmpOut)) fs.unlinkSync(tmpOut); } catch {}
          throw err;
        }
      }
    } finally {
      await browserInstance.close({ silent: true });
    }
  }

  await concatChunks(segs.map((s) => s.outAbs), outAbs);
  console.log(`[remotion] Assembled ${path.relative(cwd, outAbs)} in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
}

main().catch((err) => {
  console.error('[remotion error]', err?.stack || err?.message || String(err));
  process.exit(1);
});
