# AGENT.md — Краткая памятка Flow Reels

Единый и актуальный производственный регламент для всех AI-агентов находится в [AGENTS.md](AGENTS.md). Не дублируй правила и не читай справочники `SKILL.md`, `docs/REEL_CHECKLIST.md`, `docs/GIF_PROMPTS_GUIDE.md` или исходники `scripts/*.py` при обычном производстве ролика.

## Быстрый старт по этапам
1. **Текущий шаг выпуска:** `./reel next <slug>`.
2. **Озвучка (Gate 1):** `./reel prep-voice <slug> && ./reel lint-voice <slug> && ./reel voice <slug>` -> утверждение -> `./reel next <slug> --approve voice`.
3. **Сцены и GIF:** отредактируй компактный `assets/scene-plan.json` (тайминги субтитров вынесены в `captions.json`), поставь `"editorial_ready": true` -> `./reel materials <slug>` -> проверь `FLOW_GIF_MODE` в `.env`: при `kie` запусти `./reel gif <slug>`; при `manual` не запускай `./reel gif` и не предлагай включать Kie.ai — сразу выведи в чат промпты из `gif-inbox/prompts.md` и после файлов выполни `./reel sticker --plan <build>/scene-plan.json --slug <slug> --import` -> проверь один лист `assets/gif_review_sheet.jpg`.
4. **Черновик Instagram (Gate 2):** `./reel render <slug> --platform instagram` -> проверь `${slug}_scene_review.jpg` -> `./reel visual-qa <slug> --notes "..."` -> утверждение (`./reel next <slug> --approve draft`).
5. **Обложка 9:16 и 2-я версия (Gate 3):**
   - **Веб-студия (`/review.html`):** всё выполняется автоматически без агента (промпт/автогенерация Kie.ai, загрузка файла, автосборка 2-й версии и утверждение финала).
   - **Через CLI:** в режиме `kie` — `./reel cover <slug> --render`; в ручном — `./reel cover <slug>` -> после получения файла `./reel cover <slug> --import <путь> --render` (автопроверка `_other.mp4` выполняется скриптом сама).
6. **Отправка:** `./reel telegram <slug> --platform all` -> статус `Создано` в Notion -> `./reel next <slug> --approve delivered`.
