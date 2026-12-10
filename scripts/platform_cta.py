#!/usr/bin/env python3
"""platform_cta.py - Единая логика платформенного финала (Instagram / YouTube / TikTok).

Обеспечивает синхронизацию:
- скриншотов профиля (assets/profiles/{tiktok,youtube}_header.jpg),
- склейки озвучки (voice.wav до CTA + cta_{youtube,tiktok}.wav),
- платформенных субтитров (build_caption_groups поверх таймингов cta_*.words.json),
- огибающей губ для липсинка в концовке (mouth_tail).
"""

from __future__ import annotations

import json
import re
import shutil
import subprocess
import wave
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
PROFILES_DIR = ROOT_DIR / "assets" / "profiles"
CTA_AUDIO_DIR = ROOT_DIR / "assets" / "audio" / "cta"
FFMPEG_BIN = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"

TRIGGER_PREFIXES = (
    "напиши",
    "пиши",
    "оставь",
    "в комментар",
    "в коммент",
    "в директ",
    "кодов",
    "ссылка",
    "ищи",
    "найди",
    "заходи",
    "переходи",
    "забирай",
    "забирайте",
    "забираем",
    "скачивай",
    "получи",
    "хочешь",
    "в шапке",
    "в телеграм",
    "телеграм-бот",
    "бот",
)


def _norm_tok(word: str) -> str:
    return re.sub(r"[^a-zа-яё0-9]", "", str(word).lower().replace("ё", "е"))


EXPLICIT_CTA_PATTERNS = (
    re.compile(
        r"\b(?:напиши|напишите|пиши|пишите|оставь|оставьте|пришли|пришлите|скинь|скиньте|отправь|отправьте)\b"
        r".{0,45}\b(?:коммент\w*|директ\w*|под\s+видео|под\s+роликом|в\s+лс|кодов\w*)\b",
        re.IGNORECASE | re.DOTALL,
    ),
    re.compile(r"\b(?:напиши|напишите|пиши|пишите|оставь|оставьте)\s+(?:мне\s+)?слово\b", re.IGNORECASE),
    re.compile(r"\bкодов\w*\s+слов\w*\b", re.IGNORECASE),
    re.compile(
        r"\bв\s+комментар\w*\b.{0,45}\b(?:отправл\w*|пришл\w*|скин\w*|вышл\w*|получи\w*|забира\w*)\b",
        re.IGNORECASE | re.DOTALL,
    ),
    re.compile(
        r"\b(?:отправл\w*|пришл\w*|скин\w*|вышл\w*)\b.{0,35}\bв\s+директ\b",
        re.IGNORECASE | re.DOTALL,
    ),
    re.compile(
        r"\b(?:ссылк\w*|бот\w*|телеграм\w*)\b.{0,40}\b(?:шапк\w*|профил\w*|описан\w*|канале|био)\b",
        re.IGNORECASE | re.DOTALL,
    ),
    re.compile(
        r"\b(?:в\s+шапк\w*\s+(?:профиля|канала)|прямо\s+в\s+шапке|ищи\s+в\s+шапке|переходи\s+в\s+профиль)\b",
        re.IGNORECASE,
    ),
    re.compile(r"\b(?:телеграм[- ]?бот\w*|тг[- ]?бот\w*)\b", re.IGNORECASE),
    re.compile(
        r"\b(?:нажимай\w*|находи\w*|переходи\w*|заходи\w*)\b.{0,30}\b(?:и\s+)?забирай\w*\b",
        re.IGNORECASE | re.DOTALL,
    ),
    re.compile(
        r"\bподпис(?:ывайся|ывайтесь|аться|шись)\b.{0,35}\b(?:на\s+(?:канал|профиль|блог|меня)|и\s+забирай)\b",
        re.IGNORECASE | re.DOTALL,
    ),
)


def has_explicit_cta_phrase(text: str) -> bool:
    """Проверяет, есть ли в тексте реальный призыв к действию (без ложных срабатываний на обычные слова)."""
    clean = _strip_meta_markers(text or "")
    clean = re.sub(r"[*«»\"'`]", "", clean)
    if not clean:
        return False
    return any(pat.search(clean) for pat in EXPLICIT_CTA_PATTERNS)


def _load_release_meta(build_dir: Path, assets_dir: Path | None = None) -> dict:
    candidates = []
    if assets_dir is not None:
        candidates.append(assets_dir.parent / "meta.json")
        candidates.append(assets_dir / "meta.json")
    if build_dir.name == "build" and build_dir.parent.name == "assets":
        candidates.append(build_dir.parent.parent / "meta.json")
    candidates.append(build_dir.parent / "meta.json")
    candidates.append(build_dir / "meta.json")
    for cand in candidates:
        if cand.is_file():
            try:
                data = json.loads(cand.read_text(encoding="utf-8"))
                if isinstance(data, dict):
                    return data
            except Exception:
                pass
    return {}


def _read_tail_text(dirs: list[Path], script_text: str = "") -> str:
    if script_text and script_text.strip():
        return script_text.strip()[-420:]
    for d in dirs:
        for fname in ("script.txt", "voice-script.txt"):
            p = d / fname
            if p.is_file():
                txt = p.read_text(encoding="utf-8").strip()
                if txt:
                    return txt[-420:]
    for d in dirs:
        wp = d / "words.json"
        if wp.is_file():
            try:
                words = json.loads(wp.read_text(encoding="utf-8")).get("words", [])
                if words:
                    return " ".join(str(w.get("w", "")) for w in words[-65:]).strip()
            except Exception:
                pass
    return ""


def has_split_voice_inputs(build_dir: Path, assets_dir: Path | None = None, *, meta: dict | None = None) -> bool:
    if assets_dir is None and build_dir.name == "build" and build_dir.parent.name == "assets":
        assets_dir = build_dir.parent
    if not any((d / "voice-main.txt").is_file() for d in (build_dir, assets_dir) if d is not None):
        return False
    data = meta if isinstance(meta, dict) else _load_release_meta(build_dir, assets_dir)
    return data.get("voice_mode") not in ("audio", "video")


