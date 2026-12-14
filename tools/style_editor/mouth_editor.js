'use strict';

(() => {
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const DEFAULT_CALIBRATION = () => ({
    left: [0.43, 0.36],
    right: [0.57, 0.36],
    bend: 0.0,
    opening: 1.0,
  });

  function cloneCal(cal) {
    const base = DEFAULT_CALIBRATION();
    if (!cal || typeof cal !== 'object') return base;
    const left = Array.isArray(cal.left) && cal.left.length === 2 ? [Number(cal.left[0]), Number(cal.left[1])] : base.left;
    const right = Array.isArray(cal.right) && cal.right.length === 2 ? [Number(cal.right[0]), Number(cal.right[1])] : base.right;
    return {
      left: [clamp(left[0], 0.01, 0.99), clamp(left[1], 0.01, 0.99)],
      right: [clamp(right[0], 0.01, 0.99), clamp(right[1], 0.01, 0.99)],
      bend: clamp(Number(cal.bend ?? 0), -0.15, 0.15),
      opening: clamp(Number(cal.opening ?? 1), 0.50, 1.50),
    };
  }

  function clamp(v, lo, hi) {
    return Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : lo;
  }

  function calKey(cal) {
    return JSON.stringify({
      left: cal.left.map(n => Number(n.toFixed(4))),
      right: cal.right.map(n => Number(n.toFixed(4))),
      bend: Number(cal.bend.toFixed(4)),
      opening: Number(cal.opening.toFixed(3)),
    });
  }

  function svgEl(tag, attrs = {}) {
    const node = document.createElementNS(SVG_NS, tag);
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
    return node;
  }

  async function postJson(url, payload) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Error(data.error || 'Ошибка запроса');
    return data;
  }

  function createMouthEditorModal() {
    let dialog = document.getElementById('mouthEditorDialog');
    if (!dialog) {
      dialog = document.createElement('dialog');
      dialog.id = 'mouthEditorDialog';
      dialog.className = 'me-dialog';
      dialog.setAttribute('aria-labelledby', 'meTitle');
      dialog.innerHTML = `
        <div class="me-shell">
          <div class="me-head">
            <div class="me-head-left">
              <h2 id="meTitle">Настройка рта и тест липсинка</h2>
              <div class="me-pose-tabs" id="mePoseTabs" role="tablist"></div>
            </div>
            <button type="button" class="me-close" id="meCloseBtn" aria-label="Закрыть">
              <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="3" y1="3" x2="13" y2="13"/><line x1="13" y1="3" x2="3" y2="13"/></svg>
            </button>
          </div>
          <div class="me-body">
            <div class="me-stage-col">
              <div class="me-toolbar">
                <div class="me-seg" id="meZoomSeg">
                  <button type="button" class="me-seg-btn active" data-zoom="mouth">Крупно на рот</button>
                  <button type="button" class="me-seg-btn" data-zoom="full">Вся поза</button>
                </div>
                <div class="me-toolbar-actions">
                  <button type="button" class="me-mini-btn" id="meRecenterBtn" title="Отцентрировать камеру по рту">Центрировать</button>
                  <button type="button" class="me-mini-btn active" id="meToggleOverlayBtn">Показать разметку</button>
                  <button type="button" class="me-mini-btn" id="meAutoDetectBtn">Автопоиск (AI)</button>
                  <label class="me-mini-btn me-replace-btn" title="Заменить картинку этой позы">
                    <span>Заменить фото</span>
                    <input type="file" id="meReplaceFile" accept="image/png,image/jpeg,image/webp" hidden>
                  </label>
                </div>
              </div>
              <div class="me-canvas-wrap" id="meCanvasWrap">
                <div class="me-zoom-plane" id="meZoomPlane">
                  <img class="me-base-img" id="meBaseImg" alt="Поза персонажа">
                  <img class="me-crop-img" id="meCropImg" alt="" hidden>
                  <svg class="me-overlay-svg" id="meOverlaySvg"></svg>
                </div>
                <div class="me-stage-badge" id="meStageBadge">Перетяните линию или уголки на рот</div>
              </div>
            </div>
            <aside class="me-ctrl-col">
              <div class="me-ctrl-stack">
                <div class="me-guide">
                  <strong>Как наложить рот</strong>
                  Потяните линию целиком на стык губ, краями задайте ширину и наклон, центральной точкой — изгиб улыбки.
                </div>

                <div class="me-box">
                  <div class="me-box-head">
                    <span class="me-box-title">Раскрытие челюсти</span>
                    <span class="me-val" id="meOpeningVal">100%</span>
                  </div>
                  <input type="range" class="me-range" id="meOpeningRange" min="55" max="145" step="5" value="100" aria-label="Раскрытие челюсти">
                </div>

                <div class="me-box">
                  <div class="me-box-head">
                    <span class="me-box-title">Живой тест</span>
                    <span class="me-val" id="meFrameLabel">Закрыт</span>
                  </div>
                  <button type="button" class="me-test-btn" id="meTestBtn">
                    <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><polygon points="6 3 20 12 6 21 6 3"/></svg>
                    <span>Тест речи</span>
                  </button>
                  <input type="range" class="me-range" id="meScrubRange" min="0" max="8" step="1" value="0" aria-label="Уровень открытия рта">
                  <div class="me-viseme-pills" id="meVisemePills">
                    <button type="button" class="me-viseme-pill active" data-vframe="m:0">Закрыт</button>
                    <button type="button" class="me-viseme-pill" data-vframe="m:7">Открыт</button>
                    <button type="button" class="me-viseme-pill" data-vframe="v:rounded">О</button>
                    <button type="button" class="me-viseme-pill" data-vframe="v:wide">И</button>
                    <button type="button" class="me-viseme-pill" data-vframe="v:teeth">Зубы</button>
                  </div>
                </div>

                <output class="me-status" id="meStatus" role="status"></output>
              </div>

              <div class="me-footer">
                <div class="me-footer-nav">
                  <button type="button" class="me-mini-btn" id="mePrevPoseBtn">← Назад</button>
                  <button type="button" class="me-mini-btn" id="meNextPoseBtn">Следующая →</button>
                </div>
                <button type="button" class="me-save-btn" id="meDoneBtn">Готово</button>
              </div>
            </aside>
          </div>
        </div>
      `;
      document.body.appendChild(dialog);
    }

    const q = id => dialog.querySelector('#' + id);
    const poseTabs = q('mePoseTabs');
    const zoomPlane = q('meZoomPlane');
    const baseImg = q('meBaseImg');
    const cropImg = q('meCropImg');
    const overlaySvg = q('meOverlaySvg');
    const stageBadge = q('meStageBadge');
    const openingRange = q('meOpeningRange');
    const openingVal = q('meOpeningVal');
    const testBtn = q('meTestBtn');
    const scrubRange = q('meScrubRange');
    const frameLabel = q('meFrameLabel');
    const visemePills = q('meVisemePills');
    const statusEl = q('meStatus');
    const toggleOverlayBtn = q('meToggleOverlayBtn');
    const autoDetectBtn = q('meAutoDetectBtn');
    const replaceFile = q('meReplaceFile');
    const recenterBtn = q('meRecenterBtn');
    const prevPoseBtn = q('mePrevPoseBtn');
    const nextPoseBtn = q('meNextPoseBtn');
    const doneBtn = q('meDoneBtn');

    let poses = [];
    let activeIdx = 0;
    let zoomMode = 'mouth';
    let showOverlay = true;
    let focal = { fx: 0.5, fy: 0.36, scale: 2.6 };
    let playingTimer = 0;
    let playTick = 0;
    let busyTest = false;
    let onApplyCallback = null;
    let dragState = null;
    let editorOptions = { saveOnDoneOnly: false, labelPrefix: 'Поза', singleLabel: 'Портрет' };

    function poseImagePayload(pose) {
      if (pose?.imageDataUrl && pose.imageDataUrl.startsWith('data:')) {
        return { image: pose.imageDataUrl.split(',')[1] };
      }
      if (pose?.portraitKey) {
        return { portraitKey: pose.portraitKey };
      }
      throw Error('Изображение позы не загружено');
    }

    function readImageFile(file) {
      if (file.size > 8 * 1024 * 1024) return Promise.reject(Error('Выберите изображение до 8 МБ'));
      return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(Error('Не удалось прочитать файл'));
        reader.readAsDataURL(file);
      });
    }

    const SPEECH_SEQ = [
      'm:0', 'm:3', 'm:6', 'm:4', 'v:rounded', 'm:7', 'm:2',
      'v:wide', 'm:5', 'm:8', 'm:3', 'v:teeth', 'm:6', 'm:2',
      'm:0', 'm:0', 'm:4', 'm:7', 'v:rounded', 'm:5', 'm:1', 'm:0',
    ];

    function activePose() {
      return poses[activeIdx] || null;
    }

    function setStatus(msg = '', isError = false) {
      statusEl.textContent = msg;
      statusEl.classList.toggle('is-error', Boolean(isError && msg));
    }

    function computeFocal(cal) {
      const span = Math.max(0.06, Math.abs(cal.right[0] - cal.left[0]));
      return {
        fx: (cal.left[0] + cal.right[0]) / 2,
        fy: clamp((cal.left[1] + cal.right[1]) / 2 + cal.bend + 0.04, 0.1, 0.9),
        scale: clamp(0.42 / span, 1.8, 3.6),
      };
    }

    function applyZoomTransform(animate = true) {
      zoomPlane.classList.toggle('is-dragging', !animate);
      if (zoomMode !== 'mouth') {
        zoomPlane.style.transform = 'scale(1) translate(0px, 0px)';
        return;
      }
      const w = baseImg.clientWidth;
      const h = baseImg.clientHeight;
      if (!w || !h) return;
      const dx = -(focal.fx - 0.5) * w;
      const dy = -(focal.fy - 0.5) * h;
      zoomPlane.style.transform = `scale(${focal.scale.toFixed(3)}) translate(${dx.toFixed(1)}px, ${dy.toFixed(1)}px)`;
    }

    function stopPlayback() {
      if (playingTimer) {
        clearInterval(playingTimer);
        playingTimer = 0;
      }
      testBtn.classList.remove('is-playing');
      testBtn.innerHTML = `<svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true"><polygon points="6 3 20 12 6 21 6 3"/></svg><span>Тест речи</span>`;
      stageBadge.classList.remove('is-playing');
      overlaySvg.classList.toggle('is-hidden', !showOverlay);
    }

    function resetPreviewFrame() {
      cropImg.hidden = true;
      cropImg.removeAttribute('src');
      scrubRange.value = '0';
      frameLabel.textContent = 'Закрыт';
      visemePills.querySelectorAll('[data-vframe]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.vframe === 'm:0');
      });
      stageBadge.textContent = activePose()?.detected === false
        ? 'Наложите рот вручную и нажмите «Тест речи»'
        : 'Перетяните линию или уголки, затем «Тест речи»';
    }

    function showTestToken(token, testData) {
      if (!testData || !testData.cropBox) return;
      const { x, y, w, h, imgW, imgH } = testData.cropBox;
      let src = '';
      let label = 'Закрыт';
      if (token.startsWith('m:')) {
        const idx = clamp(Number(token.slice(2)), 0, 8);
        src = testData.frames?.[idx] || '';
        label = idx === 0 ? 'Закрыт' : `${Math.round((idx / 8) * 100)}%`;
        scrubRange.value = String(idx);
      } else if (token.startsWith('v:')) {
        const shape = token.slice(2);
        src = testData.visemes?.[shape] || '';
        label = shape === 'rounded' ? 'О / У' : shape === 'wide' ? 'И / Е' : 'Зубы';
      }
      if (!src) return;
      cropImg.style.left = `${(x / imgW) * 100}%`;
      cropImg.style.top = `${(y / imgH) * 100}%`;
      cropImg.style.width = `${(w / imgW) * 100}%`;
      cropImg.style.height = `${(h / imgH) * 100}%`;
      cropImg.src = src;
      cropImg.hidden = false;
      frameLabel.textContent = label;
      visemePills.querySelectorAll('[data-vframe]').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.vframe === token);
      });
    }

    async function ensureTestFrames() {
      const pose = activePose();
      if (!pose || !pose.imageDataUrl) throw Error('Изображение позы не загружено');
      const key = calKey(pose.calibration);
      if (pose.testCache && pose.testCache.key === key) {
        return pose.testCache.data;
      }
      if (busyTest) return null;
      busyTest = true;
      testBtn.disabled = true;
      setStatus('Строим кадры рта для теста…');
      try {
        const data = await postJson('/api/admin/pose/test', {
          ...poseImagePayload(pose),
          calibration: pose.calibration,
        });
        pose.testCache = { key, data };
        setStatus('');
        return data;
      } finally {
        busyTest = false;
        testBtn.disabled = false;
      }
    }

    async function startSpeechTest() {
      if (playingTimer) {
        stopPlayback();
        resetPreviewFrame();
        return;
      }
      try {
        const data = await ensureTestFrames();
        if (!data) return;
        playTick = 0;
        overlaySvg.classList.add('is-hidden');
        testBtn.classList.add('is-playing');
        testBtn.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="currentColor" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg><span>Стоп</span>`;
        stageBadge.textContent = 'Идёт тест речи — оцените линию губ и уголки';
        stageBadge.classList.add('is-playing');
        showTestToken(SPEECH_SEQ[0], data);
        playingTimer = setInterval(() => {
          playTick = (playTick + 1) % SPEECH_SEQ.length;
          showTestToken(SPEECH_SEQ[playTick], data);
        }, 72);
      } catch (err) {
        setStatus(err.message, true);
      }
    }

    function drawOverlay() {
      const pose = activePose();
      if (!pose) return;
      const imgW = pose.width || baseImg.naturalWidth || 960;
      const imgH = pose.height || baseImg.naturalHeight || 960;
      overlaySvg.setAttribute('viewBox', `0 0 ${imgW} ${imgH}`);
      overlaySvg.replaceChildren();
      overlaySvg.classList.toggle('is-hidden', !showOverlay || Boolean(playingTimer));

      const cal = pose.calibration;
      const x0 = cal.left[0] * (imgW - 1);
      const y0 = cal.left[1] * (imgH - 1);
      const x1 = cal.right[0] * (imgW - 1);
      const y1 = cal.right[1] * (imgH - 1);
      const span = Math.max(8, x1 - x0);
      const cx = (x0 + x1) / 2;
      const ymid = (y0 + y1) / 2;
      const bendPx = cal.bend * imgW;
      const c0 = ymid + bendPx;
      const c1 = (y1 - y0) / span;
      const c2 = -bendPx / ((span / 2) * (span / 2));
      const hMax = span * 0.17 * cal.opening;

      const lipPts = [];
      const topPts = [];
      const botPts = [];
      const steps = 32;
      for (let i = 0; i <= steps; i++) {
        const xx = x0 + (span * i) / steps;
        const dx = xx - cx;
        const yy = c0 + c1 * dx + c2 * dx * dx;
        const u = dx / (span / 2);
        const w = (i === 0 || i === steps) ? 0 : Math.max(0, Math.cos((u * Math.PI) / 2));
        lipPts.push([xx, yy]);
        topPts.push([xx, yy - 0.16 * hMax * w]);
        botPts.push([xx, yy + 0.96 * hMax * w]);
      }

      const lipPathD = lipPts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ');
      const cavPts = topPts.concat(botPts.slice(1, -1).reverse());
      const cavPathD = cavPts.map((p, i) => `${i === 0 ? 'M' : 'L'}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(' ') + ' Z';

      const strokeScale = Math.max(1.2, span / 90);
      const handleR = Math.max(4.5, span * 0.055);

      const cavity = svgEl('path', {
        d: cavPathD,
        fill: 'rgba(216, 248, 40, 0.20)',
        stroke: 'rgba(216, 248, 40, 0.65)',
        'stroke-width': (1.4 * strokeScale).toFixed(2),
        'stroke-dasharray': `${(4 * strokeScale).toFixed(1)} ${(3 * strokeScale).toFixed(1)}`,
        class: 'me-hit-move',
        'data-handle': 'move',
      });

      const hitLine = svgEl('path', {
        d: lipPathD,
        fill: 'none',
        stroke: 'transparent',
        'stroke-width': (Math.max(14, span * 0.18)).toFixed(1),
        class: 'me-hit-move',
        'data-handle': 'move',
      });

      const lipLineShadow = svgEl('path', {
        d: lipPathD,
        fill: 'none',
        stroke: 'rgba(0, 0, 0, 0.78)',
        'stroke-width': (4.2 * strokeScale).toFixed(2),
        'stroke-linecap': 'round',
        'pointer-events': 'none',
      });

      const lipLine = svgEl('path', {
        d: lipPathD,
        fill: 'none',
        stroke: '#D8F828',
        'stroke-width': (2.2 * strokeScale).toFixed(2),
        'stroke-linecap': 'round',
        'pointer-events': 'none',
      });

      const leftDot = svgEl('circle', {
        cx: x0.toFixed(1),
        cy: y0.toFixed(1),
        r: handleR.toFixed(1),
        fill: '#FFFFFF',
        stroke: '#0A0B0D',
        'stroke-width': (1.8 * strokeScale).toFixed(2),
        class: 'me-handle-corner',
        'data-handle': 'left',
      });

      const rightDot = svgEl('circle', {
        cx: x1.toFixed(1),
        cy: y1.toFixed(1),
        r: handleR.toFixed(1),
        fill: '#FFFFFF',
        stroke: '#0A0B0D',
        'stroke-width': (1.8 * strokeScale).toFixed(2),
        class: 'me-handle-corner',
        'data-handle': 'right',
      });

      const bendR = (handleR * 0.85).toFixed(1);
      const bendDot = svgEl('circle', {
        cx: cx.toFixed(1),
        cy: c0.toFixed(1),
        r: bendR,
        fill: '#D8F828',
        stroke: '#0A0B0D',
        'stroke-width': (1.6 * strokeScale).toFixed(2),
        class: 'me-handle-bend',
        'data-handle': 'bend',
      });

      const jawY = c0 + hMax * 0.96;
      const jawDot = svgEl('rect', {
        x: (cx - handleR * 0.95).toFixed(1),
        y: (jawY - handleR * 0.55).toFixed(1),
        width: (handleR * 1.9).toFixed(1),
        height: (handleR * 1.1).toFixed(1),
        rx: (handleR * 0.55).toFixed(1),
        fill: '#FF5E47',
        stroke: '#0A0B0D',
        'stroke-width': (1.4 * strokeScale).toFixed(2),
        class: 'me-handle-jaw',
        'data-handle': 'jaw',
      });

      overlaySvg.append(cavity, hitLine, lipLineShadow, lipLine, leftDot, rightDot, bendDot, jawDot);
    }

    function renderPoseTabs() {
      poseTabs.replaceChildren();
      poses.forEach((pose, idx) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        const isWarn = pose.imageDataUrl && !pose.detected && !pose.adjusted;
        const isOk = Boolean(pose.imageDataUrl && (pose.detected || pose.adjusted));
        btn.className = 'me-pose-tab' + (idx === activeIdx ? ' active' : '') + (isOk ? ' is-ok' : isWarn ? ' is-warn' : '');
        btn.disabled = !pose.imageDataUrl;
        const tabLabel = poses.length === 1
          ? (editorOptions.singleLabel || 'Портрет')
          : `${editorOptions.labelPrefix || 'Поза'} ${idx + 1}`;
        btn.innerHTML = `<span class="me-pose-dot" aria-hidden="true"></span><span>${tabLabel}</span>`;
        btn.onclick = () => selectPose(idx);
        poseTabs.append(btn);
      });
      prevPoseBtn.disabled = !poses.slice(0, activeIdx).some(p => p.imageDataUrl);
      nextPoseBtn.disabled = !poses.slice(activeIdx + 1).some(p => p.imageDataUrl);
    }

    function syncControlSliders() {
      const pose = activePose();
      if (!pose) return;
      const pct = Math.round(pose.calibration.opening * 100);
      openingRange.value = String(pct);
      openingVal.textContent = `${pct}%`;
    }

    function selectPose(idx) {
      stopPlayback();
      activeIdx = clamp(idx, 0, poses.length - 1);
      const pose = activePose();
      if (!pose || !pose.imageDataUrl) return;
      setStatus('');
      renderPoseTabs();
      syncControlSliders();
      resetPreviewFrame();
      focal = computeFocal(pose.calibration);
      if (baseImg.dataset.srcKey !== pose.imageDataUrl) {
        baseImg.onload = () => {
          pose.width = pose.width || baseImg.naturalWidth || 960;
          pose.height = pose.height || baseImg.naturalHeight || 960;
          requestAnimationFrame(() => {
            drawOverlay();
            applyZoomTransform(false);
          });
        };
        baseImg.dataset.srcKey = pose.imageDataUrl;
        baseImg.src = pose.imageDataUrl;
      } else {
        requestAnimationFrame(() => {
          drawOverlay();
          applyZoomTransform(false);
        });
      }
    }

    function pointNorm(clientX, clientY) {
      const rect = overlaySvg.getBoundingClientRect();
      if (!rect.width || !rect.height) return [0.5, 0.36];
      return [
        clamp((clientX - rect.left) / rect.width, 0.01, 0.99),
        clamp((clientY - rect.top) / rect.height, 0.01, 0.99),
      ];
    }

    overlaySvg.addEventListener('pointerdown', e => {
      const handleEl = e.target.closest('[data-handle]');
      const pose = activePose();
      if (!handleEl || !pose) return;
      e.preventDefault();
      stopPlayback();
      resetPreviewFrame();
      const [nx, ny] = pointNorm(e.clientX, e.clientY);
      dragState = {
        mode: handleEl.dataset.handle,
        startNorm: [nx, ny],
        startCal: cloneCal(pose.calibration),
      };
      overlaySvg.setPointerCapture(e.pointerId);
    });

    overlaySvg.addEventListener('pointermove', e => {
      if (!dragState) return;
      const pose = activePose();
      if (!pose) return;
      const [nx, ny] = pointNorm(e.clientX, e.clientY);
      const { mode, startNorm, startCal } = dragState;
      const cal = pose.calibration;
      if (mode === 'move') {
        const dx = nx - startNorm[0];
        const dy = ny - startNorm[1];
        const minX = Math.min(startCal.left[0], startCal.right[0]);
        const maxX = Math.max(startCal.left[0], startCal.right[0]);
        const minY = Math.min(startCal.left[1], startCal.right[1]);
        const maxY = Math.max(startCal.left[1], startCal.right[1]);
        const clampedDx = clamp(dx, 0.02 - minX, 0.98 - maxX);
        const clampedDy = clamp(dy, 0.02 - minY, 0.98 - maxY);
        cal.left = [startCal.left[0] + clampedDx, startCal.left[1] + clampedDy];
        cal.right = [startCal.right[0] + clampedDx, startCal.right[1] + clampedDy];
      } else if (mode === 'left') {
        cal.left = [clamp(nx, 0.02, cal.right[0] - 0.025), clamp(ny, 0.02, 0.98)];
      } else if (mode === 'right') {
        cal.right = [clamp(nx, cal.left[0] + 0.025, 0.98), clamp(ny, 0.02, 0.98)];
      } else if (mode === 'bend') {
        const ymid = (cal.left[1] + cal.right[1]) / 2;
        const imgW = pose.width || baseImg.naturalWidth || 960;
        const imgH = pose.height || baseImg.naturalHeight || 960;
        const dyPx = (ny - ymid) * imgH;
        cal.bend = clamp(dyPx / imgW, -0.15, 0.15);
      } else if (mode === 'jaw') {
        const imgW = pose.width || baseImg.naturalWidth || 960;
        const imgH = pose.height || baseImg.naturalHeight || 960;
        const span = Math.max(0.025, cal.right[0] - cal.left[0]) * imgW;
        const ymid = (cal.left[1] + cal.right[1]) / 2;
        const c0 = ymid * imgH + cal.bend * imgW;
        const distPx = Math.max(4, ny * imgH - c0);
        const nextOpening = distPx / (span * 0.17 * 0.96);
        cal.opening = clamp(Number(nextOpening.toFixed(2)), 0.55, 1.45);
        syncControlSliders();
      }
      pose.adjusted = true;
      pose.testCache = null;
      drawOverlay();
    });

    const endDrag = e => {
      if (!dragState) return;
      dragState = null;
      if (e.pointerId !== undefined) {
        try { overlaySvg.releasePointerCapture(e.pointerId); } catch {}
      }
      renderPoseTabs();
    };
    overlaySvg.addEventListener('pointerup', endDrag);
    overlaySvg.addEventListener('pointercancel', endDrag);

    q('meZoomSeg').addEventListener('click', e => {
      const btn = e.target.closest('[data-zoom]');
      if (!btn) return;
      zoomMode = btn.dataset.zoom;
      q('meZoomSeg').querySelectorAll('[data-zoom]').forEach(b => b.classList.toggle('active', b === btn));
      if (zoomMode === 'mouth' && activePose()) {
        focal = computeFocal(activePose().calibration);
      }
      applyZoomTransform(true);
    });

    recenterBtn.onclick = () => {
      const pose = activePose();
      if (!pose) return;
      zoomMode = 'mouth';
      q('meZoomSeg').querySelectorAll('[data-zoom]').forEach(b => b.classList.toggle('active', b.dataset.zoom === 'mouth'));
      focal = computeFocal(pose.calibration);
      applyZoomTransform(true);
    };

    toggleOverlayBtn.onclick = () => {
      showOverlay = !showOverlay;
      toggleOverlayBtn.classList.toggle('active', showOverlay);
      overlaySvg.classList.toggle('is-hidden', !showOverlay || Boolean(playingTimer));
    };

    autoDetectBtn.onclick = async () => {
      const pose = activePose();
      if (!pose || !pose.imageDataUrl) return;
      stopPlayback();
      resetPreviewFrame();
      autoDetectBtn.disabled = true;
      setStatus('Ищем губы нейросетью…');
      try {
        const res = await postJson('/api/admin/pose/detect', poseImagePayload(pose));
        pose.calibration = cloneCal(res.params);
        pose.detected = Boolean(res.detected);
        pose.adjusted = Boolean(res.detected);
        pose.width = res.width || pose.width;
        pose.height = res.height || pose.height;
        pose.testCache = null;
        focal = computeFocal(pose.calibration);
        syncControlSliders();
        renderPoseTabs();
        drawOverlay();
        applyZoomTransform(true);
        setStatus(res.detected ? 'Губы найдены — нажмите «Тест речи» для проверки.' : 'Нейросеть не распознала лицо — перетяните линию на рот вручную.', !res.detected);
      } catch (err) {
        setStatus(err.message, true);
      } finally {
        autoDetectBtn.disabled = false;
      }
    };

    if (replaceFile) {
      replaceFile.onchange = async () => {
        const file = replaceFile.files?.[0];
        const pose = activePose();
        if (!file || !pose) return;
        stopPlayback();
        resetPreviewFrame();
        setStatus('Загружаем картинку и ищем губы…');
        try {
          const dataUrl = await readImageFile(file);
          pose.imageDataUrl = dataUrl;
          pose.replacedImageBase64 = dataUrl.split(',')[1];
          pose.portraitKey = '';
          pose.width = 0;
          pose.height = 0;
          pose.testCache = null;
          pose.adjusted = true;
          try {
            const det = await postJson('/api/admin/pose/detect', { image: pose.replacedImageBase64 });
            pose.detected = Boolean(det.detected);
            pose.width = Number(det.width || 0);
            pose.height = Number(det.height || 0);
            if (det.params) pose.calibration = cloneCal(det.params);
            setStatus(det.detected ? 'Картинка заменена, губы найдены — проверьте и нажмите «Сохранить».' : 'Картинка заменена — наведите линию на рот вручную.', !det.detected);
          } catch {
            pose.detected = false;
            setStatus('Картинка заменена — наведите линию на рот вручную.');
          }
          selectPose(activeIdx);
        } catch (err) {
          setStatus(err.message, true);
        } finally {
          replaceFile.value = '';
        }
      };
    }

    openingRange.addEventListener('input', () => {
      const pose = activePose();
      if (!pose) return;
      stopPlayback();
      resetPreviewFrame();
      pose.calibration.opening = Number(openingRange.value) / 100;
      pose.adjusted = true;
      pose.testCache = null;
      openingVal.textContent = `${openingRange.value}%`;
      drawOverlay();
      renderPoseTabs();
    });

    testBtn.onclick = startSpeechTest;

    scrubRange.addEventListener('input', async () => {
      stopPlayback();
      const val = Number(scrubRange.value);
      try {
        const data = await ensureTestFrames();
        if (data) showTestToken(`m:${val}`, data);
      } catch (err) {
        setStatus(err.message, true);
      }
    });

    visemePills.addEventListener('click', async e => {
      const btn = e.target.closest('[data-vframe]');
      if (!btn) return;
      stopPlayback();
      try {
        const data = await ensureTestFrames();
        if (data) showTestToken(btn.dataset.vframe, data);
      } catch (err) {
        setStatus(err.message, true);
      }
    });

    prevPoseBtn.onclick = () => {
      for (let i = activeIdx - 1; i >= 0; i--) {
        if (poses[i]?.imageDataUrl) { selectPose(i); break; }
      }
    };
    nextPoseBtn.onclick = () => {
      for (let i = activeIdx + 1; i < poses.length; i++) {
        if (poses[i]?.imageDataUrl) { selectPose(i); break; }
      }
    };

    const closeModal = apply => {
      stopPlayback();
      if (apply && onApplyCallback) onApplyCallback(poses);
      dialog.close();
    };
    q('meCloseBtn').onclick = () => closeModal(!editorOptions.saveOnDoneOnly);
    doneBtn.onclick = () => closeModal(true);
    dialog.addEventListener('cancel', () => {
      stopPlayback();
      if (!editorOptions.saveOnDoneOnly && onApplyCallback) onApplyCallback(poses);
    });

    return {
      open(poseItems, startIndex = 0, onApply = null, options = {}) {
        editorOptions = {
          saveOnDoneOnly: Boolean(options?.saveOnDoneOnly),
          labelPrefix: options?.labelPrefix || 'Поза',
          singleLabel: options?.singleLabel || 'Портрет',
        };
        doneBtn.textContent = editorOptions.saveOnDoneOnly ? 'Сохранить' : 'Готово';
        poses = poseItems.map(item => ({
          imageDataUrl: item?.imageDataUrl || '',
          portraitKey: item?.portraitKey || '',
          replacedImageBase64: item?.replacedImageBase64 || '',
          detected: Boolean(item?.detected),
          adjusted: Boolean(item?.adjusted),
          width: item?.width || 0,
          height: item?.height || 0,
          calibration: cloneCal(item?.calibration),
          testCache: item?.testCache || null,
        }));
        onApplyCallback = onApply;
        showOverlay = true;
        toggleOverlayBtn.classList.add('active');
        zoomMode = 'mouth';
        q('meZoomSeg').querySelectorAll('[data-zoom]').forEach(b => b.classList.toggle('active', b.dataset.zoom === 'mouth'));
        const firstValid = poses[startIndex]?.imageDataUrl
          ? startIndex
          : Math.max(0, poses.findIndex(p => p.imageDataUrl));
        dialog.showModal();
        selectPose(firstValid);
      },
    };
  }

  window.FlowMouthEditor = {
    create: createMouthEditorModal,
    defaultCalibration: DEFAULT_CALIBRATION,
    cloneCalibration: cloneCal,
  };
})();
