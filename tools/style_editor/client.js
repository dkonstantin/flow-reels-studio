'use strict';
const byId = id => document.getElementById(id);
async function request(url, payload) {
  const isForm = typeof FormData !== 'undefined' && payload instanceof FormData;
  const res = await fetch(url, payload === undefined ? {} : isForm ? {
    method: 'POST', body: payload
  } : {
    method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(payload)
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.error || 'Ошибка запроса');
  return data;
}
function action(button, output, callback) {
  if (button) button.disabled = true;
  output.textContent = 'Выполняется…';
  return Promise.resolve().then(callback).catch(e => { output.textContent = e.message; })
    .finally(() => { if (button) button.disabled = false; });
}

function readMedia(file, limit, errorMessage) {
  if (file.size > limit * 1024 * 1024) return Promise.reject(Error(errorMessage));
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(Error('Не удалось прочитать файл'));
    reader.readAsDataURL(file);
  });
}

const readImage = file => readMedia(file, 8, 'Выберите изображение до 8 МБ');

function skinControls() {
  const active = byId('activeSkin'), status = byId('skinStatus'), add = byId('addSkin');
  const deleteSkinBtn = byId('deleteSkinBtn');
  const openEditorBtn = byId('openAdminMouthEditorBtn');
  const placeholderNotice = byId('placeholderNotice');
  let mouthEditor = null;
  const getMouthEditor = () => (mouthEditor ||= window.FlowMouthEditor?.create() || null);
  const emptyPose = () => ({
    imageDataUrl: '',
    detected: false,
    adjusted: false,
    width: 0,
    height: 0,
    calibration: window.FlowMouthEditor?.defaultCalibration() || null,
    testCache: null,
  });
  const poseState = Array.from({ length: 4 }, emptyPose);

  const syncEditorBtn = () => {
    if (openEditorBtn) openEditorBtn.disabled = !poseState.some(p => p.imageDataUrl);
  };

  const poses = Array.from({ length: 4 }, (_, index) => {
    const card = document.createElement('div');
    card.className = 'skin-pose';
    card.innerHTML = `<label>Поза ${index + 1}
        <input type="file" accept="image/png,image/jpeg,image/webp" required>
      </label>
      <div class="portrait" hidden><img alt="Поза ${index + 1}"></div>
      <div class="pose-cal-row" hidden>
        <span class="pose-cal-badge"></span>
        <button type="button" class="pose-cal-btn">Рот и тест</button>
      </div>
      <output aria-live="polite"></output>`;
    byId('skinPoses').append(card);
    const input = card.querySelector('input');
    const preview = card.querySelector('.portrait');
    const image = card.querySelector('img');
    const calRow = card.querySelector('.pose-cal-row');
    const calBadge = card.querySelector('.pose-cal-badge');
    const calBtn = card.querySelector('.pose-cal-btn');
    const output = card.querySelector('output');

    const updateBadge = () => {
      const p = poseState[index];
      if (!p.imageDataUrl) {
        calRow.hidden = true;
        return;
      }
      calRow.hidden = false;
      calBadge.className = 'pose-cal-badge';
      if (p.adjusted) {
        calBadge.textContent = 'Настроен вручную';
        calBadge.classList.add('is-ok');
      } else if (p.detected) {
        calBadge.textContent = 'Авто-рот найден';
        calBadge.classList.add('is-ok');
      } else {
        calBadge.textContent = 'Наведите рот вручную';
        calBadge.classList.add('is-warn');
      }
    };

    const openAt = () => {
      const ed = getMouthEditor();
      if (!ed) return;
      ed.open(poseState, index, updated => {
        updated.forEach((item, i) => {
          poseState[i] = item;
          poses[i]?.updateBadge();
        });
      });
    };

    calBtn.onclick = openAt;

    input.onchange = async () => {
      const file = input.files[0];
      preview.hidden = true;
      calRow.hidden = true;
      output.textContent = '';
      poseState[index] = emptyPose();
      syncEditorBtn();
      if (!file) return;
      try {
        const url = await readImage(file);
        if (input.files[0] !== file) return;
        image.src = url;
        preview.hidden = false;
        poseState[index] = {
          ...emptyPose(),
          imageDataUrl: url,
        };
        syncEditorBtn();
        calRow.hidden = false;
        calBadge.className = 'pose-cal-badge';
        calBadge.textContent = 'Поиск губ…';
        try {
          const det = await request('/api/admin/pose/detect', { image: url.split(',')[1] });
          if (input.files[0] !== file) return;
          poseState[index].detected = Boolean(det.detected);
          poseState[index].width = Number(det.width || 0);
          poseState[index].height = Number(det.height || 0);
          if (det.params) poseState[index].calibration = window.FlowMouthEditor?.cloneCalibration(det.params) || det.params;
        } catch {
          if (input.files[0] !== file) return;
        }
        updateBadge();
      } catch (error) {
        if (input.files[0] !== file) return;
        input.value = '';
        output.textContent = error.message;
      }
    };
    image.onerror = () => {
      input.value = '';
      preview.hidden = true;
      calRow.hidden = true;
      poseState[index] = emptyPose();
      syncEditorBtn();
      output.textContent = 'Не удалось открыть изображение';
    };
    return {
      input,
      updateBadge,
      reset() {
        preview.hidden = true;
        calRow.hidden = true;
        output.textContent = '';
        poseState[index] = emptyPose();
        syncEditorBtn();
      },
    };
  });

  if (openEditorBtn) {
    openEditorBtn.onclick = () => {
      const ed = getMouthEditor();
      if (!ed) return;
      const firstIdx = Math.max(0, poseState.findIndex(p => p.imageDataUrl));
      ed.open(poseState, firstIdx, updated => {
        updated.forEach((item, i) => {
          poseState[i] = item;
          poses[i]?.updateBadge();
        });
      });
    };
  }

  function populate(data) {
    const hasChar = Boolean((data.skins && data.skins.length) || data.portrait);
    if (placeholderNotice) placeholderNotice.hidden = hasChar || data.characterEnabled === false;
    active.replaceChildren(new Option(hasChar ? (data.portrait ? 'Основной портрет' : 'Выберите скин') : 'Персонаж не загружен', ''));
    for (const skin of data.skins || []) active.add(new Option(skin.name, skin.id));
    active.value = data.active_skin || '';
    if (deleteSkinBtn) deleteSkinBtn.hidden = !active.value;
    if (!hasChar) {
      const wrap = byId('addSkinWrap');
      if (wrap) wrap.hidden = false;
      const toggleBtn = byId('toggleAddSkinBtn');
      if (toggleBtn) toggleBtn.textContent = 'Скрыть форму добавления';
    }
    const saved = byId('savedPoses');
    saved.replaceChildren();
    const skin = data.skins?.find(item => item.id === data.active_skin);
    const isSingle = Boolean(!skin && data.portrait_url && data.portrait_key);
    const savedList = skin?.poses?.length
      ? skin.poses
      : (isSingle ? [{
        key: data.portrait_key,
        image: data.portrait_url,
        calibration: data.portrait_calibration || '',
        params: data.portrait_params || null,
        detected: Boolean(data.portrait_detected),
        width: Number(data.portrait_width || 0),
        height: Number(data.portrait_height || 0),
      }] : []);

    const openSavedEditor = startIdx => {
      const ed = getMouthEditor();
      if (!ed || !savedList.length) return;
      const items = savedList.map(p => ({
        portraitKey: p.key || '',
        imageDataUrl: p.image,
        detected: Boolean(p.detected),
        adjusted: false,
        width: Number(p.width || 0),
        height: Number(p.height || 0),
        calibration: window.FlowMouthEditor?.cloneCalibration(p.params) || p.params,
        replacedImageBase64: '',
        testCache: null,
      }));
      ed.open(items, startIdx, async updated => {
        try {
          status.textContent = 'Сохраняем липсинк…';
          if (isSingle) {
            const p = updated[0];
            await request('/api/admin/portrait/update', {
              ...(p.replacedImageBase64 ? { image: p.replacedImageBase64 } : {}),
              calibration: p.calibration,
            });
          } else {
            await request('/api/admin/skin/update', {
              skinId: skin.id,
              setActive: true,
              poses: updated.map(p => ({
                ...(p.replacedImageBase64 ? { image: p.replacedImageBase64 } : { key: p.portraitKey }),
                calibration: p.calibration,
              })),
            });
          }
          populate(await request('/api/admin'));
          status.textContent = 'Липсинк и картинка сохранены.';
        } catch (err) {
          status.textContent = err.message;
        }
      }, { saveOnDoneOnly: true, labelPrefix: 'Поза', singleLabel: 'Портрет' });
    };

    for (const [index, pose] of savedList.entries()) {
      const item = document.createElement('div');
      const image = document.createElement('img');
      image.src = pose.image;
      image.alt = isSingle ? 'Портрет' : `Поза ${index + 1}`;
      item.append(image);
      if (pose.calibration) {
        const link = document.createElement('a');
        link.href = pose.calibration;
        link.target = '_blank';
        link.rel = 'noopener';
        link.textContent = isSingle ? 'Раскадровка губ' : `Раскадровка губ · поза ${index + 1}`;
        item.append(link);
      }
      const editBtn = document.createElement('button');
      editBtn.type = 'button';
      editBtn.className = 'pose-cal-btn';
      editBtn.textContent = 'Рот и тест';
      editBtn.onclick = () => openSavedEditor(index);
      item.append(editBtn);
      saved.append(item);
    }
  }
  async function save(payload) {
    await request('/api/admin/skin', payload);
    populate(await request('/api/admin'));
    status.textContent = 'Скин сохранён для новых роликов.';
  }
  byId('chooseSkin').onsubmit = event => {
    event.preventDefault();
    action(event.submitter, status, () => save({skin: active.value}));
  };
  active.onchange = () => {
    if (deleteSkinBtn) deleteSkinBtn.hidden = !active.value;
  };
  if (deleteSkinBtn) {
    deleteSkinBtn.onclick = () => {
      const skinId = active.value;
      if (!skinId) return;
      const skinName = active.selectedOptions[0]?.textContent || 'скин';
      if (!window.confirm(`Удалить скин «${skinName}» с диска?`)) return;
      action(deleteSkinBtn, status, async () => {
        await request('/api/admin/skin/delete', { skin: skinId });
        populate(await request('/api/admin'));
        status.textContent = 'Скин удалён.';
      });
    };
  }
  byId('toggleAddSkinBtn')?.addEventListener('click', () => {
    const wrap = byId('addSkinWrap');
    if (!wrap) return;
    wrap.hidden = !wrap.hidden;
    byId('toggleAddSkinBtn').textContent = wrap.hidden ? '+ Добавить скин (4 позы)' : 'Скрыть форму добавления';
  });
  add.onsubmit = event => {
    event.preventDefault();
    action(event.submitter, status, async () => {
      status.textContent = 'Создаём спрайты рта (0..8) и раскадровки для четырёх поз…';
      const files = await Promise.all(poses.map(async (pose, index) => {
        const b64 = poseState[index]?.imageDataUrl
          ? poseState[index].imageDataUrl.split(',')[1]
          : (await readImage(pose.input.files[0])).split(',')[1];
        return {
          image: b64,
          calibration: poseState[index]?.calibration || undefined,
        };
      }));
      await save({name: add.elements.name.value, poses: files});
      add.reset();
      poses.forEach(pose => pose.reset());
      byId('addSkinWrap').hidden = true;
      byId('toggleAddSkinBtn').textContent = '+ Добавить скин (4 позы)';
    });
  };
  return populate;
}

