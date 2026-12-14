// Собирает плеер с компонентом выпуска и стилем текущего предпросмотра.
const path = require('node:path');
const {createRequire} = require('node:module');
const [stage, template] = process.argv.slice(2);
const fromTemplate = createRequire(path.join(template, 'package.json'));

fromTemplate('esbuild').build({
  stdin: {
    resolveDir: stage,
    loader: 'jsx',
    contents: `
      import React from 'react';
      import {createRoot} from 'react-dom/client';
      import {Player} from '@remotion/player';
      import {Reel} from './src/Reel';
      import timeline from './src/timeline.json';
      // Remotion resolves video fragments against about:srcdoc. Give staticFile absolute video URLs.
      const videoPaths = [
        timeline.speaker_video?.file,
        ...Object.values(timeline.platform_cta || {}).map(platform => platform?.speaker_file),
        ...(timeline.chapters || []).flatMap(chapter => (chapter.cards || []).map(card => card.video_file)),
      ].filter(Boolean);
      const publicUrl = new URL(window.remotion_staticBase + '/', document.baseURI);
      window.remotion_staticFiles = [...new Set(videoPaths)].map(name => ({
        name,
        src: new URL(name.split('/').map(encodeURIComponent).join('/'), publicUrl).href,
      }));
      const rs = window.releaseStyle || {};
      const prefs = rs.animation_preferences || {};
      const allowedBgs = Array.isArray(prefs.backgrounds) && prefs.backgrounds.length ? prefs.backgrounds : ['paper', 'dark', 'red'];
      const forcedBg = rs.preview_background;
      if (Array.isArray(timeline.chapters)) {
        timeline.chapters.forEach((chapter, idx) => {
          if (forcedBg) {
            chapter.bg = forcedBg;
          } else if (chapter.id !== 'cta' && !allowedBgs.includes(chapter.bg || 'paper')) {
            chapter.bg = allowedBgs[idx % allowedBgs.length];
          }
          if (Array.isArray(chapter.overlays)) {
            chapter.overlays = chapter.overlays.filter((ov) => {
              if (!ov) return false;
              if (prefs.arrows === false && (ov.type === 'arrow' || ov.type === 'arrow_pointer' || ov.type === 'connector')) return false;
              if (prefs.stamps === false && (ov.type === 'stamp' || ov.type === 'pill' || ov.type === 'note')) return false;
              if (prefs.clicks === false && ov.type === 'cursor_click') return false;
              return true;
            });
          }
          if (prefs.icons === false && Array.isArray(chapter.cards)) {
            chapter.cards.forEach((card) => {
              if (!card) return;
              delete card.icon;
              delete card.icon_svg;
              delete card.icons;
              delete card.icons_svg;
            });
          }
        });
      }
      if (rs.brand) {
        const cleanUrl = String(rs.brand.telegram_url || rs.brand.telegram_bot || 't.me/studio').replace(/^https?:\\/\\//i, '');
        const cleanBot = String(rs.brand.telegram_bot || '@studio');
        timeline.cta = {
          ...(timeline.cta || {}),
          youtube: cleanUrl || timeline.cta?.youtube || 't.me/studio',
          tiktok: cleanBot || timeline.cta?.tiktok || '@studio',
          other: cleanUrl || timeline.cta?.youtube || 't.me/studio',
        };
      }
      const plat = ['instagram', 'youtube', 'tiktok', 'other'].includes(rs.cta?.preview_platform) ? rs.cta.preview_platform : 'instagram';
      const ov = plat !== 'instagram' ? timeline.platform_cta?.[plat] : null;
      const duration = Math.max(1, Math.round((ov?.duration || timeline.duration) * timeline.fps));
      const ref = player => {
        if (!player) return;
        window.seek = frame => player.seekTo(Math.min(frame, duration-1));
        window.DURATION = duration;
      };
      createRoot(document.getElementById('player')).render(<Player ref={ref} component={Reel}
        inputProps={{platform: plat}}
        compositionWidth={1080} compositionHeight={1920} durationInFrames={duration}
        fps={timeline.fps} initiallyMuted style={{width:1080,height:1920}} />);
    `,
  },
  plugins: [{
    name: 'release-style',
    setup(build) {
      build.onLoad({filter: /[/\\\\]theme_tokens\.ts$/}, () => ({contents: `
        export const DESIGN_SYSTEM = window.releaseStyle;
        export const PALETTES = DESIGN_SYSTEM.palettes;
        export const ACTIVE_THEME = DESIGN_SYSTEM.active_theme;
        export const CUSTOM_ACCENT_HEX = ACTIVE_THEME.startsWith('#') ? ACTIVE_THEME : '';
      `}));
    },
  }],
  bundle: true, minify: true, jsx: 'automatic',
  define: {'process.env.NODE_ENV': '"production"'},
  nodePaths: [path.join(template, 'node_modules')],
  outfile: path.join(stage, 'rail.js'),
}).catch(() => {process.exitCode = 1;});
