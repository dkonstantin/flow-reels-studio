'use strict';
const el = id => document.getElementById(id);
let slug = new URLSearchParams(location.search).get('reel');
let id = slug ? encodeURIComponent(slug) : '';
const urlTab = new URLSearchParams(location.search).get('tab');
const movie = el('movie'), pic = el('picture'), form = el('note');
const canAnnotate = () => pic.classList.contains('can-annotate');
let map, notes = [], start, pending, key;
let live = false, loading = false, version, wantedFrame, attemptedRevision;
let allReels = [];
let currentSidebarTab = (urlTab === 'done' || urlTab === 'active')
  ? urlTab
  : (sessionStorage.getItem('flow-review-sidebar-tab') || 'active');
let currentPlatform = 'instagram';
let availablePlatforms = { instagram: false, other: false, clean: false };
let resumeTime = null, resumePlaying = false;
let mediaSnapshot, reelSelection = 0, polling = false;
const heardSignals = new Map();
let hitStageSlug = '', hitStageRev = '', hitStagePlat = '';
let hitFrameReady = false, hitLoading = false, hitLastSyncFrame = -1;
let hitStageSeq = 0, hitExplainerTimer = null, hitExplainerSyncAt = 0;
let liveEditRafId = 0;
let dragStartHit = null, lastPointerClient = null;
let noteFlashTimer = null, selectFlashTimer = null, copyFlashTimer = null;
let activeNoteIndex = -1;

let cardEditorState = null;
let cardEditorMode = 'edit';
const uiCardPatches = new Map();
const previewPatchBoxes = new Map();
const domBaseSnapshots = new WeakMap();
let cardAutoSaveTimer = null;
const unsavedCardEdits = new Map();
const cardSavesInFlight = new Map();
let serverHasPendingCardEdits = false;
let mediaPanDrag = null;
let canvasEyedropperActive = false;
let eyedropperCanvas = null, eyedropperCtx = null;
let activeErrorDetail = null;
const seenErrorIds = new Set((() => {
  try { return JSON.parse(sessionStorage.getItem('flow-review-seen-errors') || '[]'); } catch { return []; }
})());

const hitAlphaCanvas = document.createElement('canvas');
hitAlphaCanvas.width = 1;
hitAlphaCanvas.height = 1;
const hitAlphaCtx = hitAlphaCanvas.getContext('2d', { willReadFrequently: true });

const frame = () => live ? Number(el('releaseTime').value) :
  Math.max(0, Math.min(Number(el('seek').max), Math.floor(movie.currentTime * (map?.fps || 30) + .001)));
const pause = () => live ? player.pause() : movie.pause();

new ResizeObserver(() => {
  const hf = el('hitFrame');
  if (hf && pic?.clientWidth && pic?.clientHeight) {
    const sc = Math.min(pic.clientWidth / 1080, pic.clientHeight / 1920);
    const ox = Math.round((pic.clientWidth - 1080 * sc) / 2);
    const oy = Math.round((pic.clientHeight - 1920 * sc) / 2);
    hf.style.transform = `translate(${ox}px, ${oy}px) scale(${sc})`;
  }
  refreshEditableMark();
}).observe(pic);

function setPlayIcon(isPlaying) {
  const pBtn = el(live ? 'playRelease' : 'play');
  if (!pBtn) return;
  pBtn.innerHTML = isPlaying
    ? `<svg class="icon-pause" viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>`
    : `<svg class="icon-play" viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>`;
  pBtn.title = isPlaying ? 'Пауза' : 'Воспроизведение';
}

function lockControls(locked) {
  const pBtn = el(live ? 'playRelease' : 'play');
  const sInput = el(live ? 'releaseTime' : 'seek');
  if (pBtn) pBtn.disabled = locked;
  if (sInput) sInput.disabled = locked;
  if (el('notes')) el('notes').inert = locked || !canAnnotate();
  if (el('add')) el('add').disabled = locked || !canAnnotate();
}

const player = releasePlayer(previewError, stage => {
  movie.pause();
  resetHitStage();
  hideHoverOverlay();
  map = stage.map;
  live = true;
  version = map.revision;
  loading = false;
  el('movie').hidden = el('exportControls').hidden = true;
  el('releaseFrame').hidden = el('liveControls').hidden = false;
  player.seek(wantedFrame);
  updateProductionOverlay(allReels.find(reel => reel.slug === slug));
  lockControls(!el('productionOverlay').hidden);
  showPlayerStatus('Правки доступны в живом предпросмотре.');
  recordReady(allReels.find(reel => reel.slug === slug), true);
  setPlayIcon(false);
  renderNotes();
});

function previewError(message) {
  loading = false;
  updateProductionOverlay(allReels.find(reel => reel.slug === slug));
  lockControls(!el('productionOverlay').hidden || (!live && !movie.readyState));
  showPlayerStatus('Ошибка живого предпросмотра. ' + message);
}

function showPlayerStatus(message) {
  const status = el('playerStatus');
  if (status.textContent !== message) status.textContent = message;
  status.hidden = !message;
}

async function refreshReview(revision) {
  if (loading || pending || start || document.hidden || !slug) return;
  if (!revision || revision === version || revision === attemptedRevision) return;
  attemptedRevision = revision;
  loading = true;
  try {
    wantedFrame = live || movie.currentTime ? frame() : Math.floor((Number(new URLSearchParams(location.hash.slice(1)).get('t')) || 0) * (map?.fps || 30));
    updateProductionOverlay(allReels.find(reel => reel.slug === slug));
    showMark(null);
    await player.open(slug, null, revision);
  } catch (err) { previewError(err.message); }
}

const stamp = t => {
  if (!Number.isFinite(t) || t < 0) return '0:00';
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  return m + ':' + s.toString().padStart(2, '0');
};

const stampWithMs = t => {
  if (!Number.isFinite(t) || t < 0) return '0:00:00';
  const m = Math.floor(t / 60);
  const s = (t % 60).toFixed(2).padStart(5, '0');
  return m + ':' + s;
};

const pct = n => Math.round(n * 10000) / 100;

function updateSeekSliderProgress(input) {
  if (!input || !input.max || Number(input.max) <= 0) return;
  const percent = (Number(input.value) / Number(input.max)) * 100;
  input.style.background = `linear-gradient(to right, #D8F828 ${percent}%, #252830 ${percent}%)`;
}

function describeCardEditSummary(entry) {
  if (!entry) return 'Правка';
  const kind = entry.kind || 'card';
  const d = entry.draft || {};
  const b = entry.baseline || {};
  if (kind === 'lettering') {
    const txt = String(d.text || '').replace(/\s+/g, ' ').trim();
    return txt ? `Леттеринг «${shortLabel(txt, 22)}»` : 'Убран леттеринг';
  }
  if (kind === 'label') {
    const txt = String(d.label || '').trim();
    return map?.format === 'explainer' ? `Этап «${shortLabel(txt, 22)}»` : `Шапка «${shortLabel(txt, 22)}»`;
  }
  if (kind === 'overlay') {
    if (d.hidden) return 'Убрана плашка';
    const txt = String(d.text || '').trim();
    return txt ? `Плашка «${shortLabel(txt, 22)}»` : 'Правка плашки';
  }
  const parts = [];
  if (entry.isMedia) {
    const z = Math.round(Number(d.media_zoom || 1) * 100);
    const bz = Math.round(Number(b.media_zoom || 1) * 100);
    if (z !== bz) parts.push(`Масштаб ${z}%`);
    const mx = Math.round(Number(d.media_x || 0));
    const my = Math.round(Number(d.media_y || 0));
    const bmx = Math.round(Number(b.media_x || 0));
    const bmy = Math.round(Number(b.media_y || 0));
    if (mx !== bmx || my !== bmy) parts.push(`Сдвиг ${mx > 0 ? '+' : ''}${mx}/${my > 0 ? '+' : ''}${my}%`);
    if ((d.fit || 'contain') !== (b.fit || 'contain')) {
      parts.push(d.fit === 'cover' ? 'Заполнить' : 'Вписать');
    }
    if ((d.badge || '') !== (b.badge || '')) {
      parts.push(d.badge ? `Подпись «${shortLabel(d.badge, 18)}»` : 'Убрана подпись');
    }
  } else {
    if ((d.text || '') !== (b.text || '')) {
      parts.push(`Текст «${shortLabel(d.text, 20)}»`);
    }
    if ((d.kpi || '') !== (b.kpi || '')) {
      parts.push(d.kpi ? `KPI «${shortLabel(d.kpi, 14)}»` : 'Убран KPI');
    }
    if (String(d.num ?? '') !== String(b.num ?? '')) {
      parts.push(d.num ? `Цифра ${d.num}` : 'Убрана цифра');
    }
    if ((d.icon || '') !== (b.icon || '')) {
      const iconName = String(d.icon || '').replace(/^ai_icon:/, '').replace(/\.[^.]+$/, '');
      parts.push(iconName ? `Иконка ${iconName}` : 'Убрана иконка');
    }
    const ts = Math.round(Number(d.text_scale || 1) * 100);
    const bts = Math.round(Number(b.text_scale || 1) * 100);
    if (ts !== bts) parts.push(`Шрифт ${ts}%`);
    if ((d.card_ink || '') !== (b.card_ink || '')) {
      parts.push(d.card_ink === '#FFFFFF' ? 'Белый текст' : (d.card_ink === '#111111' ? 'Чёрный текст' : 'Текст авто'));
    }
  }
  if ((d.card_bg || '') !== (b.card_bg || '')) {
    parts.push(d.card_bg ? `Фон ${d.card_bg}` : 'Фон авто');
  }
  return parts.length ? parts.join(', ') : 'Правка карточки';
}

function cardPatchesStorageKey() {
  return slug ? `flow-review/${slug}/card-edits` : '';
}

function persistCardPatches() {
  const sk = cardPatchesStorageKey();
  if (!sk) return;
  try {
    if (!uiCardPatches.size) {
      localStorage.removeItem(sk);
      return;
    }
    const curReel = allReels.find(r => r.slug === slug);
    const mediaRev = curReel?.media?.[currentPlatform] || map?.revision || '';
    const items = Array.from(uiCardPatches.entries()).map(([k, v]) => [k, v]);
    localStorage.setItem(sk, JSON.stringify({ mediaRev, items }));
  } catch {}
}

function restoreCardPatches(expectedMediaRev) {
  const sk = cardPatchesStorageKey();
  uiCardPatches.clear();
  if (!sk) return;
  try {
    const raw = localStorage.getItem(sk);
    if (!raw) return;
    const parsed = JSON.parse(raw);
    if (expectedMediaRev && parsed.mediaRev && parsed.mediaRev !== expectedMediaRev) {
      localStorage.removeItem(sk);
      return;
    }
    if (Array.isArray(parsed.items)) {
      for (const [k, v] of parsed.items) {
        if (k && v && typeof v === 'object') uiCardPatches.set(k, v);
      }
    }
  } catch {}
}

function openCardEditFromRow(entry) {
  if (!entry || !map?.screens?.[entry.screenIndex]) return;
  pause();
  const fps = map?.fps || 30;
  const sc = map.screens[entry.screenIndex];
  const targetFrame = Number.isFinite(entry.frame) ? entry.frame : Math.min(sc.end - 1, sc.start + 15);
  const targetTime = targetFrame / fps;
  if (live) player.seek(targetFrame);
  else {
    movie.currentTime = targetTime;
    syncHitFrame(targetFrame, true);
  }
  const kind = entry.kind || 'card';
  if (kind === 'lettering') {
    const box = frameBox(74, 1445, 430, 245, false);
    addNote(box, true, {
      kind: 'lettering',
      path: `screens[${entry.screenIndex}].lettering`,
      hoverLabel: 'Леттеринг',
      targetLabel: 'Леттеринг',
      boxPct: box,
      isSubTarget: false,
    });
    return;
  }
  if (kind === 'label') {
    const rail = map?.format === 'explainer';
    const box = sceneHeaderBounds(sc, rail);
    addNote(box, true, {
      kind: rail ? 'rail' : 'hdr-mute',
      path: `screens[${entry.screenIndex}].label`,
      hoverLabel: entry.title || (rail ? 'Рельса' : 'Шапка'),
      targetLabel: entry.title || (rail ? 'Рельса' : 'Шапка'),
      boxPct: box,
      isSubTarget: false,
    });
    return;
  }
  if (kind === 'overlay') {
    const ov = sc.overlays?.[entry.overlayIndex];
    const box = ov ? overlayBounds(sc, ov, entry.overlayIndex, targetFrame - sc.start, map?.format === 'explainer') : null;
    addNote(box, true, {
      kind: ov?.type || 'stamp',
      path: `screens[${entry.screenIndex}].overlays[${entry.overlayIndex}]`,
      hoverLabel: entry.title || 'Плашка',
      targetLabel: entry.title || 'Плашка',
      boxPct: box,
      isSubTarget: false,
    });
    return;
  }
  const path = `screens[${entry.screenIndex}].cards[${entry.cardIndex}]`;
  const box = cardBounds(sc, entry.cardIndex, targetFrame - sc.start);
  addNote(box, true, {
    kind: 'card',
    path,
    hoverLabel: entry.title || `Плашка ${entry.cardIndex + 1}`,
    targetLabel: entry.title || `Плашка ${entry.cardIndex + 1}`,
    boxPct: box,
    isSubTarget: false,
  });
}

