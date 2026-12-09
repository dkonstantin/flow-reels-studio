/* scenes_a.js - S1 Hook (Confidence & Hallucination), S2 Probability & Autocomplete
 * Strict Zero Micro-Text Standard: all fonts >= 34px!
 * Compositional rhythm: Solo Punch (Capslock 110px), Duo (2 large 900px plates).
 */
(function () {
  const { el, tf, spring, SPR, clamp, lerp, interp, ease, sec, idle, shake, sfx, noise } = E;
  const ACCENT = window.THEME ? window.THEME.accent : '#FD3820';
  const RED = ACCENT;

  /** Camera helper with shake support */
  E.cam = (root, bg = 'bg-paper') => {
    el(root, 'div', bg);
    return el(root, 'div', 'layer');
  };
  E.camShake = (cam, lf, impacts, amp = 14) => {
    let x = 0, y = 0;
    for (const i of impacts) { const s = shake(lf - i, amp, 10, i); x += s.x; y += s.y; }
    tf(cam, { x, y });
  };

  /* ===================== S1 HOOK (AI Chat & Confidence -> Hallucination) ===================== */
  /* Frames: 0 to 148 (Duration ~4.9s). Audio:
   * 0..70: "Нейросеть только что соврала тебе."
   * 72..145: "И сделала это с уверенностью сто процентов."
   */
  E.scene({
    id: 's1_hook', start: 0, end: 148,
    build(root, S) {
      root.style.zIndex = 4;
      S.wrap = el(root, 'div', 'layer');
      S.bgNode = el(S.wrap, 'div', 'bg-paper');
      S.cam = el(S.wrap, 'div', 'layer');

      // Giant Chat window with halftone drop shadow: w: 900, h: 640, centered at x: 540, y: 930
      const w = 900, h = 640;
      const { anchor: chatAnchor, card: chatWin, shadow: chatShadow } = C.htCard(S.cam, 540, 930, w, h, 'win dark');
      S.chatAnchor = chatAnchor;
      S.chatWin = chatWin;
      S.chatShadow = chatShadow;

      // Window header bar - font 36px Bebas
      el(S.chatWin, 'div', 'bar', `
        <div style="display:flex;align-items:center;gap:12px">
          <i class="dot"></i><i class="dot y"></i><i class="dot g"></i>
        </div>
        <div class="bebas-bold" style="flex:1;text-align:center;font-size:38px;letter-spacing:2px;color:#EEE">
          ДИАЛОГ С НЕЙРОСЕТЬЮ
        </div>
        <div style="width:60px"></div>
      `);

      const body = el(S.chatWin, 'div', '', '', {
        position: 'relative', height: (h - 68) + 'px', padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: '18px'
      });

      // User prompt message bubble - font 36px bold
      S.userBubble = el(body, 'div', '', `
        <div style="background:#2C2C2E;padding:18px 26px;border-radius:20px 20px 4px 20px;color:#FFF;font-size:36px;font-weight:700;line-height:44px;border:2px solid #3A3A3C">
          «Расскажи факт про Эйнштейна»
        </div>
      `, { alignSelf: 'flex-end', maxWidth: '90%' });

      // AI response bubble - font 36px bold
      S.aiBubble = el(body, 'div', '', `
        <div class="ai-text" style="background:#1F1F21;padding:20px 26px;border-radius:20px 20px 20px 4px;color:#EEE;font-size:36px;font-weight:600;line-height:46px;border:2px solid #333;position:relative">
        </div>
      `, { alignSelf: 'flex-start', maxWidth: '98%' });

      // Confidence Meter Bar at bottom of window - font 36px
      S.meterBox = el(body, 'div', '', `
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
          <span class="bebas-bold" style="font-size:38px;color:#BBB;letter-spacing:1px">УВЕРЕННОСТЬ МОДЕЛИ:</span>
          <b class="meter-val bebas-bold" style="font-size:48px;color:#28C840;letter-spacing:1px">0%</b>
        </div>
        <div style="height:22px;background:#2A2A2C;border-radius:11px;overflow:hidden;position:relative;border:2px solid #3C3C3E">
          <div class="meter-fill" style="height:100%;width:0%;background:linear-gradient(90deg,#28C840 0%,#FD3820 100%);border-radius:11px"></div>
        </div>
      `, { marginTop: 'auto', paddingTop: '10px', borderTop: '2px solid #28282A' });

      // Big red stamp: ГАЛЛЮЦИНАЦИЯ - size 105px Bebas Cyrillic, centered at x: 540, y: 920
      S.stamp = C.stamp(S.cam, 540, 920, 'ГАЛЛЮЦИНАЦИЯ', { size: 105, rot: -8, z: 45 });

      // Bottom-left status card beside character: w: 380, h: 90, at x: 280, y: 1460
      const { anchor: statAnchor, card: statCard } = C.htCard(S.cam, 280, 1460, 380, 90, 'card');
      S.statAnchor = statAnchor;
      S.statCard = statCard;
      S.statCard.style.display = 'flex';
      S.statCard.style.alignItems = 'center';
      S.statCard.style.justifyContent = 'center';
      S.statCard.innerHTML = `
        <div class="bebas-bold" style="font-size:46px;color:#FD3820;letter-spacing:2px;text-align:center">
          100% ФЕЙК
        </div>
      `;

      // Sound triggers
      sfx(2, 'whoosh', 0.8);
      sfx(10, 'pop', 0.7);
      sfx(22, 'pop', 0.8);
      sfx(72, 'pop', 0.9);
      sfx(74, 'slam', 1.4);
      sfx(75, 'stamp', 1.2);
    },
    update(lf, f, S) {
      E.camShake(S.cam, lf, [74], 18);

      const idl = idle(lf, 12, 1.8);
      const exP = clamp((lf - 138) / 10);
      const exY = -350 * Math.pow(exP, 2);
      const exO = 1 - exP;

      // 1. Entrance toss of chat window
      const t = C.toss(lf - 2, { fromX: 0, fromY: 600, rot0: -5, rot1: 0 });
      tf(S.chatAnchor, {
        x: t.x + idl.x, y: t.y + idl.y + exY, r: t.r + idl.r, s: t.s, o: t.o * exO
      });

      // 2. User bubble pops in at lf: 8
      const uP = spring(lf - 8, SPR.pop);
      tf(S.userBubble, { s: Math.max(0, uP), o: clamp((lf - 8) / 3) });

      // 3. AI bubble text typing starts at lf: 22
      const fullAiText = '«В 1934 году Эйнштейн открыл квантовый двигатель вместе с Чарли Чаплином в Берлине…»';
      const aiNode = S.aiBubble.querySelector('.ai-text');
      if (lf >= 22) {
        const typedCount = Math.floor((lf - 22) * 2.2);
        aiNode.textContent = fullAiText.slice(0, typedCount);
        tf(S.aiBubble, { o: 1 });
      } else {
        aiNode.textContent = '';
        tf(S.aiBubble, { o: 0 });
      }

      // 4. Confidence meter rises 0% -> 100% from lf: 35 to 70
      const meterFill = S.meterBox.querySelector('.meter-fill');
      const meterVal = S.meterBox.querySelector('.meter-val');
      if (lf >= 35) {
        const p = clamp((lf - 35) / 35);
        const curVal = Math.round(p * 100);
        meterFill.style.width = curVal + '%';
        meterVal.textContent = curVal + '%';
        if (curVal > 80) meterVal.style.color = '#FD3820';
      } else {
        meterFill.style.width = '0%';
        meterVal.textContent = '0%';
      }

      // 5. Stamp slam at lf: 74 (around f: 74)
      if (lf >= 74) {
        S.stamp.update(lf - 74);
        S.userBubble.style.filter = 'blur(2px) grayscale(0.5)';
        S.aiBubble.style.filter = 'blur(2px) grayscale(0.5)';

        // Bottom-left status card pops cleanly beside presenter on stamp impact
        const statP = spring(lf - 74, SPR.pop);
        tf(S.statAnchor, {
          x: idl.x, y: idl.y, r: -2 + idl.r, s: Math.max(0, statP), o: clamp((lf - 74) / 2) * exO
        });
      } else {
        S.userBubble.style.filter = 'none';
        S.aiBubble.style.filter = 'none';
        tf(S.stamp.a, { o: 0 });
        tf(S.statAnchor, { o: 0 });
      }
    }
  });

  /* ===================== S2 PROBABILITY & AUTOCOMPLETE ===================== */
  /* Frames: 146 to 425 (Duration ~9.3s). Audio:
   * 150..230: "Внутри неё ноль реальных знаний."
   * 235..325: "Она просто угадывает следующее слово по вероятности —"
   * 330..420: "как автодополнение в телефоне, только в миллиард раз мощнее."
   */
  E.scene({
    id: 's2_probability', start: 146, end: 405,
    build(root, S) {
      root.style.zIndex = 5;
      S.wrap = el(root, 'div', 'layer');
      S.bgNode = el(S.wrap, 'div', 'bg-paper');
      S.cam = el(S.wrap, 'div', 'layer');

      /* ---------- PHASE 1 (lf: 0..85): АРХЕТИП 1 — СОЛО-ПАНЧ + 0% ФАКТОВ СТИКЕР ---------- */
      // Solo Punch Top Title Card (w: 900, h: 140, centered at x: 540, y: 590)
      const { anchor: punchAnchor, card: punchCard } = C.htCard(S.cam, 540, 590, 900, 140, 'card');
      S.punchAnchor = punchAnchor;
      S.punchCard = punchCard;
      S.punchCard.style.background = '#141416';
      S.punchCard.style.color = '#FFF';
      S.punchCard.style.display = 'flex';
      S.punchCard.style.alignItems = 'center';
      S.punchCard.style.justifyContent = 'center';
      S.punchCard.style.padding = '18px 36px';
      S.punchCard.style.border = '4px solid #28282C';
      S.punchCard.innerHTML = `
        <div class="bebas-bold" style="font-size:74px;line-height:1;color:#FD3820;letter-spacing:3px;text-align:center;text-shadow:0 0 30px rgba(253,56,32,0.4)">
          ВНУТРИ НОЛЬ ЗНАНИЙ
        </div>
      `;

      // Animated 0% Facts Robot GIF Sticker (300x300) centered at x: 540, y: 855 (strictly 0 deg)
      const factsFrames = Array.from({ length: 9 }, (_, i) => `assets/gifs/facts0/f_${i}.png`);
      S.factsSticker = C.gifSticker(S.cam, 540, 855, 300, 300, factsFrames, { fps: 10, z: 35 });

      // Stamped tape badge underneath robot: w: 640, h: 80, at x: 540, y: 1090 (strictly 0 deg)
      const { anchor: factsBadgeAnchor, card: factsBadgeCard } = C.htCard(S.cam, 540, 1090, 640, 80, 'card');
      S.factsBadge = { anchor: factsBadgeAnchor, card: factsBadgeCard };
      S.factsBadge.card.style.background = '#FFF';
      S.factsBadge.card.style.border = '3px solid #FD3820';
      S.factsBadge.card.style.display = 'flex';
      S.factsBadge.card.style.alignItems = 'center';
      S.factsBadge.card.style.justifyContent = 'center';
      S.factsBadge.card.innerHTML = `
        <div class="bebas-bold" style="font-size:44px;color:#FD3820;letter-spacing:2px;text-align:center">
          [ 0.0% РЕАЛЬНЫХ ФАКТОВ ]
        </div>
      `;

      /* ---------- PHASE 2 (lf: 90..180): АРХЕТИП 2 — ДУЭТ & GIF STICKERS ---------- */
      // Robot Pinocchio with dice GIF sticker (280x280) placed cleanly BELOW the top card at y: 1040
      const robotFrames = Array.from({ length: 9 }, (_, i) => `assets/gifs/robot/f_${i}.png`);
      S.robotSticker = C.gifSticker(S.cam, 540, 1040, 280, 280, robotFrames, { fps: 10, z: 35 });

      // Phone Autocomplete GIF sticker (260x260) placed at x: 240
      const phoneFrames = Array.from({ length: 9 }, (_, i) => `assets/gifs/phone/f_${i}.png`);
      S.phoneSticker = C.gifSticker(S.cam, 240, 880, 260, 260, phoneFrames, { fps: 10, z: 35 });

      // Plate A (Top): 900x200 at x: 540, y: 700 (spans y: 600..800)
      const { anchor: duoTopAnchor, card: duoTopCard } = C.htCard(S.cam, 540, 700, 900, 200, 'card');
      S.duoTopAnchor = duoTopAnchor;
      S.duoTopCard = duoTopCard;
      S.duoTopCard.style.padding = '22px 36px';
      S.duoTopCard.style.display = 'flex';
      S.duoTopCard.style.alignItems = 'center';
      S.duoTopCard.style.justifyContent = 'space-between';
      S.duoTopCard.style.border = '3px solid #E0DDD4';
      S.duoTopCard.innerHTML = `
        <div class="bebas-bold" style="font-size:52px;color:#111;letter-spacing:1px">
          1. УГАДЫВАНИЕ СЛОВА
        </div>
        <div class="bebas-bold" style="font-size:58px;color:#FD3820;background:#FFF0EE;padding:6px 24px;border-radius:14px;border:3px solid #FD3820;letter-spacing:2px">
          84% ВЕРОЯТНОСТЬ
        </div>
      `;

      // Plate B (Bottom, Dark Mode): 540x260 at x: 690, y: 880 (spans x: 420..960, cleanly beside phone at x: 110..370)
      const { anchor: duoBotAnchor, card: duoBotCard } = C.htCard(S.cam, 690, 880, 540, 260, 'card');
      S.duoBotAnchor = duoBotAnchor;
      S.duoBotCard = duoBotCard;
      S.duoBotCard.style.background = '#111';
      S.duoBotCard.style.border = '4px solid ' + RED;
      S.duoBotCard.style.boxShadow = '0 24px 60px rgba(253,56,32,0.45)';
      S.duoBotCard.style.padding = '22px 30px';
      S.duoBotCard.style.display = 'flex';
      S.duoBotCard.style.flexDirection = 'column';
      S.duoBotCard.style.justifyContent = 'center';
      S.duoBotCard.style.alignItems = 'center';
      S.duoBotCard.innerHTML = `
        <div class="bebas-bold" style="font-size:46px;color:#FFF;letter-spacing:2px;text-align:center">
          КАК В ТЕЛЕФОНЕ
        </div>
        <div class="bebas-bold" style="font-size:76px;line-height:0.95;color:#FFE600;letter-spacing:3px;text-shadow:0 0 24px rgba(255,230,0,0.6);margin-top:4px">
          × 1 000 000 000
        </div>
      `;

      // Bottom-left status card beside character: w: 380, h: 90, at x: 280, y: 1460
      const { anchor: statAnchor, card: statCard } = C.htCard(S.cam, 280, 1460, 380, 90, 'card');
      S.statAnchor = statAnchor;
      S.statCard = statCard;
      S.statCard.style.display = 'flex';
      S.statCard.style.alignItems = 'center';
      S.statCard.style.justifyContent = 'center';
      S.statCard.innerHTML = `
        <div class="bebas-bold" style="font-size:42px;color:#111;letter-spacing:1px;text-align:center">
          РЕЖИМ: ПОДБОР СЛОВА
        </div>
      `;

      // SFX
      sfx(148, 'whoosh', 0.8);
      sfx(156, 'pop', 0.8);
      sfx(220, 'whoosh', 0.7);
      sfx(235, 'paper', 0.6);
      sfx(245, 'pop', 0.9);
      sfx(300, 'slam', 1.5);
      sfx(301, 'hit', 1.1);
    },
    update(lf, f, S) {
      E.camShake(S.cam, lf, [154], 16);

      const idl = idle(lf, 16, 1.8);

      // Phase 1 (lf: 0..85): Solo Punch Hero Card & 0% Facts Sticker (Strictly level r: 0)
      const punchExit = clamp((lf - 78) / 8);
      const punchY = -500 * Math.pow(punchExit, 1.8);
      const punchO = 1 - punchExit;
      const t1 = C.toss(lf - 4, { fromX: 0, fromY: 650, rot0: 0, rot1: 0, s0: 0.88 });
      tf(S.punchAnchor, { x: t1.x, y: t1.y + punchY, r: 0, s: t1.s, o: t1.o * punchO });
      tf(S.factsSticker.anchor, { x: t1.x, y: t1.y + punchY, r: 0, s: t1.s, o: t1.o * punchO });
      tf(S.factsBadge.anchor, { x: t1.x, y: t1.y + punchY, r: 0, s: t1.s, o: t1.o * punchO });
      S.factsSticker.update(lf);
      if (punchO <= 0.01) {
        S.punchAnchor.style.display = 'none';
        S.factsSticker.anchor.style.display = 'none';
        S.factsBadge.anchor.style.display = 'none';
      } else {
        S.punchAnchor.style.display = '';
        S.factsSticker.anchor.style.display = '';
        S.factsBadge.anchor.style.display = '';
      }

      // Phase 2 (lf >= 90): Duo Top Card enters (Strictly level r: 0)
      if (lf >= 90 && lf < 154) {
        const tTop = C.toss(lf - 90, { fromX: 0, fromY: 450, rot0: 0, rot1: 0, s0: 0.88 });
        tf(S.duoTopAnchor, { x: tTop.x, y: tTop.y, r: 0, s: tTop.s, o: tTop.o });

        // Robot sticker enters alongside top card at lf: 95
        const tRob = C.toss(lf - 95, { fromX: 300, fromY: 0, rot0: 0, rot1: 0, s0: 0.85 });
        tf(S.robotSticker.anchor, { x: tRob.x, y: tRob.y, r: 0, s: tRob.s, o: tRob.o });
        S.robotSticker.update(lf - 95);
      } else if (lf >= 154) {
        // Exit top card & robot
        tf(S.duoTopAnchor, { o: 0 });
        tf(S.robotSticker.anchor, { o: 0 });
      } else {
        tf(S.duoTopAnchor, { o: 0 });
        tf(S.robotSticker.anchor, { o: 0 });
      }

      // Phase 3 (lf >= 154, f >= 300): DARK MODE SWITCH & PHONE AUTOCOMPLETE STICKER (Strictly level r: 0)
      // Strictly aligned with f: 300 so white text is instantly visible!
      if (lf >= 154) {
        S.bgNode.className = 'bg-dark';

        // Phone GIF sticker tosses in from left at lf: 154
        const tPhone = C.toss(lf - 154, { fromX: -400, fromY: 0, rot0: 0, rot1: 0, s0: 0.85 });
        tf(S.phoneSticker.anchor, { x: tPhone.x, y: tPhone.y, r: 0, s: tPhone.s, o: tPhone.o });
        S.phoneSticker.update(lf - 154);

        // Multiplier card slams in at lf: 154
        const sl = C.slam(lf - 154, 1.6);
        tf(S.duoBotAnchor, { s: sl.s, o: sl.o, r: 0 });
      } else {
        S.bgNode.className = 'bg-paper';
        tf(S.phoneSticker.anchor, { o: 0 });
        tf(S.duoBotAnchor, { o: 0 });
      }

      // Bottom-left status card appears at lf >= 20
      if (lf >= 20) {
        const statP = spring(lf - 20, SPR.pop);
        tf(S.statAnchor, { x: idl.x, y: idl.y, r: 0, s: Math.max(0, statP), o: clamp((lf - 20) / 2) });
      } else {
        tf(S.statAnchor, { o: 0 });
      }


    }
  });

})();
