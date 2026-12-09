/* components_ru.js - extensions built ON TOP of components.js, same language, same physics.
 * New elements for the "how I build this reel" story:
 *   C.terminal   - dark shell window with typed log lines + progress bar
 *   C.beatTable  - beat-sheet table that fills row by row
 *   C.filmstrip  - row of rendered frame thumbnails popping in
 *   C.meter      - radial motion-score gauge (Oswald 700 number in the middle)
 *   C.codeWindow - dark code editor with syntax colors, line by line
 * Rules kept: everything is a pure function of the frame, springs only, no CSS animation.
 */
(function () {
  const { el, tf, spring, SPR, clamp, lerp, interp, ease, rng, noise } = E;
  const C = window.C;
  const RED = window.THEME ? window.THEME.accent : '#FD3820';

  /* ---------- dark terminal / log window ---------- */
  C.terminal = (parent, x, y, w, h, { title = 'terminal', z = 8, pad = 28 } = {}) => {
    const a = C.anchor(parent, x, y, z);
    const n = C.centered(a, w, h, 'win dark');
    el(n, 'div', 'bar', `<i class="dot"></i><i class="dot y"></i><i class="dot g"></i><span style="margin-left:14px;font-size:23px;font-family:Mono;font-weight:500">${title}</span>`);
    const body = el(n, 'div', '', '', { position: 'relative', height: h - 64 + 'px', padding: pad + 'px ' + (pad + 4) + 'px', overflow: 'hidden' });
    return { a, n, body };
  };

  /** log line: returns node; caller reveals it by count, types by characters */
  C.logLine = (body, text, { y = 0, color = '#9C9C9C', size = 24, weight = 500, arrow = false, indent = 0 } = {}) => {
    const n = el(body, 'div', 'abs', '', {
      left: (18 + indent) + 'px', right: '18px', top: y + 'px', fontFamily: 'Mono',
      fontSize: size + 'px', lineHeight: (size + 14) + 'px', color, fontWeight: weight, whiteSpace: 'pre',
    });
    n.dataset.txt = text;
    n.dataset.arrow = arrow ? '1' : '';
    return n;
  };

  /* ---------- beat-sheet table: header + rows that fill in ----------
   * Two-line rows (phrase on top, event below in mono) so long Russian phrases never collide. */
  C.beatTable = (parent, x, y, w, rows, { z = 8, rh = 86, hh = 60 } = {}) => {
    const h = hh + rows.length * rh + 12;
    const a = C.anchor(parent, x, y, z);
    const card = C.centered(a, w, h, 'card');
    const pad = 26;
    const cNum = pad, cFrame = pad + 62, cText = pad + 150;
    // header strip
    const hd = el(card, 'div', 'abs', '', { left: 0, top: 0, right: 0, height: hh + 'px', background: '#F1EFE9', borderBottom: '2px solid rgba(0,0,0,.06)', borderTopLeftRadius: '20px', borderTopRightRadius: '20px' });
    [['№', cNum], ['КАДР', cFrame], ['ФРАЗА / СОБЫТИЕ', cText]].forEach(([t, lx]) => {
      el(hd, 'div', 'abs mono', t, { left: lx + 'px', top: '16px', fontSize: '20px', color: '#8C8980', fontWeight: 700, letterSpacing: '.06em' });
    });
    const rowNodes = rows.map((r, i) => {
      const top = hh + i * rh;
      const rn = el(card, 'div', 'abs', '', { left: 0, right: 0, top: top + 'px', height: rh + 'px' });
      const bar = el(rn, 'div', 'abs', '', { left: '0', top: '16px', bottom: '16px', width: '6px', background: RED, borderRadius: '0 4px 4px 0', opacity: 0 });
      el(rn, 'div', 'abs', String(i + 1), { left: cNum + 'px', top: '20px', fontFamily: 'Hud', fontWeight: 700, fontSize: '44px', lineHeight: '1', color: '#111' });
      el(rn, 'div', 'abs mono', r.f, { left: cFrame + 'px', top: '26px', fontSize: '24px', fontWeight: 700, color: RED });
      const txt = el(rn, 'div', 'abs', '', { left: cText + 'px', right: (pad + 8) + 'px', top: '15px' });
      el(txt, 'div', '', r.p, { fontSize: '29px', fontWeight: 700, letterSpacing: '-.015em', color: '#111', lineHeight: '34px' });
      el(txt, 'div', 'mono', r.e, { fontSize: '20px', color: '#8C8980', fontWeight: 500, marginTop: '2px' });
      const sep = el(card, 'div', 'abs', '', { left: '26px', right: '26px', top: (top + rh) + 'px', height: '2px', background: 'rgba(0,0,0,.055)', opacity: 0 });
      const hl = el(rn, 'div', 'abs', '', { left: 0, right: 0, top: 0, bottom: 0, background: '#FFF6F3', opacity: 0, zIndex: -1 });
      return { rn, bar, sep, hl, top };
    });
    return {
      a, card, rows: rowNodes,
      update(lf, f0 = 10, stag = 8) {
        rowNodes.forEach((R, i) => {
          const L = lf - f0 - i * stag;
          const p = spring(L, SPR.snappy);
          tf(R.rn, { x: -34 * (1 - p), o: clamp(L / 3) });
          R.hl.style.opacity = L >= 0 && L < stag + 6 ? 1 : 0;
          tf(R.bar, { o: clamp(L / 4), sx: clamp(L / 6), sy: 1 });
          tf(R.sep, { o: clamp((L - 4) / 6) });
        });
      },
    };
  };

  /* ---------- filmstrip: rendered frame thumbnails ---------- */
  C.filmstrip = (parent, x, y, w, n, { h = 150, gap = 10, z = 9, seed = 5 } = {}) => {
    const a = C.anchor(parent, x, y, z);
    const fw = (w - (n - 1) * gap) / n;
    const R = rng(seed);
    const frames = Array.from({ length: n }, (_, i) => {
      const f = el(a, 'div', 'abs', '', {
        left: (-w / 2 + i * (fw + gap)) + 'px', top: (-h / 2) + 'px', width: fw + 'px', height: h + 'px',
        borderRadius: '10px', overflow: 'hidden', background: '#F4F2EE', boxShadow: '0 10px 20px rgba(30,20,10,.16)',
        border: '2px solid rgba(0,0,0,.07)',
      });
      // tiny abstract frame: dot grid hint + a red block + ink bar, varying per frame
      el(f, 'div', 'abs', '', { left: 0, top: 0, right: 0, height: (36 + R() * 26) + '%', background: i % 4 === 0 ? RED : '#1B1B1C', opacity: .92 });
      el(f, 'div', 'abs', '', { left: '12%', right: (20 + R() * 40) + '%', top: (52 + R() * 12) + '%', height: '9%', background: '#111', borderRadius: '2px' });
      el(f, 'div', 'abs', '', { left: '12%', right: (40 + R() * 30) + '%', top: (68 + R() * 10) + '%', height: '7%', background: '#B9B5AC', borderRadius: '2px' });
      el(f, 'div', 'abs mono', String(i + 1).padStart(3, '0'), { right: '6px', bottom: '4px', fontSize: '12px', color: '#8C8980', fontWeight: 700 });
      return f;
    });
    return { a, frames };
  };

  /* ---------- radial motion-score meter ---------- */
  C.meter = (parent, x, y, { r = 120, z = 20, label = 'MOTION SCORE' } = {}) => {
    const a = C.anchor(parent, x, y, z);
    const R = r, C_ = 2 * Math.PI * (R - 12);
    const svg = E.svg(a, `
      <circle cx="${R + 14}" cy="${R + 14}" r="${R - 12}" fill="none" stroke="#E2DED5" stroke-width="20" stroke-linecap="round"/>
      <circle class="arc" cx="${R + 14}" cy="${R + 14}" r="${R - 12}" fill="none" stroke="${RED}" stroke-width="20"
        stroke-linecap="round" transform="rotate(-90 ${R + 14} ${R + 14})"/>`,
      { width: R * 2 + 28, height: R * 2 + 28, viewBox: `0 0 ${R * 2 + 28} ${R * 2 + 28}`, style: `position:absolute;left:${-R - 14}px;top:${-R - 14}px;overflow:visible` });
    const arc = svg.querySelector('.arc');
    arc.style.strokeDasharray = `${C_} ${C_}`;
    const num = el(a, 'div', 'abs center', '', {
      left: '-100px', top: '-74px', width: '200px', height: '120px',
      fontFamily: 'Hud', fontWeight: 700, fontSize: '104px', lineHeight: '1', color: '#111',
    });
    el(a, 'div', 'abs mono center', label, {
      left: '-140px', top: '62px', width: '280px', fontSize: '19px', color: '#8C8980', fontWeight: 700, letterSpacing: '.08em',
    });
    return {
      a,
      update(p, val) {
        arc.style.strokeDashoffset = String(C_ * (1 - clamp(p)));
        num.textContent = val;
      },
    };
  };

  /* ---------- code editor window ---------- */
  C.codeWindow = (parent, x, y, w, h, { title = 'scenes.js', z = 8 } = {}) => {
    const a = C.anchor(parent, x, y, z);
    const n = C.centered(a, w, h, 'win dark');
    el(n, 'div', 'bar', `<i class="dot"></i><i class="dot y"></i><i class="dot g"></i><span style="margin-left:14px;font-size:23px;font-family:Mono;font-weight:500">${title}</span>`);
    const body = el(n, 'div', '', '', { position: 'relative', height: h - 64 + 'px', overflow: 'hidden', padding: '22px 0' });
    return { a, n, body };
  };

  /** one code line: gutter number + html body. Returns node (hidden until revealed). */
  C.codeLine = (body, n, html, { top = 0, indent = 0, gutter = 46 } = {}) => {
    const row = el(body, 'div', 'abs', '', { left: 0, right: 0, top: top + 'px', height: '34px' });
    el(row, 'div', 'abs mono', String(n), { left: '0px', width: gutter + 'px', textAlign: 'right', top: '1px', fontSize: '20px', color: '#4A4A4C', fontWeight: 500 });
    el(row, 'div', 'abs', '', { left: (gutter + 18) + 'px', right: '16px', top: '0px', fontFamily: 'Mono', fontSize: '21px', lineHeight: '30px', color: '#D8D8D8', whiteSpace: 'pre', paddingLeft: indent * 18 + 'px' }).innerHTML = html;
    return row;
  };

  /* ---------- mini preview card that animates a spring (proof: code -> motion) ---------- */
  C.springPreview = (parent, x, y, w, h, { z = 10 } = {}) => {
    const a = C.anchor(parent, x, y, z);
    const n = C.centered(a, w, h, '', '');
    Object.assign(n.style, {
      background: '#F4F2EE', borderRadius: '22px', overflow: 'hidden',
      boxShadow: '0 24px 44px rgba(30,20,10,.22)', border: '2px solid rgba(0,0,0,.08)',
      backgroundImage: 'radial-gradient(rgba(0,0,0,.075) 1.4px, transparent 1.6px)', backgroundSize: '30px 30px',
    });
    el(n, 'div', 'abs mono', '// preview', { left: '16px', top: '12px', fontSize: '17px', color: '#9A978F', fontWeight: 500 });
    const tile = el(n, 'div', 'abs', '', {
      left: '50%', top: '50%', width: '84px', height: '84px', marginLeft: '-42px', marginTop: '-42px',
      background: RED, borderRadius: '18px', boxShadow: '0 14px 26px rgba(253,56,32,.35)',
    });
    return {
      a, n,
      update(lf, start = 0) {
        const p = spring(lf - start, SPR.pop);
        const q = spring(lf - start - 18, SPR.wobble);
        tf(tile, { s: p.s, o: clamp((lf - start) / 2), r: (1 - q) * -24 + noise(4, (lf - start) * 0.03) * 2 });
      },
    };
  };
})();