function renderNotes() {
  const list = el('notes');
  if (!list) return;
  list.replaceChildren();

  const fps = map?.fps || 30;

  // 1. Визуальные правки карточек из редактора (отображаются сверху списка)
  for (const [pKey, entry] of uiCardPatches.entries()) {
    const li = document.createElement('li');
    li.className = 'note-row is-card-edit-row';
    li.title = 'Нажмите, чтобы открыть карточку в редакторе';

    const sc = map?.screens?.[entry.screenIndex];
    const rowFrame = Number.isFinite(entry.frame) ? entry.frame : (sc ? sc.start + 10 : 0);
    const summary = describeCardEditSummary(entry);
    const label = entry.title || `Плашка ${entry.cardIndex + 1}`;

    const jump = document.createElement('button');
    jump.className = 'note-jump-pill';
    jump.type = 'button';
    jump.title = 'Перейти к карточке';
    jump.textContent = stamp(rowFrame / fps);
    jump.onclick = (e) => {
      e.stopPropagation();
      openCardEditFromRow(entry);
    };

    const textSpan = document.createElement('span');
    textSpan.className = 'note-text-line';
    textSpan.textContent = summary;
    textSpan.title = summary;

    const targetTag = document.createElement('span');
    targetTag.className = 'note-target-tag';
    const eKind = entry.kind || 'card';
    targetTag.textContent = eKind === 'lettering'
      ? 'Леттеринг'
      : eKind === 'label'
        ? (map?.format === 'explainer' ? 'Рельса' : 'Шапка')
        : eKind === 'overlay'
          ? 'Плашка'
          : `Плашка ${entry.cardIndex + 1}`;
    targetTag.title = label;

    const del = document.createElement('button');
    del.className = 'note-delete-icon';
    del.type = 'button';
    del.title = 'Отменить правку карточки';
    del.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;
    del.onclick = (e) => {
      e.stopPropagation();
      revertCardEditByKey(pKey);
    };

    li.onclick = () => openCardEditFromRow(entry);
    li.append(jump, textSpan, targetTag, del);
    list.append(li);
  }

  // 2. Текстовые правки для агента
  notes.forEach((n, index) => {
    const li = document.createElement('li');
    li.className = 'note-row' + (index === activeNoteIndex ? ' is-active' : '');
    li.title = 'Нажмите, чтобы перейти к кадру и показать выделение';

    const jumpToNote = () => {
      pause();
      activeNoteIndex = index;
      list.querySelectorAll('.note-row').forEach((row, ri) => row.classList.toggle('is-active', ri === index + uiCardPatches.size));
      const targetTime = n.frame / fps;
      if (live) player.seek(n.frame);
      else {
        movie.currentTime = targetTime;
        syncHitFrame(n.frame, true);
      }
      showMark(n.box, shortLabel(n.label, 26), n.kind || inferNoteKind(n), { animate: true });
    };

    // 1. Таймкод перехода к кадру
    const jump = document.createElement('button');
    jump.className = 'note-jump-pill';
    jump.type = 'button';
    jump.title = 'Перейти к кадру';
    jump.textContent = stamp(n.frame / fps);
    jump.onclick = (e) => {
      e.stopPropagation();
      jumpToNote();
    };

    // 2. Текст правки в одну строчку
    const textSpan = document.createElement('span');
    textSpan.className = 'note-text-line';
    textSpan.textContent = n.text;
    textSpan.title = n.text;

    // 3. Метка выбранного элемента
    const targetTag = document.createElement('span');
    targetTag.className = 'note-target-tag';
    targetTag.textContent = n.label || '';
    targetTag.title = n.label || '';

    // 4. Кнопка удаления крестиком
    const del = document.createElement('button');
    del.className = 'note-delete-icon';
    del.type = 'button';
    del.title = 'Удалить';
    del.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>`;
    del.onclick = (e) => {
      e.stopPropagation();
      if (activeNoteIndex === index) {
        activeNoteIndex = -1;
        showMark(null);
      } else if (activeNoteIndex > index) {
        activeNoteIndex--;
      }
      notes.splice(index, 1);
      persist();
    };

    li.onclick = jumpToNote;
    li.append(jump, textSpan, targetTag, del);
    list.append(li);
  });

  const copyBtn = el('copy');
  const countBadge = el('promptCountBadge');
  const previewBar = el('promptPreviewBar');
  const previewBox = el('promptLivePreview');
  const toggleBtn = el('togglePromptPreview');
  const hasNotes = notes.length > 0;
  if (copyBtn) {
    copyBtn.disabled = !hasNotes;
    copyBtn.classList.toggle('is-ready', hasNotes);
  }
  if (countBadge) {
    countBadge.textContent = String(notes.length);
    countBadge.hidden = !hasNotes;
  }
  if (previewBar) previewBar.hidden = !hasNotes;
  if (previewBox) {
    if (!hasNotes) {
      previewBox.hidden = true;
      previewBox.value = '';
      if (toggleBtn) {
        toggleBtn.setAttribute('aria-expanded', 'false');
        toggleBtn.textContent = 'Показать текст';
      }
    } else {
      previewBox.value = buildPromptText();
    }
  }
  const fallback = el('fallback');
  if (fallback) fallback.hidden = true;
}

function persist() {
  renderNotes();
  try {
    localStorage.setItem(key, JSON.stringify(notes));
  } catch {
    el('status').textContent = 'Заметки доступны в этой вкладке. Скопируйте их перед закрытием.';
  }
}

function inferNoteKind(note) {
  if (!note) return '';
  if (note.kind) return note.kind;
  const p = String(note.path || '');
  const l = String(note.label || '').toLowerCase();
  if (p.startsWith('captions[')) return l.includes('ключев') ? 'caption-kw' : 'caption';
  if (p === 'character_schedule') return 'character';
  if (p.includes('.overlays[')) {
    if (l.includes('печать')) return 'stamp';
    if (l.includes('клик')) return 'cursor-click';
    if (l.includes('мини-плашк') || l.includes('плашка')) return 'pill';
    return 'arrow';
  }
  if (p.includes('.lettering')) return 'lettering';
  if (p.endsWith('.bg')) return 'bg';
  if (l.includes('cta')) return 'cta-card';
  if (p.includes('.cards[')) return 'card';
  return '';
}

function positionTagEdge(tagEl, leftPct, topPct) {
  if (!tagEl) return;
  tagEl.style.left = '';
  tagEl.style.right = '';
  tagEl.classList.toggle('inside-top', topPct < 6);
  tagEl.classList.toggle('align-right', leftPct > 56);
  const picRect = pic?.getBoundingClientRect();
  const tagRect = tagEl.getBoundingClientRect();
  if (!picRect?.width || !tagRect?.width) return;
  if (tagRect.right > picRect.right - 6) {
    tagEl.classList.add('align-right');
    const flipped = tagEl.getBoundingClientRect();
    if (flipped.left < picRect.left + 6) {
      const shift = (picRect.left + 6) - flipped.left;
      tagEl.style.right = `${-2 - shift}px`;
    }
  } else if (tagRect.left < picRect.left + 6) {
    tagEl.classList.remove('align-right');
    const shifted = tagEl.getBoundingClientRect();
    if (shifted.left < picRect.left + 6) {
      tagEl.style.left = `${(picRect.left + 6) - shifted.left - 2}px`;
    }
  }
}

function showMark(box, label = '', kind = '', opts = {}) {
  const mark = el('mark');
  const tag = el('rvSelectedTag');
  if (!mark) return;
  mark.hidden = !box;
  if (!box) {
    mark.removeAttribute('data-kind');
    mark.classList.remove('is-pop', 'is-dragging', 'is-bg');
    if (tag) tag.hidden = true;
    if (!opts.keepNoteHighlight) {
      activeNoteIndex = -1;
      el('notes')?.querySelectorAll('.note-row.is-active').forEach(r => r.classList.remove('is-active'));
    }
    return;
  }
  const isBg = kind === 'bg' || kind === 'cta-bg' ||
    (box[0] <= 0.1 && box[1] <= 0.1 && box[2] >= 99.8 && box[3] >= 99.8);
  const left = isBg ? 1.2 : box[0];
  const top = isBg ? 0.8 : box[1];
  const width = isBg ? 97.6 : box[2];
  const height = isBg ? 98.4 : box[3];
  Object.assign(mark.style, {
    left: left + '%',
    top: top + '%',
    width: width + '%',
    height: height + '%'
  });
  if (kind) mark.dataset.kind = kind;
  else mark.removeAttribute('data-kind');
  mark.classList.toggle('is-bg', isBg);
  mark.classList.toggle('is-dragging', Boolean(opts.isDragging));
  if (tag) {
    const cleanLabel = String(label || '').trim();
    tag.textContent = cleanLabel;
    tag.hidden = !cleanLabel;
    if (cleanLabel) positionTagEdge(tag, left, top);
  }
  if (opts.animate) {
    mark.classList.remove('is-pop');
    void mark.offsetWidth;
    mark.classList.add('is-pop');
  } else {
    mark.classList.remove('is-pop');
  }
}

function frameBox(x, y, width, height, rail) {
  const w = rail ? 720 : 1080, h = rail ? 1280 : 1920;
  const left = Math.max(0, x), top = Math.max(0, y);
  const right = Math.min(w, x + width), bottom = Math.min(h, y + height);
  return right > left && bottom > top
    ? [100 * left / w, 100 * top / h, 100 * (right - left) / w, 100 * (bottom - top) / h]
    : null;
}

function getInspectContext() {
  if (live) {
    const rf = el('releaseFrame');
    if (rf?.contentDocument && rf?.contentWindow) {
      return { doc: rf.contentDocument, win: rf.contentWindow, iframe: rf, isLive: true };
    }
  } else if (hitFrameReady) {
    const hf = el('hitFrame');
    if (hf?.contentDocument && hf?.contentWindow) {
      return { doc: hf.contentDocument, win: hf.contentWindow, iframe: hf, isLive: false };
    }
  }
  return null;
}

function muteHitDocument(doc) {
  doc?.querySelectorAll('audio, video').forEach(node => {
    try {
      node.muted = true;
      node.pause?.();
    } catch {}
  });
}

function resetHitStage() {
  ++hitStageSeq;
  hitStageSlug = '';
  hitStageRev = '';
  hitStagePlat = '';
  hitFrameReady = false;
  hitLoading = false;
  hitLastSyncFrame = -1;
  previewPatchBoxes.clear();
  updateLiveOverlayVisibility();
  clearTimeout(hitExplainerTimer);
  const hf = el('hitFrame');
  if (hf) {
    hf.onload = null;
    hf.removeAttribute('srcdoc');
  }
}

function syncHitFrame(targetFrame, force = false) {
  if (live || !hitFrameReady) return;
  const hf = el('hitFrame');
  const win = hf?.contentWindow;
  if (!win?.seek) return;
  const total = Number.isFinite(win.DURATION) ? win.DURATION : 999999;
  const f = Math.max(0, Math.min(total - 1, Math.round(targetFrame || 0)));
  if (!force && hitLastSyncFrame === f) return;
  const isExplainer = map?.format === 'explainer';
  const now = performance.now();
  const sIdx = activeScreenIndex(f);
  const hasEditsHere = sceneHasUiPatch(sIdx);
  if (isExplainer && !movie.paused && !force && now - hitExplainerSyncAt < (hasEditsHere ? 32 : 110)) return;
  try {
    win.seek(f);
    hitLastSyncFrame = f;
    hitExplainerSyncAt = now;
    muteHitDocument(hf.contentDocument);
    applyAllScenePatchesToHitFrame(f);
    refreshEditableMark();
    if (isExplainer && lastPointerClient) {
      clearTimeout(hitExplainerTimer);
      hitExplainerTimer = setTimeout(() => {
        if (!live && hitFrameReady && lastPointerClient && canAnnotate() && !start) {
          showHoverHit(hitTestReview(lastPointerClient.x, lastPointerClient.y));
        }
      }, 36);
    }
  } catch {}
}

async function prepareHitStage(targetSlug, rev, plat) {
  if (!targetSlug || live || !canAnnotate() || !map?.screens?.length) return;
  const revKey = String(rev || '1');
  const platKey = String(plat || 'instagram');
  if ((hitFrameReady || hitLoading) && hitStageSlug === targetSlug && hitStageRev === revKey && hitStagePlat === platKey) {
    return;
  }
  const seq = ++hitStageSeq;
  hitStageSlug = targetSlug;
  hitStageRev = revKey;
  hitStagePlat = platKey;
  hitFrameReady = false;
  hitLoading = true;
  hitLastSyncFrame = -1;
  previewPatchBoxes.clear();
  updateLiveOverlayVisibility();
  try {
    const res = await fetch('/api/open/' + encodeURIComponent(targetSlug), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ review: revKey, platform: platKey })
    });
    if (!res.ok || seq !== hitStageSeq || live || slug !== targetSlug) {
      if (seq === hitStageSeq) hitLoading = false;
      return;
    }
    const data = await res.json();
    let html = data?.html || '';
    if (platKey && platKey !== 'instagram' && data?.key) {
      try {
        const tokRes = await fetch('/api/tokens/' + encodeURIComponent(targetSlug), { cache: 'no-store' });
        if (tokRes.ok) {
          const ds = await tokRes.json();
          ds.cta = Object.assign({}, ds.cta || {}, { preview_platform: platKey });
          const frRes = await fetch('/api/frame/' + encodeURIComponent(data.key), {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(ds)
          });
          if (frRes.ok) {
            const frData = await frRes.json();
            if (frData?.html) html = frData.html;
          }
        }
      } catch {}
    }
    if (!html || seq !== hitStageSeq || live || slug !== targetSlug) {
      if (seq === hitStageSeq) hitLoading = false;
      return;
    }
    const hf = el('hitFrame');
    if (!hf) {
      hitLoading = false;
      return;
    }
    if (pic?.clientWidth && pic?.clientHeight) {
      const sc = Math.min(pic.clientWidth / 1080, pic.clientHeight / 1920);
      const ox = Math.round((pic.clientWidth - 1080 * sc) / 2);
      const oy = Math.round((pic.clientHeight - 1920 * sc) / 2);
      hf.style.transform = `translate(${ox}px, ${oy}px) scale(${sc})`;
    }
    hf.onload = async () => {
      const win = hf.contentWindow;
      for (let i = 0; i < 150 && seq === hitStageSeq && !win?.seek; i++) {
        await new Promise(resolve => setTimeout(resolve, 40));
      }
      if (seq !== hitStageSeq || live || slug !== targetSlug || !win?.seek) {
        if (seq === hitStageSeq) hitLoading = false;
        return;
      }
      muteHitDocument(hf.contentDocument);
      hitLoading = false;
      hitFrameReady = true;
      syncHitFrame(frame(), true);
      if (cardEditorState && cardEditorMode === 'edit') {
        applyCardLivePreview();
      }
      if (lastPointerClient && canAnnotate() && !start) {
        showHoverHit(hitTestReview(lastPointerClient.x, lastPointerClient.y));
      }
    };
    hf.srcdoc = html;
  } catch {
    if (seq === hitStageSeq) hitLoading = false;
  }
}

function previewBounds(selector, label) {
  const ctx = getInspectContext();
  if (!ctx) return null;
  const doc = ctx.doc;
  const nodes = Array.from(doc.querySelectorAll(selector)).filter(node => {
    if (label && node.textContent.trim().replace(/\s+/g, ' ') !== label) return false;
    for (let curr = node; curr && curr !== doc.body; curr = curr.parentElement) {
      const style = doc.defaultView.getComputedStyle(curr);
      if (style.visibility !== 'visible' || Number(style.opacity) < .05) return false;
    }
    return true;
  });
  const rects = nodes.map(node => node.getBoundingClientRect()).filter(r =>
    r.width && r.height && r.right > 0 && r.left < 1080 && r.bottom > 0 && r.top < 1920);
  if (!rects.length) return null;
  const x = Math.min(...rects.map(r => r.left)), y = Math.min(...rects.map(r => r.top));
  return reviewPreviewBox({
    left: x, top: y, right: Math.max(...rects.map(r => r.right)), bottom: Math.max(...rects.map(r => r.bottom)),
  }, ctx);
}

function cardBounds(scene, index, localFrame) {
  if (!scene) return null;
  const rail = map?.format === 'explainer';
  const cards = scene.cards || [];
  const card = cards[index];
  if (!card || localFrame < (card.at ?? index * 14)) return null;
  if (scene.cta_platform_outro) {
    if (rail) return frameBox(80, 475, 560, 230, true);
    const defaultOutroY = map?.speakerVideo?.enabled ? 810 : 955;
    return frameBox(120, Number(scene.card_y || defaultOutroY) - 195, 840, 390, false);
  }
  const liveCard = findLiveCardNode(map.screens.indexOf(scene), index);
  const liveBounds = liveCard && reviewPreviewBox(liveCard.wrap.getBoundingClientRect());
  if (liveBounds) return liveBounds;

  const count = cards.length;
  const fallback = ['grid_1_hero', 'grid_1_hero', 'grid_2_stack',
    cards.slice(0, 2).every(c => c.type === 'gif' || c.type === 'image') ? 'grid_2_1' : 'grid_1_2', 'grid_2x2'];
  const layout = map?.grids?.[scene.layout] ? scene.layout : fallback[count] || 'grid_6';
  const slots = map?.grids?.[layout]?.slots;
  const slot = slots?.[Math.min(index, slots.length - 1)] || {x: 0, y: 0, w: 1, h: 1};

  const tactileLayout = map?.tactileLayout;
  const tactileTop = map?.speakerVideo?.enabled ? 534 : 554;
  const [x, y, w, h, gap] = rail ? [158, 450, 491, 516, 7] : [
    tactileLayout?.left ?? 90, tactileTop,
    tactileLayout ? 1080 - tactileLayout.left - tactileLayout.right : 885,
    716, (tactileLayout?.gap ?? 24) / 2
  ];
  const left = slot.x > .01 ? gap : 0, top = slot.y > .01 ? gap : 0;
  const right = slot.x + slot.w < .99 ? gap : 0, bottom = slot.y + slot.h < .99 ? gap : 0;
  let bounds = [x + slot.x * w + left, y + slot.y * h + top, slot.w * w - left - right, slot.h * h - top - bottom];
  const isVisual = card.type === 'gif' || card.type === 'image';
  if (!rail && tactileLayout && layout === 'grid_1_hero' && isVisual && !card.edge_bg && (!card.card_bg || card.card_bg === 'white')) {
    bounds = [215, y + 12, 650, 650];
  } else if (rail && layout === 'grid_1_hero' && isVisual && !card.edge_bg && !card.card_bg) {
    const size = Math.min(436, Math.round(w * .88));
    bounds = [x + (w - size) / 2, y + 4, size, size];
  }
  return frameBox(...bounds, rail);
}

function contains(box, x, y) {
  return box && x >= box[0] && x <= box[0] + box[2] && y >= box[1] && y <= box[1] + box[3];
}

function hitScore(box, region, click) {
  if (!box || !region) return 0;
  const [x, y, w, h] = box;
  const [rx, ry, rw, rh] = region;
  if (click) return contains(box, rx, ry) ? 1 / (w * h) : 0;
  const overlapW = Math.max(0, Math.min(x + w, rx + rw) - Math.max(x, rx));
  const overlapH = Math.max(0, Math.min(y + h, ry + rh) - Math.max(y, ry));
  const overlap = overlapW * overlapH;
  const score = overlap / (w * h + rw * rh - overlap);
  return score >= .2 ? score : 0;
}

const textWidths = document.createElement('canvas').getContext('2d');

function textWidth(value, font) {
  textWidths.font = font;
  return textWidths.measureText(value).width;
}

function captionBounds(caption, f, rail, outro) {
  const rendered = previewBounds(rail ? '[data-caption-bg] > span' : '.cap .w');
  if (getInspectContext()) return rendered;
  const lines = caption.lines || [];
  const spec = map?.captionStyle || {};
  const size = Number(spec.font_size) || 54;
  let wordIndex = 0;
  const rows = lines.map(line => line.trim().split(/\s+/).filter(Boolean).map(word => {
    const offset = caption.times?.[wordIndex] ?? wordIndex * (caption.gap || 6);
    wordIndex++;
    return f >= caption.f + offset || wordIndex === 1 ? word : '';
  }).filter(Boolean)).filter(row => row.length);

  const measure = (word, regular, emphasis) =>
    textWidth(word.replace(/\*/g, ''), word.includes('*') ? emphasis : regular);
  if (rail) {
    // В Rail слова переносятся по ширине контейнера и центрируются по обеим осям.
    const left = outro ? 48 : 140, right = outro ? 48 : 34;
    const available = 720 - left - right;
    const scale = size / 54;
    const font = `700 ${35 * scale}px sans-serif`;
    const emphasis = `italic ${38 * scale}px Georgia`;
    const widths = [0];
    for (const word of rows.flat()) {
      const width = measure(word, font, emphasis) + (word.includes('*') ? 22 : 12);
      if (widths.at(-1) && widths.at(-1) + width > available) widths.push(0);
      widths[widths.length - 1] += width;
    }
    const w = Math.min(available, Math.max(...widths) + 8);
    const h = Math.max(1, widths.length) * (44 * scale + 4) + 6;
    const centerY = outro ? 147.5 : 310;
    return frameBox(left + (available - w) / 2, centerY - h / 2, w, h, true);
  }

  const emphSize = Number(spec.keyword_size) || 70;
  const font = `800 ${size}px sans-serif`;
  const emphasis = `italic ${emphSize}px Georgia`;
  const widths = rows.map(row => row.reduce((sum, word) => sum + measure(word, font, emphasis) + size * .38, 0));
  const rowHeight = Math.round(size * 1.185);
  return frameBox((map?.tactileLayout?.left ?? 90) - 3, 218, Math.min(905, Math.max(0, ...widths) + 8),
    Math.max(1, rows.length) * rowHeight + Math.max(8, emphSize - size), false);
}

function sceneHeaderBounds(scene, rail) {
  if (rail) {
    if (scene.cta_platform_outro) return null;
    const label = String(scene.label || scene.id).replace(/^\s*\d+\s*[·.:–—-]\s*/, '');
    const width = 62 + textWidth(label, '700 16px sans-serif');
    return previewBounds('div:has(> span:first-child)', String(scene.label || scene.id).trim().replace(/^([0-9]+)\s*[·.:–—-]\s*/, '$1')) ||
      frameBox(130, 169, width, 42, true);
  }
  const width = textWidth(String(scene.label || scene.id), '24px monospace') + 8;
  return previewBounds('.hdr-roll') || frameBox(map?.tactileLayout?.left ?? 100, 168, width, 32, false);
}

function characterBounds(scene, rail) {
  if (rail) {
    if (getInspectContext()) return previewBounds('[data-wiz-target="character"], img[src*="avatar_mouth_"]');
    return scene.cta_platform_outro ? frameBox(276, 280, 168, 168, true) : frameBox(38, 144, 92, 92, true);
  }
  if (getInspectContext()) return previewBounds(scene.cta_platform_outro ? '.outro-avatar-wrap' : '.char-overlay img');
  return scene.cta_platform_outro ? frameBox(438, 490, 204, 204, false) : frameBox(582, 1410, 498, 510, false);
}

function overlayBounds(scene, overlay, index, localFrame, rail) {
  const label = overlay.text?.trim();
  if (!label) return null;
  const rendered = previewBounds(rail ? 'div:not(:has(*))' : '.mini-pill, .stamp, .arrow-label', label.toUpperCase());
  if (rendered) return rendered;
  if (!['pill', 'stamp', 'note'].includes(overlay.type)) return null;
  if (localFrame < (overlay.at ?? (rail ? 24 + index * 20 : 26 + index * 22))) return null;
  const box = cardBounds(scene, overlay.target ?? 0, localFrame);
  if (!box) return null;

  const frameWidth = rail ? 720 : 1080, frameHeight = rail ? 1280 : 1920;
  const [x, y, w, h] = box.map((value, i) => value * (i % 2 ? frameHeight : frameWidth) / 100);
  const pos = overlay.pos || (index % 2 === 0 ? 'tr' : 'bl');
  const side = pos.endsWith('r') ? 1 : pos.endsWith('l') ? -1 : 0;
  let cx = x + w / 2, cy = y + h / 2;
  if (pos.startsWith('t')) {
    cx += side * w * (rail ? .36 : .42);
    cy = y + (rail ? -2 : h * .02);
  } else if (pos.startsWith('b')) {
    cx += side * w * (rail ? .36 : .40);
    cy = y + h + (rail ? 2 : -h * .04);
  }
  cx = Math.max(rail ? 206 : 125, Math.min(rail ? 611 : 905, cx));
  const stamp = overlay.type === 'stamp';
  const fontSize = rail ? (stamp ? 26 : 23) : (stamp ? 46 : 36);
  const width = textWidth(label.toUpperCase(), `${fontSize}px "Arial Narrow", sans-serif`) * .8 + 26;
  const height = fontSize + 22;
  return frameBox(cx - width / 2, cy - height / 2, width, height, rail);
}

const REVIEW_HIT_SELECTORS = [
  ['arrow-label', '.arrow-label'],
  ['arrow', '[data-wiz-target="arrow"]'],
  ['stamp', '[data-wiz-target="stamp"], .stamp'],
  ['pill', '[data-wiz-target="pill"], .mini-pill'],
  ['cursor-click', '[data-wiz-target="cursor-click"]'],
  ['caption-kw', '[data-wiz-target="caption-kw"], .cap .w.k'],
  ['caption', '[data-wiz-target="caption"], .cap .w'],
  ['cta-badge', '[data-wiz-target="cta-badge"]'],
  ['cta-button', '[data-wiz-target="cta-button"], .cta-btn'],
  ['cta-bar', '[data-wiz-target="cta-bar"]'],
  ['cta-done', '[data-wiz-target="cta-done"]'],
  ['cta-card', '[data-wiz-target="cta-card"]'],
  ['badge', '[data-wiz-target="badge"], .card-badge'],
  ['card-kpi', '[data-wiz-target="card-kpi"], .card-kpi'],
  ['card-title', '[data-wiz-target="card-title"], .card-text'],
  ['brand', '[data-wiz-target="brand"], .hdr-brand'],
  ['hdr-mute', '[data-wiz-target="hdr-mute"], .hdr-roll'],
  ['rail', '[data-wiz-target="rail"]'],
  ['lettering', '[data-wiz-target="lettering"], .lettering-box'],
  ['card-accent', '[data-wiz-target="card-accent"]'],
  ['card', '[data-wiz-target="card"], .card'],
  ['cta-bg', '[data-wiz-target="cta-bg"]'],
  ['bg', '[data-wiz-target="bg"], .bg-paper, .bg-dark, .bg-red, .bg-accent'],
];

function ensureReviewInspectorCss(doc) {
  if (!doc || doc.getElementById('rvInspectorHitCss')) return;
  const st = doc.createElement('style');
  st.id = 'rvInspectorHitCss';
  st.textContent = `
    .card, .card-badge, .card-text, .card-title, .card-kpi,
    .cap .w, .cap .w.k, [data-caption-bg] span, [data-wiz-target="caption-kw"],
    .stamp, .mini-pill, .lettering-box, .arrow-label, .hdr-roll, .hdr-brand,
    .bg-paper, .bg-dark, .bg-red, .bg-accent,
    .char-overlay, .outro-avatar-wrap, [data-wiz-target] {
      pointer-events: auto !important;
    }
    .cap, [data-caption-bg] {
      pointer-events: none !important;
    }
    svg:has(> path[data-wiz-target="arrow"]) {
      pointer-events: none !important;
    }
    path[data-wiz-target="arrow"] {
      pointer-events: stroke !important;
    }
  `;
  (doc.head || doc.documentElement).appendChild(st);
}

function isVisibleInPreview(node, win) {
  let cur = node;
  while (cur && cur.nodeType === 1 && cur !== win.document.documentElement) {
    const cs = win.getComputedStyle(cur);
    if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) <= 0.02) {
      return false;
    }
    cur = cur.parentElement;
  }
  return true;
}

function isOpaqueCharacterPixel(charEl, fx, fy, win) {
  const rRadius = parseFloat(win.getComputedStyle(charEl).borderTopLeftRadius) || 0;
  if (charEl.classList.contains('outro-avatar-wrap') || rRadius >= 40) return true;
  const img = charEl.tagName === 'IMG' ? charEl : charEl.querySelector('img');
  if (!img || !img.complete || !img.naturalWidth || !hitAlphaCtx) return false;
  const r = img.getBoundingClientRect();
  if (!r.width || !r.height || fx < r.left || fx > r.right || fy < r.top || fy > r.bottom) return false;
  const fit = win.getComputedStyle(img).objectFit || 'fill';
  const nw = img.naturalWidth;
  const nh = img.naturalHeight;
  let dw = r.width, dh = r.height, ox = 0, oy = 0;
  if (fit === 'contain' || fit === 'scale-down') {
    const sc = Math.min(r.width / nw, r.height / nh);
    dw = nw * sc;
    dh = nh * sc;
    ox = (r.width - dw) / 2;
    oy = (r.height - dh) / 2;
  } else if (fit === 'cover') {
    const sc = Math.max(r.width / nw, r.height / nh);
    dw = nw * sc;
    dh = nh * sc;
    ox = (r.width - dw) / 2;
    oy = (r.height - dh) / 2;
  }
  const lx = fx - r.left - ox;
  const ly = fy - r.top - oy;
  if (lx < 0 || ly < 0 || lx >= dw || ly >= dh) return false;
  const sx = Math.max(0, Math.min(nw - 1, Math.floor((lx / dw) * nw)));
  const sy = Math.max(0, Math.min(nh - 1, Math.floor((ly / dh) * nh)));
  try {
    hitAlphaCtx.clearRect(0, 0, 1, 1);
    hitAlphaCtx.drawImage(img, sx, sy, 1, 1, 0, 0, 1, 1);
    return hitAlphaCtx.getImageData(0, 0, 1, 1).data[3] > 20;
  } catch {
    return true;
  }
}

function activeScreenIndex(f) {
  const screens = map?.screens || [];
  let idx = screens.findIndex(s => s.start <= f && f < s.end);
  if (idx < 0 && screens.length > 0) {
    idx = f >= (screens[screens.length - 1]?.end || 0) ? screens.length - 1 : 0;
  }
  return idx;
}

function shortLabel(str, maxLen = 28) {
  const clean = String(str || '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return clean.length > maxLen ? clean.slice(0, maxLen - 1) + '…' : clean;
}

function bgNameRu(bg) {
  if (bg === 'dark') return 'тёмный';
  if (bg === 'red' || bg === 'alert') return 'акцентный';
  return 'светлый';
}

function unionRect(nodes, win) {
  let l = Infinity, t = Infinity, rMax = -Infinity, bMax = -Infinity;
  for (const n of nodes) {
    if (!n || !isVisibleInPreview(n, win)) continue;
    const r = n.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    if (r.left < l) l = r.left;
    if (r.top < t) t = r.top;
    if (r.right > rMax) rMax = r.right;
    if (r.bottom > bMax) bMax = r.bottom;
  }
  return rMax > l && bMax > t ? { left: l, top: t, right: rMax, bottom: bMax } : null;
}

function resolveDomSceneInfo(match, f) {
  const screens = map?.screens || [];
  const sceneNode = match?.closest?.('.scene[data-id]');
  let idx = -1;
  if (sceneNode?.dataset?.id) {
    idx = screens.findIndex(s => s.id === sceneNode.dataset.id);
  }
  if (idx < 0) idx = activeScreenIndex(f);
  const sc = idx >= 0 ? screens[idx] : null;
  return { idx, sc, sceneNode };
}

function resolveDomCardIndex(match, sceneNode) {
  const cardEl = match?.closest?.('[data-wiz-target="card"], [data-wiz-target="card-accent"], .card');
  if (!cardEl) return -1;
  if (cardEl.dataset?.wizTarget === 'cta-card' || cardEl.dataset?.wizTarget === 'cta-done') return -1;
  if (/^\d+$/.test(cardEl.dataset.cardIdx || '')) return Number(cardEl.dataset.cardIdx);
  const scope = sceneNode || cardEl.parentElement;
  if (!scope) return -1;
  const cards = sceneNode
    ? Array.from(scope.querySelectorAll('[data-wiz-target="card"], [data-wiz-target="card-accent"], .card:not([data-wiz-target="cta-card"]):not([data-wiz-target="cta-done"])'))
    : Array.from(scope.querySelectorAll(':scope > [data-wiz-target="card"], :scope > [data-wiz-target="card-accent"], :scope > .card'));
  return cards.indexOf(cardEl);
}

function resolveDomOverlayIndex(type, match, sc, sceneNode, doc) {
  const overlays = sc?.overlays || [];
  if (!overlays.length) return -1;
  const scope = sceneNode || doc;
  if (type === 'cursor-click') {
    return overlays.findIndex(o => o?.type === 'cursor_click');
  }
  if (type === 'arrow' || type === 'arrow-label') {
    const arrowOverlays = overlays.map((o, i) => ({ o, i }))
      .filter(({ o }) => ['arrow', 'connector', 'arrow_pointer'].includes(o?.type));
    if (!arrowOverlays.length) return -1;
    if (type === 'arrow-label') {
      const txt = match.textContent?.trim();
      const byText = arrowOverlays.find(({ o }) => o.text && o.text.trim() === txt);
      if (byText) return byText.i;
      const ovWrap = match.closest('.arrow-overlay');
      if (ovWrap) {
        const list = Array.from(scope.querySelectorAll('.arrow-overlay'));
        const k = list.indexOf(ovWrap);
        if (k >= 0 && arrowOverlays[k]) return arrowOverlays[k].i;
      }
    }
    const arrowNodes = Array.from(scope.querySelectorAll('[data-wiz-target="arrow"]'));
    const k = arrowNodes.indexOf(match);
    if (k >= 0 && arrowOverlays[k]) return arrowOverlays[k].i;
    return arrowOverlays[0].i;
  }
  if (type === 'stamp' || type === 'pill') {
    const targetTypes = type === 'stamp' ? ['stamp'] : ['pill', 'note'];
    const filtered = overlays.map((o, i) => ({ o, i })).filter(({ o }) => targetTypes.includes(o?.type));
    if (!filtered.length) return -1;
    const txt = match.textContent?.trim().toUpperCase();
    const byText = filtered.find(({ o }) => String(o.text || '').trim().toUpperCase() === txt);
    if (byText) return byText.i;
    const sel = type === 'stamp' ? '[data-wiz-target="stamp"], .stamp' : '[data-wiz-target="pill"], .mini-pill';
    const nodes = Array.from(scope.querySelectorAll(sel));
    const k = nodes.indexOf(match);
    if (k >= 0 && filtered[k]) return filtered[k].i;
    return filtered[0].i;
  }
  return -1;
}

function reviewPreviewBox(rect, ctx = getInspectContext(), pad = 0) {
  if (!ctx || !rect || rect.right <= rect.left || rect.bottom <= rect.top) return null;
  const view = ctx.iframe.getBoundingClientRect();
  const picture = pic.getBoundingClientRect();
  if (!view.width || !view.height || !picture.width || !picture.height) return null;
  const sx = view.width / 1080, sy = view.height / 1920;
  const left = Math.max(0, view.left - picture.left + Math.max(0, rect.left - pad) * sx);
  const top = Math.max(0, view.top - picture.top + Math.max(0, rect.top - pad) * sy);
  const right = Math.min(picture.width, view.left - picture.left + Math.min(1080, rect.right + pad) * sx);
  const bottom = Math.min(picture.height, view.top - picture.top + Math.min(1920, rect.bottom + pad) * sy);
  if (right <= left || bottom <= top) return null;
  return [left / picture.width, top / picture.height, (right - left) / picture.width, (bottom - top) / picture.height].map(pct);
}

function buildReviewHit(type, match, rectObj, f, ctx) {
  const pad = (type === 'arrow' || type === 'caption' || type === 'caption-kw' || type === 'lettering') ? 6 : 0;
  const boxPct = reviewPreviewBox(rectObj, ctx, pad);
  if (!boxPct) return null;
  const { doc } = ctx;

  const { idx, sc, sceneNode } = resolveDomSceneInfo(match, f);
  const pathPrefix = idx >= 0 ? 'screens[' + idx + ']' : 'кадр';

  if (type === 'character') {
    const lbl = sc?.cta_platform_outro ? 'Персонаж · CTA' : 'Персонаж';
    return { kind: 'character', path: 'character_schedule', hoverLabel: lbl, targetLabel: lbl, boxPct, isSubTarget: false };
  }

  if (type === 'bg' || type === 'cta-bg') {
    const bgLabel = bgNameRu(sc?.bg);
    const lbl = type === 'cta-bg' ? 'Фон сцены CTA' : 'Фон';
    return {
      kind: type,
      isBg: true,
      path: idx >= 0 ? pathPrefix + '.bg' : 'кадр',
      hoverLabel: lbl,
      targetLabel: 'Фон',
      hintText: `Фон сцены (${bgLabel}) · нажмите, чтобы добавить правку`,
      boxPct: [0, 0, 100, 100],
      isSubTarget: false,
    };
  }

  if (type === 'caption-kw' || type === 'caption') {
    const caps = map?.captions || [];
    let ci = caps.findIndex(c => f >= c.f && f < c.end);
    if (ci < 0) ci = caps.findIndex(c => f >= c.f - 2 && f <= c.end + 2);
    const caption = ci >= 0 ? caps[ci] : null;
    const capPath = ci >= 0 ? 'captions[' + ci + ']' : pathPrefix;
    const fullText = caption ? (caption.lines || []).join(' ').replace(/\*/g, '') : '';
    if (type === 'caption-kw') {
      const kw = shortLabel(match.textContent || '', 24);
      const lbl = kw ? `Ключевое слово · «${kw}»` : 'Ключевое слово';
      return { kind: 'caption-kw', path: capPath, hoverLabel: lbl, targetLabel: lbl, boxPct, isSubTarget: true };
    }
    const shortCap = shortLabel(fullText, 28);
    return {
      kind: 'caption',
      path: capPath,
      hoverLabel: shortCap ? `Субтитры · ${shortCap}` : 'Субтитры',
      targetLabel: fullText ? `Субтитры · ${fullText}` : 'Субтитры',
      boxPct,
      isSubTarget: false,
    };
  }

  if (type === 'badge' || type === 'card-kpi' || type === 'card-title' || type === 'card' || type === 'card-accent') {
    const ci = resolveDomCardIndex(match, sceneNode);
    const card = ci >= 0 ? sc?.cards?.[ci] : null;
    if (ci >= 0 && card) {
      const cardPath = `${pathPrefix}.cards[${ci}]`;
      const rawTitle = card.text || card.name || (sc?.cta_platform_outro ? 'Кнопка / Подарок' : ('Плашка ' + (ci + 1)));
      const shortCard = shortLabel(rawTitle, 24);
      const cardPrefix = sc?.cta_platform_outro ? 'Плашка CTA · ' : ('Плашка ' + (ci + 1) + ' · ');
      if (type === 'badge') {
        return {
          kind: 'badge',
          path: cardPath,
          hoverLabel: `Значок · Плашка ${ci + 1}`,
          targetLabel: `Значок · Плашка ${ci + 1} · ${shortCard}`,
          boxPct,
          isSubTarget: true,
        };
      }
      if (type === 'card-kpi') {
        return {
          kind: 'card-kpi',
          path: cardPath,
          hoverLabel: `Доп. текст · Плашка ${ci + 1}`,
          targetLabel: `Доп. текст · Плашка ${ci + 1} · ${shortCard}`,
          boxPct,
          isSubTarget: true,
        };
      }
      if (type === 'card-title') {
        return {
          kind: 'card-title',
          path: cardPath,
          hoverLabel: `Текст · Плашка ${ci + 1}`,
          targetLabel: `Текст · Плашка ${ci + 1} · ${shortCard}`,
          boxPct,
          isSubTarget: true,
        };
      }
      const kindPrefix = card.type === 'gif'
        ? `GIF-плашка ${ci + 1}`
        : (card.type === 'image' ? `Картинка ${ci + 1}` : (card.type === 'video' ? `Видео-плашка ${ci + 1}` : (type === 'card-accent' ? `Акцент-плашка ${ci + 1}` : `Плашка ${ci + 1}`)));
      return {
        kind: type,
        path: cardPath,
        hoverLabel: shortCard ? `${kindPrefix} · ${shortCard}` : kindPrefix,
        targetLabel: cardPrefix + rawTitle,
        boxPct,
        isSubTarget: false,
      };
    }
  }

  if (type === 'arrow' || type === 'arrow-label' || type === 'stamp' || type === 'pill' || type === 'cursor-click') {
    const oi = resolveDomOverlayIndex(type, match, sc, sceneNode, doc);
    const ov = oi >= 0 ? sc?.overlays?.[oi] : null;
    const ovPath = oi >= 0 ? `${pathPrefix}.overlays[${oi}]` : pathPrefix;
    const txt = shortLabel(ov?.text || match.textContent || '', 24);
    const mapNames = {
      arrow: txt ? `Стрелка · «${txt}»` : 'Стрелка',
      'arrow-label': txt ? `Подпись стрелки · «${txt}»` : 'Подпись стрелки',
      stamp: txt ? `Печать · «${txt}»` : 'Печать',
      pill: txt ? `Мини-плашка · «${txt}»` : 'Мини-плашка',
      'cursor-click': 'Клик курсора',
    };
    const hoverLbl = mapNames[type] || 'Эффект';
    return {
      kind: type,
      path: ovPath,
      hoverLabel: hoverLbl,
      targetLabel: ov ? (`Эффект · ${ov.text || ov.type}`) : hoverLbl,
      boxPct,
      isSubTarget: type === 'arrow-label',
    };
  }

  if (type === 'lettering') {
    const cfg = typeof sc?.lettering === 'string' ? { text: sc.lettering } : sc?.lettering;
    const txt = shortLabel((cfg?.text || match.textContent || '').replace(/\n/g, ' '), 24);
    const lbl = (sc?.cta_platform_outro ? 'Леттеринг CTA' : 'Леттеринг') + (txt ? ` · ${txt}` : '');
    return {
      kind: 'lettering',
      path: `${pathPrefix}.lettering`,
      hoverLabel: lbl,
      targetLabel: (sc?.cta_platform_outro ? 'Леттеринг CTA · ' : 'Леттеринг · ') + ((cfg?.text || 'текст').replace(/\n/g, ' ')),
      boxPct,
      isSubTarget: false,
    };
  }

  if (type === 'brand') {
    return {
      kind: 'brand',
      path: 'brand',
      hoverLabel: 'Бренд в шапке',
      targetLabel: 'Бренд в шапке',
      boxPct,
      isSubTarget: true,
    };
  }

  if (type === 'hdr-mute' || type === 'rail') {
    let targetIdx = idx;
    let targetSc = sc;
    if (type === 'rail' && map?.screens?.length) {
      const nonCtaIndices = [];
      map.screens.forEach((s, si) => {
        if (!s?.cta_platform_outro && s?.id !== 'cta' && s?.scene !== 'Outro') nonCtaIndices.push(si);
      });
      let railIdx = match.dataset?.railIdx != null ? Number(match.dataset.railIdx) : NaN;
      if (!Number.isFinite(railIdx)) {
        const badgeNum = match.querySelector('span')?.textContent?.trim();
        const parsed = parseInt(badgeNum || '', 10);
        if (Number.isFinite(parsed) && parsed >= 1) railIdx = parsed - 1;
      }
      if (Number.isFinite(railIdx) && nonCtaIndices[railIdx] != null) {
        targetIdx = nonCtaIndices[railIdx];
        targetSc = map.screens[targetIdx];
      }
    }
    const targetPrefix = targetIdx >= 0 ? 'screens[' + targetIdx + ']' : pathPrefix;
    const rawLbl = targetSc?.label || targetSc?.id || match.textContent || '';
    const lbl = shortLabel(rawLbl, 26);
    return {
      kind: type,
      path: `${targetPrefix}.label`,
      hoverLabel: type === 'rail'
        ? (lbl ? `Рельса · ${lbl}` : 'Этап на рельсе')
        : (lbl ? `Шапка · ${lbl}` : 'Шапка сцены'),
      targetLabel: (type === 'rail' ? 'Рельса · ' : 'Шапка · ') + rawLbl,
      boxPct,
      isSubTarget: false,
    };
  }

  if (type.startsWith('cta-')) {
    const ctaMap = {
      'cta-badge': { label: 'Плашка слова CTA', path: 'cta' },
      'cta-button': { label: 'Кнопка CTA', path: pathPrefix },
      'cta-bar': { label: 'Верхняя планка CTA', path: pathPrefix },
      'cta-done': { label: 'Плашка «После нажатия»', path: pathPrefix },
      'cta-card': { label: 'Окно CTA', path: pathPrefix },
    };
    const info = ctaMap[type] || { label: 'Элемент CTA', path: pathPrefix };
    return {
      kind: type,
      path: info.path,
      hoverLabel: info.label,
      targetLabel: info.label,
      boxPct,
      isSubTarget: true,
    };
  }

  return null;
}

function hitTestDom(clientX, clientY) {
  const ctx = getInspectContext();
  if (!ctx) return null;
  const { doc, win } = ctx;
  const view = ctx.iframe.getBoundingClientRect();
  if (!view.width || !view.height) return null;
  ensureReviewInspectorCss(doc);

  const fx = ((clientX - view.left) / view.width) * 1080;
  const fy = ((clientY - view.top) / view.height) * 1920;
  const f = frame();
  const stack = doc.elementsFromPoint(fx, fy) || [];

  for (const node of stack) {
    if (!node || node === doc.documentElement || node === doc.body) continue;
    if (!isVisibleInPreview(node, win)) continue;

    const charEl = node.closest('[data-wiz-target="character"], .char-overlay, .outro-avatar-wrap');
    if (charEl && isVisibleInPreview(charEl, win) && isOpaqueCharacterPixel(charEl, fx, fy, win)) {
      const rRadius = parseFloat(win.getComputedStyle(charEl).borderTopLeftRadius) || 0;
      const targetNode = (charEl.classList.contains('char-overlay') && rRadius < 40 && charEl.querySelector('img')) || charEl;
      const hit = buildReviewHit('character', charEl, targetNode.getBoundingClientRect(), f, ctx);
      if (hit) return hit;
    }

    for (const [type, selector] of REVIEW_HIT_SELECTORS) {
      const match = node.closest(selector);
      if (!match || !isVisibleInPreview(match, win)) continue;

      let rawRect = null;
      if (type === 'arrow') {
        const visArrow = match.closest('svg')?.querySelector('path') || match;
        rawRect = visArrow.getBoundingClientRect();
      } else if (type === 'caption' && match.classList.contains('w')) {
        const capRoot = match.closest('.cap');
        const words = capRoot ? Array.from(capRoot.querySelectorAll('.w')) : [match];
        rawRect = unionRect(words, win) || match.getBoundingClientRect();
      } else if (type === 'caption' && match.hasAttribute('data-caption-bg')) {
        const spans = Array.from(match.children);
        rawRect = unionRect(spans, win) || match.getBoundingClientRect();
      } else if (type === 'lettering' && match.classList.contains('lettering-box')) {
        const parts = Array.from(match.querySelectorAll('.hand-lettering, svg'));
        rawRect = unionRect(parts, win) || match.getBoundingClientRect();
      } else {
        rawRect = match.getBoundingClientRect();
      }

      if (!rawRect) continue;
      const hit = buildReviewHit(type, match, rawRect, f, ctx);
      if (hit) return hit;
    }
  }
  return null;
}

function hitTestMap(clientX, clientY) {
  if (!map?.screens?.length) return null;
  const r = pic.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const px = ((clientX - r.left) / r.width) * 100;
  const py = ((clientY - r.top) / r.height) * 100;
  const f = frame();
  const idx = activeScreenIndex(f);
  const sc = map.screens[idx];
  if (!sc) return null;
  const rail = map.format === 'explainer';
  const localFrame = f - sc.start;
  const pathPrefix = 'screens[' + idx + ']';

  for (let i = (sc.overlays || []).length - 1; i >= 0; i--) {
    const o = sc.overlays[i];
    const b = overlayBounds(sc, o, i, localFrame, rail);
    if (b && contains(b, px, py)) {
      const kind = o.type === 'stamp' ? 'stamp' : (['arrow', 'connector', 'arrow_pointer'].includes(o.type) ? 'arrow' : 'pill');
      return {
        kind,
        path: `${pathPrefix}.overlays[${i}]`,
        hoverLabel: shortLabel(o.text || o.type, 24),
        targetLabel: 'Эффект · ' + (o.text || o.type),
        boxPct: b,
        isSubTarget: false,
      };
    }
  }

  const ci = (map.captions || []).findIndex(c => f >= c.f && f < c.end);
  if (ci >= 0) {
    const cap = map.captions[ci];
    const cb = captionBounds(cap, f, rail, sc.cta_platform_outro);
    if (cb && contains(cb, px, py)) {
      const txt = (cap.lines || []).join(' ').replace(/\*/g, '');
      return {
        kind: 'caption',
        path: 'captions[' + ci + ']',
        hoverLabel: 'Субтитры · ' + shortLabel(txt, 24),
        targetLabel: 'Субтитры · ' + txt,
        boxPct: cb,
        isSubTarget: false,
      };
    }
  }

  if (sc.lettering && !rail) {
    const cfg = typeof sc.lettering === 'string' ? { text: sc.lettering } : sc.lettering;
    if (localFrame >= (cfg.at ?? 10)) {
      const lb = frameBox(74, 1445, 430, 245, false);
      if (lb && contains(lb, px, py)) {
        const txt = (cfg.text || 'текст').replace(/\n/g, ' ');
        return {
          kind: 'lettering',
          path: `${pathPrefix}.lettering`,
          hoverLabel: 'Леттеринг · ' + shortLabel(txt, 22),
          targetLabel: 'Леттеринг · ' + txt,
          boxPct: lb,
          isSubTarget: false,
        };
      }
    }
  }

  const hb = sceneHeaderBounds(sc, rail);
  if (hb && contains(hb, px, py)) {
    return {
      kind: rail ? 'rail' : 'hdr-mute',
      path: `${pathPrefix}.label`,
      hoverLabel: 'Шапка · ' + shortLabel(sc.label || sc.id, 24),
      targetLabel: 'Шапка · ' + (sc.label || sc.id),
      boxPct: hb,
      isSubTarget: false,
    };
  }

  for (let i = (sc.cards || []).length - 1; i >= 0; i--) {
    const c = sc.cards[i];
    const b = cardBounds(sc, i, localFrame);
    if (b && contains(b, px, py)) {
      const title = c.text || c.name || (sc.cta_platform_outro ? 'Кнопка / Подарок' : ('Плашка ' + (i + 1)));
      const prefix = sc.cta_platform_outro ? 'Плашка CTA · ' : ('Плашка ' + (i + 1) + ' · ');
      return {
        kind: sc.cta_platform_outro ? 'cta-card' : 'card',
        path: `${pathPrefix}.cards[${i}]`,
        hoverLabel: (c.type === 'gif' ? `GIF-плашка ${i + 1}` : (c.type === 'image' ? `Картинка ${i + 1}` : `Плашка ${i + 1}`)) + (c.text ? ' · ' + shortLabel(c.text, 20) : ''),
        targetLabel: prefix + title,
        boxPct: b,
        isSubTarget: false,
      };
    }
  }

  const chb = characterBounds(sc, rail);
  if (chb && contains(chb, px, py)) {
    const lbl = sc.cta_platform_outro ? 'Персонаж · CTA' : 'Персонаж';
    return {
      kind: 'character',
      path: 'character_schedule',
      hoverLabel: lbl,
      targetLabel: lbl,
      boxPct: chb,
      isSubTarget: false,
    };
  }

  return {
    kind: sc.cta_platform_outro ? 'cta-bg' : 'bg',
    isBg: true,
    path: `${pathPrefix}.bg`,
    hoverLabel: 'Фон',
    targetLabel: 'Фон',
    hintText: `Фон сцены (${bgNameRu(sc.bg)}) · нажмите, чтобы добавить правку`,
    boxPct: [0, 0, 100, 100],
    isSubTarget: false,
  };
}

function hitTestReview(clientX, clientY) {
  if (!live && hitFrameReady) {
    syncHitFrame(frame());
  }
  return hitTestDom(clientX, clientY) || hitTestMap(clientX, clientY);
}

function hideHoverOverlay() {
  pic.classList.remove('has-hover-target');
  const boxEl = el('rvHoverBox');
  const hintEl = el('rvBgHint');
  if (boxEl) {
    boxEl.hidden = true;
    boxEl.removeAttribute('data-kind');
  }
  if (hintEl) hintEl.hidden = true;
}

function showHoverHit(hit) {
  const boxEl = el('rvHoverBox');
  const tagEl = el('rvHoverTag');
  const hintEl = el('rvBgHint');
  if (!boxEl || !tagEl || !hintEl) return;
  if (!hit) {
    hideHoverOverlay();
    return;
  }
  pic.classList.add('has-hover-target');

  if (hit.isBg) {
    boxEl.hidden = true;
    boxEl.removeAttribute('data-kind');
    hintEl.textContent = hit.hintText || 'Фон сцены · нажмите, чтобы добавить правку';
    hintEl.hidden = false;
    return;
  }
  hintEl.hidden = true;

  if (pending?.box && !el('mark')?.hidden) {
    const b = pending.box;
    const [hl, ht, hw, hh] = hit.boxPct;
    if (Math.abs(b[0] - hl) < 0.6 && Math.abs(b[1] - ht) < 0.6 && Math.abs(b[2] - hw) < 0.6 && Math.abs(b[3] - hh) < 0.6) {
      boxEl.hidden = true;
      return;
    }
  }

  const [leftPct, topPct, widthPct, heightPct] = hit.boxPct;
  boxEl.style.left = leftPct.toFixed(2) + '%';
  boxEl.style.top = topPct.toFixed(2) + '%';
  boxEl.style.width = widthPct.toFixed(2) + '%';
  boxEl.style.height = heightPct.toFixed(2) + '%';
  if (hit.kind) boxEl.dataset.kind = hit.kind;
  else boxEl.removeAttribute('data-kind');
  tagEl.textContent = hit.hoverLabel || '';
  boxEl.hidden = false;
  positionTagEdge(tagEl, leftPct, topPct);
}

function flashReviewForm() {
  if (!form) return;
  clearTimeout(noteFlashTimer);
  form.classList.remove('rv-flash-target');
  void form.offsetWidth;
  form.classList.add('rv-flash-target');
  noteFlashTimer = setTimeout(() => {
    form.classList.remove('rv-flash-target');
    noteFlashTimer = null;
  }, 1200);
}

function flashSelectControl() {
  const wrap = form?.querySelector('.select-wrapper');
  if (!wrap) return;
  clearTimeout(selectFlashTimer);
  wrap.classList.remove('rv-flash-select');
  void wrap.offsetWidth;
  wrap.classList.add('rv-flash-select');
  selectFlashTimer = setTimeout(() => {
    wrap.classList.remove('rv-flash-select');
    selectFlashTimer = null;
  }, 950);
}

function flashCopyButton() {
  const copyBtn = el('copy');
  if (!copyBtn) return;
  clearTimeout(copyFlashTimer);
  copyBtn.classList.remove('rv-flash-copy');
  void copyBtn.offsetWidth;
  copyBtn.classList.add('rv-flash-copy');
  copyFlashTimer = setTimeout(() => {
    copyBtn.classList.remove('rv-flash-copy');
    copyFlashTimer = null;
  }, 1000);
}

function updateTarget(animate = false) {
  const selected = el('target').selectedOptions[0];
  if (!selected || !pending) return;
  const box = selected.dataset.box ? JSON.parse(selected.dataset.box) : pending.region;
  pending.box = box?.map(value => Math.round(value * 100) / 100) || null;
  pending.markNode = null;
  pending.kind = selected.dataset.kind || '';
  const pillTag = selected.dataset.tag || shortLabel(selected.textContent, 26);
  showMark(pending.box, pillTag, pending.kind, { animate });
  syncCardEditorForTarget(selected.value);
}

function addNote(region, isClick = false, hitObj = null) {
  if (!canAnnotate() || loading || !el('productionOverlay').hidden) return;
  pause();
  hideHoverOverlay();
  const f = frame(), fps = map?.fps || 30;
  if (!live && hitFrameReady) syncHitFrame(f, true);
  const screens = map?.screens || [];
  let idx = screens.findIndex(s => s.start <= f && f < s.end);
  if (idx < 0 && screens.length > 0) {
    idx = f >= (screens[screens.length - 1]?.end || 0) ? screens.length - 1 : 0;
  }
  const sc = screens[idx];
  const select = el('target');
  select.replaceChildren();

  let matchedOpt = null, bestScore = 0;
  const add = (label, path, bounds, autoSelect = true, kind = '') => {
    const opt = new Option(label, path);
    if (bounds) opt.dataset.box = JSON.stringify(bounds);
    if (kind) opt.dataset.kind = kind;
    select.add(opt);
    const score = autoSelect ? hitScore(bounds, region, isClick) : 0;
    if (score > bestScore) {
      matchedOpt = opt;
      bestScore = score;
    }
    return opt;
  };

  add(region ? 'Выделенная область' : 'Весь кадр', sc ? 'screens[' + idx + ']' : 'кадр', null, true, region ? 'region' : '');

  if (sc) {
    const rail = map?.format === 'explainer';
    const path = 'screens[' + idx + ']';
    const localFrame = f - sc.start;
    (sc.cards || []).forEach((c, i) => {
      const cardTitle = c.text || c.name || (sc.cta_platform_outro ? 'Кнопка / Подарок' : ('Плашка ' + (i + 1)));
      const prefix = sc.cta_platform_outro ? 'Плашка CTA · ' : ('Плашка ' + (i + 1) + ' · ');
      add(prefix + cardTitle, path + '.cards[' + i + ']', cardBounds(sc, i, localFrame), true, sc.cta_platform_outro ? 'cta-card' : 'card');
    });

    const ci = (map.captions || []).findIndex(c => f >= c.f && f < c.end);
    if (ci >= 0) {
      const caption = map.captions[ci];
      add('Субтитры · ' + (caption.lines || []).join(' ').replace(/\*/g, ''),
        'captions[' + ci + ']', captionBounds(caption, f, rail, sc.cta_platform_outro), true, 'caption');
    }

    if (sc.lettering) {
      const cfg = typeof sc.lettering === 'string' ? {text: sc.lettering} : sc.lettering;
      const bounds = !rail && localFrame >= (cfg.at ?? 10)
        ? previewBounds('.lettering-box .hand-lettering') || frameBox(74, 1445, 430, 245, false)
        : null;
      add((sc.cta_platform_outro ? 'Леттеринг CTA · ' : 'Леттеринг · ') +
        (cfg.text || 'текст').replace(/\n/g, ' '), path + '.lettering', bounds, true, 'lettering');
    }

    add('Шапка · ' + (sc.label || sc.id), path + '.label', sceneHeaderBounds(sc, rail), true, rail ? 'rail' : 'hdr-mute');
    (sc.overlays || []).forEach((o, i) => {
      const ovKind = o.type === 'stamp' ? 'stamp' : (o.type === 'cursor_click' ? 'cursor-click' : (['arrow', 'connector', 'arrow_pointer'].includes(o.type) ? 'arrow' : 'pill'));
      add('Эффект · ' + (o.text || o.type), path + '.overlays[' + i + ']',
        overlayBounds(sc, o, i, localFrame, rail), true, ovKind);
    });
    add(sc.cta_platform_outro ? 'Персонаж · CTA' : 'Персонаж', 'character_schedule', characterBounds(sc, rail), true, 'character');
    add('Фон', path + '.bg', [0, 0, 100, 100], false, sc.cta_platform_outro ? 'cta-bg' : 'bg');
  }

  if (hitObj) {
    const existing = Array.from(select.options).find(opt =>
      opt.value === hitObj.path && (!hitObj.isSubTarget || opt.textContent === hitObj.targetLabel)
    );
    if (existing && !hitObj.isSubTarget) {
      if (hitObj.boxPct) existing.dataset.box = JSON.stringify(hitObj.boxPct);
      if (hitObj.kind) existing.dataset.kind = hitObj.kind;
      if (hitObj.hoverLabel) existing.dataset.tag = hitObj.hoverLabel;
      matchedOpt = existing;
    } else {
      const subOpt = new Option(hitObj.targetLabel || hitObj.hoverLabel, hitObj.path);
      if (hitObj.boxPct) subOpt.dataset.box = JSON.stringify(hitObj.boxPct);
      if (hitObj.kind) subOpt.dataset.kind = hitObj.kind;
      if (hitObj.hoverLabel) subOpt.dataset.tag = hitObj.hoverLabel;
      const anchorOpt = Array.from(select.options).find(opt => opt.value === hitObj.path);
      if (anchorOpt) select.insertBefore(subOpt, anchorOpt);
      else select.insertBefore(subOpt, select.options[1] || null);
      matchedOpt = subOpt;
    }
  }

  if (matchedOpt) matchedOpt.selected = true;
  pending = { frame: f, scene: sc?.id || '', region, box: null, kind: '' };

  updateTarget(true);

  el('location').textContent = stampWithMs(f / fps) + ' · кадр ' + f + (sc ? ' · ' + sc.label : '');
  form.hidden = false;
  const infoBox = el('releaseInfoBox');
  if (infoBox) infoBox.hidden = true;

  const isCardEdit = Boolean(cardEditorState && cardEditorMode === 'edit');
  // Таймлайн и Play всегда разблокированы (и в редакторе карточки, и в правке для агента)
  lockControls(false);
  el('notes').inert = false;
  el('add').hidden = true;
  syncQuickRenderBar();
  if (!isCardEdit) {
    el('instruction').focus();
  }
}

function closeNote(options = {}) {
  const flush = options.flush !== false;
  if (flush && cardEditorState) {
    flushCardAutoSave();
  }
  stopCanvasEyedropper();
  mediaPanDrag = null;
  pic.classList.remove('is-media-pan-hover', 'is-media-panning');
  if (options.revertPreview) {
    revertCardEditorPreview();
  }
  cardEditorState = null;
  form.classList.remove('is-card-edit');
  if (el('cardEditorTabs')) el('cardEditorTabs').hidden = true;
  if (el('cardEditorPanel')) el('cardEditorPanel').hidden = true;
  if (el('targetField')) el('targetField').hidden = false;
  if (el('location')) el('location').hidden = false;
  if (el('ceSavePill')) el('ceSavePill').hidden = true;
  if (el('noteCommentFields')) el('noteCommentFields').hidden = false;
  if (el('noteHeading')) el('noteHeading').textContent = 'Правка для агента';
  form.hidden = true;
  const infoBox = el('releaseInfoBox');
  if (infoBox) infoBox.hidden = false;

  el('status').textContent = '';
  form.reset();
  pending = null;
  lockControls(false);
  el('add').hidden = false;
  updateLiveOverlayVisibility();
  renderNotes();
  syncQuickRenderBar();
}

function coords(e) {
  const r = pic.getBoundingClientRect();
  return [Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)), Math.max(0, Math.min(1, (e.clientY - r.top) / r.height))];
}

function selection(end) {
  return [pct(Math.min(start[0], end[0])), pct(Math.min(start[1], end[1])), pct(Math.abs(start[0] - end[0])), pct(Math.abs(start[1] - end[1]))];
}

function canInspectNow() {
  return canAnnotate()
    && el('productionOverlay')?.hidden
    && (!el('coverOverlay') || el('coverOverlay').hidden)
    && !loading
    && Boolean(map)
    && (live || Boolean(movie.readyState));
}

function getSelectedMediaCardRect() {
  if (!cardEditorState?.isMedia || cardEditorMode !== 'edit' || canvasEyedropperActive) {
    return null;
  }
  const { screenIndex, cardIndex } = cardEditorState;
  const card = findLiveCardNode(screenIndex, cardIndex);
  const box = reviewPreviewBox(visiblePatchRect(card?.wrap)) || pending?.box;
  if (!box) return null;
  const r = pic.getBoundingClientRect();
  if (!r.width || !r.height) return null;
  const [lx, ty, bw, bh] = box;
  if (bw < 2 || bh < 2) return null;
  return {
    left: r.left + (lx / 100) * r.width,
    top: r.top + (ty / 100) * r.height,
    width: (bw / 100) * r.width,
    height: (bh / 100) * r.height,
  };
}

function isPointInSelectedMediaCard(clientX, clientY) {
  const box = getSelectedMediaCardRect();
  if (!box) return false;
  return clientX >= box.left && clientX <= box.left + box.width
    && clientY >= box.top && clientY <= box.top + box.height;
}

pic.onpointerdown = e => {
  if (canvasEyedropperActive) {
    e.preventDefault();
    e.stopPropagation();
    const hex = sampleCanvasEyedropper(e.clientX, e.clientY);
    stopCanvasEyedropper();
    if (hex) applyPickedCardColor(hex);
    return;
  }
  if (!canInspectNow() || (el('notes').inert && !pending) || !e.isPrimary || e.button !== 0) return;
  if (isPointInSelectedMediaCard(e.clientX, e.clientY)) {
    const box = getSelectedMediaCardRect();
    mediaPanDrag = {
      startX: e.clientX,
      startY: e.clientY,
      origX: Number(cardEditorState.draft.media_x || 0),
      origY: Number(cardEditorState.draft.media_y || 0),
      cardW: Math.max(40, box.width),
      cardH: Math.max(40, box.height),
    };
    pic.classList.add('is-media-panning');
    hideHoverOverlay();
    pause();
    pic.setPointerCapture(e.pointerId);
    e.preventDefault();
    return;
  }
  if (pending && cardEditorMode !== 'edit' && el('instruction').value.trim()) {
    el('status').textContent = 'Сохраните комментарий перед выбором другой плашки.';
    el('instruction').focus();
    return;
  }
  dragStartHit = hitTestReview(e.clientX, e.clientY);
  pause();
  start = coords(e);
  pic.setPointerCapture(e.pointerId);
};

pic.onpointermove = e => {
  if (!e.isPrimary) return;
  if (canvasEyedropperActive) {
    updateCanvasEyedropperLoupe(e.clientX, e.clientY);
    return;
  }
  if (mediaPanDrag && cardEditorState) {
    const dxPct = ((e.clientX - mediaPanDrag.startX) / mediaPanDrag.cardW) * 100;
    const dyPct = ((e.clientY - mediaPanDrag.startY) / mediaPanDrag.cardH) * 100;
    cardEditorState.draft.media_x = Math.max(-60, Math.min(60, Math.round(mediaPanDrag.origX + dxPct)));
    cardEditorState.draft.media_y = Math.max(-60, Math.min(60, Math.round(mediaPanDrag.origY + dyPct)));
    updateCardEditorControlsFromDraft();
    onCardDraftChanged({ deferSave: true });
    return;
  }
  lastPointerClient = { x: e.clientX, y: e.clientY };
  if (canAnnotate() && start) {
    hideHoverOverlay();
    showMark(selection(coords(e)), 'Выделенная область', 'region', { isDragging: true });
    return;
  }
  if (e.pointerType === 'touch' || !canInspectNow()) {
    pic.classList.remove('is-media-pan-hover');
    hideHoverOverlay();
    return;
  }
  if (isPointInSelectedMediaCard(e.clientX, e.clientY)) {
    pic.classList.add('is-media-pan-hover');
    hideHoverOverlay();
    return;
  }
  pic.classList.remove('is-media-pan-hover');
  if (pending && cardEditorMode !== 'edit' && el('instruction').value.trim()) {
    hideHoverOverlay();
    return;
  }
  showHoverHit(hitTestReview(e.clientX, e.clientY));
};

pic.onpointerleave = () => {
  lastPointerClient = null;
  pic.classList.remove('is-media-pan-hover');
  if (!start && !mediaPanDrag) hideHoverOverlay();
};

pic.onpointerup = e => {
  if (mediaPanDrag && e.isPrimary) {
    mediaPanDrag = null;
    pic.classList.remove('is-media-panning');
    scheduleCardAutoSave(120);
    return;
  }
  if (!start || !e.isPrimary) return;
  const end = coords(e);
  const click = Math.hypot((end[0] - start[0]) * pic.clientWidth, (end[1] - start[1]) * pic.clientHeight) < 6;
  const box = click ? [end[0] * 100, end[1] * 100, 0, 0] : selection(end);
  const hitObj = click ? (hitTestReview(e.clientX, e.clientY) || dragStartHit) : null;
  start = null;
  dragStartHit = null;
  if (click && pending && cardEditorState && cardEditorMode === 'edit') {
    if (hitObj?.isBg) {
      closeNote();
      showMark(null);
      return;
    }
    flushCardAutoSave();
  }
  addNote(box, click, hitObj);
};

pic.onpointercancel = () => {
  if (mediaPanDrag) {
    mediaPanDrag = null;
    pic.classList.remove('is-media-panning');
    scheduleCardAutoSave(120);
    return;
  }
  start = null;
  dragStartHit = null;
  hideHoverOverlay();
  const selOpt = el('target')?.selectedOptions?.[0];
  showMark(pending?.box, selOpt?.textContent || '', pending?.kind || '');
};

pic.addEventListener('wheel', e => {
  if (!isPointInSelectedMediaCard(e.clientX, e.clientY) || !cardEditorState) return;
  e.preventDefault();
  const delta = e.ctrlKey ? (-e.deltaY * 0.8) : (e.deltaY < 0 ? 5 : -5);
  const curPct = Math.round(Number(cardEditorState.draft.media_zoom || 1) * 100);
  const nextPct = Math.max(40, Math.min(260, Math.round(curPct + delta)));
  cardEditorState.draft.media_zoom = nextPct / 100;
  updateCardEditorControlsFromDraft();
  onCardDraftChanged();
}, { passive: false });

el('add').onclick = () => addNote(null);
el('target').onchange = () => {
  updateTarget(true);
  flashSelectControl();
};
el('cancel').onclick = () => { closeNote(); showMark(null); };

form.onkeydown = e => {
  if (e.key === 'Escape') {
    el('cancel').click();
  } else if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
    e.preventDefault();
    form.requestSubmit();
  }
};

form.onsubmit = e => {
  e.preventDefault();
  const text = el('instruction').value.trim();
  if (!canAnnotate() || !pending || !text) return;
  const target = el('target').selectedOptions[0];
  notes.push({
    frame: pending.frame,
    scene: pending.scene,
    box: pending.box,
    kind: pending.kind || target.dataset.kind || '',
    path: target.value,
    label: target.textContent,
    text
  });
  activeNoteIndex = notes.length - 1;
  persist();
  closeNote();
  showMark(null, '', '', { keepNoteHighlight: true });
  setTimeout(() => {
    activeNoteIndex = -1;
    el('notes')?.querySelectorAll('.note-row.is-active').forEach(r => r.classList.remove('is-active'));
  }, 1400);
  flashCopyButton();
};

function buildPromptText() {
  if (!notes.length || !slug) return '';
  const fps = map?.fps || 30;
  const lines = notes.map((note, index) => {
    const region = note.label === 'Выделенная область' && note.box
      ? ' [' + note.box.join(', ') + '] % (x, y, ширина, высота)'
      : '';
    const path = note.path && note.label !== 'Выделенная область' && note.label !== 'Весь кадр'
      ? ' (' + note.path + ')'
      : '';
    return (index + 1) + '. ' + stampWithMs(note.frame / fps) + ' · ' + note.label + path + region + ' — ' + note.text;
  });
  const platform = {
    instagram: 'Instagram',
    other: 'Остальные (YouTube Shorts / TikTok)',
    clean: 'Версия без CTA',
    tiktok: 'TikTok',
    youtube: 'YouTube Shorts',
  }[currentPlatform] || 'Instagram';
  const preview = location.origin + '/review.html?reel=' + encodeURIComponent(slug) + '#t=' + (notes[0].frame / fps);
  const draftTarget = currentPlatform === 'other' ? 'черновик для YouTube/TikTok' : 'черновик Instagram';
  return [
    'Выпуск ' + slug + ' · ' + platform + '. Внеси правки в scene-plan.json, сохрани озвучку.',
    ...lines,
    'Проверь все правки и покажи предпросмотр на утверждение: ' + preview,
    'Собери ' + draftTarget + ' только после моего явного утверждения.'
  ].join('\n');
}

el('togglePromptPreview')?.addEventListener('click', () => {
  const box = el('promptLivePreview');
  const btn = el('togglePromptPreview');
  if (!box || !btn) return;
  const open = box.hidden;
  box.hidden = !open;
  btn.setAttribute('aria-expanded', String(open));
  btn.textContent = open ? 'Скрыть текст' : 'Показать текст';
  if (open) box.value = buildPromptText();
});

el('copy').onclick = async () => {
  if (!notes.length) return;
  const text = buildPromptText();

  try {
    await navigator.clipboard.writeText(text);
    el('status').textContent = 'Промпт скопирован';
  } catch {
    const field = el('fallback');
    field.hidden = false;
    field.value = text;
    field.select();
    if (document.execCommand('copy')) {
      field.hidden = true;
      el('status').textContent = 'Промпт скопирован';
    } else {
      el('status').textContent = 'Текст выделен. Нажмите ⌘C или Ctrl+C.';
    }
  }
};

/* --------------------------------------------------------------------------
   Контролы видеоплеера
   -------------------------------------------------------------------------- */
function initPlayerControls() {
  const muteBtn = el('muteBtn');
  if (muteBtn) {
    muteBtn.onclick = () => {
      movie.muted = !movie.muted;
      muteBtn.style.opacity = movie.muted ? '0.45' : '1';
    };
  }

  const speedBtn = el('speedBtn');
  const speeds = [1, 1.5, 2, 0.5];
  let speedIdx = 0;
  if (speedBtn) {
    speedBtn.onclick = () => {
      speedIdx = (speedIdx + 1) % speeds.length;
      const s = speeds[speedIdx];
      movie.playbackRate = s;
      speedBtn.textContent = s + 'x';
    };
  }

  const fullscreenBtn = el('fullscreenBtn');
  if (fullscreenBtn) {
    fullscreenBtn.onclick = () => {
      if (!document.fullscreenElement) {
        pic.requestFullscreen?.().catch(() => {});
      } else {
        document.exitFullscreen?.().catch(() => {});
      }
    };
  }

  // Защита от появления текста "Пуск" / "Пауза" / "Стоп" в кнопках
  ['play', 'playRelease'].forEach(btnId => {
    const btn = el(btnId);
    if (!btn) return;
    const obs = new MutationObserver(() => {
      const txt = btn.textContent.trim().toLowerCase();
      if (txt && !btn.querySelector('svg')) {
        const isPause = txt.includes('пауз') || txt.includes('стоп') || txt.includes('pause');
        btn.innerHTML = isPause
          ? '<svg class="icon-pause" viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>'
          : '<svg class="icon-play" viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>';
      }
    });
    obs.observe(btn, { childList: true, characterData: true, subtree: true });
  });
}

/* --------------------------------------------------------------------------
   Левая колонка: РЕАЛЬНЫЕ РИЛСЫ В РАБОТЕ И СДЕЛАННЫЕ
   -------------------------------------------------------------------------- */
function isReelDone(r) {
  if (!r) return false;
  const s = String(r.status || '').toLowerCase();
  const step = String(r.step || '').toLowerCase();
  const isApprovedFinal = Boolean(r.approved?.final || r.approved?.delivered);
  const isDoneStep = step === 'done' || step === 'delivered';
  const isDoneStatus = ['создано', 'опубликовано', 'архив', 'готово', 'сдано'].includes(s.trim());
  return isApprovedFinal || isDoneStep || isDoneStatus;
}

async function loadSidebarReels() {
  try {
    const res = await fetch('/api/production');
    if (res.ok) {
      allReels = await res.json();
    } else {
      const altRes = await fetch('/api/reels');
      if (altRes.ok) {
        const data = await altRes.json();
        allReels = data.reels || [];
      }
    }
  } catch {
    allReels = [];
  }
  renderSidebar(!urlTab);
  el('welcomeMessage').textContent = allReels.length
    ? 'Выберите ролик в списке слева или запустите новый выпуск.'
    : 'Нажмите «+ Создать новый ролик» ниже, чтобы запустить производство.';
}

function productionMessage(reel) {
  if (!reel) return null;
  const { activity = {}, step, media, gifMode, gifProgress } = reel;
  const automaticGifs = gifMode === 'kie';
  const gifCount = gifProgress?.total > 0 ? `Готово ${gifProgress.done} из ${gifProgress.total} GIF` : '';
  const gifPercent = gifCount ? Math.round(100 * gifProgress.done / gifProgress.total) : null;
  const revisionPercent = activity.total > 0 ? Math.round(100 * activity.done / activity.total) : null;
  const titles = {
    voice: 'Создаём озвучку',
    inspect: 'Распознаём озвучку',
    materials: media?.instagram ? 'Вносим правки в сцены' : 'Готовим сцены и субтитры',
    plan: media?.instagram ? 'Вносим правки в сцены' : 'Готовим план сцен',
    'import-gifs': 'Импортируем GIF',
    gif: activity.revision ? 'Обновляем GIF' : 'Генерируем GIF',
    draft: media?.instagram ? 'Собираем черновик с правками' : 'Собираем черновик',
    cover: 'Генерируем обложку 9:16',
    cover_only: 'Обновляем обложку 9:16',
    platforms: 'Собираем 2-ю и 3-ю версии (Shorts / TikTok / без CTA)',
    quick_render: 'Быстрая пересборка изменённых сцен'
  };
  if (activity.status === 'queued') return { title: 'В очереди',
    text: activity.action === 'gif' ? gifCount : titles[activity.action] || '',
    percent: activity.action === 'gif' ? gifPercent : null
  };
  if (activity.status === 'running') {
    return {
      title: titles[activity.action] || 'Обрабатываем выпуск',
      running: true,
      text: activity.action === 'gif' ? [gifCount, activity.notice].filter(Boolean).join(' · ') : '',
      percent: activity.action === 'gif' && !activity.revision ? gifPercent : revisionPercent
    };
  }
  if (loading && reel.slug === slug) return { title: 'Обновляем предпросмотр с правками', running: true };
  if (automaticGifs && step === 'gifs') {
    const manual = reel.manualGifs?.length || 0;
    const failed = activity.status === 'error' && activity.action === 'gif';
    return {
      title: failed ? 'Генерация GIF прервалась' : 'GIF для ролика',
      text: [gifCount, manual ? `Ручной импорт: ${manual}` : '',
        failed && reel.job?.error ? 'Проверьте ключ Kie.ai в настройках GIF, измените промпт или повторите запуск.' : ''].filter(Boolean).join(' · '),
      percent: gifPercent,
      startGifs: reel.canStartGifs,
      settingsLink: Boolean(failed || reel.canStartGifs)
    };
  }
  if (step === 'approve-voice' && reel.voiceTracks?.length) {
    return { title: 'Озвучка готова', text: 'Прослушайте дорожки и утвердите их в чате агента.' };
  }
  const primaryPlat = reel.primaryPlatform || 'instagram';
  if (media?.[primaryPlat] || media?.instagram || media?.other) return null;
  if (automaticGifs && step === 'draft' && gifCount) return { title: 'Сцены готовы', text: gifCount, percent: gifPercent };
  if (activity.status === 'error') {
    return { title: 'Этап прервался', text: 'Подробности и повторный запуск доступны в чате агента.' };
  }
  const waiting = {
    voice: ['Ожидаем озвучку', 'Работа с текстом и голосом продолжается в чате агента.'],
    'approve-voice': ['Озвучка готова', 'Прослушайте и утвердите её в чате агента.'],
    plan: ['Ожидаем правки плана', 'Работа со сценами продолжается в чате агента.'],
    materials: ['Ожидаем подготовку сцен', 'Продолжите работу в чате агента.'],
    gifs: ['Ожидаем GIF', 'Промпты готовы. Сгенерируйте GIF и передайте файлы в чат агента.'],
    draft: ['Сцены готовы', 'Ожидаем сборку черновика.']
  };
  const [title, text] = waiting[step] || ['Ожидаем видео', 'Готовый ролик появится здесь автоматически.'];
  return { title, text };
}

function updateProductionOverlay(reel) {
  const state = productionMessage(reel);
  const overlay = el('productionOverlay');
  const wasBlocked = !overlay.hidden;
  overlay.hidden = !state;
  el('exportControls').inert = el('liveControls').inert = Boolean(state);
  overlay.dataset.running = String(Boolean(state?.running));
  el('startGifGeneration').hidden = !state?.startGifs;
  const gifSettingsLink = el('productionGifSettings');
  if (gifSettingsLink) gifSettingsLink.hidden = !state?.settingsLink;
  if (!state?.startGifs) el('gifGenerationStatus').textContent = '';
  for (const [element, value] of [['productionTitle', state?.title], ['productionText', state?.text]]) {
    if (el(element).textContent !== (value || '')) el(element).textContent = value || '';
  }
  const voiceTracks = state && !state.running && reel?.step === 'approve-voice' ? reel.voiceTracks || [] : [];
  renderProductionVoiceTracks(reel?.slug, voiceTracks);
  const progress = el('productionProgress'), percent = el('productionPercent');
  progress.hidden = percent.hidden = state?.percent == null;
  if (!progress.hidden && progress.value !== state.percent) progress.value = state.percent;
  if (!percent.hidden && percent.textContent !== state.percent + '%') percent.textContent = state.percent + '%';
  if (state && !wasBlocked) {
    pause();
    showPlayerStatus('');
    lockControls(true);
  } else if (!state && wasBlocked) {
    lockControls(Boolean(loading || (!live && !movie.readyState)));
  }
  if (!state && reel?.activity?.status === 'error') {
    showPlayerStatus('');
  }
  syncStageErrorUI(reel);
}

function renderProductionVoiceTracks(reelSlug, tracks) {
  const container = el('productionVoiceTracks');
  const key = tracks.length ? JSON.stringify([reelSlug, tracks]) : '';
  if ((container.dataset.key || '') === key) return;
  container.dataset.key = key;
  container.hidden = tracks.length === 0;
  container.replaceChildren(...tracks.map(track => {
    const item = document.createElement('div');
    const label = document.createElement('span');
    label.textContent = track.label;
    const audio = document.createElement('audio');
    audio.controls = true;
    audio.preload = 'none';
    audio.setAttribute('aria-label', track.label);
    audio.src = `/result/${track.kind}/${encodeURIComponent(reelSlug)}?v=${encodeURIComponent(track.revision)}`;
    audio.addEventListener('play', () => {
      for (const player of container.querySelectorAll('audio')) {
        if (player !== audio) player.pause();
      }
    });
    item.append(label, audio);
    return item;
  }));
}

el('startGifGeneration').onclick = async event => {
  const button = event.currentTarget;
  const status = el('gifGenerationStatus');
  if (!slug || button.disabled) return;
  button.disabled = true;
  try {
    const result = await fetch(`/api/gif/${encodeURIComponent(slug)}`, {
      method: 'POST', headers: {'Content-Type': 'application/json'}, body: '{}'
    });
    const data = await result.json();
    if (!result.ok) throw Error(data.error || 'Не удалось запустить генерацию GIF');
    status.textContent = 'Генерация поставлена в очередь.';
    await refreshProduction();
  } catch (error) {
    status.textContent = error.message;
    const gifSettingsLink = el('productionGifSettings');
    if (gifSettingsLink) gifSettingsLink.hidden = false;
  } finally {
    button.disabled = false;
  }
};

function recordReady(reel, includeRevision = false, baseline = false) {
  if (!reel?.readySignals || ['queued', 'running'].includes(reel.activity?.status)) return false;
  const previous = heardSignals.get(reel.slug) || {};
  let ready = false;
  for (const [key, value] of Object.entries(reel.readySignals)) {
    if (key === 'revision' && !includeRevision && !baseline) continue;
    const mark = value ? JSON.stringify(value) : null;
    ready ||= !baseline && Boolean(mark && mark !== previous[key]);
    previous[key] = mark;
  }
  heardSignals.set(reel.slug, previous);
  if (ready && includeRevision) stageSound.play();
  return ready;
}

async function refreshProduction() {
  if (polling) return;
  polling = true;
  try {
    const response = await fetch('/api/production', { cache: 'no-store' });
    if (!response.ok) return;
    const rows = await response.json();
    const knownSlugs = new Set(allReels.map(reel => reel.slug));
    const sidebarKey = rows => JSON.stringify(rows.map(row => [row.slug, row.title, row.status, row.step]));
    const previousSidebar = sidebarKey(allReels);
    const previousReel = allReels.find(row => row.slug === slug);
    allReels = rows;
    const newReel = rows.find(reel => !knownSlugs.has(reel.slug) && !isReelDone(reel));
    if (!slug && newReel) await selectReel(newReel.slug);
    const reel = rows.find(row => row.slug === slug);
    if (sidebarKey(rows) !== previousSidebar) {
      const moved = previousReel?.slug === reel?.slug && isReelDone(previousReel) !== isReelDone(reel);
      renderSidebar(moved && isReelDone(previousReel) === (currentSidebarTab === 'done'));
    }
    if (rows.map(row => recordReady(row)).some(Boolean)) stageSound.play();
    updateProductionOverlay(reel);
    if (!reel || !el('productionOverlay').hidden || pending || start) return;
    if (map && !map.notReady && slug === reel.slug) {
      renderCoverWorkflow(map, reel);
    }
    const updated = JSON.stringify([
      reel.media,
      reel.step,
      isReelDone(reel),
      Boolean(reel.skipCover),
      Boolean(reel.needsCover),
      reel.activity?.status || '',
      reel.activity?.action || '',
      reel.job?.error || '',
      reel.job?.errorDetail?.id || ''
    ]);
    if (updated !== mediaSnapshot) await selectReel(reel.slug, true, updated);
    if (slug === reel.slug && reel.liveRevision && currentPlatform === (reel.primaryPlatform || 'instagram')) {
      await refreshReview(reel.liveRevision);
    }
  } catch {
    // Сохраняем открытый выпуск при перезапуске сервера или обновлении материалов.
  } finally {
    polling = false;
  }
}

function renderSidebar(inferTab = false) {
  const list = el('reelsList');
  const countBadge = el('reelsCount');
  if (!list) return;

  // Фильтруем РЕАЛЬНЫЕ рилсы:
  // "В работе": ролики, которые еще в производстве
  // "Сделанные": ролики, у которых завершены все этапы (approved.final, delivered, Создано)
  const activeReels = allReels.filter(r => !isReelDone(r));
  const doneReels = allReels.filter(r => isReelDone(r));

  // Если вкладка не была явно задана в URL, определяем по текущему рилсу:
  if (inferTab) {
    const isCurrentInDone = doneReels.some(r => r.slug === slug);
    const isCurrentInActive = activeReels.some(r => r.slug === slug);
    if (isCurrentInDone && !isCurrentInActive) {
      currentSidebarTab = 'done';
      sessionStorage.setItem('flow-review-sidebar-tab', 'done');
    } else if (isCurrentInActive) {
      currentSidebarTab = 'active';
      sessionStorage.setItem('flow-review-sidebar-tab', 'active');
    } else if (activeReels.length === 0 && doneReels.length > 0) {
      currentSidebarTab = 'done';
      sessionStorage.setItem('flow-review-sidebar-tab', 'done');
    }
  }

  // Синхронизируем визуальное состояние табов
  if (currentSidebarTab === 'done') {
    el('tabDone')?.classList.add('active');
    el('tabActive')?.classList.remove('active');
  } else {
    el('tabActive')?.classList.add('active');
    el('tabDone')?.classList.remove('active');
  }

  el('tabActive').setAttribute('aria-pressed', currentSidebarTab === 'active');
  el('tabDone').setAttribute('aria-pressed', currentSidebarTab === 'done');
  const items = currentSidebarTab === 'done' ? doneReels : activeReels;

  // Динамически обновляем заголовок сайдбара и счетчик
  const titleEl = el('sidebarTitle');
  const titlePrefix = currentSidebarTab === 'done' ? 'Готовые ролики' : 'Ролики в работе';
  if (titleEl) {
    titleEl.innerHTML = `${titlePrefix} <span class="counter-badge" id="reelsCount">${items.length}</span>`;
  } else if (countBadge) {
    countBadge.textContent = items.length;
  }

  list.replaceChildren();

  if (items.length === 0) {
    const empty = document.createElement('div');
    empty.style.color = '#8A8F98';
    empty.style.fontSize = '13px';
    empty.style.padding = '16px 8px';
    empty.style.textAlign = 'center';
    empty.textContent = currentSidebarTab === 'done' ? 'Готовых роликов пока нет' : 'Роликов в работе пока нет';
    list.append(empty);
    return;
  }

  items.forEach(r => {
    const card = document.createElement('a');
    card.href = '/review.html?' + new URLSearchParams({ reel: r.slug, tab: currentSidebarTab });
    const isCurrent = r.slug === slug;
    card.className = 'reel-item-card' + (isCurrent ? ' active' : '');

    // Миниатюра: стильная темная иконка Play вместо шумных раскадровок
    const thumb = document.createElement('div');
    thumb.className = 'reel-thumb-box';
    thumb.innerHTML = `<svg class="reel-thumb-play-icon" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2"><polygon points="6 3 20 12 6 21 6 3" fill="currentColor"></polygon></svg>`;

    // Мета-колонка
    const meta = document.createElement('div');
    meta.className = 'reel-meta-col';

    const top = document.createElement('div');
    top.className = 'reel-meta-top';

    // Стандартизация статуса этапа на русском языке
    const s = (r.step || '').toLowerCase();
    let stepName = 'В работе';
    if (s === 'voice' || s === 'approve-voice') stepName = 'Голос';
    else if (s === 'materials' || s === 'gifs') stepName = 'Материалы';
    else if (s === 'draft' || s === 'approve-draft') stepName = 'Черновик';
    else if (s === 'cover') stepName = 'Обложка';
    else if (s === 'platforms') stepName = '2-я версия';
    else if (s === 'review' || s === 'approve-final') stepName = 'Финал';
    else if (s === 'final' || s === 'delivered' || s === 'done') stepName = 'Готово';

    top.textContent = `Рилс · ${stepName}`;

    const title = document.createElement('div');
    title.className = 'reel-meta-title';
    title.textContent = r.title || r.slug.replaceAll('-', ' ');

    meta.append(top, title);

    const delBtn = document.createElement('button');
    delBtn.type = 'button';
    delBtn.className = 'reel-card-delete';
    delBtn.title = 'Удалить выпуск';
    delBtn.setAttribute('aria-label', 'Удалить выпуск');
    delBtn.innerHTML = `<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="3 6 5 6 21 6"></polyline><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg>`;
    delBtn.onclick = event => {
      event.preventDefault();
      event.stopPropagation();
      openDeleteReelModal(r.slug, r.title);
    };

    card.append(thumb, meta, delBtn);

    card.dataset.slug = r.slug;
    card.onclick = event => {
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      event.preventDefault();
      if (r.slug !== slug) selectReel(r.slug);
    };

    list.append(card);
  });
}