def detect_cta_state(
    build_dir: Path,
    assets_dir: Path | None = None,
    meta: dict | None = None,
    script_text: str = "",
) -> dict:
    """Определяет, есть ли в выпуске озвучки/тексты CTA (для Instagram и YouTube/TikTok)."""
    if assets_dir is None and build_dir.name == "build" and build_dir.parent.name == "assets":
        assets_dir = build_dir.parent
    dirs = [d for d in (build_dir, assets_dir) if d is not None]
    meta_data = meta if isinstance(meta, dict) else _load_release_meta(build_dir, assets_dir)

    voice_mode = str(meta_data.get("voice_mode") or "").strip().lower()
    split_voice = has_split_voice_inputs(build_dir, assets_dir, meta=meta_data)
    cta_audio = meta_data.get("cta_audio") if isinstance(meta_data.get("cta_audio"), dict) else {}
    meta_cta = meta_data.get("cta") if isinstance(meta_data.get("cta"), dict) else {}
    meta_cta_voice = meta_data.get("cta_voice") if isinstance(meta_data.get("cta_voice"), dict) else {}

    has_ig_wav = any((d / "voice_cta_instagram.wav").is_file() and (d / "voice_cta_instagram.wav").stat().st_size > 1000 for d in dirs)
    has_other_wav = any(
        (d / f"voice_cta_{plat}.wav").is_file() and (d / f"voice_cta_{plat}.wav").stat().st_size > 1000
        for plat in ("other", "youtube", "tiktok")
        for d in dirs
    )
    has_ig_txt = any((d / "voice-cta-instagram.txt").is_file() and bool((d / "voice-cta-instagram.txt").read_text(encoding="utf-8").strip()) for d in dirs)
    has_other_txt = any(
        (d / f"voice-cta-{plat}.txt").is_file() and bool((d / f"voice-cta-{plat}.txt").read_text(encoding="utf-8").strip())
        for plat in ("other", "youtube", "tiktok")
        for d in dirs
    )

    has_ig_audio = bool(cta_audio.get("instagram") or has_ig_wav)
    has_other_audio = bool(cta_audio.get("other") or has_other_wav)

    ig_start_raw = cta_audio.get("instagram_start_sec")
    ig_start_sec = float(ig_start_raw) if isinstance(ig_start_raw, (int, float)) and ig_start_raw > 0 else None

    has_meta_ig = bool(str(meta_cta.get("instagram") or "").strip() or str(meta_cta_voice.get("instagram") or "").strip())
    has_meta_other = bool(
        any(str(meta_cta.get(k) or "").strip() for k in ("other", "youtube", "tiktok"))
        or any(str(meta_cta_voice.get(k) or "").strip() for k in ("other", "youtube", "tiktok"))
    )

    if voice_mode in ("audio", "video"):
        has_ig_cta = bool(has_ig_audio)
        has_other_cta = bool(has_other_audio)
        has_cue = False
    elif split_voice:
        has_ig_cta = has_ig_txt
        has_other_cta = any(
            (d / "voice-cta-other.txt").is_file()
            and bool((d / "voice-cta-other.txt").read_text(encoding="utf-8").strip())
            for d in dirs
        )
        has_cue = False
    else:
        tail_text = _read_tail_text(dirs, script_text=script_text)
        has_cue = has_explicit_cta_phrase(tail_text)
        has_ig_cta = bool(has_ig_audio or has_ig_txt or has_meta_ig or has_cue)
        has_other_cta = bool(has_other_audio or has_other_txt or has_meta_other or has_cue)

    return {
        "voice_mode": voice_mode,
        "split_voice": split_voice,
        "has_ig_audio": has_ig_audio,
        "has_other_audio": has_other_audio,
        "has_ig_cta": has_ig_cta,
        "has_other_cta": has_other_cta,
        "has_any_cta": bool(has_ig_cta or has_other_cta),
        "has_cue": has_cue,
        "instagram_start_sec": ig_start_sec,
    }


def _plan_has_cta_screen(build_dir: Path, assets_dir: Path | None = None) -> bool:
    for d in (assets_dir, build_dir):
        if d is None:
            continue
        p = d / "scene-plan.json"
        if p.is_file():
            try:
                pl = json.loads(p.read_text(encoding="utf-8"))
                return any(
                    sc.get("cta_platform_outro") or sc.get("id") == "cta" or sc.get("scene") == "Outro"
                    for sc in pl.get("screens", [])
                )
            except Exception:
                pass
    return False


def _load_saved_skip_cover(build_dir: Path) -> bool:
    receipt = build_dir / "studio-approvals.json"
    if receipt.is_file():
        try:
            return bool(json.loads(receipt.read_text(encoding="utf-8")).get("skip_cover", False))
        except Exception:
            pass
    return False


