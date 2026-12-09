'use strict';

const lipsyncPrompt = `Подключи мои четыре позы и настрой липсинк по навыку character-lipsync.

Покажи губы крупным планом в каждой позе: рот закрыт, приоткрыт и открыт. Проверь, что рот открывается по линии губ, уголки не съезжают, а лицо сохраняет форму. Если найдёшь дефекты, исправь их и повтори проверку.

Покажи проверочные кадры и кратко напиши результат по каждой из четырёх поз. Тестовый ролик пока не собирай. Дождись, когда я пришлю референсы оформления.`;
const setupPrompt = 'Липсинк проверен. Собери тестовый ролик с моим персонажем и готовой озвучкой из комплекта. Возьми оформление из приложенных примеров или используй текущие настройки, если я выбрал их. Покажи субтитры, карточки, иконки, стрелку, печать и смену фонов. Проверь движение губ в такт речи и на сменах поз. Открой ролик для правок.';

function bindPrompt(buttonId, outputId, prompt) {
  const btn = document.getElementById(buttonId);
  if (!btn) return;
  btn.addEventListener('click', async () => {
    const output = document.getElementById(outputId);
    if (!output) return;
    try {
      await navigator.clipboard.writeText(prompt);
      output.textContent = 'Вставьте запрос в чат Codex в папке студии.';
    } catch {
      output.textContent = prompt;
    }
  });
}

bindPrompt('copyLipsync', 'lipsyncStatus', lipsyncPrompt);
bindPrompt('copySetup', 'setupStatus', setupPrompt);
