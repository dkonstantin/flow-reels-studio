#!/usr/bin/env python3
"""generate_storyboard.py - Generate high-precision contact sheet and per-scene review sheet.

Usage:
    python3 generate_storyboard.py <video.mp4> <out_sheet.jpg> [--interval 1.0] [--cols 8] [--tile-w 360] [--plan path/to/scene-plan.json]

Features:
- Standard Storyboard: Extracts 1 frame every <interval> seconds (default: 1.0s = every 30 frames at 30fps) for user feedback.
- Scene Review Sheet: Generates high-resolution per-scene keyframe sheet (540x960 px tiles in 3 cols)
  at peak visual density (all cards on stage + subtitles visible) specifically designed for multimodal LLM visual inspection.
"""

from __future__ import annotations

import argparse
import glob
import json
import math
import os
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont


def find_ffmpeg() -> str:
    path = shutil.which("ffmpeg")
    if path:
        return path
    for cand in ("/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg", "/usr/bin/ffmpeg"):
        if os.path.exists(cand):
            return cand
    return "ffmpeg"


def find_ffprobe() -> str:
    path = shutil.which("ffprobe")
    if path:
        return path
    for cand in ("/opt/homebrew/bin/ffprobe", "/usr/local/bin/ffprobe", "/usr/bin/ffprobe"):
        if os.path.exists(cand):
            return cand
    return "ffprobe"


def load_fonts(scale: float = 1.5):
    menlo_path = "/System/Library/Fonts/Menlo.ttc"
    title_sz = max(18, int(round(20 * scale)))
    sub_sz = max(13, int(round(14 * scale)))
    badge_sz = max(12, int(round(12 * scale)))
    if os.path.exists(menlo_path):
        try:
            font_title = ImageFont.truetype(menlo_path, title_sz)
            font_sub = ImageFont.truetype(menlo_path, sub_sz)
            font_badge = ImageFont.truetype(menlo_path, badge_sz)
            return font_title, font_sub, font_badge
        except Exception:
            pass
    f = ImageFont.load_default()
    return f, f, f


def get_video_info(video_path: str):
    ffprobe_bin = find_ffprobe()
    cmd = [
        ffprobe_bin,
        "-v", "error",
        "-select_streams", "v:0",
        "-show_entries", "stream=width,height,r_frame_rate,duration,nb_frames",
        "-of", "csv=p=0",
        video_path
    ]
    try:
        out = subprocess.check_output(cmd, text=True).strip()
        parts = out.split(",")
        w, h = int(parts[0]), int(parts[1])
        r_parts = parts[2].split("/")
        fps = float(r_parts[0]) / float(r_parts[1]) if len(r_parts) == 2 else float(r_parts[0])
        dur = float(parts[3]) if len(parts) > 3 and parts[3] != "N/A" else 0.0
        return w, h, fps, dur
    except Exception:
        return 1080, 1920, 30.0, 0.0


