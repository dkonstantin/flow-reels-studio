import puppeteer from 'puppeteer-core';
import path from 'node:path';

const root = path.resolve('.');
const browser = await puppeteer.launch({
  executablePath: process.env.CHROME || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: ['--no-sandbox', '--allow-file-access-from-files', '--disable-gpu']
});

const page = await browser.newPage();
await page.setViewport({ width: 1080, height: 1920 });
await page.goto('file://' + path.join(root, 'index.html'), { waitUntil: 'load' });
await page.evaluate(() => window.READY);

// 1. Text & typography linting
const lintRes = await page.evaluate(() => {
  const issues = [];
  const total = window.DURATION || 1320;
  for (let f = 0; f < total; f += 30) {
    window.seek(f);
    const visibleEls = Array.from(document.querySelectorAll('#stage *')).filter(el => {
      const s = getComputedStyle(el);
      return s.display !== 'none' && s.visibility !== 'hidden' && parseFloat(s.opacity) > 0.05;
    });

    for (const el of visibleEls) {
      const rawText = Array.from(el.childNodes)
        .filter(n => n.nodeType === 3)
        .map(n => n.textContent.trim())
        .filter(t => t.length > 0)
        .join(' ');

      if (rawText && rawText.length > 1) {
        // Emojis check
        if (/\p{Extended_Pictographic}/u.test(rawText)) {
          issues.push({ f, text: rawText, issue: 'EMOJI_DETECTED' });
        }
        // Double slash prefix check
        if (/\/\//.test(rawText)) {
          issues.push({ f, text: rawText, issue: 'TECHNICAL_DOUBLE_SLASH_FOUND' });
        }
        // Latin words check (ignore pure CSS or single letters or authorized 'AI', 'PNG', platform handles)
        const rawLatin = rawText.match(/\b[A-Za-z]{3,}\b/g);
        const allowedWords = ['PNG', 'AI', 'SRT', 'TG', 'BOT', 'ALEXEEV'];
        const latinWords = rawLatin ? rawLatin.filter(w => !allowedWords.includes(w.toUpperCase())) : [];
        if (latinWords.length > 0) {
          issues.push({ f, text: rawText, issue: 'ENGLISH_WORDS_FOUND', words: latinWords });
        }
        // Micro font check (< 32px) - Strict readability on mobile vertical screens
        const fs = parseFloat(getComputedStyle(el).fontSize);
        if (fs && fs < 32 && !el.closest('.kpi') && !el.closest('.hdr')) {
          issues.push({ f, text: rawText, fs, issue: 'FONT_TOO_SMALL (<32px)' });
        }
      }
    }
  }
  return issues;
});

// 2. Cursor click accuracy check
const clickRes = await page.evaluate(() => {
  const clickIssues = [];
  for (const { f, targetSelector, label } of [
    { f: 765, targetSelector: '.box-1', label: 'Чекбокс 1' },
    { f: 845, targetSelector: '.box-2', label: 'Чекбокс 2' },
    { f: 920, targetSelector: '.box-3', label: 'Чекбокс 3' },
    { f: 967, targetSelector: '.box-4', label: 'Чекбокс 4' },
    { f: 1222, targetSelector: '.cta-btn', label: 'Кнопка CTA' }
  ]) {
    window.seek(f);
    const activeScene = Array.from(document.querySelectorAll('.scene')).find(s => getComputedStyle(s).display !== 'none');
    if (!activeScene) continue;

    const target = activeScene.querySelector(targetSelector);
    const cursorSvg = activeScene.querySelector('svg[viewBox="0 0 64 64"]');
    if (!target || !cursorSvg) continue;

    const tr = target.getBoundingClientRect();
    const cr = cursorSvg.parentElement.getBoundingClientRect();

    const inX = cr.x >= tr.left - 5 && cr.x <= tr.right + 5;
    const inY = cr.y >= tr.top - 5 && cr.y <= tr.bottom + 5;
    if (!inX || !inY) {
      clickIssues.push({
        f, label,
        cursor: { x: cr.x, y: cr.y },
        targetBox: { left: tr.left, right: tr.right, top: tr.top, bottom: tr.bottom }
      });
    }
  }
  return clickIssues;
});

// 3. Collision / Overlap check between independent cards and stickers
const collisionRes = await page.evaluate(() => {
  const collisions = [];
  const total = window.DURATION || 1320;
  for (let f = 0; f < total; f += 15) {
    window.seek(f);
    const activeScene = Array.from(document.querySelectorAll('.scene')).find(s => getComputedStyle(s).display !== 'none');
    if (!activeScene) continue;

    const isElemVisible = (el) => {
      let curr = el;
      while (curr && curr !== document.body) {
        const cs = getComputedStyle(curr);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) < 0.2) return false;
        curr = curr.parentElement;
      }
      return true;
    };

    const cards = Array.from(activeScene.querySelectorAll('.card, .win')).filter(el => {
      const isStamp = el.classList.contains('stamp') || el.closest('.stamp');
      return isElemVisible(el) && !isStamp;
    });

    for (let i = 0; i < cards.length; i++) {
      for (let j = i + 1; j < cards.length; j++) {
        const a = cards[i];
        const b = cards[j];
        if (a.contains(b) || b.contains(a)) continue;

        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();

        const overlapX = Math.max(0, Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left));
        const overlapY = Math.max(0, Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top));

        if (overlapX > 25 && overlapY > 25) {
          collisions.push({
            f,
            elemA: (a.className || 'card') + ' (' + Math.round(ra.left) + ',' + Math.round(ra.top) + ')',
            elemB: (b.className || 'card') + ' (' + Math.round(rb.left) + ',' + Math.round(rb.top) + ')',
            overlap: { w: Math.round(overlapX), h: Math.round(overlapY) },
            issue: 'ELEMENTS_OVERLAPPING_COLLISION'
          });
        }
      }
    }
  }
  return collisions;
});

await browser.close();

console.log('=== AUTOMATED QA AUDIT RESULTS ===');
console.log('Text Lint Issues:', lintRes.length);
if (lintRes.length > 0) console.log(JSON.stringify(lintRes, null, 2));

console.log('Click Accuracy Issues:', clickRes.length);
if (clickRes.length > 0) console.log(JSON.stringify(clickRes, null, 2));

console.log('Card Overlap / Collision Issues:', collisionRes.length);
if (collisionRes.length > 0) console.log(JSON.stringify(collisionRes.slice(0, 5), null, 2));

if (lintRes.length === 0 && clickRes.length === 0 && collisionRes.length === 0) {
  console.log('>>> ALL AUTOMATED QA CHECKS PASSED PERFECTLY! <<<');
  process.exit(0);
} else {
  console.log('>>> QA CHECKS FAILED - FIX REQUIRED! <<<');
  process.exit(1);
}
