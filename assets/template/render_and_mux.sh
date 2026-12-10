#!/usr/bin/env bash
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
export CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"

cd "$(dirname "$0")"

# 0. Dynamically resolve workspace repository root
FIND_DIR="$(pwd)"
REPO_ROOT=""
while [ "$FIND_DIR" != "/" ]; do
  if [ -d "$FIND_DIR/character-lipsync" ] && [ -d "$FIND_DIR/scripts" ]; then
    REPO_ROOT="$FIND_DIR"
    break
  fi
  FIND_DIR="$(dirname "$FIND_DIR")"
done
[ -z "$REPO_ROOT" ] && REPO_ROOT="$(cd ../.. && pwd)"

# 1. Detect Python interpreter
if [ -f "$REPO_ROOT/.venv/bin/python3" ]; then
  PYTHON="$REPO_ROOT/.venv/bin/python3"
elif [ -f "./.venv/bin/python3" ]; then
  PYTHON="./.venv/bin/python3"
elif command -v python3 >/dev/null 2>&1; then
  PYTHON="python3"
else
  echo "Error: python3 not found!"
  exit 1
fi

TARGET_PLATFORM="${1:-all}"
mkdir -p out

# Resolve project slug and export path
CUR_DIR_NAME="$(basename "$(pwd)")"
PARENT_DIR_NAME="$(basename "$(dirname "$(pwd)")")"
if [ "$CUR_DIR_NAME" = "build" ] && [ "$PARENT_DIR_NAME" = "assets" ]; then
  PROJECT_NAME="$(basename "$(dirname "$(dirname "$(pwd)")")")"
else
  PROJECT_NAME="$CUR_DIR_NAME"
fi
EXPORT_DIR="$("$PYTHON" "$REPO_ROOT/scripts/export_paths.py" "$PROJECT_NAME")"
EXPORT_REL="${EXPORT_DIR#"$REPO_ROOT/exports/"}"

# 2. Data-driven bundle preparation (if scene-plan.json exists)
INLINE_CHAR=0
CTA_START_FRAME=0
CTA_VOICE_START=0
HAS_CLEAN_PAYLOAD=0
MUSIC_FILE=""
if [ -f "scene-plan.json" ]; then
  echo "=== STEP 0: PREPARING DATA-DRIVEN TACTILE BUNDLE ==="
  if [ "$TARGET_PLATFORM" = "instagram" ]; then
    "$PYTHON" "$REPO_ROOT/scripts/prepare_tactile_build.py" . --instagram-preview
  else
    "$PYTHON" "$REPO_ROOT/scripts/prepare_tactile_build.py" .
  fi
  INLINE_CHAR="$("$PYTHON" -c "
d=open('src/scene_data.js', encoding='utf-8').read()
print('0' if 'MOUTH_ENVELOPE = null' in d else '1')
" 2>/dev/null || echo "0")"
  CTA_START_FRAME="$("$PYTHON" -c "
import json, os
if os.path.isfile('out/cta_meta.json'):
    m=json.load(open('out/cta_meta.json', encoding='utf-8'))
    sc_start = int(m.get('cta_screen_start', 0) or 0)
    vc_start = int(m.get('cta_voice_start', 0) or 0)
    cut = int(m.get('cta_cut_frame', 0) or 0)
    if cut > 0:
        print(cut)
    elif sc_start > 0 and vc_start > 0:
        print(min(sc_start, vc_start))
    else:
        print(sc_start or vc_start or 0)
else:
    p=json.load(open('scene-plan.json', encoding='utf-8'))
    sc=p.get('screens', [])
    print(sc[-1]['start'] if sc and sc[-1].get('cta_platform_outro') else 0)
" 2>/dev/null || echo "0")"
  CTA_VOICE_START="$("$PYTHON" -c "