// Переключение табов "В работе" / "Сделанные"
el('tabActive')?.addEventListener('click', () => {
  currentSidebarTab = 'active';
  sessionStorage.setItem('flow-review-sidebar-tab', 'active');
  el('tabActive').classList.add('active');
  el('tabDone')?.classList.remove('active');
  renderSidebar();
});

el('tabDone')?.addEventListener('click', () => {
  currentSidebarTab = 'done';
  sessionStorage.setItem('flow-review-sidebar-tab', 'done');
  el('tabDone').classList.add('active');
  el('tabActive')?.classList.remove('active');
  renderSidebar();
});

async function copyToClipboard(text, btnElement) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand('copy');
    document.body.removeChild(ta);
  }
  if (btnElement) {
    const originalText = btnElement.textContent;
    btnElement.textContent = 'Скопировано';
    btnElement.classList.add('copied');
    setTimeout(() => {
      btnElement.textContent = originalText;
      btnElement.classList.remove('copied');
    }, 1500);
  }
}

function renderPublishMeta(publishMeta) {
  const container = el('descriptionsList');
  if (!container || !publishMeta) return;
  container.replaceChildren();

  const order = ['instagram', 'tiktok', 'youtube', 'extra'];
  order.forEach(platKey => {
    const data = publishMeta[platKey];
    if (!data) return;

    const card = document.createElement('div');
    card.className = 'platform-meta-card';

    const header = document.createElement('div');
    header.className = 'platform-meta-header';
    const badge = document.createElement('span');
    badge.className = 'platform-badge';
    badge.textContent = data.label || platKey.toUpperCase();
    header.append(badge);
    card.append(header);

    if (data.title) {
      const titleGroup = document.createElement('div');
      titleGroup.className = 'meta-field-group';

      const labelRow = document.createElement('div');
      labelRow.className = 'meta-field-label-row';

      const label = document.createElement('span');
      label.className = 'meta-field-label';
      label.textContent = 'Заголовок';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn-copy-chip';
      copyBtn.textContent = 'Копировать';
      copyBtn.onclick = () => copyToClipboard(data.title, copyBtn);

      labelRow.append(label, copyBtn);

      const content = document.createElement('div');
      content.className = 'meta-field-content';
      content.textContent = data.title;

      titleGroup.append(labelRow, content);
      card.append(titleGroup);
    }

    if (data.description) {
      const descGroup = document.createElement('div');
      descGroup.className = 'meta-field-group';

      const labelRow = document.createElement('div');
      labelRow.className = 'meta-field-label-row';

      const label = document.createElement('span');
      label.className = 'meta-field-label';
      label.textContent = 'Описание';

      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn-copy-chip';
      copyBtn.textContent = 'Копировать';
      copyBtn.onclick = () => copyToClipboard(data.description, copyBtn);

      labelRow.append(label, copyBtn);

      const content = document.createElement('div');
      content.className = 'meta-field-content';
      content.textContent = data.description;

      descGroup.append(labelRow, content);
      card.append(descGroup);
    }

    container.append(card);
  });
}

