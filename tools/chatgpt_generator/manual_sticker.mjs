import fs from 'node:fs';
import path from 'node:path';
import { composeStickerPrompt, loadDesignProfile, loadStickerPlan } from './sticker_plan.mjs';

const [mode, value, destination, name, style, label, buildOverride] = process.argv.slice(2);

try {
  const build = buildOverride || (destination ? path.join(destination, 'build') : undefined);
  const design = loadDesignProfile(build);
  let items;
  if (['plan', 'write', 'check', 'json'].includes(mode)) {
    items = loadStickerPlan(value, build);
    if (mode === 'json') {
      console.log(JSON.stringify(items));
      process.exit(0);
    }
    if (mode === 'check') {
      console.log(`План проверен. Уникальных GIF с промптами: ${items.length}.`);
      process.exit(0);
    }

  } else if (mode === 'prompt') {
    items = [{ name, aspect: 'square', prompt: composeStickerPrompt(value, label, design, { style }) }];
  } else {
    items = fs.readFileSync(value, 'utf8').split('\n').map(line => line.trim())
      .filter(line => line && !line.startsWith('#')).map((line, index) => {
        const match = line.match(/^([\w-]+)\s*[:|]\s*(.+)$/);
        return {
          name: match?.[1] || `sticker_${index + 1}`,
          aspect: 'square',
          prompt: composeStickerPrompt(match?.[2] || line, '', design),
        };
      });
  }

  const sizes = { square: '1:1', wide: '16:9', portrait: '3:4' };
  const sections = items.map(({ name, type, aspect, prompt }, index) => {
    if (!Object.hasOwn(sizes, aspect)) throw new Error(`Неизвестный формат вставки: ${aspect} (${name})`);
    const ext = type === 'image' ? 'png' : 'gif';
    const heading = type === 'image'
      ? `## Промпт ${index + 1} · ${sizes[aspect]} · Картинка`
      : `## Промпт ${index + 1} · ${sizes[aspect]}`;
    return [
      heading,
      `Файл — ${name}.${ext}`,
      ['```text', prompt, '```'].join('\n'),
    ].join('\n\n');
  });

  const hasImages = items.some(it => it.type === 'image');
  const title = hasImages ? '# Промпты GIF и картинок' : '# Промпты GIF';
  const output = [title, ...sections].join('\n\n') + '\n';
  if (destination) {
    const inbox = path.join(destination, 'gif-inbox');
    fs.mkdirSync(inbox, { recursive: true });
    fs.writeFileSync(path.join(inbox, 'prompts.md'), output);
    console.log(`Папка для готовых GIF и промптов — ${inbox}`);
  }
  if (items.length && mode !== 'write') console.log(output);
  if (!items.length) console.log('Новых GIF с промптами нет.');
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