import json, os
if os.path.isfile('out/cta_meta.json'):
    m=json.load(open('out/cta_meta.json', encoding='utf-8'))
    print(m.get('cta_voice_start', 0))
else:
    print(0)
" 2>/dev/null || echo "0")"
  HAS_CLEAN_PAYLOAD="$("$PYTHON" -c "
import json, re
d = open('src/scene_data.js', encoding='utf-8').read()
m = re.search(r'window\.PLATFORM_CTA\s*=\s*(\{.*\});', d)
p = json.loads(m.group(1)) if m else {}
print('1' if 'clean' in p else '0')
" 2>/dev/null || echo "0")"
  MUSIC_FILE="$("$PYTHON" -c "
import json
p=json.load(open('scene-plan.json', encoding='utf-8'))
print(p.get('music', ''))
" 2>/dev/null || echo "")"
fi
VOICE_MODE="$("$PYTHON" -c "
import json, pathlib
for p in (pathlib.Path('meta.json'), pathlib.Path('../meta.json'), pathlib.Path('../../meta.json')):
    if p.is_file():
        print((json.loads(p.read_text(encoding='utf-8')).get('voice_mode') or '').strip().lower())
        break
" 2>/dev/null || echo "")"

# 3. Automated QA checks (skip only if FLOW_SKIP_QA=1 during interactive quick preview)
if [ "${FLOW_SKIP_QA:-0}" != "1" ] && [ -f "$REPO_ROOT/scripts/qa_audit.mjs" ] && [ -f "scene-plan.json" ]; then
  echo "=== STEP 1: RUNNING UNIVERSAL QA AUDIT ==="
  if [ "$TARGET_PLATFORM" = "variants" ] || [ "$TARGET_PLATFORM" = "other" ] || [ "$TARGET_PLATFORM" = "youtube" ] || [ "$TARGET_PLATFORM" = "yt" ] || [ "$TARGET_PLATFORM" = "tiktok" ] || [ "$TARGET_PLATFORM" = "tt" ]; then
    node "$REPO_ROOT/scripts/qa_audit.mjs" --dir . --plan scene-plan.json --platform other
  elif [ "$TARGET_PLATFORM" = "clean" ] || [ "$TARGET_PLATFORM" = "no_cta" ]; then
    node "$REPO_ROOT/scripts/qa_audit.mjs" --dir . --plan scene-plan.json --platform clean
  else
    node "$REPO_ROOT/scripts/qa_audit.mjs" --dir . --plan scene-plan.json
    if [ "$TARGET_PLATFORM" = "all" ]; then
      node "$REPO_ROOT/scripts/qa_audit.mjs" --dir . --plan scene-plan.json --platform other
    fi
  fi
elif [ -f "scripts/qa_check.mjs" ] && [ ! -f "scene-plan.json" ]; then
  echo "=== STEP 1: RUNNING LEGACY QA CHECK ==="
  node scripts/qa_check.mjs
fi

# 4. Legacy external character lipsync fallback (only when NOT inline)
if [ "$INLINE_CHAR" -eq 0 ] && [ -f "char_config.json" ]; then
  IS_ENABLED="$($PYTHON -c "import json; cfg=json.load(open('char_config.json')); print('false' if cfg.get('enabled') is False else 'true')" 2>/dev/null || echo "true")"
  if [ "$IS_ENABLED" = "true" ] && [ ! -f "out/character.mov" ] && [ -f "$REPO_ROOT/character-lipsync/scripts/lipsync.py" ]; then
    echo "=== STEP 2.5: GENERATING EXTERNAL 2D LIPSYNC ==="
    "$PYTHON" "$REPO_ROOT/character-lipsync/scripts/lipsync.py" char_config.json
  fi
fi

ENCODER_SIG="$(node render.mjs --encoder-sig 2>/dev/null || echo "x264_default")"
USE_SCENE_CACHE=0
if [ -f "src/scene_data.js" ] && [ -f "$REPO_ROOT/scripts/render_cache.py" ]; then
  USE_SCENE_CACHE=1
