#!/usr/bin/env bash
set -euo pipefail
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

TARGET_FILE="$0"
while [ -h "$TARGET_FILE" ]; do
  TARGET_DIR="$(cd "$(dirname "$TARGET_FILE")" && pwd)"
  TARGET_FILE="$(readlink "$TARGET_FILE")"
  [[ $TARGET_FILE != /* ]] && TARGET_FILE="$TARGET_DIR/$TARGET_FILE"
done
SCRIPT_DIR="$(cd "$(dirname "$TARGET_FILE")" && pwd)"

if [ -f "$SCRIPT_DIR/package.json" ]; then
  PROJECT_DIR="$SCRIPT_DIR"
else
  PROJECT_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
fi

PROBE="$PROJECT_DIR"
REPO_ROOT=""
while [ "$PROBE" != "/" ]; do
  if [ -f "$PROBE/design-system.json" ] && [ -d "$PROBE/scripts" ]; then
    REPO_ROOT="$PROBE"
    break
  fi
  PROBE="$(dirname "$PROBE")"
done
[ -z "$REPO_ROOT" ] && REPO_ROOT="$(cd "$PROJECT_DIR/../.." && pwd)"

CUR_DIR_NAME="$(basename "$PROJECT_DIR")"
PARENT_DIR_NAME="$(basename "$(dirname "$PROJECT_DIR")")"
if [ "$CUR_DIR_NAME" = "build" ] && [ "$PARENT_DIR_NAME" = "assets" ]; then
  PROJECT_NAME="$(basename "$(dirname "$(dirname "$PROJECT_DIR")")")"
else
  PROJECT_NAME="$CUR_DIR_NAME"
fi
PLATFORM="${1:-all}"

cd "$PROJECT_DIR"
mkdir -p out

PYTHON="python3"
if [ -f "$REPO_ROOT/.venv/bin/python3" ]; then
  PYTHON="$REPO_ROOT/.venv/bin/python3"
fi

if [ -f "scene-plan.json" ]; then
  echo "=== 1. PREPARING EXPLAINER TIMELINE, LIPSYNC & AUDIO MIX ==="
  if [ "$PLATFORM" = "instagram" ]; then
    "$PYTHON" "$REPO_ROOT/scripts/prepare_explainer_build.py" . --instagram-preview
  else
    "$PYTHON" "$REPO_ROOT/scripts/prepare_explainer_build.py" .
  fi
elif [ -f scripts/build_timeline_and_assets.py ]; then
  echo "=== 1. BUILDING TIMELINE AND ASSETS ==="
  "$PYTHON" scripts/build_timeline_and_assets.py
fi

if [ "${FLOW_SKIP_QA:-0}" != "1" ] && [ -f "$REPO_ROOT/scripts/qa_audit.mjs" ] && [ -f "scene-plan.json" ]; then
  echo "=== 1.5. RUNNING UNIVERSAL QA AUDIT ==="
  node "$REPO_ROOT/scripts/qa_audit.mjs" --dir . --plan scene-plan.json --format explainer
fi

EXPORT_DIR="$("$PYTHON" "$REPO_ROOT/scripts/export_paths.py" "$PROJECT_NAME")"
EXPORT_REL="${EXPORT_DIR#"$REPO_ROOT/exports/"}"

# Hardware-adaptive concurrency & single cached Remotion bundle
REMOTION_CONC="$("$PYTHON" -c "
import sys, json
sys.path.insert(0, '$REPO_ROOT/scripts')
from render_cache import detect_hardware_profile
print(detect_hardware_profile()['remotion_concurrency'])
" 2>/dev/null || echo "4")"

HAS_CLEAN_PAYLOAD="$("$PYTHON" -c "
import json
tl = json.load(open('src/timeline.json', encoding='utf-8'))
print('1' if 'clean' in (tl.get('platform_cta') or {}) else '0')
" 2>/dev/null || echo "0")"

SEG_RENDERER="$REPO_ROOT/assets/templates/explainer-rail/scripts/render_segments.mjs"
ENCODER_SIG="$(node "$SEG_RENDERER" --encoder-sig 2>/dev/null || echo "rem_default")"
BUNDLE_DIR="out/.bundle"

ensure_bundle() {
  local sig
  sig="$("$PYTHON" -c "
import hashlib, pathlib
h = hashlib.sha256()
for p in sorted(pathlib.Path('src').rglob('*')):
    if p.is_file():
        st = p.stat()
        h.update(f'{p}:{st.st_size}:{st.st_mtime_ns};'.encode())
for f in ('package.json', 'tsconfig.json'):
    p = pathlib.Path(f)
    if p.is_file():
        st = p.stat()
        h.update(f'{p}:{st.st_size}:{st.st_mtime_ns};'.encode())
print(h.hexdigest()[:20])
" 2>/dev/null || echo "")"
  local old_sig="$(cat out/.bundle_sig 2>/dev/null || true)"
  if [ -d "$BUNDLE_DIR" ] && [ -f "$BUNDLE_DIR/index.html" ] && [ -n "$sig" ] && [ "$sig" = "$old_sig" ]; then
    echo "[remotion] Reusing cached bundle ($sig)"
    return
  fi
  echo "=== BUNDLING REMOTION PROJECT ONCE ==="
  rm -rf "$BUNDLE_DIR"
  npx remotion bundle src/index.ts --out-dir "$BUNDLE_DIR"
  [ -n "$sig" ] && printf '%s' "$sig" > out/.bundle_sig
}

render_platform() {
  local comp_id="$1"
  local plat_name="$2"
  echo "=== RENDERING REMOTION VIDEO: ${plat_name} (${comp_id}, conc=${REMOTION_CONC}, enc=${ENCODER_SIG}) ==="
  local browser="${CHROME:-${ASSEMBLER_CHROME_PATH:-}}"
  if [ -z "$browser" ] && [ -x "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" ]; then
    browser="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
  fi

  local audio_rel
  audio_rel="$("$PYTHON" -c "
import json
tl = json.load(open('src/timeline.json', encoding='utf-8'))
ov = (tl.get('platform_cta') or {}).get('${plat_name}') if '${plat_name}' != 'instagram' else None
print((ov or {}).get('audio_file') or tl.get('audio_file') or 'audio_mix.wav')
" 2>/dev/null || echo "audio_mix.wav")"
  local audio_path="public/${audio_rel}"

  if [ -f "$SEG_RENDERER" ] && [ -f "$REPO_ROOT/scripts/render_cache.py" ] && [ -f "src/timeline.json" ]; then
    ensure_bundle
    local manifest="out/.rem_manifest_${plat_name}.json"
    "$PYTHON" "$REPO_ROOT/scripts/render_cache.py" explainer-manifest . \
      --platform "$plat_name" \
      --encoder-sig "$ENCODER_SIG" \
      --out-manifest "$manifest"
    local seg_cmd=(node "$SEG_RENDERER" --bundle "$BUNDLE_DIR" --composition "$comp_id" --manifest "$manifest" --out "out/video_${plat_name}.mp4" --concurrency "$REMOTION_CONC")
    if [ -n "$browser" ]; then
      seg_cmd+=(--browser "$browser")
    fi
    "${seg_cmd[@]}"
    if [ -f "$audio_path" ]; then
      ffmpeg -y -v error -i "out/video_${plat_name}.mp4" -i "$audio_path" \
        -map 0:v:0 -map 1:a:0 \
        -c:v copy -c:a aac -b:a 256k -movflags +faststart -shortest \
        "out/.pending_${plat_name}.mp4"
    else
      cp "out/video_${plat_name}.mp4" "out/.pending_${plat_name}.mp4"
    fi
  else
    local cmd=(npx remotion render src/index.ts "${comp_id}" "out/.pending_${plat_name}.mp4" --concurrency="${REMOTION_CONC}" --codec=h264 --image-format=jpeg --jpeg-quality=88 --crf=18)
    if [ -n "$browser" ]; then
      cmd+=(--browser-executable "$browser")
    fi
    "${cmd[@]}"
  fi

  mv -f "out/.pending_${plat_name}.mp4" "out/final_reel_${plat_name}.mp4"
  "$PYTHON" "$REPO_ROOT/scripts/publish_video.py" "out/final_reel_${plat_name}.mp4" "$EXPORT_DIR/${PROJECT_NAME}_${plat_name}.mp4"
  echo "[OK] Экспорт сохранен: $EXPORT_DIR/${PROJECT_NAME}_${plat_name}.mp4"
}

if [ "$PLATFORM" = "all" ] || [ "$PLATFORM" = "variants" ]; then
  echo "=== 2. RENDERING PLATFORMS (Instagram, Other: Shorts/TikTok, Clean: без CTA) ==="
  if [ "$PLATFORM" = "all" ]; then render_platform "Reel-Instagram" "instagram"; fi
  render_platform "Reel-Other" "other"
  if [ "$HAS_CLEAN_PAYLOAD" -eq 1 ]; then
    render_platform "Reel-Clean" "clean"
  fi
  if [ -f "$EXPORT_DIR/${PROJECT_NAME}_instagram.mp4" ]; then
    "$PYTHON" "$REPO_ROOT/scripts/publish_video.py" "$EXPORT_DIR/${PROJECT_NAME}_instagram.mp4" "$EXPORT_DIR/${PROJECT_NAME}.mp4"
    ln -sf "$EXPORT_REL/${PROJECT_NAME}_instagram.mp4" "$REPO_ROOT/exports/latest.mp4"
  fi
elif [ "$PLATFORM" = "other" ] || [ "$PLATFORM" = "youtube" ] || [ "$PLATFORM" = "yt" ] || [ "$PLATFORM" = "tiktok" ] || [ "$PLATFORM" = "tt" ]; then
  render_platform "Reel-Other" "other"
  if [ ! -f "$EXPORT_DIR/${PROJECT_NAME}_instagram.mp4" ]; then
    "$PYTHON" "$REPO_ROOT/scripts/publish_video.py" "$EXPORT_DIR/${PROJECT_NAME}_other.mp4" "$EXPORT_DIR/${PROJECT_NAME}.mp4"
  fi
  ln -sf "$EXPORT_REL/${PROJECT_NAME}_other.mp4" "$REPO_ROOT/exports/latest.mp4"
elif [ "$PLATFORM" = "clean" ] || [ "$PLATFORM" = "no_cta" ]; then
  if [ "$HAS_CLEAN_PAYLOAD" -eq 1 ]; then
    render_platform "Reel-Clean" "clean"
  else
    echo "[INFO] В этом выпуске нет CTA — отдельная версия без CTA не требуется."
  fi
else
  render_platform "Reel-Instagram" "instagram"
  "$PYTHON" "$REPO_ROOT/scripts/publish_video.py" "$EXPORT_DIR/${PROJECT_NAME}_instagram.mp4" "$EXPORT_DIR/${PROJECT_NAME}.mp4"
  ln -sf "$EXPORT_REL/${PROJECT_NAME}_instagram.mp4" "$REPO_ROOT/exports/latest.mp4"
fi

if [ -d "$EXPORT_DIR/assets/audio" ]; then
  cp out/sfx*.wav "$EXPORT_DIR/assets/audio/" 2>/dev/null || true
  cp public/audio_mix*.wav "$EXPORT_DIR/assets/audio/" 2>/dev/null || true
fi

echo "=== 3. GENERATING STORYBOARD & SCENE REVIEW SHEET ==="
PRIMARY_EXPORT="$EXPORT_DIR/${PROJECT_NAME}.mp4"
if [ -f "$REPO_ROOT/scripts/generate_storyboard.py" ] && {
  [ "$PLATFORM" = "all" ] || [ "$PLATFORM" = "instagram" ] ||
  [ ! -f "$EXPORT_DIR/${PROJECT_NAME}_instagram.mp4" ] ||
  [ ! -f "$EXPORT_DIR/${PROJECT_NAME}_contact_sheet.jpg" ];
}; then
  "$PYTHON" "$REPO_ROOT/scripts/generate_storyboard.py" "$PRIMARY_EXPORT" "out/contact_sheet.jpg" --cols 8 --interval 1.0 --plan "$EXPORT_DIR/assets/scene-plan.json"
  cp out/contact_sheet.jpg "$EXPORT_DIR/${PROJECT_NAME}_contact_sheet.jpg" 2>/dev/null || true
  cp out/scene_review.jpg "$EXPORT_DIR/${PROJECT_NAME}_scene_review.jpg" 2>/dev/null || true
fi

echo "=== 4. EXPORT COMPLETED SUCCESSFULLY ==="
ls -lh "$EXPORT_DIR/${PROJECT_NAME}"*.mp4 "$EXPORT_DIR/${PROJECT_NAME}_contact_sheet.jpg" "$EXPORT_DIR/${PROJECT_NAME}_scene_review.jpg" 2>/dev/null || true
