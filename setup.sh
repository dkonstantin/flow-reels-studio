#!/usr/bin/env bash
# ==============================================================================
# setup.sh - Автоматическое развертывание и настройка Alexeev Reels
# Поддерживаемые ОС: macOS, Linux
# ==============================================================================
set -e

DIR="$(cd "$(dirname "$0")" && pwd)"
cd "$DIR"

export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

echo "=================================================================="
echo "РАЗВЕРТЫВАНИЕ СИСТЕМЫ ALEXEEV REELS"
echo "Директория: $DIR"
echo "=================================================================="

# ------------------------------------------------------------------------------
# 1. Проверка системных утилит
# ------------------------------------------------------------------------------
echo ""
echo "--- Шаг 1: Проверка системных утилит ---"

MISSING_DEPS=0

# Python 3 (предпочитаем 3.11 / 3.12 для максимальной совместимости с ML-пакетами)
PY_BIN=""
for cand in python3.11 python3.12 python3.10 python3; do
  if command -v "$cand" >/dev/null 2>&1; then
    PY_BIN="$(command -v "$cand")"
    break
  fi
done

if [ -n "$PY_BIN" ]; then
  PY_VER="$("$PY_BIN" -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")')"
  echo "[OK] Python 3 найден: $PY_BIN (версия $PY_VER)"
else
  echo "[FAIL] Python 3 не найден в системе"
  MISSING_DEPS=1
fi

# Node.js
if command -v node >/dev/null 2>&1; then
  echo "[OK] Node.js найден: $(command -v node) ($("$(command -v node)" --version))"
else
  echo "[FAIL] Node.js не найден в системе"
  MISSING_DEPS=1
fi

# FFmpeg
if command -v ffmpeg >/dev/null 2>&1; then
  echo "[OK] FFmpeg найден: $(command -v ffmpeg)"
else
  echo "[FAIL] FFmpeg не найден в системе"
  MISSING_DEPS=1
fi

# Google Chrome
CHROME_FOUND=0
if [ -n "$ASSEMBLER_CHROME_PATH" ] && [ -f "$ASSEMBLER_CHROME_PATH" ]; then
  CHROME_FOUND=1
  echo "[OK] Google Chrome задан через переменную: $ASSEMBLER_CHROME_PATH"
elif [ -f "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" ]; then
  CHROME_FOUND=1
  echo "[OK] Google Chrome найден: /Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
elif command -v google-chrome >/dev/null 2>&1; then
  CHROME_FOUND=1
  echo "[OK] Google Chrome найден: $(command -v google-chrome)"
elif command -v chromium >/dev/null 2>&1; then
  CHROME_FOUND=1
  echo "[OK] Chromium найден: $(command -v chromium)"
fi

if [ "$CHROME_FOUND" -eq 0 ]; then
  echo "[WARN] Google Chrome не обнаружен в стандартных путях"
  echo "       Для headless-рендера установите Google Chrome или укажите ASSEMBLER_CHROME_PATH в .env"
fi

if [ "$MISSING_DEPS" -eq 1 ]; then
  echo ""
  echo "[!] ОБНАРУЖЕНЫ ОТСУТСТВУЮЩИЕ СИСТЕМНЫЕ ЗАВИСИМОСТИ!"
  echo "Команды для установки:"
  if [[ "$OSTYPE" == "darwin"* ]]; then
    echo "  macOS (Homebrew): brew install python node ffmpeg"
  else
    echo "  Ubuntu/Debian:    sudo apt update && sudo apt install -y python3 python3-venv python3-pip nodejs npm ffmpeg"
  fi
  echo ""
  read -p "Продолжить настройку проекта? (y/n): " -n 1 -r
  echo ""
  if [[ ! $REPLY =~ ^[Yy]$ ]]; then
    exit 1
  fi
fi

# ------------------------------------------------------------------------------
# 2. Инициализация Python Virtualenv (.venv)
# ------------------------------------------------------------------------------
echo ""
echo "--- Шаг 2: Настройка виртуального окружения Python (.venv) ---"

VENV_DIR="$DIR/.venv"
RECREATE_VENV=0

