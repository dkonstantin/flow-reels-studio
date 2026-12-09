#!/usr/bin/env python3
"""video_assets.py - Общий резолвер и подготовщик видео-вставок для bento-карточек (Tactile & Explainer)."""

from __future__ import annotations

import json
import re
import shutil
import subprocess
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
FFMPEG_BIN = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
FFPROBE_BIN = shutil.which("ffprobe") or "/opt/homebrew/bin/ffprobe"
VIDEO_EXTS = (".mp4", ".mov", ".webm", ".mkv", ".m4v")


def _safe_stem(val: str) -> str:
    stem = Path(val).stem if "." in Path(val).name else val
    return re.sub(r"[^a-zA-Z0-9_-]+", "_", stem).strip("_") or "video_clip"


def resolve_video_path(card: dict, build_dir: Path | None = None) -> Path | None:
    """Находит исходное видео в проекте (assets/videos/, assets/) или общей библиотеке (library/videos/)."""
    raw = str(card.get("src") or card.get("name") or "").strip()
    if not raw:
        return None

    direct = Path(raw)
    if direct.is_file():
        return direct

    search_roots = []
    if build_dir is not None:
        search_roots.extend([
            build_dir / "assets" / "videos",
            build_dir.parent / "videos",
            build_dir.parent,
        ])
    search_roots.append(ROOT_DIR / "library" / "videos")

    candidates = [raw] if direct.suffix else [f"{raw}{ext}" for ext in VIDEO_EXTS] + [raw]
    for root in search_roots:
        if not root.is_dir():
            continue
        for cand in candidates:
            p = root / cand
            if p.is_file():
                return p
        # Поиск без учета регистра расширения (например, .MP4 / .MOV с iPhone)
        target_low = raw.lower()
        for item in root.iterdir():
            if item.is_file() and item.suffix.lower() in VIDEO_EXTS:
                if item.name.lower() == target_low or item.stem.lower() == Path(target_low).stem:
                    return item
    return None


def probe_video_meta(video_path: Path) -> dict:
    """Определяет width, height, duration и bento aspect ('wide'|'square'|'portrait') через ffprobe."""
    out = subprocess.check_output([
        FFPROBE_BIN, "-v", "error", "-select_streams", "v:0",
        "-show_entries", "stream=width,height:format=duration",
        "-of", "json", str(video_path),
    ], text=True)
    info = json.loads(out)
    streams = info.get("streams", [])
    w = int(streams[0].get("width", 1080)) if streams else 1080
    h = int(streams[0].get("height", 1080)) if streams else 1080
    dur = float(info.get("format", {}).get("duration") or 3.0)
    ratio = w / max(1, h)
    aspect = "wide" if ratio >= 1.28 else ("portrait" if ratio <= 0.78 else "square")
    return {"width": w, "height": h, "duration": dur, "aspect": aspect}


def extract_video_frames_tactile(card: dict, build_dir: Path, max_dur_sec: float = 12.0) -> dict | None:
    """Распаковывает видео-вставку в детерминированную JPEG-последовательность f_0.jpg.. для Chromium."""
    src_path = resolve_video_path(card, build_dir)
    if not src_path:
        return None

    stem = _safe_stem(card.get("name") or src_path.stem)
    out_dir = build_dir / "assets" / "videos" / stem
    out_dir.mkdir(parents=True, exist_ok=True)
    meta_file = out_dir / "meta.json"

    req_fps = max(8, min(30, int(card.get("fps") or 24)))
    start_sec = max(0.0, float(card.get("start_sec") or 0.0))
    dur_cap = max(0.5, float(card.get("duration_sec") or max_dur_sec))

    if meta_file.is_file() and (out_dir / "f_0.jpg").is_file():
        try:
            cached = json.loads(meta_file.read_text(encoding="utf-8"))
            if (
                cached.get("src") == str(src_path)
                and float(cached.get("src_mtime", 0)) >= src_path.stat().st_mtime
                and int(cached.get("fps", 0)) == req_fps
                and float(cached.get("start_sec", -1)) == start_sec
            ):
                return cached
        except Exception:
            pass

    for old in out_dir.glob("f_*.jpg"):
        old.unlink(missing_ok=True)

    vmeta = probe_video_meta(src_path)
    cmd = [FFMPEG_BIN, "-y", "-v", "error"]
    if start_sec > 0:
        cmd.extend(["-ss", f"{start_sec:.3f}"])
    cmd.extend(["-i", str(src_path), "-t", f"{dur_cap:.3f}"])
    cmd.extend([
        "-vf", f"fps={req_fps},scale='min(960,iw)':-2:flags=lanczos",
        "-start_number", "0", "-q:v", "3",
        str(out_dir / "f_%d.jpg"),
    ])
    subprocess.run(cmd, check=True)

    frames = list(out_dir.glob("f_*.jpg"))
    result = {
        "src": str(src_path),
        "src_mtime": src_path.stat().st_mtime,
        "frames_dir": f"assets/videos/{stem}",
        "frames_count": len(frames),
        "frame_ext": "jpg",
        "fps": req_fps,
        "start_sec": start_sec,
        "aspect": vmeta["aspect"],
        "width": vmeta["width"],
        "height": vmeta["height"],
    }
    meta_file.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return result


def prepare_video_for_explainer(card: dict, build_dir: Path, project_fps: int = 30) -> dict | None:
    """Копирует/транскодирует видео-вставку в public/videos/ и возвращает метаданные для Remotion."""
    src_path = resolve_video_path(card, build_dir)
    if not src_path:
        return None

    stem = _safe_stem(card.get("name") or src_path.stem)
    pub_dir = build_dir / "public" / "videos"
    pub_dir.mkdir(parents=True, exist_ok=True)
    dst_mp4 = pub_dir / f"{stem}.mp4"

    if not dst_mp4.is_file() or src_path.stat().st_mtime > dst_mp4.stat().st_mtime:
        if src_path.suffix.lower() == ".mp4":
            shutil.copy2(src_path, dst_mp4)
        else:
            subprocess.run([
                FFMPEG_BIN, "-y", "-v", "error", "-i", str(src_path),
                "-an", "-c:v", "libx264", "-preset", "fast", "-crf", "18",
                "-pix_fmt", "yuv420p", "-movflags", "+faststart", str(dst_mp4),
            ], check=True)

    vmeta = probe_video_meta(dst_mp4)
    start_sec = max(0.0, float(card.get("start_sec") or 0.0))
    usable_dur = max(1.0, float(card.get("duration_sec") or (vmeta["duration"] - start_sec)))
    return {
        "video_file": f"videos/{stem}.mp4",
        "video_frames": max(project_fps, int(round(usable_dur * project_fps))),
        "aspect": vmeta["aspect"],
    }
