#!/usr/bin/env python3
"""inspect_voice.py - Analyze audio track to extract duration, 30fps frames, and speech pause cues.

Usage:
    python3 inspect_voice.py <voice.wav> [--fps 30]

Outputs:
- Duration in seconds and total video frames.
- Detected speech pauses (>0.35s) with exact frame numbers and timestamps for ideal scene boundaries.
- Ready-to-use template for scenes and captions.
"""

from __future__ import annotations

import argparse
import os
import sys
import wave
import numpy as np


def analyze_voice(wav_path, fps=30):
    if not os.path.exists(wav_path):
        print(f"Error: file not found: {wav_path}")
        sys.exit(1)

    with wave.open(wav_path, "rb") as w:
        sr = w.getframerate()
        n_frames = w.getnframes()
        dur = n_frames / float(sr)
        total_frames = int(round(dur * fps))
        raw = w.readframes(n_frames)
        y = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0

    # 100ms RMS energy
    hop = sr // 10
    n = len(y) // hop
    rms = [np.sqrt(np.mean(y[i * hop:(i + 1) * hop] ** 2)) for i in range(n)]
    max_rms = max(rms) if rms else 1.0
    threshold = 0.08 * max_rms

    # Find pauses > 0.35s
    silences = []
    in_sil = False
    start_idx = 0
    for idx, val in enumerate(rms):
        if val < threshold:
            if not in_sil:
                in_sil = True
                start_idx = idx
        else:
            if in_sil:
                in_sil = False
                dur_sil = (idx - start_idx) * 0.1
                if dur_sil >= 0.35:
                    mid_sec = ((start_idx + idx) / 2.0) * 0.1
                    f_num = int(round(mid_sec * fps))
                    silences.append((mid_sec, f_num, (idx - start_idx) * 0.1))

    print(f"\nАНАЛИЗ АУДИОТРЕКА: {os.path.basename(wav_path)}")
    print(f"Длительность: {dur:.2f} сек")
    print(f"Всего кадров (@{fps}fps): {total_frames} frames\n")

    print(f"Найдено естественных пауз в речи: {len(silences)}")
    print("---------------------------------------------------------")
    print(f"{'#':<4} | {'Секунда':<10} | {'Кадр (30fps)':<14} | {'Длина паузы':<10}")
    print("---------------------------------------------------------")
    for i, (sec, f, p_dur) in enumerate(silences, 1):
        print(f"#{i:02d} | {sec:>6.2f}s    | f: {f:<10} | {p_dur:.2f}s")
    print("---------------------------------------------------------")

    # Generate suggested scene cuts (4-6 scenes)
    print("\nРЕКОМЕНДУЕМЫЕ ГРАНИЦЫ СЦЕН (Scene Cuts):")
    # Filter major pauses separated by at least 3.5s
    scene_cuts = [0]
    last_sec = 0.0
    for sec, f, _ in silences:
        if sec - last_sec >= 3.8 and (dur - sec) >= 3.5:
            scene_cuts.append(f)
            last_sec = sec
    scene_cuts.append(total_frames)

    for i in range(len(scene_cuts) - 1):
        s_start = scene_cuts[i]
        s_end = scene_cuts[i + 1]
        s_dur = (s_end - s_start) / fps
        print(f"  • Сцена {i + 1}: f: {s_start} .. {s_end} ({s_dur:.1f} сек)")
    print()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Analyze voice.wav for scene cuts")
    parser.add_argument("audio", help="Path to voice.wav")
    parser.add_argument("--fps", type=int, default=30, help="Frames per second (default: 30)")
    args = parser.parse_args()

    analyze_voice(args.audio, fps=args.fps)