function initDescriptionsToggle() {
  const toggleBtn = el('toggleDescriptionsBtn');
  const panel = el('descriptionsPanel');
  const toggleText = el('toggleDescriptionsText');
  if (!toggleBtn || !panel) return;

  toggleBtn.onclick = () => {
    const isHidden = panel.hidden;
    panel.hidden = !isHidden;
    toggleBtn.classList.toggle('open', isHidden);
    if (toggleText) {
      toggleText.textContent = isHidden ? 'Скрыть описание' : 'Открыть описание';
    }
  };
}

let openDeleteReelModal = () => {};

function closeDeleteModal() {
  if (el('confirmDeleteBtn').disabled) return;
  el('deleteModal').hidden = true;
  if (el('deleteReelBtn') && !el('deleteReelBtn').closest('[hidden]')) el('deleteReelBtn').focus();
}

function initDeleteModal() {
  const deleteBtn = el('deleteReelBtn');
  const modal = el('deleteModal');
  const cancelBtn = el('cancelDeleteBtn');
  const confirmBtn = el('confirmDeleteBtn');
  const confirmText = el('confirmDeleteBtnText');
  const deleteCheckbox = el('deleteGifsCheckbox');
  let slugToDelete;

  openDeleteReelModal = (targetSlug, targetTitle) => {
    if (!targetSlug) return;
    slugToDelete = targetSlug;
    el('deleteModalSubtitle').textContent = targetTitle || targetSlug.replaceAll('-', ' ');
    deleteCheckbox.checked = false;
    modal.hidden = false;
    cancelBtn.focus();
  };

  if (deleteBtn) {
    deleteBtn.onclick = () => openDeleteReelModal(slug, map?.title);
  }

  cancelBtn.onclick = closeDeleteModal;
  modal.onclick = event => {
    if (event.target === modal) closeDeleteModal();
  };

  confirmBtn.onclick = async () => {
    if (!slugToDelete || confirmBtn.disabled) return;
    confirmBtn.disabled = cancelBtn.disabled = true;
    confirmText.textContent = 'Удаление…';
    try {
      const response = await fetch('/api/delete-reel', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: slugToDelete, delete_gifs: deleteCheckbox.checked })
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.ok) throw new Error(result.error || 'Сервер не подтвердил удаление');

      modal.hidden = true;
      allReels = allReels.filter(reel => reel.slug !== slugToDelete);
      renderSidebar();
      if (slug !== slugToDelete) return;

      const next = allReels.find(reel => isReelDone(reel) === (currentSidebarTab === 'done')) || allReels[0];
      if (next) {
        await selectReel(next.slug);
      } else {
        pause();
        player.reset();
        slug = '';
        id = '';
        map = undefined;
        movie.removeAttribute('src');
        movie.load();
        el('finalActionsBox').hidden = true;
        document.querySelector('.review-workspace').classList.add('no-reel');
        history.replaceState({}, '', '/review.html');
        el('welcomeMessage').textContent = 'Выпуск удалён. Нажмите «+ Создать новый ролик», чтобы начать другой.';
      }
    } catch (error) {
      alert('Не удалось удалить выпуск: ' + error.message);
    } finally {
      confirmBtn.disabled = cancelBtn.disabled = false;
      confirmText.textContent = 'Удалить выпуск';
    }
  };
}

function showCover(coverUrl) {
  const overlay = el('coverOverlay');
  const img = el('coverImg');
  if (!overlay || !img) return;
  img.src = coverUrl;
  overlay.hidden = false;
}

function hideCover() {
  const overlay = el('coverOverlay');
  if (overlay) overlay.hidden = true;
}

function startPlaybackFromCover() {
  hideCover();
  movie.play().catch(() => {});
}

function initCoverPlayer() {
  const overlay = el('coverOverlay');
  const img = el('coverImg');
  if (img) {
    img.onerror = () => hideCover();
  }
  if (overlay) {
    overlay.onclick = startPlaybackFromCover;
  }
}

let coverPromptExpanded = null;
let shownCoverRevision = '';

function setCoverPromptOpen(open) {
  const panel = el('coverPromptPanel');
  const btn = el('coverPromptToggleBtn');
  if (panel) panel.hidden = !open;
  if (btn) {
    btn.setAttribute('aria-expanded', String(Boolean(open)));
    btn.textContent = open ? 'Скрыть промпт' : 'Показать промпт';
  }
}

function renderCoverWorkflow(release, curData) {
  const box = el('coverWorkflowBox');
  if (!box) return;
  const isFinal = Boolean(release.isFinal || isReelDone(curData));
  const needsCover = Boolean(release.needsCover ?? !release.singleVersion);
  const skipCover = Boolean(release.skipCover);
  const hasCover = Boolean(release.hasCover);
  const hasOther = Boolean(release.platforms?.other);
  const isSingle = Boolean(release.singleVersion);
  const show = Boolean(release.approved?.draft && !release.calibration && !isFinal && (needsCover || (skipCover && !isSingle && !hasOther)));
  box.hidden = !show;
  const infoBox = el('releaseInfoBox');
  const isCoverStage = Boolean(release.approved?.draft && !release.calibration && !isFinal && ['cover', 'platforms', 'approve-final'].includes(release.step));
  if (infoBox) infoBox.classList.toggle('is-cover-stage', isCoverStage);
  if (el('notesContainer') && !isFinal) {
    el('notesContainer').hidden = isCoverStage && notes.length === 0;
  }
  if (el('sidebarBottom') && !isFinal) {
    el('sidebarBottom').hidden = isCoverStage && notes.length === 0;
  }
  if (!show) return;

  const badge = el('coverWorkflowBadge');
  const hint = el('coverWorkflowHint');
  const genBtn = el('genCoverKieBtn');
  const uploadLabel = el('coverUploadLabel');
  const buildBtn = el('buildPlatformsBtn');
  const skipBtn = el('skipCoverBuildBtn');
  const promptWrap = el('coverPromptWrap');
  const promptText = el('coverPromptText');
  const statusEl = el('coverWorkflowStatus');

  const hasKieKey = Boolean(release.hasKieKey);
  const isAutoMode = release.gifMode === 'kie';
  const busy = ['queued', 'running'].includes(curData?.activity?.status);

  if (badge) {
    badge.textContent = hasCover ? 'Готова' : (skipCover ? 'Без превью' : (isAutoMode && hasKieKey ? 'Авто · Kie.ai' : 'Ожидается'));
    badge.classList.toggle('is-ready', hasCover);
  }
  if (hint) {
    hint.textContent = '';
    hint.hidden = true;
  }
  if (genBtn) {
    genBtn.hidden = !hasKieKey;
    genBtn.disabled = busy;
    genBtn.textContent = hasCover ? 'Перегенерировать в Kie.ai' : 'Сгенерировать в Kie.ai';
  }
  if (uploadLabel) {
    uploadLabel.textContent = hasCover ? 'Заменить обложку (PNG / JPG)' : 'Загрузить превью (PNG / JPG)';
  }
  if (buildBtn) {
    buildBtn.hidden = !(hasCover && !hasOther && !busy && !isSingle);
    buildBtn.disabled = busy;
  }
  if (skipBtn) {
    const canSkipBuild = !hasCover && !isSingle && !hasOther;
    const canApproveWithoutCover = !hasCover && (isSingle || hasOther) && needsCover;
    skipBtn.hidden = !(canSkipBuild || canApproveWithoutCover);
    skipBtn.disabled = busy;
    skipBtn.dataset.mode = canSkipBuild ? 'render' : 'approve';
    skipBtn.textContent = canSkipBuild
      ? (skipCover ? 'Повторить сборку без превью' : 'Собрать версии без превью')
      : 'Утвердить без превью';
  }

  const promptStr = String(release.coverMeta?.prompt || '').trim();
  if (promptWrap && promptText) {
    promptWrap.hidden = !promptStr;
    promptText.value = promptStr;
    setCoverPromptOpen(coverPromptExpanded === true);
  }

  if (statusEl) {
    if (curData?.activity?.status === 'error' && ['cover', 'cover_only', 'platforms'].includes(curData?.activity?.action)) {
      statusEl.textContent = '';
    } else if (!busy && !statusEl.dataset.sticky) {
      statusEl.textContent = '';
    }
  }
}

