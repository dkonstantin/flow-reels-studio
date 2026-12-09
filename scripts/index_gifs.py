#!/usr/bin/env python3
"""index_gifs.py - Индексация переиспользуемой библиотеки GIF-стикеров и копирование в папку выпуска."""

from __future__ import annotations

import argparse
from contextlib import contextmanager
import fcntl
import json
import shutil
import sys
from pathlib import Path
from PIL import Image

ROOT_DIR = Path(__file__).resolve().parent.parent
LIBRARY_GIFS_DIR = ROOT_DIR / "library" / "gifs"
INDEX_PATH = LIBRARY_GIFS_DIR / "index.json"
INDEX_LOCK_PATH = LIBRARY_GIFS_DIR.resolve() / ".index.lock"


@contextmanager
def _index_lock():
    target_dir = LIBRARY_GIFS_DIR.resolve()
    target_dir.mkdir(parents=True, exist_ok=True)
    with open(INDEX_LOCK_PATH, "w", encoding="utf-8") as lf:
        fcntl.flock(lf.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(lf.fileno(), fcntl.LOCK_UN)


def detect_edge_bg_and_aspect(frame_path: Path) -> tuple[str | None, str, tuple[int, int]]:
    """Определяет цвет фона по краям (для бесшовной плашки) и аспект (wide/portrait/square)."""
    try:
        with Image.open(frame_path) as im:
            rgba = im.convert("RGBA")
            w, h = rgba.size
            # Отступаем чуть глубже (до 10px), чтобы не цеплять 1-2px серую кромку от ресайза GIF
            dx = min(10, max(2, w // 24))
            dy = min(10, max(2, h // 24))
            pts = [
                (dx, dy),
                (max(0, w - 1 - dx), dy),
                (dx, max(0, h - 1 - dy)),
                (max(0, w - 1 - dx), max(0, h - 1 - dy)),
                (w // 2, dy),
                (w // 2, max(0, h - 1 - dy)),
            ]
            samples = [rgba.getpixel(pt) for pt in pts]
            ratio = w / max(1, h)
            aspect = "wide" if ratio >= 1.32 else ("portrait" if ratio <= 0.85 else "square")
            # Если углы прозрачные — внешний белый вырезан (белая подложка)
            if all(p[3] < 40 for p in samples[:4]):
                return None, aspect, (w, h)
            opaque = [p[:3] for p in samples if p[3] >= 40] or [p[:3] for p in samples]
            # Берём самый светлый/типичный фоновый кластер, если углы близки к белому, чтобы не серить фон
            light = [c for c in opaque if min(c) >= 235]
            pool = light if len(light) >= 3 else opaque
            mr = sorted(c[0] for c in pool)[len(pool) // 2]
            mg = sorted(c[1] for c in pool)[len(pool) // 2]
            mb = sorted(c[2] for c in pool)[len(pool) // 2]
            return f"#{mr:02X}{mg:02X}{mb:02X}", aspect, (w, h)
    except Exception:
        return None, "square", (0, 0)


def _build_index_unlocked() -> dict:
    target_dir = LIBRARY_GIFS_DIR.resolve()
    target_dir.mkdir(parents=True, exist_ok=True)

    existing = {}
    if INDEX_PATH.is_file():
        try:
            old = json.loads(INDEX_PATH.read_text(encoding="utf-8"))
            existing = {item["name"]: item for item in old.get("items", []) if "name" in item}
        except Exception:
            existing = {}

    items = []
    for entry in sorted(target_dir.iterdir()):
        if not entry.is_dir() or entry.name.startswith("."):
            continue
        frames = sorted(entry.glob("f_*.png"), key=lambda p: int(p.stem.split("_")[1]) if "_" in p.stem and p.stem.split("_")[1].isdigit() else 0)
        if not frames:
            continue
        edge_bg, aspect, (w, h) = detect_edge_bg_and_aspect(frames[0])
        gif_file = target_dir / f"{entry.name}.gif"
        prev = existing.get(entry.name, {})
        items.append({
            "name": entry.name,
            "frames": len(frames),
            "size": [w, h],
            "aspect": aspect,
            "edge_bg": edge_bg,
            "has_gif": gif_file.is_file(),
            "text": prev.get("text", ""),
            "tags": prev.get("tags", entry.name.replace("-", "_").split("_")),
            "prompt": prev.get("prompt", ""),
        })

    payload = {"count": len(items), "items": items}
    INDEX_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[OK] Проиндексировано GIF-стикеров: {len(items)} -> {INDEX_PATH}")
    return payload


def build_index() -> dict:
    with _index_lock():
        return _build_index_unlocked()


def register_gif(name: str, text: str = "", tags: list[str] | None = None, prompt: str = "") -> None:
    with _index_lock():
        payload = _build_index_unlocked()
        for item in payload["items"]:
            if item["name"] == name:
                if text:
                    item["text"] = text
                if tags:
                    item["tags"] = sorted(set(item["tags"] + tags))
                if prompt:
                    item["prompt"] = prompt
        INDEX_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")


def copy_gif_to_project(name: str, project_gifs_dir: Path) -> bool:
    lib_dir = LIBRARY_GIFS_DIR.resolve()
    src_frames = lib_dir / name
    if not src_frames.is_dir():
        return False
    project_gifs_dir.mkdir(parents=True, exist_ok=True)
    dst_frames = project_gifs_dir / name
    if dst_frames.exists():
        shutil.rmtree(dst_frames)
    shutil.copytree(src_frames, dst_frames)
    src_gif = lib_dir / f"{name}.gif"
    if src_gif.is_file():
        shutil.copy2(src_gif, project_gifs_dir / f"{name}.gif")
    return True


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Index and manage reusable GIF library")
    parser.add_argument("--list", action="store_true", help="Print indexed GIFs")
    args = parser.parse_args()
    data = build_index()
    if args.list:
        for it in data["items"]:
            print(f"  - {it['name']} ({it['frames']} frames, {it['size'][0]}x{it['size'][1]}) tags={it['tags']}")