async function admin() {
  const form = byId('profile'), keys = byId('keys');
  const status = byId('profileStatus'), keyStatus = byId('keyStatus');
  const adminAudioPlayer = new Audio();
  let playingAdminUrl = '';
  let selectedAdminMusic = '';
  let activeAdminTab = 'profile';

  function stopAdminMusic() {
    adminAudioPlayer.pause();
    adminAudioPlayer.currentTime = 0;
    playingAdminUrl = '';
    byId('adminMusicList')?.querySelectorAll('.admin-music-play').forEach(btn => {
      btn.classList.remove('is-playing');
      btn.textContent = 'Прослушать';
    });
  }
  adminAudioPlayer.addEventListener('ended', stopAdminMusic);

  const keyFields = new Map();
  for (const field of keys.querySelectorAll('.connection-field')) {
    const editor = field.querySelector('input[name]');
    const saved = field.querySelector('textarea[readonly]');
    const toggle = field.querySelector('button');
    const label = editor.labels[0].textContent;
    let revision = 0;

    function show(value) {
      const visible = value !== '';
      saved.value = value;
      saved.hidden = !visible;
      editor.hidden = visible;
      toggle.textContent = visible ? 'Скрыть' : 'Показать';
      toggle.setAttribute('aria-label', toggle.textContent + ' сохранённое значение: ' + label);
      toggle.setAttribute('aria-expanded', String(visible));
    }
    function hide() {
      revision += 1;
      show('');
    }
    function setConfigured(configured) {
      toggle.hidden = !configured;
      editor.placeholder = configured ? 'Сохранено' : 'Введите значение';
      if (!configured) hide();
    }
    toggle.onclick = () => {
      if (!saved.hidden) {
        hide();
        return;
      }
      const requested = revision;
      action(toggle, keyStatus, async () => {
        const {value} = await request('/api/admin/keys/reveal', {key: editor.name});
        if (activeAdminTab === 'keys' && revision === requested) show(value);
        keyStatus.textContent = '';
      });
    };
    keyFields.set(editor.name, {hide, setConfigured, focus: () => (saved.hidden ? editor : saved).focus()});
  }
  function hideKeys() {
    for (const field of keyFields.values()) field.hide();
  }
  window.addEventListener('pagehide', hideKeys);

  const ADMIN_TABS = new Set(['profile', 'character', 'gif', 'keys']);
  function switchAdminTab(tabKey, syncHash = false) {
    activeAdminTab = ADMIN_TABS.has(tabKey) ? tabKey : 'profile';
    byId('adminTabs')?.querySelectorAll('.admin-tab-btn').forEach(btn => {
      const on = btn.dataset.atab === activeAdminTab;
      btn.classList.toggle('active', on);
      btn.setAttribute('aria-selected', String(on));
    });
    document.querySelectorAll('.admin-pane[data-apane]').forEach(pane => {
      pane.hidden = pane.dataset.apane !== activeAdminTab;
    });
    if (activeAdminTab !== 'keys') hideKeys();
    if (activeAdminTab !== 'profile') stopAdminMusic();
    if (syncHash && location.hash !== '#' + activeAdminTab) {
      history.replaceState(null, '', '#' + activeAdminTab);
    }
  }

  byId('adminTabs')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-atab]');
    if (!btn) return;
    switchAdminTab(btn.dataset.atab, true);
  });
  window.addEventListener('hashchange', () => {
    const hashTab = location.hash.replace('#', '');
    if (ADMIN_TABS.has(hashTab)) switchAdminTab(hashTab, false);
  });

  const provider = form.elements.voiceProvider, elevenlabsVoice = form.elements.elevenlabsVoiceId;
  const loadVoicesButton = byId('loadElevenlabsVoices'), voicesStatus = byId('elevenlabsStatus');
  let hasElevenlabsKey = false;
  let loadingVoices = false;

  function showVoiceFields() {
    const useElevenLabs = provider.value === 'elevenlabs';
    byId('lumeanVoice').hidden = form.elements.voice.disabled = useElevenLabs;
    byId('elevenlabsVoice').hidden = elevenlabsVoice.disabled = !useElevenLabs;
    byId('elevenlabsActions').hidden = !useElevenLabs;
    elevenlabsVoice.required = useElevenLabs;
  }
  function showVoices(voices, selected) {
    elevenlabsVoice.replaceChildren(new Option('Выберите голос', ''));
    for (const [label, isClone] of [['Голоса', false], ['Клоны голосов', true]]) {
      const group = document.createElement('optgroup');
      group.label = label;
      for (const voice of voices) {
        const clone = ['cloned', 'professional'].includes(voice.category);
        if (clone === isClone) group.append(new Option(voice.name, voice.id));
      }
      if (group.children.length) elevenlabsVoice.append(group);
    }
    if (selected && !voices.some(voice => voice.id === selected)) {
      elevenlabsVoice.add(new Option('Сохранённый голос (' + selected + ')', selected));
    }
    elevenlabsVoice.value = selected;
  }
  async function loadVoices() {
    if (loadingVoices) return;
    if (!hasElevenlabsKey) {
      voicesStatus.textContent = 'Сохраните ключ ElevenLabs во вкладке «Ключи и боты».';
      return;
    }
    loadingVoices = true;
    loadVoicesButton.disabled = true;
    voicesStatus.textContent = 'Загружаем голоса…';
    try {
      const {voices} = await request('/api/admin/elevenlabs/voices', {});
      showVoices(voices, elevenlabsVoice.value);
      voicesStatus.textContent = voices.length ? '' : 'В аккаунте нет доступных голосов.';
    } catch (error) {
      voicesStatus.textContent = error.message;
    } finally {
      loadVoicesButton.disabled = false;
      loadingVoices = false;
    }
  }
  provider.addEventListener('change', () => {
    showVoiceFields();
    if (provider.value === 'elevenlabs') loadVoices();
  });
  loadVoicesButton.addEventListener('click', loadVoices);
  byId('openConnections').addEventListener('click', () => {
    switchAdminTab('keys');
    keyFields.get('ELEVENLABS_API_KEY').focus();
  });

  const gifSettings = byId('gifSettings');
  const gifModeInput = byId('gifModeInput');
  const kieSetup = byId('kieSetup');
  const kieState = byId('kieState');
  const kieStatus = byId('kieActionStatus');
  let hasKieKey = false;
  const syncGifModeUI = () => {
    const mode = gifModeInput.value === 'kie' ? 'kie' : 'manual';
    byId('gifModeCards')?.querySelectorAll('[data-gmode]').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.gmode === mode);
    });
    if (kieSetup) kieSetup.hidden = mode !== 'kie';
    if (kieState) {
      kieState.textContent = hasKieKey
        ? 'Ключ KIE_API_KEY сохранён. Можно запускать генерацию GIF.'
        : 'Укажите ключ KIE_API_KEY во вкладке «Ключи и боты» для запуска генерации GIF.';
    }
    if (mode === 'kie' && hasKieKey && kieStatus && !kieStatus.textContent) {
      request('/api/admin/kie/test', {}).then(res => {
        if (res.ok) kieStatus.textContent = `Баланс: ${res.message}`;
      }).catch(() => {});
    }
  };

  byId('gifModeCards')?.addEventListener('click', e => {
    const btn = e.target.closest('[data-gmode]');
    if (!btn) return;
    gifModeInput.value = btn.dataset.gmode;
    syncGifModeUI();
  });

  byId('kieCheckBtn')?.addEventListener('click', event => action(event.currentTarget, kieStatus, async () => {
    const res = await request('/api/admin/kie/test', {});
    kieStatus.textContent = res.ok ? `Подключено: ${res.message}` : `Ошибка: ${res.message}`;
  }));

  byId('kieOpenKeysBtn')?.addEventListener('click', () => {
    switchAdminTab('keys', true);
    keyFields.get('KIE_API_KEY')?.focus();
  });

  const populateSkins = skinControls();
  const musicInput = byId('adminMusicInput');
  const musicListEl = byId('adminMusicList');
  const musicStatusEl = byId('adminMusicStatus');

  let loadedProduction = {};

  function setAdminMusicStatus(message = '') {
    if (musicStatusEl) musicStatusEl.textContent = message;
  }

  async function toggleAdminTrackPlay(url, btn) {
    if (!url) return;
    if (playingAdminUrl === url && !adminAudioPlayer.paused) {
      stopAdminMusic();
      return;
    }
    stopAdminMusic();
    if (adminAudioPlayer.dataset.srcKey !== url) {
      adminAudioPlayer.src = url;
      adminAudioPlayer.dataset.srcKey = url;
    }
    adminAudioPlayer.volume = 0.55;
    playingAdminUrl = url;
    btn.classList.add('is-playing');
    btn.textContent = 'Пауза';
    try {
      await adminAudioPlayer.play();
    } catch {
      stopAdminMusic();
    }
  }

  function renderAdminMusicList() {
    if (!musicListEl) return;
    musicListEl.replaceChildren();
    const tracks = Array.isArray(loadedProduction.music_tracks) ? loadedProduction.music_tracks : [];

    const makeRow = ({ id, name, isActive, playUrl, deletableId }) => {
      const row = document.createElement('div');
      row.className = 'admin-music-row' + (isActive ? ' active' : '');

      const sel = document.createElement('button');
      sel.type = 'button';
      sel.className = 'admin-music-select';
      sel.setAttribute('role', 'radio');
      sel.setAttribute('aria-checked', String(isActive));

      const dot = document.createElement('span');
      dot.className = 'admin-music-radio';
      dot.setAttribute('aria-hidden', 'true');

      const label = document.createElement('span');
      label.className = 'admin-music-name';
      label.textContent = name;
      label.title = name;

      sel.append(dot, label);
      sel.onclick = () => {
        selectedAdminMusic = id;
        renderAdminMusicList();
      };
      row.append(sel);

      if (playUrl || deletableId) {
        const actions = document.createElement('div');
        actions.className = 'admin-music-actions';
        if (playUrl) {
          const playBtn = document.createElement('button');
          playBtn.type = 'button';
          playBtn.className = 'admin-music-play' + (playingAdminUrl === playUrl && !adminAudioPlayer.paused ? ' is-playing' : '');
          playBtn.textContent = playingAdminUrl === playUrl && !adminAudioPlayer.paused ? 'Пауза' : 'Прослушать';
          playBtn.onclick = () => toggleAdminTrackPlay(playUrl, playBtn);
          actions.append(playBtn);
        }
        if (deletableId) {
          const delBtn = document.createElement('button');
          delBtn.type = 'button';
          delBtn.className = 'admin-music-del';
          delBtn.textContent = 'Удалить';
          delBtn.onclick = async () => {
            setAdminMusicStatus('Удаляем трек…');
            try {
              const res = await request('/api/music-tracks/delete', { id: deletableId });
              loadedProduction = res.production || {};
              if (selectedAdminMusic === id) {
                stopAdminMusic();
                selectedAdminMusic = loadedProduction.music || '';
              }
              renderAdminMusicList();
              setAdminMusicStatus('Трек удалён из библиотеки.');
            } catch (err) {
              setAdminMusicStatus(err.message);
            }
          };
          actions.append(delBtn);
        }
        row.append(actions);
      }
      return row;
    };

    musicListEl.append(makeRow({
      id: '',
      name: 'Без музыки по умолчанию',
      isActive: !selectedAdminMusic,
      playUrl: '',
      deletableId: '',
    }));

    for (const track of tracks) {
      const url = '/' + String(track.music || '').replace(/^\/+/, '');
      musicListEl.append(makeRow({
        id: track.music,
        name: track.name || 'Фоновый трек',
        isActive: selectedAdminMusic === track.music,
        playUrl: url,
        deletableId: track.id,
      }));
    }
  }

  async function load() {
    const data = await request('/api/admin');
    populateSkins(data);
    const styleHint = byId('styleSummaryHint');
    if (styleHint) {
      const tplName = data.defaultTemplate === 'explainer' ? 'Этапы Rail' : 'Карточки Bento';
      styleHint.textContent = `Текущий шаблон: ${tplName}. Сброс вернёт цвета, шрифты, карточки, эффекты, CTA и стиль GIF к заводским (персонаж, бренд и ключи сохранятся).`;
    }
    for (const [k, v] of Object.entries({...data.brand, voice: data.voice})) {
      if (form.elements[k]) form.elements[k].value = v;
    }
    provider.value = data.voiceProvider;
    hasElevenlabsKey = data.keys.ELEVENLABS_API_KEY;
    hasKieKey = Boolean(data.keys.KIE_API_KEY);
    showVoices([], data.elevenlabsVoiceId);
    showVoiceFields();
    if (provider.value === 'elevenlabs') loadVoices();
    loadedProduction = data.production || {};
    selectedAdminMusic = loadedProduction.music || '';
    form.elements.gifCount.value = loadedProduction.gif_count != null
      ? loadedProduction.gif_count
      : (loadedProduction.gif_percent != null ? Math.round(14 * Number(loadedProduction.gif_percent) / 100) : 8);
    renderAdminMusicList();
    for (const [key, field] of keyFields) field.setConfigured(data.keys[key]);
    gifModeInput.value = data.gifMode;
    syncGifModeUI();
  }
  const initialHashTab = location.hash.replace('#', '');
  if (ADMIN_TABS.has(initialHashTab)) switchAdminTab(initialHashTab, false);
  await load();

  const resetFactoryBtn = byId('resetFactoryStyleBtn');
  if (resetFactoryBtn) {
    resetFactoryBtn.onclick = () => {
      if (!window.confirm('Сбросить оформление роликов (цвета, шрифты, карточки, эффекты, CTA и стиль GIF) до заводских настроек? Персонаж, бренд и ключи останутся без изменений.')) return;
      const resetStatus = byId('resetStyleStatus');
      action(resetFactoryBtn, resetStatus, async () => {
        await request('/api/style/reset', {});
        await load();
        resetStatus.textContent = 'Стиль сброшен до заводских настроек.';
      });
    };
  }

  musicInput?.addEventListener('change', async () => {
    const files = Array.from(musicInput.files || []);
    if (!files.length) return;
    const uploadLabel = document.querySelector('label[for="adminMusicInput"]');
    uploadLabel?.classList.add('is-busy');
    let added = 0;
    try {
      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        if (file.size > 24 * 1024 * 1024) {
          throw Error(`Файл «${file.name}» больше 24 МБ`);
        }
        setAdminMusicStatus(
          files.length > 1
            ? `Загружаем трек ${i + 1} из ${files.length}: ${file.name}…`
            : `Загружаем трек: ${file.name}…`
        );
        const fd = new FormData();
        fd.append('name', file.name || 'music.wav');
        fd.append('audio', file, file.name || 'music');
        const res = await request('/api/music-tracks', fd);
        loadedProduction = res.production || loadedProduction;
        if (res.track?.music) selectedAdminMusic = res.track.music;
        added += 1;
      }
      renderAdminMusicList();
      setAdminMusicStatus(
        added > 1
          ? `Добавлено треков: ${added}. Нажмите «Сохранить настройки», чтобы закрепить активный по умолчанию.`
          : 'Трек добавлен. Нажмите «Сохранить настройки», чтобы закрепить его по умолчанию.'
      );
    } catch (err) {
      setAdminMusicStatus(err.message);
    } finally {
      musicInput.value = '';
      uploadLabel?.classList.remove('is-busy');
    }
  });

  form.onsubmit = e => {
    e.preventDefault();
    action(e.submitter, status, async () => {
      const fd = new FormData(form);
      const brand = {
        name: String(fd.get('name') || ''),
        handle: String(fd.get('handle') || ''),
        telegram_bot: String(fd.get('telegram_bot') || ''),
        telegram_url: String(fd.get('telegram_url') || ''),
      };
      await request('/api/admin/profile', {
        brand,
        voice: String(fd.get('voice') || ''),
        voiceProvider: String(fd.get('voiceProvider') || 'lumean'),
        elevenlabsVoiceId: String(fd.get('elevenlabsVoiceId') || ''),
      });
      await request('/api/admin/production', {
        gifCount: form.elements.gifCount.valueAsNumber,
        selectedMusic: selectedAdminMusic || '',
      });
      setAdminMusicStatus('');
      await load();
      status.textContent = 'Настройки сохранены для новых выпусков.';
    });
  };

  gifSettings.onsubmit = e => {
    e.preventDefault();
    const gifStatus = byId('gifSettingsStatus');
    action(e.submitter, gifStatus, async () => {
      await request('/api/admin/gif', {mode: gifModeInput.value});
      gifStatus.textContent = 'Режим GIF сохранён.';
    });
  };

  keys.onsubmit = e => {
    e.preventDefault();
    action(e.submitter, keyStatus, async () => {
      const changes = Object.fromEntries([...new FormData(keys)].map(([k, v]) => [k, v.trim()]).filter(([, v]) => v));
      if (!Object.keys(changes).length) throw Error('Введите новое значение');
      await request('/api/admin/keys', changes);
      keys.reset();
      await load();
      keyStatus.textContent = 'Подключения сохранены.';
    });
  };
}
admin().catch(e => { byId('profileStatus').textContent = e.message; });
