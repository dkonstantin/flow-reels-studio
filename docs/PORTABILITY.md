# Руководство по переносимости

Данный документ описывает протокол переноса видеодвижка **Alexeev Reels** на другой компьютер, новый аккаунт, сервер или в проект другого AI-агента.

---

## 1. Установка на новом компьютере

### Шаг 1. Клонирование репозитория
```bash
git clone https://github.com/dkonstantin/flow-reels-studio.git
cd flow-reels-studio
```

### Шаг 2. Запуск автоматического установщика
```bash
./setup.sh
```
Скрипт выполняет полный цикл подготовки:
1. Проверяет наличие системных утилит (`python3`, `node`, `ffmpeg`, `google-chrome`).
2. Создает изолированное виртуальное окружение `.venv` и ставит Python-библиотеки из `requirements.txt`.
3. Устанавливает Node.js модули из `package.json` (`puppeteer-core`, `lucide-static`).
4. Создает файл `.env` из шаблона `.env.example` (если он еще не создан).
5. По флагу `--install-skill` привязывает скилл к Antigravity (`~/.gemini/config/skills/alexeev-reels`).
6. Запускает встроенный модуль диагностики `./reel doctor`.

### Шаг 3. Заполнение ключей доступа
Откройте файл `.env` в любом текстовом редакторе и вставьте ваши ключи:
```bash
nano .env   # или используйте ваш редактор
```

### Шаг 4. Проверка готовности системы
```bash
./reel doctor
```
Команда выведет статус каждого компонента и подтвердит валидность API-ключей.

---

## 2. Спецификация ключей и доступов (.env)

| Переменная | Назначение | Где получить | Проверка работоспособности |
| :--- | :--- | :--- | :--- |
| `LUMEAN_API_KEY` | Синтез речи через Lumean с вашим шаблоном | В личном кабинете Lumean Studio | `./reel doctor` или `./reel voice <slug> "тест"` |
| `ELEVENLABS_API_KEY` | Синтез речи через ElevenLabs с вашим голосом | В кабинете ElevenLabs | Настройки студии |
| `KIE_API_KEY` | Автоматическая генерация GIF через Kie.ai (`gpt-image-2-6-economy`) | В кабинете https://kie.ai/ | `./reel doctor` или `./reel gif <slug>` |
| `TELEGRAM_BOT_TOKEN` | Авто-отправка готовых роликов в Telegram | У бота @BotFather в Telegram | `./reel tg-test` |
| `TELEGRAM_CHAT_ID` | ID чата или канала получателя | У бота @userinfobot | `./reel tg-test` |
| `ASSEMBLER_CHROME_PATH` | Путь к Google Chrome для headless-рендера (опционально) | Заполняется только при нестандартном пути к браузеру | Авто-поиск в системе |

### Промпты для GIF и обложек 9:16
В ручном режиме используется выдача промптов и импорт файлов:
1. `./reel sticker --plan <plan> --slug <slug>` формирует промпты GIF для выдачи пользователю в чат, а `--import` распаковывает готовые файлы.
2. `./reel cover <slug> --bg paper` формирует промпт обложки 9:16 и путь к референсу персонажа для выдачи в чат, а `--import <путь>` нормализует готовый файл в `1080×1920`.

---

В автоматическом режиме откройте «Настройки → GIF», выберите «Автоматический · Kie.ai API» и укажите ключ `KIE_API_KEY` в разделе «Ключи и боты» (или в `.env`). Студия генерирует GIF через API Kie.ai, при отказе модели пробует модифицированный промпт и только при окончательном сбое переводит плашку в ручной режим (`prompts-fallback.md`).

## 3. Системные требования по платформам

### macOS
Для работы требуются:
* Python 3.10+
* Node.js 18+
* FFmpeg
* Google Chrome

Установка недостающих компонентов через Homebrew:
```bash
brew install python node ffmpeg
```

### Windows

На Windows 10 22H2 и Windows 11 (Intel/AMD x64) клонируйте проект в Ubuntu 24.04 в WSL 2 и используйте `./windows/setup-wsl.sh`. [Установка и запуск из репозитория](../README.md#windows-через-wsl-2)

### Linux (Ubuntu / Debian)
```bash
sudo apt update
sudo apt install -y python3 python3-venv python3-pip nodejs npm ffmpeg
# Установка Google Chrome:
wget https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb
sudo dpkg -i google-chrome-stable_current_amd64.deb || sudo apt -f install -y
```

---

## 4. Перенос между AI-ассистентами и аккаунтами

### Работа в Google Antigravity
Если вы перешли на другой аккаунт Antigravity или новый компьютер:
1. Запустите:
   ```bash
   ./setup.sh --install-skill
   ```
2. Скрипт создаст симлинк в каталоге `~/.gemini/config/skills/alexeev-reels`.
3. Любой новый сеанс Antigravity мгновенно подхватит скилл со всеми правилами и спецификациями.

### Работа в Codex, Claude Code, Cursor, Windsurf
Проект спроектирован полностью автономно:
* Единый главный регламент для любого AI-ассистента — файл [AGENTS.md](../AGENTS.md) (на него ссылаются `CLAUDE.md`, `.cursorrules`, `.windsurfrules`). Подробности по этапам — в [AGENT.md](../AGENT.md), [SKILL.md](../SKILL.md), [REEL_CHECKLIST.md](REEL_CHECKLIST.md) и [references/motion-curves.md](../references/motion-curves.md).
* Вся документация и правила находятся внутри репозитория, поэтому Codex, Claude Code, Cursor и Antigravity работают по единому стандарту без скрытых внешних файлов.

---

## 5. Встроенные команды самодиагностики

```bash
# Полный аудит окружения, зависимостей и ключей:
./reel doctor

# Проверка отправки тестового сообщения в Telegram:
./reel tg-test

# Проверка верстки и коллизий сцен ролика:
./reel check <project-slug>

# Проверка аудиодорожки и хронометража:
./reel inspect <project-slug>
```
