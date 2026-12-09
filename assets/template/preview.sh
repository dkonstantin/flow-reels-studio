#!/usr/bin/env bash
# preview.sh - Rapid visual QA: renders specific frames in ~2 seconds without full video build
set -e
export PATH="/opt/homebrew/bin:$PATH"
export CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"

cd "$(dirname "$0")"

FRAMES="${1:-0,150,300,600,900}"
echo "=== RENDERING FAST PREVIEW STILLS: $FRAMES ==="
node render.mjs --stills "$FRAMES"

echo ""
echo "=== STILLS GENERATED IN out/ ==="
for f in $(echo $FRAMES | tr ',' ' '); do
  if [ -f "out/still_${f}.jpg" ]; then
    ls -lh "out/still_${f}.jpg"
  fi
done
