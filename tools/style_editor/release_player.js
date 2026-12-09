// Время в панели и кадр в шаблоне используют одну шкалу.
function releasePlayer(onError, onReady) {
  const el = id => document.getElementById(id);
  const frame = el('releaseFrame');
  const time = el('releaseTime');
  const play = el('playRelease');
  const audio = new Audio();
  let stage, position = 0, total = 1, generation = 0, revision = 0;
  let rate = 1;
  let running = false, timer, animation, startTime, audioEnded = false;

  async function request(url, payload, signal) {
    const response = await fetch(url, {method:'POST', headers:{'Content-Type':'application/json'},
      body:JSON.stringify(payload), signal});
    const data = await response.json();
    if (!response.ok) throw Error(data.error || 'Ошибка предпросмотра');
    return data;
  }

  const svgPlay = '<svg class="icon-play" viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><polygon points="6 3 20 12 6 21 6 3"></polygon></svg>';
  const svgPause = '<svg class="icon-pause" viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><rect x="6" y="4" width="4" height="16"></rect><rect x="14" y="4" width="4" height="16"></rect></svg>';

  function clock(seconds) {
    return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds) % 60).padStart(2,'0');
  }
  function draw(value) {
    position = Math.max(0, Math.min(total - 1, value));
    time.value = position;
    const seconds = Math.floor(position / (stage?.fps || 30));
    el('releaseClock').textContent = clock(seconds);
    frame.contentWindow?.seek?.(position);
  }
  function pause() {
    running = false;
    audio.pause();
    cancelAnimationFrame(animation);
    play.innerHTML = svgPlay;
    play.title = 'Воспроизвести';
  }
  function tick() {
    if (!running) return;
    const elapsed = stage.audio && !audioEnded ? audio.currentTime : (performance.now()-startTime)*rate/1000;
    draw(Math.floor(elapsed * stage.fps));
    if (position >= total-1) pause();
    else animation = requestAnimationFrame(tick);
  }
  audio.onended = () => { audioEnded = true; startTime = performance.now() - audio.currentTime*1000/rate; };
  play.onclick = async () => {
    if (running) return pause();
    if (position === total-1) draw(0);
    startTime = performance.now()-position*1000/(stage.fps*rate);
    audioEnded = false;
    running = true;
    try {
      if (stage.audio) {
        audio.currentTime = position/stage.fps;
        if (audio.currentTime >= audio.duration) audioEnded = true;
        else await audio.play();
      }
      if (!running) return;
      play.innerHTML = svgPause;
      play.title = 'Пауза';
      tick();
    } catch (err) { pause(); onError(err.message); }
  };
  const mute = el('releaseMute'), speed = el('releaseSpeed'), full = el('releaseFullscreen');
  if (mute) mute.onclick = () => {
    audio.muted = !audio.muted;
    mute.setAttribute('aria-pressed', String(audio.muted));
    mute.title = audio.muted ? 'Включить звук' : 'Выключить звук';
  };
  if (speed) speed.onclick = () => {
    const rates = [1, 1.25, 1.5, 2];
    rate = rates[(rates.indexOf(rate)+1) % rates.length];
    audio.playbackRate = rate;
    if (running && stage) startTime = performance.now() - position*1000/(stage.fps*rate);
    speed.textContent = rate + '×';
  };
  if (full) full.onclick = async () => {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await el('releasePreview').requestFullscreen();
    } catch { onError('Полный экран недоступен в этом браузере'); }
  };
  time.oninput = () => { pause(); draw(Number(time.value)); };
  new ResizeObserver(() => {
    frame.style.transform = 'scale(' + frame.parentElement.clientWidth/1080 + ')';
  }).observe(frame.parentElement);

  function reset() {
    ++generation; ++revision; clearTimeout(timer);
    pause(); stage = null; position = 0; total = 1;
    time.disabled = play.disabled = true;
    audio.removeAttribute('src'); audio.load();
    frame.onload = null; frame.removeAttribute('srcdoc'); draw(0);
  }

  async function refresh(tokens, preparedHtml) {
    const id = ++revision, current = stage;
    if (!current) return;
    pause();
    try {
      const html = preparedHtml ?? (await request('/api/frame/' + current.key, tokens)).html;
      if (id !== revision) return;
      time.disabled = play.disabled = true;
      frame.onload = async () => {
        const win = frame.contentWindow;
        for (let i=0; i<150 && id===revision && !win.seek; i++)
          await new Promise(resolve => setTimeout(resolve, 40));
        if (id !== revision) return;
        if (!win.seek || !Number.isFinite(win.DURATION)) {
          onError('Не удалось загрузить композицию выпуска'); return;
        }
        total = Math.max(1, win.DURATION);
        if (el('releaseDuration')) el('releaseDuration').textContent = clock(total/current.fps);
        if (mute) mute.disabled = !current.audio;
        time.max = total-1; time.disabled = play.disabled = false;
        draw(position); el('playerStatus').textContent = '';
        onReady?.(current);
      };
      frame.srcdoc = html;
    } catch (err) { if (id === revision) onError(err.message); }
  }

  return {
    reset, pause, seek:draw,
    async open(slug, tokens, review) {
      const id = generation;
      const data = slug ? await request('/api/open/'+encodeURIComponent(slug), review ? {review} : {})
        : {key:'template', fps:30, audio:null};
      if (id !== generation) return;
      stage = data;
      if (stage.audio) audio.src = stage.audio;
      await refresh(tokens?.(), data.html);
    },
    update(tokens) {
      if (!stage) return;
      clearTimeout(timer);
      timer = setTimeout(() => refresh(tokens()), 160);
    },
  };
}
