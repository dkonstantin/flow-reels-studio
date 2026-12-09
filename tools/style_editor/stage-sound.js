const stageSound = (() => {
  const button = document.getElementById('stageSound');
  const storageKey = 'flow-stage-sound';
  let soundContext, soundBuffer, soundLoad;

  function setEnabled(enabled) {
    button.setAttribute('aria-pressed', String(enabled));
    button.title = enabled ? 'Выключить звук готовности' : 'Включить звук готовности';
  }

  function restorePreference() {
    setEnabled(sessionStorage.getItem(storageKey) === 'true');
    if (document.body.classList.contains('review-page')) resumeIfEnabled();
  }

  function prepareSound() {
    soundContext ||= new AudioContext();
    return soundContext.resume().then(() => {
      // Если запись недоступна, используем короткий синтезированный сигнал.
      soundLoad ||= fetch('/stage-ready.mp3').then(async response => {
        if (response.ok) soundBuffer = await soundContext.decodeAudioData(await response.arrayBuffer());
      }).catch(() => {});
    });
  }

  button.addEventListener('click', async () => {
    const enable = button.getAttribute('aria-pressed') !== 'true';
    button.disabled = true;
    try {
      if (enable) await prepareSound();
      sessionStorage.setItem(storageKey, String(enable));
      setEnabled(enable);
    } catch {
      button.title = 'Браузер не смог включить звук готовности';
    } finally {
      button.disabled = false;
    }
  });

  function resumeIfEnabled() {
    if (button.getAttribute('aria-pressed') === 'true' && soundContext?.state !== 'running') {
      prepareSound().catch(() => {});
    }
  }

  restorePreference();
  window.addEventListener('pageshow', restorePreference);
  document.addEventListener('click', resumeIfEnabled);
  document.addEventListener('keydown', resumeIfEnabled);

  function play() {
    if (button.getAttribute('aria-pressed') !== 'true' || soundContext?.state !== 'running') return;
    if (soundBuffer) {
      const source = soundContext.createBufferSource();
      source.buffer = soundBuffer;
      source.connect(soundContext.destination);
      source.start();
      return;
    }
    const time = soundContext.currentTime;
    for (const [frequency, offset, volume] of [[880, 0, 0.14], [1320, 0.08, 0.07]]) {
      const tone = soundContext.createOscillator(), envelope = soundContext.createGain();
      const start = time + offset;
      tone.frequency.value = frequency;
      envelope.gain.setValueAtTime(0.001, start);
      envelope.gain.exponentialRampToValueAtTime(volume, start + 0.015);
      envelope.gain.exponentialRampToValueAtTime(0.001, start + 0.48);
      tone.connect(envelope).connect(soundContext.destination);
      tone.start(start);
      tone.stop(start + 0.5);
    }
  }

  return { play };
})();