def resolve_release_platforms(
    build_dir: Path,
    assets_dir: Path | None = None,
    *,
    meta: dict | None = None,
    explicit_single: bool = False,
    saved_single: bool = False,
    skip_cover: bool | None = None,
) -> dict:
    """Единая политика версий выпуска (both, instagram_only, other_only, no_cta)."""
    if assets_dir is None and build_dir.name == "build" and build_dir.parent.name == "assets":
        assets_dir = build_dir.parent
    meta_data = meta if isinstance(meta, dict) else _load_release_meta(build_dir, assets_dir)
    effective_skip_cover = (
        bool(skip_cover)
        if skip_cover is not None
        else (_load_saved_skip_cover(build_dir) or bool(meta_data.get("skip_cover", False)))
    )

    if (build_dir / "calibration-inputs.json").is_file():
        return {
            "mode": "both",
            "primary_platform": "instagram",
            "secondary_platform": "other",
            "single_version": False,
            "needs_cover": True,
            "skip_cover": False,
            "platforms": ("instagram", "other"),
            "meta_platforms": ("instagram", "tiktok", "youtube"),
            "has_ig": True,
            "has_other": True,
        }

    if explicit_single or saved_single:
        return {
            "mode": "instagram_only",
            "primary_platform": "instagram",
            "secondary_platform": None,
            "single_version": True,
            "needs_cover": False,
            "skip_cover": effective_skip_cover,
            "platforms": ("instagram",),
            "meta_platforms": ("instagram",),
            "has_ig": True,
            "has_other": False,
        }

    cta_state = detect_cta_state(build_dir, assets_dir, meta=meta_data)
    if cta_state["voice_mode"] in ("audio", "video"):
        has_ig = bool(cta_state["has_ig_audio"])
        has_other = bool(cta_state["has_other_audio"])
    else:
        cta_mode = str(meta_data.get("cta_mode") or "").strip().lower()
        if cta_mode == "instagram_only":
            return {
                "mode": "instagram_only",
                "primary_platform": "instagram",
                "secondary_platform": None,
                "single_version": True,
                "needs_cover": False,
                "skip_cover": effective_skip_cover,
                "platforms": ("instagram",),
                "meta_platforms": ("instagram",),
                "has_ig": True,
                "has_other": False,
            }
        has_ig = bool(cta_state["has_ig_cta"])
        has_other = bool(cta_state["has_other_cta"])
        if not cta_state["split_voice"]:
            plan_has_cta = _plan_has_cta_screen(build_dir, assets_dir)
            has_explicit_ig_only = has_ig and not has_other and not cta_state.get("has_cue")
            has_ig = has_ig or plan_has_cta
            has_other = has_other or (plan_has_cta and not has_explicit_ig_only)

    if has_ig and has_other:
        return {
            "mode": "both",
            "primary_platform": "instagram",
            "secondary_platform": "other",
            "single_version": False,
            "needs_cover": not effective_skip_cover,
            "skip_cover": effective_skip_cover,
            "platforms": ("instagram", "other"),
            "meta_platforms": ("instagram", "tiktok", "youtube"),
            "has_ig": True,
            "has_other": True,
        }
    if has_ig and not has_other:
        return {
            "mode": "instagram_only",
            "primary_platform": "instagram",
            "secondary_platform": None,
            "single_version": True,
            "needs_cover": False,
            "skip_cover": effective_skip_cover,
            "platforms": ("instagram",),
            "meta_platforms": ("instagram",),
            "has_ig": True,
            "has_other": False,
        }
    if has_other and not has_ig:
        return {
            "mode": "other_only",
            "primary_platform": "other",
            "secondary_platform": None,
            "single_version": True,
            "needs_cover": not effective_skip_cover,
            "skip_cover": effective_skip_cover,
            "platforms": ("other",),
            "meta_platforms": ("tiktok", "youtube"),
            "has_ig": False,
            "has_other": True,
        }
    return {
        "mode": "no_cta",
        "primary_platform": "instagram",
        "secondary_platform": None,
        "single_version": True,
        "needs_cover": not effective_skip_cover,
        "skip_cover": effective_skip_cover,
        "platforms": ("instagram",),
        "meta_platforms": ("instagram", "tiktok", "youtube"),
        "has_ig": False,
        "has_other": False,
    }


def get_wav_duration(wav_path: Path) -> float:
    with wave.open(str(wav_path), "rb") as w:
        return round(w.getnframes() / float(w.getframerate()), 4)


def sync_profile_assets(dest_dir: Path, headers: dict | None = None) -> None:
    """Копирует актуальные скриншоты профилей YouTube/TikTok в папку билда."""
    if not PROFILES_DIR.is_dir():
        return
    dest_dir.mkdir(parents=True, exist_ok=True)
    for fname in ("tiktok_header.jpg", "youtube_header.jpg"):
        src = PROFILES_DIR / fname
        key = (headers or {}).get(fname.split("_")[0])
        if key:
            if not isinstance(key, str) or not re.fullmatch("[0-9a-f]{64}", key):
                raise ValueError("Некорректная шапка профиля")
            src = ROOT_DIR / "char/portraits" / key / "header.jpg"
            if not src.is_file():
                raise ValueError("Загруженная шапка профиля отсутствует")
        if src.is_file():
            shutil.copy2(src, dest_dir / fname)


def find_words_file(build_dir: Path) -> Path | None:
    for cand in (build_dir / "words.json", build_dir.parent / "words.json"):
        if cand.is_file():
            return cand
    return None


def _read_ig_cta_text(dirs: list[Path], meta: dict | None = None) -> str:
    for d in dirs:
        if d is None:
            continue
        p = d / "voice-cta-instagram.txt"
        if p.is_file():
            txt = p.read_text(encoding="utf-8").strip()
            if txt:
                return txt
    meta_data = meta if isinstance(meta, dict) else {}
    return str(((meta_data.get("cta_voice") or {}).get("instagram")) or "").strip()


def locate_ig_cta_start(
    dirs: list[Path],
    words_list: list[dict] | None = None,
    meta: dict | None = None,
) -> float | None:
    """Находит секунду начала voice-cta-instagram.txt в words_list (если IG CTA задан отдельно)."""
    if not words_list:
        return None
    ig_text = _read_ig_cta_text(dirs, meta=meta)
    if not ig_text:
        return None
    clean_text = _strip_meta_markers(ig_text)
    try:
        from notion_bridge import auto_prepare_voice_script
        clean_text = auto_prepare_voice_script(clean_text)
    except Exception:
        pass
    cta_toks = [_norm_tok(t) for t in clean_text.split() if _norm_tok(t)]
    if not cta_toks:
        return None

    word_toks = [_norm_tok(w.get("w", "")) for w in words_list]
    n_words = len(word_toks)
    min_start = max(0, min(n_words - 1, int(n_words * 0.25)))

    for k in (min(4, len(cta_toks)), min(3, len(cta_toks)), min(2, len(cta_toks))):
        if k <= 0:
            continue
        prefix = cta_toks[:k]
        # Ищем с конца: призыв к действию всегда находится в финале ролика
        for i in range(n_words - k, min_start - 1, -1):
            if word_toks[i:i + k] == prefix:
                cur_s = float(words_list[i].get("s", 0.0))
                prev_e = float(words_list[i - 1].get("e", cur_s)) if i > 0 else cur_s
                cut_sec = 0.5 * (prev_e + cur_s) if prev_e < cur_s else cur_s
                return round(min(cur_s, cut_sec), 4)
    return None