if [ -d "$VENV_DIR" ]; then
  # Проверяем, работает ли python и pip
  if ! "$VENV_DIR/bin/python3" -c "import sys" >/dev/null 2>&1 || ! "$VENV_DIR/bin/pip" --version >/dev/null 2>&1; then
    echo "[INFO] Текущий .venv поврежден или перенесен с другого пути. Пересоздаем..."
    RECREATE_VENV=1
  fi
else
  RECREATE_VENV=1
fi

if [ "$RECREATE_VENV" -eq 1 ]; then
  echo "[INFO] Создание изолированного окружения: $VENV_DIR"
  rm -rf "$VENV_DIR"
  "$PY_BIN" -m venv "$VENV_DIR"
fi

echo "[INFO] Установка Python-зависимостей из requirements.txt..."
"$VENV_DIR/bin/python3" -m pip install --upgrade pip --quiet
"$VENV_DIR/bin/python3" -m pip install -r "$DIR/requirements.txt" --quiet
echo "[OK] Python-зависимости успешно установлены"

# ------------------------------------------------------------------------------
# 3. Установка Node.js модулей
# ------------------------------------------------------------------------------
echo ""
echo "--- Шаг 3: Настройка Node.js зависимостей ---"

if command -v npm >/dev/null 2>&1; then
  echo "[INFO] Установка npm пакетов в корне проекта (puppeteer-core, lucide-static)..."
  npm install --quiet --no-audit --no-fund
  if [ -d "$DIR/assets/templates/explainer-rail" ] && [ -f "$DIR/assets/templates/explainer-rail/package.json" ]; then
    echo "[INFO] Установка npm пакетов для шаблона explainer-rail (Remotion)..."
    (cd "$DIR/assets/templates/explainer-rail" && npm install --quiet --no-audit --no-fund)
  fi
  echo "[OK] Node.js зависимости установлены"
else
  echo "[WARN] npm не найден, пропуск установки node_modules"
fi

# ------------------------------------------------------------------------------
# 4. Конфигурация .env
# ------------------------------------------------------------------------------
echo ""
echo "--- Шаг 4: Конфигурация ключей окружения (.env) ---"

if [ ! -f "$DIR/.env" ]; then
  if [ -f "$DIR/.env.example" ]; then
    cp "$DIR/.env.example" "$DIR/.env"
    echo "[INFO] Создан файл .env из шаблона .env.example"
    echo "[!] Добавьте ключи в разделе «Админка» после запуска ./reel style:"
    echo "    - LUMEAN_API_KEY"
    echo "    - TELEGRAM_BOT_TOKEN"
    echo "    - TELEGRAM_CHAT_ID"
  fi
else
  echo "[OK] Файл .env уже существует"
fi

# ------------------------------------------------------------------------------
# 5. Интеграция с Antigravity / AI-ассистентом
# ------------------------------------------------------------------------------
echo ""
echo "--- Шаг 5: Проверка интеграции со скиллом Antigravity ---"

GEMINI_SKILLS_DIR="$HOME/.gemini/config/skills"
TARGET_SKILL_LINK="$GEMINI_SKILLS_DIR/alexeev-reels"

INSTALL_SKILL=0
if [[ "$*" == *"--install-skill"* ]]; then
  INSTALL_SKILL=1
fi

if [ "$INSTALL_SKILL" -eq 1 ] && [ -d "$GEMINI_SKILLS_DIR" ]; then
  echo "[INFO] Регистрация скилла в Antigravity: $TARGET_SKILL_LINK"
  rm -rf "$TARGET_SKILL_LINK"
  ln -sf "$DIR" "$TARGET_SKILL_LINK"
  echo "[OK] Скилл alexeev-reels успешно привязан к Antigravity"
elif [ -e "$TARGET_SKILL_LINK" ]; then
  echo "[OK] Скилл alexeev-reels уже установлен в Antigravity"
else
  echo "[INFO] Скилл alexeev-reels не найден в $GEMINI_SKILLS_DIR (для привязки: ./setup.sh --install-skill)"
fi

# ------------------------------------------------------------------------------
# 6. Запуск самодиагностики
# ------------------------------------------------------------------------------
echo ""
echo "--- Шаг 6: Финальная самодиагностика системы ---"
"$VENV_DIR/bin/python3" "$DIR/scripts/doctor.py"
