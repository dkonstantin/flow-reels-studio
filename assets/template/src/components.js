/* components.js - reusable Tactile Kinetic UI building blocks.
 * Convention: every component is built ONCE (build time) and returns an object with an
 * update(lf, ...) method that sets styles from a LOCAL frame number. Positions are given
 * as the CENTER of the object (anchor pattern) so spring transforms stay simple.
 */
(function () {
  const { el, tf, spring, SPR, clamp, lerp, interp, ease, rng } = E;
  const C = (window.C = {});

  const getAccent = () => (window.THEME ? window.THEME.accent : '#FD3820');
  const getAccentSoft = () => (window.THEME ? window.THEME.soft : '#F3B4A8');

  /* ---------- utilities ---------- */
  C.hex = (h) => {
    const raw = String(h || '').trim();
    if (/^#[0-9a-fA-F]{6}$/.test(raw)) return [1, 3, 5].map((i) => parseInt(raw.slice(i, i + 2), 16));
    if (/^#[0-9a-fA-F]{3}$/.test(raw)) return [1, 2, 3].map((i) => parseInt(raw[i] + raw[i], 16));
    const m = raw.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i);
    if (m) return [Number(m[1]), Number(m[2]), Number(m[3])];
    return [17, 17, 17];
  };
  C.mix = (a, b, t) => {
    const A = C.hex(a), B = C.hex(b), T = clamp(t);
    return `rgb(${A.map((v, i) => Math.round(lerp(v, B[i], T))).join(',')})`;
  };
  /** anchor: 0x0 absolutely positioned point; children are centered on it */
  C.anchor = (parent, x, y, z = 1) => el(parent, 'div', 'abs', '', { left: x + 'px', top: y + 'px', width: 0, height: 0, zIndex: z });
  /** centered child of an anchor */
  C.centered = (anchor, w, h, cls = '', html = '') =>
    el(anchor, 'div', 'abs ' + cls, html, { left: -w / 2 + 'px', top: -h / 2 + 'px', width: w + 'px', height: h + 'px' });
  C.bez = (p0, c1, c2, p1, t) => {
    const u = 1 - t;
    return [0, 1].map((i) => u * u * u * p0[i] + 3 * u * u * t * c1[i] + 3 * u * t * t * c2[i] + t * t * t * p1[i]);
  };
  /** standard "throw onto the table" entrance: spring position + rotational drag + lift shadow */
  C.toss = (lf, { fromX = 0, fromY = 300, rot0 = 8, rot1 = 0, s0 = 0.9, cfg = SPR.snappy } = {}) => {
    const p = spring(lf, cfg);
    return {
      x: fromX * (1 - p), y: fromY * (1 - p),
      r: lerp(rot0, rot1, p) + (1 - clamp(lf / 10)) * rot0 * 0.3,
      s: lerp(s0, 1, p), o: clamp(lf / 3), lift: clamp(1 - p) * 1.5 + 0.0,
    };
  };
  /** slam: scale 2.3 -> 1 in ~5 frames, fast fade-in, blur on the way down */
  C.slam = (lf, from = 2.3, cfg = SPR.slam) => {
    const p = spring(lf, cfg);
    return { s: lerp(from, 1, p), o: lf < 0 ? 0 : clamp(lf / 2 + 0.2), blur: Math.max(0, (1 - p) * 10) };
  };
  /** pop: 0 -> 1 scale with overshoot */
  C.pop = (lf, cfg = SPR.pop) => { const p = spring(lf, cfg); return { s: Math.max(0, p), o: lf < 0 ? 0 : 1 }; };
  C.typed = (text, lf, cpf = 0.9) => text.slice(0, Math.max(0, Math.floor(lf * cpf)));
  C.caret = (f) => (Math.floor(f / 8) % 2 ? '<span style="opacity:0">|</span>' : '<span style="color:var(--accent)">|</span>');

  /* ---------- Zone 1: header tracker with rolling section label + KPI odometer / Brand ---------- */
  C.header = (stage, sections, kpi) => {
    const dsAnim = (window.DESIGN_SYSTEM && window.DESIGN_SYSTEM.animationPreferences) || {};
    const showHeader = dsAnim.show_header !== false;
    const showBrand = dsAnim.show_brand !== false;
    if (!showHeader && !showBrand && !(kpi && kpi.values)) return null;
    const h = el(stage, 'div', 'hdr');
    let a = null, b = null;
    if (showHeader) {
      const left = el(h, 'div', 'hdr-roll');
      a = el(left, 'div');
      b = el(left, 'div');
      a.style.height = b.style.height = '32px';
    }
    let kpiNum, kpiNode;
    if (kpi && kpi.values) {
      kpiNode = el(h, 'div', 'kpi', `<span>${kpi.label}&nbsp;</span>`);
      const bwrap = el(kpiNode, 'b');
      kpiNum = C.odo(bwrap, { digits: kpi.digits || 3, h: 32, lead: true });
    } else if (showBrand) {
      const dsBrand = (window.DESIGN_SYSTEM && window.DESIGN_SYSTEM.brand && window.DESIGN_SYSTEM.brand.name) || 'FLOW REELS';
      const brandText = (kpi && kpi.brand) ? kpi.brand : dsBrand;
      kpiNode = el(h, 'div', 'hdr-brand', brandText);
      kpiNode.style.fontFamily = "'Mono', monospace";
      kpiNode.style.fontSize = '26px';
      kpiNode.style.fontWeight = '700';
      kpiNode.style.letterSpacing = '2px';
      kpiNode.style.lineHeight = '32px';
      if (!showHeader) kpiNode.style.marginLeft = 'auto';
    }
    E.global((f) => {
      let i = 0;
      for (let k = 0; k < sections.length; k++) if (f >= sections[k].f) i = k;
      const t = f - sections[i].f;
      const isThemeJump = sections[i - 1] && (Boolean(sections[i].dark) !== Boolean(sections[i - 1].dark) || Boolean(sections[i].red) !== Boolean(sections[i - 1].red));
      const p = (i === 0 || isThemeJump) ? 1 : ease.outCubic(clamp(t / 7));
      if (a && b) {
        a.textContent = sections[i - 1] ? sections[i - 1].label : '';
        b.textContent = sections[i].label;
        tf(a, { y: -32 * p, o: 1 - p });
        tf(b, { y: 32 * (1 - p) - 32, o: p });
      }
      const dsBgs = (window.DESIGN_SYSTEM && window.DESIGN_SYSTEM.backgrounds) || {};
      if (sections[i].dark) {
        const darkCol = dsBgs.dark?.mute || dsBgs.dark?.ink || '#BDBAA8';
        h.style.color = darkCol;
        if (kpiNode) kpiNode.style.color = darkCol;
      } else if (sections[i].red) {
        const alertCol = dsBgs.alert?.mute || dsBgs.alert?.ink || '#FFFFFF';
        h.style.color = alertCol;
        if (kpiNode) kpiNode.style.color = alertCol;
      } else {
        const paperCol = dsBgs.paper?.mute || '';
        h.style.color = paperCol;
        if (kpiNode) kpiNode.style.color = paperCol;
      }
      if (kpi && kpi.values && kpiNum) {
        let v = kpi.values[0].v;
        for (let k = 1; k < kpi.values.length; k++) {
          const K = kpi.values[k];
          if (f >= K.f) v = lerp(kpi.values[k - 1].v, K.v, ease.inOutCubic(clamp((f - K.f) / (K.dur || 12))));
        }
        kpiNum.set(v, f);
      }
    });
    return h;
  };

  /* ---------- Zone 2: word-by-word kinetic captions (left-to-right, 2-3 lines) ----------
   * phrases: [{ f, lines: ['line 1', 'line 2'], times: [...] }]
   * Word lifecycle: ghost grey at rest -> snaps into ink on speech (snappy spring, zero x drift). */
  C.captions = (stage, phrases, endFrame) => {
    const box = el(stage, 'div', 'cap');
    const built = phrases.map((ph, pi) => {
      const node = el(box, 'div');
      node.dataset.captionBg = ph.red ? 'red' : ph.dark ? 'dark' : 'paper';
      const words = [];
      const lines = ph.lines || (ph.text ? ph.text.split('\n') : []);
      let t = ph.f;
      let wordIdx = 0;
      let prevAt = ph.f - 1;
      lines.forEach((line) => {
        const lineDiv = el(node, 'div', 'cap-line');
        const toks = line.trim().split(/\s+/).filter(Boolean);
        toks.forEach((tok) => {
          const key = /^\*.*\*[.,!?:;—…]?$/.test(tok);
          const clean = tok.replace(/\*/g, '').replace(/(?:\.{1,3}|…)+$/g, '');
          if (!clean) return;
          const w = el(lineDiv, 'span', 'w' + (key ? ' k' : ''), clean);
          const rawAt = ph.times && ph.times[wordIdx] !== undefined ? ph.f + ph.times[wordIdx] : t;
          // Enforce top-to-bottom strictly non-decreasing appearance starting immediately on frame ph.f
          const at = wordIdx === 0 ? ph.f : Math.max(rawAt, prevAt + 1);
          prevAt = at;
          words.push({ w, at, key });
          t += ph.gap || 6;
          wordIdx++;
        });
      });
      return { node, words, f: ph.f, end: ph.end || (phrases[pi + 1] ? phrases[pi + 1].f : endFrame), dark: ph.dark, red: ph.red };
    });
    E.global((f) => {
      for (const b of built) {
        const on = f >= b.f && f < b.end;
        E.show(b.node, on);
        if (!on) continue;
        for (const { w, at, key } of b.words) {
          const lf = f - at;
          if (lf < 0) {
            // STRICT USER REQUIREMENT: Completely hide upcoming words (no gray ghost outlines!)
            w.style.visibility = 'hidden';
            tf(w, { o: 0, s: 0.95 });
            continue;
          }
          w.style.visibility = 'visible';
          const c = clamp(lf / 4);
          const dsBgs = (window.DESIGN_SYSTEM && window.DESIGN_SYSTEM.backgrounds) || {};
          const dsDarkKw = (window.DESIGN_SYSTEM && window.DESIGN_SYSTEM.captionStyle && window.DESIGN_SYSTEM.captionStyle.dark_keyword_color) || '#FFE600';
          let ink = dsBgs.paper?.ink || '#111111';
          const paperKw = dsBgs.paper?.highlight || getAccent();
          let keyColor = C.mix(getAccentSoft(), paperKw, c);
          if (b.dark) {
            ink = dsBgs.dark?.ink || '#FFFFFF';
            const darkKw = dsBgs.dark?.highlight || dsDarkKw;
            keyColor = C.mix(C.mix(dsBgs.dark?.bg || '#0E0E12', darkKw, 0.45), darkKw, c);
          } else if (b.red) {
            ink = dsBgs.alert?.ink || '#FFFFFF';
            const alertKw = dsBgs.alert?.highlight || ink;
            keyColor = alertKw;
          }
          w.style.color = key ? keyColor : C.mix(b.red ? ink : (b.dark ? '#777777' : '#C9C6BE'), ink, c);
          const sp = spring(lf, SPR.snappy);
          tf(w, { x: 0, y: 0, s: 1 + 0.08 * (1 - sp), o: 1 });
        }
      }
    });
    return box;
  };

  /* ---------- Card / Window with configurable tactile shadow ---------- */
  C.htCard = (parent, x, y, w, h, cls = 'card') => {
    const cd = (window.DESIGN_SYSTEM && window.DESIGN_SYSTEM.cardDefaults) || {};
    const radius = cd.radius !== undefined ? Number(cd.radius) : 26;
    const shOffset = cd.halftone_offset !== undefined ? Number(cd.halftone_offset) : 18;
    const anchor = C.anchor(parent, x, y, 20);
    const shadow = el(anchor, 'div', 'ht-shadow', '', {
      position: 'absolute',
      left: (-w / 2 + shOffset) + 'px',
      top: (-h / 2 + shOffset) + 'px',
      width: w + 'px',
      height: h + 'px',
      borderRadius: radius + 'px',
      zIndex: 1,
    });
    const card = el(anchor, 'div', cls, '', {
      position: 'absolute',
      left: (-w / 2) + 'px',
      top: (-h / 2) + 'px',
      width: w + 'px',
      height: h + 'px',
      borderRadius: radius + 'px',
      zIndex: 2,
    });
    return { anchor, card, shadow };
  };

  /* ---------- Animated GIF Sticker with Configurable Shadow & Frame Accuracy ---------- */
  C.gifSticker = (parent, x, y, w, h, frames, { fps = 10, rot = 0, z = 30 } = {}) => {
    const cd = (window.DESIGN_SYSTEM && window.DESIGN_SYSTEM.cardDefaults) || {};
    const radius = cd.radius !== undefined ? Number(cd.radius) : 26;
    const borderW = cd.border_width !== undefined ? Number(cd.border_width) : 4;
    const borderColor = cd.border_color || '#111111';
    const shOffset = cd.halftone_offset !== undefined ? Number(cd.halftone_offset) : 18;
    const anchor = C.anchor(parent, x, y, z);
    const shadow = el(anchor, 'div', 'ht-shadow', '', {
      position: 'absolute',
      left: (-w / 2 + shOffset) + 'px',
      top: (-h / 2 + shOffset) + 'px',
      width: w + 'px',
      height: h + 'px',
      borderRadius: radius + 'px',
      zIndex: 1,
    });
    const card = el(anchor, 'div', 'card', '', {
      position: 'absolute',
      left: (-w / 2) + 'px',
      top: (-h / 2) + 'px',
      width: w + 'px',
      height: h + 'px',
      padding: '6px',
      background: '#FFFFFF',
      border: borderW > 0 ? `${borderW}px solid ${borderColor}` : 'none',
      borderRadius: radius + 'px',
      boxShadow: '0 20px 48px rgba(0,0,0,0.22)',
      overflow: 'hidden',
      zIndex: 2,
    });
    const img = el(card, 'img', '', '', {
      width: '100%',
      height: '100%',
      objectFit: 'contain',
      borderRadius: Math.max(0, radius - 8) + 'px',
      display: 'block',
    });
    if (E.preload && Array.isArray(frames)) {
      for (const src of frames) E.preload(src);
    }
    img.src = frames[0];
    return {
      anchor, card, shadow, img,
      update(lf) {
        if (lf < 0) return;
        const frameIdx = Math.floor((lf * fps) / 30) % frames.length;
        if (img.dataset.cur !== String(frameIdx)) {
          img.dataset.cur = String(frameIdx);
          img.src = frames[frameIdx];
        }
      }
    };
  };

  /* ---------- HUD label: "// comment" + heavy condensed caps, word-by-word slam ---------- */
  C.hud = (parent, x, y, { comment = '', words = [], size = 120, align = 'left', gap = 5 } = {}) => {
    const a = C.anchor(parent, x, y, 20);
    const n = el(a, 'div', 'hud', '', { fontSize: size + 'px' });
    if (align === 'center') {
      n.style.transform = 'translateX(-50%)';
      n.style.textAlign = 'center';
    }
    const c = comment ? el(n, 'span', 'c', '') : null;
    if (align === 'center' && c) {
      c.style.textAlign = 'center';
    }
    const ws = words.map((w) => el(n, 'span', 'hw' + (w.red ? ' red' : ''), w.t));
    return {
      a,
      update(lf) {
        if (c) c.textContent = C.typed(comment, lf, 1.6);
        ws.forEach((w, i) => {
          const L = lf - 3 - i * gap;
          if (L < 0) { w.style.visibility = 'hidden'; return; }
          w.style.visibility = 'visible';
          const sl = C.slam(L, 1.7);
          w.style.color = C.mix('#BDBAB2', words[i].red ? getAccent() : '#111111', clamp(L / 3));
          tf(w, { s: sl.s, o: sl.o, blur: sl.blur * 0.5 });
          w.style.transformOrigin = '50% 80%';
        });
      },
    };
  };

  /* ---------- odometer (slot-machine digits with carry + motion blur) ---------- */
  C.odo = (parent, { digits = 2, h = 100, lead = false, cls = '' } = {}) => {
    const n = el(parent, 'span', 'odo ' + cls, '', { height: h + 'px' });
    // glyph size is 84% of the slot so a flat-topped digit (5, 3) never gets clipped by overflow:hidden
    const fs = Math.round(h * 0.84);
    const cols = [];
    for (let i = digits - 1; i >= 0; i--) {
      const col = el(n, 'span', 'col', '', { fontSize: fs + 'px' });
      for (let d = 0; d <= 10; d++) el(col, 'span', '', String(d % 10), { height: h + 'px', lineHeight: h + 'px' });
      cols.push({ col, i, h });
    }
    let last = null, prevF = null, prevV = null;
    return {
      node: n,
      /** set(value, frame?) - pass the frame so the motion blur is a pure function of the timeline */
      set(v, f) {
        let vel = 0;
        if (f != null) {
          if (prevF === f - 1) vel = Math.abs(v - prevV);
        } else if (last != null) {
          vel = Math.abs(v - last);
        }
        if (f != null) { prevF = f; prevV = v; }
        last = v;
        for (const { col, i, h: hh } of cols) {
          const p = Math.pow(10, i);
          let pos;
          if (i === 0) pos = v % 10;
          else {
            const below = v % p;
            pos = Math.floor(v / p) % 10 + clamp(below - (p - 1));
          }
          col.style.transform = `translateY(${(-pos * hh).toFixed(2)}px)`;
          const moving = i === 0 ? vel : vel / p;
          col.style.filter = moving > 0.05 ? `blur(${Math.min(5, moving * 6).toFixed(2)}px)` : 'none';
          col.style.opacity = !lead && i > 0 && v < p - 0.5 ? 0 : 1;
          col.style.display = !lead && i > 0 && v < p - 1 ? 'none' : '';
        }
      },
    };
  };

  /* ---------- persistent step badge with 6 progress dots + radar ring ---------- */
  C.badge = (parent, x, y, num, total = 6) => {
    const a = C.anchor(parent, x, y, 30);
    const ring = E.svg(a, `
      <circle cx="200" cy="200" r="175" fill="none" stroke="${getAccent()}" stroke-width="5" stroke-dasharray="60 26" stroke-linecap="round"/>`,
      { width: 400, height: 400, viewBox: '0 0 400 400', style: 'position:absolute;left:-200px;top:-200px;overflow:visible' });
    const ripple = el(a, 'div', 'ripple', '', { left: '-130px', top: '-130px', width: '260px', height: '260px', borderWidth: '4px' });
    const b = C.centered(a, 240, 240, 'badge');
    el(b, 'div', 'n', String(num));
    const dots = el(b, 'div', 'dots');
    for (let i = 1; i <= total; i++) el(dots, 'i', i < num ? 'done' : i === num ? 'on' : '');
    return { a, b, ring, ripple };
  };
  /** badge choreography: pop at center w/ radar, then dock to (dx,dy) at scale ds */
  C.badgeUpdate = (B, lf, { dockAt = 40, dx = 0, dy = 0, ds = 0.3 } = {}) => {
    const p = C.pop(lf, { stiffness: 380, damping: 17, mass: 1 });
    const d = spring(lf - dockAt, SPR.dock);
    const tilt = interp(lf, [0, 6, 14], [-14, 4, 0], ease.outCubic);
    tf(B.a, { x: dx * d, y: dy * d, s: lerp(1, ds, d), r: tilt * (1 - d) });
    tf(B.b, { s: p.s, o: p.o });
    const rp = clamp((lf - 3) / 16);
    tf(B.ripple, { s: lerp(0.9, 2.1, ease.outCubic(rp)), o: lf < 3 ? 0 : (1 - rp) * 0.9 });
    tf(B.ring, { r: lf * 2.2, s: lerp(0.6, 1, ease.outBack(clamp(lf / 10))), o: clamp(lf / 4) * (1 - clamp((lf - dockAt + 6) / 6)) });
  };

  /* ---------- grunge rubber stamp ---------- */
  C.stamp = (parent, x, y, html, { size = 110, rot = -6, z = 35 } = {}) => {
    const a = C.anchor(parent, x, y, z);
    const s = el(a, 'div', 'stamp', html, { fontSize: size + 'px' });
    s.style.transform = 'translate(-50%,-50%)';
    const inner = el(a, 'div', 'abs'); // keep slot for future dust particles
    return {
      a,
      update(lf) {
        const sl = C.slam(lf, 2.4);
        tf(a, { s: sl.s, o: sl.o, r: rot + (1 - clamp(lf / 6)) * 6, blur: sl.blur * 0.4 });
      },
    };
  };

  /* ---------- SVG pipe/track: gray base + red fill + traveling pulse ---------- */
  C.pipe = (parent, d, { width = 22, z = 2 } = {}) => {
    const s = E.svg(parent, `
      <path class="base" d="${d}" fill="none" stroke="#E2DED5" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>
      <path class="fill" d="${d}" fill="none" stroke="${getAccent()}" stroke-width="${width * 0.42}" stroke-linecap="round" stroke-linejoin="round"/>
      <path class="pulse" d="${d}" fill="none" stroke="#FF7A5C" stroke-width="${width * 0.42}" stroke-linecap="round"/>`,
      { width: 1080, height: 1920, viewBox: '0 0 1080 1920', style: `position:absolute;left:0;top:0;z-index:${z};overflow:visible` });
    const [base, fill, pulse] = s.querySelectorAll('path');
    let L = 0;
    return {
      svg: s,
      update({ draw = 1, fillP = 0, pulseP = -1 } = {}) {
        if (!L) L = base.getTotalLength();
        base.style.strokeDasharray = `${L} ${L}`; base.style.strokeDashoffset = L * (1 - draw);
        fill.style.strokeDasharray = `${L} ${L}`; fill.style.strokeDashoffset = L * (1 - fillP);
        fill.style.opacity = fillP > 0.001 ? 1 : 0;
        const seg = 90;
        pulse.style.strokeDasharray = `${seg} ${L + seg}`;
        pulse.style.strokeDashoffset = -(pulseP * L - seg);
        pulse.style.opacity = pulseP >= 0 && pulseP <= 1 ? 1 : 0;
      },
    };
  };
  /** stroke-dashoffset draw-on for any svg path (annotations: circles, arrows, underlines) */
  C.draw = (path, p) => {
    const L = path.getTotalLength();
    path.style.strokeDasharray = `${L} ${L}`;
    path.style.strokeDashoffset = L * (1 - clamp(p));
  };

  /* ---------- cursor + click ripple ---------- */
  C.cursor = (parent) => {
    const a = C.anchor(parent, 0, 0, 60);
    E.svg(a, `<path d="M4 2 L4 46 L16 35 L25 56 L34 52 L25 32 L42 32 Z" fill="#111" stroke="#fff" stroke-width="4" stroke-linejoin="round"/>`,
      { width: 64, height: 64, viewBox: '0 0 64 64', style: 'position:absolute;left:-4px;top:-2px;filter:drop-shadow(0 6px 6px rgba(0,0,0,.3))' });
    const rip = el(a, 'div', 'ripple', '', { left: '-40px', top: '-40px', width: '80px', height: '80px' });
    return {
      a,
      /** path: [{f, x, y}] keyframes (bezier-eased with arc); clicks: [frames] */
      update(lf, path, clicks = []) {
        let x = path[0].x, y = path[0].y;
        for (let i = 1; i < path.length; i++) {
          const A = path[i - 1], B = path[i];
          if (lf >= A.f) {
            const t = ease.inOutCubic(clamp((lf - A.f) / (B.f - A.f)));
            const mx = (A.x + B.x) / 2, my = (A.y + B.y) / 2;
            const nx = -(B.y - A.y) * 0.25, ny = (B.x - A.x) * 0.25; // perpendicular offset = curved path
            [x, y] = C.bez([A.x, A.y], [lerp(A.x, mx, 0.6) + nx, lerp(A.y, my, 0.6) + ny], [lerp(B.x, mx, 0.6) + nx * 0.4, lerp(B.y, my, 0.6) + ny * 0.4], [B.x, B.y], t);
          }
        }
        let press = 1, ro = 0, rs = 0;
        for (const c of clicks) {
          const L = lf - c;
          if (L >= -2 && L < 6) press = Math.min(press, interp(L, [-2, 1, 6], [1, 0.82, 1], ease.outCubic));
          if (L >= 0 && L < 16) { ro = 1 - L / 16; rs = lerp(0.3, 1.8, ease.outCubic(L / 16)); }
        }
        tf(a, { x, y, s: press, o: 1 });
        tf(rip, { s: rs, o: ro });
        return { x, y };
      },
    };
  };
  /** press feedback for a button that gets clicked at frame c */
  C.press = (lf, c) => (lf >= c - 1 && lf < c + 8 ? interp(lf - c, [-1, 1, 8], [1, 0.92, 1], ease.outCubic) : 1);

  /* ---------- viewfinder corner brackets ---------- */
  C.brackets = (parent, x, y, w, h, { len = 56, th = 8, color = getAccent() } = {}) => {
    const a = C.anchor(parent, x, y, 25);
    const cs = [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sy]) => {
      const c = el(a, 'div', 'abs', '', { width: len + 'px', height: len + 'px', left: (sx < 0 ? -w / 2 : w / 2 - len) + 'px', top: (sy < 0 ? -h / 2 : h / 2 - len) + 'px',
        [sy < 0 ? 'borderTop' : 'borderBottom']: `${th}px solid ${color}`, [sx < 0 ? 'borderLeft' : 'borderRight']: `${th}px solid ${color}` });
      return { c, sx, sy };
    });
    return {
      a,
      update(lf) {
        const p = spring(lf, SPR.pop);
        for (const { c, sx, sy } of cs) tf(c, { x: sx * 70 * (1 - p), y: sy * 70 * (1 - p), o: clamp(lf / 3) });
      },
    };
  };

  /* ---------- halftone dot wipe (global overlay canvas) ---------- */
  C.halftone = (stage, wipes) => {
    if (!Array.isArray(wipes) || !wipes.length) return;
    const cv = el(stage, 'canvas', 'layer', '', { zIndex: 45, display: 'none' });
    cv.width = 1080; cv.height = 1920;
    const g = cv.getContext('2d');
    const S = 34, maxR = S * 0.76, ramp = 520;
    let wasVisible = false;
    E.global((f) => {
      const w = wipes.find((w) => f >= w.f && f < w.f + (w.inDur || 9) + (w.hold || 2) + (w.outDur || 8));
      if (!w) {
        if (wasVisible) {
          g.clearRect(0, 0, 1080, 1920);
          cv.style.display = 'none';
          wasVisible = false;
        }
        return;
      }
      if (!wasVisible) {
        cv.style.display = '';
        wasVisible = true;
      }
      g.clearRect(0, 0, 1080, 1920);
      const inD = w.inDur || 9, hold = w.hold || 2, outD = w.outDur || 8;
      const lf = f - w.f;
      const far = Math.hypot(Math.max(w.ox, 1080 - w.ox), Math.max(w.oy, 1920 - w.oy)) + ramp;
      g.fillStyle = '#0E0E0E';
      for (let y = S / 2; y < 1920 + S; y += S) {
        for (let x = S / 2; x < 1080 + S; x += S) {
          const d = Math.hypot(x - w.ox, y - w.oy);
          let r;
          if (lf < inD) { const R = ease.inCubic(lf / inD) * far; r = clamp((R - d) / ramp) * maxR; }
          else if (lf < inD + hold) r = maxR;
          else { const R = ease.outCubic((lf - inD - hold) / outD) * far; r = (1 - clamp((R - d) / ramp)) * maxR; }
          if (r > 0.6) { g.beginPath(); g.arc(x, y, r, 0, 6.2832); g.fill(); }
        }
      }
    });
  };

  /* ---------- mockups ---------- */
  C.win = (parent, x, y, w, h, { title = '', dark = false, z = 5 } = {}) => {
    const a = C.anchor(parent, x, y, z);
    const n = C.centered(a, w, h, 'win' + (dark ? ' dark' : ''));
    el(n, 'div', 'bar', `<i class="dot"></i><i class="dot y"></i><i class="dot g"></i><span style="margin-left:14px">${title}</span>`);
    const body = el(n, 'div', '', '', { position: 'relative', height: h - 64 + 'px' });
    return { a, n, body };
  };
  C.phone = (parent, x, y, w = 380, h = 780, z = 5) => {
    const a = C.anchor(parent, x, y, z);
    const n = C.centered(a, w, h, '', '');
    Object.assign(n.style, { background: '#111', borderRadius: '64px', padding: '14px', boxShadow: 'var(--shadow-hi)' });
    const scr = el(n, 'div', '', '', { position: 'relative', width: '100%', height: '100%', borderRadius: '52px', overflow: 'hidden', background: '#fff' });
    el(n, 'div', 'abs', '', { left: '50%', top: '30px', width: '110px', height: '32px', marginLeft: '-55px', borderRadius: '20px', background: '#111', zIndex: 5 });
    return { a, n, scr };
  };
  C.folderSVG = (label = '', w = 300) => `
    <svg width="${w}" height="${w * 0.78}" viewBox="0 0 300 234" style="overflow:visible">
      <path d="M10 30 Q10 14 26 14 H110 Q122 14 128 24 L136 36 H274 Q290 36 290 52 V210 Q290 226 274 226 H26 Q10 226 10 210 Z" fill="#3D8EEA"/>
      <path d="M10 70 Q10 56 26 56 H274 Q290 56 290 70 V210 Q290 226 274 226 H26 Q10 226 10 210 Z" fill="#62AEFA"/>
      ${label ? `<rect x="70" y="118" width="160" height="44" rx="10" fill="#fff" opacity=".95"/><text x="150" y="148" text-anchor="middle" font-family="Mono" font-size="22" font-weight="700" fill="#2C6FC2">${label}</text>` : ''}
    </svg>`;
  C.fileSVG = (name, color = getAccent()) => `
    <svg width="150" height="180" viewBox="0 0 150 180">
      <path d="M8 8 H104 L142 46 V172 H8 Z" fill="#fff" stroke="#111" stroke-width="5" stroke-linejoin="round"/>
      <path d="M104 8 V46 H142" fill="#EEE" stroke="#111" stroke-width="5" stroke-linejoin="round"/>
      <rect x="24" y="70" width="80" height="9" rx="4" fill="#DDD"/><rect x="24" y="90" width="100" height="9" rx="4" fill="#DDD"/><rect x="24" y="110" width="60" height="9" rx="4" fill="#DDD"/>
      <rect x="18" y="134" width="114" height="30" rx="8" fill="${color}"/>
      <text x="75" y="155" text-anchor="middle" font-family="Mono" font-size="17" font-weight="800" fill="#fff">${name}</text>
    </svg>`;
  C.checkSVG = (size = 44, color = '#fff') =>
    `<svg width="${size}" height="${size}" viewBox="0 0 44 44"><path class="ck" d="M10 23 L19 32 L35 13" fill="none" stroke="${color}" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`;

  /** step card: black number tile, bold title, mono "// sub", small icon */
  C.stepCard = (parent, x, y, n, title, sub, { w = 400, h = 150 } = {}) => {
    const a = C.anchor(parent, x, y, 10);
    const c = C.centered(a, w, h, 'card');
    const tile = el(c, 'div', 'abs center', '', { left: '22px', top: (h - 92) / 2 + 'px', width: '92px', height: '92px', borderRadius: '20px', background: '#111', color: '#fff', fontFamily: 'Hud', fontSize: '62px' });
    const num = el(tile, 'div', 'abs center', String(n), { inset: 0 });
    const ck = el(tile, 'div', 'abs center', C.checkSVG(64), { inset: 0, opacity: 0 });
    el(c, 'div', 'abs', `<div style="font-weight:700;font-size:40px;letter-spacing:-.02em">${title}</div><div class="sub" style="margin-top:4px">// ${sub}</div>`, { left: '134px', top: (h - 86) / 2 + 'px' });
    return { a, c, tile, num, ck, path: ck.querySelector('path') };
  };

  /* ---------- particles ---------- */
  C.confetti = (parent, x, y, n = 26, seed = 7, colors = [getAccent(), '#111111', '#F7D53C', getAccent()], opts = {}) => {
    const a = C.anchor(parent, x, y, 45);
    const R = rng(seed);
    const radial = Boolean(opts && opts.radial);
    const ps = Array.from({ length: n }, (_, i) => {
      const ang = radial
        ? (i / n) * Math.PI * 2 + (R() - 0.5) * 0.36
        : -Math.PI / 2 + (R() - 0.5) * 2.2;
      const sp = radial ? (24 + R() * 44) : (18 + R() * 26);
      const baseX = radial ? Math.cos(ang) * (240 + R() * 190) : 0;
      const baseY = radial ? Math.sin(ang) * (150 + R() * 180) : 0;
      const sq = R() > 0.34;
      const w = (radial ? (sq ? 20 : 16) + R() * 14 : (sq ? 14 : 12) + R() * 10);
      const h = (radial ? (sq ? 10 : 16) + R() * 8 : (sq ? 8 : 12) + R() * 6);
      const node = el(a, 'div', 'abs', '', { width: w.toFixed(1) + 'px', height: h.toFixed(1) + 'px', background: colors[i % colors.length], borderRadius: sq ? '3px' : '50%' });
      return { node, baseX, baseY, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, vr: (R() - 0.5) * 46, r0: R() * 360 };
    });
    return {
      a,
      update(lf) {
        for (const p of ps) {
          if (lf < 0) { p.node.style.visibility = 'hidden'; continue; }
          const t = lf, drag = (1 - Math.pow(radial ? 0.92 : 0.9, t)) / (radial ? 0.08 : 0.1);
          const fade = radial ? (clamp(t / 1.8) * (1 - clamp((t - 28) / 18))) : (1 - clamp((t - 18) / 10));
          tf(p.node, {
            x: p.baseX + p.vx * drag,
            y: p.baseY + p.vy * drag + (radial ? 0.65 : 0.9) * t * t * 0.5,
            r: p.r0 + p.vr * t,
            o: fade,
          });
        }
      },
    };
  };

  /* ---------- live waveform ---------- */
  C.wave = (parent, w, h, bars = 28, color = getAccent()) => {
    const n = el(parent, 'div', '', '', { display: 'flex', alignItems: 'center', gap: '5px', width: w + 'px', height: h + 'px' });
    const bs = Array.from({ length: bars }, () => el(n, 'i', '', '', { display: 'block', flex: '1', background: color, borderRadius: '4px' }));
    return {
      n,
      update(f, amp = 1) {
        bs.forEach((b, i) => {
          const v = 0.18 + 0.82 * Math.abs(E.noise(i * 3.1, f * 0.22 + i * 0.37)) * amp;
          b.style.height = (h * clamp(v, 0.08, 1)).toFixed(1) + 'px';
        });
      },
    };
  };

  /* ---------- torn receipt edge (top zig-zag) ---------- */
  C.tornClip = (teeth = 26, depth = 14, seed = 2) => {
    const R = rng(seed), pts = [];
    for (let i = 0; i <= teeth; i++) {
      const x = (i / teeth) * 100;
      pts.push(`${x.toFixed(2)}% ${(i % 2 ? depth * (0.6 + R() * 0.6) : R() * 3).toFixed(1)}px`);
    }
    return `polygon(${pts.join(',')}, 100% 100%, 0% 100%)`;
  };
})();