def make_storyboard(video_path: str, out_path: str, interval: float = 1.0, cols: int = 8, tile_w: int = 360):
    if not os.path.exists(video_path):
        print(f"Error: video not found at {video_path}")
        sys.exit(1)

    ffmpeg_bin = find_ffmpeg()
    orig_w, orig_h, fps, dur = get_video_info(video_path)
    tile_h = int(tile_w * (orig_h / orig_w))
    scale = tile_w / 240.0
    font_title, font_sub, font_badge = load_fonts(scale)

    with tempfile.TemporaryDirectory() as tmpdir:
        print(f"[Storyboard] Extracting frames every {interval}s from {video_path}...")
        extract_cmd = [
            ffmpeg_bin,
            "-y", "-v", "error",
            "-i", video_path,
            "-vf", f"fps=1/{interval},scale={tile_w}:{tile_h}:flags=lanczos",
            os.path.join(tmpdir, "frame_%05d.png")
        ]
        subprocess.check_call(extract_cmd)

        frame_files = sorted(glob.glob(os.path.join(tmpdir, "frame_*.png")))
        total_frames = len(frame_files)
        if total_frames == 0:
            print("Error: No frames extracted!")
            sys.exit(1)

        print(f"[Storyboard] Extracted {total_frames} frames. Building contact sheet...")

        rows = math.ceil(total_frames / cols)
        pad = max(12, int(round(14 * scale)))
        header_h = max(84, int(round(82 * scale)))
        board_w = cols * tile_w + (cols + 1) * pad
        board_h = rows * tile_h + (rows + 1) * pad + header_h

        board = Image.new("RGB", (board_w, board_h), (18, 18, 22))
        draw = ImageDraw.Draw(board)

        # Header banner
        proj_name = os.path.basename(video_path)
        title_text = f"FLOW REELS STORYBOARD  |  {proj_name}  |  Всего кадров: {total_frames} (шаг {interval}s)"
        sub_text = "Назови номер кадра (например: 'В кадре f: 240 заменить текст...') для мгновенной точечной правки"
        draw.text((pad + 6, int(round(16 * scale))), title_text, fill=(255, 230, 0), font=font_title)
        draw.text((pad + 6, int(round(48 * scale))), sub_text, fill=(180, 185, 200), font=font_sub)

        for idx, fpath in enumerate(frame_files):
            r = idx // cols
            c = idx % cols
            x = pad + c * (tile_w + pad)
            y = header_h + pad + r * (tile_h + pad)

            with Image.open(fpath) as im:
                board.paste(im, (x, y))

            # Tile border
            draw.rectangle([x, y, x + tile_w - 1, y + tile_h - 1], outline=(50, 50, 60), width=1)

            # Metadata badge
            sec = idx * interval
            f_num = int(round(sec * fps))
            badge_text = f"#{idx + 1:02d} | f: {f_num} | {sec:.1f}s"

            bx, by = x + int(round(8 * scale)), y + int(round(8 * scale))
            pad_x = max(6, int(round(7 * scale)))
            pad_y = max(4, int(round(4 * scale)))
            tb = draw.textbbox((0, 0), badge_text, font=font_badge)
            bw = (tb[2] - tb[0]) + pad_x * 2
            bh = (tb[3] - tb[1]) + pad_y * 2
            draw.rectangle([bx, by, bx + bw, by + bh], fill=(12, 12, 16), outline=(255, 56, 32), width=1)
            draw.text((bx + pad_x - tb[0], by + pad_y - tb[1]), badge_text, fill=(255, 255, 255), font=font_badge)

        os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
        save_kwargs = {"quality": 95, "subsampling": 0, "optimize": True} if str(out_path).lower().endswith((".jpg", ".jpeg")) else {}
        board.save(out_path, **save_kwargs)
        print(f"[Storyboard] Saved storyboard: {out_path} ({board_w}x{board_h})")


def find_plan_file(video_path: str, user_plan: str | None = None) -> Path | None:
    if user_plan and os.path.isfile(user_plan):
        return Path(user_plan)
    vpath = Path(video_path).resolve()
    candidates = [
        vpath.parent / "scene-plan.json",
        vpath.parent / "assets" / "scene-plan.json",
        vpath.parent / "build" / "scene-plan.json",
        vpath.parent.parent / "assets" / "scene-plan.json",
    ]
    for c in candidates:
        if c.is_file():
            return c
    return None