def find_cta_boundaries(
    plan: dict,
    words_list: list[dict] | None = None,
    fps: int = 30,
    dirs: list[Path] | None = None,
    meta: dict | None = None,
) -> dict:
    """Определяет кадр начала экрана CTA (видео-дельта) и точку врезки голоса t_cut."""
    screens = plan.get("screens", [])
    prev_end = 0
    cta_idx = -1
    cta_screen_start = 0
    for idx, sc in enumerate(screens):
        sc_start = int(sc["start"]) if sc.get("start") is not None else (
            int(sc["f"]) if sc.get("f") is not None else prev_end
        )
        sc_end = int(sc["end"]) if sc.get("end") is not None else sc_start
        if sc.get("cta_platform_outro") or sc.get("id") == "cta" or sc.get("scene") == "Outro":
            cta_idx = idx
            cta_screen_start = sc_start
        prev_end = sc_end

    if cta_idx < 0:
        return {
            "has_cta": False,
            "cta_screen_idx": -1,
            "cta_screen_start": 0,
            "cta_voice_start": 0,
            "t_cut": 0.0,
        }

    cta_audio = (meta or {}).get("cta_audio")
    exact_start = cta_audio.get("instagram_start_sec") if isinstance(cta_audio, dict) else None
    if (isinstance(exact_start, (int, float)) and 0 < exact_start < float("inf")
            and any(has_split_voice_inputs(d, meta=meta) for d in dirs or ())):
        cta_voice_start = int(round(exact_start * fps))
        return {
            "has_cta": True,
            "cta_screen_idx": cta_idx,
            "cta_screen_start": cta_screen_start,
            "cta_voice_start": cta_voice_start,
            "cta_cut_frame": min(cta_screen_start, cta_voice_start),
            "t_cut": float(exact_start),
        }

    cta_voice_start = cta_screen_start
    matched_first_tok = ""
    if plan.get("cta_voice_start_frame") is not None:
        cta_voice_start = max(cta_screen_start, int(plan["cta_voice_start_frame"]))
    else:
        located_ig = locate_ig_cta_start(dirs or [], words_list, meta=meta) if (dirs or meta) else None
        if located_ig is not None and located_ig >= max(0.5, (cta_screen_start / float(fps)) - 3.5):
            cta_voice_start = int(round(located_ig * fps))
            t_cut = round(located_ig, 4)
            cta_cut_frame = min(cta_screen_start, cta_voice_start) if (cta_screen_start and cta_voice_start) else (cta_screen_start or cta_voice_start)
            return {
                "has_cta": True,
                "cta_screen_idx": cta_idx,
                "cta_screen_start": cta_screen_start,
                "cta_voice_start": cta_voice_start,
                "cta_cut_frame": cta_cut_frame,
                "t_cut": t_cut,
            }
        caps = plan.get("captions", [])
        cand_caps = [c for c in caps if int(c.get("f", 0)) >= max(0, cta_screen_start - 60)]
        picked = None
        for c in cand_caps:
            raw_txt = " ".join(c.get("lines", []))
            clean_txt = re.sub(r"[*«»\"'`]", "", raw_txt).strip().lower()
            if any(clean_txt.startswith(p) or f" {p}" in clean_txt for p in TRIGGER_PREFIXES):
                picked = c
                toks = [_norm_tok(t) for t in clean_txt.split() if _norm_tok(t)]
                if toks:
                    matched_first_tok = toks[0]
                break
        if picked is not None:
            cta_voice_start = int(picked.get("f", cta_screen_start))
        elif cand_caps:
            cta_voice_start = int(cand_caps[0].get("f", cta_screen_start))

    t_cut = round(cta_voice_start / float(fps), 4)
    if words_list:
        target_sec = cta_voice_start / float(fps)
        best_idx = None
        best_dist = 1.20
        for wi, w in enumerate(words_list):
            ws = float(w.get("s", 0.0))
            dist = abs(ws - target_sec)
            wn = _norm_tok(w.get("w", ""))
            if matched_first_tok and wn != matched_first_tok:
                continue
            if dist <= best_dist:
                best_dist = dist
                best_idx = wi
        if best_idx is not None:
            cur_s = float(words_list[best_idx]["s"])
            prev_e = float(words_list[best_idx - 1]["e"]) if best_idx > 0 else cur_s
            cut_sec = 0.5 * (prev_e + cur_s) if prev_e < cur_s else cur_s
            t_cut = round(min(cur_s, cut_sec), 4)
            cta_voice_start = int(round(t_cut * fps))

    cta_cut_frame = min(cta_screen_start, cta_voice_start) if (cta_screen_start and cta_voice_start) else (cta_screen_start or cta_voice_start)

    return {
        "has_cta": True,
        "cta_screen_idx": cta_idx,
        "cta_screen_start": cta_screen_start,
        "cta_voice_start": cta_voice_start,
        "cta_cut_frame": cta_cut_frame,
        "t_cut": t_cut,
    }


