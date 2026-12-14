#!/usr/bin/env python3
"""reels.py - Multi-reel manager and workspace organizer for Flow Reels.

Provides 100% clean directory management for 100+ reels:
- List all projects with visual status, durations, avatar state, and render artifacts
- Create new reels in reels/<slug> (tactile, explainer)
- Live preview studio with scrubbing
- Automated QA check & collision detection
- Clean temporary frame buffers across one or all reels to save tens of gigabytes
- Render, preview, and QA reels directly from repository root
"""

from __future__ import annotations

import argparse
from contextlib import nullcontext
import html
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

from core_integrity import copy_writable, verify_core
from export_paths import export_dir, find_existing_export_dir, resolve_assets_dir, resolve_build_dir
from platform_cta import (
    build_youtube_title,
    format_publish_date,
    format_publish_slot,
    normalize_platform_description,
    resolve_release_platforms,
    strip_emojis,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
REELS_DIR = ROOT_DIR / "reels"
SYSTEM_LINKS = {"assets", "char", "exports", "templates"}


def resolve_proj_dir(name: str) -> Path:
    slug = Path(name).name
    found = resolve_build_dir(slug)
    if found and found.exists():
        return found
    candidate = REELS_DIR / slug
    if candidate.exists():
        return candidate.resolve() if candidate.is_symlink() else candidate
    return candidate


def collect_all_projects() -> list[tuple[str, Path]]:
    seen = {}
    exports_root = ROOT_DIR / "exports"
    if exports_root.exists():
        for day_dir in sorted(exports_root.glob("[0-9][0-9][0-9][0-9]/[0-9][0-9] */????-??-??")):
            for item in sorted(day_dir.iterdir()):
                if item.is_dir() and not item.name.startswith("."):
                    build = item / "assets" / "build"
                    seen[item.name] = build if build.is_dir() else item
    if REELS_DIR.exists():
        for p in sorted(REELS_DIR.iterdir()):
            if p.name.startswith(".") or p.name in SYSTEM_LINKS:
                continue
            if p.name not in seen and p.is_dir():
                seen[p.name] = p.resolve() if p.is_symlink() else p
    return [(k, seen[k]) for k in sorted(seen)]


def get_python_bin():
    venv_py = ROOT_DIR / ".venv" / "bin" / "python3"
    if venv_py.exists():
        return str(venv_py)
    tmpl_py = ROOT_DIR / "assets" / "template" / ".venv" / "bin" / "python3"
    if tmpl_py.exists():
        return str(tmpl_py)
    return sys.executable


def get_dir_size_mb(path: Path) -> float:
    total = 0
    try:
        for entry in os.scandir(path):
            if entry.is_symlink():
                continue
            if entry.is_file():
                total += entry.stat().st_size
            elif entry.is_dir():
                total += sum(
                    f.stat().st_size
                    for f in Path(entry.path).rglob("*")
                    if not f.is_symlink() and f.is_file()
                )
    except Exception:
        pass
    return round(total / (1024 * 1024), 1)


def get_audio_info(voice_path: Path):
    if not voice_path.exists():
        return None
    try:
        with wave.open(str(voice_path), "rb") as w:
            frames = w.getnframes()
            rate = w.getframerate()
            duration = frames / float(rate)
            return duration
    except Exception:
        ffprobe = shutil.which("ffprobe") or "/opt/homebrew/bin/ffprobe"
        if os.path.exists(ffprobe):
            try:
                cmd = [
                    ffprobe,
                    "-v",
                    "error",
                    "-show_entries",
                    "format=duration",
                    "-of",
                    "default=noprint_wrappers=1:nokey=1",
                    str(voice_path),
                ]
                out = subprocess.check_output(cmd, text=True).strip()
                return float(out)
            except Exception:
                pass
    return None


def list_reels():
    projects = collect_all_projects()

    if not projects:
        print(f"\nВ системе пока нет роликов.")
        print(f"Создай первый ролик командой:")
        print(f"   ./reel new my-first-reel --format tactile\n")
        return

    print("\n" + "=" * 98)
    print(f"СПИСОК РОЛИКОВ В СИСТЕМЕ FLOW REELS ({len(projects)} проектов)")
    print("=" * 98)
    fmt_header = "{:<4} {:<24} {:<13} {:<10} {:<11} {:<18} {:<10}"
    print(
        fmt_header.format(
            "№", "ПРОЕКТ", "ФОРМАТ", "ГОЛОС", "АВАТАР", "ЭКСПОРТ (MP4)", "РАЗМЕР"
        )
    )
    print("-" * 98)

    for i, (name, p) in enumerate(projects, 1):

        # Detect format
        if (p / "src" / "scenes" / "RailScenes.tsx").exists() or (p / "remotion.config.ts").exists():
            format_name = "Explainer"
        elif (p / "grids").exists() or (p / "clips").exists():
            format_name = "Animation"
        elif (p / "blocks").exists() or (p / "dev.sh").exists():
            format_name = "GiveMotion"
        else:
            format_name = "Tactile"

        # Detect audio
        voice_wav = p / "voice.wav"
        if not voice_wav.exists():
            voice_wav = p / "public" / "voice.mp3"
        audio_dur = get_audio_info(voice_wav)
        if audio_dur:
            audio_str = f"{audio_dur:.1f}s"
        else:
            audio_str = "нет audio"

        # Detect character
        char_cfg = p / "char_config.json"
        char_status = "—"
        if char_cfg.exists():
            try:
                with open(char_cfg) as f:
                    data = json.load(f)
                    if data.get("enabled") is False:
                        char_status = "No-Char"
                    else:
                        char_status = "Маскот ✓"
            except Exception:
                char_status = "Ошибка cfg"
        elif format_name == "Explainer":
            char_status = "UI-Аватар"

        # Detect export
        output = export_dir(name)
        export_file = output / f"{name}.mp4"
        if export_file.exists():
            size_mb = export_file.stat().st_size / (1024 * 1024)
            has_sheet = (output / f"{name}_contact_sheet.jpg").exists()
            sheet_mark = " + sheet" if has_sheet else ""
            export_str = f"{size_mb:.1f} MB{sheet_mark}"
        elif (p / "out" / "final_reel.mp4").exists():
            export_str = "Локально (out)"
        else:
            export_str = "Не собран"

        # Directory size
        dir_size = f"{get_dir_size_mb(p)} MB"

        print(
            fmt_header.format(
                str(i),
                name[:23],
                format_name,
                audio_str,
                char_status,
                export_str,
                dir_size,
            )
        )

    print("-" * 98)
    print(f"Путь к проектам:  reels/<project-slug>/")
    print(f"Путь к готовым:   exports/<год>/<месяц>/<дата>/<project-slug>/")
    print(f"Быстрые команды:  ./reel new <name> | ./reel dev <name> | ./reel check <name> | ./reel render <name>\n")


def new_reel(name: str, format_type: str = "tactile", no_char: bool = False, date_str: str | None = None):
    slug = Path(name).name
    existing = find_existing_export_dir(slug)
    if existing and (existing / "assets" / "build" / "package.json").exists():
        print(f"[ERR] Проект '{slug}' уже существует в {existing}.")
        sys.exit(1)

    new_reel_script = ROOT_DIR / "scripts" / "new_reel.sh"
    cmd = [str(new_reel_script), slug, "--format", format_type]
    if date_str:
        cmd.extend(["--date", date_str])
    if no_char:
        cmd.append("--no-char")

    subprocess.run(cmd, check=True)


def clean_reel(target: str = None, all_reels: bool = False):
    if all_reels:
        projects = [p for _, p in collect_all_projects()]
    elif target:
        slug = Path(target).name
        proj = resolve_proj_dir(slug)
        if not proj.exists():
            print(f"[ERR] Проект '{slug}' не найден.")
            sys.exit(1)
        projects = [proj]
    else:
        print("Укажите имя проекта или флаг --all для очистки всех роликов.")
        return

    freed_bytes = 0
    cleaned_count = 0

    for p in projects:
        out_dir = p / "out"
        if not out_dir.exists():
            continue

        for item in out_dir.iterdir():
            if item.is_dir() and ("_frames" in item.name or item.name in ("debug", "frames", "snapshots")):
                dir_sz = sum(f.stat().st_size for f in item.rglob("*") if f.is_file())
                freed_bytes += dir_sz
                shutil.rmtree(item, ignore_errors=True)
                cleaned_count += 1
            elif item.is_file() and item.name.startswith("still_") and item.name.endswith((".jpg", ".png")):
                freed_bytes += item.stat().st_size
                item.unlink(missing_ok=True)
                cleaned_count += 1

    freed_mb = freed_bytes / (1024 * 1024)
    print(f"\n[OK] Очистка завершена.")
    print(f"Удалено временных элементов кэша: {cleaned_count}")
    print(f"Освобождено дискового пространства: {freed_mb:.1f} MB\n")


def ensure_words_json(slug_or_proj: str | Path, force: bool = False) -> Path | None:
    """Гарантирует наличие актуального words.json для проекта (запускает Whisper только когда это нужно для видео)."""
    if isinstance(slug_or_proj, Path):
        proj = slug_or_proj
        slug = proj.name
    else:
        slug = Path(slug_or_proj).name
        proj = resolve_proj_dir(slug)

    assets_dir = resolve_assets_dir(slug)
    voice = proj / "voice.wav"
    if not voice.exists() and assets_dir and (assets_dir / "voice.wav").exists():
        voice = assets_dir / "voice.wav"
    if not voice.exists():
        return None

    words_out = proj / "words.json"
    needs_run = force or not words_out.exists()
    if not needs_run and words_out.exists():
        try:
            if voice.stat().st_mtime > words_out.stat().st_mtime:
                needs_run = True
        except Exception:
            pass

    if needs_run:
        py = get_python_bin()
        qa_py = ROOT_DIR / "scripts" / "voice_qa.py"
        if qa_py.exists():
            print(f"[ASR] Расчёт пословных таймкодов речи ({voice.name} -> words.json)...")
            subprocess.run([py, str(qa_py), str(voice), "--out", str(words_out)], check=True)
            if assets_dir and assets_dir != proj and words_out.exists():
                shutil.copy2(words_out, assets_dir / "words.json")
        else:
            inspect_py = ROOT_DIR / "scripts" / "inspect_voice.py"
            subprocess.run([py, str(inspect_py), str(voice)], check=True)

    # Если пользователь загрузил реальное видео/готовое аудио без ручного сценария — заполняем script.txt из Whisper ASR
    if words_out.exists():
        has_script = any(
            d is not None and (d / "script.txt").is_file() and bool((d / "script.txt").read_text(encoding="utf-8").strip())
            for d in (proj, assets_dir)
        )
        if not has_script:
            try:
                wdata = json.loads(words_out.read_text(encoding="utf-8"))
                toks = [
                    str(w.get("word") or w.get("text") or "").strip()
                    for w in (wdata.get("asr_words") or wdata.get("words") or [])
                    if isinstance(w, dict) and str(w.get("word") or w.get("text") or "").strip()
                ]
                if toks:
                    transcript = " ".join(toks) + "\n"
                    (proj / "script.txt").write_text(transcript, encoding="utf-8")
                    if assets_dir and assets_dir != proj:
                        (assets_dir / "script.txt").write_text(transcript, encoding="utf-8")
                    print("[ASR] Расшифровка речи из аудио сохранена в script.txt.")
            except Exception:
                pass

    return words_out if words_out.exists() else None


def materialize_reel(slug):
    from studio_activity import track
    with track(slug, resolve_proj_dir(slug), "materials"):
        _materialize_reel(slug)


def _materialize_reel(slug):
    """Один проход по таймингам, плану и промптам. Сохраняет авторские сцены."""
    from scene_planner import (
        build_caption_groups,
        build_scaffold_plan,
        hydrate_plan_captions,
        validate_plan,
        write_split_plan,
    )
    from studio_preview import plan_path
    build = resolve_proj_dir(slug)
    if not build.exists():
        sys.exit("Выпуск не найден")
    words_file = ensure_words_json(slug)
    if not words_file:
        sys.exit("Сначала подготовьте озвучку")
    words = json.loads(words_file.read_text()).get("words", [])
    if not words:
        sys.exit("Нет таймингов слов. Проверьте озвучку через ./reel inspect " + slug)
    assets = resolve_assets_dir(slug) or build
    source = plan_path(build)
    plan = hydrate_plan_captions(json.loads(source.read_text()), source, build) if source.is_file() else {}
    changed = False
    if not plan.get("screens"):
        plan = build_scaffold_plan(build, assets)
        changed = True
    if not plan.get("captions"):
        plan["captions"] = build_caption_groups(words, int(plan.get("fps", 30)))
        for cap in plan["captions"]:
            scene = next((s for s in plan["screens"] if s["start"] <= cap["f"] < s["end"]), {})
            cap["dark"] = scene.get("bg") == "dark"
            cap["red"] = scene.get("bg") in ("red", "alert")
        changed = True
    if changed:
        write_split_plan(plan, {build / "scene-plan.json", assets / "scene-plan.json"})
    source = plan_path(build)
    if source != build / "scene-plan.json":
        shutil.copy2(source, build / "scene-plan.json")
        if (source.parent / "captions.json").is_file():
            shutil.copy2(source.parent / "captions.json", build / "captions.json")
    from publish_metadata import metadata
    metadata(slug, build, save=True)
    is_calibration = (build / "calibration-inputs.json").is_file()
    if not is_calibration and plan.get("editorial_ready") is False:
        from studio_workflow import reel_wishes
        wishes = reel_wishes(build)
        wishes_hint = f"\n\nУчтите ТЗ клиента при режиссуре сцен.\nТЗ клиента:\n{wishes}" if wishes else ""
        print(
            f"Субтитры ({len(plan['captions'])} фраз) и каркас таймингов готовы: {source}\n"
            f"Следующий шаг (режиссура сцен): перепишите label, плашки (num/kpi/тезис), оверлеи, lettering, фоны и сюжеты GIF (с card.text для текстовых GIF), "
            f"установите \"editorial_ready\": true и запустите ./reel materials {slug}{wishes_hint}"
        )
        return
    errs, warns = validate_plan(plan, project_dir=build)
    for w in warns:
        print(f"[WARN] {w}")
    if errs:
        print("\n[ERR] Ошибки качества в scene-plan.json (исправь до генерации GIF):")
        for e in errs:
            print(f"  - {e}")
        sys.exit(1)
    from studio_client import gif_mode
    use_kie = gif_mode() == "kie"
    subprocess.run(["node", ROOT_DIR / "tools/chatgpt_generator/manual_sticker.mjs",
                    "write" if use_kie else "plan", source, assets, "", "", "", build], check=True)
    if any(card.get("type") in ("gif", "image") for screen in plan["screens"] for card in screen.get("cards", [])):
        next_action = ("Сверьте план сцен и запустите ./reel gif " + slug if use_kie
                       else "Передайте каждый промпт GIF/картинки в отдельном блоке.")
    else:
        next_action = "Проверьте визуальное превью сцен."
    print(f"Субтитры: {len(plan['captions'])} фраз. {next_action}")


def render_reel(name: str, platform: str | None = None, *, no_cover: bool = False):
    if not verify_core(ROOT_DIR, quiet=True):
        sys.exit(1)
    slug = Path(name).name
    proj = resolve_proj_dir(slug)
    if not proj.exists():
        print(f"[ERR] Проект '{slug}' не найден.")
        sys.exit(1)

    managed = (proj / "studio-materials.json").is_file()
    if managed and no_cover:
        from studio_workflow import set_skip_cover
        set_skip_cover(slug, proj, True)

    policy = resolve_release_platforms(proj)
    primary = policy["primary_platform"]
    if platform is None:
        platform = primary
    platform = {
        "ig": "instagram",
        "yt": "other",
        "tt": "other",
        "youtube": "other",
        "tiktok": "other",
        "no_cta": "clean",
    }.get(platform, platform)

    from studio_preview import details
    info = details(slug, proj)
    if not info["canRender"]:
        sys.exit(f"Сборка остановлена. {info['status']}. Следующий шаг: ./reel next {slug}")
    from studio_workflow import workflow
    if managed and policy["single_version"] and platform != "clean":
        if platform == "all":
            platform = primary
        elif primary == "other" and platform == "instagram":
            sys.exit(f"[ERR] Выпуск '{slug}' создан только для YouTube/TikTok (загружен только CTA для других площадок). Используйте --platform other.")
        elif primary == "instagram" and platform == "other":
            reason = "CTA не загружен" if policy["mode"] == "no_cta" else "загружен только CTA для Instagram"
            sys.exit(f"[ERR] Выпуск '{slug}' одноверсионный ({reason}) — версия _other.mp4 не требуется. Используйте --platform instagram.")
    if managed:
        approved = workflow(slug, proj)["approved"]
        if not approved["voice"]:
            sys.exit(f"Сначала утвердите озвучку: ./reel next {slug} --approve voice")
        if platform != primary and (not approved["draft"] or (policy["needs_cover"] and not (proj.parent.parent / f"{slug}_cover.png").is_file())):
            sys.exit("Сначала утвердите черновик и импортируйте обложку (или соберите 2-ю версию с --no-cover)")
    ensure_words_json(slug)
    from studio_preview import plan_path
    source = plan_path(proj)
    if source != proj / "scene-plan.json":
        shutil.copy2(source, proj / "scene-plan.json")
        if (source.parent / "captions.json").is_file():
            shutil.copy2(source.parent / "captions.json", proj / "captions.json")
    skip_qa = os.environ.get("FLOW_SKIP_QA") == "1"
    is_quick_render = os.environ.get("FLOW_QUICK_RENDER") == "1"
    if skip_qa:
        try:
            plan_check = json.loads((proj / "scene-plan.json").read_text(encoding="utf-8"))
            if not isinstance(plan_check, dict) or not plan_check.get("screens"):
                sys.exit("[ERR] Повреждён scene-plan.json: отсутствуют сцены.")
        except Exception as err:
            sys.exit(f"[ERR] Не удалось прочитать scene-plan.json: {err}")
    else:
        subprocess.run([sys.executable, ROOT_DIR / "scripts/scene_planner.py", proj, "--validate"], check=True)
        lint_release_text(slug, proj)
    from publish_metadata import metadata
    metadata(slug, proj, save=True)
    if platform in ("all", "other"):
        _synthesize_platform_ctas(proj, resolve_assets_dir(slug), explicit_request=False)
    target = "variants" if (managed and platform == "all" and not is_quick_render) else platform
    render_script = proj / "render_and_mux.sh"
    explainer_script = proj / "scripts/run.sh"
    from render_queue import acquire_render_slot

    with acquire_render_slot(slug, platform):
        if render_script.exists():
            tpl_dir = ROOT_DIR / "assets" / "template"
            for fname in ("render_and_mux.sh", "render.mjs", "mux.sh"):
                if (tpl_dir / fname).is_file():
                    copy_writable(tpl_dir / fname, proj / fname)
            print(f"[RUN] Запуск рендера {slug} (платформа: {platform})...")
            subprocess.run(["bash", str(render_script), target], cwd=str(proj), check=True)
        else:
            tpl_run = ROOT_DIR / "assets" / "templates" / "explainer-rail" / "scripts" / "run.sh"
            if tpl_run.is_file():
                copy_writable(tpl_run, explainer_script)
            print(f"[RUN] Запуск рендера Explainer {slug} (платформа: {platform})...")
            subprocess.run(["bash", str(explainer_script), target], cwd=str(proj), check=True)

        if platform == primary:
            from studio_preview import save_review
            save_review(slug, proj)
            if managed:
                from sync_design_system import atomic_write
                materials = proj / "studio-materials.json"
                receipt = json.loads(materials.read_text())
                receipt["version"] = 2
                atomic_write(materials, json.dumps(receipt, indent=2) + "\n")
        if platform in ("all", "other") and not policy["single_version"]:
            from studio_calibration import auto_record_other_review
            qa_note = auto_record_other_review(slug, proj)
            if qa_note:
                print(f"[OK] {qa_note}")


def preview_reel(name: str, frames: str = "60"):
    if not verify_core(ROOT_DIR, quiet=True):
        sys.exit(1)
    slug = Path(name).name
    proj = resolve_proj_dir(slug)
    if not proj.exists():
        print(f"[ERR] Проект '{slug}' не найден.")
        sys.exit(1)

    ensure_words_json(slug)

    is_explainer = (proj / "src" / "Reel.tsx").is_file() or (proj / "remotion.config.ts").is_file()
    prep_tactile = ROOT_DIR / "scripts" / "prepare_tactile_build.py"
    if not is_explainer and prep_tactile.exists() and (proj / "scene-plan.json").exists():
        subprocess.run([sys.executable, str(prep_tactile), str(proj)], check=True)

    prev_script = proj / "preview.sh"
    if prev_script.exists():
        subprocess.run(["bash", str(prev_script), str(frames)], cwd=str(proj), check=True)
    else:
        print(f"[ERR] preview.sh не найден в {proj}")


def dev_reel(name: str):
    slug = Path(name).name
    proj = resolve_proj_dir(slug)
    if not proj.exists():
        print(f"[ERR] Проект '{slug}' не найден.")
        sys.exit(1)

    subprocess.run([get_python_bin(), str(ROOT_DIR / "scripts/style_editor_server.py"), "--reel", slug], check=True)


def lint_release_text(slug, proj):
    # 1. Семантический аудит дикторского текста (если voice-script.txt существует)
    assets_dir = resolve_assets_dir(slug)
    voice_script = None
    for cand in [proj / "voice-script.txt", assets_dir / "voice-script.txt" if assets_dir else None]:
        if cand and cand.is_file() and cand.read_text(encoding="utf-8").strip():
            voice_script = cand
            break
    if voice_script:
        linter_py = ROOT_DIR / "scripts" / "voice_linter.py"
        if linter_py.exists():
            py = get_python_bin()
            print(f"[QA] Проверка дикторского текста ({voice_script.name})...")
            subprocess.run([py, str(linter_py), str(voice_script)], check=True)


def check_reel(name: str):
    if not verify_core(ROOT_DIR, quiet=True):
        sys.exit(1)
    slug = Path(name).name
    proj = resolve_proj_dir(slug)
    if not proj.exists():
        print(f"[ERR] Проект '{slug}' не найден.")
        sys.exit(1)

    lint_release_text(slug, proj)

    primary_plan = proj.parent / "scene-plan.json"
    if proj.name == "build" and primary_plan.is_file():
        shutil.copy2(primary_plan, proj / "scene-plan.json")
        if (proj.parent / "captions.json").is_file():
            shutil.copy2(proj.parent / "captions.json", proj / "captions.json")

    # 2. Технический и визуальный QA-аудит проекта
    qa_audit = ROOT_DIR / "scripts" / "qa_audit.mjs"
    is_explainer = (proj / "src" / "Reel.tsx").is_file() or (proj / "remotion.config.ts").is_file()
    prep_tactile = ROOT_DIR / "scripts" / "prepare_tactile_build.py"
    if not is_explainer and prep_tactile.exists() and (proj / "scene-plan.json").exists():
        subprocess.run([sys.executable, str(prep_tactile), str(proj)], check=True)
    if qa_audit.exists() and (proj / "scene-plan.json").exists():
        cmd = ["node", str(qa_audit), "--dir", str(proj), "--plan", "scene-plan.json", "--format", "explainer" if is_explainer else "tactile"]
        primary_plat = resolve_release_platforms(proj)["primary_platform"]
        if not is_explainer and primary_plat == "other":
            cmd.extend(["--platform", "other"])
        subprocess.run(cmd, cwd=str(proj), check=True)
        return

    check_sh = proj / "check.sh"
    qa_sh = proj / "scripts" / "qa_check.mjs"
    if check_sh.exists():
        subprocess.run(["bash", str(check_sh)], cwd=str(proj), check=True)
    elif qa_sh.exists():
        subprocess.run(["node", "scripts/qa_check.mjs"], cwd=str(proj), check=True)
    else:
        print(f"[INFO] Скрипт проверки не найден в {proj}.")


def storyboard_reel(name: str, review_only: bool = False, interval: float = 1.0):
    slug = Path(name).name
    proj = resolve_proj_dir(slug)
    output = export_dir(slug)
    vid = output / f"{slug}.mp4"
    if not vid.exists():
        vid = proj / "out" / "final_reel.mp4"
    if not vid.exists():
        print(f"[ERR] Видео ролика не найдено ни в {output}, ни в {proj / 'out'}.")
        sys.exit(1)

    py = get_python_bin()
    sb_py = ROOT_DIR / "scripts" / "generate_storyboard.py"
    out_contact = output / f"{slug}_contact_sheet.jpg"
    plan_file = proj / "scene-plan.json"
    if not plan_file.exists():
        plan_file = output / "assets" / "scene-plan.json"

    cmd = [py, str(sb_py), str(vid), str(out_contact), "--interval", str(interval)]
    if plan_file.exists():
        cmd.extend(["--plan", str(plan_file)])
    if review_only:
        cmd.append("--review-only")

    subprocess.run(cmd, check=True)


def set_reel_outfit(name: str, outfit_name: str):
    slug = Path(name).name
    proj = resolve_proj_dir(slug)
    if not proj.exists():
        print(f"[ERR] Проект '{slug}' не найден.")
        sys.exit(1)

    clean_outfit = str(outfit_name).lower().strip()
    valid_outfits = {"turtleneck", "shirt", "hoodie", "bomber"}
    if clean_outfit not in valid_outfits:
        print(f"[ERR] Неизвестный скин '{clean_outfit}'. Доступные: {', '.join(sorted(valid_outfits))}")
        sys.exit(1)

    updated = []
    # 1. Update the source plan first; build preparation recopies it into build/scene-plan.json.
    plan_candidates = [
        proj.parent / "scene-plan.json",
        proj / "scene-plan.json",
        proj / "assets" / "scene-plan.json",
    ]
    seen_plans = set()
    for cand in plan_candidates:
        if cand in seen_plans:
            continue
        seen_plans.add(cand)
        if cand.is_file():
            try:
                data = json.loads(cand.read_text(encoding="utf-8"))
                data["outfit"] = clean_outfit
                cand.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
                updated.append(cand.name)
            except Exception as e:
                print(f"[WARN] Не удалось обновить {cand}: {e}")

    # 2. Update meta.json
    meta_cand = proj / "meta.json"
    if not meta_cand.is_file() and (proj.parent / "meta.json").is_file():
        meta_cand = proj.parent / "meta.json"
    if meta_cand.is_file():
        try:
            mdata = json.loads(meta_cand.read_text(encoding="utf-8"))
            mdata["outfit"] = clean_outfit
            meta_cand.write_text(json.dumps(mdata, ensure_ascii=False, indent=2), encoding="utf-8")
            updated.append(meta_cand.name)
        except Exception:
            pass

    outfit_labels = {
        "turtleneck": "черная водолазка (классика)",
        "shirt": "рубашка (экспертный стиль)",
        "hoodie": "худи (casual tech)",
        "bomber": "черный бомбер с белой футболкой (стритвир)",
    }
    desc = outfit_labels.get(clean_outfit, clean_outfit)
    print(f"[OK] Скин персонажа для '{slug}' установлен: '{clean_outfit}' — {desc}")
    if updated:
        print(f"     Обновлены файлы: {', '.join(set(updated))}")


def plan_reel(name: str, init_mode: bool = False, validate_mode: bool = False, sync_gifs: bool = False):
    slug = Path(name).name
    proj = resolve_proj_dir(slug)
    if not proj.exists():
        print(f"[ERR] Проект '{slug}' не найден.")
        sys.exit(1)

    if init_mode:
        ensure_words_json(slug)

    py = get_python_bin()
    planner_py = ROOT_DIR / "scripts" / "scene_planner.py"
    cmd = [py, str(planner_py), str(proj)]
    if init_mode:
        cmd.append("--init")
    if validate_mode or not init_mode:
        cmd.append("--validate")
    if sync_gifs:
        cmd.append("--sync-gifs")
    subprocess.run(cmd, check=True)


def learn_reel(rule: str = "", category: str = "layout", severity: str = "high", source: str = "user_feedback",
               pronounce: list[str] | None = None, kind: str = "stress_overrides", list_only: bool = False):
    py = get_python_bin()
    learn_py = ROOT_DIR / "scripts" / "learn_memory.py"
    cmd = [py, str(learn_py)]
    if list_only or (not rule and not pronounce):
        cmd.append("--list")
    if rule:
        cmd.extend(["--category", category, "--severity", severity, "--rule", rule, "--source", source])
    if pronounce:
        cmd.extend(["--pronounce", pronounce[0], pronounce[1], "--kind", kind])
    subprocess.run(cmd, check=True)


def _synthesize_reel_audio(
    proj, text_input, template=None, *, out_name="voice.wav", emotion=None,
    lead_in=0.40, tail=0.35, force=False, output_dir=None, style=None,
):
    from studio_client import voice_style_for_build

    if style is None:
        style = voice_style_for_build(proj)
    output_dir = output_dir or proj
    if template is None and style.get("voice_provider") == "elevenlabs":
        from elevenlabs_tts import synthesize_voice

        try:
            text_path = Path(text_input)
            if not os.path.isfile(text_path):
                text_path = proj / text_path
            text = text_path.read_text(encoding="utf-8") if os.path.isfile(text_path) else text_input
            synthesize_voice(text, output_dir, style.get("elevenlabs_voice_id"), out_name=out_name,
                             lead_in_sec=lead_in, tail_sec=tail, force=force)
        except (ValueError, OSError) as error:
            sys.exit(f"[ERR] {error}")
        return

    cmd = [
        get_python_bin(), str(ROOT_DIR / "scripts" / "lumean_tts.py"), str(output_dir), text_input,
        template or style.get("voice_template", "Константин"),
        "--out", out_name, "--lead-in", str(lead_in), "--tail", str(tail),
    ]
    if emotion:
        cmd.extend(["--emotion", emotion])
    if force:
        cmd.append("--force")
    subprocess.run(cmd, check=True)


def _has_tts_credentials(proj: Path, template: str | None = None) -> bool:
    from studio_client import voice_configuration_error, voice_style_for_build

    provider = "lumean" if template is not None else None
    return not voice_configuration_error(voice_style_for_build(proj), provider)


def _plan_has_cta(proj: Path, assets_dir: Path | None) -> bool:
    for d in (assets_dir, proj):
        if d is None:
            continue
        p = d / "scene-plan.json"
        if p.is_file():
            try:
                plan = json.loads(p.read_text(encoding="utf-8"))
                return any(
                    sc.get("cta_platform_outro") or sc.get("id") == "cta" or sc.get("scene") == "Outro"
                    for sc in plan.get("screens", [])
                )
            except Exception:
                pass
    return False


def _synthesize_platform_ctas(
    proj: Path,
    assets_dir: Path | None,
    template: str | None = None,
    force: bool = False,
    *,
    explicit_request: bool = False,
):
    """Синтезирует персональные CTA-концовки для голоса выбранного выпуска (если CTA присутствует)."""
    from platform_cta import detect_cta_state, has_split_voice_inputs, infer_platform_cta_texts

    py = get_python_bin()
    qa_py = ROOT_DIR / "scripts" / "voice_qa.py"

    existing_wav = None
    existing_plat = "other"
    if not force:
        for cand_plat in ("other", "youtube", "tiktok"):
            cand_name = f"voice_cta_{cand_plat}.wav"
            for d in (proj, assets_dir):
                if d is not None and (d / cand_name).is_file() and (d / cand_name).stat().st_size > 1000:
                    existing_wav = d / cand_name
                    existing_plat = cand_plat
                    break
            if existing_wav:
                break

    if existing_wav is not None:
        wav_out = proj / existing_wav.name
        if existing_wav != wav_out:
            shutil.copy2(existing_wav, wav_out)
        words_out = proj / f"voice_cta_{existing_plat}.words.json"
        if not words_out.is_file() and assets_dir and (assets_dir / words_out.name).is_file():
            shutil.copy2(assets_dir / words_out.name, words_out)
        txt_src = next(
            (
                d / cname
                for cname in (f"voice-cta-{existing_plat}.txt", "voice-cta-other.txt", "voice-cta-youtube.txt", "voice-cta-tiktok.txt")
                for d in (proj, assets_dir)
                if d is not None and (d / cname).is_file() and (d / cname).read_text(encoding="utf-8").strip()
            ),
            None,
        )
        if words_out.is_file():
            print(f"[SKIP] Готовая CTA-озвучка уже найдена: {wav_out.name}")
        else:
            print(f"[INFO] Используем готовую CTA-озвучку {wav_out.name}, обновляем таймкоды...")
            if qa_py.exists():
                cmd = [py, str(qa_py), str(wav_out), "--out", str(words_out)]
                if txt_src:
                    cmd.extend(["--script", str(txt_src)])
                subprocess.run(cmd, check=True)
        if assets_dir and assets_dir != proj:
            if wav_out.exists():
                shutil.copy2(wav_out, assets_dir / wav_out.name)
            if words_out.exists():
                shutil.copy2(words_out, assets_dir / words_out.name)
        return

    if has_split_voice_inputs(proj, assets_dir):
        if _split_voice_text(proj, assets_dir, "voice-cta-other.txt"):
            sys.exit("[ERR] Не найдена дорожка YouTube/TikTok. Сначала подготовьте и утвердите озвучку.")
        return

    if not explicit_request:
        cta_state = detect_cta_state(proj, assets_dir)
        has_plan_outro = _plan_has_cta(proj, assets_dir)
        if cta_state["voice_mode"] in ("audio", "video"):
            print("[INFO] Режим готового аудио/видео без озвучки CTA для other — пропускаем TTS-синтез призыва.")
            return
        if not has_plan_outro and not cta_state["has_other_cta"] and not cta_state["has_ig_cta"]:
            print("[INFO] Озвучка и план без призыва к действию (CTA) — синтез voice_cta_other.wav пропущен.")
            return
        if not _has_tts_credentials(proj, template=template):
            print("[WARN] Ключ TTS не настроен, готовый voice_cta_other.wav отсутствует — пропускаем синтез CTA для other.")
            return

    # Если voice-cta-other.txt ещё не создан (например, ./reel new без Notion), формируем его по сценарию
    need_init = not any(
        (d / fname).is_file() and (d / fname).read_text(encoding="utf-8").strip()
        for fname in ("voice-cta-other.txt", "voice-cta-youtube.txt", "voice-cta-tiktok.txt")
        for d in [proj, assets_dir]
        if d is not None
    )

    if need_init:
        script_text = ""
        for cand in [
            assets_dir / "script.txt" if assets_dir else None,
            proj / "script.txt",
            assets_dir / "voice-script.txt" if assets_dir else None,
            proj / "voice-script.txt",
        ]:
            if cand and cand.is_file() and cand.read_text(encoding="utf-8").strip():
                script_text = cand.read_text(encoding="utf-8").strip()
                break

        meta_ig = ""
        lead_title = ""
        meta_cta_other_voice = ""
        release_dir = assets_dir.parent if assets_dir else proj.parent.parent
        meta_path = release_dir / "meta.json"
        if meta_path.is_file():
            try:
                m = json.loads(meta_path.read_text(encoding="utf-8"))
                meta_ig = str((m.get("cta") or {}).get("instagram", ""))
                lead_title = str((m.get("lead_magnet") or {}).get("title", ""))
                cv = m.get("cta_voice") or {}
                meta_cta_other_voice = str(cv.get("other") or cv.get("youtube") or cv.get("tiktok") or "").strip()
            except Exception:
                pass

        if meta_cta_other_voice:
            other_cta_text = meta_cta_other_voice
        else:
            from sync_design_system import style_for_build
            proj_brand = (style_for_build(proj) or {}).get("brand")
            generated = infer_platform_cta_texts(
                script_text=script_text,
                cta_ig=meta_ig,
                lead_title=lead_title,
                brand=proj_brand,
            )
            other_cta_text = generated["other"].strip()

        fname = "voice-cta-other.txt"
        target_p = proj / fname
        if not (target_p.is_file() and target_p.read_text(encoding="utf-8").strip()):
            target_p.write_text(other_cta_text + "\n", encoding="utf-8")
        if assets_dir and assets_dir != proj:
            a_p = assets_dir / fname
            if not (a_p.is_file() and a_p.read_text(encoding="utf-8").strip()):
                a_p.write_text(other_cta_text + "\n", encoding="utf-8")

    for plat in ("other",):
        txt_src = None
        fname = f"voice-cta-{plat}.txt"
        for cand_name in (fname, "voice-cta-youtube.txt", "voice-cta-tiktok.txt"):
            for d in [proj, assets_dir]:
                if d is not None and (d / cand_name).is_file() and (d / cand_name).read_text(encoding="utf-8").strip():
                    txt_src = d / cand_name
                    break
            if txt_src:
                break
        if not txt_src:
            continue

        tts_input_path = txt_src
        try:
            from notion_bridge import auto_prepare_voice_script
            raw_cta_txt = txt_src.read_text(encoding="utf-8")
            prep_cta_txt = auto_prepare_voice_script(raw_cta_txt)
            if prep_cta_txt.strip() and prep_cta_txt.strip() != raw_cta_txt.strip():
                prep_path = proj / "out" / f"voice-cta-{plat}.tts.txt"
                prep_path.parent.mkdir(parents=True, exist_ok=True)
                prep_path.write_text(prep_cta_txt.strip() + "\n", encoding="utf-8")
                tts_input_path = prep_path
        except Exception:
            pass

        out_wav_name = f"voice_cta_{plat}.wav"
        wav_out = proj / out_wav_name
        words_out = proj / f"voice_cta_{plat}.words.json"
        _synthesize_reel_audio(proj, str(tts_input_path), template, out_name=out_wav_name,
                               emotion="excited", lead_in=0.14, tail=0.40, force=force)

        if wav_out.exists() and qa_py.exists():
            subprocess.run([py, str(qa_py), str(wav_out), "--script", str(txt_src), "--out", str(words_out)], check=True)

        if assets_dir and assets_dir != proj:
            if (proj / fname).exists():
                shutil.copy2(proj / fname, assets_dir / fname)
            elif txt_src.exists():
                shutil.copy2(txt_src, assets_dir / fname)
            if wav_out.exists():
                shutil.copy2(wav_out, assets_dir / out_wav_name)
            if words_out.exists():
                shutil.copy2(words_out, assets_dir / words_out.name)


def prep_voice_reel(name: str, force: bool = False) -> Path:
    """Автоматическая подготовка текста диктора: числа словами, ёфикация, транскрипции брендов."""
    from notion_bridge import auto_prepare_voice_script

    slug = Path(name).name
    proj = resolve_proj_dir(slug)
    if not proj.exists():
        print(f"[ERR] Проект '{slug}' не найден.")
        sys.exit(1)

    assets_dir = resolve_assets_dir(slug)
    candidates = []
    if assets_dir:
        candidates.append(assets_dir / "script.txt")
    candidates.append(proj / "script.txt")

    target_files = [proj / "voice-script.txt"]
    if assets_dir and assets_dir != proj:
        target_files.append(assets_dir / "voice-script.txt")

    if not force and any(f.is_file() and f.read_text(encoding="utf-8").strip() for f in target_files):
        existing = next(f for f in target_files if f.is_file() and f.read_text(encoding="utf-8").strip())
        print(f"[INFO] voice-script.txt уже существует: {existing}. Используйте --force для перезаписи.")
        return existing

    src_script = next((c for c in candidates if c.is_file() and c.read_text(encoding="utf-8").strip()), None)
    if not src_script:
        print(f"[ERR] Исходный script.txt не найден в {proj} или {assets_dir}.")
        sys.exit(1)

    raw_text = src_script.read_text(encoding="utf-8")
    prepared_text = auto_prepare_voice_script(raw_text)

    for tf in target_files:
        tf.write_text(prepared_text + "\n", encoding="utf-8")

    print(f"[OK] Дикторский текст автоматически подготовлен и сохранен:")
    for tf in target_files:
        print(f"     -> {tf}")

    # Прогоняем линтер
    py = get_python_bin()
    tts_py = ROOT_DIR / "scripts" / "lumean_tts.py"
    cmd = [py, str(tts_py), str(proj), str(target_files[0]), "--lint-only"]
    subprocess.run(cmd)
    return target_files[0]


def _split_voice_text(proj: Path, assets_dir: Path | None, filename: str) -> str:
    for folder in dict.fromkeys((proj, assets_dir)):
        if folder is not None and (folder / filename).is_file():
            return (folder / filename).read_text(encoding="utf-8").strip()
    return ""


def _synthesize_split_voice(
    proj: Path, assets_dir: Path | None, *, text_or_file=None,
    template=None, cta_only=False, force=False,
) -> None:
    from notion_bridge import auto_prepare_voice_script
    from platform_cta import _load_release_meta
    from studio_client import voice_style_for_build
    from studio_workflow import voice_ready
    from sync_design_system import atomic_write

    main_text = _split_voice_text(proj, assets_dir, "voice-main.txt")
    if text_or_file is not None:
        source = Path(text_or_file)
        if not source.is_file():
            source = proj / source
        main_text = source.read_text(encoding="utf-8").strip() if source.is_file() else text_or_file
    instagram = _split_voice_text(proj, assets_dir, "voice-cta-instagram.txt")
    other = _split_voice_text(proj, assets_dir, "voice-cta-other.txt")
    main_wav = proj / "voice_main.wav"
    if cta_only and not main_wav.is_file():
        sys.exit("[ERR] Сначала сгенерируйте основную озвучку выпуска.")
    if not cta_only and not main_text.strip():
        sys.exit("[ERR] Введите основной текст озвучки.")

    filenames = (
        ("voice_main.wav", main_text),
        ("voice_cta_instagram.wav", instagram),
        ("voice_cta_other.wav", other),
    )
    other_words = "voice_cta_other.words.json"
    has_obsolete_cta = any(not text and (proj / name).is_file() for name, text in filenames[1:])
    if (not force and text_or_file is None and not has_obsolete_cta
            and (not other or (proj / other_words).is_file()) and voice_ready(proj)):
        print("[SKIP] Дорожки уже готовы. Для переозвучки используйте --force.")
        return

    style = voice_style_for_build(proj)
    with tempfile.TemporaryDirectory(prefix=".voice-split-", dir=proj) as folder:
        stage = Path(folder)
        for filename, text in filenames:
            if not text or (cta_only and filename == main_wav.name):
                continue
            prepared = auto_prepare_voice_script(text)
            source = stage / f"{Path(filename).stem}.txt"
            source.write_text(prepared + "\n", encoding="utf-8")
            main = filename == main_wav.name
            _synthesize_reel_audio(
                proj, str(source), template, out_name=filename, output_dir=stage, style=style,
                emotion=None if main else "excited",
                lead_in=0.40 if main else 0.14, tail=0.35 if main else 0.40, force=force,
            )
            if not (stage / filename).is_file():
                sys.exit(f"[ERR] Не удалось получить дорожку {filename}.")

        base = main_wav if cta_only else stage / main_wav.name
        combined = stage / "voice.wav"
        audio_info = {"instagram": bool(instagram), "other": bool(other)}
        if instagram:
            with wave.open(str(base), "rb") as wav:
                audio_info["instagram_start_sec"] = wav.getnframes() / wav.getframerate()
            subprocess.run(
                [
                    _find_ffmpeg_bin(), "-nostdin", "-v", "error", "-y",
                    "-i", str(base), "-i", str(stage / "voice_cta_instagram.wav"),
                    "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[out]",
                    "-map", "[out]", "-ar", "44100", "-ac", "1", "-c:a", "pcm_s16le", str(combined),
                ],
                check=True,
            )
        else:
            shutil.copyfile(base, combined)

        if other:
            other_audio = stage / "voice_cta_other.wav"
            qa = ROOT_DIR / "scripts" / "voice_qa.py"
            subprocess.run(
                [
                    get_python_bin(), str(qa), str(other_audio),
                    "--script", str(other_audio.with_suffix(".txt")), "--out", str(stage / other_words),
                ],
                check=True,
            )

        meta_dir = assets_dir.parent if assets_dir and assets_dir != proj else proj
        meta = _load_release_meta(proj, assets_dir)
        meta["voice_mode"] = "text"
        meta["cta_audio"] = audio_info
        atomic_write(meta_dir / "meta.json", json.dumps(meta, ensure_ascii=False, indent=2) + "\n")

        for name in (*(name for name, _ in filenames), other_words, "voice.wav"):
            if cta_only and name == main_wav.name:
                continue
            source = stage / name
            if source.is_file():
                if assets_dir and assets_dir != proj:
                    shutil.copy2(source, assets_dir / name)
                source.replace(proj / name)
            else:
                (proj / name).unlink(missing_ok=True)
                if assets_dir and assets_dir != proj:
                    (assets_dir / name).unlink(missing_ok=True)

    print("[OK] Дорожки на утверждение: " + ", ".join(name for name, text in filenames if text or (cta_only and name == main_wav.name)))


def voice_reel(
    name: str,
    text_or_file: str | None = None,
    template: str | None = None,
    cta_only: bool = False,
    with_cta: bool = False,
    with_qa: bool = False,
    force: bool = False,
    lint_only: bool = False,
):
    slug = Path(name).name
    proj = resolve_proj_dir(slug)
    if not proj.exists():
        print(f"[ERR] Проект '{slug}' не найден.")
        print(f"[INFO] Создайте его командой: ./reel new {slug}")
        sys.exit(1)

    assets_dir = resolve_assets_dir(slug)
    py = get_python_bin()

    if lint_only:
        tts_py = ROOT_DIR / "scripts" / "lumean_tts.py"
        candidates = [proj / "voice-script.txt"]
        if assets_dir:
            candidates.append(assets_dir / "voice-script.txt")
        prepared = next((c for c in candidates if c.is_file() and c.read_text(encoding="utf-8").strip()), None)
        target_src = text_or_file or (str(prepared) if prepared else None)
        if not target_src:
            sys.exit(f"Дикторский файл не найден: {proj / 'voice-script.txt'}")
        cmd = [py, str(tts_py), str(proj), target_src, "--lint-only"]
        res = subprocess.run(cmd)
        sys.exit(res.returncode)

    from platform_cta import has_split_voice_inputs
    if has_split_voice_inputs(proj, assets_dir):
        _synthesize_split_voice(
            proj, assets_dir, text_or_file=text_or_file, template=template, cta_only=cta_only, force=force,
        )
        if with_qa:
            ensure_words_json(slug, force=True)
        return

    auto_synth_cta = False
    if not cta_only and not with_cta:
        from platform_cta import resolve_release_platforms
        pol = resolve_release_platforms(proj, assets_dir)
        has_explicit_other_txt = any(
            d is not None and (d / fname).is_file() and bool((d / fname).read_text(encoding="utf-8").strip())
            for fname in ("voice-cta-other.txt", "voice-cta-youtube.txt", "voice-cta-tiktok.txt")
            for d in (proj, assets_dir)
        )
        auto_synth_cta = bool(
            (pol["mode"] == "other_only" or (pol["mode"] == "both" and has_explicit_other_txt))
            and _has_tts_credentials(proj, template=template)
        )

    if not cta_only:
        if text_or_file is None:
            candidates = [proj / "voice-script.txt"]
            if assets_dir:
                candidates.append(assets_dir / "voice-script.txt")
            prepared = next((c for c in candidates if c.is_file() and c.read_text(encoding="utf-8").strip()), None)
            if not prepared:
                script_cands = []
                if assets_dir:
                    script_cands.append(assets_dir / "script.txt")
                script_cands.append(proj / "script.txt")
                has_script = any(c.is_file() and c.read_text(encoding="utf-8").strip() for c in script_cands)
                if has_script:
                    print(f"[INFO] voice-script.txt не найден, запускаем автоматическую подготовку из script.txt...")
                    prepared = prep_voice_reel(slug)
                else:
                    sys.exit(f"Подготовь непустой дикторский файл: {proj / 'voice-script.txt'}")
            text_or_file = str(prepared)

        _synthesize_reel_audio(proj, text_or_file, template, force=force)

        voice = proj / "voice.wav"
        if assets_dir and assets_dir != proj and voice.exists():
            shutil.copy2(voice, assets_dir / "voice.wav")
        if voice.exists():
            if with_qa:
                ensure_words_json(slug, force=True)
            else:
                duration = get_audio_info(voice)
                duration_text = f" ({duration:.1f} с)" if duration is not None else ""
                print(f"\n[OK] Озвучка готова: {voice.name}{duration_text}.")
                if with_cta or auto_synth_cta:
                    print("[INFO] Пословные таймкоды words.json отложены до утверждения — отправляйте аудио на Voice Gate.")
                else:
                    print("[INFO] Пословные таймкоды words.json и CTA отложены до утверждения — отправляйте аудио на Voice Gate.")
                print(f"       words.json будет сгенерирован автоматически перед версткой сцен/рендером.\n")

    if with_cta or cta_only or auto_synth_cta:
        if auto_synth_cta:
            print("[INFO] Обнаружен явный текст CTA для YouTube/TikTok — синтезируем voice_cta_other.wav...")
        _synthesize_platform_ctas(proj, assets_dir, template=template, force=force, explicit_request=True)


def inspect_reel_voice(name: str, fast: bool = False):
    slug = Path(name).name
    proj = resolve_proj_dir(slug)
    assets_dir = resolve_assets_dir(slug)
    voice = proj / "voice.wav"
    if not voice.exists() and assets_dir and (assets_dir / "voice.wav").exists():
        voice = assets_dir / "voice.wav"
    if not voice.exists():
        print(f"[ERR] Файл voice.wav не найден в {proj}.")
        sys.exit(1)

    py = get_python_bin()
    if fast or not (ROOT_DIR / "scripts" / "voice_qa.py").exists():
        inspect_py = ROOT_DIR / "scripts" / "inspect_voice.py"
        subprocess.run([py, str(inspect_py), str(voice)], check=True)
    else:
        qa_py = ROOT_DIR / "scripts" / "voice_qa.py"
        words_out = proj / "words.json"
        subprocess.run([py, str(qa_py), str(voice), "--out", str(words_out)], check=True)
        if assets_dir and assets_dir != proj and words_out.exists():
            shutil.copy2(words_out, assets_dir / "words.json")
        for plat in ("other", "youtube", "tiktok"):
            cta_wav = next((d / f"voice_cta_{plat}.wav" for d in (proj, assets_dir) if d and (d / f"voice_cta_{plat}.wav").is_file()), None)
            cta_words = proj / f"voice_cta_{plat}.words.json"
            if cta_wav and not cta_words.is_file():
                cmd = [py, str(qa_py), str(cta_wav), "--out", str(cta_words)]
                txt_cand = next(
                    (d / fname for fname in (f"voice-cta-{plat}.txt", "voice-cta-other.txt")
                     for d in (proj, assets_dir)
                     if d and (d / fname).is_file() and (d / fname).read_text(encoding="utf-8").strip()),
                    None,
                )
                if txt_cand:
                    cmd.extend(["--script", str(txt_cand)])
                subprocess.run(cmd, check=True)
                if assets_dir and assets_dir != proj and cta_words.exists():
                    shutil.copy2(cta_words, assets_dir / cta_words.name)


def _find_ffmpeg_bin() -> str:
    """Находит исполняемый файл ffmpeg в системе или в imageio_ffmpeg."""
    for cand in (shutil.which("ffmpeg"), "/opt/homebrew/bin/ffmpeg", "/usr/local/bin/ffmpeg"):
        if cand and Path(cand).is_file():
            return str(cand)
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        print("[ERR] ffmpeg не найден. Установите ffmpeg (brew install ffmpeg).")
        sys.exit(1)


def import_reel_voice(
    name: str,
    main_audio: str,
    ig_cta: str | None = None,
    yt_cta: str | None = None,
    tt_cta: str | None = None,
    other_cta: str | None = None,
):
    """Импортирует готовое аудио (основное + CTA Instagram / Остальные) и снимает words.json через Whisper."""
    from platform_cta import get_wav_duration

    slug = Path(name).name
    proj = resolve_proj_dir(slug)
    assets_dir = resolve_assets_dir(slug)
    if not proj.exists():
        print(f"[ERR] Проект '{slug}' не найден.")
        sys.exit(1)

    main_p = Path(main_audio).expanduser().resolve()
    if not main_p.is_file():
        print(f"[ERR] Основной аудиофайл не найден: {main_p}")
        sys.exit(1)

    ffmpeg = _find_ffmpeg_bin()
    voice_out = proj / "voice.wav"
    ig_start_sec = None

    if ig_cta:
        ig_p = Path(ig_cta).expanduser().resolve()
        if not ig_p.is_file():
            print(f"[ERR] Аудиофайл Instagram CTA не найден: {ig_p}")
            sys.exit(1)
        ig_wav_out = proj / "voice_cta_instagram.wav"
        with tempfile.TemporaryDirectory(dir=proj) as tmp_dir:
            main_tmp = Path(tmp_dir) / "main.wav"
            subprocess.run(
                [ffmpeg, "-y", "-i", str(main_p), "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", str(main_tmp)],
                check=True,
            )
            ig_start_sec = get_wav_duration(main_tmp)
            subprocess.run(
                [ffmpeg, "-y", "-i", str(ig_p), "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", str(ig_wav_out)],
                check=True,
            )
            subprocess.run(
                [
                    ffmpeg, "-y", "-i", str(main_tmp), "-i", str(ig_wav_out),
                    "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[out]",
                    "-map", "[out]", "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le",
                    str(voice_out),
                ],
                check=True,
            )
        if assets_dir and assets_dir != proj and ig_wav_out.is_file():
            shutil.copy2(ig_wav_out, assets_dir / "voice_cta_instagram.wav")
    else:
        subprocess.run(
            [ffmpeg, "-y", "-i", str(main_p), "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", str(voice_out)],
            check=True,
        )

    if assets_dir and assets_dir != proj:
        shutil.copy2(voice_out, assets_dir / "voice.wav")

    inspect_reel_voice(slug, fast=False)

    py = get_python_bin()
    qa_py = ROOT_DIR / "scripts" / "voice_qa.py"
    other_src = other_cta or yt_cta or tt_cta
    for plat, src_path in (("other", other_src),):
        if not src_path:
            continue
        p = Path(src_path).expanduser().resolve()
        if not p.is_file():
            print(f"[ERR] Аудиофайл {plat} CTA не найден: {p}")
            sys.exit(1)
        wav_name = f"voice_cta_{plat}.wav"
        words_name = f"voice_cta_{plat}.words.json"
        wav_out = proj / wav_name
        words_out = proj / words_name
        subprocess.run(
            [ffmpeg, "-y", "-i", str(p), "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le", str(wav_out)],
            check=True,
        )
        cmd = [py, str(qa_py), str(wav_out), "--out", str(words_out)]
        txt_cand = next((d / f"voice-cta-{plat}.txt" for d in (proj, assets_dir) if d and (d / f"voice-cta-{plat}.txt").is_file()), None)
        if txt_cand:
            cmd.extend(["--script", str(txt_cand)])
        subprocess.run(cmd, check=True)
        if assets_dir and assets_dir != proj:
            shutil.copy2(wav_out, assets_dir / wav_name)
            if words_out.exists():
                shutil.copy2(words_out, assets_dir / words_name)

    meta_file = (
        assets_dir.parent / "meta.json"
        if assets_dir
        else ((proj.parent.parent / "meta.json") if (proj.name == "build" and proj.parent.name == "assets") else (proj / "meta.json"))
    )
    meta_data = {}
    if meta_file.is_file():
        try:
            meta_data = json.loads(meta_file.read_text(encoding="utf-8"))
        except Exception:
            meta_data = {}
    meta_data["voice_mode"] = "audio"
    cta_audio_meta = {
        "instagram": bool(ig_cta),
        "other": bool(other_src),
    }
    if ig_start_sec is not None:
        cta_audio_meta["instagram_start_sec"] = ig_start_sec
    meta_data["cta_audio"] = cta_audio_meta
    meta_file.parent.mkdir(parents=True, exist_ok=True)
    meta_file.write_text(json.dumps(meta_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    cta_msg = " и CTA" if (ig_cta or other_src) else " (без CTA)"
    print(f"[OK] Готовая озвучка{cta_msg} импортирована для '{slug}'.")


def import_reel_video(
    name: str,
    main_video: str,
    ig_cta: str | None = None,
    other_cta: str | None = None,
    zoom: float = 1.0,
    pos_x: float = 50.0,
    pos_y: float = 22.0,
):
    """Импортирует реальное видео спикера (+ опциональные видео CTA), извлекает звук и снимает words.json."""
    from video_assets import ingest_speaker_videos_for_reel
    import studio_workflow

    slug = Path(name).name
    proj = resolve_proj_dir(slug)
    assets_dir = resolve_assets_dir(slug)
    if not proj.exists():
        print(f"[ERR] Проект '{slug}' не найден.")
        sys.exit(1)

    main_p = Path(main_video).expanduser().resolve()
    if not main_p.is_file():
        print(f"[ERR] Основной видеофайл не найден: {main_p}")
        sys.exit(1)
    ig_p = Path(ig_cta).expanduser().resolve() if ig_cta else None
    if ig_p is not None and not ig_p.is_file():
        print(f"[ERR] Видео Instagram CTA не найдено: {ig_p}")
        sys.exit(1)
    other_p = Path(other_cta).expanduser().resolve() if other_cta else None
    if other_p is not None and not other_p.is_file():
        print(f"[ERR] Видео Other CTA не найдено: {other_p}")
        sys.exit(1)

    res = ingest_speaker_videos_for_reel(
        proj,
        assets_dir,
        main_p,
        ig_path=ig_p,
        other_path=other_p,
        zoom=zoom,
        pos_x=pos_x,
        pos_y=pos_y,
    )

    inspect_reel_voice(slug, fast=False)

    meta_file = (
        assets_dir.parent / "meta.json"
        if assets_dir
        else ((proj.parent.parent / "meta.json") if (proj.name == "build" and proj.parent.name == "assets") else (proj / "meta.json"))
    )
    meta_data = {}
    if meta_file.is_file():
        try:
            meta_data = json.loads(meta_file.read_text(encoding="utf-8"))
        except Exception:
            meta_data = {}
    meta_data["voice_mode"] = "video"
    cta_audio_meta = {
        "instagram": bool(res["has_ig_cta"]),
        "other": bool(res["has_other_cta"]),
    }
    if res["ig_start_sec"] is not None:
        cta_audio_meta["instagram_start_sec"] = res["ig_start_sec"]
    meta_data["cta_audio"] = cta_audio_meta
    meta_data["speaker_video"] = res["speaker_video"]
    meta_data["skin"] = ""
    meta_file.parent.mkdir(parents=True, exist_ok=True)
    meta_file.write_text(json.dumps(meta_data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    char_cfg_p = proj / "char_config.json"
    if char_cfg_p.is_file():
        try:
            char_cfg = json.loads(char_cfg_p.read_text(encoding="utf-8"))
            char_cfg["enabled"] = False
            char_cfg_p.write_text(json.dumps(char_cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        except Exception:
            pass

    studio_workflow.workflow(slug, proj, "voice")
    print(f"[OK] Видео спикера импортировано для '{slug}' (аудио извлечено, кадрирование zoom={res['speaker_video']['zoom']}, pos_y={res['speaker_video']['pos_y']}%).")


def init_notion(json_file: str, slug: str | None = None, no_char: bool = False):
    py = get_python_bin()
    nb_py = ROOT_DIR / "scripts" / "notion_bridge.py"
    cmd = [py, str(nb_py), json_file]
    if slug:
        cmd.extend(["--slug", slug])
    if no_char:
        cmd.append("--no-char")
    subprocess.run(cmd, check=True)


def find_reel_cover(slug: str) -> Path | None:
    output = export_dir(slug)
    assets_d = resolve_assets_dir(slug)
    candidates = [
        output / f"{slug}_cover.png",
        output / "cover_9x16.png",
    ]
    if assets_d:
        candidates.extend([assets_d / "cover_9x16.png", assets_d / f"{slug}_cover.png"])
    for c in candidates:
        if c.is_file():
            return c
    return None


def _extract_cover_scene_context(slug: str, meta_cfg: dict, assets_d: Path | None) -> str:
    """Возвращает явное описание сцены обложки из scene-plan.json (если задано); иначе cover_plan.mjs строит сюжет сам."""
    proj = resolve_proj_dir(slug)
    plan_candidates = [
        proj / "scene-plan.json",
        assets_d / "scene-plan.json" if assets_d else None,
        assets_d / "build" / "scene-plan.json" if assets_d else None,
    ]
    for pc in plan_candidates:
        if pc and pc.is_file():
            try:
                plan = json.loads(pc.read_text(encoding="utf-8"))
                cover_cfg = plan.get("cover")
                if isinstance(cover_cfg, dict) and str(cover_cfg.get("scene") or "").strip():
                    return str(cover_cfg.get("scene") or "").strip()
                break
            except Exception:
                pass
    return ""


def _render_after_cover(slug: str, build: Path | None = None) -> None:
    proj = build if (build and build.is_dir()) else resolve_proj_dir(slug)
    policy = resolve_release_platforms(proj) if proj.is_dir() else {"single_version": False, "primary_platform": "instagram"}
    if policy["single_version"]:
        primary = policy["primary_platform"]
        out_vid = export_dir(slug) / f"{slug}_{primary}.mp4"
        if not out_vid.is_file():
            render_reel(slug, platform=primary)
        else:
            print(f"[OK] Выпуск одноверсионный ({primary}) — 2-я видеоверсия не требуется.")
    else:
        render_reel(slug, platform="all")


def generate_reel_cover(
    name: str,
    headline: str = "",
    subtitle: str = "",
    scene: str = "",
    prompt: str = "",
    bg: str = "auto",
    layout: str = "auto",
    pose: str = "none",
    ref: str = "",
    outfit: str = "auto",
    no_ref: bool = True,
    with_char: bool = False,
    import_path: str | None = None,
    kie: bool | None = None,
    prompt_only: bool = False,
    render_after: bool = False,
):
    slug = Path(name).name
    output = export_dir(slug)
    assets_d = resolve_assets_dir(slug) or (output / "assets")
    meta_file = output / "meta.json"
    meta_cfg = {}
    if meta_file.is_file():
        try:
            meta_cfg = json.loads(meta_file.read_text(encoding="utf-8"))
        except Exception:
            pass

    plan_data = {}
    for pc in (
        resolve_proj_dir(slug) / "scene-plan.json",
        assets_d / "scene-plan.json",
        output / "scene-plan.json",
    ):
        if pc.is_file():
            try:
                plan_data = json.loads(pc.read_text(encoding="utf-8"))
                break
            except Exception:
                pass
    plan_cover = plan_data.get("cover") if isinstance(plan_data.get("cover"), dict) else {}

    outfit_val = outfit
    if not outfit_val or outfit_val == "auto":
        outfit_val = plan_data.get("outfit") or meta_cfg.get("outfit", "turtleneck")
    outfit_val = str(outfit_val or "turtleneck").lower().strip()

    explicit_char = bool(with_char) or (pose not in ("", "none", "auto")) or (ref not in ("", "none", "auto"))
    effective_no_ref = bool(no_ref) and not explicit_char
    if not effective_no_ref and (not ref or ref == "auto"):
        from studio_client import portrait_path
        from sync_design_system import style_for_build
        portrait = portrait_path(style_for_build(resolve_proj_dir(slug)))
        if portrait:
            ref = str(portrait / "mouth_0.png")
    title = meta_cfg.get("title") or plan_data.get("title") or slug
    if not headline:
        explicit_hl = (
            plan_cover.get("headline")
            or plan_data.get("cover_headline")
            or meta_cfg.get("cover_headline")
            or meta_cfg.get("headline")
            or ""
        )
        if explicit_hl:
            headline = strip_emojis(str(explicit_hl)).upper()
    if not subtitle and plan_cover.get("subtitle"):
        subtitle = strip_emojis(str(plan_cover.get("subtitle"))).strip()
    if not scene and import_path is None:
        scene = _extract_cover_scene_context(slug, meta_cfg, assets_d)

    cover_assets = assets_d / "cover_9x16.png"
    cover_export = output / f"{slug}_cover.png"
    os.environ["PATH"] = f"/opt/homebrew/bin:/usr/local/bin:{os.environ.get('PATH', '')}"
    tool_js = str(ROOT_DIR / "tools" / "chatgpt_generator" / "manual_cover.mjs")
    base_cmd = [
        "node",
        tool_js,
        "--slug", slug,
        "--dest", str(assets_d),
        "--out", str(cover_assets),
        "--title", title,
        "--bg", bg or "auto",
        "--layout", layout,
        "--pose", "none" if effective_no_ref else pose,
        "--outfit", outfit_val,
    ]
    if headline:
        base_cmd.extend(["--headline", headline])
    if effective_no_ref:
        base_cmd.append("--no-ref")
    else:
        if with_char:
            base_cmd.append("--with-char")
        if ref:
            base_cmd.extend(["--ref", ref])
    if subtitle:
        base_cmd.extend(["--subtitle", subtitle])
    if scene:
        base_cmd.extend(["--scene", scene])
    if prompt:
        base_cmd.extend(["--prompt", prompt])

    if import_path is not None:
        imp_cmd = list(base_cmd)
        if import_path == "__AUTO__":
            imp_cmd.append("--import")
        else:
            imp_cmd.extend(["--import", import_path])
        subprocess.run(imp_cmd, check=True)
        if cover_assets.is_file():
            shutil.copy2(cover_assets, cover_export)
            proj_dir = resolve_proj_dir(slug)
            if (proj_dir / "studio-approvals.json").is_file():
                from studio_workflow import set_skip_cover
                set_skip_cover(slug, proj_dir, False)
            print(f"[OK] Обложка импортирована и сохранена: {cover_export}")
        if render_after and cover_export.is_file():
            _render_after_cover(slug, resolve_proj_dir(slug))
        return

    subprocess.run(base_cmd, check=True)

    from studio_client import env_value, gif_mode
    want_kie = (kie is True) or (kie is None and not prompt_only and gif_mode() == "kie")
    if not want_kie:
        return

    if not env_value("KIE_API_KEY"):
        if kie is True:
            raise ValueError("Укажите рабочий KIE_API_KEY в разделе «Настройки» -> «Ключи и боты».")
        print("[WARN] Включён автоматический режим Kie.ai, но KIE_API_KEY не настроен — используйте сохранённый промпт для ручной загрузки.")
        return

    cover_meta_path = assets_d / "cover-inbox" / "meta.json"
    cover_meta = {}
    if cover_meta_path.is_file():
        try:
            cover_meta = json.loads(cover_meta_path.read_text(encoding="utf-8"))
        except Exception:
            pass
    actual_prompt = prompt or cover_meta.get("prompt") or ""
    ref_p_str = str(cover_meta.get("ref_path") or "").strip()
    ref_p = Path(ref_p_str) if ref_p_str else None
    kie_out = assets_d / "cover-inbox" / "cover_kie.png"

    from kie_cover import generate_cover_via_kie
    generate_cover_via_kie(slug, actual_prompt, kie_out, ref_path=ref_p)
    subprocess.run([*base_cmd, "--import", str(kie_out)], check=True)
    if cover_assets.is_file():
        shutil.copy2(cover_assets, cover_export)
        proj_dir = resolve_proj_dir(slug)
        if (proj_dir / "studio-approvals.json").is_file():
            from studio_workflow import set_skip_cover
            set_skip_cover(slug, proj_dir, False)
        print(f"[OK] Обложка Kie.ai сохранена: {cover_export}")
    if render_after and cover_export.is_file():
        _render_after_cover(slug, resolve_proj_dir(slug))


def send_reel_telegram(
    name: str,
    caption: str = "",
    platform: str = "all",
    with_cover: bool = True,
    token: str | None = None,
    chat_id: str | None = None,
    thread_id: int | None = None,
):
    slug = Path(name).name
    proj = resolve_proj_dir(slug)
    py = get_python_bin()
    tg_py = ROOT_DIR / "scripts" / "telegram_sender.py"
    output = export_dir(slug)

    approval = None
    if (proj / "studio-approvals.json").is_file():
        from studio_workflow import workflow

        approval = workflow(slug, proj)
        if approval["approved"]["final"] and approval["singleVersion"] and platform == "all":
            platform = "single" if approval.get("mode") == "no_cta" else approval["primaryPlatform"]
            with_cover = bool(approval.get("needsCover"))

    from publish_metadata import metadata
    meta_cfg = metadata(slug, proj, save=True)

    script_cfg = {}
    cfg_file = proj / "script.json"
    if cfg_file.exists():
        try:
            with open(cfg_file, "r", encoding="utf-8") as f:
                script_cfg = json.load(f)
        except Exception:
            pass

    reel_title = strip_emojis(meta_cfg.get("title") or script_cfg.get("title") or slug)
    meta_descs = meta_cfg.get("descriptions", {})
    meta_titles = meta_cfg.get("titles", {})
    base_desc = script_cfg.get("description", "")
    cta_cfg = script_cfg.get("cta", {})

    def strip_comment_cta(text: str) -> str:
        lines = [line.strip() for line in text.strip().split("\n") if line.strip()]
        if not lines:
            return ""
        last_line = lines[-1].lower()
        if any(w in last_line for w in ["комментар", "напиши", "директ", "direct", "слово"]):
            lines.pop()
        return "\n\n".join(lines)

    def resolve_clean_desc(plat_key: str) -> str:
        if caption:
            return normalize_platform_description(caption, plat_key)
        if meta_descs.get(plat_key):
            return normalize_platform_description(meta_descs[plat_key], plat_key)

        plat_cta = cta_cfg.get(plat_key, {})
        cta_text = plat_cta.get("text", "") if isinstance(plat_cta, dict) else str(plat_cta or "")

        if plat_key == "instagram":
            desc = base_desc
            if cta_text and cta_text.lower() not in desc.lower():
                desc = f"{desc}\n\n{cta_text}".strip()
        elif plat_key in ("youtube", "tiktok"):
            clean_desc = strip_comment_cta(base_desc)
            desc = f"{clean_desc}\n\n{cta_text}".strip() if clean_desc else cta_text
        else:
            desc = base_desc
        return normalize_platform_description(desc, plat_key)

    label_map = {
        "instagram": "INSTAGRAM REELS",
        "other": "YOUTUBE SHORTS / TIKTOK",
        "clean": "ВЕРСИЯ БЕЗ CTA",
        "youtube": "YOUTUBE SHORTS",
        "tiktok": "TIKTOK",
        "single": "РОЛИК 9:16",
    }

    pub_date_raw = meta_cfg.get("date")
    if not pub_date_raw:
        import re as _re
        m_date = _re.search(r"(\d{4}-\d{2}-\d{2})", str(output))
        if m_date:
            pub_date_raw = m_date.group(1)
    pub_date_fmt = format_publish_date(pub_date_raw)

    platforms_to_send = []
    if platform == "all":
        has_other = (output / f"{slug}_other.mp4").exists()
        has_ig = (output / f"{slug}_instagram.mp4").exists()
        has_clean = (output / f"{slug}_clean.mp4").exists()
        if has_other or has_ig:
            if has_ig:
                platforms_to_send.append("instagram")
            if has_other:
                platforms_to_send.append("other")
            if has_clean:
                platforms_to_send.append("clean")
        if not platforms_to_send:
            has_legacy = any((output / f"{slug}_{p}.mp4").exists() for p in ["instagram", "youtube", "tiktok"])
            platforms_to_send = ["instagram", "youtube", "tiktok"] if has_legacy else ["single"]
    elif "," in platform:
        alias = {"ig": "instagram", "yt": "youtube", "tt": "tiktok", "no_cta": "clean"}
        platforms_to_send = [alias.get(x.strip().lower(), x.strip().lower()) for x in platform.split(",") if x.strip()]
    elif platform == "single":
        platforms_to_send = ["single"]
    elif platform in ("clean", "no_cta"):
        platforms_to_send = ["clean"]
    elif platform in ("other",):
        platforms_to_send = ["other"]
    elif platform in ("youtube", "yt"):
        platforms_to_send = ["youtube"]
    elif platform in ("tiktok", "tt"):
        platforms_to_send = ["tiktok"]
    else:
        platforms_to_send = ["instagram"]

    def run_tg_cmd(base_cmd: list[str]) -> None:
        full = list(base_cmd)
        if token:
            full.extend(["--token", token])
        if chat_id:
            full.extend(["--chat-id", str(chat_id)])
        if thread_id:
            full.extend(["--thread-id", str(thread_id)])
        res = subprocess.run(full)
        if res.returncode != 0:
            raise subprocess.CalledProcessError(res.returncode, base_cmd)

    if with_cover:
        cover_path = find_reel_cover(slug)
        if cover_path:
            cover_cap = f"<b>ОБЛОЖКА 9:16</b> · {html.escape(pub_date_fmt)}" if pub_date_fmt else "<b>ОБЛОЖКА 9:16</b>"
            print(f"Отправка обложки 9:16 в Telegram ({cover_path.name})...")
            run_tg_cmd([py, str(tg_py), "--photo", str(cover_path), "--caption", cover_cap])

    thumb_file = output / f"{slug}_contact_sheet.jpg"
    thumb_path = str(thumb_file) if thumb_file.exists() else None

    for p in platforms_to_send:
        if p == "single":
            target_vid = output / f"{slug}.mp4"
            if not target_vid.exists():
                target_vid = proj / "out" / "final_reel.mp4"
        else:
            target_vid = output / f"{slug}_{p}.mp4"
            if not target_vid.exists():
                target_vid = output / f"{slug}.mp4"

        if not target_vid.exists():
            print(f"[WARN] Видео для платформы '{p}' не найдено: {target_vid}, пропускаем.")
            continue

        label = label_map.get(p, p.upper())
        slot_str = format_publish_slot(pub_date_raw, p, meta_cfg)
        clean_desc = resolve_clean_desc(p)
        video_caption = f"<b>{html.escape(label)}</b> · {html.escape(slot_str)}" if slot_str else f"<b>{html.escape(label)}</b>"

        header_slot = f"{html.escape(label)} · {html.escape(slot_str)}" if slot_str else html.escape(label)
        if p == "other":
            desc_yt = resolve_clean_desc("youtube")
            desc_tt = resolve_clean_desc("tiktok")
            raw_yt_title = strip_emojis(meta_titles.get("youtube") or "")
            raw_yt_title = re.sub(r"\s*#shorts\b", "", raw_yt_title, flags=re.IGNORECASE).strip()
            yt_title = raw_yt_title or build_youtube_title(reel_title, desc_yt or clean_desc)
            yt_slot = format_publish_slot(pub_date_raw, "youtube", meta_cfg)
            tt_slot = format_publish_slot(pub_date_raw, "tiktok", meta_cfg)
            yt_hdr = f"YOUTUBE SHORTS · {html.escape(yt_slot)}" if yt_slot else "YOUTUBE SHORTS"
            tt_hdr = f"TIKTOK · {html.escape(tt_slot)}" if tt_slot else "TIKTOK"
            follow_html = (
                f"<b>{yt_hdr}</b>\n"
                f"<b>Заголовок:</b> <code>{html.escape(yt_title)}</code>\n"
                f"<pre>{html.escape(desc_yt or clean_desc)}</pre>\n\n"
                f"<b>{tt_hdr}</b>\n"
                f"<pre>{html.escape(desc_tt or clean_desc)}</pre>"
            )
        elif p == "youtube":
            raw_yt_title = strip_emojis(meta_titles.get("youtube") or "")
            raw_yt_title = re.sub(r"\s*#shorts\b", "", raw_yt_title, flags=re.IGNORECASE).strip()
            yt_title = raw_yt_title or build_youtube_title(reel_title, clean_desc)
            follow_html = (
                f"<b>{header_slot}</b>\n\n"
                f"<b>Заголовок</b>\n"
                f"<code>{html.escape(yt_title)}</code>\n\n"
                f"<b>Описание</b>\n"
                f"<pre>{html.escape(clean_desc)}</pre>"
            )
        elif p == "single":
            desc_ig = resolve_clean_desc("instagram")
            desc_yt = resolve_clean_desc("youtube")
            desc_tt = resolve_clean_desc("tiktok")
            raw_yt_title = strip_emojis(meta_titles.get("youtube") or "")
            raw_yt_title = re.sub(r"\s*#shorts\b", "", raw_yt_title, flags=re.IGNORECASE).strip()
            yt_title = raw_yt_title or build_youtube_title(reel_title, desc_yt or clean_desc)
            ig_slot = format_publish_slot(pub_date_raw, "instagram", meta_cfg)
            yt_slot = format_publish_slot(pub_date_raw, "youtube", meta_cfg)
            tt_slot = format_publish_slot(pub_date_raw, "tiktok", meta_cfg)
            ig_hdr = f"INSTAGRAM REELS · {html.escape(ig_slot)}" if ig_slot else "INSTAGRAM REELS"
            yt_hdr = f"YOUTUBE SHORTS · {html.escape(yt_slot)}" if yt_slot else "YOUTUBE SHORTS"
            tt_hdr = f"TIKTOK · {html.escape(tt_slot)}" if tt_slot else "TIKTOK"
            blocks = []
            if desc_ig or clean_desc:
                blocks.append(f"<b>{ig_hdr}</b>\n<pre>{html.escape(desc_ig or clean_desc)}</pre>")
            blocks.append(
                f"<b>{yt_hdr}</b>\n"
                f"<b>Заголовок:</b> <code>{html.escape(yt_title)}</code>\n"
                f"<pre>{html.escape(desc_yt or clean_desc)}</pre>"
            )
            if desc_tt or clean_desc:
                blocks.append(f"<b>{tt_hdr}</b>\n<pre>{html.escape(desc_tt or clean_desc)}</pre>")
            follow_html = "\n\n".join(blocks)
        else:
            follow_html = (
                f"<b>{header_slot} · Описание</b>\n"
                f"<pre>{html.escape(clean_desc)}</pre>"
            )

        plat_thumb = output / f"{slug}_{p}_contact_sheet.jpg"
        if not plat_thumb.exists():
            plat_thumb = output / f"{slug}_contact_sheet.jpg"
        cur_thumb = str(plat_thumb) if plat_thumb.exists() else thumb_path

        if p == "clean":
            video_caption = f"<b>{html.escape(label)}</b> · {html.escape(pub_date_fmt)}" if pub_date_fmt else f"<b>{html.escape(label)}</b>"
            print(f"Отправка в Telegram: {label} ({target_vid.name})...")
            cmd = [py, str(tg_py), "--video", str(target_vid), "--caption", video_caption]
            if cur_thumb:
                cmd.extend(["--thumb", cur_thumb])
            run_tg_cmd(cmd)
            continue

        with tempfile.NamedTemporaryFile("w", encoding="utf-8", suffix=".html", delete=False) as tf:
            tf.write(follow_html)
            follow_file = tf.name

        try:
            print(f"Отправка в Telegram: {label} ({target_vid.name})...")
            cmd = [py, str(tg_py), "--video", str(target_vid), "--caption", video_caption, "--follow-up-file", follow_file]
            if cur_thumb:
                cmd.extend(["--thumb", cur_thumb])
            run_tg_cmd(cmd)
        finally:
            try:
                Path(follow_file).unlink(missing_ok=True)
            except Exception:
                pass

    sent_set = set(platforms_to_send)
    is_full_delivery = (
        {"instagram", "other"}.issubset(sent_set)
        or {"instagram", "tiktok", "youtube"}.issubset(sent_set)
        or (approval and approval["singleVersion"] and bool(sent_set & {approval["primaryPlatform"], "single"}))
    )
    if is_full_delivery:
        meta_file = output / "meta.json"
        if meta_file.is_file():
            try:
                mdata = json.loads(meta_file.read_text(encoding="utf-8"))
                mdata["status"] = "Создано"
                meta_file.write_text(json.dumps(mdata, ensure_ascii=False, indent=2), encoding="utf-8")
                print(f"[OK] Статус выпуска в meta.json обновлен: 'Создано'")
            except Exception:
                pass
        # Синхронизируем доставку в studio-approvals.json
        build_dir = output / "assets" / "build"
        if not build_dir.is_dir():
            build_dir = output / "build"
        receipt = build_dir / "studio-approvals.json"
        if receipt.is_file():
            try:
                saved = json.loads(receipt.read_text(encoding="utf-8"))
                if saved.get("final"):
                    saved["delivered"] = saved["final"]
                    receipt.write_text(json.dumps(saved, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
            except Exception:
                pass


def test_telegram():
    py = get_python_bin()
    tg_py = ROOT_DIR / "scripts" / "telegram_sender.py"
    subprocess.run([py, str(tg_py), "test"], check=True)


def doctor_system():
    doctor_script = ROOT_DIR / "scripts" / "doctor.py"
    py_bin = get_python_bin()
    subprocess.run([py_bin, str(doctor_script)])


def sync_style():
    py = get_python_bin()
    sync_py = ROOT_DIR / "scripts" / "sync_design_system.py"
    subprocess.run([py, str(sync_py)], check=True)


def setup_system():
    setup_script = ROOT_DIR / "setup.sh"
    subprocess.run(["bash", str(setup_script)])


def main():
    parser = argparse.ArgumentParser(description="Менеджер роликов Flow Reels")
    subparsers = parser.add_subparsers(dest="command")

    # list
    subparsers.add_parser("list", help="Показать все ролики и их статус")

    materials_p = subparsers.add_parser("materials", help="Подготовить субтитры, сцены и промпты GIF")
    materials_p.add_argument("name")
    calibration_p = subparsers.add_parser("calibration", help="Проверка и утверждение тестового ролика")
    calibration_p.add_argument("name", nargs="?")
    calibration_p.add_argument("--format", choices=["tactile", "explainer"], default="tactile")
    calibration_p.add_argument("--script", type=Path, help="Текст к своей тестовой озвучке")
    operation = calibration_p.add_mutually_exclusive_group(required=True)
    operation.add_argument("--demo", action="store_true", help="Создать тест с озвучкой и текстом из комплекта")
    operation.add_argument("--audio", type=Path, help="Создать тест со своей озвучкой и текстом из --script")
    operation.add_argument("--refresh-style", action="store_true")
    operation.add_argument("--with-gifs", action="store_true", help="Перейти к проверке GIF по настройкам студии")
    operation.add_argument("--approve", metavar="RULES")
    qa_p = subparsers.add_parser("visual-qa", help="Зафиксировать визуальную проверку готового MP4")
    qa_p.add_argument("name")
    qa_p.add_argument("--notes", required=True)
    qa_p.add_argument("--platform", choices=["instagram", "other", "youtube", "tiktok"], action="append")
    metadata_p = subparsers.add_parser("metadata", help="Подготовить заголовки и описания выпуска")
    metadata_p.add_argument("name")
    next_p = subparsers.add_parser("next", help="Показать следующий шаг по материалам выпуска")
    next_p.add_argument("name")
    next_p.add_argument("--single-version", action="store_true", help="Утвердить и выпустить только Instagram")
    next_p.add_argument("--no-cover", "--skip-cover", dest="no_cover", action="store_true", help="Пропустить обложку 9:16 (собрать 2-ю версию и утвердить финал без превью)")
    next_p.add_argument("--approve", choices=["voice", "draft", "final", "delivered"], help="Зафиксировать явное утверждение клиента")

    # new
    new_p = subparsers.add_parser("new", help="Создать новый ролик в reels/")
    new_p.add_argument("name", help="Название/slug ролика (например: ai-tips)")
    new_p.add_argument(
        "--format",
        choices=["tactile", "explainer"],
        default=None,
        help="Формат ролика: tactile (ризограф 1080x1920), explainer (Remotion UI-рельс)",
    )
    new_p.add_argument(
        "--date",
        default=None,
        help="Дата выпуска YYYY-MM-DD (по умолчанию сегодня)",
    )
    new_p.add_argument(
        "--no-char",
        action="store_true",
        help="Отключить персонажа (режим чистой инфографики)",
    )

    # dev (studio)
    dev_p = subparsers.add_parser("dev", help="Интерактивная студия предпросмотра со скраббингом")
    dev_p.add_argument("name", help="Имя проекта")

    # check (QA)
    check_p = subparsers.add_parser("check", help="Проверка верстки, перекрытий и шрифтов")
    check_p.add_argument("name", help="Имя проекта")

    # clean
    clean_p = subparsers.add_parser("clean", help="Очистить временные кадры и мусор")
    clean_p.add_argument("name", nargs="?", default=None, help="Имя проекта")
    clean_p.add_argument(
        "--all", action="store_true", help="Очистить все ролики в папке reels/"
    )

    # render
    render_p = subparsers.add_parser("render", help="Собрать готовый ролик (Instagram, Остальные и версия без CTA)")
    render_p.add_argument("name", help="Имя проекта")
    render_p.add_argument(
        "--platform",
        choices=["all", "instagram", "other", "clean", "no_cta", "youtube", "tiktok", "ig", "yt", "tt"],
        default=None,
        help="Целевая платформа (по умолчанию основная платформа выпуска)",
    )
    render_p.add_argument(
        "--no-cover", "--skip-cover",
        dest="no_cover",
        action="store_true",
        help="Собрать 2-ю версию без обложки 9:16",
    )

    # preview
    prev_p = subparsers.add_parser("preview", help="Быстрый превью стоп-кадров")
    prev_p.add_argument("name", help="Имя проекта")
    prev_p.add_argument("frames", nargs="?", default="60", help="Номера кадров через запятую")

    # storyboard & scene review
    sb_p = subparsers.add_parser("storyboard", help="Сгенерировать раскадровку contact_sheet и крупный посценный лист scene_review")
    sb_p.add_argument("name", help="Имя проекта")
    sb_p.add_argument("--review-only", action="store_true", help="Только крупный посценный лист scene_review.jpg")
    sb_p.add_argument("--interval", type=float, default=1.0, help="Шаг раскадровки в секундах (по умолчанию 1.0s)")

    # voice
    voice_p = subparsers.add_parser("voice", help="Озвучить ролик через Lumean или ElevenLabs")
    voice_p.add_argument("name", help="Имя проекта (reels/<slug>)")
    voice_p.add_argument("text", nargs="?", help="Текст или путь к файлу (по умолчанию voice-script.txt проекта)")
    voice_p.add_argument("--template", default=None, help="Выбрать Lumean и указать имя шаблона")
    voice_p.add_argument("--cta-only", action="store_true", help="Синтезировать только персональные CTA для YouTube/TikTok")
    voice_p.add_argument("--with-cta", action="store_true", help="Синтезировать персональные CTA вместе с основным голосом (по умолчанию отложено до финала)")
    voice_p.add_argument("--with-qa", action="store_true", help="Сразу рассчитать пословные таймкоды Whisper ASR (по умолчанию отложено до верстки/рендера)")
    voice_p.add_argument("--force", action="store_true", help="Принудительный синтез в обход блокировок линтера текста")
    voice_p.add_argument("--lint-only", action="store_true", help="Только проверить текст сценария без вызова API")

    # prep-voice
    prep_v_p = subparsers.add_parser("prep-voice", help="Автоматическая подготовка текста диктора (числа словами, ёфикация, транскрипции)")
    prep_v_p.add_argument("name", help="Имя проекта (reels/<slug>)")
    prep_v_p.add_argument("--force", action="store_true", help="Перезаписать существующий voice-script.txt")

    # lint-voice
    lint_p = subparsers.add_parser("lint-voice", help="Семантический аудит дикторского текста перед озвучкой")
    lint_p.add_argument("name", help="Имя проекта или путь к файлу сценария")
    lint_p.add_argument("--strict", action="store_true", help="Считать предупреждения ошибками")

    # plan
    plan_p = subparsers.add_parser("plan", help="Сгенерировать или проверить scene-plan.json")
    plan_p.add_argument("name", help="Имя проекта")
    plan_p.add_argument("--init", action="store_true", help="Сгенерировать каркас из words.json")
    plan_p.add_argument("--validate", action="store_true", help="Проверить существующий scene-plan.json")
    plan_p.add_argument("--sync-gifs", action="store_true", help="Скопировать готовые GIF из библиотеки в проект")

    # learn
    learn_p = subparsers.add_parser("learn", help="Система самообучения на правках (memory/)")
    learn_p.add_argument("--list", action="store_true", help="Показать накопленные правила и словарь")
    learn_p.add_argument("--rule", default="", help="Новое правило для сохранения")
    learn_p.add_argument("--category", default="layout", choices=["voice", "prompts_gif", "layout", "captions", "timing", "sfx", "cta", "notion"])
    learn_p.add_argument("--severity", default="high", choices=["critical", "high", "normal"])
    learn_p.add_argument("--source", default="user_feedback", help="Источник правки")
    learn_p.add_argument("--pronounce", nargs=2, metavar=("WORD", "SPOKEN"), help="Добавить правило ударения/произношения")
    learn_p.add_argument("--kind", default="stress_overrides", choices=["abbreviations", "stress_overrides", "yo_fixes"])

    # inspect
    inspect_p = subparsers.add_parser("inspect", help="Voice QA (Whisper сверка + words.json + паузы)")
    inspect_p.add_argument("name", help="Имя проекта")
    inspect_p.add_argument("--fast", action="store_true", help="Только анализ пауз без Whisper")

    # import-voice
    iv_p = subparsers.add_parser("import-voice", help="Импорт готовой озвучки (+ раздельные CTA для IG/YT/TT) и снятие words.json")
    iv_p.add_argument("name", help="Имя проекта")
    iv_p.add_argument("--main", required=True, help="Путь к основной озвучке (или полной, если без --ig)")
    iv_p.add_argument("--ig", default=None, help="Путь к аудиофайлу CTA для Instagram (склеится в конец voice.wav)")
    iv_p.add_argument("--yt", default=None, help="Путь к аудиофайлу CTA для YouTube Shorts")
    iv_p.add_argument("--tt", default=None, help="Путь к аудиофайлу CTA для TikTok и Ещё")
    iv_p.add_argument("--other", default=None, help="Общий аудиофайл CTA для YouTube, TikTok и Ещё")

    # import-video
    ivid_p = subparsers.add_parser("import-video", help="Импорт реального видео спикера (+ опциональные видео CTA) с извлечением аудио и кадрированием")
    ivid_p.add_argument("name", help="Имя проекта")
    ivid_p.add_argument("--main", required=True, help="Путь к основному видео спикера")
    ivid_p.add_argument("--ig", default=None, help="Путь к видео CTA для Instagram")
    ivid_p.add_argument("--other", default=None, help="Путь к видео CTA для YouTube Shorts / TikTok")
    ivid_p.add_argument("--zoom", type=float, default=1.0, help="Масштаб кадрирования (1.0..3.0)")
    ivid_p.add_argument("--pos-x", type=float, default=50.0, help="Горизонтальная позиция (0..100)")
    ivid_p.add_argument("--pos-y", type=float, default=22.0, help="Вертикальная позиция (0..100)")

    # init-notion
    notion_p = subparsers.add_parser("init-notion", help="Создать выпуск по JSON-записи из Notion")
    notion_p.add_argument("json_file", help="JSON файл (или '-' для stdin)")
    notion_p.add_argument("--slug", default=None, help="Явный slug проекта")
    notion_p.add_argument("--no-char", action="store_true", help="Отключить персонажа")

    # telegram send
    tg_p = subparsers.add_parser("telegram", help="Отправить ролик(и) и обложку в Telegram")
    tg_p.add_argument("name", help="Имя проекта (reels/<slug>)")
    tg_p.add_argument("--caption", default="", help="Текст описания/поста")
    tg_p.add_argument(
        "--platform",
        choices=["all", "single", "instagram", "other", "youtube", "tiktok", "ig", "yt", "tt", "instagram,other", "instagram,youtube,tiktok"],
        default="all",
        help="Отправить обе версии (Instagram и Остальные) или конкретную платформу",
    )
    tg_p.add_argument("--no-cover", action="store_true", help="Не отправлять обложку 9:16")

    # cover (9:16 cover prompt builder & importer)
    cov_p = subparsers.add_parser("cover", help="Подготовить промпт/сгенерировать обложку 9:16 или импортировать готовый файл")
    cov_p.add_argument("name", help="Имя проекта (slug)")
    cov_p.add_argument("--headline", default="", help="Крупный заголовок на обложке (кириллица, полная цепляющая фраза)")
    cov_p.add_argument("--subtitle", default="", help="Вторая строка/бейдж на обложке")
    cov_p.add_argument("--scene", default="", help="Описание сцены/метафоры для обложки")
    cov_p.add_argument("--bg", choices=["auto", "paper", "white", "dark", "red", "accent"], default="auto", help="Фон обложки (по умолчанию auto — подбирается под цвет ролика)")
    cov_p.add_argument("--layout", choices=["auto", "hero_object", "split_vs", "ui_focus", "macro_type", "editorial_action", "bento_duo"], default="auto", help="Архетип композиции обложки (auto чередует без повторов)")
    cov_p.add_argument("--pose", choices=["none", "auto", "side_lean", "laptop_desk", "arms_crossed", "holding_prop", "thinking_chin", "corner_cameo"], default="none", help="Поза персонажа (по умолчанию none — строго без персонажа)")
    cov_p.add_argument("--ref", default="", help="Референс персонажа (только при --with-char / явной позе)")
    cov_p.add_argument("--no-ref", action="store_true", help="Сформировать промпт без персонажа (режим по умолчанию)")
    cov_p.add_argument("--with-char", action="store_true", help="Явно добавить персонажа на обложку (вопреки правилу без персонажа)")
    cov_p.add_argument("--outfit", choices=["auto", "turtleneck", "shirt", "hoodie", "bomber"], default="auto", help="Стиль одежды персонажа (если включён --with-char)")
    cov_p.add_argument("--prompt", default="", help="Полный кастомный промпт")
    cov_p.add_argument("--kie", action="store_true", help="Сгенерировать обложку через Kie.ai API принудительно")
    cov_p.add_argument("--prompt-only", action="store_true", help="Только подготовить и вывести промпт без вызова Kie.ai")
    cov_p.add_argument("--render", action="store_true", help="После импорта/генерации обложки сразу собрать 2-ю версию (--platform all)")
    cov_p.add_argument("--import", dest="import_cover", nargs="?", const="__AUTO__", default=None, help="Импортировать готовую обложку (путь к файлу или автопоиск в cover-inbox)")

    # tg-test
    subparsers.add_parser("tg-test", help="Проверить подключение Telegram бота")

    # doctor
    subparsers.add_parser("doctor", help="Диагностика окружения, зависимостей и ключей доступа")

    # setup
    subparsers.add_parser("setup", help="Автоматическая установка зависимостей и инициализация окружения")

    # sync-style
    subparsers.add_parser("sync-style", help="Синхронизировать цвета и стиль из design-system.json в оба шаблона")

    style_p = subparsers.add_parser("studio", aliases=["style"], help="Открыть панель роликов и настройки")
    style_p.add_argument("--port", type=int, default=8765, help="Локальный порт сервера (по умолчанию 8765)")
    style_p.add_argument("--no-open", action="store_true", help="Не открывать браузер автоматически")
    style_p.add_argument("--finish-setup", action="store_true", help="Отметить первичную настройку завершённой")

    character_p = subparsers.add_parser("character", help="Подключить персонажа для новых роликов")
    character_source = character_p.add_mutually_exclusive_group(required=True)
    character_source.add_argument("--import", dest="portrait_file", type=Path, help="Файл портрета")
    character_source.add_argument("--poses", nargs=4, type=Path, metavar="IMAGE", help="Четыре позы с автокалибровкой")
    character_source.add_argument("--reset", action="store_true", help="Вернуть стартового персонажа")
    character_p.add_argument("--name", metavar="SKIN", help="Название скина для --poses")
    character_p.add_argument("--adjustments", type=Path, help="JSON с четырьмя поправками для --poses")
    character_p.add_argument("--mouth", nargs=4, type=float, metavar=("X1", "Y1", "X2", "Y2"),
                             help="Координаты двух уголков рта от 0 до 1")

    # pack (clean client delivery archive)
    pack_p = subparsers.add_parser("pack", help="Собрать чистый дистрибутив проекта для передачи клиенту")
    pack_p.add_argument("--out", default="", help="Путь к выходной папке/архиву (по умолчанию ../flow-reels-client-pack)")
    pack_p.add_argument("--zip", action="store_true", help="Дополнительно упаковать в .zip архив")

    # icons
    icons_p = subparsers.add_parser("icons", help="Поиск по локальной библиотеке иконок Lucide (2350+ SVG)")
    icons_p.add_argument("query", nargs="?", default="", help="Ключевое слово (напр. code, bot, mic, загрузка, идея)")

    # outfits
    outfits_p = subparsers.add_parser("outfits", help="Список доступных комплектов одежды персонажа")
    outfits_p.add_argument("--build", action="store_true", help="Сгенерировать 36 спрайтов липсинка для всех доступных комплектов")
    outfits_p.add_argument("--force", action="store_true", help="Принудительная перегенерация существующих спрайтов")

    # outfit (set outfit for a reel)
    outfit_p = subparsers.add_parser("outfit", help="Назначить скин персонажа в ролике (turtleneck, shirt, hoodie, bomber)")
    outfit_p.add_argument("name", help="Имя проекта (slug)")
    outfit_p.add_argument("skin", choices=["turtleneck", "shirt", "hoodie", "bomber"], help="Комплект одежды персонажа")

    # sticker
    st_p = subparsers.add_parser("sticker", help="Подготовить промпты или принять готовые GIF")
    st_source = st_p.add_mutually_exclusive_group(required=True)
    st_source.add_argument("--prompt", help="Описание одного GIF")
    st_source.add_argument("--plan", help="План экранов в JSON")
    st_source.add_argument("--prompts", help="Файл с описаниями квадратных GIF, по одному на строку")
    st_p.add_argument("--check-only", action="store_true", help="Только проверить план")
    st_p.add_argument("--import", dest="import_gifs", action="store_true",
                      help="Импортировать сопоставленные GIF из gif-inbox (нужны --plan и --slug)")
    st_p.add_argument("--name", default="sticker_01", help="Имя GIF для --prompt")
    st_p.add_argument("--style", default="illustration", choices=["illustration", "ui", "photo"])
    st_p.add_argument("--text", default="", help="Точная надпись для --prompt")
    st_p.add_argument("--slug", help="Выпуск для папки gif-inbox")

    gif_p = subparsers.add_parser("gif", help="Сгенерировать GIF выпуска через Kie.ai API")
    gif_p.add_argument("name", help="Имя выпуска (slug)")
    gif_p.add_argument("--regenerate", metavar="ИМЯ_GIF", help="Заменить один GIF из плана")
    gif_p.add_argument("--prompt", help="Новое описание для --regenerate")
    gif_p.add_argument("--ref", nargs="+", metavar="ПУТЬ_ИЛИ_URL",
                       help="Референсные изображения для image-to-image (используется с --regenerate)")

    args = parser.parse_args()

    if args.command in ("list", None):
        list_reels()
    elif args.command == "doctor":
        doctor_system()
    elif args.command == "setup":
        setup_system()
    elif args.command == "sync-style":
        sync_style()
    elif args.command in {"studio", "style"}:
        if args.finish_setup:
            from sync_design_system import atomic_write

            marker = ROOT_DIR / "tools/style_editor/setup-complete.json"
            atomic_write(marker, '{"complete": true}\n')
            print("Первичная настройка завершена.")
            return
        server_py = ROOT_DIR / "scripts" / "style_editor_server.py"
        if not server_py.is_file():
            print("[INFO] Файл сервера студии не найден.")
            return
        py = get_python_bin()
        cmd = [py, str(server_py), "--port", str(args.port)]
        if args.no_open:
            cmd.append("--no-open")
        subprocess.run(cmd, check=False)
    elif args.command == "character":
        from studio_client import set_character, set_skin_from_files

        if args.mouth and not args.portrait_file:
            character_p.error("--mouth используется вместе с --import")
        if args.poses and not args.name:
            character_p.error("Укажите --name для четырёх поз")
        if (args.name or args.adjustments) and not args.poses:
            character_p.error("--name и --adjustments используются вместе с --poses")
        try:
            if args.poses:
                adjustments = json.loads(args.adjustments.read_text()) if args.adjustments else None
                set_skin_from_files(args.name, args.poses, adjustments)
            else:
                set_character(args.portrait_file, args.mouth, args.reset)
        except (OSError, ValueError) as err:
            character_p.exit(1, f"Не удалось сохранить персонажа: {err}\n")
        print("Персонаж сохранён для новых роликов.")
    elif args.command == "pack":
        cmd = ["bash", str(ROOT_DIR / "scripts" / "export_client_pack.sh")]
        if args.out:
            cmd.extend(["--out", args.out])
        if args.zip:
            cmd.append("--zip")
        sys.exit(subprocess.run(cmd).returncode)
    elif args.command == "icons":
        subprocess.run([get_python_bin(), str(ROOT_DIR / "scripts" / "icon_library.py"), "--search", args.query], check=False)
    elif args.command == "outfits":
        py = get_python_bin()
        script = ROOT_DIR / "scripts" / "prepare_character_sprites.py"
        if args.build:
            cmd = [py, str(script), "--all-outfits"]
            if args.force:
                cmd.append("--force")
            subprocess.run(cmd, check=True)
        else:
            subprocess.run([py, str(script), "--list-outfits"], check=True)
    elif args.command == "outfit":
        set_reel_outfit(args.name, args.skin)
    elif args.command == "sticker":
        if args.check_only and (not args.plan or args.import_gifs):
            st_p.error("--check-only требует --plan и используется отдельно от --import")
        if args.import_gifs and not (args.plan and args.slug):
            st_p.error("--import требует --plan и --slug")
        assets_dir = resolve_assets_dir(args.slug) if args.slug else None
        if args.slug and assets_dir is None:
            st_p.error(f"Выпуск '{args.slug}' не найден")
        cmd = ["node", str(ROOT_DIR / "tools/chatgpt_generator/manual_sticker.mjs")]
        if args.plan:
            cmd.extend(["check" if args.check_only or args.import_gifs else "plan", args.plan])
        elif args.prompt is not None:
            if not args.prompt.strip() or not re.fullmatch(r"[a-zA-Z0-9_-]+", args.name):
                st_p.error("Нужны непустой --prompt и имя из латиницы, цифр, дефиса или подчёркивания")
            cmd.extend(["prompt", args.prompt])
        else:
            cmd.extend(["prompts", args.prompts])
        cmd.extend([str(assets_dir) if assets_dir else "", args.name, args.style, args.text])
        rc = subprocess.run(cmd).returncode
        if rc == 0 and args.import_gifs:
            from manual_gifs import import_gifs
            from studio_activity import track
            build = resolve_proj_dir(args.slug)
            with track(args.slug, build, "import-gifs"):
                sys.exit(import_gifs(Path(args.plan), assets_dir, build))
        sys.exit(rc)
    elif args.command == "gif":
        from kie_gifs import generate
        build = resolve_proj_dir(args.name)
        assets = resolve_assets_dir(args.name)
        if not assets or not build.is_dir():
            gif_p.error("Выпуск не найден")
        try:
            generate(args.name, build, assets, args.regenerate, args.prompt, refs=args.ref)
        except (ValueError, OSError, subprocess.SubprocessError) as err:
            gif_p.error(str(err))
    elif args.command == "materials":
        materialize_reel(args.name)
    elif args.command == "calibration" and (args.demo or args.audio):
        from studio_calibration import DEMO, create_from_files
        from studio_preview import releases
        from studio_workflow import workflow
        if args.name or bool(args.script) != bool(args.audio):
            calibration_p.error("Используйте --demo или --audio ФАЙЛ --script ФАЙЛ без имени выпуска")
        audio, script = ((DEMO / "voice.wav", DEMO / "script.txt") if args.demo
                         else (args.audio, args.script))
        try:
            slug = create_from_files(audio, script, args.format)["slug"]
            build = releases()[slug]
            print(f"Тестовый выпуск: {slug}")
            if workflow(slug, build)["step"] == "materials":
                materialize_reel(slug)
            print(workflow(slug, build)["task"])
        except (ValueError, OSError, subprocess.SubprocessError) as err:
            calibration_p.error(str(err))
    elif args.command in {"calibration", "visual-qa", "metadata"}:
        from studio_calibration import approve, enable_gifs, record_review, refresh_style
        from studio_preview import releases
        from publish_metadata import metadata
        if args.command == "calibration" and (not args.name or args.script):
            calibration_p.error("Укажите имя тестового выпуска")
        build = releases().get(args.name)
        if not build:
            parser.error("Выпуск не найден")
        try:
            if args.command == "visual-qa":
                qa_plats = args.platform or (resolve_release_platforms(build)["primary_platform"],)
                record_review(args.name, build, args.notes, qa_plats)
            elif args.command == "metadata":
                print(json.dumps(metadata(args.name, build, save=True), ensure_ascii=False, indent=2))
            elif args.refresh_style:
                refresh_style(build)
            elif args.with_gifs:
                enable_gifs(build)
            else:
                approve(args.name, build, args.approve)
        except (ValueError, OSError) as err:
            parser.error(str(err))
    elif args.command == "next":
        from studio_workflow import set_skip_cover, workflow
        from studio_preview import releases
        build = releases().get(args.name)
        if not build:
            parser.error("Выпуск не найден")
        try:
            if args.no_cover and not args.approve:
                step = set_skip_cover(args.name, build, True)
            else:
                step = workflow(args.name, build, args.approve, single=args.single_version, skip_cover=args.no_cover)
            if args.approve == "voice" and step["step"] in {"materials", "gifs"}:
                materialize_reel(args.name)
                step = workflow(args.name, build)
            elif args.approve == "draft" and step["step"] == "cover":
                prompt_md = build.parent / "cover-inbox" / "prompt.md"
                if not prompt_md.is_file():
                    generate_reel_cover(args.name, prompt_only=True)
            print(step["task"])
        except ValueError as err:
            parser.error(str(err))
    elif args.command == "new":
        studio = json.loads((ROOT_DIR / "design-system.json").read_text())
        fmt = args.format or studio.get("default_template") or studio.get("calibration", {}).get("format") or "tactile"
        no_char = args.no_char or (studio.get("character_defaults", {}).get("enabled") is False)
        new_reel(args.name, format_type=fmt, no_char=no_char, date_str=args.date)
    elif args.command == "prep-voice":
        prep_voice_reel(args.name, force=args.force)
    elif args.command == "voice":
        from studio_activity import track
        build = resolve_proj_dir(args.name)
        activity = nullcontext() if args.lint_only else track(args.name, build, "voice")
        with activity:
            voice_reel(
                args.name, args.text, template=args.template, cta_only=args.cta_only,
                with_cta=args.with_cta, with_qa=args.with_qa, force=args.force, lint_only=args.lint_only,
            )
    elif args.command == "lint-voice":
        linter_py = ROOT_DIR / "scripts" / "voice_linter.py"
        py = get_python_bin()
        cmd = [py, str(linter_py), args.name]
        if args.strict:
            cmd.append("--strict")
        sys.exit(subprocess.run(cmd).returncode)
    elif args.command == "telegram":
        send_reel_telegram(args.name, caption=args.caption, platform=args.platform, with_cover=not args.no_cover)
    elif args.command == "cover":
        from studio_activity import track
        from studio_client import gif_mode
        build = resolve_proj_dir(args.name)
        explicit_char = bool(args.with_char) or (args.pose not in ("none", "auto")) or (args.ref not in ("", "none", "auto"))
        no_ref_val = bool(args.no_ref) or not explicit_char
        kie_flag = True if args.kie else (False if args.prompt_only else None)
        run_kie = args.import_cover is None and (kie_flag is True or (kie_flag is None and gif_mode() == "kie"))
        cover_ctx = track(args.name, build, "cover") if (run_kie and build.is_dir()) else nullcontext()
        try:
            with cover_ctx:
                generate_reel_cover(
                    args.name,
                    headline=args.headline,
                    subtitle=args.subtitle,
                    scene=args.scene,
                    prompt=args.prompt,
                    bg=args.bg,
                    layout=args.layout,
                    pose=args.pose,
                    ref=args.ref,
                    outfit=args.outfit,
                    no_ref=no_ref_val,
                    with_char=args.with_char,
                    import_path=args.import_cover,
                    kie=kie_flag,
                    prompt_only=args.prompt_only,
                    render_after=False,
                )
            if args.render:
                with track(args.name, build, "platforms"):
                    _render_after_cover(args.name, build)
        except ValueError as err:
            cov_p.error(str(err))
    elif args.command == "tg-test":
        test_telegram()
    elif args.command == "dev":
        dev_reel(args.name)
    elif args.command == "check":
        check_reel(args.name)
    elif args.command == "clean":
        clean_reel(target=args.name, all_reels=args.all)
    elif args.command == "render":
        from studio_activity import track
        proj = resolve_proj_dir(args.name)
        primary = resolve_release_platforms(proj)["primary_platform"] if proj.is_dir() else "instagram"
        eff_plat = args.platform or primary
        action = "draft" if eff_plat in {"ig", "instagram", primary} else "platforms"
        with track(args.name, proj, action):
            render_reel(args.name, platform=args.platform, no_cover=args.no_cover)
    elif args.command == "preview":
        preview_reel(args.name, frames=args.frames)
    elif args.command == "storyboard":
        storyboard_reel(args.name, review_only=args.review_only, interval=args.interval)
    elif args.command == "plan":
        from studio_activity import track
        activity = (track(args.name, resolve_proj_dir(args.name), "plan")
                    if args.init or args.sync_gifs else nullcontext())
        with activity:
            plan_reel(args.name, init_mode=args.init, validate_mode=args.validate, sync_gifs=args.sync_gifs)
    elif args.command == "learn":
        learn_reel(rule=args.rule, category=args.category, severity=args.severity, source=args.source,
                   pronounce=args.pronounce, kind=args.kind, list_only=args.list)
    elif args.command == "inspect":
        from studio_activity import track
        with track(args.name, resolve_proj_dir(args.name), "inspect"):
            inspect_reel_voice(args.name, fast=args.fast)
    elif args.command == "import-voice":
        from studio_activity import track
        with track(args.name, resolve_proj_dir(args.name), "inspect"):
            import_reel_voice(args.name, main_audio=args.main, ig_cta=args.ig, yt_cta=args.yt, tt_cta=args.tt, other_cta=args.other)
    elif args.command == "import-video":
        from studio_activity import track
        with track(args.name, resolve_proj_dir(args.name), "inspect"):
            import_reel_video(
                args.name,
                main_video=args.main,
                ig_cta=args.ig,
                other_cta=args.other,
                zoom=args.zoom,
                pos_x=args.pos_x,
                pos_y=args.pos_y,
            )
    elif args.command == "init-notion":
        init_notion(args.json_file, slug=args.slug, no_char=args.no_char)
    else:
        parser.print_help()


if __name__ == "__main__":
    main()
