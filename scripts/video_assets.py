#!/usr/bin/env python3
"""video_assets.py - Общий резолвер и подготовщик видео-вставок для bento-карточек (Tactile & Explainer)."""

from __future__ import annotations

import hashlib
import json
import os
import platform as py_platform
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
FFMPEG_BIN = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
FFPROBE_BIN = shutil.which("ffprobe") or "/opt/homebrew/bin/ffprobe"
VIDEO_EXTS = (".mp4", ".mov", ".webm", ".mkv", ".m4v")
SPEAKER_VIDEO_LIMIT = 500 * 1024 * 1024
_H264_ARGS_CACHE: list[str] | None = None


def _speaker_h264_args() -> list[str]:
    """Подбирает быстрый аппаратный энкодер (VideoToolbox на Mac) или libx264."""
    global _H264_ARGS_CACHE
    if _H264_ARGS_CACHE is not None:
        return list(_H264_ARGS_CACHE)
    req = str(os.environ.get("FLOW_VIDEO_ENCODER") or "auto").strip().lower()
    if req != "libx264" and py_platform.system() == "Darwin":
        try:
            probe = subprocess.run(
                [
                    FFMPEG_BIN, "-hide_banner", "-v", "error",
                    "-f", "lavfi", "-i", "color=c=black:s=64x64:d=0.05:r=30",
                    "-c:v", "h264_videotoolbox", "-q:v", "68", "-allow_sw", "1",
                    "-pix_fmt", "yuv420p", "-f", "null", "-",
                ],
                capture_output=True,
                timeout=5,
            )
            if probe.returncode == 0:
                _H264_ARGS_CACHE = ["-c:v", "h264_videotoolbox", "-q:v", "68", "-allow_sw", "1", "-pix_fmt", "yuv420p"]
                return list(_H264_ARGS_CACHE)
        except Exception:
            pass
    preset = str(os.environ.get("FLOW_X264_PRESET") or "fast").strip()
    _H264_ARGS_CACHE = ["-c:v", "libx264", "-preset", preset, "-crf", "18", "-pix_fmt", "yuv420p"]
    return list(_H264_ARGS_CACHE)