def _run_ffmpeg_mono_pcm(inputs: list[Path], filter_complex: str, out_wav: Path) -> float:
    out_wav.parent.mkdir(parents=True, exist_ok=True)
    cmd = [FFMPEG_BIN, "-y", "-v", "error"]
    for src in inputs:
        cmd.extend(["-i", str(src)])
    cmd.extend([
        "-filter_complex", filter_complex,
        "-map", "[vo]",
        "-ar", "44100", "-ac", "1", "-c:a", "pcm_s16le",
        str(out_wav),
    ])
    subprocess.run(cmd, check=True)
    return get_wav_duration(out_wav)


def splice_voice_wav(base_wav: Path, cta_wav: Path, t_cut: float, out_wav: Path) -> float:
    """Обрезает base_wav по t_cut и подклеивает cta_wav в out_wav (44.1kHz mono PCM)."""
    fade_st = max(0.0, t_cut - 0.012)
    fc = (
        f"[0:a]atrim=0:{t_cut:.4f},afade=t=out:st={fade_st:.4f}:d=0.012,"
        f"asetpts=PTS-STARTPTS,aresample=44100,aformat=channel_layouts=mono[v0];"
        f"[1:a]aresample=44100,aformat=channel_layouts=mono[v1];"
        f"[v0][v1]concat=n=2:v=0:a=1[vo]"
    )
    return _run_ffmpeg_mono_pcm([base_wav, cta_wav], fc, out_wav)


def trim_voice_wav(base_wav: Path, t_cut: float, out_wav: Path, *, fade_sec: float = 0.015) -> float:
    """Обрезает base_wav по t_cut без доклейки CTA (44.1kHz mono PCM) с мягким fade-out."""
    fade = max(0.012, min(float(fade_sec), max(0.012, t_cut * 0.25)))
    fade_st = max(0.0, t_cut - fade)
    fc = (
        f"[0:a]atrim=0:{t_cut:.4f},afade=t=out:st={fade_st:.4f}:d={fade:.4f},"
        f"asetpts=PTS-STARTPTS,aresample=44100,aformat=channel_layouts=mono[vo]"
    )
    return _run_ffmpeg_mono_pcm([base_wav], fc, out_wav)


CTA_BRIDGE_RE = re.compile(
    r"(хочешь\s+(?:повторить|так\s+же|такую\s+же|такой\s+же|себе|попробовать)"
    r"|нужен\s+(?:этот|такой|готовый)"
    r"|нужна\s+(?:такая|эта|готовая)"
    r"|готовы\s+повторить)\??",
    re.IGNORECASE,
)


def _strip_meta_markers(text: str) -> str:
    return re.sub(r"\{\{pause[^}]*\}\}", " ", text or "").strip()


def _is_placeholder_brand(value: str) -> bool:
    low = re.sub(r"^https?://", "", str(value or "").strip(), flags=re.IGNORECASE).strip("/").lower()
    return not low or low in ("t.me/your_bot", "@your_bot", "your_bot", "t.me/ваш_бот", "@ваш_бот", "ваш_бот")


def _brand_uses_telegram(brand: dict | None, extra_text: str = "") -> bool:
    if re.search(r"\b(?:телеграм\w*|тг|telegram|tg|бот\w*)\b", extra_text or "", re.IGNORECASE):
        return True
    b = brand if isinstance(brand, dict) else {}
    raw_url = str(b.get("telegram_url") or "").strip()
    raw_bot = str(b.get("telegram_bot") or "").strip()
    real_url = "" if _is_placeholder_brand(raw_url) else raw_url
    real_bot = "" if _is_placeholder_brand(raw_bot) else raw_bot
    url_low = real_url.lower()
    if real_url and ("t.me/" in url_low or "telegram." in url_low):
        return True
    if real_bot and not real_url:
        return True
    return False


def infer_platform_cta_texts(
    script_text: str = "",
    cta_ig: str = "",
    lead_title: str = "",
    *,
    brand: dict | None = None,
) -> dict:
    """Генерирует осмысленные персональные CTA для YouTube и TikTok по теме и призу ролика."""
    clean_script = _strip_meta_markers(script_text)
    lower_all = f"{clean_script}\n{cta_ig}\n{lead_title}".lower()

    # Ищем, где начинается кодовый IG-призыв («Напиши ... в комментариях ...»), и проверяем, есть ли вопрос-подводка перед ним
    trigger_pos = len(clean_script)
    for m in re.finditer(r"(?:^|[.!?]\s+)(напиши|пиши|оставь)\b", clean_script, re.IGNORECASE):
        trigger_pos = m.start()
        break

    tail_before_cta = clean_script[max(0, trigger_pos - 140):trigger_pos]
    ig_tail = clean_script[trigger_pos:].lower()
    has_bridge_question = bool(CTA_BRIDGE_RE.search(tail_before_cta))

    reward_lookup = (
        (("промпт",), ("Хочешь повторить?", "Готовый промпт")),
        (("схем",), ("Хочешь так же?", "Пошаговая схема")),
        (("гайд",), ("Хочешь так же?", "Пошаговый гайд")),
        (("шаблон",), ("Хочешь повторить?", "Готовый шаблон")),
        (("таблиц",), ("Хочешь повторить?", "Готовая таблица")),
        (("чек-лист", "чеклист"), ("Хочешь повторить?", "Подробный чек-лист")),
        (("инструкц",), ("Хочешь повторить?", "Пошаговая инструкция")),
        (("подборк", "спис"), ("Хочешь так же?", "Вся подборка")),
        (("рецепт", "алгоритм"), ("Хочешь так же?", "Готовый алгоритм")),
    )

    bridge, reward = ("Хочешь так же?", "Все материалы")
    # Сначала смотрим, что конкретно обещано в IG CTA или заголовке лид-магнита, затем по всему сценарию
    priority_blob = f"{ig_tail} {cta_ig.lower()} {lead_title.lower()}"
    matched = False
    for keys, pair in reward_lookup:
        if any(k in priority_blob for k in keys):
            bridge, reward = pair
            matched = True
            break
    if not matched:
        for keys, pair in reward_lookup:
            if any(k in lower_all for k in keys):
                bridge, reward = pair
                break

    brand_cfg = _load_brand_config() if brand is None else (brand or {})
    uses_tg = _brand_uses_telegram(brand_cfg, extra_text=lower_all)
    prefix = "" if has_bridge_question else f"{bridge} "
    if uses_tg:
        other_text = f"{prefix}{reward} ждёт в Телеграм-боте! Ссылка — прямо в шапке, нажимай и забирай."
    else:
        other_text = f"{prefix}{reward} ждёт по ссылке в шапке профиля! Нажимай и забирай."
    return {
        "has_bridge_question": has_bridge_question,
        "bridge": bridge,
        "reward": reward,
        "other": other_text,
        "youtube": other_text,
        "tiktok": other_text,
    }


