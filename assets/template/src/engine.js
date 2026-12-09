/* engine.js - deterministic, frame-driven motion engine for Tactile Kinetic UI reels.
 * RULE: every visual property is a pure function of the frame number.
 * No CSS transitions, no CSS @keyframes, no requestAnimationFrame, no Math.random().
 * The renderer calls window.seek(frame) and screenshots the stage.
 */
(function () {
  const E = (window.E = {});
  E.FPS = 30;
  E.W = 1080;
  E.H = 1920;

  /* ---------- math ---------- */
  E.clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  E.lerp = (a, b, t) => a + (b - a) * t;
  E.sec = (s) => Math.round(s * E.FPS);
  E.ease = {
    linear: (t) => t,
    inCubic: (t) => t * t * t,
    outCubic: (t) => 1 - Math.pow(1 - t, 3),
    inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    outExpo: (t) => (t >= 1 ? 1 : 1 - Math.pow(2, -10 * t)),
    inExpo: (t) => (t <= 0 ? 0 : Math.pow(2, 10 * t - 10)),
    outQuart: (t) => 1 - Math.pow(1 - t, 4),
    // cubic-bezier(0.34,1.56,0.64,1) approximation (backOut with ~10% overshoot)
    outBack: (t) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2); },
  };
  /** interp(f, [f0,f1,...], [v0,v1,...], ease) - piecewise, clamped */
  E.interp = (f, ins, outs, ease = E.ease.inOutCubic) => {
    if (f <= ins[0]) return outs[0];
    for (let i = 1; i < ins.length; i++) {
      if (f <= ins[i]) {
        const t = (f - ins[i - 1]) / (ins[i] - ins[i - 1]);
        return E.lerp(outs[i - 1], outs[i], ease(t));
      }
    }
    return outs[outs.length - 1];
  };

  /* ---------- spring physics (closed-form damped harmonic oscillator) ---------- */
  E.SPR = {
    snappy: { stiffness: 350, damping: 22, mass: 1 },   // default for every entrance / layout shift (~10% overshoot)
    pop:    { stiffness: 420, damping: 18, mass: 0.9 }, // small UI pops, icons, badges (~18% overshoot)
    slam:   { stiffness: 900, damping: 34, mass: 1 },   // stamps / HUD words landing (very fast)
    soft:   { stiffness: 170, damping: 24, mass: 1 },   // big containers, camera moves (little overshoot)
    wobble: { stiffness: 260, damping: 11, mass: 1 },   // jelly / sticky notes (visible bounce)
    dock:   { stiffness: 240, damping: 24, mass: 1 },   // object-permanence relocations
  };
  /** spring(framesSinceStart, cfg) -> 0..1 (+overshoot). f<0 -> 0. */
  E.spring = (f, cfg = E.SPR.snappy, from = 0, to = 1) => {
    if (f <= 0) return from;
    const { stiffness: k, damping: c, mass: m } = { ...E.SPR.snappy, ...cfg };
    const t = f / E.FPS;
    const w0 = Math.sqrt(k / m);
    const z = c / (2 * Math.sqrt(k * m));
    let x;
    if (z < 1) {
      const wd = w0 * Math.sqrt(1 - z * z);
      x = 1 - Math.exp(-z * w0 * t) * (Math.cos(wd * t) + ((z * w0) / wd) * Math.sin(wd * t));
    } else {
      x = 1 - Math.exp(-w0 * t) * (1 + w0 * t);
    }
    return from + (to - from) * x;
  };
  /** in-then-out helper: spring in at a, spring out at b (out uses soft ease-in) */
  E.inOut = (f, a, b, cfg = E.SPR.snappy, outDur = 8) => {
    if (f < b) return E.spring(f - a, cfg);
    return 1 - E.ease.inCubic(E.clamp((f - b) / outDur));
  };

  /* ---------- deterministic randomness ---------- */
  E.rng = (seed) => () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const hash = (n) => { const s = Math.sin(n * 127.1) * 43758.5453; return s - Math.floor(s); };
  /** smooth 1D value noise in [-1,1]; use for idle drift / hand-held float */
  E.noise = (seed, t) => {
    const i = Math.floor(t), fr = t - i, u = fr * fr * (3 - 2 * fr);
    return (E.lerp(hash(i + seed * 57.3), hash(i + 1 + seed * 57.3), u) - 0.5) * 2;
  };
  /** idle float: tiny continuous motion so a "finished" scene is never static */
  E.idle = (f, seed, amp = 4, speed = 0.035) => ({
    x: E.noise(seed, f * speed) * amp,
    y: E.noise(seed + 9, f * speed) * amp,
    r: E.noise(seed + 17, f * speed * 0.8) * amp * 0.18,
  });
  /** decaying impact shake (call with frames since impact) */
  E.shake = (f, amp = 10, dur = 8, seed = 3) => {
    if (f < 0 || f > dur) return { x: 0, y: 0 };
    const k = Math.pow(1 - f / dur, 2);
    return { x: (hash(f * 1.7 + seed) - 0.5) * 2 * amp * k, y: (hash(f * 2.3 + seed + 4) - 0.5) * 2 * amp * k };
  };

  /* ---------- DOM helpers ---------- */
  E.el = (parent, tag = 'div', cls = '', html = '', style = {}) => {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html) n.innerHTML = html;
    Object.assign(n.style, style);
    if (parent) parent.appendChild(n);
    return n;
  };
  E.svg = (parent, markup, attrs = {}) => {
    const wrap = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    for (const k in attrs) wrap.setAttribute(k, attrs[k]);
    wrap.innerHTML = markup;
    if (parent) parent.appendChild(wrap);
    return wrap;
  };
  /** absolute-positioned box centered on (x,y) */
  E.box = (parent, x, y, w, h, cls = '', html = '') =>
    E.el(parent, 'div', 'abs ' + cls, html, { left: x - w / 2 + 'px', top: y - h / 2 + 'px', width: w + 'px', height: h + 'px' });
  /* ---------- asset preloading (avoids per-frame PNG decode stalls) ---------- */
  const _preloadedUrls = new Set();
  const _preloadPromises = [];
  E.preload = (url) => {
    if (!url || _preloadedUrls.has(url)) return;
    _preloadedUrls.add(url);
    const img = new Image();
    img.decoding = 'async';
    img.src = url;
    const p = (typeof img.decode === 'function' ? img.decode() : new Promise((res) => { img.onload = img.onerror = res; }))
      .catch(() => {});
    _preloadPromises.push(p);
  };
  E.waitAssets = (timeoutMs = 8000) => {
    const all = Promise.all([document.fonts.ready, ..._preloadPromises]).catch(() => {});
    return Promise.race([all, new Promise((res) => setTimeout(res, timeoutMs))]);
  };

  /**
   * tf(node, {x,y,s,sx,sy,r,o,blur,lift}) - one call sets transform + opacity + filter.
   * lift (0..1+) = elevation: grows the drop shadow when an object is "picked up".
   */
  E.tf = (n, p = {}) => {
    const x = p.x || 0, y = p.y || 0, s = p.s == null ? 1 : p.s;
    const sx = (p.sx == null ? 1 : p.sx) * s, sy = (p.sy == null ? 1 : p.sy) * s, r = p.r || 0;
    const tfStr = `translate(${x.toFixed(2)}px,${y.toFixed(2)}px) rotate(${r.toFixed(3)}deg) scale(${sx.toFixed(4)},${sy.toFixed(4)})`;
    if (n._lastTf !== tfStr) {
      n._lastTf = tfStr;
      n.style.transform = tfStr;
    }
    if (p.o != null) {
      const opStr = E.clamp(p.o).toFixed(3);
      const visStr = p.o <= 0.001 ? 'hidden' : 'visible';
      if (n._lastOp !== opStr) { n._lastOp = opStr; n.style.opacity = opStr; }
      if (n._lastVis !== visStr) { n._lastVis = visStr; n.style.visibility = visStr; }
    }
    if (p.blur != null || p.lift != null) {
      const fl = [];
      if (p.blur) fl.push(`blur(${p.blur.toFixed(2)}px)`);
      if (p.lift != null) {
        const L = Math.max(0, p.lift);
        fl.push(`drop-shadow(0px ${(6 + 26 * L).toFixed(1)}px ${(10 + 30 * L).toFixed(1)}px rgba(30,20,10,${(0.18 + 0.1 * L).toFixed(3)}))`);
      }
      const flStr = fl.join(' ') || 'none';
      if (n._lastFl !== flStr) { n._lastFl = flStr; n.style.filter = flStr; }
    }
  };
  E.show = (n, v) => {
    const next = v ? '' : 'none';
    if (n._lastDisp !== next) {
      n._lastDisp = next;
      n.style.display = next;
    }
  };

  /* ---------- timeline ---------- */
  E.scenes = [];
  E.globals = []; // updated every frame regardless of scene (header, captions, overlays)
  E.cues = [];    // sound cues {f, name, gain}
  E.sfx = (f, name, gain = 1) => E.cues.push({ f: Math.round(f), name, gain });
  /** scene({id, start, end, build(root, S), update(lf, f, S)}) - start/end in frames */
  E.scene = (def) => { E.scenes.push(def); return def; };
  E.global = (fn) => E.globals.push(fn);
  E.duration = () => Math.max(...E.scenes.map((s) => s.end));
  E.build = (stage) => {
    for (const s of E.scenes) {
      s.root = E.el(stage, 'div', 'scene ' + (s.cls || ''));
      s.root.dataset.id = s.id;
      s.build && s.build(s.root, s);
    }
  };
  window.seek = (f) => {
    for (const s of E.scenes) {
      const on = f >= s.start && f < s.end;
      E.show(s.root, on);
      if (on && s.update) s.update(f - s.start, f, s);
    }
    for (const g of E.globals) g(f);
    return true;
  };
})();
