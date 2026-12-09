#!/usr/bin/env bash
set -euo pipefail

repo_root=$(cd -- "$(dirname -- "$0")/.." && pwd)
if [[ -r /etc/os-release ]]; then
  # shellcheck source=/dev/null
  source /etc/os-release
fi
if [[ "${ID:-}" != ubuntu || "${VERSION_ID:-}" != 24.04 || "$(uname -m)" != x86_64 || "$(uname -r)" != *[Mm]icrosoft-standard* ]]; then
  echo 'Откройте Ubuntu 24.04 x64 в WSL 2 и повторите команду.' >&2
  exit 1
fi

sudo apt-get update
sudo apt-get install -y python3 python3-venv nodejs npm ffmpeg ca-certificates curl fonts-dejavu-core
if ! command -v google-chrome >/dev/null; then
  chrome_package_dir=$(mktemp -d)
  trap 'rm -rf -- "$chrome_package_dir"' EXIT
  chmod 755 "$chrome_package_dir"
  chrome_package="$chrome_package_dir/google-chrome.deb"
  curl --fail --location --retry 3 https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb -o "$chrome_package"
  sudo apt-get install -y "$chrome_package"
fi

cd "$repo_root"
./setup.sh
.venv/bin/python3 -c 'import cv2, faster_whisper, fontTools, numpy, PIL, requests, scipy'
node -e "require('puppeteer-core'); require('./assets/templates/explainer-rail/node_modules/remotion')"
