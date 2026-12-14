// Демонстрация живого шаблона для мастера настройки стиля студии.
window.CHAR_CONFIG = { enabled: true };
const ICON_ZAP = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/></svg>';
const ICON_LAYERS = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/></svg>';
const ICON_SPARKLES = '<svg viewBox="0 0 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z"/></svg>';

window.SCENE_PLAN = {
  fps: 30,
  duration_frames: 360,
  cta: { instagram: 'ГАЙД', youtube: 't.me/studio', tiktok: '@studio', other: 't.me/studio' },
  screens: [
    {
      id: 'style',
      label: '01 · СТИЛЬ',
      start: 0,
      end: 90,
      bg: 'paper',
      layout: 'grid_1_2',
      cards: [
        { type: 'code', num: '01', icon_svg: ICON_LAYERS, text: 'КАРТОЧКИ И ШРИФТ', kpi: '9:16 ФОРМАТ', at: 0 },
        { type: 'code', icon_svg: ICON_ZAP, text: 'ОБЫЧНАЯ ПЛАШКА', at: 6 },
        { type: 'code', icon_svg: ICON_SPARKLES, text: 'АКЦЕНТ В КАДРЕ', accent: true, at: 12 },
      ],
      overlays: [
        { type: 'stamp', target: 0, pos: 'tr', text: 'СТИЛЬ', at: 16, rot: -7 },
        { type: 'arrow', from: 1, to: 2, at: 18 },
      ],
      lettering: { text: 'Живой текст\nрядом с кадром', at: 12, arrow: 'none' },
    },
    {
      id: 'dark',
      label: '02 · ЭФФЕКТЫ',
      start: 90,
      end: 180,
      bg: 'dark',
      layout: 'grid_2_stack',
      cards: [
        { type: 'code', icon_svg: ICON_ZAP, text: 'НАЖАТИЕ И ПЕРЕКРАСКА', at: 0 },
        { type: 'code', icon_svg: ICON_SPARKLES, text: 'ЦВЕТОВОЙ АКЦЕНТ', accent: true, at: 8 },
      ],
      overlays: [
        { type: 'cursor_click', target: 0, at: 20, effect: 'both', tone: 'yellow' },
        { type: 'arrow', from: 0, to: 1, at: 18 },
        { type: 'stamp', target: 1, pos: 'tl', text: 'ЭФФЕКТ', at: 20, rot: -6 },
      ],
      lettering: { text: 'Контрастный\nтёмный режим', at: 12, arrow: 'none' },
    },
    {
      id: 'alert',
      label: '03 · ФИНАЛ',
      start: 180,
      end: 270,
      bg: 'red',
      layout: 'grid_2_stack',
      cards: [
        { type: 'code', num: '03', icon_svg: ICON_LAYERS, text: 'ПЛАШКА НА АКЦЕНТЕ', at: 0 },
        { type: 'code', icon_svg: ICON_SPARKLES, text: 'ГОТОВО К ЗАПУСКУ', kpi: '100% АВТО', accent: true, at: 8 },
      ],
      overlays: [
        { type: 'stamp', target: 0, pos: 'tr', text: 'ФИНАЛ', at: 16, rot: -6 },
        { type: 'arrow', from: 0, to: 1, at: 18 },
      ],
      lettering: { text: 'Своя палитра\nбез кода', at: 12, arrow: 'none' },
    },
    {
      id: 'cta',
      label: '04 · CTA',
      start: 270,
      end: 360,
      bg: 'paper',
      cta_platform_outro: true,
      lettering: { text: 'Проверим\nфинальный экран', at: 12, arrow: 'none' },
    },
  ],
  captions: [
    { f: 0, end: 90, lines: ['Удобный стиль', 'и *яркий* акцент'], times: [0, 5, 10, 15] },
    { f: 90, end: 180, lines: ['Выделяем *главное*', 'в каждом кадре'], times: [0, 5, 10, 15, 20], dark: true },
    { f: 180, end: 270, lines: ['Соберём ролик', 'за *пару* минут'], times: [0, 5, 10, 15], red: true },
    { f: 270, end: 360, lines: ['Напиши *ГАЙД* и я', 'сразу всё пришлю'], times: [0, 8, 16, 22, 28, 34] },
  ],
};
