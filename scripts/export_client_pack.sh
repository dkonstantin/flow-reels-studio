#!/usr/bin/env bash
# export_client_pack.sh - Собирает чистую копию проекта Flow Reels для передачи клиенту.
# Исключает личные ключи (.env), готовые выпуски (exports/), кэши, .venv, node_modules,
# личную историю правок и сбрасывает бренд в копии на нейтральный стартовый шаблон.

set -euo pipefail

ROOT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
OUT_DIR="$(dirname "$ROOT_DIR")/flow-reels-client-pack"
MAKE_ZIP=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --out)
      OUT_DIR="$2"
      shift 2
      ;;
    --zip)
      MAKE_ZIP=1
      shift
      ;;
    *)
      echo "[ERR] Неизвестный аргумент: $1"
      exit 1
      ;;
  esac
done

echo "[INFO] Сборка клиентского пакета в: $OUT_DIR"
OUT_DIR="$(python3 -c 'import os,sys; print(os.path.abspath(sys.argv[1]))' "$OUT_DIR")"
if [[ -e "$OUT_DIR" || -L "$OUT_DIR" || ( "$MAKE_ZIP" -eq 1 && -e "${OUT_DIR}.zip" ) ]]; then
  echo "[ERR] Выберите новую папку для пакета: $OUT_DIR" >&2
  exit 1
fi
case "$OUT_DIR/" in
  "$ROOT_DIR/exports/"*) ;;
  "$ROOT_DIR/"*) echo "[ERR] Внутри проекта сохраняйте пакет в exports/" >&2; exit 1 ;;
esac
mkdir -p "$OUT_DIR"

rsync -a \
  --exclude '.git' \
  --include '.env.example' \
  --exclude '.env*' \
  --exclude '*.env.local' \
  --exclude '/[0-9]*/' \
  --exclude '/char/portraits' \
  --exclude '/char/skins' \
  --exclude '/music/studio' \
  --exclude '.cache' \
  --exclude '.assembler' \
  --exclude '/char/outfits' \
  --exclude '/char/sprites' \
  --exclude '/char/pose*.png' \
  --exclude '/assets/templates/explainer-rail/public/char' \
  --exclude '/assets/template/assets/avatar/_orig' \
  --exclude '/assets/templates/explainer-rail/public/_orig' \
  --exclude '/IMG_*.jpg' \
  --exclude '/tools/style_editor/avatar.png' \
  --exclude '/tools/style_editor/app.js' \
  --exclude '/tools/style_editor/editor.css' \
  --exclude '/tools/style_editor/setup-complete.json' \
  --exclude '/tools/style_editor/custom_style_presets.json' \
  --exclude '/docs/Обучение Поток контента — *.docx' \
  --include '/reels/.gitkeep' \
  --exclude '/reels/*' \
  --exclude 'gif-inbox' \
  --include '/assets/gifs/samples/' \
  --include '/assets/gifs/samples/*' \
  --exclude '/assets/gifs/*' \
  --include '/library/videos/.gitkeep' \
  --exclude '/library/videos/*' \
  --exclude 'out' \
  --exclude '*.zip' \
  --exclude '*.mp4' \
  --exclude '*.mov' \
  --exclude '*.avi' \
  --exclude '*.webm' \
  --exclude '*.mkv' \
  --exclude '*.m4v' \
  --exclude '*.log' \
  --exclude 'public/soundtrack.wav' \
  --exclude 'public/voice.mp3' \
  --exclude '.venv' \
  --exclude 'node_modules' \
  --exclude 'assets/templates/explainer-rail/node_modules' \
  --exclude 'exports' \
  --exclude '.flow-reels-*' \
  --exclude 'studio-hub' \
  --exclude '__pycache__' \
  --exclude '*.pyc' \
  --exclude '.DS_Store' \
  --exclude 'assets/audio/cta/*.wav' \
  --exclude 'assets/audio/cta/*.mp3' \
  --exclude 'assets/audio/cta/*.words.json' \
  --exclude 'memory/.memory.lock' \
  "$ROOT_DIR/" "$OUT_DIR/"