async function uploadCoverFile(file) {
  if (!slug || !file) return;
  const targetSlug = slug;
  const zone = el('coverUploadZone');
  const statusEl = el('coverWorkflowStatus');
  if (zone) zone.classList.add('is-busy');
  if (statusEl) {
    statusEl.dataset.sticky = '1';
    statusEl.textContent = 'Загружаем и подгоняем обложку в 1080×1920…';
  }
  try {
    const form = new FormData();
    form.append('cover', file, file.name || 'cover.png');
    const resp = await fetch('/api/cover/' + encodeURIComponent(targetSlug), {
      method: 'POST',
      body: form
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw Error(data.error || 'Не удалось загрузить обложку');
    if (slug !== targetSlug) return;
    if (statusEl) {
      statusEl.textContent = data.queued
        ? 'Обложка сохранена. Запущена сборка 2-й версии…'
        : 'Обложка 1080×1920 сохранена.';
      delete statusEl.dataset.sticky;
    }
    await refreshProduction();
    await selectReel(targetSlug, true);
  } catch (err) {
    if (statusEl && slug === targetSlug) {
      statusEl.textContent = err.message || 'Ошибка загрузки обложки';
      delete statusEl.dataset.sticky;
    }
    reportClientError('Загрузка обложки 9:16', err.message || 'Ошибка загрузки обложки');
  } finally {
    if (zone) zone.classList.remove('is-busy');
    const input = el('coverFileInput');
    if (input) input.value = '';
  }
}

function initCoverWorkflow() {
  const toggleBtn = el('coverPromptToggleBtn');
  const copyBtn = el('copyCoverPromptBtn');
  const refreshBtn = el('refreshCoverPromptBtn');
  const genBtn = el('genCoverKieBtn');
  const buildBtn = el('buildPlatformsBtn');
  const skipBtn = el('skipCoverBuildBtn');
  const fileInput = el('coverFileInput');
  const uploadZone = el('coverUploadZone');
  const statusEl = el('coverWorkflowStatus');

  if (toggleBtn) {
    toggleBtn.onclick = () => {
      const panel = el('coverPromptPanel');
      const next = Boolean(panel?.hidden);
      coverPromptExpanded = next;
      setCoverPromptOpen(next);
    };
  }

  if (copyBtn) {
    copyBtn.onclick = async () => {
      const text = el('coverPromptText')?.value || '';
      if (!text) return;
      try {
        await navigator.clipboard.writeText(text);
        if (statusEl) statusEl.textContent = 'Промпт скопирован.';
      } catch {
        const area = el('coverPromptText');
        if (area) {
          area.select();
          document.execCommand('copy');
          if (statusEl) statusEl.textContent = 'Промпт скопирован.';
        }
      }
    };
  }

  if (refreshBtn) {
    refreshBtn.onclick = async () => {
      if (!slug || refreshBtn.disabled) return;
      const targetSlug = slug;
      refreshBtn.disabled = true;
      try {
        const resp = await fetch('/api/cover/' + encodeURIComponent(targetSlug), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'prompt' })
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) throw Error(data.error || 'Не удалось обновить промпт');
        if (slug !== targetSlug) return;
        if (el('coverPromptText') && data.coverMeta?.prompt) {
          el('coverPromptText').value = data.coverMeta.prompt;
        }
        coverPromptExpanded = true;
        setCoverPromptOpen(true);
        if (statusEl) statusEl.textContent = 'Сформирован новый вариант композиции.';
      } catch (err) {
        if (statusEl) statusEl.textContent = err.message;
      } finally {
        refreshBtn.disabled = false;
      }
    };
  }

  if (genBtn) {
    genBtn.onclick = async () => {
      if (!slug || genBtn.disabled) return;
      const targetSlug = slug;
      genBtn.disabled = true;
      try {
        const resp = await fetch('/api/cover/' + encodeURIComponent(targetSlug), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'generate' })
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) throw Error(data.error || 'Не удалось запустить генерацию');
        if (slug !== targetSlug) return;
        if (statusEl) statusEl.textContent = 'Генерация обложки в Kie.ai поставлена в очередь…';
        await refreshProduction();
      } catch (err) {
        if (statusEl) statusEl.textContent = err.message;
        reportClientError('Генерация обложки в Kie.ai', err.message);
      } finally {
        genBtn.disabled = false;
      }
    };
  }

  if (buildBtn) {
    buildBtn.onclick = async () => {
      if (!slug || buildBtn.disabled) return;
      const targetSlug = slug;
      buildBtn.disabled = true;
      if (statusEl) statusEl.textContent = 'Сборка версий поставлена в очередь…';
      try {
        const resp = await fetch('/api/cover/' + encodeURIComponent(targetSlug), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'render_platforms' })
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) throw Error(data.error || 'Не удалось запустить сборку');
        if (slug !== targetSlug) return;
        await refreshProduction();
        await selectReel(targetSlug, true);
      } catch (err) {
        if (statusEl) statusEl.textContent = err.message;
        reportClientError('Сборка 2-й и 3-й версий', err.message);
      } finally {
        buildBtn.disabled = false;
      }
    };
  }

  if (skipBtn) {
    skipBtn.onclick = async () => {
      if (!slug || skipBtn.disabled) return;
      const targetSlug = slug;
      const mode = skipBtn.dataset.mode === 'approve' ? 'approve' : 'render';
      skipBtn.disabled = true;
      if (statusEl) {
        statusEl.textContent = mode === 'approve'
          ? 'Утверждаем финал без обложки…'
          : 'Запускаем сборку версий без превью…';
      }
      try {
        const body = mode === 'approve'
          ? { action: 'skip_cover', approveFinal: true }
          : { action: 'skip_cover', render: true };
        const resp = await fetch('/api/cover/' + encodeURIComponent(targetSlug), {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body)
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok) throw Error(data.error || 'Не удалось пропустить обложку');
        if (slug !== targetSlug) return;
        await refreshProduction();
        await selectReel(targetSlug, true);
      } catch (err) {
        if (statusEl) statusEl.textContent = err.message;
        reportClientError('Сборка версий без превью', err.message);
      } finally {
        skipBtn.disabled = false;
      }
    };
  }

  if (fileInput) {
    fileInput.onchange = () => {
      const f = fileInput.files?.[0];
      if (f) uploadCoverFile(f);
    };
  }

  if (uploadZone) {
    ['dragenter', 'dragover'].forEach(ev => {
      uploadZone.addEventListener(ev, e => {
        e.preventDefault();
        uploadZone.classList.add('is-dragover');
      });
    });
    ['dragleave', 'drop'].forEach(ev => {
      uploadZone.addEventListener(ev, e => {
        e.preventDefault();
        uploadZone.classList.remove('is-dragover');
      });
    });
    uploadZone.addEventListener('drop', e => {
      const f = e.dataTransfer?.files?.[0];
      if (f) uploadCoverFile(f);
    });
  }
}

function initTelegramSender() {
  const sendBtn = el('sendTgBtn');
  const sendText = el('sendTgBtnText');
  const modal = el('telegramModal');
  const closeBtn = el('closeTgModalBtn');
  const titleEl = el('tgModalTitle');
  const subtitleEl = el('tgModalSubtitle');
  const bodyEl = el('tgModalBodyText');
  const iconWrap = el('tgModalIconWrap');
  const iconSuccess = el('tgModalIconSuccess');
  const iconError = el('tgModalIconError');

  if (!sendBtn || !modal) return;

  function closeModal() {
    modal.hidden = true;
  }

  if (closeBtn) closeBtn.onclick = closeModal;
  modal.onclick = (e) => {
    if (e.target === modal) closeModal();
  };

  sendBtn.onclick = async () => {
    if (!slug || sendBtn.disabled) return;
    const releaseSlug = slug;
    const releaseTitle = map?.title || releaseSlug.replaceAll('-', ' ');
    sendBtn.disabled = true;
    const originalText = sendText ? sendText.textContent : 'Отправить в Telegram';
    if (sendText) sendText.textContent = 'Отправка...';

    try {
      const resp = await fetch('/api/telegram-send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ slug: releaseSlug })
      });
      const data = await resp.json().catch(() => ({}));

      if (resp.ok && data.ok) {
        if (titleEl) titleEl.textContent = 'Отправлено в Telegram';
        if (subtitleEl) subtitleEl.textContent = releaseTitle;
        if (bodyEl) bodyEl.textContent = data.message || 'Все версии ролика (Instagram, TikTok, Shorts), обложка и тексты успешно опубликованы в Telegram.';
        if (iconWrap) iconWrap.className = 'modal-status-icon success';
        if (iconSuccess) iconSuccess.hidden = false;
        if (iconError) iconError.hidden = true;
        if (closeBtn) closeBtn.className = 'btn-confirm-tg accent';
      } else {
        const isNotConnected = data.code === 'telegram_not_configured' || data.error?.includes('не привязан');
        if (titleEl) titleEl.textContent = isNotConnected ? 'Telegram не привязан' : 'Ошибка отправки';
        if (subtitleEl) subtitleEl.textContent = releaseTitle;
        if (bodyEl) bodyEl.textContent = data.error || 'Сервер не подтвердил отправку в Telegram.';
        if (iconWrap) iconWrap.className = 'modal-status-icon error';
        if (iconSuccess) iconSuccess.hidden = true;
        if (iconError) iconError.hidden = false;
        if (closeBtn) closeBtn.className = 'btn-confirm-tg';
      }
      modal.hidden = false;
      closeBtn?.focus();
    } catch (err) {
      if (titleEl) titleEl.textContent = 'Ошибка сети';
      if (subtitleEl) subtitleEl.textContent = releaseTitle;
      if (bodyEl) bodyEl.textContent = 'Не удалось связаться с сервером: ' + (err.message || String(err));
      if (iconWrap) iconWrap.className = 'modal-status-icon error';
      if (iconSuccess) iconSuccess.hidden = true;
      if (iconError) iconError.hidden = false;
      if (closeBtn) closeBtn.className = 'btn-confirm-tg';
      modal.hidden = false;
      closeBtn?.focus();
    } finally {
      sendBtn.disabled = false;
      if (sendText) sendText.textContent = originalText;
    }
  };
}

function switchPlatform(plat) {
  if (!slug || !id || !el('productionOverlay').hidden) return;
  if (!availablePlatforms[plat]) return;
  if (currentPlatform === plat && movie.src.includes('/result/' + plat + '/')) return;

  currentPlatform = plat;

  const switcher = el('platformSwitcher');
  if (switcher) {
    switcher.querySelectorAll('.platform-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.platform === currentPlatform);
    });
  }

  if (live) {
    live = false;
    version = attemptedRevision = undefined;
    showPlayerStatus('');
    el('releaseFrame').hidden = el('liveControls').hidden = true;
    el('movie').hidden = el('exportControls').hidden = false;
  }

  const isCoverActive = el('coverOverlay') && !el('coverOverlay').hidden;
  if (isCoverActive) hideCover();

  resumeTime = isCoverActive ? 0 : movie.currentTime;
  resumePlaying = isCoverActive ? false : !movie.paused;

  const endpoint = currentPlatform;
  const reel = allReels.find(row => row.slug === slug);
  const rev = reel?.media?.[plat] || (plat === 'other' ? (reel?.media?.youtube || reel?.media?.tiktok) : '');
  movie.src = '/result/' + endpoint + '/' + id + '?v=' + (rev || Date.now());
  hideHoverOverlay();
  if (canAnnotate()) prepareHitStage(slug, rev || map?.revision || '1', currentPlatform);
}

function renderReleasePipeline(release, curData) {
  const bar = el('releasePipeline');
  if (!bar) return;
  const s = String(release?.step || curData?.step || '').toLowerCase();
  const isFinal = Boolean(release?.isFinal || isReelDone(curData));
  let stage = 3;
  if (s === 'voice' || s === 'approve-voice') stage = 1;
  else if (s === 'plan' || s === 'materials' || s === 'gifs' || s === 'import-gifs') stage = 2;
  else if (s === 'draft' || s === 'approve-draft') stage = 3;
  else if (isFinal || s === 'review' || s === 'approve-final' || s === 'platforms' || s === 'final' || s === 'delivered' || s === 'done') stage = 4;

  bar.hidden = false;
  bar.querySelectorAll('.rp-step').forEach(node => {
    const n = Number(node.dataset.rp || 0);
    node.classList.toggle('is-done', isFinal || n < stage);
    node.classList.toggle('is-current', !isFinal && n === stage);
  });
}

async function selectReel(newSlug, refresh = false, snapshot) {
  if (!newSlug) return;
  const request = ++reelSelection;
  if (!refresh) {
    if (slug) flushCardAutoSave();
    coverPromptExpanded = null;
    shownCoverRevision = '';
    clearTimeout(cardAutoSaveTimer);
    cardAutoSaveTimer = null;
    uiCardPatches.clear();
    serverHasPendingCardEdits = false;
    if (el('quickRenderBar')) el('quickRenderBar').hidden = true;
    stopCanvasEyedropper();
    pic.classList.remove('can-annotate', 'has-hover-target', 'is-card-live-preview');
    hideHoverOverlay();
    resetHitStage();
    if (pending) closeNote({ flush: false });
    start = null;
    resumeTime = null;
    resumePlaying = false;
    player.reset();
    movie.pause();
    movie.removeAttribute('src');
    movie.load();
    live = loading = false;
    version = attemptedRevision = mediaSnapshot = undefined;
    el('releaseFrame').hidden = el('liveControls').hidden = true;
    el('movie').hidden = el('exportControls').hidden = false;
    showPlayerStatus('');
    hideCover();
  }
  slug = newSlug;
  id = encodeURIComponent(slug);
  const curData = allReels.find(r => r.slug === slug);
  if (!refresh) {
    currentPlatform = curData?.primaryPlatform || 'instagram';
  }
  const nextSnapshot = snapshot ?? JSON.stringify([
    curData?.media,
    curData?.step,
    isReelDone(curData),
    Boolean(curData?.skipCover),
    Boolean(curData?.needsCover),
    curData?.activity?.status || '',
    curData?.activity?.action || '',
    curData?.job?.error || '',
    curData?.job?.errorDetail?.id || ''
  ]);
  if (!refresh) {
    map = null;
    el('platformSwitcher').hidden = true;
    syncSpeakerCropBar(curData);
    el('finalActionsBox').hidden = true;
    el('status').textContent = '';
    const hasCurMedia = Boolean(curData?.media?.instagram || curData?.media?.other);
    el('releaseInfoBox').hidden = el('notesContainer').hidden = el('sidebarBottom').hidden = !hasCurMedia;
    el('clock').textContent = el('duration').textContent = '0:00';
    el('seek').value = el('seek').max = 0;
    lockControls(true);

    document.querySelector('.review-workspace').classList.remove('no-reel');
    if (curData) {
      const expectedTab = isReelDone(curData) ? 'done' : 'active';
      if (currentSidebarTab !== expectedTab) {
        currentSidebarTab = expectedTab;
        sessionStorage.setItem('flow-review-sidebar-tab', expectedTab);
        renderSidebar();
      }
    }

    // Подсвечиваем активный элемент в сайдбаре
    document.querySelectorAll('.reel-item-card').forEach(card => {
      card.classList.toggle('active', card.dataset.slug === slug);
    });

    // Обновляем адресную строку без перезагрузки страницы
    const hash = new URLSearchParams(location.search).get('reel') === slug ? location.hash : '';
    const targetUrl = `/review.html?reel=${id}&tab=${encodeURIComponent(currentSidebarTab)}${hash}`;
    if (location.pathname + location.search + location.hash !== targetUrl) {
      history.pushState({ slug }, '', targetUrl);
    }

    el('releaseName').textContent = curData?.title || slug.replaceAll('-', ' ');
    el('approvalStatus').textContent = '';

    // Загружаем заметки
    key = 'flow-review/' + slug + '/notes';
    try {
      notes = JSON.parse(localStorage.getItem(key)) || [];
    } catch {
      notes = [];
    }
    renderNotes();

    pause();
    showMark(null);
    updateProductionOverlay(curData);
  }

  try {
    const result = await fetch('/api/review/' + id, { cache: 'no-store' });
    if (request !== reelSelection || slug !== newSlug) return;
    if (!result.ok) {
      if (!refresh) showPlayerStatus('Данные выпуска обновляются.');
      return;
    }

    const release = await result.json();
    if (request !== reelSelection || slug !== newSlug || (refresh && (pending || start))) return;
    mediaSnapshot = nextSnapshot;
    if (release.title) el('releaseName').textContent = release.title;
    syncSpeakerCropBar(release, curData);

    if (release.notReady || !release.hasVideo) {
      map = release;
      if (release.previewVersion) await refreshReview(release.previewVersion);
      return;
    }
    const previousMap = map;
    const keepLive = live && curData?.liveRevision && movie.src.endsWith('?v=' + release.revision);
    if (!keepLive) {
      if (live || loading) {
        resumeTime = frame() / (map?.fps || 30);
        player.reset();
        live = loading = false;
        version = attemptedRevision = undefined;
        el('releaseFrame').hidden = el('liveControls').hidden = true;
        el('movie').hidden = el('exportControls').hidden = false;
      }
      map = release;
      if (curData?.activity?.status !== 'error') showPlayerStatus('');
    }

    const primaryPlat = release.primaryPlatform || curData?.primaryPlatform || 'instagram';
    availablePlatforms = {
      instagram: !!release.platforms?.instagram,
      other: !!(release.platforms?.other || release.platforms?.youtube || release.platforms?.tiktok),
      clean: !!release.platforms?.clean,
    };

    if (!availablePlatforms[currentPlatform]) {
      currentPlatform = availablePlatforms[primaryPlat]
        ? primaryPlat
        : (availablePlatforms.instagram ? 'instagram' : (availablePlatforms.other ? 'other' : (availablePlatforms.clean ? 'clean' : primaryPlat)));
    }

    const switcher = el('platformSwitcher');
    if (switcher) {
      const availCount = Object.values(availablePlatforms).filter(Boolean).length;
      const hasVersions = !!(release.hasVersions || availCount >= 2);
      switcher.hidden = !hasVersions;

      const btns = switcher.querySelectorAll('.platform-btn');
      btns.forEach(btn => {
        const plat = btn.dataset.platform;
        btn.classList.toggle('active', plat === currentPlatform);
        const isAvail = !!availablePlatforms[plat];
        btn.hidden = plat === 'clean' && !isAvail;
        btn.disabled = !isAvail;
        btn.title = isAvail
          ? (plat === 'other'
            ? 'Универсальная версия для YouTube Shorts и TikTok'
            : plat === 'clean'
              ? 'Чистая версия без призыва к действию (без CTA)'
              : 'Версия для Instagram')
          : 'Версия ещё не собрана';
        btn.onclick = () => switchPlatform(plat);
      });
    }

    renderReleasePipeline(release, curData);

    const approvalBox = el('reviewApprovalBox');
    const draft = el('approveDraft');
    const finalBtn = el('approveFinal');
    const single = el('approveSingle');
    const restoreCoverBtn = el('restoreCoverBtn');
    const approvalHint = el('approvalHint');
    const approvalStatus = el('approvalStatus');
    const needsCover = Boolean(release.needsCover ?? !release.singleVersion);
    const skipCover = Boolean(release.skipCover);
    draft.hidden = release.step !== 'approve-draft';
    draft.textContent = release.calibrationPreview ? 'Согласовать оформление' : 'Утвердить';
    if (finalBtn) {
      finalBtn.hidden = release.step !== 'approve-final';
      finalBtn.textContent = needsCover ? 'Утвердить финал и обложку' : 'Утвердить финал';
    }
    single.hidden = release.calibration || !release.approved?.draft || release.approved?.final || release.step === 'approve-final' || Boolean(release.singleVersion);
    if (restoreCoverBtn) {
      restoreCoverBtn.hidden = !(skipCover && release.approved?.draft && !release.approved?.final && !release.hasCover && release.step === 'approve-final');
    }
    if (approvalHint) {
      approvalHint.hidden = true;
    }
    const syncApprovalVisibility = () => {
      if (!approvalBox) return;
      approvalBox.hidden = draft.hidden && (!finalBtn || finalBtn.hidden) && single.hidden && (!restoreCoverBtn || restoreCoverBtn.hidden) && !approvalStatus?.textContent.trim();
    };
    syncApprovalVisibility();
    serverHasPendingCardEdits = Boolean(
      curData?.hasPendingCardEdits
      || release.hasPendingCardEdits
      || (release.step === 'draft' && (release.hasVideo || curData?.media?.instagram || curData?.media?.other))
    );
    syncQuickRenderBar(curData || release);
    const approve = async (button, gate, singleVersion = false) => {
      const target = id;
      const targetSlug = slug;
      const status = el('approvalStatus');
      button.disabled = true;
      status.textContent = '';
      syncApprovalVisibility();
      try {
        if (!(await flushCardAutoSave())) throw Error('Не удалось сохранить правки. Попробуйте ещё раз.');
        if (slug !== targetSlug) return;
        if (serverHasPendingCardEdits) {
          throw Error('Нажмите «Применить правки», дождитесь пересборки и проверьте видео перед утверждением.');
        }
        const response = await fetch('/api/approve/' + target, {
          method: 'POST', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({gate, singleVersion}),
        });
        const data = await response.json();
        if (!response.ok) throw Error(data.error || 'Не удалось согласовать выпуск');
        if (id !== target) return;
        status.textContent = '';
        syncApprovalVisibility();
        await refreshProduction();
        await selectReel(newSlug, true);
      } catch (error) {
        if (id === target) {
          status.textContent = error.message;
          syncApprovalVisibility();
        }
      } finally {
        button.disabled = false;
      }
    };
    draft.onclick = () => approve(draft, 'draft');
    if (finalBtn) finalBtn.onclick = () => approve(finalBtn, 'final');
    single.onclick = () => approve(single, 'final', true);
    if (restoreCoverBtn) {
      restoreCoverBtn.onclick = async () => {
        const target = id;
        const status = el('approvalStatus');
        restoreCoverBtn.disabled = true;
        if (status) status.textContent = '';
        try {
          const response = await fetch('/api/cover/' + target, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ action: 'restore_cover' }),
          });
          const data = await response.json().catch(() => ({}));
          if (!response.ok) throw Error(data.error || 'Не удалось вернуть этап обложки');
          if (id !== target) return;
          await refreshProduction();
          await selectReel(newSlug, true);
        } catch (error) {
          if (id === target && status) {
            status.textContent = error.message;
            syncApprovalVisibility();
          }
        } finally {
          restoreCoverBtn.disabled = false;
        }
      };
    }

    renderCoverWorkflow(release, curData);

    const isFinal = Boolean(release.isFinal || isReelDone(curData));
    pic.classList.toggle('can-annotate', !isFinal);

    // Скрытие / показ блока правок и блока готового комплекта
    const releaseInfoBox = el('releaseInfoBox');
    const noteForm = el('note');
    const notesContainer = el('notesContainer');
    const sidebarBottom = el('sidebarBottom');
    const finalActionsBox = el('finalActionsBox');

    const showCoverPreview = Boolean(release.hasCover && (isFinal || release.step === 'approve-final'));
    const coverRev = String(curData?.media?.cover || release.revision || '');
    if (showCoverPreview && (!previousMap?.hasCover || !refresh || coverRev !== shownCoverRevision)) {
      shownCoverRevision = coverRev;
      showCover('/result/cover/' + id + '?v=' + coverRev);
    } else if (!showCoverPreview) {
      shownCoverRevision = '';
      hideCover();
    }

    if (isFinal) {
      if (releaseInfoBox) releaseInfoBox.hidden = true;
      if (noteForm) noteForm.hidden = true;
      if (notesContainer) notesContainer.hidden = true;
      if (sidebarBottom) sidebarBottom.hidden = true;

      if (finalActionsBox) {
        finalActionsBox.hidden = false;
        const dlBtn = el('downloadArchiveBtn');
        if (dlBtn) dlBtn.href = '/result/archive/' + id;
        const allowedMeta = Array.isArray(release.metaPlatforms)
          ? release.metaPlatforms
          : (release.singleVersion ? ['instagram'] : ['instagram', 'tiktok', 'youtube']);
        const filteredMeta = {};
        for (const k of allowedMeta) {
          if (release.publishMeta?.[k]) filteredMeta[k] = release.publishMeta[k];
        }
        if (release.publishMeta?.extra && allowedMeta.some(k => k !== 'instagram')) {
          filteredMeta.extra = release.publishMeta.extra;
        }
        renderPublishMeta(filteredMeta);
        initDescriptionsToggle();
      }
    } else {
      const isCoverStage = Boolean(release.approved?.draft && !release.calibration && ['cover', 'platforms', 'approve-final'].includes(release.step));
      if (finalActionsBox) finalActionsBox.hidden = true;
      if (releaseInfoBox) releaseInfoBox.hidden = false;
      if (notesContainer) notesContainer.hidden = isCoverStage && notes.length === 0;
      if (sidebarBottom) sidebarBottom.hidden = isCoverStage && notes.length === 0;
    }

    const mediaVersion = curData?.media?.[currentPlatform] || release.revision;
    if (!refresh) {
      restoreCardPatches(mediaVersion);
      renderNotes();
      syncQuickRenderBar(curData || release);
    }
    const source = '/result/' + currentPlatform + '/' + id + '?v=' + mediaVersion;
    if (movie.getAttribute('src') !== source) {
      if (refresh) {
        uiCardPatches.clear();
        persistCardPatches();
        serverHasPendingCardEdits = Boolean(curData?.hasPendingCardEdits);
        pic.classList.remove('is-card-live-preview');
        renderNotes();
        syncQuickRenderBar(curData || release);
      }
      if (refresh && resumeTime === null) {
        resumeTime = movie.currentTime;
        resumePlaying = !movie.paused;
      }
      movie.src = source;
    } else if (!keepLive) {
      lockControls(!el('productionOverlay').hidden || !movie.readyState);
    }
    if (!isFinal && !live) {
      prepareHitStage(newSlug, mediaVersion || release.revision, currentPlatform);
    } else if (isFinal) {
      hideHoverOverlay();
      resetHitStage();
    }
  } catch (err) {
    if (request === reelSelection) {
      const msg = String(err?.message || '');
      const isNet = err?.name === 'TypeError' || /failed to fetch|networkerror|load failed/i.test(msg);
      showPlayerStatus(isNet ? 'Сервер перезапускается, переподключаемся…' : msg);
      if (isNet && slug === newSlug) {
        setTimeout(() => {
          if (request === reelSelection && slug === newSlug && !movie.getAttribute('src')) {
            selectReel(newSlug, false);
          }
        }, 1200);
      }
    }
  }
}

async function loadWelcomeChecklist() {
  const box = el('welcomeChecklist');
  if (!box) return;
  try {
    const [tokensRes, adminRes, onboardingRes] = await Promise.all([
      fetch('/api/tokens', { cache: 'no-store' }),
      fetch('/api/admin', { cache: 'no-store' }),
      fetch('/api/onboarding', { cache: 'no-store' }),
    ]);
    const tokens = tokensRes.ok ? await tokensRes.json() : {};
    const admin = adminRes.ok ? await adminRes.json() : {};
    const onboarding = onboardingRes.ok ? await onboardingRes.json() : {};

    const setRow = (key, ok, valText, href) => {
      const row = box.querySelector(`[data-wc="${key}"]`);
      if (!row) return;
      row.classList.toggle('is-ok', Boolean(ok));
      row.classList.toggle('is-todo', !ok);
      if (href) row.href = href;
      const valEl = row.querySelector('.wc-val');
      if (valEl) valEl.textContent = valText;
    };

    const hasStyle = Boolean(onboarding.setupComplete || onboarding.styleConfigured);
    const tplLabel = tokens?.default_template === 'explainer'
      ? 'Этапы Rail'
      : (tokens?.default_template === 'tactile' ? 'Карточки Bento' : 'Настроен');
    setRow(
      'style',
      hasStyle,
      hasStyle ? tplLabel : 'Настроить стиль →',
      '/wizard.html?step=style'
    );

    const skins = admin.skins || [];
    const charOff = admin.characterEnabled === false;
    const hasChar = charOff || skins.length > 0 || Boolean(admin.portrait_url);
    const activeSkin = skins.find(s => s.id === admin.active_skin);
    const charLabel = charOff
      ? 'Отключён'
      : (activeSkin?.name || (skins.length ? `${skins.length} скин.` : (admin.portrait_url ? 'Загружен' : 'Загрузить 4 позы →')));
    setRow('character', hasChar, charLabel, hasChar ? '/admin.html#character' : '/wizard.html?step=character');

    const hasLumean = Boolean(admin.keys?.LUMEAN_API_KEY);
    const hasEleven = Boolean(admin.keys?.ELEVENLABS_API_KEY);
    const hasVoiceKey = hasLumean || hasEleven;
    const voiceLabel = hasLumean ? `Lumean · ${admin.voice || 'готов'}` : (hasEleven ? 'ElevenLabs · готов' : 'Своё аудио / ключ →');
    setRow('voice', hasVoiceKey, voiceLabel, hasVoiceKey ? '/admin.html#profile' : '/wizard.html?step=voice');

    const tg = admin.brand?.telegram_bot || admin.brand?.telegram_url || '';
    const hasCustomTg = Boolean(tg) && !String(tg).includes('your_bot');
    setRow('telegram', hasCustomTg, hasCustomTg ? String(tg) : 'Добавить ссылку →', '/admin.html#profile');

    box.hidden = false;
  } catch {
    box.querySelectorAll('.wc-val').forEach(node => { node.textContent = 'Открыть настройки →'; });
  }
}

