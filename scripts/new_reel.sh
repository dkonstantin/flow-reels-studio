#!/usr/bin/env bash
# new_reel.sh - Генератор новой контентной единицы в exports/<Y>/<M>/<D>/<slug>/ (с assets/ и симлинком reels/<slug>)
set -e

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
ROOT_DIR="$(dirname "$SCRIPT_DIR")"

NAME="$1"
FORMAT="tactile"
NO_CHAR=0
CUSTOM_DATE=""

if [ -z "$NAME" ]; then
  echo "Использование: ./scripts/new_reel.sh <project-name> [--format tactile|explainer] [--date YYYY-MM-DD] [--no-char]"
  echo "Или короче:    ./reel new <project-name> [--format tactile|explainer] [--date YYYY-MM-DD] [--no-char]"
  exit 1
fi

shift
while [[ $# -gt 0 ]]; do
  case $1 in
    --format)
      if [[ $# -lt 2 ]]; then
        echo "Укажите формат: tactile или explainer" >&2
        exit 1
      fi
      FORMAT="$2"
      shift 2
      ;;
    --date)
      if [[ $# -lt 2 ]]; then
        echo "Укажите дату в формате YYYY-MM-DD" >&2
        exit 1
      fi
      CUSTOM_DATE="$2"
      shift 2
      ;;
    --no-char)
      NO_CHAR=1
      shift
      ;;
    *)
      echo "Неизвестный флаг: $1"
      exit 1
      ;;
  esac
done

case "$FORMAT" in
  tactile|explainer) ;;
  *)
    echo "Неизвестный формат: $FORMAT. Доступны tactile и explainer." >&2
    exit 1
    ;;
esac

SLUG="$(basename "$NAME")"
PY_BIN="${ROOT_DIR}/.venv/bin/python3"
if [ ! -x "$PY_BIN" ]; then
  PY_BIN="python3"
fi

# Синхронизируем токены из единого design-system.json
if [ -f "${ROOT_DIR}/scripts/sync_design_system.py" ]; then
  "$PY_BIN" "${ROOT_DIR}/scripts/sync_design_system.py" >/dev/null
fi

DATE_ARG=()
if [ -n "$CUSTOM_DATE" ]; then
  DATE_ARG=(--date "$CUSTOM_DATE")
fi

RELEASE_DIR="$("$PY_BIN" "${ROOT_DIR}/scripts/export_paths.py" "$SLUG" "${DATE_ARG[@]}")"
ASSETS_DIR="${RELEASE_DIR}/assets"
BUILD_DIR="${ASSETS_DIR}/build"

if [ -d "$BUILD_DIR" ] && [ -f "$BUILD_DIR/package.json" ]; then
  echo "[ERR] Проект '${SLUG}' уже инициализирован в ${RELEASE_DIR}"
  exit 1
fi

"$PY_BIN" "${ROOT_DIR}/scripts/export_paths.py" "$SLUG" "${DATE_ARG[@]}" --build >/dev/null

echo "=== СОЗДАНИЕ НОВОГО РОЛИКА: ${SLUG} (формат: ${FORMAT}) ==="
echo "Папка выпуска: ${RELEASE_DIR}"

if [ "$FORMAT" = "explainer" ]; then
  TEMPLATE_DIR="${ROOT_DIR}/templates/explainer-rail"
  rsync -a --exclude 'node_modules' --exclude 'out' --exclude 'public/voice.mp3' --exclude 'public/soundtrack.wav' "$TEMPLATE_DIR/" "$BUILD_DIR/"
  if [ -d "$TEMPLATE_DIR/node_modules" ]; then
    ln -sfn "$TEMPLATE_DIR/node_modules" "$BUILD_DIR/node_modules"
  fi
  mkdir -p "$BUILD_DIR/public"
  rm -rf "$BUILD_DIR/public/gifs"
  ln -sfn "${ASSETS_DIR}/gifs" "$BUILD_DIR/public/gifs"
else
  TEMPLATE_DIR="${ROOT_DIR}/templates/tactile-kinetic"
  rsync -a --exclude 'node_modules' --exclude 'out' --exclude 'assets/gifs' "$TEMPLATE_DIR/" "$BUILD_DIR/"
  if [ -d "$ROOT_DIR/node_modules" ]; then
    ln -sfn "$ROOT_DIR/node_modules" "$BUILD_DIR/node_modules"
  elif [ -d "$ROOT_DIR/assets/template/node_modules" ]; then
    ln -sfn "$ROOT_DIR/assets/template/node_modules" "$BUILD_DIR/node_modules"
  fi
  mkdir -p "$BUILD_DIR/assets"
  rm -rf "$BUILD_DIR/assets/gifs"
  ln -sfn "${ASSETS_DIR}/gifs" "$BUILD_DIR/assets/gifs"
  ln -sfn "${ROOT_DIR}/char" "$BUILD_DIR/char"
fi

chmod -R u+w "$BUILD_DIR" 2>/dev/null || true

cp "$ROOT_DIR/design-system.json" "$BUILD_DIR/release-style.json"
printf '{"version":2,"imports":{}}\n' > "$BUILD_DIR/studio-materials.json"

# Общие каталоги и симлинки для обратной совместимости
cd "$BUILD_DIR"
rm -rf out/ still_*.jpg *.mp4 *.mov 2>/dev/null || true
mkdir -p out

# Связываем reels/<slug> -> assets/build и meta-файлы с assets/
mkdir -p "${ROOT_DIR}/reels"
rm -rf "${ROOT_DIR}/reels/${SLUG}"
ln -sfn "$BUILD_DIR" "${ROOT_DIR}/reels/${SLUG}"

# Настройка персонажа
if [ "$NO_CHAR" -eq 1 ] && [ -f "char_config.json" ]; then
  echo '{"enabled": false}' > char_config.json
  echo "[CONFIG] Персонаж ОТКЛЮЧЕН (режим No-Avatar)"
elif [ -f "char_config.json" ]; then
  echo "[CONFIG] Стандартный персонаж ВКЛЮЧЕН"
fi

echo ""
echo "[OK] ПРОЕКТ УСПЕШНО СОЗДАН:"
echo "  Выпуск: ${RELEASE_DIR}"
echo "  Ассеты: ${ASSETS_DIR}"
echo "  Сборка: reels/${SLUG} -> assets/build"
echo "--------------------------------------------------------"
echo "Следующие шаги:"
echo "1. Запишите исходный сценарий в reels/${SLUG}/script.txt"
echo "2. Подготовьте текст: ./reel prep-voice ${SLUG} && ./reel lint-voice ${SLUG}"
echo "3. По команде на озвучку: ./reel voice ${SLUG}. Покажите voice.wav на утверждение."
echo "Полный маршрут и выдача промптов — AGENTS.md, раздел 6."