def resolve_platform_cta_files(
    build_dir: Path,
    plat: str,
    *,
    allow_global_fallback: bool = True,
) -> tuple[Path | None, Path | None, str]:
    """Ищет сначала персональный CTA ролика (voice_cta_{plat}.wav), затем (если разрешено) общий запасной файл."""
    names = ("other", "youtube", "tiktok") if plat == "other" else (plat, "other")
    candidates = []
    for name in names:
        candidates.append((build_dir / f"voice_cta_{name}.wav", build_dir / f"voice_cta_{name}.words.json", "custom_build"))
        candidates.append((build_dir.parent / f"voice_cta_{name}.wav", build_dir.parent / f"voice_cta_{name}.words.json", "custom_assets"))
    if allow_global_fallback:
        for name in names:
            candidates.append((CTA_AUDIO_DIR / f"cta_{name}.wav", CTA_AUDIO_DIR / f"cta_{name}.words.json", "global_fallback"))
    for wav_p, words_p, src in candidates:
        if wav_p.is_file() and words_p.is_file():
            return wav_p, words_p, src
    return None, None, "missing"


def _build_cta_captions_and_merge(
    pre_caps: list[dict],
    cta_words_json: Path,
    t_cut: float,
    plat_frames: int,
    plan: dict,
    fps: int,
) -> tuple[list[dict], list[dict]]:
    from scene_planner import build_caption_groups

    cta_wdata = json.loads(cta_words_json.read_text(encoding="utf-8"))
    shifted_words = [
        {
            "w": w["w"],
            "s": round(float(w["s"]) + t_cut, 3),
            "e": round(float(w["e"]) + t_cut, 3),
        }
        for w in cta_wdata.get("words", [])
    ]
    cta_caps = build_caption_groups(
        shifted_words, fps=fps, max_line_px=760.0, max_block_chars=42
    )
    outro_sc = next((sc for sc in reversed(plan.get("screens", [])) if sc.get("cta_platform_outro") or sc.get("id") == "cta" or sc.get("scene") == "Outro"), None)
    outro_bg = str((outro_sc or {}).get("bg") or "paper").lower()
    is_dark = outro_bg == "dark"
    is_red = outro_bg in ("red", "alert")
    for cc in cta_caps:
        if is_dark:
            cc["dark"] = True
            cc["red"] = False
        elif is_red:
            cc["red"] = True
            cc["dark"] = False
    plat_caps = [dict(c) for c in pre_caps]
    if plat_caps and cta_caps and cta_caps[0]["f"] - plat_caps[-1]["end"] <= 8:
        plat_caps[-1]["end"] = cta_caps[0]["f"]
    plat_caps.extend(cta_caps)
    if plat_caps:
        plat_caps[-1]["end"] = max(plat_caps[-1]["end"], plat_frames)
    return plat_caps, shifted_words


def _compute_mouth_tail(
    plat_wav: Path,
    char_cfg: dict,
    char_enabled: bool,
    start_frame: int,
    fps: int,
) -> list[float]:
    if not char_enabled:
        return []
    from prepare_character_sprites import mouth_envelope, load_audio

    y, sr = load_audio(str(plat_wav))
    env = mouth_envelope(
        y, sr, fps,
        float(char_cfg.get("threshold", 0.12)),
        float(char_cfg.get("gate_db", -40.0)),
    )
    full_mouth = [round(float(v), 3) for v in env]
    return full_mouth[start_frame:] if start_frame < len(full_mouth) else []


