#!/usr/bin/env python3
"""audio_mixer.py - Микшер реальных SFX из sfx/, процедурных UI-эффектов и фоновой музыки из music/.

Особенности:
1. Индексирует все сэмплы в sfx/ по категориям (Пролеты, Бумага, Клавиатура и мышь, Кассета, Машина, Природа, Толпа).
2. Автоматически обрезает тишину в начале сэмплов для точного попадания в кадр анимации.
3. Защищает стартовые 0.40 с (lead-in) от громких SFX, чтобы не перекрывать первое слово диктора.
4. Подклеивает фоновую музыку из music/ (если треки добавлены) с fade-in/fade-out и FFmpeg sidechaincompress дакингом под речь.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shutil
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np
from scipy.signal import butter, sosfilt

ROOT_DIR = Path(__file__).resolve().parent.parent
SFX_DIR = ROOT_DIR / "sfx"
MUSIC_DIR = ROOT_DIR / "music"
FFMPEG_BIN = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
FFPROBE_BIN = shutil.which("ffprobe") or "/opt/homebrew/bin/ffprobe"
SR = 44100


# ---------- Процедурный fallback для жестких UI-ударов ----------
def _synth_fallback(name: str, rng: np.random.Generator) -> np.ndarray | None:
    t_ = lambda d: np.arange(int(SR * d)) / SR
    env = lambda n, a=0.005, d=0.1: np.minimum(1, (np.arange(n) / SR) / max(a, 1e-4)) * np.exp(-(np.arange(n) / SR) / d)
    sweep = lambda f0, f1, d: np.sin(2 * np.pi * np.cumsum(np.geomspace(f0, f1, len(t_(d)))) / SR)
    hp = lambda x, f: sosfilt(butter(2, f, "high", fs=SR, output="sos"), x)
    bp = lambda x, lo, hi: sosfilt(butter(2, [lo, hi], "band", fs=SR, output="sos"), x)

    if name == "pop":
        d = 0.07
        return sweep(900, 260, d) * env(int(SR * d), 0.001, 0.025) * 0.55
    if name in ("hit", "slam"):
        d = 0.14
        return (sweep(160, 58, d) * env(int(SR * d), 0.001, 0.05) * 0.85
                + hp(rng.standard_normal(int(SR * d)), 3000) * env(int(SR * d), 0.0005, 0.008) * 0.3)
    if name == "stamp":
        d = 0.35
        n = int(SR * d)
        return sweep(110, 45, d) * env(n, 0.001, 0.09) + bp(rng.standard_normal(n), 300, 4000) * env(n, 0.0005, 0.03) * 0.6
    if name == "ding":
        d = 0.8
        t = t_(d)
        return (np.sin(2 * np.pi * 1320 * t) + 0.6 * np.sin(2 * np.pi * 1980 * t)) * env(len(t), 0.002, 0.22) * 0.22
    if name == "ring":
        d = 0.65
        t = t_(d)
        return (np.sin(2 * np.pi * 1180 * t) + 0.4 * np.sin(2 * np.pi * 2360 * t)) * env(len(t), 0.002, 0.18) * 0.18
    if name == "confetti":
        d = 0.5
        out = np.zeros(int(SR * d))
        for _ in range(14):
            s = int(rng.uniform(0, d - 0.04) * SR)
            tk = np.sin(2 * np.pi * 2400 * t_(0.03)) * env(int(SR * 0.03), 0.0005, 0.006) * 0.35 * rng.uniform(0.3, 0.9)
            out[s:s + len(tk)] += tk
        return out
    if name == "whoosh":
        d = 0.28
        return bp(rng.standard_normal(int(SR * d)), 600, 5000) * (np.sin(np.pi * t_(d) / d) ** 2) * 0.35
    if name in ("click", "tick"):
        d = 0.04
        return hp(rng.standard_normal(int(SR * d)), 2200) * env(int(SR * d), 0.0003, 0.005) * 0.45
    return None


def index_sfx_bank() -> dict[str, list[Path]]:
    """Сканирует sfx/ и раскладывает сэмплы по логическим ключам."""
    bank: dict[str, list[Path]] = {
        "whoosh": [],
        "paper": [],
        "click": [],
        "scroll": [],
        "type": [],
        "cassette": [],
        "car": [],
        "nature": [],
        "crowd": [],
    }
    if not SFX_DIR.is_dir():
        return bank

    for p in sorted(SFX_DIR.rglob("*")):
        if not p.is_file() or p.suffix.lower() not in (".mp3", ".wav", ".ogg", ".m4a"):
            continue
        rel = str(p.relative_to(SFX_DIR)).lower()
        name = p.name.lower()
        if "пролеты" in rel or "whoosh" in rel or "пролет" in name:
            bank["whoosh"].append(p)
        elif "бумага" in rel or "бумага" in name:
            bank["paper"].append(p)
        elif "клики мыши" in name:
            bank["click"].append(p)
        elif "колесико" in name:
            bank["scroll"].append(p)
        elif "печатание" in name:
            bank["type"].append(p)
        elif "кассета" in rel:
            bank["cassette"].append(p)
        elif "машина" in rel:
            bank["car"].append(p)
        elif "природа" in rel:
            bank["nature"].append(p)
        elif "толпа" in rel:
            bank["crowd"].append(p)
    return bank


CUE_TO_CATEGORY = {
    "whoosh": "whoosh",
    "whip": "whoosh",
    "transition": "whoosh",
    "fly": "whoosh",
    "paper": "paper",
    "card": "paper",
    "swipe": "paper",
    "scribble": "paper",
    "click": "click",
    "tap": "click",
    "check": "click",
    "tick": "scroll",
    "scroll": "scroll",
    "type": "type",
    "typing": "type",
    "cassette": "cassette",
    "switch": "cassette",
    "latch": "cassette",
    "car": "car",
    "nature": "nature",
    "crowd": "crowd",
}


def load_sample_mono(path: Path, max_dur: float = 2.0) -> np.ndarray:
    """Читает аудиофайл в mono float32 и обрезает начальную тишину (< -38 dBFS)."""
    raw = subprocess.run(
        [FFMPEG_BIN, "-v", "error", "-i", str(path), "-t", str(max_dur), "-ac", "1", "-ar", str(SR), "-f", "s16le", "-"],
        capture_output=True,
        check=True,
    ).stdout
    y = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if len(y) == 0:
        return y
    thresh = 10 ** (-38.0 / 20.0)
    nz = np.where(np.abs(y) >= thresh)[0]
    if len(nz) > 0:
        start = max(0, int(nz[0]) - int(0.008 * SR))
        y = y[start:]
    peak = float(np.max(np.abs(y))) if len(y) else 0.0
    if peak > 1e-4:
        y = y / peak * 0.72
    return y


def build_sfx_track(cues: list[dict], total_frames: int, fps: int = 30, out_wav: Path | None = None) -> Path:
    bank = index_sfx_bank()
    N = max(SR, int(round((total_frames / fps) * SR)))
    mix = np.zeros(N, dtype=np.float32)
    sample_cache: dict[Path, np.ndarray] = {}
    rot_idx: dict[str, int] = {}
    rng = np.random.default_rng(42)

    placed = 0
    for c in cues:
        cname = str(c.get("name", "")).lower().strip()
        f_num = int(c.get("f", 0))
        gain = float(c.get("gain", 1.0))
        t_sec = f_num / float(fps)

        # Защита стартовых 0.40с (lead-in) чтобы плееры не обрезали начало вместе с громким SFX
        if t_sec < 0.40:
            gain *= 0.25

        s_idx = int(t_sec * SR)
        if s_idx >= N or s_idx < 0:
            continue

        arr = None
        cat = CUE_TO_CATEGORY.get(cname)
        if cat and bank.get(cat):
            choices = bank[cat]
            i = rot_idx.get(cat, 0) % len(choices)
            rot_idx[cat] = i + 1
            chosen = choices[i]
            if chosen not in sample_cache:
                sample_cache[chosen] = load_sample_mono(chosen)
            arr = sample_cache[chosen]
        else:
            arr = _synth_fallback(cname, rng)

        if arr is None or len(arr) == 0:
            continue

        x = arr * gain
        avail = N - s_idx
        mix[s_idx:s_idx + min(len(x), avail)] += x[:avail]
        placed += 1

    mix = np.tanh(mix * 1.2) * 0.85
    stereo = np.stack([mix, mix], axis=1)
    pcm = (np.clip(stereo, -1.0, 1.0) * 32767.0).astype("<i2")

    out_path = out_wav or Path("out/sfx.wav")
    out_path.parent.mkdir(parents=True, exist_ok=True)
    with wave.open(str(out_path), "wb") as w:
        w.setnchannels(2)
        w.setsampwidth(2)
        w.setframerate(SR)
        w.writeframes(pcm.tobytes())

    print(f"[OK] Сформирован SFX-микс: {out_path} (событий: {placed}/{len(cues)}, база сэмплов: {sum(len(v) for v in bank.values())})")
    return out_path


def find_music_track(explicit: str | None = None) -> Path | None:
    if explicit:
        p = Path(explicit)
        if p.is_file():
            return p
        p2 = MUSIC_DIR / explicit
        if p2.is_file():
            return p2
    if not MUSIC_DIR.is_dir():
        return None
    tracks = sorted(
        p for p in MUSIC_DIR.iterdir()
        if p.is_file() and p.suffix.lower() in (".mp3", ".wav", ".m4a", ".flac", ".ogg")
    )
    return tracks[0] if tracks else None


def get_duration(path: Path) -> float:
    out = subprocess.check_output(
        [FFPROBE_BIN, "-v", "error", "-show_entries", "format=duration", "-of", "default=noprint_wrappers=1:nokey=1", str(path)],
        text=True,
    ).strip()
    return float(out)


def measure_lufs(path: Path) -> float | None:
    """Измеряет интегрированную громкость трека в LUFS через ffmpeg ebur128."""
    try:
        res = subprocess.run(
            [FFMPEG_BIN, "-i", str(path), "-af", "ebur128", "-f", "null", "-"],
            capture_output=True, text=True, check=True,
        )
        m = re.search(r"Integrated loudness:\s*\n\s*I:\s*(-?\d+(?:\.\d+)?)\s*LUFS", res.stderr)
        return float(m.group(1)) if m else None
    except Exception:
        return None


def prepare_loopable_music(music_path: Path) -> Path:
    """Обрезает MP3/контейнерную тишину по краям в кэш WAV для бесшовного -stream_loop -1."""
    cache_dir = MUSIC_DIR / ".cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    cached_wav = cache_dir / f"{music_path.stem}_loop.wav"
    if cached_wav.is_file() and cached_wav.stat().st_mtime >= music_path.stat().st_mtime:
        return cached_wav
    subprocess.run([
        FFMPEG_BIN, "-y", "-v", "error", "-i", str(music_path),
        "-af", "silenceremove=start_periods=1:start_threshold=-52dB:detection=peak,"
               "areverse,silenceremove=start_periods=1:start_threshold=-52dB:detection=peak,areverse,"
               "afade=t=in:st=0:d=0.015",
        "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le",
        str(cached_wav),
    ], check=True)
    return cached_wav


def mix_audio(voice_wav: Path, sfx_wav: Path | None, out_mix: Path, music_path: Path | None = None,
              sfx_vol: float = 0.35, music_vol: float = 0.22) -> Path:
    """Сводит voice.wav + sfx.wav + фоновую музыку (бесшовный цикл + авто-громкость + авто-дакинг sidechaincompress)."""
    if not voice_wav.is_file():
        print(f"[ERR] Не найден файл голоса: {voice_wav}")
        sys.exit(1)

    dur = get_duration(voice_wav)
    out_mix.parent.mkdir(parents=True, exist_ok=True)

    inputs = ["-i", str(voice_wav)]
    has_sfx = bool(sfx_wav and sfx_wav.is_file())
    has_music = bool(music_path and music_vol > 0 and music_path.is_file())

    music_gain_db = 0.0
    loop_music_path = music_path
    if has_music and music_path is not None:
        loop_music_path = prepare_loopable_music(music_path)
        lufs = measure_lufs(loop_music_path)
        if lufs is not None:
            # Нормируем трек к -16 LUFS (чтобы -20.4 LUFS не тонул, а -8 LUFS не ревел), далее music_vol даст ~ -29 LUFS
            music_gain_db = max(-10.0, min(10.0, -16.0 - lufs))

    if has_sfx:
        inputs.extend(["-i", str(sfx_wav)])
    if has_music and loop_music_path is not None:
        inputs.extend(["-stream_loop", "-1", "-i", str(loop_music_path)])

    filter_parts = ["[0:a]aresample=44100,aformat=channel_layouts=stereo[vo_raw]"]

    if has_music:
        mus_idx = 2 if has_sfx else 1
        fade_out_start = max(0.5, dur - 1.5)
        filter_parts.append("[vo_raw]asplit=2[vo_main][vo_sc]")
        filter_parts.append(
            f"[{mus_idx}:a]atrim=0:{dur:.3f},asetpts=PTS-STARTPTS,"
            f"aresample=44100,aformat=channel_layouts=stereo,"
            f"volume={music_gain_db:.2f}dB,volume={music_vol},afade=t=in:st=0:d=0.8,afade=t=out:st={fade_out_start:.3f}:d=1.5[mus_trim]"
        )
        # Сайдчейн-дакинг: музыка мягко проседает под речью
        filter_parts.append(
            "[mus_trim][vo_sc]sidechaincompress=threshold=0.03:ratio=4.5:attack=40:release=350:makeup=1[mus_duck]"
        )
        vo_label = "[vo_main]"
    else:
        vo_label = "[vo_raw]"

    mix_labels = [vo_label]
    if has_sfx:
        filter_parts.append(f"[1:a]aresample=44100,aformat=channel_layouts=stereo,volume={sfx_vol}[sfx_v]")
        mix_labels.append("[sfx_v]")
    if has_music:
        mix_labels.append("[mus_duck]")

    if len(mix_labels) > 1:
        filter_parts.append(
            f"{''.join(mix_labels)}amix=inputs={len(mix_labels)}:duration=first:dropout_transition=2:normalize=0,"
            f"alimiter=limit=0.95[aout]"
        )
    else:
        filter_parts.append(f"{vo_label}alimiter=limit=0.95[aout]")

    cmd = [
        FFMPEG_BIN, "-y", "-v", "error",
        *inputs,
        "-filter_complex", ";".join(filter_parts),
        "-map", "[aout]",
        "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le",
        str(out_mix),
    ]
    subprocess.run(cmd, check=True)
    print(f"[OK] Аудио сведено: {out_mix} (sfx={'да' if has_sfx else 'нет'}, music={music_path.name if has_music else 'нет'})")
    return out_mix


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Build SFX and mix voice + SFX + background music")
    parser.add_argument("--cues", default="out/cues.json", help="Path to cues.json")
    parser.add_argument("--voice", default="voice.wav", help="Path to voice.wav")
    parser.add_argument("--sfx-out", default="out/sfx.wav", help="Output path for sfx.wav")
    parser.add_argument("--mix-out", default="out/audio_mix.wav", help="Output path for full audio mix")
    parser.add_argument("--music", default="", help="Optional music filename or path (auto from music/ if present)")
    parser.add_argument("--studio-build", type=Path)
    parser.add_argument("--fps", type=int, default=30)
    args = parser.parse_args()

    voice_p = Path(args.voice)
    cues_p = Path(args.cues)
    sfx_p = Path(args.sfx_out)

    dur = get_duration(voice_p) if voice_p.is_file() else 30.0
    total_frames = int(round(dur * args.fps))

    if cues_p.is_file():
        cues = json.loads(cues_p.read_text(encoding="utf-8"))
        build_sfx_track(cues, total_frames=total_frames, fps=args.fps, out_wav=sfx_p)
    elif not sfx_p.is_file():
        print(f"[INFO] cues.json не найден ({cues_p}), SFX пропущен.")

    if args.studio_build:
        from studio_production import music_for_build
        mus, volume = music_for_build(args.studio_build, args.music)
    else:
        mus, volume = find_music_track(args.music or None), 0.22
    if mus is None:
        print("[INFO] Папка music/ пуста — сборка аудио без фоновой музыки.")

    if voice_p.is_file():
        mix_audio(voice_p, sfx_p if sfx_p.is_file() else None, Path(args.mix_out), music_path=mus, music_vol=volume)