/* --------------------------------------------------------------------------
   Модальное окно ошибок и копируемый лог для агента
   -------------------------------------------------------------------------- */
function persistSeenErrors() {
  try {
    sessionStorage.setItem('flow-review-seen-errors', JSON.stringify(Array.from(seenErrorIds).slice(-60)));
  } catch {}
}

function getReelErrorDetail(reel) {
  if (!reel) return null;
  const jobErr = reel.job?.status === 'error';
  const actErr = reel.activity?.status === 'error';
  if (!jobErr && !actErr) return null;
  if (reel.job?.errorDetail && typeof reel.job.errorDetail === 'object') {
    return reel.job.errorDetail;
  }
  const summary = reel.job?.error || reel.activity?.error || 'Этап завершился с ошибкой.';
  const action = reel.job?.action || reel.activity?.action || 'unknown';
  const idStr = `${reel.slug}:${action}:${summary.slice(0, 40)}`;
  return {
    id: idStr,
    slug: reel.slug,
    action,
    stageLabel: action,
    command: `./reel ${action} ${reel.slug}`,
    exitCode: 1,
    summary,
    log: summary,
    agentPrompt:
      `Ошибка в Flow Reels на этапе «${action}».\n` +
      `Выпуск: ${reel.slug}\n\n` +
      `Лог ошибки:\n\`\`\`\n${summary}\n\`\`\`\n\n` +
      `Разберись в причине сбоя и исправь его.`,
  };
}

function reportClientError(stageLabel, message, extraLog = '') {
  const detail = {
    id: `client:${Date.now()}`,
    slug: slug || 'studio',
    action: '',
    stageLabel,
    command: 'UI request',
    exitCode: null,
    summary: message || 'Неизвестная ошибка интерфейса',
    log: extraLog || message || 'Неизвестная ошибка интерфейса',
    agentPrompt:
      `Ошибка в интерфейсе Flow Reels (${stageLabel}).\n` +
      `Выпуск: ${slug || 'не выбран'}\n\n` +
      `Детали:\n\`\`\`\n${extraLog || message}\n\`\`\`\n\n` +
      `Разберись в причине сбоя и исправь его.`,
  };
  openErrorModal(detail);
}

function openErrorModal(detail) {
  if (!detail) return;
  activeErrorDetail = detail;
  const modal = el('errorModal');
  if (!modal) return;
  if (el('errorModalTitle')) {
    el('errorModalTitle').textContent = 'Ошибка: ' + (detail.stageLabel || detail.action || 'Сборка');
  }
  if (el('errorModalSubtitle')) {
    const parts = [detail.slug || slug, detail.timestamp].filter(Boolean);
    el('errorModalSubtitle').textContent = parts.join(' · ');
  }
  if (el('errorModalSummary')) {
    el('errorModalSummary').textContent = detail.summary || 'Этап завершился с ошибкой.';
  }
  if (el('errorModalCmd')) {
    el('errorModalCmd').textContent = detail.command || '';
  }
  if (el('errorModalLog')) {
    el('errorModalLog').textContent = detail.log || detail.summary || '';
  }
  const retryBtn = el('retryErrorModalBtn');
  if (retryBtn) {
    retryBtn.hidden = !detail.action || !slug;
    retryBtn.disabled = false;
  }
  modal.hidden = false;
  el('copyErrorLogBtn')?.focus();
}

function syncStageErrorUI(reel) {
  const banner = el('stageErrorBanner');
  if (!banner) return;
  const detail = getReelErrorDetail(reel);
  if (!detail || reel?.slug !== slug) {
    banner.hidden = true;
    return;
  }
  activeErrorDetail = detail;
  banner.hidden = false;
  if (el('stageErrorTitle')) {
    el('stageErrorTitle').textContent = 'Ошибка: ' + (detail.stageLabel || detail.action || 'Этап');
  }
  if (el('stageErrorSummary')) {
    el('stageErrorSummary').textContent = detail.summary || 'Этап завершился с ошибкой.';
  }
  if (el('bannerRetryErrBtn')) {
    el('bannerRetryErrBtn').hidden = !detail.action;
  }
  if (detail.id && !seenErrorIds.has(detail.id)) {
    seenErrorIds.add(detail.id);
    persistSeenErrors();
    openErrorModal(detail);
  }
}

async function retryFailedStage(btn) {
  if (!slug || !activeErrorDetail?.action) return;
  if (btn) btn.disabled = true;
  try {
    const resp = await fetch('/api/retry/' + encodeURIComponent(slug), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: activeErrorDetail.action }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok) throw Error(data.error || 'Не удалось повторить этап');
    if (el('errorModal')) el('errorModal').hidden = true;
    if (el('stageErrorBanner')) el('stageErrorBanner').hidden = true;
    await refreshProduction();
  } catch (err) {
    reportClientError('Повтор этапа', err.message);
  } finally {
    if (btn) btn.disabled = false;
  }
}

function initErrorModal() {
  const modal = el('errorModal');
  const closeBtn = el('closeErrorModalBtn');
  const copyBtn = el('copyErrorLogBtn');
  const retryBtn = el('retryErrorModalBtn');

  if (closeBtn && modal) closeBtn.onclick = () => { modal.hidden = true; };
  if (modal) {
    modal.onclick = e => { if (e.target === modal) modal.hidden = true; };
  }
  if (copyBtn) {
    copyBtn.onclick = () => {
      if (!activeErrorDetail) return;
      copyToClipboard(activeErrorDetail.agentPrompt || activeErrorDetail.log || activeErrorDetail.summary, copyBtn);
    };
  }
  if (retryBtn) {
    retryBtn.onclick = () => retryFailedStage(retryBtn);
  }
  if (el('bannerOpenErrBtn')) {
    el('bannerOpenErrBtn').onclick = () => openErrorModal(activeErrorDetail);
  }
  if (el('bannerCopyErrBtn')) {
    el('bannerCopyErrBtn').onclick = () => {
      if (!activeErrorDetail) return;
      copyToClipboard(activeErrorDetail.agentPrompt || activeErrorDetail.log || activeErrorDetail.summary, el('bannerCopyErrBtn'));
    };
  }
  if (el('bannerRetryErrBtn')) {
    el('bannerRetryErrBtn').onclick = () => retryFailedStage(el('bannerRetryErrBtn'));
  }
}

/* --------------------------------------------------------------------------
   Прямой редактор карточек (зум GIF, заливка + пипетка, текст) + быстрый рендер
   -------------------------------------------------------------------------- */
