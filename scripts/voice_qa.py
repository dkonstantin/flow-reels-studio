#!/usr/bin/env python3
"""voice_qa.py - Технический санити-чек озвучки и выравнивание пословных таймингов (words.json).

Выполняет:
1. Транскрибацию voice.wav через faster-whisper (language='ru', word_timestamps=True).
2. Сверку (diff) распознанной речи с voice-script.txt / script.txt (выявляет пропуски или искажения TTS).
3. Проверку акустики: lead-in >= 0.35s, peak dBFS < -0.3 dB (отсутствие клиппинга), темп речи, паузы.
4. Сохранение точных пословных таймкодов words.json для субтитров и планировщика сцен.
"""

from __future__ import annotations

import argparse
from contextlib import contextmanager
import difflib
import fcntl
import json
import os
import re
import shutil
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np

FFMPEG_BIN = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
ASR_LOCK_PATH = Path(os.environ.get("ASSEMBLER_DATA_DIR") or (Path.home() / ".assembler")).resolve() / "whisper_asr.lock"


@contextmanager
def _asr_lock():
    ASR_LOCK_PATH.parent.mkdir(parents=True, exist_ok=True)
    with open(ASR_LOCK_PATH, "w", encoding="utf-8") as lf:
        fcntl.flock(lf.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(lf.fileno(), fcntl.LOCK_UN)


def strip_tts_markup(text: str) -> str:
    """Убирает теги {{pause=...}} и комбинируемые ударения для корректного сравнения с ASR."""
    cleaned = re.sub(r"\{\{pause=[^}]+\}\}", " ", text)
    cleaned = cleaned.replace("\u0301", "")
    return cleaned


def norm_word(w: str) -> str:
    return re.sub(r"[^a-zа-я0-9]", "", w.lower().replace("ё", "е"))


def analyze_acoustics(wav_path: Path, fps: int = 30) -> dict:
    with wave.open(str(wav_path), "rb") as w:
        sr = w.getframerate()
        n_frames = w.getnframes()
        dur = n_frames / float(sr)
        raw = w.readframes(n_frames)
    y = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if len(y) == 0:
        return {"duration": 0.0, "peak_dbfs": -99.0, "lead_in_sec": 0.0, "pauses": [], "scene_cuts": [0]}

    peak = float(np.max(np.abs(y)))
    peak_dbfs = round(20.0 * np.log10(max(peak, 1e-7)), 2)

    # Измеряем реальный lead-in до первого заметного звука (-40 dBFS)
    amp_thresh = 10 ** (-40.0 / 20.0)
    active = np.where(np.abs(y) >= amp_thresh)[0]
    lead_in_sec = round(float(active[0]) / sr, 3) if len(active) > 0 else dur

    # Паузы > 0.35с по 100мс окну
    hop = max(1, sr // 10)
    n = len(y) // hop
    rms = [float(np.sqrt(np.mean(y[i * hop:(i + 1) * hop] ** 2))) for i in range(n)]
    max_rms = max(rms) if rms else 1.0
    threshold = 0.08 * max_rms

    pauses = []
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
                p_dur = (idx - start_idx) * 0.1
                if p_dur >= 0.35 and start_idx > 0:
                    mid_sec = round(((start_idx + idx) / 2.0) * 0.1, 2)
                    pauses.append({
                        "sec": mid_sec,
                        "frame": int(round(mid_sec * fps)),
                        "duration": round(p_dur, 2),
                    })

    total_frames = int(round(dur * fps))
    scene_cuts = [0]
    last_sec = 0.0
    for p in pauses:
        if p["sec"] - last_sec >= 3.0 and (dur - p["sec"]) >= 2.5:
            scene_cuts.append(p["frame"])
            last_sec = p["sec"]
    scene_cuts.append(total_frames)

    return {
        "duration": round(dur, 3),
        "total_frames": total_frames,
        "peak_dbfs": peak_dbfs,
        "lead_in_sec": lead_in_sec,
        "pauses": pauses,
        "scene_cuts": scene_cuts,
    }


def transcribe_words(wav_path: Path, model_name: str = "small") -> list[dict]:
    with _asr_lock():
        return _transcribe_words_unlocked(wav_path, model_name=model_name)


def _transcribe_words_unlocked(wav_path: Path, model_name: str = "small") -> list[dict]:
    import os
    import tempfile

    whisper_cli = shutil.which("whisper-cli") or ("/opt/homebrew/bin/whisper-cli" if Path("/opt/homebrew/bin/whisper-cli").exists() else None)
    cache_dir = Path.home() / ".cache" / "whisper"
    ggml_model = cache_dir / f"ggml-{model_name}.bin"
    if not ggml_model.is_file() and cache_dir.is_dir():
        ggml_model = next(cache_dir.glob("ggml-*.bin"), ggml_model)

    # Быстрый нативный путь: whisper.cpp на Metal GPU (< 1.5 сек, без сети)
    if whisper_cli and ggml_model.is_file():
        with tempfile.TemporaryDirectory() as tmpdir:
            wav16 = Path(tmpdir) / "audio16k.wav"
            out_prefix = Path(tmpdir) / "asr"
            subprocess.run(
                [FFMPEG_BIN, "-v", "error", "-y", "-i", str(wav_path), "-ac", "1", "-ar", "16000", "-c:a", "pcm_s16le", str(wav16)],
                check=True,
            )
            subprocess.run(
                [whisper_cli, "-m", str(ggml_model), "-l", "ru", "-ojf", "-sow", "-ml", "1", "-of", str(out_prefix), "-f", str(wav16)],
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                check=True,
            )
            data = json.loads(Path(str(out_prefix) + ".json").read_text(encoding="utf-8"))
            words = []
            for seg in data.get("transcription", []):
                txt = seg.get("text", "").strip()
                if not txt or txt.startswith("["):
                    continue
                offs = seg.get("offsets", {})
                s_sec = round(float(offs.get("from", 0)) / 1000.0, 3)
                e_sec = round(float(offs.get("to", 0)) / 1000.0, 3)
                # Если whisper-cli вернул несколько слов в одном сегменте, разбиваем пропорционально
                parts = [p for p in txt.split() if p]
                if len(parts) == 1:
                    words.append({"w": parts[0], "s": s_sec, "e": e_sec})
                else:
                    step = max(0.05, (e_sec - s_sec) / len(parts))
                    for k, part in enumerate(parts):
                        words.append({"w": part, "s": round(s_sec + k * step, 3), "e": round(s_sec + (k + 1) * step, 3)})
            return words

    # Fallback: faster-whisper
    os.environ.setdefault("HF_ENDPOINT", "https://hf-mirror.com")
    from faster_whisper import WhisperModel

    raw = subprocess.run(
        [FFMPEG_BIN, "-v", "error", "-i", str(wav_path), "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
        capture_output=True,
        check=True,
    ).stdout
    audio = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0

    model = WhisperModel(model_name, device="cpu", compute_type="int8")
    segments, _ = model.transcribe(audio, word_timestamps=True, language="ru", vad_filter=True)
    words = []
    for seg in segments:
        if not seg.words:
            continue
        for w in seg.words:
            txt = w.word.strip()
            if txt:
                words.append({"w": txt, "s": round(float(w.start), 3), "e": round(float(w.end), 3)})
    return words


def align_script_to_asr(ref_text: str, asr_words: list[dict], duration: float) -> tuple[list[dict], list[dict]]:
    raw_tokens = [t for t in strip_tts_markup(ref_text).split() if norm_word(t)]
    if not raw_tokens:
        return asr_words, []

    ref_norm = [norm_word(t) for t in raw_tokens]
    asr_norm = [norm_word(w["w"]) for w in asr_words]

    sm = difflib.SequenceMatcher(a=ref_norm, b=asr_norm, autojunk=False)
    aligned = [{"w": t, "matched": False} for t in raw_tokens]
    mismatches = []

    for tag, i1, i2, j1, j2 in sm.get_opcodes():
        if tag == "equal":
            for k in range(i2 - i1):
                aligned[i1 + k]["s"] = asr_words[j1 + k]["s"]
                aligned[i1 + k]["e"] = asr_words[j1 + k]["e"]
                aligned[i1 + k]["matched"] = True
        elif tag == "replace":
            span_ref = " ".join(raw_tokens[i1:i2])
            span_asr = " ".join(w["w"] for w in asr_words[j1:j2])
            t_s = asr_words[j1]["s"] if j1 < len(asr_words) else 0.0
            t_e = asr_words[j2 - 1]["e"] if j2 > j1 else t_s
            mismatches.append({
                "type": "replace",
                "expected": span_ref,
                "heard": span_asr,
                "sec": round(t_s, 2),
            })
            # Распределяем интервал между словами замены
            count = max(1, i2 - i1)
            step = max(0.08, (t_e - t_s) / count)
            for k in range(i2 - i1):
                aligned[i1 + k]["s"] = round(t_s + k * step, 3)
                aligned[i1 + k]["e"] = round(t_s + (k + 1) * step, 3)
        elif tag == "delete":
            span_ref = " ".join(raw_tokens[i1:i2])
            est_sec = asr_words[j1]["s"] if j1 < len(asr_words) else (asr_words[-1]["e"] if asr_words else 0.0)
            mismatches.append({
                "type": "missing_in_audio",
                "expected": span_ref,
                "heard": "",
                "sec": round(est_sec, 2),
            })

    # Интерполируем оставшиеся несопоставленные слова
    for i, tok in enumerate(aligned):
        if "s" not in tok:
            prev_e = next((aligned[j]["e"] for j in range(i - 1, -1, -1) if "e" in aligned[j]), 0.40)
            next_s = next((aligned[j]["s"] for j in range(i + 1, len(aligned)) if "s" in aligned[j]), min(duration, prev_e + 0.3))
            tok["s"] = round(prev_e, 3)
            tok["e"] = round(max(prev_e + 0.08, next_s), 3)

    return aligned, mismatches


def run_voice_qa(wav_path: Path, ref_text_path: Path | None = None, out_json: Path | None = None,
                 fps: int = 30, model_name: str = "small") -> dict:
    if not wav_path.is_file():
        print(f"[ERR] Аудиофайл не найден: {wav_path}")
        sys.exit(1)

    print(f"[INFO] Запуск Voice QA для {wav_path.name} (модель faster-whisper: {model_name})...")
    acoustics = analyze_acoustics(wav_path, fps=fps)
    asr_words = transcribe_words(wav_path, model_name=model_name)

    ref_text = ""
    if ref_text_path and ref_text_path.is_file():
        ref_text = ref_text_path.read_text(encoding="utf-8")

    if ref_text.strip():
        aligned_words, mismatches = align_script_to_asr(ref_text, asr_words, acoustics["duration"])
    else:
        aligned_words = [{**w, "matched": True} for w in asr_words]
        mismatches = []

    speech_dur = max(0.5, acoustics["duration"] - acoustics["lead_in_sec"])
    wpm = round((len(aligned_words) / speech_dur) * 60.0) if aligned_words else 0

    warnings = []
    if acoustics["lead_in_sec"] < 0.35:
        warnings.append(f"Слишком короткий lead-in ({acoustics['lead_in_sec']}s < 0.35s) — возможен срез первого слова в плеере.")
    if acoustics["peak_dbfs"] > -0.3:
        warnings.append(f"Обнаружен высокий пик ({acoustics['peak_dbfs']} dBFS) — возможен клиппинг.")
    if len(mismatches) > 0:
        warnings.append(f"Найдено расхождений между текстом и распознаванием речи: {len(mismatches)}.")

    result = {
        "audio": str(wav_path),
        "duration": acoustics["duration"],
        "fps": fps,
        "total_frames": acoustics["total_frames"],
        "lead_in_sec": acoustics["lead_in_sec"],
        "peak_dbfs": acoustics["peak_dbfs"],
        "wpm": wpm,
        "warnings": warnings,
        "mismatches": mismatches,
        "pauses": acoustics["pauses"],
        "scene_cuts": acoustics["scene_cuts"],
        "words": aligned_words,
        "asr_words": asr_words,
    }

    if out_json:
        out_json.parent.mkdir(parents=True, exist_ok=True)
        out_json.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")

    # Печать отчета для проверки пользователем
    print("\n" + "=" * 72)
    print(f"VOICE QA ОТЧЕТ: {wav_path.name}")
    print("=" * 72)
    print(f"Длительность:  {acoustics['duration']:.2f} сек ({acoustics['total_frames']} кадров @{fps}fps)")
    print(f"Lead-in пауза: {acoustics['lead_in_sec']:.2f} сек | Пик: {acoustics['peak_dbfs']:.1f} dBFS | Темп: {wpm} слов/мин")
    print(f"Слов в words.json: {len(aligned_words)} | Найдено пауз (>0.35s): {len(acoustics['pauses'])}")

    if warnings:
        print("\nПРЕДУПРЕЖДЕНИЯ:")
        for w in warnings:
            print(f"  [WARN] {w}")
    else:
        print("\n[OK] Технический санити-чек пройден без замечаний.")

    if mismatches:
        print("\nРАСХОЖДЕНИЯ ASR С ТЕКСТОМ (проверьте произношение на слух):")
        for m in mismatches:
            print(f"  - [{m['sec']:.2f}s] {m['type']}: ожидалось '{m['expected']}' | услышано '{m['heard']}'")

    print("\nРЕКОМЕНДУЕМЫЕ ГРАНИЦЫ СЦЕН:")
    cuts = acoustics["scene_cuts"]
    for i in range(len(cuts) - 1):
        s0, s1 = cuts[i], cuts[i + 1]
        print(f"  - Сцена {i + 1}: f: {s0} .. {s1} ({(s1 - s0) / fps:.1f} сек)")
    if out_json:
        print(f"\n[OK] Тайминги сохранены: {out_json}")
    print("=" * 72 + "\n")
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Voice QA and Whisper word-level alignment")
    parser.add_argument("audio", help="Path to voice.wav")
    parser.add_argument("--script", default=None, help="Path to script.txt or voice-script.txt")
    parser.add_argument("--out", default=None, help="Path to output words.json")
    parser.add_argument("--fps", type=int, default=30)
    parser.add_argument("--model", default="small", help="faster-whisper model (tiny, base, small, medium)")
    args = parser.parse_args()

    wav = Path(args.audio)
    script_p = Path(args.script) if args.script else None
    if not script_p:
        if wav.name.startswith("voice_cta_"):
            plat = wav.stem.removeprefix("voice_cta_")
            cands = (
                wav.parent / f"voice-cta-{plat}.txt",
                wav.parent.parent / f"voice-cta-{plat}.txt",
                wav.parent / "voice-cta-other.txt",
                wav.parent.parent / "voice-cta-other.txt",
            )
            script_p = next((c for c in cands if c.is_file() and c.read_text(encoding="utf-8").strip()), None)
        else:
            for cand in (wav.parent / "script.txt", wav.parent / "voice-script.txt", wav.parent.parent / "script.txt"):
                if cand.is_file():
                    script_p = cand
                    break
    out_p = Path(args.out) if args.out else (wav.parent / "words.json")
    run_voice_qa(wav, script_p, out_p, fps=args.fps, model_name=args.model)