def make_scene_review_sheet(
    video_path: str,
    out_path: str,
    plan_path: str | None = None,
    tile_w: int = 540,
    cols: int = 3,
):
    """Generate high-resolution per-scene keyframe sheet specifically for LLM vision inspection."""
    if not os.path.exists(video_path):
        print(f"Error: video not found at {video_path}")
        return

    ffmpeg_bin = find_ffmpeg()
    orig_w, orig_h, fps, dur = get_video_info(video_path)
    tile_h = int(tile_w * (orig_h / orig_w))
    scale = tile_w / 360.0
    font_title, font_sub, font_badge = load_fonts(scale)

    plan_file = find_plan_file(video_path, plan_path)
    key_targets = []

    if plan_file and plan_file.is_file():
        try:
            plan_data = json.loads(plan_file.read_text(encoding="utf-8"))
            screens = plan_data.get("screens", [])
            for si, sc in enumerate(screens):
                s_start = int(sc.get("start", 0))
                s_end = int(sc.get("end", s_start + 90))
                s_dur = max(10, s_end - s_start)
                label = str(sc.get("label") or f"Экран {si + 1}").strip()
                layout = str(sc.get("layout") or "")

                is_outro = bool(sc.get("cta_platform_outro") or sc.get("id") == "cta" or sc.get("scene") == "Outro")
                cards = sc.get("cards", [])
                max_card_at = max([int(c.get("at", 0)) for c in cards] or [0])

                if is_outro:
                    # In CTA outro, pick frame when subtitles and input card are both fully present
                    target_f = s_start + min(s_dur - 8, max(24, int(s_dur * 0.42)))
                else:
                    # Pick frame after all cards appeared and subtitles are visible
                    target_f = s_start + min(s_dur - 6, max(max_card_at + 16, int(s_dur * 0.52)))

                target_sec = max(0.0, min(dur - 0.1, target_f / fps))
                badge_title = f"#{si + 1:02d} · {label} ({layout or 'scene'})"
                key_targets.append({
                    "sec": target_sec,
                    "frame": target_f,
                    "title": badge_title,
                })
            if screens:
                last_end_f = max(int(sc.get("end", 0)) for sc in screens)
                last_end_sec = last_end_f / fps
                has_outro_sc = any(sc.get("cta_platform_outro") or sc.get("id") == "cta" or sc.get("scene") == "Outro" for sc in screens)
                if not has_outro_sc and dur - last_end_sec >= 1.2:
                    outro_dur = dur - last_end_sec
                    outro_target_sec = min(dur - 0.1, last_end_sec + min(outro_dur - 0.25, max(0.8, outro_dur * 0.42)))
                    key_targets.append({
                        "sec": outro_target_sec,
                        "frame": int(round(outro_target_sec * fps)),
                        "title": f"#{len(screens) + 1:02d} · Финал CTA (outro)",
                    })
        except Exception as e:
            print(f"[Review] Failed to parse scene-plan.json ({e}), falling back to automatic interval.")

    if not key_targets:
        n_scenes = min(9, max(4, int(dur / 4.0)))
        step = dur / max(1, n_scenes)
        for i in range(n_scenes):
            sec = min(dur - 0.2, (i + 0.5) * step)
            f_num = int(round(sec * fps))
            key_targets.append({
                "sec": sec,
                "frame": f_num,
                "title": f"#{i + 1:02d} · Экран {i + 1}",
            })

    total_tiles = len(key_targets)
    if total_tiles == 0:
        return

    # Adjust cols if very few screens
    actual_cols = min(cols, total_tiles)
    if actual_cols <= 0:
        actual_cols = 1
    rows = math.ceil(total_tiles / actual_cols)

    pad = max(16, int(round(18 * scale)))
    header_h = max(90, int(round(96 * scale)))
    board_w = actual_cols * tile_w + (actual_cols + 1) * pad
    board_h = rows * tile_h + (rows + 1) * pad + header_h

    board = Image.new("RGB", (board_w, board_h), (14, 14, 18))
    draw = ImageDraw.Draw(board)

    proj_name = os.path.basename(video_path)
    header_title = f"FLOW REELS · ПОСЦЕННАЯ РАСКАДРОВКА ВЫСОКОЙ ЧЕТКОСТИ ({proj_name})"
    header_sub = "Крупный масштаб для проверки субтитров, наложений, аватара и плашек агентом"
    draw.text((pad + 6, int(round(18 * scale))), header_title, fill=(255, 230, 0), font=font_title)
    draw.text((pad + 6, int(round(52 * scale))), header_sub, fill=(190, 195, 210), font=font_sub)

    print(f"[Review] Extracting {total_tiles} high-res keyframes for scene review sheet...")

    with tempfile.TemporaryDirectory() as tmpdir:
        for idx, tgt in enumerate(key_targets):
            t_sec = tgt["sec"]
            frame_png = os.path.join(tmpdir, f"key_{idx:03d}.png")
            cmd = [
                ffmpeg_bin,
                "-y", "-v", "error",
                "-ss", f"{t_sec:.3f}",
                "-i", video_path,
                "-vframes", "1",
                "-vf", f"scale={tile_w}:{tile_h}:flags=lanczos",
                frame_png
            ]
            try:
                subprocess.check_call(cmd)
            except Exception as ex:
                print(f"[WARN] Failed to extract keyframe at {t_sec:.2f}s: {ex}")
                continue

            if not os.path.exists(frame_png):
                continue

            r = idx // actual_cols
            c = idx % actual_cols
            x = pad + c * (tile_w + pad)
            y = header_h + pad + r * (tile_h + pad)

            with Image.open(frame_png) as im:
                board.paste(im, (x, y))

            # Tile border
            draw.rectangle([x, y, x + tile_w - 1, y + tile_h - 1], outline=(55, 55, 70), width=2)

            # Metadata badge
            badge_text = f"{tgt['title']}  |  f: {tgt['frame']}  |  {t_sec:.1f}s"
            bx, by = x + int(round(10 * scale)), y + int(round(10 * scale))
            pad_x = max(8, int(round(9 * scale)))
            pad_y = max(5, int(round(6 * scale)))
            tb = draw.textbbox((0, 0), badge_text, font=font_badge)
            bw = (tb[2] - tb[0]) + pad_x * 2
            bh = (tb[3] - tb[1]) + pad_y * 2
            draw.rectangle([bx, by, bx + bw, by + bh], fill=(12, 12, 16), outline=(255, 230, 0), width=1)
            draw.text((bx + pad_x - tb[0], by + pad_y - tb[1]), badge_text, fill=(255, 255, 255), font=font_badge)

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    save_kwargs = {"quality": 95, "subsampling": 0, "optimize": True} if str(out_path).lower().endswith((".jpg", ".jpeg")) else {}
    board.save(out_path, **save_kwargs)
    print(f"[Review] Saved high-res scene review sheet: {out_path} ({board_w}x{board_h})")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Generate storyboard and high-res scene review sheet")
    parser.add_argument("video", help="Path to input video MP4")
    parser.add_argument("out", help="Path to output storyboard JPG")
    parser.add_argument("--interval", type=float, default=1.0, help="Interval in seconds (default 1.0s)")
    parser.add_argument("--cols", type=int, default=8, help="Number of columns (default 8)")
    parser.add_argument("--tile-w", type=int, default=360, help="Tile width in px (default 360)")
    parser.add_argument("--plan", type=str, default=None, help="Path to scene-plan.json for scene keyframes")
    parser.add_argument("--review-only", action="store_true", help="Generate only scene review sheet")
    parser.add_argument("--no-review", action="store_true", help="Do not generate scene review sheet")
    args = parser.parse_args()

    out_p = Path(args.out)
    review_name = "scene_review" if out_p.stem == "contact_sheet" else out_p.stem.removesuffix("_contact_sheet") + "_scene_review"
    review_out = out_p.with_name(review_name + ".jpg")

    if args.review_only:
        make_scene_review_sheet(args.video, str(review_out), plan_path=args.plan)
    else:
        make_storyboard(args.video, args.out, interval=args.interval, cols=args.cols, tile_w=args.tile_w)
        if not args.no_review:
            make_scene_review_sheet(args.video, str(review_out), plan_path=args.plan)