fi

prepare_platform_audio() {
  local plat="$1"
  local voice_src="voice.wav"
  [ ! -f "$voice_src" ] && [ -f "../voice.wav" ] && voice_src="../voice.wav"
  if [ -f "voice_${plat}.wav" ]; then
    voice_src="voice_${plat}.wav"
  elif [ "$plat" != "instagram" ] && [ -f "out/voice_${plat}_spliced.wav" ]; then
    voice_src="out/voice_${plat}_spliced.wav"
  elif [ "$plat" != "instagram" ] && [ "$plat" != "clean" ] && [ "$VOICE_MODE" != "audio" ] && [ "$VOICE_MODE" != "video" ] && [ "${CTA_VOICE_START:-$CTA_START_FRAME}" -gt 0 ] && [ -f "$voice_src" ]; then
    local fallback_cta=""
    for cand in "$REPO_ROOT/library/audio/cta/cta_${plat}.wav" "$REPO_ROOT/library/audio/cta/cta_youtube.wav" "$REPO_ROOT/library/audio/cta/cta_tiktok.wav"; do
      if [ -f "$cand" ]; then
        fallback_cta="$cand"
        break
      fi
    done
    if [ -n "$fallback_cta" ]; then
      local splice_f="${CTA_VOICE_START:-$CTA_START_FRAME}"
      [ "$splice_f" -le 0 ] && splice_f="$CTA_START_FRAME"
      local t_cta
      t_cta="$($PYTHON -c "print(f'{${splice_f}/30.0:.3f}')")"
      ffmpeg -y -v error -i "$voice_src" -i "$fallback_cta" \
        -filter_complex "[0:a]atrim=0:${t_cta},asetpts=PTS-STARTPTS[v0];[1:a]aresample=44100,aformat=channel_layouts=stereo[v1];[v0]aresample=44100,aformat=channel_layouts=stereo[v0s];[v0s][v1]concat=n=2:v=0:a=1[vo]" \
        -map "[vo]" -ar 44100 -ac 1 -c:a pcm_s16le "out/voice_${plat}_spliced.wav"
      voice_src="out/voice_${plat}_spliced.wav"
    fi
  fi

  local cues_file="out/cues_${plat}.json"
  [ ! -f "$cues_file" ] && cues_file="out/cues.json"
  local mix_out="out/audio_mix.wav"
  local sfx_out="out/sfx.wav"
  if [ "$plat" != "instagram" ]; then
    mix_out="out/audio_mix_${plat}.wav"
    sfx_out="out/sfx_${plat}.wav"
  fi

  if [ -f "$REPO_ROOT/scripts/audio_mixer.py" ] && [ -f "$voice_src" ] && [ -f "$cues_file" ]; then
    local sig_file="out/.audio_sig_${plat}"
    local cur_sig=""
    if [ -f "$REPO_ROOT/scripts/render_cache.py" ]; then
      cur_sig="$("$PYTHON" "$REPO_ROOT/scripts/render_cache.py" audio-sig . --voice "$voice_src" --cues "$cues_file" --music "$MUSIC_FILE" 2>/dev/null || echo "")"
    fi
    local old_sig="$(cat "$sig_file" 2>/dev/null || true)"
    if [ -f "$mix_out" ] && [ -n "$cur_sig" ] && [ "$cur_sig" = "$old_sig" ]; then
      echo "$mix_out"
      return
    fi
    "$PYTHON" "$REPO_ROOT/scripts/audio_mixer.py" --cues "$cues_file" --voice "$voice_src" --sfx-out "$sfx_out" --mix-out "$mix_out" --music "$MUSIC_FILE" --studio-build "$PWD" >/dev/null
    [ -n "$cur_sig" ] && printf '%s' "$cur_sig" > "$sig_file"
    echo "$mix_out"
  elif [ -f "sfx.py" ] && [ -f "$cues_file" ]; then
    "$PYTHON" sfx.py >/dev/null
    echo ""
  elif [ -f "$mix_out" ]; then
    echo "$mix_out"
  else
    echo ""
  fi
}

