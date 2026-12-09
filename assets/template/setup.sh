#!/usr/bin/env bash
# One-time setup: fonts (Google Fonts, OFL), textures, renderer dependency.
set -e
cd "$(dirname "$0")"
mkdir -p fonts assets out
G=https://github.com/google/fonts/raw/main/ofl
dl() { [ -s "fonts/$2" ] || curl -sSL -o "fonts/$2" "$1"; }
dl "$G/manrope/Manrope%5Bwght%5D.ttf" "Manrope[wght].ttf"
dl "$G/playfairdisplay/PlayfairDisplay-Italic%5Bwght%5D.ttf" "PlayfairDisplay-Italic[wght].ttf"
dl "$G/playfairdisplay/PlayfairDisplay%5Bwght%5D.ttf" "PlayfairDisplay[wght].ttf"
dl "$G/oswald/Oswald%5Bwght%5D.ttf" "Oswald[wght].ttf"
dl "$G/jetbrainsmono/JetBrainsMono%5Bwght%5D.ttf" "JetBrainsMono[wght].ttf"
python3 scripts/make_textures.py
[ -d node_modules/puppeteer-core ] || npm install --silent
command -v ffmpeg >/dev/null || echo "WARNING: ffmpeg missing"
[ -x "${CHROME:-/usr/bin/chromium}" ] || echo "WARNING: set CHROME=/path/to/chrome"
echo "setup ok -> node render.mjs --stills 20,200,520"
