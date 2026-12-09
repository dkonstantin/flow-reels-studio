#!/usr/bin/env python3
"""core_integrity.py - Проверка целостности неизменяемого ядра шаблонов и валидаторов."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import shutil
import stat
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
MANIFEST_NAME = "core_manifest.json"

CORE_FILES = [
    "assets/template/index.html",
    "assets/template/render.mjs",
    "assets/template/render_and_mux.sh",
    "assets/template/mux.sh",
    "assets/template/src/engine.js",
    "assets/template/src/theme.js",
    "assets/template/src/style.css",
    "assets/template/src/components.js",
    "assets/template/src/components_ru.js",
    "assets/template/src/plan_runner.js",
    "assets/template/src/scenes_a.js",
    "assets/template/src/scenes_b.js",
    "assets/templates/explainer-rail/scripts/run.sh",
    "assets/templates/explainer-rail/scripts/render_segments.mjs",
    "assets/templates/explainer-rail/src/index.ts",
    "assets/templates/explainer-rail/src/Reel.tsx",
    "assets/templates/explainer-rail/src/Root.tsx",
    "assets/templates/explainer-rail/src/lib.tsx",
    "assets/templates/explainer-rail/src/theme.ts",
    "assets/templates/explainer-rail/src/components/Avatar.tsx",
    "assets/templates/explainer-rail/src/components/Background.tsx",
    "assets/templates/explainer-rail/src/components/Captions.tsx",
    "assets/templates/explainer-rail/src/components/Card.tsx",
    "assets/templates/explainer-rail/src/components/Rail.tsx",
    "assets/templates/explainer-rail/src/components/Watermark.tsx",
    "assets/templates/explainer-rail/src/scenes/DynamicRailScene.tsx",
    "assets/templates/explainer-rail/src/scenes/Hook.tsx",
    "assets/templates/explainer-rail/src/scenes/Outro.tsx",
    "assets/templates/explainer-rail/src/scenes/RailScenes.tsx",
    "assets/templates/explainer-rail/src/scenes/Recap.tsx",
    "scripts/qa_audit.mjs",
    "scripts/scene_planner.py",
    "scripts/prepare_tactile_build.py",
    "scripts/prepare_explainer_build.py",
    "scripts/render_cache.py",
    "scripts/reels.py",
    "scripts/core_integrity.py",
]


def _sha256(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def copy_writable(src: Path, dst: Path) -> None:
    """Копирует файл ядра в папку билда и гарантирует право записи для будущих пересборок."""
    dst.parent.mkdir(parents=True, exist_ok=True)
    if dst.is_symlink():
        dst.unlink()
    elif dst.exists():
        try:
            mode = dst.stat().st_mode
            if not (mode & stat.S_IWUSR):
                dst.chmod(mode | stat.S_IWUSR)
        except OSError:
            dst.unlink(missing_ok=True)
    shutil.copy2(src, dst)
    try:
        dst.chmod(dst.stat().st_mode | stat.S_IWUSR)
    except OSError:
        pass


def build_manifest(root_dir: Path = ROOT_DIR) -> dict:
    entries: dict[str, str] = {}
    for rel in CORE_FILES:
        target = root_dir / rel
        if target.is_file():
            entries[rel] = _sha256(target)
    return {"version": "1.0.0", "files": entries}


def update_manifest(root_dir: Path = ROOT_DIR) -> Path:
    manifest_path = root_dir / MANIFEST_NAME
    if manifest_path.exists():
        try:
            mode = manifest_path.stat().st_mode
            if not (mode & stat.S_IWUSR):
                manifest_path.chmod(mode | stat.S_IWUSR)
        except OSError:
            pass
    data = build_manifest(root_dir)
    manifest_path.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"[OK] Обновлён манифест целостности ядра ({len(data['files'])} файлов): {manifest_path}")
    return manifest_path


def verify_core(root_dir: Path = ROOT_DIR, *, quiet: bool = False) -> bool:
    if os.environ.get("FLOW_ALLOW_ENGINE_EDIT") == "1":
        if not quiet:
            print("[WARN] Проверка целостности ядра пропущена (FLOW_ALLOW_ENGINE_EDIT=1).")
        return True

    manifest_path = root_dir / MANIFEST_NAME
    if not manifest_path.is_file():
        print(f"[SECURITY] Не найден файл контроля ядра {manifest_path}.", file=sys.stderr)
        return False

    try:
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    except Exception as exc:
        print(f"[SECURITY] Повреждён файл контроля ядра {manifest_path}: {exc}", file=sys.stderr)
        return False

    files = manifest.get("files") or {}
    changed: list[str] = []
    missing: list[str] = []
    for rel, expected in files.items():
        target = root_dir / rel
        if not target.is_file():
            missing.append(rel)
        elif _sha256(target) != expected:
            changed.append(rel)

    if not changed and not missing:
        if not quiet:
            print(f"[OK] Целостность ядра шаблонов и валидатора подтверждена ({len(files)} файлов).")
        return True

    print("[SECURITY] Обнаружено несанкционированное изменение защищённых файлов ядра/валидатора!", file=sys.stderr)
    for rel in missing:
        print(f"  - отсутствует: {rel}", file=sys.stderr)
    for rel in changed:
        print(f"  - изменён: {rel}", file=sys.stderr)
    print(
        "При производстве роликов правка шаблонов и скриптов проверки запрещена.\n"
        "Откати эти файлы и вноси изменения только в scene-plan.json или design-system.json.\n"
        "Если движок обновлялся намеренно по прямой задаче разработчика — обнови манифест: "
        "python3 scripts/core_integrity.py --update",
        file=sys.stderr,
    )
    return False


def lock_permissions(root_dir: Path = ROOT_DIR) -> int:
    count = 0
    targets = [root_dir / rel for rel in CORE_FILES] + [root_dir / MANIFEST_NAME]
    for target in targets:
        if target.is_file() and not target.is_symlink():
            mode = target.stat().st_mode
            target.chmod(mode & ~(stat.S_IWUSR | stat.S_IWGRP | stat.S_IWOTH))
            count += 1
    print(f"[OK] Установлена защита от записи (read-only) на {count} файлов ядра.")
    return count


def main() -> int:
    parser = argparse.ArgumentParser(description="Verify or update core template & validator integrity manifest.")
    parser.add_argument("--update", action="store_true", help="Regenerate core_manifest.json from current files")
    parser.add_argument("--lock", action="store_true", help="Mark core files and manifest read-only")
    parser.add_argument("--root", default=str(ROOT_DIR), help="Target studio root directory")
    parser.add_argument("--quiet", action="store_true", help="Suppress OK output")
    args = parser.parse_args()

    root = Path(args.root).resolve()
    if args.update:
        update_manifest(root)
        if args.lock:
            lock_permissions(root)
        return 0
    if args.lock:
        lock_permissions(root)
        return 0
    return 0 if verify_core(root, quiet=args.quiet) else 1


if __name__ == "__main__":
    sys.exit(main())
