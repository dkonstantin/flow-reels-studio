#!/usr/bin/env python3
"""Shared dated export and release asset layout for flow-reels."""

from __future__ import annotations

import argparse
import sys
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

ROOT_DIR = Path(__file__).resolve().parents[1]
EXPORTS_DIR = ROOT_DIR / "exports"
REELS_DIR = ROOT_DIR / "reels"
TIMEZONE = ZoneInfo("Asia/Irkutsk")
MONTHS = (
    "Январь", "Февраль", "Март", "Апрель", "Май", "Июнь",
    "Июль", "Август", "Сентябрь", "Октябрь", "Ноябрь", "Декабрь",
)


def dated_export_dir(slug: str, date: datetime) -> Path:
    month = f"{date.month:02d} {MONTHS[date.month - 1]}"
    return EXPORTS_DIR / str(date.year) / month / date.strftime("%Y-%m-%d") / slug


def find_existing_export_dir(slug: str) -> Path | None:
    if not EXPORTS_DIR.exists():
        return None
    for day_dir in sorted(EXPORTS_DIR.glob("[0-9][0-9][0-9][0-9]/[0-9][0-9] */????-??-??")):
        candidate = day_dir / slug
        if candidate.is_dir():
            return candidate
    return None


def export_dir(slug: str, *, date_str: str | None = None, create: bool = False) -> Path:
    clean_slug = Path(slug).name
    existing = find_existing_export_dir(clean_slug)
    if existing is not None:
        return existing

    if not create:
        return EXPORTS_DIR

    if date_str:
        dt = datetime.strptime(date_str[:10], "%Y-%m-%d")
    else:
        dt = datetime.now(TIMEZONE)

    target = dated_export_dir(clean_slug, dt)
    target.mkdir(parents=True, exist_ok=True)
    return target


def ensure_release_layout(slug: str, *, date_str: str | None = None) -> dict[str, Path]:
    """Creates clean release folder structure: exports/<Y>/<M>/<D>/<slug>/assets/{gifs,audio,previews,build}."""
    rel_dir = export_dir(slug, date_str=date_str, create=True)
    assets_dir = rel_dir / "assets"
    gifs_dir = assets_dir / "gifs"
    audio_dir = assets_dir / "audio"
    previews_dir = assets_dir / "previews"
    build_dir = assets_dir / "build"

    for d in (assets_dir, gifs_dir, audio_dir, previews_dir, build_dir):
        d.mkdir(parents=True, exist_ok=True)

    return {
        "release": rel_dir,
        "assets": assets_dir,
        "gifs": gifs_dir,
        "audio": audio_dir,
        "previews": previews_dir,
        "build": build_dir,
    }


def resolve_build_dir(slug: str) -> Path | None:
    """Finds the build directory for a reel (via exports/.../assets/build or legacy reels/<slug>)."""
    clean_slug = Path(slug).name
    exp = find_existing_export_dir(clean_slug)
    if exp is not None:
        b = exp / "assets" / "build"
        if b.is_dir():
            return b
    legacy = REELS_DIR / clean_slug
    if legacy.exists():
        return legacy.resolve() if legacy.is_symlink() else legacy
    return None


def resolve_assets_dir(slug: str) -> Path | None:
    clean_slug = Path(slug).name
    exp = find_existing_export_dir(clean_slug)
    if exp is not None and (exp / "assets").is_dir():
        return exp / "assets"
    legacy = REELS_DIR / clean_slug
    if legacy.exists():
        return legacy.resolve() if legacy.is_symlink() else legacy
    return None


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Resolve dated export paths for a reel")
    parser.add_argument("slug", help="Project slug")
    parser.add_argument("--date", default=None, help="Override date YYYY-MM-DD (e.g. from Notion)")
    parser.add_argument("--assets", action="store_true", help="Print assets/ directory")
    parser.add_argument("--build", action="store_true", help="Print assets/build/ directory")
    parser.add_argument("--no-create", action="store_true", help="Do not create directories")
    args = parser.parse_args()

    create = not args.no_create
    if args.assets or args.build:
        if create:
            layout = ensure_release_layout(args.slug, date_str=args.date)
            print(layout["build"] if args.build else layout["assets"])
        else:
            p = resolve_build_dir(args.slug) if args.build else resolve_assets_dir(args.slug)
            if p:
                print(p)
            else:
                sys.exit(1)
    else:
        print(export_dir(args.slug, date_str=args.date, create=create))