function normalizeHexColor(raw) {
  const s = String(raw || '').trim();
  if (/^#[0-9a-fA-F]{6}$/.test(s)) return s.toUpperCase();
  if (/^#[0-9a-fA-F]{3}$/.test(s)) {
    return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toUpperCase();
  }
  return '';
}

function contrastInkForHex(hex) {
  const clean = normalizeHexColor(hex);
  if (!clean) return '#111111';
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return lum > 0.58 ? '#111111' : '#FFFFFF';
}

function resolveNamedColorToHex(val) {
  const s = String(val || '').trim();
  const h = normalizeHexColor(s);
  if (h) return h;
  const low = s.toLowerCase();
  if (low === 'white' || low === 'paper') return '#FFFFFF';
  if (low === 'dark' || low === 'black') return '#18181B';
  if (low === 'red' || low === 'alert' || low === 'accent') return '#FD3820';
  if (low === 'yellow') return '#FFE600';
  return '';
}

function findLiveCardNode(sIdx, cIdx) {
  const ctx = getInspectContext();
  if (!ctx?.doc) return null;
  const doc = ctx.doc;
  const renderedFrame = ctx.isLive ? frame() : hitLastSyncFrame;
  if (sIdx !== activeScreenIndex(renderedFrame)) return null;
  const isRail = map?.format === 'explainer';

  if (isRail) {
    let wrap = doc.querySelector(`[data-card-idx="${cIdx}"]`);
    if (!wrap) {
      const all = Array.from(doc.querySelectorAll('[data-wiz-target="card"], [data-wiz-target="card-accent"]'));
      wrap = all[cIdx] || null;
    }
    if (!wrap) return null;
    const inner = wrap.querySelector(':scope > div > div:last-child') || wrap.firstElementChild || wrap;
    const mediaEl = inner.querySelector('img, video');
    const titleEl = inner.querySelector('[data-wiz-target="card-title"]');
    const kpiEl = inner.querySelector('[data-wiz-target="card-kpi"]');
    const badgeEl = inner.querySelector('[data-wiz-target="badge"]');
    return { isRail: true, wrap, surface: inner, mediaEl, titleEl, kpiEl, badgeEl };
  }

  let cardEl = doc.querySelector(`.scene:not([style*="display: none"]) [data-scene-idx="${sIdx}"][data-card-idx="${cIdx}"]`);
  if (!cardEl) {
    const activeScene = Array.from(doc.querySelectorAll('.scene')).find(n => n.style.display !== 'none');
    if (activeScene) {
      const cards = Array.from(activeScene.querySelectorAll('.card:not([data-wiz-target="cta-card"]):not([data-wiz-target="cta-done"])'));
      cardEl = cards[cIdx] || null;
    }
  }
  if (!cardEl) return null;
  const mediaEl = cardEl.querySelector('img, video');
  const titleEl = cardEl.querySelector('.card-text');
  const kpiEl = cardEl.querySelector('.card-kpi');
  const badgeEl = cardEl.querySelector('.card-badge');
  return { isRail: false, wrap: cardEl, surface: cardEl, mediaEl, titleEl, kpiEl, badgeEl };
}

function captureDomSnapshot(nodes) {
  if (!nodes) return null;
  return {
    surfaceBg: nodes.surface.style.backgroundColor,
    surfaceColor: nodes.surface.style.color,
    surfacePadding: nodes.surface.style.padding,
    surfaceOverflow: nodes.surface.style.overflow,
    mediaFit: nodes.mediaEl ? nodes.mediaEl.style.objectFit : '',
    mediaTransform: nodes.mediaEl ? nodes.mediaEl.style.transform : '',
    mediaOrigin: nodes.mediaEl ? nodes.mediaEl.style.transformOrigin : '',
    mediaRadius: nodes.mediaEl ? nodes.mediaEl.style.borderRadius : '',
    titleHtml: nodes.titleEl ? nodes.titleEl.innerHTML : null,
    titleText: nodes.titleEl ? nodes.titleEl.textContent : null,
    titleFontSize: nodes.titleEl ? nodes.titleEl.style.fontSize : '',
    titleFontPx: nodes.titleEl ? parseFloat(getComputedStyle(nodes.titleEl).fontSize || '48') : 48,
    kpiText: nodes.kpiEl ? nodes.kpiEl.textContent : null,
    kpiDisplay: nodes.kpiEl ? nodes.kpiEl.style.display : '',
    badgeText: nodes.badgeEl ? nodes.badgeEl.textContent : null,
    badgeHtml: nodes.badgeEl ? nodes.badgeEl.innerHTML : null,
    badgeCssText: nodes.badgeEl ? nodes.badgeEl.style.cssText : '',
    badgeDisplay: nodes.badgeEl ? nodes.badgeEl.style.display : '',
    badgeHadSvg: Boolean(nodes.badgeEl && nodes.badgeEl.querySelector('svg, img')),
  };
}

function getOrCaptureBaseSnapshot(nodes) {
  if (!nodes?.surface) return null;
  let snap = domBaseSnapshots.get(nodes.surface);
  if (!snap) {
    snap = captureDomSnapshot(nodes);
    if (snap) domBaseSnapshots.set(nodes.surface, snap);
  }
  return snap;
}

function cardPatchKey(sIdx, cIdx) {
  return `card:${sIdx}:${cIdx}`;
}

function elementPatchKey(kind, sIdx, extraIdx = 0) {
  if (kind === 'card') return `card:${sIdx}:${extraIdx}`;
  if (kind === 'overlay') return `overlay:${sIdx}:${extraIdx}`;
  return `${kind}:${sIdx}`;
}

function makeDraftFromCard(card) {
  return {
    text: card.text || '',
    kpi: card.kpi || '',
    num: card.num !== undefined ? String(card.num) : '',
    badge: card.badge || '',
    icon: card.icon || '',
    icon_svg: card.icon_svg || '',
    icon_is_brand: Boolean(card.icon_is_brand),
    card_bg: card.card_bg || '',
    edge_bg: card.edge_bg || '',
    card_ink: card.card_ink || '',
    fit: card.fit || (card.type === 'video' ? 'cover' : 'contain'),
    media_zoom: Number(card.media_zoom || 1),
    media_x: Number(card.media_x || 0),
    media_y: Number(card.media_y || 0),
    text_scale: Number(card.text_scale || 1),
  };
}

function draftsEqual(a, b, isMedia, kind = 'card') {
  if (!a || !b) return true;
  if (kind === 'lettering') return (a.text || '') === (b.text || '');
  if (kind === 'label') return (a.label || '') === (b.label || '');
  if (kind === 'overlay') return (a.text || '') === (b.text || '') && Boolean(a.hidden) === Boolean(b.hidden);
  if ((a.card_bg || '') !== (b.card_bg || '')) return false;
  if (isMedia) {
    return (a.fit || 'contain') === (b.fit || 'contain')
      && Math.abs(Number(a.media_zoom || 1) - Number(b.media_zoom || 1)) < 0.002
      && Math.abs(Number(a.media_x || 0) - Number(b.media_x || 0)) < 0.1
      && Math.abs(Number(a.media_y || 0) - Number(b.media_y || 0)) < 0.1
      && (a.badge || '') === (b.badge || '');
  }
  return (a.text || '') === (b.text || '')
    && (a.kpi || '') === (b.kpi || '')
    && String(a.num ?? '') === String(b.num ?? '')
    && (a.icon || '') === (b.icon || '')
    && Math.abs(Number(a.text_scale || 1) - Number(b.text_scale || 1)) < 0.005
    && (a.card_ink || '') === (b.card_ink || '');
}

function setSavePill(state) {
  const pill = el('ceSavePill');
  if (!pill) return;
  if (!state) {
    pill.hidden = true;
    pill.textContent = '';
    pill.classList.remove('is-saving', 'is-saved');
    return;
  }
  pill.hidden = false;
  pill.classList.toggle('is-saving', state === 'saving');
  pill.classList.toggle('is-saved', state === 'saved');
  pill.textContent = state === 'saving' ? 'Сохранение…' : 'Сохранено';
}

function sceneHasUiPatch(sIdx) {
  if (!uiCardPatches.size) return false;
  const isRail = map?.format === 'explainer';
  for (const entry of uiCardPatches.values()) {
    if (entry.screenIndex === sIdx || (isRail && entry.kind === 'label')) {
      return true;
    }
  }
  return false;
}

function stopLiveEditPlayLoop() {
  if (liveEditRafId) {
    cancelAnimationFrame(liveEditRafId);
    liveEditRafId = 0;
  }
}

function startLiveEditPlayLoop() {
  stopLiveEditPlayLoop();
  if (live || !uiCardPatches.size || movie.paused) return;
  const step = () => {
    liveEditRafId = 0;
    if (live || movie.paused || !uiCardPatches.size) {
      updateLiveOverlayVisibility();
      return;
    }
    const f = frame();
    const sIdx = activeScreenIndex(f);
    if (hitFrameReady && !canvasEyedropperActive && sceneHasUiPatch(sIdx)) {
      syncHitFrame(f, false);
    } else {
      pic.classList.remove('is-card-live-preview');
    }
    liveEditRafId = requestAnimationFrame(step);
  };
  liveEditRafId = requestAnimationFrame(step);
}

function updateLiveOverlayVisibility(targetFrame) {
  const hf = el('hitFrame');
  if (live || !hitFrameReady || canvasEyedropperActive) {
    pic.classList.remove('is-card-live-preview');
    return;
  }
  const f = targetFrame ?? frame();
  const regions = [];
  for (const key of uiCardPatches.keys()) {
    const geometry = previewPatchBoxes.get(key);
    if (geometry?.frame !== f) continue;
    for (const box of [geometry.before, geometry.after]) {
      if (!box) continue;
      const left = Math.max(0, Math.floor(box.left) - 2);
      const top = Math.max(0, Math.floor(box.top) - 2);
      const right = Math.min(1080, Math.ceil(box.right) + 2);
      const bottom = Math.min(1920, Math.ceil(box.bottom) + 2);
      if (right > left && bottom > top) regions.push(`M ${left} ${top} H ${right} V ${bottom} H ${left} Z`);
    }
  }
  hf.style.clipPath = regions.length ? `path('${regions.join(' ')}')` : '';
  pic.classList.toggle('is-card-live-preview', Boolean(regions.length));
}

function visiblePatchRect(node) {
  if (!node || !isVisibleInPreview(node, node.ownerDocument.defaultView)) return null;
  const rect = node.getBoundingClientRect();
  return rect.width && rect.height ? rect : null;
}

function recordPreviewPatch(entry, node, before, targetFrame) {
  if (!live) {
    const kind = entry.kind || 'card';
    const key = elementPatchKey(kind, entry.screenIndex, entry.cardIndex ?? entry.overlayIndex);
    const previous = previewPatchBoxes.get(key);
    const sameFrame = previous?.node === node && previous.frame === targetFrame;
    previewPatchBoxes.set(key, {
      node, frame: targetFrame,
      before: sameFrame ? previous.before : (before || (previous?.node === node ? previous.before : null)),
      after: visiblePatchRect(node),
    });
  }
  return node;
}

function applyCardPatchToDom(entry, targetFrame) {
  const { screenIndex, cardIndex, isMedia, draft, origTextScale = 1, baseline } = entry;
  const nodes = findLiveCardNode(screenIndex, cardIndex);
  if (!nodes) return null;
  const snapshot = getOrCaptureBaseSnapshot(nodes);
  const before = visiblePatchRect(nodes.wrap);

  const bgChanged = draft.card_bg !== baseline.card_bg;
  const explicitHex = bgChanged ? resolveNamedColorToHex(draft.card_bg) : '';
  const background = bgChanged ? explicitHex : snapshot.surfaceBg;
  if (nodes.surface.style.backgroundColor !== background) nodes.surface.style.backgroundColor = background;

  if (isMedia) {
    const zoom = Number(draft.media_zoom || 1);
    const mx = Number(draft.media_x || 0);
    const my = Number(draft.media_y || 0);
    const fit = draft.fit || 'contain';
    const cropChanged = fit !== baseline.fit || zoom !== baseline.media_zoom
      || mx !== baseline.media_x || my !== baseline.media_y;
    const hasTransform = Math.abs(zoom - 1) > 0.002 || Math.abs(mx) > 0.1 || Math.abs(my) > 0.1 || fit === 'cover';
    const effZoom = Math.abs(zoom - 1) > 0.002 ? zoom : (fit === 'cover' ? 1.02 : 1);
    if (nodes.mediaEl) {
      nodes.mediaEl.style.objectFit = cropChanged ? fit : snapshot.mediaFit;
      nodes.mediaEl.style.transformOrigin = cropChanged ? 'center center' : snapshot.mediaOrigin;
      nodes.mediaEl.style.transform = cropChanged
        ? (hasTransform ? `translate(${mx.toFixed(1)}%, ${my.toFixed(1)}%) scale(${effZoom.toFixed(3)})` : '')
        : snapshot.mediaTransform;
      nodes.mediaEl.style.borderRadius = explicitHex || (cropChanged && hasTransform) ? '0px' : snapshot.mediaRadius;
    }
    nodes.surface.style.overflow = cropChanged || bgChanged ? 'hidden' : snapshot.surfaceOverflow;
    nodes.surface.style.padding = explicitHex || (cropChanged && hasTransform) ? '0px' : snapshot.surfacePadding;
    const badgeVal = String(draft.badge || '').trim();
    const existingTemp = nodes.surface.querySelector(':scope > [data-ce-temp-badge="1"]');
    if (nodes.badgeEl && !snapshot.badgeHadSvg) {
      nodes.badgeEl.textContent = badgeVal;
      nodes.badgeEl.style.display = badgeVal ? '' : 'none';
    } else if (badgeVal) {
      let b = existingTemp;
      if (!b) {
        b = nodes.surface.ownerDocument.createElement('div');
        b.className = 'bebas-bold card-badge';
        b.dataset.ceTempBadge = '1';
        Object.assign(b.style, {
          position: 'absolute',
          left: nodes.isRail ? '10px' : '16px',
          right: nodes.isRail ? '10px' : '16px',
          bottom: nodes.isRail ? '8px' : '12px',
          background: 'var(--badge-fill, #FD3820)',
          color: 'var(--badge-ink, #FFFFFF)',
          fontSize: nodes.isRail ? '22px' : '36px',
          textAlign: 'center',
          borderRadius: '12px',
          padding: '4px 12px',
        });
        nodes.surface.style.position = nodes.surface.style.position || 'relative';
        nodes.surface.appendChild(b);
      }
      b.textContent = badgeVal;
    } else if (existingTemp) {
      existingTemp.remove();
    }
  } else {
    const inkChanged = draft.card_ink !== baseline.card_ink;
    nodes.surface.style.color = explicitHex ? (draft.card_ink || contrastInkForHex(explicitHex))
      : (inkChanged ? draft.card_ink : snapshot.surfaceColor);
    if (nodes.titleEl) {
      const text = String(draft.text || '').toUpperCase();
      if (draft.text === baseline.text && snapshot.titleText?.toUpperCase() === text) {
        if (nodes.titleEl.innerHTML !== snapshot.titleHtml) nodes.titleEl.innerHTML = snapshot.titleHtml;
      } else if (nodes.titleEl.textContent !== text) {
        nodes.titleEl.textContent = text;
      }
      const nextScale = Number(draft.text_scale || 1);
      const basePx = snapshot.titleFontPx / (origTextScale || 1);
      nodes.titleEl.style.fontSize = nextScale === baseline.text_scale
        ? snapshot.titleFontSize : `${Math.max(18, Math.round(basePx * nextScale))}px`;
    }
    const kpiVal = String(draft.kpi || '').trim().toUpperCase();
    const existingKpi = nodes.surface.querySelector(':scope > [data-ce-temp-kpi="1"]');
    if (nodes.kpiEl) {
      nodes.kpiEl.textContent = kpiVal;
      nodes.kpiEl.style.display = kpiVal ? '' : 'none';
    } else if (kpiVal) {
      let k = existingKpi;
      if (!k) {
        k = nodes.surface.ownerDocument.createElement('div');
        k.className = 'bebas-bold card-kpi';
        k.dataset.ceTempKpi = '1';
        Object.assign(k.style, {
          fontSize: nodes.isRail ? '28px' : '44px',
          marginTop: '8px',
          color: 'var(--accent, #FD3820)',
          letterSpacing: '2px',
        });
        nodes.surface.appendChild(k);
      }
      k.textContent = kpiVal;
    } else if (existingKpi) {
      existingKpi.remove();
    }
    const existingTempIcon = nodes.surface.querySelector(':scope > [data-ce-temp-icon="1"]');
    const iconName = String(draft.icon || '').trim();
    const iconSvg = String(draft.icon_svg || '').trim();
    const iconChanged = iconName !== String(baseline.icon ?? '');
    if (iconName && iconSvg && (iconChanged || !snapshot.badgeHadSvg)) {
      if (nodes.badgeEl) {
        existingTempIcon?.remove();
        nodes.badgeEl.innerHTML = iconSvg;
        nodes.badgeEl.style.display = 'flex';
        nodes.badgeEl.style.alignItems = 'center';
        nodes.badgeEl.style.justifyContent = 'center';
        const boxSz = nodes.isRail ? 52 : 76;
        nodes.badgeEl.style.width = boxSz + 'px';
        nodes.badgeEl.style.height = boxSz + 'px';
        nodes.badgeEl.style.padding = draft.icon_is_brand ? '6px' : '14px';
        nodes.badgeEl.style.boxSizing = 'border-box';
        if (draft.icon_is_brand) {
          nodes.badgeEl.style.background = '#FFFFFF';
          nodes.badgeEl.style.border = '2px solid rgba(17,17,22,0.14)';
        }
      } else {
        let icEl = existingTempIcon;
        if (!icEl) {
          icEl = nodes.surface.ownerDocument.createElement('div');
          icEl.className = 'card-badge';
          icEl.dataset.ceTempIcon = '1';
          const boxSz = nodes.isRail ? 52 : 76;
          Object.assign(icEl.style, {
            width: boxSz + 'px',
            height: boxSz + 'px',
            borderRadius: 'var(--badge-radius, 16px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: nodes.isRail ? '10px' : '18px',
            boxSizing: 'border-box',
            overflow: 'hidden',
            flex: 'none',
          });
          if (nodes.titleEl && nodes.titleEl.parentElement === nodes.surface) {
            nodes.surface.insertBefore(icEl, nodes.titleEl);
          } else {
            nodes.surface.prepend(icEl);
          }
        }
        icEl.style.background = draft.icon_is_brand ? '#FFFFFF' : 'var(--accent, #FD3820)';
        icEl.style.color = '#FFFFFF';
        icEl.style.border = draft.icon_is_brand ? '2px solid rgba(17,17,22,0.14)' : 'none';
        icEl.style.padding = draft.icon_is_brand ? '6px' : '14px';
        icEl.innerHTML = iconSvg;
      }
    } else if (!iconName && snapshot.badgeHadSvg) {
      existingTempIcon?.remove();
      if (nodes.badgeEl) {
        const numVal = String(draft.num || '').trim();
        if (numVal) {
          nodes.badgeEl.style.cssText = snapshot.badgeCssText;
          nodes.badgeEl.textContent = numVal;
          nodes.badgeEl.style.display = '';
        } else {
          nodes.badgeEl.style.display = 'none';
        }
      }
    } else {
      existingTempIcon?.remove();
      if (nodes.badgeEl) {
        if (snapshot.badgeHadSvg) {
          nodes.badgeEl.style.cssText = snapshot.badgeCssText;
          if (snapshot.badgeHtml !== null) nodes.badgeEl.innerHTML = snapshot.badgeHtml;
          nodes.badgeEl.style.display = snapshot.badgeDisplay;
        } else {
          const numVal = String(draft.num || '').trim();
          nodes.badgeEl.textContent = numVal;
          nodes.badgeEl.style.display = numVal ? '' : 'none';
        }
      }
    }
  }
  recordPreviewPatch(entry, nodes.wrap, before, targetFrame);
  return nodes;
}

function escapePreviewHtml(str) {
  return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function screenIndexToRailIdx(screenIndex) {
  if (!map?.screens?.length) return -1;
  let rIdx = 0;
  for (let i = 0; i < map.screens.length; i++) {
    const s = map.screens[i];
    if (s?.cta_platform_outro || s?.id === 'cta' || s?.scene === 'Outro') continue;
    if (i === screenIndex) return rIdx;
    rIdx++;
  }
  return -1;
}

function applyElementPatchToDom(entry, targetFrame = live ? frame() : hitLastSyncFrame) {
  if (!entry) return false;
  const kind = entry.kind || 'card';
  if (kind === 'card') {
    return applyCardPatchToDom(entry, targetFrame);
  }
  const ctx = getInspectContext();
  if (!ctx?.doc) return false;
  const doc = ctx.doc;

  if (kind === 'lettering') {
    const activeScene = Array.from(doc.querySelectorAll('.scene')).find(n => n.style.display !== 'none') || doc;
    const box = activeScene.querySelector('.lettering-box') || doc.querySelector('.lettering-box');
    if (!box) return false;
    const before = visiblePatchRect(box);
    const lbl = box.querySelector('.hand-lettering');
    if (!domBaseSnapshots.has(box)) {
      domBaseSnapshots.set(box, {
        display: box.style.display,
        html: lbl ? lbl.innerHTML : null,
      });
    }
    const txt = String(entry.draft?.text || '').trim();
    if (!txt) {
      box.style.display = 'none';
    } else {
      box.style.display = '';
      if (lbl) {
        lbl.innerHTML = txt.split('\n').map(escapePreviewHtml).join('<br>');
      }
    }
    return recordPreviewPatch(entry, box, before, targetFrame);
  }

  if (kind === 'label') {
    const rawLbl = String(entry.draft?.label || '').trim();
    if (map?.format === 'explainer') {
      const rIdx = screenIndexToRailIdx(entry.screenIndex);
      if (rIdx < 0) return false;
      let pill = doc.querySelector(`[data-wiz-target="rail"][data-rail-idx="${rIdx}"]`);
      if (!pill) {
        const numStr = String(rIdx + 1).padStart(2, '0');
        pill = Array.from(doc.querySelectorAll('[data-wiz-target="rail"]')).find(
          node => node.querySelector('span')?.textContent?.trim() === numStr
        ) || null;
      }
      if (!pill) return false;
      const before = visiblePatchRect(pill);
      const cleanRailTxt = (rawLbl.split('·').pop() || rawLbl).trim().slice(0, 24);
      const textNodes = Array.from(pill.childNodes).filter(n => n.nodeType === 3);
      if (textNodes.length) {
        textNodes[textNodes.length - 1].nodeValue = cleanRailTxt;
      } else {
        pill.appendChild(doc.createTextNode(cleanRailTxt));
      }
      return recordPreviewPatch(entry, pill, before, targetFrame);
    }
    const hdr = doc.querySelector('.hdr-roll');
    if (!hdr) return false;
    const before = visiblePatchRect(hdr);
    const divs = hdr.querySelectorAll('div');
    if (divs.length) {
      divs.forEach(d => { d.textContent = rawLbl; });
    } else {
      hdr.textContent = rawLbl;
    }
    return recordPreviewPatch(entry, hdr, before, targetFrame);
  }

  if (kind === 'overlay') {
    const activeScene = Array.from(doc.querySelectorAll('.scene')).find(n => n.style.display !== 'none') || doc;
    const sc = map?.screens?.[entry.screenIndex];
    const ov = sc?.overlays?.[entry.overlayIndex];
    if (!ov) return false;
    const ovType = ov.type;
    let targetNode = null;
    if (ovType === 'stamp') {
      const list = Array.from(activeScene.querySelectorAll('[data-wiz-target="stamp"], .stamp'));
      const matching = (sc.overlays || []).map((o, i) => ({ o, i })).filter(x => x.o?.type === 'stamp');
      const k = matching.findIndex(x => x.i === entry.overlayIndex);
      targetNode = list[k >= 0 ? k : 0] || null;
    } else if (ovType === 'pill' || ovType === 'note') {
      const list = Array.from(activeScene.querySelectorAll('[data-wiz-target="pill"], .mini-pill'));
      const matching = (sc.overlays || []).map((o, i) => ({ o, i })).filter(x => x.o?.type === 'pill' || x.o?.type === 'note');
      const k = matching.findIndex(x => x.i === entry.overlayIndex);
      targetNode = list[k >= 0 ? k : 0] || null;
    } else {
      const list = Array.from(activeScene.querySelectorAll('.arrow-label'));
      const matching = (sc.overlays || []).map((o, i) => ({ o, i })).filter(x => ['arrow', 'connector', 'arrow_pointer'].includes(x.o?.type));
      const k = matching.findIndex(x => x.i === entry.overlayIndex);
      targetNode = list[k >= 0 ? k : 0] || null;
    }
    if (!targetNode) return false;
    const wrap = targetNode.closest('.arrow-overlay') || targetNode.parentElement || targetNode;
    const boxNode = entry.draft?.hidden && !['stamp', 'pill', 'note'].includes(ovType) ? wrap : targetNode;
    const before = visiblePatchRect(boxNode);
    if (!domBaseSnapshots.has(targetNode)) {
      domBaseSnapshots.set(targetNode, {
        display: targetNode.style.display,
        wrapDisplay: wrap ? wrap.style.display : '',
        text: targetNode.textContent,
      });
    }
    if (entry.draft?.hidden) {
      if (ovType === 'stamp' || ovType === 'pill' || ovType === 'note') {
        targetNode.style.display = 'none';
      } else if (wrap) {
        wrap.style.display = 'none';
      }
    } else {
      targetNode.style.display = domBaseSnapshots.get(targetNode)?.display || '';
      if (wrap && ovType !== 'stamp' && ovType !== 'pill' && ovType !== 'note') {
        wrap.style.display = domBaseSnapshots.get(targetNode)?.wrapDisplay || '';
      }
      const txt = String(entry.draft?.text || '');
      targetNode.textContent = (ovType === 'stamp' || ovType === 'pill' || ovType === 'note') ? txt.toUpperCase() : txt;
    }
    recordPreviewPatch(entry, boxNode, before, targetFrame);
    return targetNode;
  }
  return false;
}

function applyAllScenePatchesToHitFrame(targetFrame) {
  if (live || !hitFrameReady) return;
  const f = targetFrame ?? frame();
  const sIdx = activeScreenIndex(f);
  const isRail = map?.format === 'explainer';
  for (const entry of uiCardPatches.values()) {
    if (entry.screenIndex === sIdx || (isRail && entry.kind === 'label')) {
      applyElementPatchToDom(entry, f);
    }
  }
  updateLiveOverlayVisibility(f);
}

function revertCardEditorPreview() {
  const st = cardEditorState;
  if (!st) {
    updateLiveOverlayVisibility();
    return;
  }
  applyElementPatchToDom({ ...st, draft: st.baseline });
  updateLiveOverlayVisibility();
}

function applyCardLivePreview() {
  const st = cardEditorState;
  if (!st || !pending || cardEditorMode !== 'edit') return;
  const f = frame();
  if (st.screenIndex !== activeScreenIndex(f) && !(map?.format === 'explainer' && st.kind === 'label')) return;
  if (!live && hitFrameReady) {
    syncHitFrame(f);
  }
  if (st.needsSave || uiCardPatches.has(st.pKey)) {
    const target = applyElementPatchToDom(st);
    if (target && st.kind !== 'card') pending.markNode = target;
  }
  refreshEditableMark();
  updateLiveOverlayVisibility(f);
}

function refreshEditableMark() {
  const st = cardEditorState;
  if (!st || !pending || start || cardEditorMode !== 'edit') return;
  const card = st.kind === 'card' ? findLiveCardNode(st.screenIndex, st.cardIndex) : null;
  const node = card
    ? ({ 'card-title': card.titleEl, 'card-kpi': card.kpiEl, badge: card.badgeEl })[pending.kind] || card.wrap
    : pending.markNode;
  const selected = el('target').selectedOptions[0];
  const ctx = getInspectContext();
  if (!ctx || !node?.isConnected || node.ownerDocument !== ctx.doc || !selected) return;
  const box = reviewPreviewBox(visiblePatchRect(node), ctx, pending.kind === 'lettering' ? 6 : 0);
  pending.box = box;
  if (box) selected.dataset.box = JSON.stringify(box);
  else delete selected.dataset.box;
  showMark(box, selected.dataset.tag || shortLabel(selected.textContent, 26), pending.kind, { keepNoteHighlight: true });
}

function syncQuickRenderBar(reelObj) {
  const bar = el('quickRenderBar');
  const applyBtn = el('triggerQuickRenderBtn');
  const curReel = reelObj || allReels.find(r => r.slug === slug);
  const editCount = uiCardPatches.size;
  const hasPending = editCount > 0 || serverHasPendingCardEdits || unsavedCardEdits.has(slug);
  const isBusy = ['queued', 'running'].includes(curReel?.activity?.status);
  const hasVideo = Boolean(curReel?.media?.instagram || curReel?.media?.other || curReel?.hasVideo || movie.getAttribute('src'));
  const editorOpen = !form.hidden && Boolean(cardEditorState && cardEditorMode === 'edit');

  if (el('ceRevertBtn') && cardEditorState) {
    const changed = !draftsEqual(cardEditorState.draft, cardEditorState.baseline, cardEditorState.isMedia, cardEditorState.kind);
    el('ceRevertBtn').disabled = !changed;
  }
  if (!bar) return;
  if (editorOpen || !hasPending || isBusy || !hasVideo) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  if (applyBtn) {
    applyBtn.textContent = editCount > 1 ? `Применить правки (${editCount})` : 'Применить правки';
  }
}

let iconSearchTimer = null;
let cachedDefaultIcons = null;
const iconSvgCache = new Map();

async function fetchIconCatalog(query = '') {
  const q = String(query || '').trim();
  if (!q && cachedDefaultIcons) return cachedDefaultIcons;
  const resp = await fetch('/api/icons?' + new URLSearchParams({ q, limit: '48' }));
  if (!resp.ok) return [];
  const data = await resp.json().catch(() => ({}));
  const list = Array.isArray(data.icons) ? data.icons : [];
  for (const item of list) {
    if (item?.name && item?.svg) iconSvgCache.set(item.name, item);
  }
  if (!q) cachedDefaultIcons = list;
  return list;
}

function renderIconPickerGrid(items) {
  const grid = el('ceIconGrid');
  if (!grid) return;
  grid.replaceChildren();
  if (!items.length) {
    const empty = document.createElement('div');
    empty.className = 'ce-icon-empty';
    empty.textContent = 'Иконки не найдены';
    grid.appendChild(empty);
    return;
  }
  const activeName = cardEditorState?.draft?.icon || '';
  for (const item of items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ce-icon-item' + (item.isBrand ? ' is-brand' : '') + (item.name === activeName ? ' is-selected' : '');
    btn.title = item.label || item.name;
    btn.innerHTML = item.svg;
    btn.onclick = () => {
      if (!cardEditorState || cardEditorState.kind !== 'card') return;
      cardEditorState.draft.icon = item.name;
      cardEditorState.draft.icon_svg = item.svg;
      cardEditorState.draft.icon_is_brand = Boolean(item.isBrand);
      if (el('ceIconPicker')) el('ceIconPicker').hidden = true;
      if (el('ceIconToggleBtn')) el('ceIconToggleBtn').textContent = 'Выбрать';
      updateCardEditorControlsFromDraft();
      onCardDraftChanged({ delay: 120 });
    };
    grid.appendChild(btn);
  }
}

async function openIconPicker(forceOpen) {
  const picker = el('ceIconPicker');
  if (!picker) return;
  const shouldOpen = forceOpen !== undefined ? Boolean(forceOpen) : picker.hidden;
  picker.hidden = !shouldOpen;
  if (el('ceIconToggleBtn')) el('ceIconToggleBtn').textContent = shouldOpen ? 'Скрыть' : 'Выбрать';
  if (!shouldOpen) return;
  const q = el('ceIconSearch')?.value || '';
  const items = await fetchIconCatalog(q);
  renderIconPickerGrid(items);
  el('ceIconSearch')?.focus();
}

function updateIconPreviewUI(draft) {
  const preview = el('ceIconPreview');
  const nameEl = el('ceIconName');
  const clearBtn = el('ceIconClearBtn');
  const iconName = String(draft?.icon || '').trim();
  if (clearBtn) clearBtn.hidden = !iconName;
  if (nameEl) {
    nameEl.textContent = iconName
      ? iconName.replace(/^ai_icon:/, '').replace(/\.[^.]+$/, '')
      : 'Без иконки';
  }
  if (!preview) return;
  preview.classList.toggle('is-brand', Boolean(draft?.icon_is_brand));
  if (!iconName) {
    preview.innerHTML = '';
    return;
  }
  if (draft.icon_svg) {
    preview.innerHTML = draft.icon_svg;
    return;
  }
  const cached = iconSvgCache.get(iconName);
  if (cached?.svg) {
    draft.icon_svg = cached.svg;
    draft.icon_is_brand = Boolean(cached.isBrand);
    preview.classList.toggle('is-brand', Boolean(cached.isBrand));
    preview.innerHTML = cached.svg;
    return;
  }
  preview.innerHTML = '';
  fetchIconCatalog(iconName.replace(/^ai_icon:/, '').replace(/\.[^.]+$/, '')).then(list => {
    const hit = list.find(x => x.name === iconName) || list[0];
    if (hit && cardEditorState?.draft?.icon === iconName) {
      cardEditorState.draft.icon_svg = hit.svg;
      cardEditorState.draft.icon_is_brand = Boolean(hit.isBrand);
      if (cardEditorState.baseline?.icon === iconName) {
        cardEditorState.baseline.icon_svg = hit.svg;
        cardEditorState.baseline.icon_is_brand = Boolean(hit.isBrand);
      }
      preview.classList.toggle('is-brand', Boolean(hit.isBrand));
      preview.innerHTML = hit.svg;
    }
  }).catch(() => {});
}

function setCardEditorMode(mode) {
  cardEditorMode = mode === 'comment' ? 'comment' : 'edit';
  const hasCard = Boolean(cardEditorState);
  const editActive = hasCard && cardEditorMode === 'edit';
  form.classList.toggle('is-card-edit', editActive);
  if (el('ceTabEdit')) el('ceTabEdit').classList.toggle('active', editActive);
  if (el('ceTabComment')) el('ceTabComment').classList.toggle('active', !editActive);
  if (el('cardEditorPanel')) el('cardEditorPanel').hidden = !editActive;
  if (el('noteCommentFields')) el('noteCommentFields').hidden = editActive;
  if (el('targetField')) el('targetField').hidden = editActive;
  if (el('location')) el('location').hidden = editActive;
  if (el('noteHeading')) {
    el('noteHeading').textContent = editActive
      ? (cardEditorState.title || `Плашка ${(cardEditorState.cardIndex ?? 0) + 1}`)
      : 'Правка для агента';
  }
  lockControls(false);
  el('notes').inert = false;
  if (editActive) {
    applyCardLivePreview();
  } else {
    stopCanvasEyedropper();
    if (el('ceIconPicker')) el('ceIconPicker').hidden = true;
    setSavePill('');
  }
  syncQuickRenderBar();
}

function updateCardEditorControlsFromDraft() {
  const st = cardEditorState;
  if (!st) return;
  const d = st.draft;
  if (st.kind === 'lettering') {
    if (el('ceSimpleTextarea')) el('ceSimpleTextarea').value = d.text || '';
    if (el('ceSimpleRemoveBtn')) el('ceSimpleRemoveBtn').hidden = !String(d.text || '').trim();
    if (el('ceRevertBtn')) el('ceRevertBtn').disabled = draftsEqual(d, st.baseline, false, 'lettering');
    return;
  }
  if (st.kind === 'label') {
    if (el('ceSimpleInput')) el('ceSimpleInput').value = d.label || '';
    if (el('ceRevertBtn')) el('ceRevertBtn').disabled = draftsEqual(d, st.baseline, false, 'label');
    return;
  }
  if (st.kind === 'overlay') {
    if (el('ceSimpleInput')) el('ceSimpleInput').value = d.text || '';
    if (el('ceSimpleRemoveBtn')) {
      el('ceSimpleRemoveBtn').hidden = false;
      el('ceSimpleRemoveBtn').textContent = d.hidden ? 'Показать' : 'Убрать';
    }
    if (el('ceRevertBtn')) el('ceRevertBtn').disabled = draftsEqual(d, st.baseline, false, 'overlay');
    return;
  }
  if (st.isMedia) {
    const zPct = Math.round((Number(d.media_zoom || 1)) * 100);
    if (el('ceZoomRange')) el('ceZoomRange').value = String(zPct);
    if (el('ceZoomVal')) el('ceZoomVal').textContent = zPct + '%';
    const mx = Math.round(Number(d.media_x || 0));
    const my = Math.round(Number(d.media_y || 0));
    if (el('cePosX')) el('cePosX').value = String(mx);
    if (el('cePosY')) el('cePosY').value = String(my);
    if (el('cePosXVal')) el('cePosXVal').textContent = (mx > 0 ? '+' : '') + mx + '%';
    if (el('cePosYVal')) el('cePosYVal').textContent = (my > 0 ? '+' : '') + my + '%';
    const fit = d.fit || 'contain';
    el('ceFitContain')?.classList.toggle('active', fit === 'contain');
    el('ceFitCover')?.classList.toggle('active', fit === 'cover');
    if (el('ceCardBadge')) el('ceCardBadge').value = d.badge || '';
  } else {
    if (el('ceCardText')) el('ceCardText').value = d.text || '';
    if (el('ceCardKpi')) el('ceCardKpi').value = d.kpi || '';
    if (el('ceCardNum')) el('ceCardNum').value = d.num || '';
    const tsPct = Math.round((Number(d.text_scale || 1)) * 100);
    if (el('ceTextScaleRange')) el('ceTextScaleRange').value = String(tsPct);
    if (el('ceTextScaleVal')) el('ceTextScaleVal').textContent = tsPct + '%';
    updateIconPreviewUI(d);
  }

  const hex = resolveNamedColorToHex(d.card_bg || d.edge_bg || '');
  if (el('ceBgColorPicker')) el('ceBgColorPicker').value = hex || '#FFFFFF';
  if (el('ceBgHexInput')) el('ceBgHexInput').value = d.card_bg ? (resolveNamedColorToHex(d.card_bg) || d.card_bg) : '';
  document.querySelectorAll('#ceBgSwatches .ce-swatch').forEach(btn => {
    btn.classList.toggle('is-selected', Boolean(d.card_bg) && btn.dataset.hex?.toUpperCase() === (resolveNamedColorToHex(d.card_bg) || '').toUpperCase());
  });
  if (el('ceInkRow')) {
    el('ceInkRow').hidden = st.isMedia;
    el('ceInkRow').querySelectorAll('[data-ink]').forEach(btn => {
      btn.classList.toggle('active', (btn.dataset.ink || '') === (d.card_ink || ''));
    });
  }
  if (el('ceRevertBtn')) {
    el('ceRevertBtn').disabled = draftsEqual(d, st.baseline, st.isMedia, 'card');
  }
}

function syncCardEditorForTarget(targetPath) {
  stopCanvasEyedropper();
  if (el('ceIconPicker')) el('ceIconPicker').hidden = true;
  if (el('ceIconToggleBtn')) el('ceIconToggleBtn').textContent = 'Выбрать';
  if (cardEditorState) flushCardAutoSave();
  cardEditorState = null;
  if (el('ceStatus')) el('ceStatus').textContent = '';
  setSavePill('');

  const targetStr = String(targetPath || '');
  const mCard = /^screens\[(\d+)\]\.cards\[(\d+)\]/.exec(targetStr);
  const mLet = /^screens\[(\d+)\]\.lettering$/.exec(targetStr);
  const mLbl = /^screens\[(\d+)\]\.label$/.exec(targetStr);
  const mOv = /^screens\[(\d+)\]\.overlays\[(\d+)\]$/.exec(targetStr);

  const showSections = ({ media = false, text = false, badge = false, color = false, simple = false }) => {
    if (el('ceMediaSection')) el('ceMediaSection').hidden = !media;
    if (el('ceTextSection')) el('ceTextSection').hidden = !text;
    if (el('ceBadgeSection')) el('ceBadgeSection').hidden = !badge;
    if (el('ceColorSection')) el('ceColorSection').hidden = !color;
    if (el('ceSimpleSection')) el('ceSimpleSection').hidden = !simple;
  };

  if (mLet) {
    const screenIndex = Number(mLet[1]);
    const sc = map?.screens?.[screenIndex];
    if (sc && !sc.cta_platform_outro) {
      const pKey = elementPatchKey('lettering', screenIndex);
      const existingPatch = uiCardPatches.get(pKey);
      const rawLet = typeof sc.lettering === 'string' ? sc.lettering : (sc.lettering?.text || '');
      const baseline = existingPatch ? { ...existingPatch.baseline } : { text: rawLet };
      const draft = existingPatch ? { ...existingPatch.draft } : { text: rawLet };
      cardEditorState = { kind: 'lettering', screenIndex, pKey, title: 'Леттеринг', isMedia: false, baseline, draft, needsSave: false };
      if (el('cardEditorTabs')) el('cardEditorTabs').hidden = false;
      showSections({ simple: true });
      if (el('ceSimpleLabel')) el('ceSimpleLabel').textContent = 'Текст леттеринга';
      if (el('ceSimpleInputWrap')) el('ceSimpleInputWrap').hidden = true;
      if (el('ceSimpleTextareaWrap')) el('ceSimpleTextareaWrap').hidden = false;
      if (el('ceSimpleRemoveBtn')) { el('ceSimpleRemoveBtn').hidden = false; el('ceSimpleRemoveBtn').textContent = 'Убрать'; }
      updateCardEditorControlsFromDraft();
      setCardEditorMode(el('instruction')?.value?.trim() ? 'comment' : 'edit');
      if (existingPatch) setSavePill('saved');
      return;
    }
  }

  if (mLbl) {
    const screenIndex = Number(mLbl[1]);
    const sc = map?.screens?.[screenIndex];
    if (sc && !sc.cta_platform_outro) {
      const pKey = elementPatchKey('label', screenIndex);
      const existingPatch = uiCardPatches.get(pKey);
      const isRail = map?.format === 'explainer';
      const rawLabel = isRail ? String(sc.label || '').split('·').pop().trim() : String(sc.label || '');
      const baseline = existingPatch ? { ...existingPatch.baseline } : { label: rawLabel };
      const draft = existingPatch ? { ...existingPatch.draft } : { label: rawLabel };
      cardEditorState = {
        kind: 'label',
        screenIndex,
        pKey,
        title: isRail ? `Рельса · этап ${screenIndex + 1}` : 'Шапка сцены',
        isMedia: false,
        baseline,
        draft,
        needsSave: false,
      };
      if (el('cardEditorTabs')) el('cardEditorTabs').hidden = false;
      showSections({ simple: true });
      if (el('ceSimpleLabel')) el('ceSimpleLabel').textContent = isRail ? 'Текст этапа на рельсе' : 'Текст в шапке';
      if (el('ceSimpleInputWrap')) el('ceSimpleInputWrap').hidden = false;
      if (el('ceSimpleTextareaWrap')) el('ceSimpleTextareaWrap').hidden = true;
      if (el('ceSimpleInput')) el('ceSimpleInput').maxLength = isRail ? 24 : 32;
      if (el('ceSimpleRemoveBtn')) el('ceSimpleRemoveBtn').hidden = true;
      updateCardEditorControlsFromDraft();
      setCardEditorMode(el('instruction')?.value?.trim() ? 'comment' : 'edit');
      if (existingPatch) setSavePill('saved');
      return;
    }
  }

  if (mOv) {
    const screenIndex = Number(mOv[1]);
    const overlayIndex = Number(mOv[2]);
    const sc = map?.screens?.[screenIndex];
    const ov = sc?.overlays?.[overlayIndex];
    if (sc && ov && ov.type !== 'cursor_click' && !sc.cta_platform_outro) {
      const pKey = elementPatchKey('overlay', screenIndex, overlayIndex);
      const existingPatch = uiCardPatches.get(pKey);
      const baseline = existingPatch ? { ...existingPatch.baseline } : { text: ov.text || '', hidden: Boolean(ov.hidden) };
      const draft = existingPatch ? { ...existingPatch.draft } : { text: ov.text || '', hidden: Boolean(ov.hidden) };
      const ovLabel = ov.type === 'stamp' ? 'Печать' : (ov.type === 'pill' || ov.type === 'note' ? 'Мини-плашка' : 'Подпись стрелки');
      cardEditorState = {
        kind: 'overlay',
        screenIndex,
        overlayIndex,
        pKey,
        title: ovLabel,
        isMedia: false,
        baseline,
        draft,
        needsSave: false,
      };
      if (el('cardEditorTabs')) el('cardEditorTabs').hidden = false;
      showSections({ simple: true });
      if (el('ceSimpleLabel')) el('ceSimpleLabel').textContent = 'Текст плашки';
      if (el('ceSimpleInputWrap')) el('ceSimpleInputWrap').hidden = false;
      if (el('ceSimpleTextareaWrap')) el('ceSimpleTextareaWrap').hidden = true;
      if (el('ceSimpleInput')) el('ceSimpleInput').maxLength = 48;
      if (el('ceSimpleRemoveBtn')) el('ceSimpleRemoveBtn').hidden = false;
      updateCardEditorControlsFromDraft();
      setCardEditorMode(el('instruction')?.value?.trim() ? 'comment' : 'edit');
      if (existingPatch) setSavePill('saved');
      return;
    }
  }

  const sc = mCard ? map?.screens?.[Number(mCard[1])] : null;
  const card = sc && mCard ? sc.cards?.[Number(mCard[2])] : null;
  if (!mCard || !sc || !card || sc.cta_platform_outro) {
    form.classList.remove('is-card-edit');
    if (el('cardEditorTabs')) el('cardEditorTabs').hidden = true;
    if (el('cardEditorPanel')) el('cardEditorPanel').hidden = true;
    if (el('targetField')) el('targetField').hidden = false;
    if (el('location')) el('location').hidden = false;
    if (el('noteCommentFields')) el('noteCommentFields').hidden = false;
    if (el('noteHeading')) el('noteHeading').textContent = 'Правка для агента';
    syncQuickRenderBar();
    return;
  }

  const screenIndex = Number(mCard[1]);
  const cardIndex = Number(mCard[2]);
  const isMedia = card.type === 'gif' || card.type === 'image' || card.type === 'video';
  const pKey = cardPatchKey(screenIndex, cardIndex);
  const existingPatch = uiCardPatches.get(pKey);
  const baseline = existingPatch ? { ...existingPatch.baseline } : makeDraftFromCard(card);
  const draft = existingPatch ? { ...existingPatch.draft } : makeDraftFromCard(card);
  const origTextScale = existingPatch ? existingPatch.origTextScale : Number(card.text_scale || 1);
  const kindTitle = card.type === 'gif'
    ? `GIF · Плашка ${cardIndex + 1}`
    : (card.type === 'image' ? `Картинка · Плашка ${cardIndex + 1}` : `Плашка ${cardIndex + 1}`);

  cardEditorState = {
    kind: 'card',
    screenIndex,
    cardIndex,
    pKey,
    title: kindTitle,
    isMedia,
    origTextScale,
    baseline,
    draft,
    needsSave: false,
  };

  if (el('cardEditorTabs')) el('cardEditorTabs').hidden = false;
  showSections({ media: isMedia, badge: isMedia, text: !isMedia, color: true, simple: false });
  updateCardEditorControlsFromDraft();
  setCardEditorMode(el('instruction')?.value?.trim() ? 'comment' : 'edit');
  if (existingPatch) setSavePill('saved');
}

function onCardDraftChanged(opts = {}) {
  const st = cardEditorState;
  if (!st) return;
  const kind = st.kind || 'card';
  const changed = !draftsEqual(st.draft, st.baseline, st.isMedia, kind);
  if (changed) {
    uiCardPatches.set(st.pKey, {
      kind,
      screenIndex: st.screenIndex,
      cardIndex: st.cardIndex,
      overlayIndex: st.overlayIndex,
      title: st.title,
      frame: pending?.frame ?? frame(),
      isMedia: st.isMedia,
      origTextScale: st.origTextScale,
      baseline: { ...st.baseline },
      draft: { ...st.draft },
    });
  } else {
    uiCardPatches.delete(st.pKey);
  }
  persistCardPatches();
  queueCardEdit(st);
  if (el('ceRevertBtn')) el('ceRevertBtn').disabled = !changed;
  applyCardLivePreview();
  renderNotes();
  syncQuickRenderBar();
  if (!opts.deferSave) {
    scheduleCardAutoSave(opts.delay ?? 260);
  }
}

function scheduleCardAutoSave(delay = 260) {
  clearTimeout(cardAutoSaveTimer);
  if (!cardEditorState?.needsSave) return;
  setSavePill('saving');
  cardAutoSaveTimer = setTimeout(() => {
    cardAutoSaveTimer = null;
    flushCardAutoSave();
  }, delay);
}

function buildEditRequestBody(st, draftOverride) {
  const kind = st.kind || 'card';
  const d = draftOverride || st.draft;
  if (kind === 'lettering') {
    return { kind: 'lettering', screenIndex: st.screenIndex, patch: { text: d.text || '' }, render: false };
  }
  if (kind === 'label') {
    return { kind: 'label', screenIndex: st.screenIndex, patch: { label: d.label || '' }, render: false };
  }
  if (kind === 'overlay') {
    return {
      kind: 'overlay',
      screenIndex: st.screenIndex,
      overlayIndex: st.overlayIndex,
      patch: { text: d.text || '', hidden: Boolean(d.hidden) },
      render: false,
    };
  }
  return {
    kind: 'card',
    screenIndex: st.screenIndex,
    cardIndex: st.cardIndex,
    patch: buildCardPatchPayload({ isMedia: st.isMedia, draft: d }),
    render: false,
  };
}

function applyServerUpdateToMap(st, upd, body) {
  const kind = st.kind || 'card';
  const sc = map?.screens?.[st.screenIndex];
  if (!sc) return;
  if (kind === 'lettering') {
    sc.lettering = upd ? upd.lettering : (body.patch.text ? { ...(typeof sc.lettering === 'object' && sc.lettering ? sc.lettering : {}), text: body.patch.text } : null);
  } else if (kind === 'label') {
    sc.label = upd?.label ?? body.patch.label;
  } else if (kind === 'overlay' && sc.overlays?.[st.overlayIndex]) {
    Object.assign(sc.overlays[st.overlayIndex], upd?.overlay || body.patch);
  } else if (kind === 'card' && sc.cards?.[st.cardIndex]) {
    Object.assign(sc.cards[st.cardIndex], upd?.card || body.patch);
  }
}

function queueCardEdit(st) {
  if (!slug) return;
  let edits = unsavedCardEdits.get(slug);
  if (!edits) {
    edits = new Map();
    unsavedCardEdits.set(slug, edits);
  }
  st.needsSave = true;
  edits.set(st.pKey, { st, body: buildEditRequestBody(st) });
}

async function flushCardAutoSave() {
  clearTimeout(cardAutoSaveTimer);
  cardAutoSaveTimer = null;
  const target = slug;
  if (!target) return true;

  let edits;
  while ((edits = unsavedCardEdits.get(target))?.size) {
    const activeSave = cardSavesInFlight.get(target);
    if (activeSave) {
      if (!(await activeSave)) return false;
      continue;
    }

    const batch = [...edits.entries()];
    const run = (async () => {
      try {
        const resp = await fetch(`/api/plan/${encodeURIComponent(target)}/card`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ edits: batch.map(([, edit]) => edit.body) }),
        });
        const data = await resp.json().catch(() => ({}));
        if (!resp.ok || !data.ok) throw Error(data.error || 'Не удалось сохранить правки');
        batch.forEach(([key, edit], index) => {
          if (edits.get(key) === edit) {
            edits.delete(key);
            edit.st.needsSave = false;
          }
          if (target === slug) applyServerUpdateToMap(edit.st, data.updated?.[index], edit.body);
        });
        if (!edits.size) unsavedCardEdits.delete(target);
        if (target === slug) {
          serverHasPendingCardEdits = !data.revertedToClean;
          if (cardEditorState && batch.some(([key]) => key === cardEditorState.pKey) && !edits.has(cardEditorState.pKey)) {
            setSavePill('saved');
            if (el('ceStatus')) el('ceStatus').textContent = '';
          }
          syncQuickRenderBar();
        }
        return true;
      } catch (error) {
        if (target === slug && !form.hidden && cardEditorMode === 'edit') {
          setSavePill('');
          if (el('ceStatus')) el('ceStatus').textContent = error.message;
        } else if (target === slug) {
          reportClientError('Сохранение правок', error.message);
        }
        return false;
      }
    })();
    cardSavesInFlight.set(target, run);
    const saved = await run;
    cardSavesInFlight.delete(target);
    if (!saved) return false;
  }
  return true;
}

