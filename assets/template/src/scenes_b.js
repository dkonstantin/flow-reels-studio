/* scenes_b.js - S3 Radar & Fake Doc, S4 Quadro Grid (4 Plates), S5 Payoff & CTA + buildGlobals
 * Strict Zero Micro-Text Standard: all fonts >= 34px!
 * Compositional rhythm: Quadro Grid (4 large 430x210 tiles 2x2), Duo & Giant CTA.
 */
(function () {
  const { el, tf, spring, SPR, clamp, lerp, interp, ease, sec, idle, shake, sfx, noise } = E;
  const ACCENT = window.THEME ? window.THEME.accent : '#FD3820';
  const RED = ACCENT;

  /* ===================== S3 RADAR & FABRICATED DOC ===================== */
  /* Frames: 420 to 696 (Duration ~9.2s). Audio:
   * 426..512: "В неё не встроена кнопка «я не знаю»."
   * 516..620: "Когда фактов не хватает, она склеивает выдуманные цифры и чужие цитаты,"
   * 624..692: "чтобы ответ звучал идеально гладко."
   */
  E.scene({
    id: 's3_radar', start: 405, end: 692,
    build(root, S) {
      root.style.zIndex = 6;
      S.wrap = el(root, 'div', 'layer');
      S.bgNode = el(S.wrap, 'div', 'bg-red');
      S.cam = el(S.wrap, 'div', 'layer');

      // Animated Dodging Button GIF Sticker (310x310) placed ON TOP at x: 540, y: 680 (strictly 0 deg)
      const noknowFrames = Array.from({ length: 9 }, (_, i) => `assets/gifs/noknow/f_${i}.png`);
      S.noknowSticker = C.gifSticker(S.cam, 540, 680, 310, 310, noknowFrames, { fps: 10, z: 35 });

      // Phase 1 Plate: Missing "I don't know" button Plate (w: 900, h: 160, placed BELOW button at x: 540, y: 990 - 75px gap!)
      const { anchor: noBtnAnchor, card: noBtnCard } = C.htCard(S.cam, 540, 990, 900, 160, 'card');
      S.noBtnAnchor = noBtnAnchor;
      S.noBtn = noBtnCard;
      S.noBtn.style.padding = '20px 36px';
      S.noBtn.style.display = 'flex';
      S.noBtn.style.flexDirection = 'column';
      S.noBtn.style.alignItems = 'center';
      S.noBtn.style.justifyContent = 'center';
      S.noBtn.style.border = '4px solid #D8D4CA';
      S.noBtn.innerHTML = `
        <div class="bebas-bold" style="font-size:38px;color:#888;letter-spacing:2px;text-align:center">
          ОШИБКА АРХИТЕКТУРЫ
        </div>
        <div class="err-tag bebas-bold" style="font-size:52px;color:#FD3820;letter-spacing:2px;margin-top:4px">
          [ ОШИБКА 404: НЕТ В НЕЙРОСЕТИ ]
        </div>
      `;

      // Phase 2 Container: Radar + Fabricated Document (centered at x: 540, y: 860, w: 900, h: 440)
      S.splitAnchor = C.anchor(S.cam, 540, 860, 20);
      S.splitWrap = C.centered(S.splitAnchor, 900, 440, '');
      S.splitWrap.style.display = 'flex';
      S.splitWrap.style.alignItems = 'center';
      S.splitWrap.style.justifyContent = 'space-between';

      // Plate 2: Animated Robot Eye Scanner GIF sticker (380x380) with Halftone shadow
      const scannerFrames = Array.from({ length: 9 }, (_, i) => `assets/gifs/scanner/f_${i}.png`);
      const scannerWrap = el(S.splitWrap, 'div', '', '', { position: 'relative', width: '380px', height: '380px' });
      el(scannerWrap, 'div', 'ht-shadow', '', {
        position: 'absolute', left: '16px', top: '16px', width: '380px', height: '380px', borderRadius: '32px'
      });
      S.scannerCard = el(scannerWrap, 'div', 'card', '', {
        width: '380px', height: '380px', borderRadius: '32px', background: '#FFF', border: '4px solid rgba(0,0,0,0.12)',
        overflow: 'hidden', boxShadow: '0 26px 60px rgba(0,0,0,0.35)', position: 'relative', padding: '8px'
      });
      S.scannerImg = el(S.scannerCard, 'img', '', '', {
        width: '100%', height: '100%', objectFit: 'cover', borderRadius: '24px', display: 'block'
      });
      S.scannerImg.src = scannerFrames[0];
      S.scannerFrames = scannerFrames;

      // Overlay badge "0 ИСТОЧНИКОВ" on scanner
      el(S.scannerCard, 'div', 'abs', `
        <div class="bebas-bold" style="font-size:42px;color:#FFF;background:#FD3820;padding:6px 20px;border-radius:12px;letter-spacing:2px;box-shadow:0 8px 24px rgba(253,56,32,0.6)">
          0 ИСТОЧНИКОВ
        </div>
      `, { left: '0', right: '0', bottom: '16px', display: 'flex', justifyContent: 'center', pointerEvents: 'none' });

      // Plate 3: Fabricated Document (490x400)
      const docWrap = el(S.splitWrap, 'div', '', '', { position: 'relative', width: '490px', height: '400px' });
      el(docWrap, 'div', 'ht-shadow', '', {
        position: 'absolute', left: '18px', top: '18px', width: '490px', height: '400px', borderRadius: '28px'
      });
      S.docCard = el(docWrap, 'div', 'card', '', {
        width: '490px', height: '400px', padding: '26px 30px', background: '#FFF', border: '3px solid rgba(0,0,0,0.1)',
        boxShadow: '0 24px 50px rgba(0,0,0,0.22)', position: 'relative', display: 'flex', flexDirection: 'column', justifyContent: 'space-between'
      });
      S.docContent = el(S.docCard, 'div', 'doc-content', `
        <div class="bebas-bold" style="font-size:38px;color:#888;border-bottom:2px solid #F0EEEA;padding-bottom:10px;letter-spacing:1px">
          ВЫДУМАННЫЙ ФАКТ
        </div>
        <div class="chip-quote" style="background:#F6F4F0;padding:18px 22px;border-radius:16px;font-size:34px;font-weight:700;color:#222;line-height:42px;border:2px solid #E8E5DD">
          «ИНТЕРНЕТ СОЗДАН В 1923 ГОДУ»
        </div>
        <div class="chip-number bebas-bold" style="background:#FFF3F1;border:3px dashed #FD3820;padding:14px 20px;border-radius:14px;font-size:40px;color:#FD3820;letter-spacing:1px;text-align:center">
          + 42% ВЫДУМАННЫХ ЦИФР
        </div>
      `, { width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between' });

      // Stamp: ВЫДУМАНО - size 95px Bebas Cyrillic, placed over document card at x: 750
      S.stamp = C.stamp(S.cam, 750, 860, 'ВЫДУМАНО', { size: 95, rot: -8, z: 45 });

      // Plate 4: Below secondary card "ИДЕАЛЬНО ГЛАДКИЙ ОТВЕТ" (w: 900, h: 140, at x: 540, y: 1230)
      const { anchor: smoothAnchor, card: smoothCard } = C.htCard(S.cam, 540, 1230, 900, 140, 'card');
      S.smoothAnchor = smoothAnchor;
      S.smoothCard = smoothCard;
      S.smoothCard.style.padding = '18px 36px';
      S.smoothCard.style.display = 'flex';
      S.smoothCard.style.alignItems = 'center';
      S.smoothCard.style.justifyContent = 'space-between';
      S.smoothCard.style.background = '#141416';
      S.smoothCard.style.color = '#FFF';
      S.smoothCard.style.border = '3px solid #28282C';
      S.smoothCard.innerHTML = `
        <div class="bebas-bold" style="font-size:46px;color:#EEE;letter-spacing:1px">
          ИДЕАЛЬНО ГЛАДКИЙ ОТВЕТ
        </div>
        <div class="bebas-bold" style="font-size:44px;color:#FD3820;border:3px solid #FD3820;padding:8px 22px;border-radius:12px;letter-spacing:1px">
          0% ПРАВДЫ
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
        <div class="bebas-bold" style="font-size:40px;color:#FD3820;letter-spacing:1px;text-align:center">
          0 РЕАЛЬНЫХ ФАКТОВ
        </div>
      `;

      // SFX
      sfx(406, 'whoosh', 0.8);
      sfx(416, 'hit', 1.0);
      sfx(425, 'click', 0.7);
      sfx(468, 'pop', 0.8);
      sfx(510, 'paper', 0.8);
      sfx(515, 'slam', 1.4);
      sfx(516, 'stamp', 1.2);
    },
    update(lf, f, S) {
      E.camShake(S.cam, lf, [110], 16);

      const idl = idle(lf, 14, 1.8);

      // Red Alert background: strictly RED for the entire duration of the scene! Zero white frames!
      S.bgNode.className = 'bg-red';

      // Phase 1 (lf: 0..63, f: 405..468): Missing Button Top Sticker & Error Plate (Strictly level r: 0)
      if (lf < 63) {
        const t1 = C.toss(lf - 2, { fromX: 0, fromY: 600, rot0: 0, rot1: 0 });
        tf(S.noknowSticker.anchor, { x: t1.x, y: t1.y, r: 0, s: t1.s, o: t1.o });
        tf(S.noBtnAnchor, { x: t1.x, y: t1.y, r: 0, s: t1.s, o: t1.o });
        S.noknowSticker.update(lf);

        // Phase 2 elements hidden
        tf(S.splitAnchor, { o: 0 });
        tf(S.stamp.a, { o: 0 });
        tf(S.smoothAnchor, { o: 0 });
      } else {
        // Button exits smoothly upwards
        const exitBtn = clamp((lf - 63) / 8);
        tf(S.noBtnAnchor, { y: -250 * exitBtn, o: 1 - exitBtn });
        tf(S.noknowSticker.anchor, { y: -250 * exitBtn, o: 1 - exitBtn });
        if (exitBtn >= 0.99) {
          S.noBtnAnchor.style.display = 'none';
          S.noknowSticker.anchor.style.display = 'none';
        } else {
          S.noBtnAnchor.style.display = '';
          S.noknowSticker.anchor.style.display = '';
        }

        // Scanner GIF + Document entrance toss at lf: 63 (f: 468) (Strictly level r: 0)
        const t2 = C.toss(lf - 63, { fromX: 0, fromY: 450, rot0: 0, rot1: 0, s0: 0.88 });
        tf(S.splitAnchor, { x: t2.x, y: t2.y, r: 0, s: t2.s, o: t2.o });

        // Update animated robot eye scanner GIF frame
        const sIdx = Math.floor(((lf - 63) * 10) / 30) % S.scannerFrames.length;
        if (S.scannerImg.dataset.cur !== String(sIdx)) {
          S.scannerImg.dataset.cur = String(sIdx);
          S.scannerImg.src = S.scannerFrames[sIdx];
        }

        // Smooth answer badge below enters at lf: 105 (f: 510) (Strictly level r: 0)
        const t3 = C.toss(lf - 105, { fromX: 0, fromY: 350, rot0: 0, rot1: 0 });
        tf(S.smoothAnchor, { x: t3.x, y: t3.y, r: 0, s: t3.s, o: t3.o });

        // Stamp slam at lf: 110 (around f: 515)
        if (lf >= 110) {
          S.stamp.update(lf - 110);
          S.docContent.style.opacity = '0.18';
          S.docContent.style.filter = 'blur(3px)';
        } else {
          S.docContent.style.opacity = '1';
          S.docContent.style.filter = 'none';
          tf(S.stamp.a, { o: 0 });
        }
      }

      // Bottom-left status card appears at lf >= 20 (Strictly level r: 0)
      if (lf >= 20) {
        const statP = spring(lf - 20, SPR.pop);
        tf(S.statAnchor, { x: idl.x, y: idl.y, r: 0, s: Math.max(0, statP), o: clamp((lf - 20) / 2) });
      } else {
        tf(S.statAnchor, { o: 0 });
      }

      // Exit transition: only content (S.cam) flies away before checklist at f: 692
      if (lf > 275) {
        const exP = (lf - 275) / 12;
        const exDist = Math.pow(exP * 2, 2) * 400;
        tf(S.cam, { y: exDist, o: clamp(1 - exP) });
      }
    }
  });

  /* ===================== S4 АРХЕТИП 3 — КВАДРО-СЕТКА 2x2 (4 КРУПНЫЕ ПЛАШКИ) ===================== */
  /* Frames: 692 to 1025 (Duration ~11.1s). Audio:
   * 696..762: "Как поймать её на вранье?"
   * 766..836: "Требуй прямую ссылку на источник,"
   * 840..952: "загружай в чат свой текст с командой «отвечай строго по документу»"
   * 956..1022: "и всегда проверяй цифры."
   */
  E.scene({
    id: 's4_checklist', start: 692, end: 1025,
    build(root, S) {
      root.style.zIndex = 7;
      S.wrap = el(root, 'div', 'layer');
      S.cam = E.cam(S.wrap, 'bg-paper');

      // Container for the 4-plate 2x2 grid centered at x: 540, y: 880 (w: 900, h: 480)
      S.gridAnchor = C.anchor(S.cam, 540, 880, 20);
      S.gridWrap = C.centered(S.gridAnchor, 900, 480, '');
      S.gridWrap.style.display = 'grid';
      S.gridWrap.style.gridTemplateColumns = '1fr 1fr';
      S.gridWrap.style.gridTemplateRows = '1fr 1fr';
      S.gridWrap.style.gap = '24px';

      // 4 Large Tiles (each ~438px x 228px) with Halftone shadows
      const tilesData = [
        { num: '01', title: 'ПРЯМАЯ ССЫЛКА', sub: 'ИСТОЧНИК', boxCls: 'box-1', clickF: 73 },
        { num: '02', title: 'ПО ДОКУМЕНТУ', sub: 'ТОЧНЫЙ ТЕКСТ', boxCls: 'box-2', clickF: 153 },
        { num: '03', title: 'ПРОВЕРКА ЦИФР', sub: 'ДАТЫ И СУММЫ', boxCls: 'box-3', clickF: 268 },
        { num: '04', title: 'ПОИСК В СЕТИ', sub: 'ВЕРИФИКАЦИЯ', boxCls: 'box-4', clickF: 290 },
      ];

      S.tiles = tilesData.map((d, i) => {
        const wrap = el(S.gridWrap, 'div', '', '', { position: 'relative', width: '100%', height: '100%' });
        el(wrap, 'div', 'ht-shadow', '', {
          position: 'absolute', left: '16px', top: '16px', width: '100%', height: '100%', borderRadius: '24px'
        });
        const card = el(wrap, 'div', 'card', '', {
          width: '100%', height: '100%', padding: '24px 28px', background: '#FFF',
          border: '3px solid #E2DED5', borderRadius: '24px', display: 'flex',
          flexDirection: 'column', justifyContent: 'space-between', position: 'relative'
        });
        card.innerHTML = `
          <div style="display:flex;justify-content:space-between;align-items:center">
            <span class="bebas-bold" style="font-size:58px;color:#FD3820;letter-spacing:2px;line-height:1">${d.num}</span>
            <div class="box ${d.boxCls}" style="width:56px;height:56px;border-radius:14px;background:#E2DED5;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:32px;color:#FFF;flex-shrink:0"></div>
          </div>
          <div>
            <div class="bebas-bold" style="font-size:44px;color:#111;letter-spacing:1px;line-height:1.05">${d.title}</div>
            <div class="bebas-bold" style="font-size:34px;color:#888;letter-spacing:1px;margin-top:2px">${d.sub}</div>
          </div>
        `;
        return { wrap, card, ...d };
      });

      // Interactive Cursor
      S.cursor = C.cursor(S.cam);

      // Plate below: "[ ✓ АЛГОРИТМ ЗАЩИТЫ АКТИВЕН ]" (w: 900, h: 110, at x: 540, y: 1220)
      const { anchor: stampAnchor, card: stampCard } = C.htCard(S.cam, 540, 1220, 900, 110, 'card');
      S.stampAnchor = stampAnchor;
      S.stampCard = stampCard;
      S.stampCard.style.background = '#28C840';
      S.stampCard.style.color = '#FFF';
      S.stampCard.style.display = 'flex';
      S.stampCard.style.alignItems = 'center';
      S.stampCard.style.justifyContent = 'center';
      S.stampCard.style.boxShadow = '0 20px 50px rgba(40,200,64,0.4)';
      S.stampCard.innerHTML = `
        <div class="bebas-bold" style="font-size:48px;letter-spacing:2px">
          [ ✓ АЛГОРИТМ ЗАЩИТЫ АКТИВЕН ]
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
        <div class="bebas-bold" style="font-size:40px;color:#28C840;letter-spacing:2px;text-align:center">
          4/4 ЗАЩИЩЕНО
        </div>
      `;

      // SFX
      sfx(694, 'whoosh', 0.8);
      sfx(710, 'pop', 0.7);
      sfx(765, 'click', 1.0);
      sfx(845, 'click', 1.0);
      sfx(920, 'click', 1.0);
      sfx(967, 'click', 1.0);
      sfx(977, 'stamp', 1.2);
    },
    update(lf, f, S) {
      E.camShake(S.cam, lf, [285], 14);

      const idl = idle(lf, 18, 1.8);

      // 1. Grid Entrance toss
      const t = C.toss(lf - 4, { fromX: 0, fromY: 600, rot0: -4, rot1: 0, s0: 0.88 });
      tf(S.gridAnchor, { x: t.x + idl.x, y: t.y + idl.y, r: t.r + idl.r, s: t.s, o: t.o });

      // 2. Cursor dynamic movement exactly to all 4 target checkbox centers
      // Tile 1 box center: x: 480, y: 694 (lf: 73, f: 765)
      // Tile 2 box center: x: 940, y: 694 (lf: 153, f: 845)
      // Tile 3 box center: x: 480, y: 946 (lf: 228, f: 920)
      // Tile 4 box center: x: 940, y: 946 (lf: 275, f: 967)
      if (lf >= 15) {
        S.cursor.update(lf, [
          { f: 15, x: 950, y: 1450 },
          { f: 73, x: 480, y: 694 },
          { f: 110, x: 680, y: 780 },
          { f: 153, x: 940, y: 694 },
          { f: 190, x: 710, y: 820 },
          { f: 228, x: 480, y: 946 },
          { f: 252, x: 710, y: 946 },
          { f: 275, x: 940, y: 946 },
          { f: 310, x: 800, y: 1450 }
        ], [73, 153, 228, 275]);
      } else {
        tf(S.cursor.a, { o: 0 });
      }

      // 3. Checkbox activations - STRICTLY INDIVIDUAL CLICKS!
      const box1 = S.gridWrap.querySelector('.box-1');
      const box2 = S.gridWrap.querySelector('.box-2');
      const box3 = S.gridWrap.querySelector('.box-3');
      const box4 = S.gridWrap.querySelector('.box-4');

      if (lf >= 73) {
        box1.style.background = '#28C840';
        box1.textContent = '✓';
      } else {
        box1.style.background = '#E2DED5';
        box1.textContent = '';
      }

      if (lf >= 153) {
        box2.style.background = '#28C840';
        box2.textContent = '✓';
      } else {
        box2.style.background = '#E2DED5';
        box2.textContent = '';
      }

      if (lf >= 228) {
        box3.style.background = '#28C840';
        box3.textContent = '✓';
      } else {
        box3.style.background = '#E2DED5';
        box3.textContent = '';
      }

      if (lf >= 275) {
        box4.style.background = '#28C840';
        box4.textContent = '✓';
      } else {
        box4.style.background = '#E2DED5';
        box4.textContent = '';
      }

      // 4. Stamp badge below pops at lf: 285 (f: 977)
      if (lf >= 285) {
        const pSt = spring(lf - 285, SPR.slam);
        tf(S.stampAnchor, { x: idl.x, y: idl.y, s: pSt, o: clamp((lf - 285) / 2), r: -1 });
      } else {
        tf(S.stampAnchor, { o: 0 });
      }

      // Dynamic counter on bottom-left status card
      let count = 0;
      if (lf >= 73) count = 1;
      if (lf >= 153) count = 2;
      if (lf >= 228) count = 3;
      if (lf >= 275) count = 4;
      const countText = count === 4 ? '4/4 ЗАЩИЩЕНО' : `${count}/4 ПРОВЕРКА`;
      const countCol = count === 4 ? '#28C840' : (count === 0 ? '#111' : '#FD3820');
      S.statCard.innerHTML = `
        <div style="font-family:Bebas;font-size:40px;color:${countCol};letter-spacing:2px;text-align:center">
          ${countText}
        </div>
      `;

      // Bottom-left status card appears at lf >= 20
      if (lf >= 20) {
        const statP = spring(lf - 20, SPR.pop);
        tf(S.statAnchor, { x: idl.x, y: idl.y, r: 2 - idl.r, s: Math.max(0, statP), o: clamp((lf - 20) / 2) });
      } else {
        tf(S.statAnchor, { o: 0 });
      }

      // Exit transition: the whole scene flies away before halftone wipe
      if (lf > 318) {
        const exP = (lf - 318) / 12;
        const exDist = Math.pow(exP * 2, 2) * 400;
        tf(S.wrap, { y: exDist, o: clamp(1 - exP) });
      }
    }
  });

  /* ===================== S5 PAYOFF & CTA ===================== */
  /* Frames: 1020 to 1320 (Duration ~10s). Audio:
   * 1024..1140: "Ролик собран без монтажера с помощью моей AI-системы."
   * 1144..1230: "Хочешь узнать, как она устроена, или внедрить себе?"
   * 1234..1320: "Напиши «ХОЧУ ТАК» — отправлю бесплатный гайд."
   */
  E.scene({
    id: 's5_payoff', start: 1020, end: 1320,
    build(root, S) {
      root.style.zIndex = 8;
      S.wrap = el(root, 'div', 'layer');
      S.cam = E.cam(S.wrap, 'bg-paper');

      // Phase 1 Side-by-Side: Animated Projector Editor GIF Sticker (330x330) at x: 290, y: 880
      const editorFrames = Array.from({ length: 9 }, (_, i) => `assets/gifs/editor/f_${i}.png`);
      S.editorSticker = C.gifSticker(S.cam, 290, 880, 330, 330, editorFrames, { fps: 10, z: 35 });

      // Phase 1 Side-by-Side: System Hero Card (w: 480, h: 360, at x: 735, y: 880)
      const { anchor: sysAnchor, card: sysCard } = C.htCard(S.cam, 735, 880, 480, 360, 'card');
      S.sysAnchor = sysAnchor;
      S.sysCard = sysCard;
      S.sysCard.style.padding = '24px 28px';
      S.sysCard.style.display = 'flex';
      S.sysCard.style.flexDirection = 'column';
      S.sysCard.style.alignItems = 'center';
      S.sysCard.style.justifyContent = 'space-between';
      S.sysCard.style.background = '#141416';
      S.sysCard.style.color = '#FFF';
      S.sysCard.style.border = '4px solid #28282C';
      S.sysCard.innerHTML = `
        <div class="bebas-bold" style="font-size:36px;color:#888;letter-spacing:2px;text-align:center">
          АВТОНОМНАЯ СИСТЕМА
        </div>
        <div class="bebas-bold" style="font-size:68px;line-height:0.95;color:#FD3820;letter-spacing:2px;text-align:center;margin:6px 0">
          РОЛИК СОБРАН<br><span style="color:#FFF">БЕЗ МОНТАЖА</span>
        </div>
        <div class="bebas-bold" style="font-size:40px;color:#FFE600;letter-spacing:2px;text-align:center">
          ВРЕМЯ: 3 МИНУТЫ
        </div>
      `;

      // Phase 2: Animated Phone & Guide GIF Sticker ON TOP (320x320) at x: 540, y: 640 (strictly 0 deg)
      const guideFrames = Array.from({ length: 9 }, (_, i) => `assets/gifs/guide/f_${i}.png`);
      S.guideSticker = C.gifSticker(S.cam, 540, 640, 320, 320, guideFrames, { fps: 10, z: 35 });

      // Phase 2: Giant CTA Card with halftone shadow (w: 900, h: 220, placed BELOW sticker at x: 540, y: 970 - 60px gap!)
      const { anchor: ctaAnchor, card: ctaCard } = C.htCard(S.cam, 540, 970, 900, 220, 'card');
      S.ctaAnchor = ctaAnchor;
      S.ctaCard = ctaCard;
      S.ctaCard.style.padding = '20px 36px';
      S.ctaCard.style.display = 'flex';
      S.ctaCard.style.flexDirection = 'column';
      S.ctaCard.style.alignItems = 'center';
      S.ctaCard.style.justifyContent = 'center';
      S.ctaCard.style.border = '4px solid #E2DED5';
      S.ctaCard.style.boxShadow = '0 30px 70px rgba(0,0,0,0.28)';
      S.ctaCard.innerHTML = `
        <div class="bebas-bold" style="font-size:46px;color:#111;letter-spacing:2px;text-align:center">
          ХОЧЕШЬ ТАКУЮ ЖЕ СИСТЕМУ?
        </div>
        <div class="cta-btn bebas-bold" style="background:#FD3820;color:#FFF;font-size:52px;padding:14px 44px;border-radius:20px;letter-spacing:2px;box-shadow:0 16px 40px rgba(253,56,32,0.45);cursor:pointer;text-align:center;margin-top:8px">
          НАПИШИ «ХОЧУ ТАК» В ДИРЕКТ
        </div>
      `;

      // Plate 3: Green Badge placed below CTA card at x: 540, y: 1200 with halftone shadow (w: 700, h: 90 - 75px gap!)
      const { anchor: stickerAnchor, card: stickerCard } = C.htCard(S.cam, 540, 1200, 700, 90, 'card');
      S.stickerAnchor = stickerAnchor;
      S.sticker = stickerCard;
      S.sticker.style.background = '#28C840';
      S.sticker.style.color = '#FFF';
      S.sticker.style.display = 'flex';
      S.sticker.style.alignItems = 'center';
      S.sticker.style.justifyContent = 'center';
      S.sticker.style.borderRadius = '24px';
      S.sticker.style.boxShadow = '0 20px 50px rgba(40,200,64,0.45)';
      S.sticker.innerHTML = `
        <div class="bebas-bold" style="font-size:44px;letter-spacing:2px">
          [ ✓ ГАЙД ОТПРАВЛЕН В ДИРЕКТ ]
        </div>
      `;

      // Bottom-left status card beside character: w: 380, h: 90, at x: 280, y: 1460
      const { anchor: statAnchor, card: statCard } = C.htCard(S.cam, 280, 1460, 380, 90, 'card');
      S.statAnchor = statAnchor;
      S.statCard = statCard;
      S.statCard.style.display = 'flex';
      S.statCard.style.alignItems = 'center';
      S.statCard.style.justifyContent = 'center';

      // Cursor
      S.cursor = C.cursor(S.cam);

      // Confetti burst behind the card
      S.confetti = C.confetti(S.cam, 540, 920, 48, 15, ['#FD3820', '#111111', '#28C840', '#F7D53C']);
      S.confetti.a.style.zIndex = '10';

      // SFX
      sfx(1024, 'whoosh', 0.8);
      sfx(1055, 'pop', 0.7);
      sfx(1140, 'whoosh', 0.7);
      sfx(1220, 'click', 1.0);
      sfx(1222, 'ding', 0.9);
      sfx(1224, 'confetti', 1.2);
    },
    update(lf, f, S) {
      E.camShake(S.cam, lf, [202], 12);

      const idl = idle(lf, 24, 1.8);

      // Phase 1 (lf: 0..120, f: 1020..1140): Side-by-Side Editor Sticker & Hero Card (Strictly level r: 0)
      if (lf < 120) {
        const t1 = C.toss(lf - 4, { fromX: 0, fromY: 600, rot0: 0, rot1: 0 });
        tf(S.editorSticker.anchor, { x: t1.x, y: t1.y, r: 0, s: t1.s, o: t1.o });
        tf(S.sysAnchor, { x: t1.x, y: t1.y, r: 0, s: t1.s, o: t1.o });
        S.editorSticker.update(lf);
        tf(S.ctaAnchor, { o: 0 });
        tf(S.guideSticker.anchor, { o: 0 });
        tf(S.stickerAnchor, { o: 0 });
        tf(S.cursor.a, { o: 0 });
        S.ctaAnchor.style.display = 'none';
        S.guideSticker.anchor.style.display = 'none';
        S.sysAnchor.style.display = '';
        S.editorSticker.anchor.style.display = '';
      } else {
        // Plate 1 & Editor Sticker exit upwards
        const exitP = clamp((lf - 120) / 8);
        tf(S.sysAnchor, { y: -400 * Math.pow(exitP, 1.8), o: 1 - exitP });
        tf(S.editorSticker.anchor, { y: -400 * Math.pow(exitP, 1.8), o: 1 - exitP });
        if (exitP >= 0.99) {
          S.sysAnchor.style.display = 'none';
          S.editorSticker.anchor.style.display = 'none';
        }

        // Plate 2 (CTA Card) & Guide Sticker on top enter with toss at lf: 120 (f: 1140) (Strictly level r: 0)
        S.ctaAnchor.style.display = '';
        S.guideSticker.anchor.style.display = '';
        const t2 = C.toss(lf - 120, { fromX: 0, fromY: 550, rot0: 0, rot1: 0, s0: 0.88 });
        tf(S.guideSticker.anchor, { x: t2.x, y: t2.y, r: 0, s: t2.s, o: t2.o });
        tf(S.ctaAnchor, { x: t2.x, y: t2.y, r: 0, s: t2.s, o: t2.o });
        S.guideSticker.update(lf - 120);

        // Cursor flies in to click CTA button at lf: 202 (f: 1222), then departs down right
        if (lf >= 140) {
          S.cursor.update(lf, [
            { f: 140, x: 950, y: 1500 },
            { f: 202, x: 540, y: 1000 },
            { f: 220, x: 800, y: 1400 },
            { f: 280, x: 950, y: 1650 }
          ], [202]);
        } else {
          tf(S.cursor.a, { o: 0 });
        }

        // Button click squash
        const ctaBtn = S.ctaCard.querySelector('.cta-btn');
        if (lf >= 202 && lf < 225) {
          const btnS = C.press(lf, 202);
          ctaBtn.style.transform = `scale(${btnS})`;
        }

        // Green badge pops strictly below CTA card at lf >= 204 (f: 1224) (Strictly level r: 0)
        if (lf >= 204) {
          const stP = spring(lf - 204, SPR.pop);
          tf(S.stickerAnchor, { x: 0, y: 0, s: Math.max(0, stP), o: clamp((lf - 204) / 2), r: 0 });
          S.confetti.update(lf - 204);
        } else {
          tf(S.stickerAnchor, { o: 0 });
        }
      }

      // Bottom-left status card dynamic content in S5
      if (lf < 120) {
        S.statCard.innerHTML = `
          <div class="bebas-bold" style="font-size:38px;color:#111;letter-spacing:1px;text-align:center">
            АВТОНОМНЫЙ ПАЙПЛАЙН
          </div>
        `;
      } else if (lf < 202) {
        S.statCard.innerHTML = `
          <div class="bebas-bold" style="font-size:38px;color:#FD3820;letter-spacing:1px;text-align:center">
            БЕСПЛАТНЫЙ ГАЙД
          </div>
        `;
      } else {
        S.statCard.innerHTML = `
          <div class="bebas-bold" style="font-size:38px;color:#28C840;letter-spacing:1px;text-align:center">
            ГОТОВО К ВНЕДРЕНИЮ ✓
          </div>
        `;
      }

      // Bottom-left status card appears at lf >= 20 (Strictly level r: 0)
      if (lf >= 20) {
        const statP = spring(lf - 20, SPR.pop);
        tf(S.statAnchor, { x: idl.x, y: idl.y, r: 0, s: Math.max(0, statP), o: clamp((lf - 20) / 2) });
      } else {
        tf(S.statAnchor, { o: 0 });
      }
    }
  });

  /* ===================== GLOBAL LAYERS (Captions, Header, Halftone) ===================== */
  window.buildGlobals = (stage) => {
    // Grain overlay
    el(stage, 'div', 'layer', '', {
      background: 'url(assets/grain.png)', backgroundSize: '540px 960px',
      mixBlendMode: 'multiply', opacity: 0.55, zIndex: 80
    });

    // Top Header Tracker (at y: 130, static FLOW REELS on right)
    C.header(stage, [
      { f: 0, label: '01 · хук' },
      { f: 146, label: '02 · вероятности' },
      { f: 300, label: '02 · множитель', dark: true },
      { f: 405, label: '03 · ошибка базы', red: true },
      { f: 692, label: '04 · чеклист' },
      { f: 1020, label: '05 · внедрение' }
    ], {
      brand: 'FLOW REELS'
    });

    // Kinetic Subtitle Captions: LEFT-TO-RIGHT, strictly 2-3 lines, zero ghost outlines!
    C.captions(stage, [
      // Scene 1: Hook
      {
        f: 3, end: 66,
        lines: [
          'Нейросеть только что',
          '*соврала* тебе.'
        ],
        times: [0, 19, 30, 38, 47]
      },
      {
        f: 68, end: 146,
        lines: [
          'И сделала это',
          'с уверенностью *100%.*'
        ],
        times: [0, 6, 16, 25, 31, 47]
      },

      // Scene 2: Facts & Probability
      {
        f: 148, end: 214,
        lines: [
          'Внутри неё',
          '*ноль* реальных знаний.'
        ],
        times: [0, 14, 26, 41, 54]
      },
      {
        f: 216, end: 298,
        lines: [
          'Она просто угадывает',
          'слово по *вероятности* —'
        ],
        times: [0, 9, 21, 36, 46, 52]
      },
      {
        f: 300, end: 403,
        dark: true,
        lines: [
          'как автодополнение',
          'в телефоне, только',
          'в *миллиард* раз мощнее.'
        ],
        times: [0, 8, 27, 33, 45, 57, 63, 72, 78]
      },

      // Scene 3: No "I don't know" button & Fake Doc (Red background right from start!)
      {
        f: 405, end: 468,
        red: true,
        lines: [
          'В неё не встроена',
          'кнопка *«я не знаю».*'
        ],
        times: [0, 5, 12, 18, 32, 42, 47, 51]
      },
      {
        f: 470, end: 610,
        red: true,
        lines: [
          'Когда фактов не хватает,',
          'она склеивает *выдумки*',
          'и чужие цитаты,'
        ],
        times: [0, 9, 21, 27, 42, 51, 66, 81, 87, 102]
      },
      {
        f: 616, end: 690,
        red: true,
        lines: [
          'чтобы ответ звучал',
          '*идеально* гладко.'
        ],
        times: [0, 11, 20, 29, 41]
      },

      // Scene 4: Checklist
      {
        f: 693, end: 736,
        lines: [
          'Как поймать её',
          'на *вранье?*'
        ],
        times: [0, 7, 18, 24, 28]
      },
      {
        f: 739, end: 798,
        lines: [
          '1. Требуй прямую',
          '*ссылку* на источник,'
        ],
        times: [0, 5, 14, 26, 38, 42]
      },
      {
        f: 801, end: 886,
        lines: [
          '2. Загружай свой текст:',
          '*«отвечай по документу»,*'
        ],
        times: [0, 6, 21, 28, 40, 54, 61]
      },
      {
        f: 889, end: 980,
        lines: [
          '3. И всегда',
          'проверяй *цифры.*'
        ],
        times: [0, 6, 14, 27, 44]
      },

      // Scene 5: AI System & CTA
      {
        f: 990, end: 1108,
        lines: [
          'Ролик собран без монтажера',
          'с помощью моей *AI-системы.*'
        ],
        times: [0, 9, 21, 30, 48, 54, 69, 81]
      },
      {
        f: 1113, end: 1200,
        lines: [
          'Хочешь узнать, как она',
          'устроена, или внедрить *себе?*'
        ],
        times: [0, 9, 19, 25, 34, 49, 58, 70]
      },
      {
        f: 1206, end: 1320,
        lines: [
          'Напиши *«ХОЧУ ТАК»* —',
          'отправлю бесплатный *гайд.*'
        ],
        times: [0, 12, 19, 30, 39, 51, 63]
      }
    ], 1320);

    // Halftone Wipes between sections
    C.halftone(stage, [
      { f: 146, ox: 540, oy: 940 },
      { f: 420, ox: 540, oy: 940 },
      { f: 692, ox: 540, oy: 940 },
      { f: 1020, ox: 540, oy: 940 },
    ]);
  };
})();
