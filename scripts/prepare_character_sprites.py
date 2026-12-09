#!/usr/bin/env python3
"""prepare_character_sprites.py - Пре-рендер 36 спрайтов рта (4 позы x 9 уровней), поддержка гардероба (outfits) и расчет mouth_envelope.json."""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "character-lipsync" / "scripts"))
from mouth import open_mouth
from lipsync import load_audio, mouth_envelope

DEFAULT_CFG = ROOT_DIR / "char_config.json"
SPRITES_DIR = ROOT_DIR / "library" / "char" / "sprites"
OUTFITS_DIR = ROOT_DIR / "char" / "outfits"


def build_sprites(cfg_path: Path, out_dir: Path, force: bool = False, outfit_dir: Path | None = None) -> dict:
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))
    out_dir.mkdir(parents=True, exist_ok=True)
    poses = cfg.get("poses", {})
    levels = int(cfg.get("levels", 9))
    ratio = float(cfg.get("hmax_ratio", 0.186))
    base_scale = float(cfg.get("character", {}).get("scale", 0.46))

    meta = {"levels": levels, "base_scale": base_scale, "poses": {}}

    for pid, pcfg in poses.items():
        if outfit_dir and (outfit_dir / f"pose{pid}.png").is_file():
            img_path = outfit_dir / f"pose{pid}.png"
        else:
            img_rel = pcfg["image"]
            img_path = (ROOT_DIR / img_rel.lstrip("./")) if not Path(img_rel).is_absolute() else Path(img_rel)
            if not img_path.is_file():
                img_path = ROOT_DIR / "char" / Path(img_rel).name
        if not img_path.is_file():
            print(f"[WARN] Изображение позы {pid} не найдено: {img_path}")
            continue

        src = np.array(Image.open(img_path).convert("RGBA"))
        (x0, y0), (x1, y1) = pcfg["lips"]
        crv = pcfg.get("curve")
        pose_scale = float(pcfg.get("scale", 1.0)) * base_scale

        target_w = max(1, int(round(src.shape[1] * pose_scale)))
        target_h = max(1, int(round(src.shape[0] * pose_scale)))
        meta["poses"][pid] = {"width": target_w, "height": target_h, "scale": pose_scale}

        for lvl in range(levels):
            out_file = out_dir / f"pose{pid}_mouth_{lvl}.png"
            if out_file.is_file() and not force:
                continue
            h = (x1 - x0) * ratio * lvl / max(1, levels - 1)
            im = Image.fromarray(open_mouth(src, ((x0, y0), (x1, y1)), h, curve=crv))
            im = im.resize((target_w, target_h), Image.Resampling.LANCZOS)
            im.save(out_file, "PNG", optimize=True)

    (out_dir / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")
    label = f" ({outfit_dir.name})" if outfit_dir else ""
    print(f"[OK] Подготовлено спрайтов персонажа{label}: {len(meta['poses']) * levels} PNG -> {out_dir}")
    return meta


def list_outfits() -> list[dict]:
    if not OUTFITS_DIR.is_dir():
        return []
    res = []
    for d in sorted(OUTFITS_DIR.iterdir()):
        if d.is_dir() and not d.name.startswith("."):
            has_poses = all((d / f"pose{i}.png").is_file() for i in range(1, 5))
            sprites_count = len(list((d / "sprites").glob("pose*_mouth_*.png"))) if (d / "sprites").is_dir() else 0
            res.append({
                "name": d.name,
                "path": str(d),
                "ready": has_poses,
                "sprites_count": sprites_count,
            })
    return res


def build_all_outfits(cfg_path: Path = DEFAULT_CFG, force: bool = False):
    outfits = list_outfits()
    if not outfits:
        print("[INFO] Папка char/outfits/ пуста или не найдена.")
        return
    for o in outfits:
        if o["ready"]:
            outfit_path = Path(o["path"])
            out_d = outfit_path / "sprites"
            c_p = (outfit_path / "char_config.json") if (outfit_path / "char_config.json").is_file() else cfg_path
            build_sprites(c_p, out_d, force=force, outfit_dir=outfit_path)
        else:
            print(f"[SKIP] Аутфит '{o['name']}': требуются файлы pose1.png ... pose4.png")


def viseme_track(words, values, fps):
    """Approximate Russian visemes within recognized word timings, gated by speech energy."""
    shapes = [""] * len(values)
    for word in words:
        letters = re.findall(r"[а-яё]", word["w"].lower())
        if not letters:
            continue
        start = max(0, round(word["s"] * fps))
        end = min(len(values), round(word["e"] * fps))
        for frame in range(start, end):
            letter = letters[(frame - start) * len(letters) // (end - start)]
            energy = values[frame]
            if energy < .09 or letter in "мбп":
                shapes[frame] = "mouth_0"
                continue
            shape = ("rounded" if letter in "оуёю" else "wide" if letter in "иыеэя"
                     else "teeth" if letter in "фвсзц" else "")
            if shape:
                shapes[frame] = f"viseme_{shape}_{max(1, min(3, round(energy * 3)))}"
    return shapes


def build_envelope(wav_path: Path, cfg_path: Path, out_json: Path, fps: int = 30, words=None) -> list[float]:
    cfg = json.loads(cfg_path.read_text(encoding="utf-8")) if cfg_path.is_file() else {}
    y, sr = load_audio(str(wav_path))
    env = mouth_envelope(y, sr, fps, float(cfg.get("threshold", 0.12)), float(cfg.get("gate_db", -40.0)))
    values = [round(float(v), 3) for v in env]
    payload = {"fps": fps, "frames": len(values), "mouth": values}
    if words:
        payload["shapes"] = viseme_track(words, values, fps)
    out_json.parent.mkdir(parents=True, exist_ok=True)
    out_json.write_text(json.dumps(payload), encoding="utf-8")
    print(f"[OK] Огибающая губ рассчитана ({len(values)} кадров): {out_json}")
    return values


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Prepare fast lipsync sprites, wardrobe outfits, and mouth envelope")
    parser.add_argument("--config", default=str(DEFAULT_CFG), help="Path to char_config.json")
    parser.add_argument("--sprites-dir", default=str(SPRITES_DIR), help="Output directory for sprites")
    parser.add_argument("--force", action="store_true", help="Regenerate existing sprites")
    parser.add_argument("--audio", default="", help="Optional voice.wav to compute mouth_envelope.json")
    parser.add_argument("--envelope-out", default="mouth_envelope.json", help="Output path for mouth_envelope.json")
    parser.add_argument("--fps", type=int, default=30)
    parser.add_argument("--outfit", default="", help="Generate sprites for a specific outfit inside char/outfits/<outfit>")
    parser.add_argument("--all-outfits", action="store_true", help="Generate sprites for all ready outfits in char/outfits/")
    parser.add_argument("--list-outfits", action="store_true", help="List all outfits and their status")
    args = parser.parse_args()

    cfg_p = Path(args.config)

    if args.list_outfits:
        outfits = list_outfits()
        print("=== ГАРДЕРОБ ПЕРСОНАЖА (char/outfits/) ===")
        for o in outfits:
            status = f"ГОТОВ ({o['sprites_count']} спрайтов)" if o["ready"] and o["sprites_count"] >= 36 else ("ЖДЕТ ПОЗЫ pose1..4.png" if not o["ready"] else "ТРЕБУЕТСЯ ГЕНЕРАЦИЯ СПРАЙТОВ")
            print(f"  * {o['name']:15} [{status}] -> {o['path']}")
        sys.exit(0)

    if args.all_outfits:
        build_all_outfits(cfg_p, force=args.force)
        sys.exit(0)

    if args.outfit:
        target_d = OUTFITS_DIR / args.outfit
        if not target_d.is_dir():
            print(f"[ERR] Папка аутфита не найдена: {target_d}")
            sys.exit(1)
        c_p = (target_d / "char_config.json") if (target_d / "char_config.json").is_file() else cfg_p
        build_sprites(c_p, target_d / "sprites", force=args.force, outfit_dir=target_d)
        sys.exit(0)

    build_sprites(cfg_p, Path(args.sprites_dir), force=args.force)
    if args.audio:
        build_envelope(Path(args.audio), cfg_p, Path(args.envelope_out), fps=args.fps)