render_target() {
  local plat="$1"
  local char_file="none"
  [ "$INLINE_CHAR" -eq 0 ] && [ -f "out/character_${plat}.mov" ] && char_file="out/character_${plat}.mov"
  [ "$INLINE_CHAR" -eq 0 ] && [ "$char_file" = "none" ] && [ -f "out/character.mov" ] && char_file="out/character.mov"

  local voice_file="voice_${plat}.wav"
  [ ! -f "$voice_file" ] && [ -f "out/voice_${plat}_spliced.wav" ] && voice_file="out/voice_${plat}_spliced.wav"
  [ ! -f "$voice_file" ] && voice_file="voice.wav"

  echo "=== RENDERING PLATFORM: $plat (scene-cache=${USE_SCENE_CACHE}, enc=${ENCODER_SIG}) ==="
  if [ "$USE_SCENE_CACHE" -eq 1 ]; then
    local manifest="out/.manifest_${plat}.json"
    "$PYTHON" "$REPO_ROOT/scripts/render_cache.py" tactile-manifest . \
      --platform "$plat" \
      --encoder-sig "$ENCODER_SIG" \
      --concat-out "out/video_${plat}.mp4" \
      --out-manifest "$manifest"
    node render.mjs --platform "$plat" --segments "$manifest"
  else
    node render.mjs --platform "$plat" --out "out/video_${plat}.mp4"
  fi

  local mix_file
  mix_file="$(prepare_platform_audio "$plat")"

  local speaker_file="none"
  [ -f "out/speaker_cropped_${plat}.mp4" ] && speaker_file="out/speaker_cropped_${plat}.mp4"
  [ "$speaker_file" = "none" ] && [ "$plat" = "clean" ] && [ -f "out/speaker_cropped_instagram.mp4" ] && speaker_file="out/speaker_cropped_instagram.mp4"
  local speaker_border="#111111"
  if [ "$speaker_file" != "none" ]; then
    speaker_border="$("$PYTHON" -c "import sys; sys.path.insert(0, '$REPO_ROOT/scripts'); from pathlib import Path; from sync_design_system import style_for_build; c = style_for_build(Path('.')).get('card_defaults', {}).get('border_color', '#111111'); print(c if isinstance(c, str) and c.startswith('#') else '#111111')" 2>/dev/null || echo "#111111")"
  fi

  ./mux.sh "out/video_${plat}.mp4" "out/.pending_${plat}.mp4" "$char_file" "$voice_file" "$mix_file" "$speaker_file" "$speaker_border"
  mv -f "out/.pending_${plat}.mp4" "out/final_reel_${plat}.mp4"
  "$PYTHON" "$REPO_ROOT/scripts/publish_video.py" "out/final_reel_${plat}.mp4" "$EXPORT_DIR/${PROJECT_NAME}_${plat}.mp4"
  echo "[OK] Экспорт сохранен: $EXPORT_DIR/${PROJECT_NAME}_${plat}.mp4"
}

if [ "$TARGET_PLATFORM" = "all" ] || [ "$TARGET_PLATFORM" = "variants" ]; then
  echo "=== STEP 3: RENDERING PLATFORMS (Instagram, Other: Shorts/TikTok, Clean: без CTA) ==="
  if [ "$TARGET_PLATFORM" = "all" ]; then render_target "instagram"; fi
  render_target "other"
  if [ "$HAS_CLEAN_PAYLOAD" -eq 1 ]; then
    render_target "clean"
  fi
  if [ -f "$EXPORT_DIR/${PROJECT_NAME}_instagram.mp4" ]; then
    "$PYTHON" "$REPO_ROOT/scripts/publish_video.py" "$EXPORT_DIR/${PROJECT_NAME}_instagram.mp4" "$EXPORT_DIR/${PROJECT_NAME}.mp4"
    ln -sf "$EXPORT_REL/${PROJECT_NAME}_instagram.mp4" "$REPO_ROOT/exports/latest.mp4"
  fi
