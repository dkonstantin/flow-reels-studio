#!/usr/bin/env bash
set -e
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"

cd "$(dirname "$0")"

echo "=== MUXING FINAL REEL WITH AUDIO ==="

VIDEO_IN="${1:-out/video.mp4}"
FINAL_OUT="${2:-out/final_reel.mp4}"
CHAR_IN="${3:-out/character.mov}"
VOICE_IN="${4:-voice.wav}"
AUDIO_MIX_IN="${5:-}"

if [ ! -f "$VIDEO_IN" ]; then
  echo "Error: $VIDEO_IN not found!"
  exit 1
fi

HAS_CHAR=0
if [ "$CHAR_IN" != "none" ] && [ -f "$CHAR_IN" ]; then
  HAS_CHAR=1
  echo "[MUX] Found $CHAR_IN -> Overlaying external 2D character"
else
  echo "[MUX] Fast path: no external character overlay (inline or disabled)"
fi

VIDEO_ENC_ARGS=(-c:v libx264 -preset fast -crf 18 -pix_fmt yuv420p)
if [ "${FLOW_VIDEO_ENCODER:-auto}" != "libx264" ] && [ "$(uname -s)" = "Darwin" ]; then
  if ffmpeg -hide_banner -v error -f lavfi -i color=c=black:s=64x64:d=0.05:r=30 -c:v h264_videotoolbox -q:v 68 -allow_sw 1 -pix_fmt yuv420p -f null - 2>/dev/null; then
    VIDEO_ENC_ARGS=(-c:v h264_videotoolbox -q:v 68 -allow_sw 1 -pix_fmt yuv420p -profile:v high)
  fi
fi

if [ -n "$AUDIO_MIX_IN" ] && [ -f "$AUDIO_MIX_IN" ]; then
  echo "[MUX] Using pre-mixed audio track: $AUDIO_MIX_IN"
  if [ "$HAS_CHAR" -eq 1 ]; then
    ffmpeg -y -v error \
      -i "$VIDEO_IN" -i "$CHAR_IN" -i "$AUDIO_MIX_IN" \
      -filter_complex "[0:v][1:v]overlay=0:0:shortest=1[v]" \
      -map "[v]" -map 2:a \
      "${VIDEO_ENC_ARGS[@]}" \
      -c:a aac -b:a 256k -movflags +faststart -shortest \
      "$FINAL_OUT"
  else
    ffmpeg -y -v error \
      -i "$VIDEO_IN" -i "$AUDIO_MIX_IN" \
      -map 0:v:0 -map 1:a:0 \
      -c:v copy -c:a aac -b:a 256k -movflags +faststart -shortest \
      "$FINAL_OUT"
  fi
  echo "=== COMPLETED: $FINAL_OUT ==="
  ls -lh "$FINAL_OUT"
  exit 0
fi

HAS_VOICE=0
if [ -f "$VOICE_IN" ]; then
  HAS_VOICE=1
fi

HAS_SFX=0
if [ -f "out/sfx.wav" ]; then
  HAS_SFX=1
fi

if [ "$HAS_CHAR" -eq 1 ]; then
  if [ "$HAS_VOICE" -eq 1 ] && [ "$HAS_SFX" -eq 1 ]; then
    ffmpeg -y -v error \
      -i "$VIDEO_IN" -i "$CHAR_IN" -i "$VOICE_IN" -i out/sfx.wav \
      -filter_complex "
        [0:v][1:v]overlay=0:0:shortest=1[v];
        [2:a]volume=1.0[vo];
        [3:a]volume=0.35[sfx];
        [vo][sfx]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[a]
      " \
      -map "[v]" -map "[a]" \
      "${VIDEO_ENC_ARGS[@]}" \
      -c:a aac -b:a 256k -movflags +faststart -shortest \
      "$FINAL_OUT"
  elif [ "$HAS_VOICE" -eq 1 ]; then
    ffmpeg -y -v error \
      -i "$VIDEO_IN" -i "$CHAR_IN" -i "$VOICE_IN" \
      -filter_complex "[0:v][1:v]overlay=0:0:shortest=1[v]" \
      -map "[v]" -map 2:a \
      "${VIDEO_ENC_ARGS[@]}" \
      -c:a aac -b:a 256k -movflags +faststart -shortest \
      "$FINAL_OUT"
  else
    ffmpeg -y -v error \
      -i "$VIDEO_IN" -i "$CHAR_IN" \
      -filter_complex "[0:v][1:v]overlay=0:0:shortest=1[v]" \
      -map "[v]" \
      "${VIDEO_ENC_ARGS[@]}" -movflags +faststart \
      "$FINAL_OUT"
  fi
else
  if [ "$HAS_VOICE" -eq 1 ] && [ "$HAS_SFX" -eq 1 ]; then
    ffmpeg -y -v error \
      -i "$VIDEO_IN" -i "$VOICE_IN" -i out/sfx.wav \
      -filter_complex "
        [1:a]volume=1.0[vo];
        [2:a]volume=0.35[sfx];
        [vo][sfx]amix=inputs=2:duration=first:dropout_transition=2:normalize=0[a]
      " \
      -map 0:v:0 -map "[a]" \
      -c:v copy -c:a aac -b:a 256k -movflags +faststart -shortest \
      "$FINAL_OUT"
  elif [ "$HAS_VOICE" -eq 1 ]; then
    ffmpeg -y -v error \
      -i "$VIDEO_IN" -i "$VOICE_IN" \
      -c:v copy -c:a aac -b:a 256k -movflags +faststart -shortest \
      "$FINAL_OUT"
  else
    cp "$VIDEO_IN" "$FINAL_OUT"
  fi
fi

echo "=== COMPLETED: $FINAL_OUT ==="
ls -lh "$FINAL_OUT"