# Очищаем личные симлинки проектов в reels/ (оставляем только структурные ссылки)
if [[ -d "$OUT_DIR/reels" ]]; then
  for item in "$OUT_DIR/reels"/*; do
    base="$(basename "$item")"
    case "$base" in
      assets|char|exports|templates|.gitkeep) ;;
      *) rm -rf "$item" ;;
    esac
  done
fi

mkdir -p "$OUT_DIR/exports" "$OUT_DIR/assets/audio/cta"
touch "$OUT_DIR/exports/.gitkeep"
mkdir -p "$OUT_DIR/reels"
for entry in exports char assets templates; do ln -sfn "../$entry" "$OUT_DIR/reels/$entry"; done

cat > "$OUT_DIR/assets/gifs/index.json" <<'EOF'
{
  "count": 0,
  "items": []
}
EOF

# Сбрасываем личную историю обложек и лог правок в клиентской копии
cat > "$OUT_DIR/memory/cover_history.json" <<'EOF'
{
  "covers": []
}
EOF

cat > "$OUT_DIR/memory/corrections_log.md" <<'EOF'
# Лог правок и уроков

Здесь автоматически фиксируются ваши правки через `./reel learn`.
EOF

# Сбрасываем бренд в клиентской копии design-system.json на нейтральный стартовый шаблон
PY_BIN="$ROOT_DIR/.venv/bin/python3"
[[ -x "$PY_BIN" ]] || PY_BIN=python3
"$PY_BIN" - "$OUT_DIR" <<'PY'
import json, sys
from pathlib import Path

out_dir = Path(sys.argv[1])
ds_path = out_dir / "design-system.json"
if ds_path.is_file():
    ds = json.loads(ds_path.read_text(encoding="utf-8"))
    ds["brand"] = {
        "name": "ПОТОК КОНТЕНТА",
        "handle": "@your.brand",
        "telegram_bot": "@your_bot",
        "telegram_url": "t.me/your_bot",
    }
    ds["production"] = {"gif_count": 8, "music_percent": 22, "music": "", "music_name": "", "music_tracks": []}
    ds.pop("calibration", None)
    ds.pop("profile_headers", None)
    ds.pop("voice_template", None)
    ds.pop("voice_provider", None)
    ds.pop("elevenlabs_voice_id", None)
    char = ds.setdefault("character_defaults", {})
    char.pop("portrait", None)
    char.pop("skin", None)
    char["use_placeholder"] = False
    ds_path.write_text(json.dumps(ds, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

# Очищаем заготовки демо-аватаров шаблона, чтобы клиент сразу загружал своего персонажа.
import shutil as _shutil
_shutil.rmtree(out_dir / "char/placeholder", ignore_errors=True)
for relative in ("assets/template/assets/avatar", "assets/templates/explainer-rail/public", "explainer_avatar/sprites"):
    folder = out_dir / relative
    if folder.is_dir():
        (folder / "alexeev_avatar.png").unlink(missing_ok=True)
        for av_png in folder.glob("avatar_mouth_*.png"):
            av_png.unlink(missing_ok=True)

# Нейтральные шапки заменяют скриншоты каналов владельца.
from PIL import Image, ImageDraw, ImageFont
font = ImageFont.truetype(str(out_dir / "assets/template/fonts/BebasNeue-Cyrillic.ttf"), 54)
for platform in ("youtube", "tiktok"):
    header = Image.new("RGB", (960, 260), "#19191c")
    ImageDraw.Draw(header).text((50, 85), f"{platform.upper()}   @your.brand", font=font, fill="white")
    for dest in out_dir.rglob(f"{platform}_header.jpg"):
        header.save(dest, quality=90)

lessons = out_dir / "memory/lessons.json"
doc = json.loads(lessons.read_text())
doc["rules"] = [r for r in doc.get("rules", []) if r.get("source") == "system_baseline"]
lessons.write_text(json.dumps(doc, indent=2, ensure_ascii=False) + "\n")

# Архив хранит только относительные ссылки внутри дистрибутива.
for link in out_dir.rglob("*"):
    if link.is_symlink() and (Path(link.readlink()).is_absolute() or not link.resolve().is_relative_to(out_dir.resolve())):
        raise SystemExit(f"Внешняя ссылка в пакете: {link.relative_to(out_dir)}")

# Синхронизируем токены внутри клиентской копии
import subprocess
subprocess.run([sys.executable, str(out_dir / "scripts" / "sync_design_system.py")], check=True)
PY

chmod +x "$OUT_DIR/reel" "$OUT_DIR/setup.sh" "$OUT_DIR/scripts/export_client_pack.sh" 2>/dev/null || true

# Фиксируем чистый манифест целостности и переводим файлы ядра в read-only
"$PY_BIN" "$OUT_DIR/scripts/core_integrity.py" --update --lock --root "$OUT_DIR"

echo "[OK] Чистая папка готова: $OUT_DIR"
echo "     Клиенту: docs/CLIENT_ONBOARDING.md. Панель открывается командой ./reel studio."

if [[ "$MAKE_ZIP" -eq 1 ]]; then
  ZIP_PATH="${OUT_DIR}.zip"
  "$PY_BIN" - "$OUT_DIR" "$ZIP_PATH" <<'PY'
import os
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

folder, output = map(Path, sys.argv[1:])
with NamedTemporaryFile(dir=output.parent, delete=False) as file:
    temporary_archive = Path(file.name)
try:
    with ZipFile(temporary_archive, "w", compression=ZIP_DEFLATED) as archive:
        archive.write(folder, folder.name)
        for path in sorted(folder.rglob("*")):
            name = path.relative_to(folder.parent).as_posix()
            if path.is_symlink():
                entry = ZipInfo(name)
                entry.create_system = 3  # Unix file modes mark the entry as a symlink.
                entry.external_attr = path.lstat().st_mode << 16
                archive.writestr(entry, os.readlink(path))
            else:
                archive.write(path, name)
    os.replace(temporary_archive, output)
finally:
    temporary_archive.unlink(missing_ok=True)
PY
  echo "[OK] ZIP-архив создан: $ZIP_PATH"
fi
