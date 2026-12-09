#!/usr/bin/env bash
set -euo pipefail

target="$HOME/flow-reels"
archive=${1:?Укажите путь к flow-reels.tar.gz}
source /etc/os-release
if [[ "$ID" != ubuntu || "$VERSION_ID" != 24.04 || "$(uname -m)" != x86_64 || "${WSL_DISTRO_NAME:-}" != Ubuntu-24.04 || "${WSL_INTEROP:-}" == '' ]]; then
  echo 'Для этого комплекта нужна Ubuntu 24.04 x64 в WSL 2.' >&2
  exit 1
fi
if [[ "$(uname -r)" != *[Mm]icrosoft-standard* ]]; then
  echo 'Этот комплект требует WSL 2. Передайте автору сообщение, что Ubuntu запустилась без ядра WSL 2.' >&2
  exit 1
fi
exec 9>"$HOME/.flow-reels-install.lock"
flock 9
if [[ -e "$target" && ! -f "$target/.flow-reels-wsl" ]]; then
  echo "Папка $target уже занята другой студией. Обратитесь к автору." >&2
  exit 1
fi

if [[ -d "$target" ]]; then
  mkdir -p "$target/exports/.studio"
  exec 8>>"$target/exports/.studio/server.lock"
  if ! flock -n 8; then
    echo 'Закройте окно сервера Flow Reels и снова запустите установку.' >&2
    exit 1
  fi
fi

echo 'Устанавливаем программы для сборки роликов.'
sudo apt-get update
sudo apt-get install -y python3 python3-venv nodejs npm ffmpeg rsync ca-certificates curl fonts-dejavu-core
if ! command -v google-chrome >/dev/null; then
  temp_dir=$(mktemp -d)
  trap 'rm -rf -- "$temp_dir"' EXIT
  chmod 755 "$temp_dir"
  curl --fail --location --retry 3 https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb -o "$temp_dir/chrome.deb"
  sudo apt-get install -y "$temp_dir/chrome.deb"
fi

stage=$(mktemp -d "$HOME/.flow-reels-install.XXXXXXXX")
trap 'rm -rf -- "$stage"; if [[ -n "${temp_dir:-}" ]]; then rm -rf -- "$temp_dir"; fi; if [[ -n "${probe:-}" ]]; then rm -f -- "$probe"; fi' EXIT
tar -xzf "$archive" -C "$stage"
if [[ ! -d "$target" ]]; then
  touch "$stage/.flow-reels-wsl"
  mv -T -- "$stage" "$target"
else
  rsync -a --checksum "$stage/scripts/" "$target/scripts/"
  rsync -a --checksum \
    --exclude '/app.js' \
    --exclude '/editor.css' \
    --exclude '/avatar.png' \
    --exclude '/setup-complete.json' \
    --exclude '/custom_style_presets.json' \
    "$stage/tools/style_editor/" "$target/tools/style_editor/"
  for file in AGENTS.md reel setup.sh requirements.txt package.json package-lock.json assets/template/src/plan_runner.js core_manifest.json; do
    if [[ -f "$stage/$file" ]]; then
      rm -f -- "$target/$file"
      cp -- "$stage/$file" "$target/$file"
    fi
  done
  if [[ -f "$target/scripts/core_integrity.py" ]]; then
    python3 "$target/scripts/core_integrity.py" --update --lock --root "$target" >/dev/null
  fi
fi

cd "$target"
export CHROME=/usr/bin/google-chrome
export ASSEMBLER_CHROME_PATH="$CHROME"
./setup.sh
.venv/bin/python3 -c 'import cv2, faster_whisper, fontTools, numpy, PIL, requests, scipy'
node -e "require('puppeteer-core')"
node -e "require('./assets/templates/explainer-rail/node_modules/remotion')"
touch .flow-reels-ready
echo 'Установка завершена.'
printf 'Папка для Codex: '
wslpath -w "$target"