elif [ "$TARGET_PLATFORM" = "other" ] || [ "$TARGET_PLATFORM" = "youtube" ] || [ "$TARGET_PLATFORM" = "yt" ] || [ "$TARGET_PLATFORM" = "tiktok" ] || [ "$TARGET_PLATFORM" = "tt" ]; then
  render_target "other"
  if [ ! -f "$EXPORT_DIR/${PROJECT_NAME}_instagram.mp4" ]; then
    "$PYTHON" "$REPO_ROOT/scripts/publish_video.py" "$EXPORT_DIR/${PROJECT_NAME}_other.mp4" "$EXPORT_DIR/${PROJECT_NAME}.mp4"
  fi
  ln -sf "$EXPORT_REL/${PROJECT_NAME}_other.mp4" "$REPO_ROOT/exports/latest.mp4"
elif [ "$TARGET_PLATFORM" = "clean" ] || [ "$TARGET_PLATFORM" = "no_cta" ]; then
  if [ "$HAS_CLEAN_PAYLOAD" -eq 1 ]; then
    render_target "clean"
  else
    echo "[INFO] В этом выпуске нет CTA — отдельная версия без CTA не требуется."
  fi
else
  render_target "instagram"
  "$PYTHON" "$REPO_ROOT/scripts/publish_video.py" "$EXPORT_DIR/${PROJECT_NAME}_instagram.mp4" "$EXPORT_DIR/${PROJECT_NAME}.mp4"
  ln -sf "$EXPORT_REL/${PROJECT_NAME}_instagram.mp4" "$REPO_ROOT/exports/latest.mp4"
fi

# Save audio mix artifacts into release assets/audio/
if [ -d "$EXPORT_DIR/assets/audio" ]; then
  cp out/sfx*.wav "$EXPORT_DIR/assets/audio/" 2>/dev/null || true
  cp out/audio_mix*.wav "$EXPORT_DIR/assets/audio/" 2>/dev/null || true
fi

echo "=== STEP 4: GENERATING NUMBERED STORYBOARD & SCENE REVIEW SHEET ==="
if [ -f "$REPO_ROOT/scripts/generate_storyboard.py" ] && {
  [ "$TARGET_PLATFORM" = "all" ] || [ "$TARGET_PLATFORM" = "instagram" ] ||
  [ ! -f "$EXPORT_DIR/${PROJECT_NAME}_instagram.mp4" ] ||
  [ ! -f "$EXPORT_DIR/${PROJECT_NAME}_contact_sheet.jpg" ];
}; then
  "$PYTHON" "$REPO_ROOT/scripts/generate_storyboard.py" "$EXPORT_DIR/${PROJECT_NAME}.mp4" "out/contact_sheet.jpg" --cols 8 --interval 1.0 --plan "$EXPORT_DIR/assets/scene-plan.json"
  cp out/contact_sheet.jpg "$EXPORT_DIR/${PROJECT_NAME}_contact_sheet.jpg" 2>/dev/null || true
  cp out/scene_review.jpg "$EXPORT_DIR/${PROJECT_NAME}_scene_review.jpg" 2>/dev/null || true
fi

rm -rf out/*_frames out/debug 2>/dev/null || true

echo "=== ALL DONE SUCCESSFULLY ==="
ls -lh "$EXPORT_DIR/${PROJECT_NAME}"*.mp4 "$EXPORT_DIR/${PROJECT_NAME}_contact_sheet.jpg" "$EXPORT_DIR/${PROJECT_NAME}_scene_review.jpg" 2>/dev/null || true