async function revertCardEditByKey(pKey) {
  const entry = uiCardPatches.get(pKey);
  if (!entry || !slug) return;
  const target = slug;
  const st = cardEditorState?.pKey === pKey ? cardEditorState : { ...entry, pKey };
  st.draft = { ...entry.baseline };
  queueCardEdit(st);
  uiCardPatches.delete(pKey);
  persistCardPatches();

  if (cardEditorState === st) {
    updateCardEditorControlsFromDraft();
    setSavePill('saving');
  }
  applyElementPatchToDom({ ...entry, draft: entry.baseline });
  refreshEditableMark();
  updateLiveOverlayVisibility();
  renderNotes();
  syncQuickRenderBar();

  if (await flushCardAutoSave() && slug === target) refreshProduction();
}

async function revertCurrentCard() {
  const st = cardEditorState;
  if (!st) return;
  if (uiCardPatches.has(st.pKey)) {
    await revertCardEditByKey(st.pKey);
    return;
  }
  st.draft = { ...st.baseline };
  queueCardEdit(st);
  updateCardEditorControlsFromDraft();
  applyCardLivePreview();
  await flushCardAutoSave();
  setSavePill('');
  renderNotes();
  syncQuickRenderBar();
}

async function saveAndCloseCardEdit() {
  const btn = el('ceSaveEditBtn');
  const editor = cardEditorState;
  if (btn) btn.disabled = true;
  try {
    const ok = await flushCardAutoSave();
    if (!ok || cardEditorState !== editor) return;
    persistCardPatches();
    closeNote({ flush: false });
    showMark(null);
  } finally {
    if (btn) btn.disabled = false;
  }
}

function applyPickedCardColor(hex) {
  const clean = normalizeHexColor(hex);
  if (!clean || !cardEditorState) return;
  cardEditorState.draft.card_bg = clean;
  updateCardEditorControlsFromDraft();
  onCardDraftChanged({ delay: 120 });
}

function stopCanvasEyedropper() {
  canvasEyedropperActive = false;
  pic.classList.remove('is-eyedropper');
  el('ceEyedropperBtn')?.classList.remove('is-active');
  if (el('eyedropperLoupe')) el('eyedropperLoupe').hidden = true;
  updateLiveOverlayVisibility();
}

function startCanvasEyedropper() {
  if (!movie?.videoWidth || !movie?.videoHeight) {
    if (el('ceStatus')) el('ceStatus').textContent = 'Видео ещё загружается.';
    return;
  }
  if (!eyedropperCanvas) {
    eyedropperCanvas = document.createElement('canvas');
    eyedropperCtx = eyedropperCanvas.getContext('2d', { willReadFrequently: true });
  }
  eyedropperCanvas.width = movie.videoWidth;
  eyedropperCanvas.height = movie.videoHeight;
  try {
    eyedropperCtx.drawImage(movie, 0, 0, eyedropperCanvas.width, eyedropperCanvas.height);
  } catch {
    if (el('ceStatus')) el('ceStatus').textContent = 'Не удалось считать цвет кадра.';
    return;
  }
  pic.classList.remove('is-card-live-preview');
  canvasEyedropperActive = true;
  pic.classList.add('is-eyedropper');
  el('ceEyedropperBtn')?.classList.add('is-active');
  if (el('ceStatus')) el('ceStatus').textContent = 'Нажмите на нужный цвет в кадре (Esc — отмена).';
}

function sampleCanvasEyedropper(clientX, clientY) {
  if (!eyedropperCanvas || !eyedropperCtx) return '';
  const r = pic.getBoundingClientRect();
  if (!r.width || !r.height) return '';
  const nx = Math.max(0, Math.min(0.9999, (clientX - r.left) / r.width));
  const ny = Math.max(0, Math.min(0.9999, (clientY - r.top) / r.height));
  const px = Math.floor(nx * eyedropperCanvas.width);
  const py = Math.floor(ny * eyedropperCanvas.height);
  try {
    const [red, green, blue] = eyedropperCtx.getImageData(px, py, 1, 1).data;
    const toHex = n => n.toString(16).padStart(2, '0').toUpperCase();
    return `#${toHex(red)}${toHex(green)}${toHex(blue)}`;
  } catch {
    return '';
  }
}

function updateCanvasEyedropperLoupe(clientX, clientY) {
  const loupe = el('eyedropperLoupe');
  if (!loupe) return;
  const r = pic.getBoundingClientRect();
  const hex = sampleCanvasEyedropper(clientX, clientY);
  if (!hex) {
    loupe.hidden = true;
    return;
  }
  loupe.style.left = Math.max(8, Math.min(r.width - 96, clientX - r.left)) + 'px';
  loupe.style.top = Math.max(40, Math.min(r.height - 12, clientY - r.top)) + 'px';
  if (el('eyedropperDot')) el('eyedropperDot').style.background = hex;
  if (el('eyedropperHex')) el('eyedropperHex').textContent = hex;
  loupe.hidden = false;
}

function buildCardPatchPayload(st) {
  const d = st.draft;
  const patch = { card_bg: d.card_bg || '' };
  if (st.isMedia) {
    patch.fit = d.fit || 'contain';
    patch.media_zoom = Number(d.media_zoom || 1);
    patch.media_x = Number(d.media_x || 0);
    patch.media_y = Number(d.media_y || 0);
    patch.badge = d.badge || '';
  } else {
    patch.text = d.text || '';
    patch.kpi = d.kpi || '';
    patch.num = d.num !== undefined ? String(d.num) : '';
    patch.icon = d.icon || '';
    patch.text_scale = Number(d.text_scale || 1);
    patch.card_ink = d.card_ink || '';
  }
  return patch;
}

async function triggerCardQuickRender(btn) {
  if (!slug) return;
  const target = slug;
  const renBtn = btn || el('triggerQuickRenderBtn');
  if (renBtn) renBtn.disabled = true;
  try {
    const saved = await flushCardAutoSave();
    if (!saved || slug !== target) return;
    resumeTime = (pending?.frame ?? frame()) / (map?.fps || 30);
    resumePlaying = false;
    if (!form.hidden) {
      closeNote({ flush: false });
      showMark(null);
    }
    const resp = await fetch('/api/batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ slugs: [target], action: 'quick_render' }),
    });
    const data = await resp.json().catch(() => ({}));
    if (!resp.ok && !String(data.error || '').includes('уже в очереди')) {
      throw Error(data.error || 'Не удалось применить правки');
    }
    if (el('quickRenderBar')) el('quickRenderBar').hidden = true;
    await refreshProduction();
  } catch (err) {
    if (el('ceStatus')) el('ceStatus').textContent = err.message;
    reportClientError('Применение правок', err.message);
  } finally {
    if (renBtn) renBtn.disabled = false;
  }
}

function initCardEditor() {
  el('ceTabEdit')?.addEventListener('click', () => setCardEditorMode('edit'));
  el('ceTabComment')?.addEventListener('click', () => setCardEditorMode('comment'));
  el('ceCloseBtn')?.addEventListener('click', () => { closeNote(); showMark(null); });
  el('ceRevertBtn')?.addEventListener('click', () => revertCurrentCard());
  el('ceSaveEditBtn')?.addEventListener('click', () => saveAndCloseCardEdit());
  el('triggerQuickRenderBtn')?.addEventListener('click', () => triggerCardQuickRender(el('triggerQuickRenderBtn')));

  el('ceIconToggleBtn')?.addEventListener('click', () => openIconPicker());
  el('ceIconCurrent')?.addEventListener('click', () => openIconPicker());
  el('ceIconClearBtn')?.addEventListener('click', () => {
    if (!cardEditorState || cardEditorState.kind !== 'card') return;
    cardEditorState.draft.icon = '';
    cardEditorState.draft.icon_svg = '';
    cardEditorState.draft.icon_is_brand = false;
    if (el('ceIconPicker')) el('ceIconPicker').hidden = true;
    if (el('ceIconToggleBtn')) el('ceIconToggleBtn').textContent = 'Выбрать';
    updateCardEditorControlsFromDraft();
    onCardDraftChanged({ delay: 120 });
  });
  el('ceIconSearch')?.addEventListener('input', e => {
    const q = e.target.value;
    clearTimeout(iconSearchTimer);
    iconSearchTimer = setTimeout(async () => {
      const items = await fetchIconCatalog(q);
      renderIconPickerGrid(items);
    }, 150);
  });

  el('ceSimpleTextarea')?.addEventListener('input', e => {
    if (!cardEditorState || cardEditorState.kind !== 'lettering') return;
    cardEditorState.draft.text = e.target.value;
    if (el('ceSimpleRemoveBtn')) el('ceSimpleRemoveBtn').hidden = !e.target.value.trim();
    onCardDraftChanged({ delay: 300 });
  });
  el('ceSimpleInput')?.addEventListener('input', e => {
    if (!cardEditorState) return;
    if (cardEditorState.kind === 'label') {
      cardEditorState.draft.label = e.target.value;
      onCardDraftChanged({ delay: 300 });
    } else if (cardEditorState.kind === 'overlay') {
      cardEditorState.draft.text = e.target.value;
      cardEditorState.draft.hidden = false;
      onCardDraftChanged({ delay: 300 });
    }
  });
  el('ceSimpleRemoveBtn')?.addEventListener('click', () => {
    if (!cardEditorState) return;
    if (cardEditorState.kind === 'lettering') {
      cardEditorState.draft.text = '';
      updateCardEditorControlsFromDraft();
      onCardDraftChanged({ delay: 120 });
    } else if (cardEditorState.kind === 'overlay') {
      cardEditorState.draft.hidden = !cardEditorState.draft.hidden;
      updateCardEditorControlsFromDraft();
      onCardDraftChanged({ delay: 120 });
    }
  });

  const setZoomPct = pctVal => {
    if (!cardEditorState) return;
    const clamped = Math.max(40, Math.min(260, Math.round(pctVal)));
    cardEditorState.draft.media_zoom = clamped / 100;
    updateCardEditorControlsFromDraft();
    onCardDraftChanged();
  };

  el('ceZoomRange')?.addEventListener('input', e => setZoomPct(Number(e.target.value)));
  el('ceZoomMinus')?.addEventListener('click', () => setZoomPct(Number(el('ceZoomRange')?.value || 100) - 10));
  el('ceZoomPlus')?.addEventListener('click', () => setZoomPct(Number(el('ceZoomRange')?.value || 100) + 10));
  el('ceZoomReset')?.addEventListener('click', () => {
    if (!cardEditorState) return;
    cardEditorState.draft.media_zoom = 1;
    cardEditorState.draft.media_x = 0;
    cardEditorState.draft.media_y = 0;
    updateCardEditorControlsFromDraft();
    onCardDraftChanged({ delay: 120 });
  });

  el('ceFitContain')?.addEventListener('click', () => {
    if (!cardEditorState) return;
    cardEditorState.draft.fit = 'contain';
    updateCardEditorControlsFromDraft();
    onCardDraftChanged({ delay: 120 });
  });
  el('ceFitCover')?.addEventListener('click', () => {
    if (!cardEditorState) return;
    cardEditorState.draft.fit = 'cover';
    updateCardEditorControlsFromDraft();
    onCardDraftChanged({ delay: 120 });
  });

  el('cePosX')?.addEventListener('input', e => {
    if (!cardEditorState) return;
    cardEditorState.draft.media_x = Number(e.target.value);
    updateCardEditorControlsFromDraft();
    onCardDraftChanged();
  });
  el('cePosY')?.addEventListener('input', e => {
    if (!cardEditorState) return;
    cardEditorState.draft.media_y = Number(e.target.value);
    updateCardEditorControlsFromDraft();
    onCardDraftChanged();
  });

  el('ceCardText')?.addEventListener('input', e => {
    if (!cardEditorState) return;
    cardEditorState.draft.text = e.target.value;
    onCardDraftChanged({ delay: 320 });
  });
  el('ceCardKpi')?.addEventListener('input', e => {
    if (!cardEditorState) return;
    cardEditorState.draft.kpi = e.target.value;
    onCardDraftChanged({ delay: 320 });
  });
  el('ceCardNum')?.addEventListener('input', e => {
    if (!cardEditorState) return;
    cardEditorState.draft.num = e.target.value;
    onCardDraftChanged({ delay: 320 });
  });
  el('ceCardBadge')?.addEventListener('input', e => {
    if (!cardEditorState) return;
    cardEditorState.draft.badge = e.target.value;
    onCardDraftChanged({ delay: 320 });
  });
  el('ceTextScaleRange')?.addEventListener('input', e => {
    if (!cardEditorState) return;
    cardEditorState.draft.text_scale = Number(e.target.value) / 100;
    updateCardEditorControlsFromDraft();
    onCardDraftChanged();
  });
  el('ceTextScaleReset')?.addEventListener('click', () => {
    if (!cardEditorState) return;
    cardEditorState.draft.text_scale = 1;
    updateCardEditorControlsFromDraft();
    onCardDraftChanged({ delay: 120 });
  });

  el('ceBgColorPicker')?.addEventListener('input', e => {
    applyPickedCardColor(e.target.value);
  });
  el('ceBgHexInput')?.addEventListener('input', e => {
    if (!cardEditorState) return;
    const raw = e.target.value.trim();
    if (!raw) {
      cardEditorState.draft.card_bg = '';
      onCardDraftChanged();
      return;
    }
    const clean = normalizeHexColor(raw.startsWith('#') ? raw : '#' + raw);
    if (clean) {
      cardEditorState.draft.card_bg = clean;
      if (el('ceBgColorPicker')) el('ceBgColorPicker').value = clean;
      onCardDraftChanged();
    }
  });
  el('ceBgReset')?.addEventListener('click', () => {
    if (!cardEditorState) return;
    cardEditorState.draft.card_bg = '';
    cardEditorState.draft.card_ink = '';
    updateCardEditorControlsFromDraft();
    onCardDraftChanged({ delay: 120 });
  });
  document.querySelectorAll('#ceBgSwatches .ce-swatch').forEach(btn => {
    btn.addEventListener('click', () => applyPickedCardColor(btn.dataset.hex));
  });
  el('ceInkRow')?.querySelectorAll('[data-ink]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (!cardEditorState) return;
      cardEditorState.draft.card_ink = btn.dataset.ink || '';
      updateCardEditorControlsFromDraft();
      onCardDraftChanged({ delay: 120 });
    });
  });

  el('ceEyedropperBtn')?.addEventListener('click', async () => {
    if (!cardEditorState) return;
    if (canvasEyedropperActive) {
      stopCanvasEyedropper();
      return;
    }
    if (typeof window.EyeDropper === 'function') {
      try {
        el('ceEyedropperBtn').classList.add('is-active');
        pic.classList.add('is-eyedropper-picking');
        await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
        const picker = new window.EyeDropper();
        const result = await picker.open();
        pic.classList.remove('is-eyedropper-picking');
        el('ceEyedropperBtn').classList.remove('is-active');
        if (result?.sRGBHex) applyPickedCardColor(result.sRGBHex);
        return;
      } catch (err) {
        pic.classList.remove('is-eyedropper-picking');
        el('ceEyedropperBtn').classList.remove('is-active');
        if (err?.name === 'AbortError') return;
      }
    }
    startCanvasEyedropper();
  });
}

/* --------------------------------------------------------------------------
   Инициализация
   -------------------------------------------------------------------------- */
async function init() {
  initPlayerControls();
  loadWelcomeChecklist();

  // Настройка событий видеоплеера (один раз)
  movie.onloadedmetadata = () => {
    const fps = map?.fps || 30;
    el('seek').max = Math.max(0, Math.ceil(movie.duration * fps) - 1);
    el('duration').textContent = stamp(movie.duration);
    lockControls(!el('productionOverlay').hidden || loading);
    setPlayIcon(false);
    updateSeekSliderProgress(el('seek'));

    if (resumeTime !== null) {
      if (resumeTime > 0 && resumeTime < movie.duration) {
        movie.currentTime = resumeTime;
      }
      if (resumePlaying) {
        movie.play().catch(() => {});
      }
      resumeTime = null;
      resumePlaying = false;
    } else {
      const at = Number(new URLSearchParams(location.hash.slice(1)).get('t'));
      if (at > 0 && at < movie.duration) movie.currentTime = at;
    }
    syncHitFrame(frame(), true);
  };

  movie.ontimeupdate = () => {
    el('seek').value = frame();
    el('clock').textContent = stamp(movie.currentTime);
    updateSeekSliderProgress(el('seek'));
  };

  movie.onerror = () => {
    el('status').textContent = 'Не удалось воспроизвести видео. Попробуйте открыть другую версию ролика.';
  };

  movie.onplay = () => {
    if (!form.hidden && cardEditorState && cardEditorMode === 'edit') {
      closeNote();
      showMark(null);
    }
    hideCover();
    showMark(null);
    setPlayIcon(true);
    const curF = frame();
    if (uiCardPatches.size && hitFrameReady && sceneHasUiPatch(activeScreenIndex(curF))) {
      syncHitFrame(curF, true);
    } else {
      pic.classList.remove('is-card-live-preview');
    }
    startLiveEditPlayLoop();
  };

  movie.onpause = () => {
    stopLiveEditPlayLoop();
    setPlayIcon(false);
    syncHitFrame(frame(), true);
  };

  movie.onended = () => {
    stopLiveEditPlayLoop();
    setPlayIcon(false);
    syncHitFrame(frame(), true);
  };

  movie.onseeked = () => {
    syncHitFrame(frame(), true);
  };

  el('play').onclick = () => {
    const overlay = el('coverOverlay');
    if (overlay && !overlay.hidden) {
      startPlaybackFromCover();
      return;
    }
    movie.paused ? movie.play() : movie.pause();
  };

  el('seek').oninput = () => {
    stopLiveEditPlayLoop();
    hideCover();
    hideHoverOverlay();
    movie.pause();
    const targetF = Number(el('seek').value);
    const fps = map?.fps || 30;
    if (!form.hidden && cardEditorState && cardEditorMode === 'edit') {
      const nextScene = activeScreenIndex(targetF);
      if (nextScene !== cardEditorState.screenIndex) {
        closeNote();
        showMark(null);
      }
    } else if (!form.hidden && pending) {
      pending.frame = targetF;
      const sIdx = activeScreenIndex(targetF);
      const sc = map?.screens?.[sIdx];
      pending.scene = sc?.id || '';
      if (el('location')) {
        el('location').textContent = stampWithMs(targetF / fps) + ' · кадр ' + targetF + (sc ? ' · ' + sc.label : '');
      }
      showMark(null);
    } else {
      showMark(null);
    }
    movie.currentTime = targetF / fps;
    updateSeekSliderProgress(el('seek'));
    syncHitFrame(targetF, true);
  };

  el('releaseTime').addEventListener('input', () => {
    hideHoverOverlay();
    showMark(null);
    updateSeekSliderProgress(el('releaseTime'));
  });

  el('playRelease').addEventListener('click', () => {
    hideHoverOverlay();
    showMark(null);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (canvasEyedropperActive) { stopCanvasEyedropper(); return; }
      const scModal = el('speakerCropModal');
      if (scModal && !scModal.hidden) { scModal.querySelector('#scModalCloseBtn')?.click(); return; }
      const errModal = el('errorModal');
      if (errModal && !errModal.hidden) { errModal.hidden = true; return; }
      const delModal = el('deleteModal');
      if (delModal && !delModal.hidden) { closeDeleteModal(); return; }
      const tgModal = el('telegramModal');
      if (tgModal && !tgModal.hidden) { tgModal.hidden = true; return; }
      if (pending && !form.hidden) { el('cancel').click(); }
    }
  });

  window.addEventListener('popstate', () => {
    const curSlug = new URLSearchParams(location.search).get('reel');
    const curTab = new URLSearchParams(location.search).get('tab');
    if (curTab && curTab !== currentSidebarTab) {
      currentSidebarTab = curTab;
      renderSidebar();
    }
    if (curSlug && curSlug !== slug) {
      selectReel(curSlug);
    } else if (!curSlug) {
      pause();
      slug = '';
      id = '';
      document.querySelector('.review-workspace').classList.add('no-reel');
      renderSidebar();
    }
  });

  initCoverPlayer();
  initCoverWorkflow();
  initCardEditor();
  initSpeakerCropModal();
  initErrorModal();
  initTelegramSender();
  initDeleteModal();

  // Загружаем сайдбар ПЕРВЫМ делом, чтобы список рилсов был на экране ВСЕГДА!
  await loadSidebarReels();
  for (const row of allReels) recordReady(row, false, true);

  const initialSlug = slug || allReels.find(reel => !isReelDone(reel))?.slug;
  if (!initialSlug) {
    if (el('status')) el('status').textContent = 'Выберите рилс в списке слева.';
  } else {
    await selectReel(initialSlug);
  }
  await refreshProduction();
  setInterval(refreshProduction, 2500);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) refreshProduction();
  });
}

let scWidget = null;
let scSceneKind = 'content';

function syncSpeakerCropBar(releaseObj, curDataObj) {
  const bar = el('speakerCropBar');
  if (!bar) return;
  const sv = releaseObj?.speakerVideo || curDataObj?.speakerVideo || map?.speakerVideo;
  const isBusy = ['queued', 'running'].includes((curDataObj || allReels.find(r => r.slug === slug))?.activity?.status);
  bar.hidden = !(sv && sv.enabled) || !slug;
  const btn = el('openSpeakerCropBtn');
  if (btn) btn.disabled = Boolean(isBusy);
}

function initSpeakerCropModal() {
  const modal = el('speakerCropModal');
  const openBtn = el('openSpeakerCropBtn');
  if (!modal || !openBtn || !window.FlowSpeakerCropper) return;

  const setScStatus = (msg = '', isInfo = false) => {
    const out = el('scStatus');
    if (!out) return;
    out.textContent = msg;
    out.classList.toggle('is-info', Boolean(msg && isInfo));
  };

  const closeScModal = () => {
    scWidget?.destroy();
    scWidget = null;
    modal.hidden = true;
  };

  const getActiveSv = () => {
    const cur = allReels.find(r => r.slug === slug);
    return map?.speakerVideo || cur?.speakerVideo || { zoom: 1.0, pos_x: 50, pos_y: 22 };
  };

  openBtn.addEventListener('click', async () => {
    if (!slug) return;
    const cur = allReels.find(r => r.slug === slug);
    const sv = getActiveSv();
    const tpl = map?.format || cur?.format || 'tactile';
    const videoUrl = map?.speakerVideoUrl || cur?.speakerVideoUrl || `/result/speaker-video/${encodeURIComponent(slug)}`;
    scSceneKind = 'content';
    el('scSceneBtns')?.querySelectorAll('[data-sc-scene]').forEach(b => {
      b.classList.toggle('active', b.dataset.scScene === 'content');
    });
    setScStatus('');
    modal.hidden = false;

    scWidget?.destroy();
    scWidget = window.FlowSpeakerCropper.createCropWidget({
      stageHost: el('scStageHost'),
      playBtn: el('scPlayBtn'),
      scrubEl: el('scScrub'),
      timeEl: el('scTime'),
      muteBtn: el('scMuteBtn'),
      zoomInput: el('scZoomRange'),
      zoomValEl: el('scZoomVal'),
      posYInput: el('scPosYRange'),
      posYValEl: el('scPosYVal'),
      posXInput: el('scPosXRange'),
      posXValEl: el('scPosXVal'),
    });
    scWidget.setCrop({ zoom: sv.zoom ?? 1, pos_x: sv.pos_x ?? 50, pos_y: sv.pos_y ?? 22 }, false);
    scWidget.setVideoSource(videoUrl, { width: sv.src_width || 1080, height: sv.src_height || 1920 });

    let dsTokens = {};
    try {
      const r = await fetch('/api/tokens');
      if (r.ok) dsTokens = await r.json();
    } catch {}
    scWidget.loadTemplatePreview({
      template: tpl,
      sceneKind: 'content',
      bg: dsTokens?.preview_background || 'paper',
      tokens: dsTokens,
    });
  });

  el('scModalCloseBtn')?.addEventListener('click', closeScModal);
  modal.addEventListener('click', e => { if (e.target === modal) closeScModal(); });

  el('scSceneBtns')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-sc-scene]');
    if (!btn || !scWidget) return;
    scSceneKind = btn.dataset.scScene === 'cta' ? 'cta' : 'content';
    el('scSceneBtns')?.querySelectorAll('[data-sc-scene]').forEach(b => {
      b.classList.toggle('active', b.dataset.scScene === scSceneKind);
    });
    scWidget.setSceneKind(scSceneKind);
  });

  document.querySelectorAll('#speakerCropModal [data-sc-py]').forEach(btn => {
    btn.addEventListener('click', () => {
      scWidget?.setCrop({ pos_y: Number(btn.dataset.scPy) }, true);
    });
  });

  el('scResetBtn')?.addEventListener('click', () => {
    scWidget?.setCrop({ zoom: 1.0, pos_x: 50, pos_y: 22 }, true);
  });

  const submitCrop = async (shouldRender) => {
    if (!slug || !scWidget) return;
    const b1 = el('scSaveOnlyBtn');
    const b2 = el('scSaveRenderBtn');
    if (b1) b1.disabled = true;
    if (b2) b2.disabled = true;
    setScStatus(shouldRender ? 'Сохраняем и запускаем пересборку…' : 'Сохраняем кадрирование…', true);
    try {
      const crop = scWidget.getCrop();
      const resp = await fetch(`/api/speaker-video/${encodeURIComponent(slug)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...crop, render: shouldRender }),
      });
      const data = await resp.json().catch(() => ({}));
      if (!resp.ok) throw Error(data.error || 'Не удалось сохранить кадрирование');
      if (map) map.speakerVideo = data.speakerVideo;
      const row = allReels.find(r => r.slug === slug);
      if (row) row.speakerVideo = data.speakerVideo;
      if (shouldRender) {
        closeScModal();
        await refreshProduction();
        await selectReel(slug, true);
      } else {
        setScStatus('Кадрирование сохранено.', true);
        await refreshProduction();
      }
    } catch (err) {
      setScStatus(err.message);
    } finally {
      if (b1) b1.disabled = false;
      if (b2) b2.disabled = false;
    }
  };

  el('scSaveOnlyBtn')?.addEventListener('click', () => submitCrop(false));
  el('scSaveRenderBtn')?.addEventListener('click', () => submitCrop(true));
}

window.flowOnReelCreated = async newSlug => {
  await refreshProduction();
  if (newSlug) await selectReel(newSlug);
};

init().catch(e => {
  if (el('status')) el('status').textContent = e.message;
});
