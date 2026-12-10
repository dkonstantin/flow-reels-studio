/* Общий интерактивный компонент кадрирования реального видео спикера внутри 9:16 шаблона */
'use strict';

(() => {
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

  function computeCoverRect(boxW, boxH, srcW, srcH, zoom, posX, posY) {
    const sw = Math.max(1, Number(srcW) || boxW);
    const sh = Math.max(1, Number(srcH) || boxH);
    const z = clamp(Number(zoom) || 1, 1, 3);
    const px = clamp(Number(posX ?? 50), 0, 100);
    const py = clamp(Number(posY ?? 22), 0, 100);
    const scale = Math.max(boxW / sw, boxH / sh) * z;
    const drawW = sw * scale;
    const drawH = sh * scale;
    const left = -(px / 100) * Math.max(0, drawW - boxW);
    const top = -(py / 100) * Math.max(0, drawH - boxH);
    return { left, top, width: drawW, height: drawH, scale };
  }

  const FALLBACK_BOXES = {
    tactile: {
      content: { left: 0, top: 1420, width: 1080, height: 500, round: false },
      cta: { left: 0, top: 1420, width: 1080, height: 500, round: false },
    },
    explainer: {
      content: { left: 57, top: 216, width: 138, height: 138, round: true },
      cta: { left: 423, top: 433.5, width: 234, height: 234, round: true },
    },
  };

  function resolveFallbackBox(template, sceneKind) {
    const tpl = template === 'explainer' ? 'explainer' : 'tactile';
    return FALLBACK_BOXES[tpl][sceneKind === 'cta' ? 'cta' : 'content'];
  }

  const PLAY_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>';
  const PAUSE_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>';
  const VOL_ON_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/><path d="M19.07 4.93a10 10 0 0 1 0 14.14"/></svg>';
  const VOL_OFF_SVG = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="22" y1="9" x2="16" y2="15"/><line x1="16" y1="9" x2="22" y2="15"/></svg>';

  function formatSec(sec) {
    const s = Math.max(0, Math.floor(Number(sec) || 0));
    const m = Math.floor(s / 60);
    const rem = s % 60;
    return `${m}:${String(rem).padStart(2, '0')}`;
  }

  async function requestFrameHtml(endpoint, payload) {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload || {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Error(data.error || `Ошибка предпросмотра (${res.status})`);
    return data.html || '';
  }

  function createCropWidget(opts) {
    const {
      stageHost,
      playBtn,
      scrubEl,
      timeEl,
      muteBtn,
      zoomInput,
      zoomValEl,
      posYInput,
      posYValEl,
      posXInput,
      posXValEl,
      onCropChange,
      onTemplateMeta,
    } = opts;

    const crop = { zoom: 1.0, pos_x: 50.0, pos_y: 22.0 };
    let template = 'tactile';
    let sceneKind = 'content';
    let videoUrl = '';
    let srcW = 1080;
    let srcH = 1920;
    let activeBox = resolveFallbackBox(template, sceneKind);
    let lastFrameReqId = 0;
    let dragState = null;
    let ro = null;

    stageHost.replaceChildren();
    const stageScaler = document.createElement('div');
    stageScaler.className = 'scw-scaler';
    const iframe = document.createElement('iframe');
    iframe.className = 'scw-iframe';
    iframe.setAttribute('title', 'Предпросмотр кадрирования в шаблоне');
    iframe.setAttribute('scrolling', 'no');

    const viewport = document.createElement('div');
    viewport.className = 'scw-viewport';
    const media = document.createElement('video');
    media.className = 'scw-video';
    media.muted = true;
    media.playsInline = true;
    media.loop = true;
    media.preload = 'auto';
    const borderGuide = document.createElement('div');
    borderGuide.className = 'scw-guide';
    viewport.append(media, borderGuide);
    stageScaler.append(iframe, viewport);
    stageHost.append(stageScaler);

    function rescale() {
      const w = stageHost.clientWidth || 290;
      const scale = w / 1080;
      stageScaler.style.transform = `scale(${scale})`;
    }
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(rescale);
      ro.observe(stageHost);
    }
    rescale();

    function applyViewportBox(box) {
      activeBox = box;
      viewport.style.left = `${box.left}px`;
      viewport.style.top = `${box.top}px`;
      viewport.style.width = `${box.width}px`;
      viewport.style.height = `${box.height}px`;
      viewport.style.borderRadius = box.round ? '50%' : '0px';
      borderGuide.classList.toggle('is-round', Boolean(box.round));
      layoutMedia();
    }

    function layoutMedia() {
      const sw = media.videoWidth || srcW || activeBox.width;
      const sh = media.videoHeight || srcH || activeBox.height;
      const r = computeCoverRect(activeBox.width, activeBox.height, sw, sh, crop.zoom, crop.pos_x, crop.pos_y);
      media.style.left = `${r.left.toFixed(2)}px`;
      media.style.top = `${r.top.toFixed(2)}px`;
      media.style.width = `${r.width.toFixed(2)}px`;
      media.style.height = `${r.height.toFixed(2)}px`;
    }

    function syncControlValues() {
      if (zoomInput) zoomInput.value = String(crop.zoom);
      if (zoomValEl) zoomValEl.textContent = `${Number(crop.zoom).toFixed(2)}x`;
      if (posYInput) posYInput.value = String(crop.pos_y);
      if (posYValEl) posYValEl.textContent = `${Math.round(crop.pos_y)}%`;
      if (posXInput) posXInput.value = String(crop.pos_x);
      if (posXValEl) posXValEl.textContent = `${Math.round(crop.pos_x)}%`;
    }

    function setCrop(next, emit = true) {
      if (next.zoom != null) crop.zoom = clamp(Math.round(Number(next.zoom) * 100) / 100, 1, 3);
      if (next.pos_x != null) crop.pos_x = clamp(Math.round(Number(next.pos_x) * 10) / 10, 0, 100);
      if (next.pos_y != null) crop.pos_y = clamp(Math.round(Number(next.pos_y) * 10) / 10, 0, 100);
      syncControlValues();
      layoutMedia();
      if (emit && onCropChange) onCropChange({ ...crop });
    }

    function syncBoxFromIframe() {
      let box = null;
      try {
        const doc = iframe.contentDocument;
        const win = iframe.contentWindow;
        if (doc && win) {
          const total = Number(win.DURATION) || 120;
          const targetF = sceneKind === 'cta' ? Math.max(10, total - 24) : Math.min(36, Math.max(8, Math.floor(total * 0.15)));
          win.seek?.(targetF);
          const els = Array.from(doc.querySelectorAll('[data-wiz-target="speaker-video"]'));
          const visibleEl = els.find(el => {
            const rect = el.getBoundingClientRect();
            return rect.width > 20 && rect.height > 20 && win.getComputedStyle(el).display !== 'none';
          });
          if (visibleEl) {
            const r = visibleEl.getBoundingClientRect();
            box = {
              left: r.left,
              top: r.top,
              width: r.width,
              height: r.height,
              round: template === 'explainer' || /50%/.test(win.getComputedStyle(visibleEl).borderRadius || ''),
            };
          }
        }
      } catch {}
      applyViewportBox(box || resolveFallbackBox(template, sceneKind));
    }

    async function loadTemplatePreview(options = {}) {
      const reqId = ++lastFrameReqId;
      template = options.template || template;
      sceneKind = options.sceneKind || sceneKind;
      applyViewportBox(resolveFallbackBox(template, sceneKind));
      const frameEndpoint = options.frameEndpoint || '/api/frame/template';
      const payload = options.framePayload || {
        ...(options.tokens || {}),
        default_template: template,
        preview_template: template,
        preview_background: options.bg || (options.tokens?.preview_background) || 'paper',
        preview_speaker_video: {
          enabled: true,
          preview_only: true,
          zoom: crop.zoom,
          pos_x: crop.pos_x,
          pos_y: crop.pos_y,
        },
      };
      try {
        const html = await requestFrameHtml(frameEndpoint, payload);
        if (reqId !== lastFrameReqId) return;
        iframe.onload = () => {
          if (reqId !== lastFrameReqId) return;
          setTimeout(() => {
            syncBoxFromIframe();
            setTimeout(() => { if (reqId === lastFrameReqId) syncBoxFromIframe(); }, 180);
          }, 80);
        };
        iframe.srcdoc = html;
      } catch (err) {
        onTemplateMeta?.(err);
      }
    }

    function setSceneKind(nextScene) {
      sceneKind = nextScene === 'cta' ? 'cta' : 'content';
      syncBoxFromIframe();
      setTimeout(syncBoxFromIframe, 90);
    }

    function setVideoSource(url, meta = {}) {
      if (meta.width) srcW = Number(meta.width);
      if (meta.height) srcH = Number(meta.height);
      if (videoUrl !== url) {
        videoUrl = url || '';
        media.pause();
        media.src = videoUrl;
        if (videoUrl) media.load();
      }
      updatePlaybackUi();
      layoutMedia();
    }

    function updatePlaybackUi() {
      const dur = Number.isFinite(media.duration) && media.duration > 0 ? media.duration : 0;
      const cur = Number.isFinite(media.currentTime) ? media.currentTime : 0;
      if (playBtn) {
        const label = media.paused ? 'Воспроизвести' : 'Пауза';
        playBtn.innerHTML = media.paused ? PLAY_SVG : PAUSE_SVG;
        playBtn.setAttribute('aria-label', label);
        playBtn.title = label;
        playBtn.classList.toggle('is-active', !media.paused);
      }
      if (muteBtn) {
        const label = media.muted ? 'Включить звук' : 'Выключить звук';
        muteBtn.innerHTML = media.muted ? VOL_OFF_SVG : VOL_ON_SVG;
        muteBtn.setAttribute('aria-label', label);
        muteBtn.title = label;
        muteBtn.classList.toggle('is-muted', Boolean(media.muted));
      }
      if (scrubEl) {
        const maxDur = dur || 10;
        const pct = maxDur > 0 ? clamp((cur / maxDur) * 100, 0, 100) : 0;
        scrubEl.max = String(maxDur);
        scrubEl.step = '0.03';
        scrubEl.value = String(cur);
        scrubEl.disabled = !videoUrl;
        scrubEl.style.setProperty('--scrub-pct', `${pct.toFixed(1)}%`);
      }
      if (timeEl) {
        timeEl.textContent = `${formatSec(cur)} / ${formatSec(dur)}`;
      }
    }

    media.addEventListener('loadedmetadata', () => {
      srcW = media.videoWidth || srcW;
      srcH = media.videoHeight || srcH;
      if (!media.currentTime) media.currentTime = Math.min(0.25, (media.duration || 1) * 0.1);
      layoutMedia();
      updatePlaybackUi();
    });
    media.addEventListener('timeupdate', updatePlaybackUi);
    media.addEventListener('play', updatePlaybackUi);
    media.addEventListener('pause', updatePlaybackUi);

    if (playBtn) {
      playBtn.onclick = async () => {
        if (!videoUrl) return;
        if (media.paused) {
          try { await media.play(); } catch {}
        } else {
          media.pause();
        }
        updatePlaybackUi();
      };
    }
    if (muteBtn) {
      muteBtn.onclick = () => {
        media.muted = !media.muted;
        updatePlaybackUi();
      };
    }
    if (scrubEl) {
      scrubEl.oninput = () => {
        if (!videoUrl) return;
        media.pause();
        media.currentTime = Number(scrubEl.value) || 0;
        updatePlaybackUi();
      };
    }

    viewport.addEventListener('pointerdown', e => {
      if (!videoUrl) return;
      e.preventDefault();
      viewport.setPointerCapture?.(e.pointerId);
      const sw = media.videoWidth || srcW || activeBox.width;
      const sh = media.videoHeight || srcH || activeBox.height;
      const rect = computeCoverRect(activeBox.width, activeBox.height, sw, sh, crop.zoom, crop.pos_x, crop.pos_y);
      const hostRect = viewport.getBoundingClientRect();
      const scaleFactor = activeBox.width / Math.max(1, hostRect.width);
      dragState = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        scaleFactor,
        maxLeft: Math.max(0, rect.width - activeBox.width),
        maxTop: Math.max(0, rect.height - activeBox.height),
        posX: crop.pos_x,
        posY: crop.pos_y,
      };
      viewport.classList.add('is-dragging');
    });

    viewport.addEventListener('pointermove', e => {
      if (!dragState) return;
      const dx = (e.clientX - dragState.startX) * dragState.scaleFactor;
      const dy = (e.clientY - dragState.startY) * dragState.scaleFactor;
      const next = {};
      if (dragState.maxLeft > 1) {
        next.pos_x = dragState.posX - (dx / dragState.maxLeft) * 100;
      }
      if (dragState.maxTop > 1) {
        next.pos_y = dragState.posY - (dy / dragState.maxTop) * 100;
      }
      setCrop(next, true);
    });

    const endDrag = () => {
      if (!dragState) return;
      dragState = null;
      viewport.classList.remove('is-dragging');
    };
    viewport.addEventListener('pointerup', endDrag);
    viewport.addEventListener('pointercancel', endDrag);

    viewport.addEventListener('wheel', e => {
      if (!videoUrl) return;
      e.preventDefault();
      const delta = -Math.sign(e.deltaY) * 0.08;
      setCrop({ zoom: crop.zoom + delta }, true);
    }, { passive: false });

    viewport.addEventListener('dblclick', () => {
      setCrop({ zoom: 1.0, pos_x: 50, pos_y: 22 }, true);
    });

    if (zoomInput) zoomInput.oninput = () => setCrop({ zoom: zoomInput.value }, true);
    if (posYInput) posYInput.oninput = () => setCrop({ pos_y: posYInput.value }, true);
    if (posXInput) posXInput.oninput = () => setCrop({ pos_x: posXInput.value }, true);

    syncControlValues();

    return {
      getCrop: () => ({ ...crop }),
      setCrop,
      setSceneKind,
      setVideoSource,
      loadTemplatePreview,
      pause: () => media.pause(),
      destroy: () => {
        media.pause();
        media.removeAttribute('src');
        ro?.disconnect();
      },
    };
  }

  window.FlowSpeakerCropper = {
    computeCoverRect,
    createCropWidget,
  };
})();