def build_platform_payloads(
    build_dir: Path,
    plan: dict,
    base_voice_wav: Path | None,
    char_cfg_path: Path | None,
    base_cues: list[dict] | None = None,
    fps: int = 30,
) -> tuple[dict, dict]:
    """Готовит платформенную озвучку (spliced), субтитры и mouth_tail для версии «Остальные» (Shorts / TikTok)."""
    words_file = find_words_file(build_dir)
    words_data = json.loads(words_file.read_text(encoding="utf-8")) if words_file else {}
    words_list = words_data.get("words", [])
    assets_dir = build_dir.parent if build_dir.name == "build" else None
    meta_data = _load_release_meta(build_dir, assets_dir)
    bounds = find_cta_boundaries(
        plan,
        words_list=words_list,
        fps=fps,
        dirs=[d for d in (build_dir, assets_dir) if d is not None],
        meta=meta_data,
    )

    cta_state = detect_cta_state(build_dir, assets_dir, meta=meta_data)
    allow_fallback = cta_state["voice_mode"] not in ("audio", "video") and cta_state["has_other_cta"]

    char_cfg = json.loads(char_cfg_path.read_text(encoding="utf-8")) if (char_cfg_path and char_cfg_path.is_file()) else {}
    char_enabled = char_cfg.get("enabled", True) is not False
    base_caps = plan.get("captions", [])

    payloads: dict[str, dict] = {}
    for plat in ("other",):
        if not bounds["has_cta"]:
            cta_wav, cta_words_json, cta_source = resolve_platform_cta_files(
                build_dir, plat, allow_global_fallback=False,
            )
            if not cta_wav or not cta_words_json or not base_voice_wav or not base_voice_wav.is_file():
                continue
            exact_start = cta_state["instagram_start_sec"] if cta_state["split_voice"] else None
            t_cut = exact_start or get_wav_duration(base_voice_wav)
            outro_start_frame = int(round(t_cut * fps))
            spliced_wav = build_dir / "out" / f"voice_{plat}_spliced.wav"
            plat_dur = splice_voice_wav(base_voice_wav, cta_wav, t_cut, spliced_wav)
            plat_frames = int(round(plat_dur * fps))
            plat_caps, shifted_words = _build_cta_captions_and_merge(
                base_caps, cta_words_json, t_cut, plat_frames, plan, fps,
            )
            mouth_tail = _compute_mouth_tail(spliced_wav, char_cfg, char_enabled, outro_start_frame, fps)
            payloads[plat] = {
                "platform": plat,
                "cta_source": cta_source,
                "cta_audio_path": str(cta_wav),
                "voice_path": str(spliced_wav),
                "duration": round(plat_dur, 4),
                "duration_frames": plat_frames,
                "voice_start_frame": outro_start_frame,
                "t_cut": t_cut,
                "captions": plat_caps,
                "shifted_words": shifted_words,
                "mouth_tail": mouth_tail,
                "append_outro": True,
                "outro_start": round(t_cut, 4),
                "outro_start_frame": outro_start_frame,
            }
            continue

        cta_voice_start = int(bounds["cta_voice_start"])
        t_cut = float(bounds["t_cut"])
        pre_caps = [dict(c) for c in base_caps if int(c.get("f", 0)) < cta_voice_start - 4]

        cta_wav, cta_words_json, cta_source = resolve_platform_cta_files(
            build_dir, plat, allow_global_fallback=allow_fallback,
        )
        custom_voice = build_dir / f"voice_{plat}.wav"
        spliced_wav = build_dir / "out" / f"voice_{plat}_spliced.wav"

        if not cta_wav or not cta_words_json:
            # Для Instagram CTA был, а для Shorts/TikTok озвучки CTA нет и синтезировать её нельзя —
            # обрезаем IG-призыв по t_cut и отключаем экран Outro для версии other.
            if custom_voice.is_file():
                plat_wav = custom_voice
                plat_dur = get_wav_duration(plat_wav)
            elif base_voice_wav and base_voice_wav.is_file() and t_cut > 0.5:
                plat_dur = trim_voice_wav(base_voice_wav, t_cut, spliced_wav)
                plat_wav = spliced_wav
            else:
                continue
            plat_frames = int(round(plat_dur * fps))
            trimmed_caps = []
            for c in pre_caps:
                nc = dict(c)
                if int(nc.get("f", 0)) >= plat_frames:
                    continue
                nc["end"] = min(int(nc.get("end", plat_frames)), plat_frames)
                if nc["end"] > int(nc.get("f", 0)):
                    trimmed_caps.append(nc)
            payloads[plat] = {
                "platform": plat,
                "cta_source": "none",
                "cta_audio_path": "",
                "voice_path": str(plat_wav),
                "duration": round(plat_dur, 4),
                "duration_frames": plat_frames,
                "voice_start_frame": plat_frames,
                "t_cut": t_cut,
                "captions": trimmed_caps,
                "shifted_words": [],
                "mouth_tail": [],
                "disable_outro": True,
            }
            continue

        if custom_voice.is_file():
            plat_wav = custom_voice
            plat_dur = get_wav_duration(plat_wav)
        elif base_voice_wav and base_voice_wav.is_file() and t_cut > 0.5:
            plat_dur = splice_voice_wav(base_voice_wav, cta_wav, t_cut, spliced_wav)
            plat_wav = spliced_wav
        else:
            continue

        plat_frames = int(round(plat_dur * fps))
        plat_caps, shifted_words = _build_cta_captions_and_merge(
            pre_caps, cta_words_json, t_cut, plat_frames, plan, fps,
        )
        mouth_tail = _compute_mouth_tail(plat_wav, char_cfg, char_enabled, cta_voice_start, fps)

        payloads[plat] = {
            "platform": plat,
            "cta_source": cta_source,
            "cta_audio_path": str(cta_wav),
            "voice_path": str(plat_wav),
            "duration": round(plat_dur, 4),
            "duration_frames": plat_frames,
            "voice_start_frame": cta_voice_start,
            "t_cut": t_cut,
            "captions": plat_caps,
            "shifted_words": shifted_words,
            "mouth_tail": mouth_tail,
        }

    # 3-я версия видео — чистая, без призыва к действию (без CTA)
    if bounds["has_cta"] and base_voice_wav and base_voice_wav.is_file():
        t_cut_clean = float(bounds["t_cut"])
        cta_voice_start_clean = int(bounds["cta_voice_start"])
        cta_screen_start_clean = int(bounds.get("cta_screen_start") or 0)
        if t_cut_clean > 0.5:
            clean_wav = build_dir / "out" / "voice_clean_spliced.wav"
            clean_dur = trim_voice_wav(base_voice_wav, t_cut_clean, clean_wav, fade_sec=0.18)
            clean_frames = max(1, int(round(clean_dur * fps)))
            # Если граница обрезки в пределах 2 кадров от конца предпоследней сцены — выравниваем для 100% cache hit
            if cta_screen_start_clean > 0 and abs(clean_frames - cta_screen_start_clean) <= 2:
                clean_frames = cta_screen_start_clean
                clean_dur = round(clean_frames / float(fps), 4)
            clean_caps = []
            for c in base_caps:
                if int(c.get("f", 0)) >= min(cta_voice_start_clean - 2, clean_frames):
                    continue
                nc = dict(c)
                nc["end"] = min(int(nc.get("end", clean_frames)), clean_frames)
                if nc["end"] > int(nc.get("f", 0)):
                    clean_caps.append(nc)
            payloads["clean"] = {
                "platform": "clean",
                "cta_source": "none",
                "cta_audio_path": "",
                "voice_path": str(clean_wav),
                "duration": round(clean_dur, 4),
                "duration_frames": clean_frames,
                "voice_start_frame": clean_frames,
                "t_cut": t_cut_clean,
                "captions": clean_caps,
                "shifted_words": [],
                "mouth_tail": [],
                "disable_outro": True,
            }

    return bounds, payloads