def compute_cover_crop_params(
    box_w: int,
    box_h: int,
    src_w: int,
    src_h: int,
    zoom: float = 1.0,
    pos_x: float = 50.0,
    pos_y: float = 22.0,
) -> tuple[int, int, int, int]:
    """Вычисляет прямоугольник кадрирования (w, h, x, y) в пикселях исходника (1:1 с CSS cover + zoom + pos)."""
    bw = max(2, int(box_w))
    bh = max(2, int(box_h))
    sw = max(2, int(src_w))
    sh = max(2, int(src_h))
    z = max(1.0, min(3.0, float(zoom or 1.0)))
    px = max(0.0, min(100.0, float(pos_x if pos_x is not None else 50.0)))
    py = max(0.0, min(100.0, float(pos_y if pos_y is not None else 22.0)))

    scale = max(bw / sw, bh / sh) * z
    raw_cw = min(float(sw), bw / scale)
    raw_ch = min(float(sh), bh / scale)
    cw = max(2, min(sw, (int(round(raw_cw)) // 2) * 2))
    ch = max(2, min(sh, (int(round(raw_ch)) // 2) * 2))
    cx = int(round((px / 100.0) * max(0, sw - cw)))
    cy = int(round((py / 100.0) * max(0, sh - ch)))
    cx = max(0, min(sw - cw, cx))
    cy = max(0, min(sh - ch, cy))
    return cw, ch, cx, cy


def probe_speaker_video_streams(video_path: Path) -> dict:
    """Проверяет видео- и аудиопоток исходного ролика спикера через ffprobe."""
    res = subprocess.run(
        [
            FFPROBE_BIN, "-v", "error",
            "-show_entries", "stream=codec_type,width,height,duration:format=duration",
            "-of", "json", str(video_path),
        ],
        capture_output=True,
        text=True,
    )
    if res.returncode != 0:
        raise ValueError("Не удалось прочитать видеофайл. Проверьте формат (MP4, MOV, WEBM, M4V).")
    try:
        info = json.loads(res.stdout or "{}")
    except json.JSONDecodeError as exc:
        raise ValueError("Не удалось прочитать метаданные видеофайла.") from exc

    streams = info.get("streams") or []
    v_stream = next((s for s in streams if s.get("codec_type") == "video"), None)
    a_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if not v_stream or int(v_stream.get("width") or 0) <= 0 or int(v_stream.get("height") or 0) <= 0:
        raise ValueError("В загруженном файле не найден видеопоток.")
    if not a_stream:
        raise ValueError("В загруженном видео нет звуковой дорожки. Загрузите видео со звуком речи.")

    dur = float((info.get("format") or {}).get("duration") or v_stream.get("duration") or 0.0)
    if dur < 0.5:
        raise ValueError("Видео слишком короткое (меньше 0.5 секунды).")
    if dur > 600.0:
        raise ValueError("Видео должно быть не длиннее 10 минут.")

    return {
        "width": int(v_stream["width"]),
        "height": int(v_stream["height"]),
        "duration": round(dur, 4),
        "has_audio": True,
    }


def import_speaker_video(src_path: Path, out_video: Path, out_wav: Path, *, fps: int = 30) -> dict:
    """Нормализует загруженное видео (CFR 30fps, автоориентация, H.264 без аудио) и извлекает voice.wav."""
    probe_speaker_video_streams(src_path)
    out_video.parent.mkdir(parents=True, exist_ok=True)
    out_wav.parent.mkdir(parents=True, exist_ok=True)

    with tempfile.TemporaryDirectory(dir=out_video.parent) as tmp:
        tmp_dir = Path(tmp)
        tmp_wav = tmp_dir / "voice.wav"
        tmp_mp4 = tmp_dir / "speaker.mp4"

        aud = subprocess.run(
            [
                FFMPEG_BIN, "-nostdin", "-v", "error", "-y",
                "-i", str(src_path), "-map", "0:a:0", "-vn",
                "-t", "601", "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le",
                str(tmp_wav),
            ],
            capture_output=True,
            text=True,
        )
        if aud.returncode != 0 or not tmp_wav.is_file() or tmp_wav.stat().st_size < 1000:
            raise ValueError("Не удалось извлечь звук из видео. Проверьте звуковую дорожку.")

        vf = (
            f"fps={fps},"
            "scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:flags=lanczos,"
            "pad=ceil(iw/2)*2:ceil(ih/2)*2,setsar=1"
        )
        vid = subprocess.run(
            [
                FFMPEG_BIN, "-nostdin", "-v", "error", "-y",
                "-i", str(src_path), "-map", "0:v:0", "-an",
                "-t", "601", "-vf", vf,
                *_speaker_h264_args(),
                "-movflags", "+faststart",
                str(tmp_mp4),
            ],
            capture_output=True,
            text=True,
        )
        if vid.returncode != 0 or not tmp_mp4.is_file() or tmp_mp4.stat().st_size < 1024:
            raise ValueError("Не удалось обработать видеопоток. Попробуйте пересохранить в MP4 (H.264).")

        tmp_wav.replace(out_wav)
        tmp_mp4.replace(out_video)

    meta = probe_video_meta(out_video)
    return {
        "width": int(meta["width"]),
        "height": int(meta["height"]),
        "duration": round(float(meta["duration"]), 4),
    }


def concat_speaker_videos(
    main_video: Path,
    cta_video: Path,
    out_video: Path,
    *,
    t_cut: float | None = None,
    fps: int = 30,
) -> dict:
    """Склеивает основное видео спикера (до t_cut) и видео концовки CTA в единый MP4."""
    main_meta = probe_video_meta(main_video)
    tw = max(2, (int(main_meta["width"]) // 2) * 2)
    th = max(2, (int(main_meta["height"]) // 2) * 2)
    out_video.parent.mkdir(parents=True, exist_ok=True)

    trim_part = f"trim=0:{t_cut:.4f}," if (t_cut is not None and t_cut > 0.1) else ""
    fc = (
        f"[0:v]{trim_part}setpts=PTS-STARTPTS,fps={fps},scale={tw}:{th}:flags=lanczos,setsar=1[v0];"
        f"[1:v]setpts=PTS-STARTPTS,fps={fps},"
        f"scale={tw}:{th}:force_original_aspect_ratio=increase:flags=lanczos,"
        f"crop={tw}:{th},setsar=1[v1];"
        "[v0][v1]concat=n=2:v=1:a=0[out]"
    )
    with tempfile.TemporaryDirectory(dir=out_video.parent) as tmp:
        tmp_mp4 = Path(tmp) / "concat.mp4"
        res = subprocess.run(
            [
                FFMPEG_BIN, "-nostdin", "-v", "error", "-y",
                "-i", str(main_video), "-i", str(cta_video),
                "-filter_complex", fc,
                "-map", "[out]",
                *_speaker_h264_args(),
                "-movflags", "+faststart",
                str(tmp_mp4),
            ],
            capture_output=True,
            text=True,
        )
        if res.returncode != 0 or not tmp_mp4.is_file() or tmp_mp4.stat().st_size < 1024:
            raise ValueError("Не удалось склеить основное видео и видео-призыв CTA.")
        tmp_mp4.replace(out_video)

    meta = probe_video_meta(out_video)
    return {
        "width": int(meta["width"]),
        "height": int(meta["height"]),
        "duration": round(float(meta["duration"]), 4),
    }


def render_cropped_speaker_video(
    src_video: Path,
    out_video: Path,
    *,
    box_w: int = 1080,
    box_h: int = 500,
    zoom: float = 1.0,
    pos_x: float = 50.0,
    pos_y: float = 22.0,
    total_frames: int | None = None,
    fps: int = 30,
    sig_file: Path | None = None,
) -> Path:
    """Рендерит кадрированный MP4 спикера под заданный размер (кэшируется по сигнатуре)."""
    vmeta = probe_video_meta(src_video)
    sw, sh = int(vmeta["width"]), int(vmeta["height"])
    src_dur = float(vmeta["duration"])
    cw, ch, cx, cy = compute_cover_crop_params(box_w, box_h, sw, sh, zoom=zoom, pos_x=pos_x, pos_y=pos_y)

    st = src_video.stat()
    sig_payload = json.dumps({
        "src": str(src_video.name),
        "size": st.st_size,
        "mtime": st.st_mtime_ns,
        "bw": box_w,
        "bh": box_h,
        "cw": cw,
        "ch": ch,
        "cx": cx,
        "cy": cy,
        "frames": total_frames,
        "fps": fps,
    }, sort_keys=True)
    sig = hashlib.sha256(sig_payload.encode("utf-8")).hexdigest()[:20]
    if sig_file and sig_file.is_file() and out_video.is_file() and out_video.stat().st_size > 1024:
        try:
            if sig_file.read_text(encoding="utf-8").strip() == sig:
                return out_video
        except OSError:
            pass

    filters = [f"fps={fps}", f"crop={cw}:{ch}:{cx}:{cy}", f"scale={box_w}:{box_h}:flags=lanczos", "setsar=1"]
    if total_frames and total_frames > 0:
        need_sec = total_frames / float(fps)
        if need_sec > src_dur - 0.05:
            pad_sec = max(1.0, need_sec - src_dur + 0.5)
            filters.append(f"tpad=stop_mode=clone:stop_duration={pad_sec:.2f}")

    out_video.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=out_video.parent) as tmp:
        tmp_mp4 = Path(tmp) / "cropped.mp4"
        cmd = [
            FFMPEG_BIN, "-nostdin", "-v", "error", "-y",
            "-i", str(src_video),
            "-an",
            "-vf", ",".join(filters),
        ]
        if total_frames and total_frames > 0:
            cmd.extend(["-frames:v", str(int(total_frames))])
        cmd.extend([
            *_speaker_h264_args(),
            "-r", str(fps),
            "-movflags", "+faststart",
            str(tmp_mp4),
        ])
        subprocess.run(cmd, check=True)
        tmp_mp4.replace(out_video)

    if sig_file:
        sig_file.parent.mkdir(parents=True, exist_ok=True)
        sig_file.write_text(sig, encoding="utf-8")
    return out_video


def pad_video_for_explainer(src_video: Path, dst_video: Path, total_frames: int, fps: int = 30) -> Path:
    """Копирует/линкует видео спикера в public/, доклеивая стоп-кадр в хвосте, если ролик длиннее исходника."""
    vmeta = probe_video_meta(src_video)
    src_dur = float(vmeta["duration"])
    need_sec = (total_frames + 2) / float(fps)
    dst_video.parent.mkdir(parents=True, exist_ok=True)

    if src_dur >= need_sec:
        if dst_video.is_symlink() or dst_video.is_file():
            try:
                if dst_video.resolve() == src_video.resolve():
                    return dst_video
            except OSError:
                pass
            dst_video.unlink(missing_ok=True)
        try:
            dst_video.symlink_to(src_video.resolve())
        except OSError:
            shutil.copy2(src_video, dst_video)
        return dst_video

    pad_sec = max(1.0, need_sec - src_dur + 0.5)
    if dst_video.is_symlink():
        dst_video.unlink(missing_ok=True)
    if dst_video.is_file() and dst_video.stat().st_mtime_ns >= src_video.stat().st_mtime_ns:
        try:
            if probe_video_meta(dst_video)["duration"] >= need_sec - 0.1:
                return dst_video
        except Exception:
            pass

    with tempfile.TemporaryDirectory(dir=dst_video.parent) as tmp:
        tmp_mp4 = Path(tmp) / "padded.mp4"
        subprocess.run(
            [
                FFMPEG_BIN, "-nostdin", "-v", "error", "-y",
                "-i", str(src_video), "-an",
                "-vf", f"fps={fps},tpad=stop_mode=clone:stop_duration={pad_sec:.2f},setsar=1",
                "-frames:v", str(int(total_frames + 4)),
                *_speaker_h264_args(),
                "-r", str(fps),
                "-movflags", "+faststart",
                str(tmp_mp4),
            ],
            check=True,
        )
        tmp_mp4.replace(dst_video)
    return dst_video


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


def stage_video_link(src: Path, dst: Path) -> Path:
    """Создаёт symlink на видеофайл (или копирует при отсутствии прав), избегая дублирования на диске."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.is_symlink() or dst.is_file():
        try:
            if dst.resolve() == src.resolve():
                return dst
        except OSError:
            pass
        dst.unlink(missing_ok=True)
    try:
        dst.symlink_to(src.resolve())
    except OSError:
        shutil.copy2(src, dst)
    return dst


def resolve_speaker_video_cfg(build_dir: Path, plan: dict | None = None) -> dict | None:
    """Собирает единый конфиг реального видео спикера из scene-plan.json и meta.json с путями к файлам."""
    meta_sv: dict = {}
    for cand in (build_dir / "meta.json", build_dir.parent / "meta.json", build_dir.parent.parent / "meta.json"):
        if cand.is_file():
            try:
                data = json.loads(cand.read_text(encoding="utf-8"))
                if isinstance(data.get("speaker_video"), dict):
                    meta_sv = data["speaker_video"]
                break
            except Exception:
                pass
    plan_sv = plan.get("speaker_video") if isinstance(plan, dict) and isinstance(plan.get("speaker_video"), dict) else {}
    merged = {**meta_sv, **plan_sv}
    if not merged.get("enabled"):
        return None

    main_name = str(merged.get("main_file") or "speaker_main.mp4").strip() or "speaker_main.mp4"
    other_name = str(merged.get("other_file") or "speaker_cta_other.mp4").strip() or "speaker_cta_other.mp4"
    search_dirs = [
        build_dir / "assets" / "videos",
        build_dir / "videos",
        build_dir / "public" / "videos",
        build_dir.parent / "videos",
        build_dir.parent,
        build_dir.parent.parent / "assets" / "videos",
        build_dir.parent.parent,
        ROOT_DIR / "library" / "videos",
    ]

    def _find(names: list[str]) -> Path | None:
        for nm in names:
            clean = Path(nm).name
            if not clean:
                continue
            for sd in search_dirs:
                p = sd / clean
                if p.is_file():
                    return p
        return None

    main_path = _find([main_name, "speaker_main.mp4"])
    other_path = _find([other_name, "speaker_cta_other.mp4", "speaker_cta_youtube.mp4", "speaker_cta_tiktok.mp4"])
    zoom = max(1.0, min(3.0, float(merged.get("zoom", 1.0) or 1.0)))
    pos_x = max(0.0, min(100.0, float(merged.get("pos_x", 50.0) if merged.get("pos_x") is not None else 50.0)))
    pos_y = max(0.0, min(100.0, float(merged.get("pos_y", 22.0) if merged.get("pos_y") is not None else 22.0)))
    return {
        **merged,
        "enabled": True,
        "main_file": main_path.name if main_path else main_name,
        "main_path": str(main_path) if main_path else "",
        "other_file": other_path.name if other_path else "",
        "other_path": str(other_path) if other_path else "",
        "zoom": round(zoom, 3),
        "pos_x": round(pos_x, 2),
        "pos_y": round(pos_y, 2),
    }


def prepare_other_speaker_source(speaker_cfg: dict, pdata: dict, out_dir: Path, fps: int = 30) -> Path | None:
    """Готовит исходное видео спикера для версии other (склейка основного и other-CTA видео при наличии)."""
    main_raw = speaker_cfg.get("main_path")
    if not main_raw:
        return None
    main_src = Path(main_raw)
    if not main_src.is_file():
        return None
    other_raw = speaker_cfg.get("other_path")
    if pdata.get("disable_outro") or not other_raw or not Path(other_raw).is_file():
        return main_src
    other_src = Path(other_raw)
    t_cut = None if pdata.get("append_outro") else float(pdata.get("t_cut") or 0.0)
    combined_other = out_dir / "speaker_combined_other.mp4"
    sig_file = out_dir / ".speaker_other.sig"
    mst = main_src.stat()
    ost = other_src.stat()
    sig = f"{mst.st_size}:{mst.st_mtime_ns}:{ost.st_size}:{ost.st_mtime_ns}:{t_cut}:{fps}"
    if combined_other.is_file() and combined_other.stat().st_size > 1024 and sig_file.is_file():
        try:
            if sig_file.read_text(encoding="utf-8").strip() == sig:
                return combined_other
        except OSError:
            pass
    out_dir.mkdir(parents=True, exist_ok=True)
    concat_speaker_videos(main_src, other_src, combined_other, t_cut=t_cut, fps=fps)
    sig_file.write_text(sig, encoding="utf-8")
    return combined_other


def ingest_speaker_videos_for_reel(
    build: Path,
    assets_dir: Path | None,
    main_path: Path,
    *,
    ig_path: Path | None = None,
    other_path: Path | None = None,
    zoom: float = 1.0,
    pos_x: float = 50.0,
    pos_y: float = 22.0,
    fps: int = 30,
) -> dict:
    """Импортирует реальное видео спикера (и опциональные видео CTA), извлекая аудио и метаданные кадрирования."""
    from platform_cta import get_wav_duration

    target_videos_dir = (assets_dir / "videos") if assets_dir else (build / "videos")
    target_videos_dir.mkdir(parents=True, exist_ok=True)
    speaker_main = target_videos_dir / "speaker_main.mp4"
    voice_dest = build / "voice.wav"
    ig_start_sec = None

    with tempfile.TemporaryDirectory(dir=target_videos_dir) as tmp:
        tmp_dir = Path(tmp)
        main_mp4 = tmp_dir / "main_norm.mp4"
        main_wav = tmp_dir / "main_norm.wav"
        main_info = import_speaker_video(main_path, main_mp4, main_wav, fps=fps)

        if ig_path is not None:
            ig_mp4 = tmp_dir / "ig_norm.mp4"
            ig_wav = build / "voice_cta_instagram.wav"
            import_speaker_video(ig_path, ig_mp4, ig_wav, fps=fps)
            ig_start_sec = round(get_wav_duration(main_wav), 4)
            v_info = concat_speaker_videos(main_mp4, ig_mp4, speaker_main, fps=fps)
            res = subprocess.run(
                [
                    FFMPEG_BIN, "-nostdin", "-v", "error", "-y",
                    "-i", str(main_wav), "-i", str(ig_wav),
                    "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[out]",
                    "-map", "[out]", "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le",
                    str(voice_dest),
                ],
                capture_output=True,
                text=True,
            )
            if res.returncode or not voice_dest.is_file() or voice_dest.stat().st_size < 1000:
                raise ValueError("Не удалось склеить звук основного видео и Instagram CTA")
            if assets_dir and assets_dir != build:
                shutil.copy2(ig_wav, assets_dir / "voice_cta_instagram.wav")
        else:
            main_mp4.replace(speaker_main)
            main_wav.replace(voice_dest)
            v_info = main_info

    if assets_dir and assets_dir != build and voice_dest.is_file():
        shutil.copy2(voice_dest, assets_dir / "voice.wav")

    other_file_name = ""
    if other_path is not None:
        other_mp4 = target_videos_dir / "speaker_cta_other.mp4"
        other_wav = build / "voice_cta_other.wav"
        import_speaker_video(other_path, other_mp4, other_wav, fps=fps)
        other_file_name = "speaker_cta_other.mp4"
        if assets_dir and assets_dir != build and other_wav.is_file():
            shutil.copy2(other_wav, assets_dir / "voice_cta_other.wav")

    z = round(max(1.0, min(3.0, float(zoom or 1.0))), 3)
    px = round(max(0.0, min(100.0, float(50.0 if pos_x is None else pos_x))), 2)
    py = round(max(0.0, min(100.0, float(22.0 if pos_y is None else pos_y))), 2)
    sv_meta = {
        "enabled": True,
        "main_file": "speaker_main.mp4",
        **({"other_file": other_file_name} if other_file_name else {}),
        "zoom": z,
        "pos_x": px,
        "pos_y": py,
        "src_width": int(v_info["width"]),
        "src_height": int(v_info["height"]),
        "duration": round(float(v_info["duration"]), 4),
    }
    return {
        "speaker_video": sv_meta,
        "ig_start_sec": ig_start_sec,
        "has_ig_cta": bool(ig_path),
        "has_other_cta": bool(other_path),
    }