_EMOJI_RE = re.compile(
    "["
    "\U0001F1E0-\U0001F1FF"
    "\U0001F300-\U0001F5FF"
    "\U0001F600-\U0001F64F"
    "\U0001F680-\U0001F6FF"
    "\U0001F700-\U0001F77F"
    "\U0001F780-\U0001F7FF"
    "\U0001F800-\U0001F8FF"
    "\U0001F900-\U0001F9FF"
    "\U0001FA00-\U0001FAFF"
    "\U00002600-\U000027BF"
    "\U0000FE0E-\U0000FE0F"
    "\U0000200D"
    "]+",
    flags=re.UNICODE,
)


def strip_emojis(text: str) -> str:
    """Удаляет любые эмодзи и смайлики из текста, сохраняя стрелки, пунктуацию и разметку строк."""
    if not text:
        return ""
    cleaned_lines = []
    for raw_line in text.splitlines():
        line = _EMOJI_RE.sub("", raw_line)
        line = re.sub(r"[ \t]{2,}", " ", line).strip()
        cleaned_lines.append(line)
    out = "\n".join(cleaned_lines)
    out = re.sub(r"\n{3,}", "\n\n", out)
    return out.strip()


def _load_brand_config() -> dict:
    try:
        ds_path = ROOT_DIR / "design-system.json"
        if ds_path.is_file():
            return json.loads(ds_path.read_text(encoding="utf-8")).get("brand", {})
    except Exception:
        pass
    return {}


def normalize_platform_description(text: str, platform: str, *, brand=None) -> str:
    """Очищает описание от эмодзи и уточняет CTA под конкретную платформу (YouTube / TikTok / Instagram)."""
    clean = strip_emojis(text)
    if not clean:
        return ""
    brand = _load_brand_config() if brand is None else brand
    raw_url = str(brand.get("telegram_url") or "").strip()
    raw_bot = str(brand.get("telegram_bot") or "").strip()
    tg_url = "" if _is_placeholder_brand(raw_url) else raw_url
    tg_bot = "" if _is_placeholder_brand(raw_bot) else raw_bot
    uses_tg = _brand_uses_telegram(brand)
    if platform == "youtube":
        if uses_tg and tg_url:
            repl = f"Ссылка на Telegram-бота ({tg_url}) — в шапке канала, нажимай и забирай."
        elif tg_url:
            repl = f"Ссылка ({tg_url}) — в шапке канала, нажимай и забирай."
        else:
            repl = "Ссылка — в шапке канала, нажимай и забирай."
        clean = re.sub(
            r"Перейди в мой профиль,\s*открой ссылку на Telegram-бота.*",
            repl,
            clean,
        )
    elif platform == "tiktok":
        if uses_tg and tg_bot:
            repl = f"Имя Telegram-бота ({tg_bot}) — в шапке профиля, находи и забирай."
        elif uses_tg and tg_url:
            repl = f"Ссылка на Telegram-бота ({tg_url}) — в шапке профиля, находи и забирай."
        elif tg_url:
            repl = f"Ссылка ({tg_url}) — в шапке профиля, нажимай и забирай."
        else:
            repl = "Ссылка — в шапке профиля, нажимай и забирай."
        clean = re.sub(
            r"Перейди в мой профиль,\s*открой ссылку на Telegram-бота.*",
            repl,
            clean,
        )
    return clean


def build_youtube_title(title: str, description: str = "", max_len: int = 92) -> str:
    """Формирует отдельный короткий кликабельный заголовок для YouTube Shorts без эмодзи и хэштегов."""
    base = strip_emojis(title or "").strip().rstrip(".")
    base = re.sub(r"\s*#shorts\b", "", base, flags=re.IGNORECASE).strip()
    clean_desc = strip_emojis(description or "")
    first_line = clean_desc.splitlines()[0].strip() if clean_desc else ""
    first_line = re.sub(r"\s*#shorts\b", "", first_line, flags=re.IGNORECASE).strip()
    if first_line and len(first_line) <= max_len and not first_line.startswith("#"):
        if base and base.lower() not in first_line.lower() and len(first_line) < 55:
            cand = f"{base} | {first_line}"
            if len(cand) <= max_len:
                return cand
        return first_line
    if not base:
        brand_name = _load_brand_config().get("name") or "Flow Reels"
        base = f"Разбор от {brand_name}"
    return base[:max_len].rstrip()


OPTIMAL_PUBLISH_TIMES = {
    "instagram": "18:00",
    "tiktok": "17:00",
    "youtube": "19:00",
}


def format_publish_date(date_str: str | None) -> str:
    """Преобразует YYYY-MM-DD в компактный формат DD.MM.YYYY."""
    if not date_str:
        return ""
    m = re.match(r"^\s*(\d{4})-(\d{2})-(\d{2})", str(date_str))
    if m:
        return f"{m.group(3)}.{m.group(2)}.{m.group(1)}"
    return str(date_str).strip()


def format_publish_slot(date_str: str | None, plat_key: str, meta_cfg: dict | None = None) -> str:
    """Возвращает короткую подпись даты публикации и оптимального времени, например: '11.11.2026, 18:00 МСК'."""
    d_fmt = format_publish_date(date_str)
    custom_times = (meta_cfg or {}).get("publish_times") or {}
    opt_time = str(custom_times.get(plat_key) or OPTIMAL_PUBLISH_TIMES.get(plat_key, "")).strip()
    if opt_time and "мск" not in opt_time.lower():
        opt_time = f"{opt_time} МСК"
    parts = [p for p in (d_fmt, opt_time) if p]
    return ", ".join(parts)
