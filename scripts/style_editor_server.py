#!/usr/bin/env python3
"""style_editor_server.py - Локальный сервер студии Flow Reels (./reel studio)."""

from __future__ import annotations

from concurrent.futures import ThreadPoolExecutor
import argparse
from email.parser import BytesParser
from email.policy import default as email_policy_default
import hashlib
import json
import os
import re
import fcntl
import mimetypes
import socket
import subprocess
import time
import sys
import threading
import webbrowser
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, unquote, urlparse

ROOT_DIR = Path(__file__).resolve().parent.parent
DESIGN_PATH = ROOT_DIR / "design-system.json"
EDITOR_DIR = ROOT_DIR / "tools" / "style_editor"
TEMPLATE_DIR = ROOT_DIR / "assets" / "template"
REELS_DIR = ROOT_DIR / "reels"
FONTS_DIR = ROOT_DIR / "assets" / "template" / "fonts"
CHAR_DIR = ROOT_DIR / "char"
GIFS_DIR = ROOT_DIR / "assets" / "gifs"
MUSIC_STUDIO_DIR = ROOT_DIR / "music" / "studio"
PRESETS_FILE = EDITOR_DIR / "gif_presets.json"

sys.path.insert(0, str(ROOT_DIR / "scripts"))
import sync_design_system
import studio_preview
import studio_client
import studio_extra
import studio_workflow
import studio_activity
import studio_appearance
import studio_production
import studio_wizard
import platform_cta

SAVE_LOCK = threading.Lock()
JOBS = {}
EXTRA_JOBS = {}


WORKER = ThreadPoolExecutor(max_workers=1)
GIF_WORKER = ThreadPoolExecutor(max_workers=1)


def extra_state(slug, build):
    if studio_extra.ready(slug, build):
        return {"status": "done"}
    return EXTRA_JOBS.get(slug, {"status": "idle"})


def run_extra(slug, build):
    try:
        studio_extra.render(slug, build)
        EXTRA_JOBS.pop(slug, None)
    except Exception as err:
        print(f"[ЕЩЁ] {slug}: {err}", flush=True)
        message = str(err) if isinstance(err, RuntimeError) else "Не удалось собрать версию. Нажмите «ЕЩЁ», чтобы повторить."
        EXTRA_JOBS[slug] = {"status": "error", "error": message}


STAGE_LABELS = {
    "voice": "Озвучка",
    "materials": "Подготовка сцен",
    "gif": "Генерация GIF",
    "draft": "Сборка черновика",
    "cover": "Обложка 9:16 и сборка версий",
    "cover_only": "Генерация обложки 9:16",
    "platforms": "Сборка 2-й и 3-й версий (Shorts / TikTok / без CTA)",
    "quick_render": "Быстрая пересборка после правки карточки",
}


def _sanitize_error_log(text: str) -> str:
    """Маскирует токены и API-ключи перед показом или копированием лога ошибки."""
    if not text:
        return ""
    cleaned = str(text)
    for key in ("KIE_API_KEY", "LUMEAN_API_KEY", "ELEVENLABS_API_KEY", "TELEGRAM_BOT_TOKEN", "OPENAI_API_KEY", "NOTION_TOKEN"):
        val = studio_client.env_value(key) or os.environ.get(key) or ""
        if len(val) >= 8:
            cleaned = cleaned.replace(val, f"<{key}_HIDDEN>")
    cleaned = re.sub(r"(Bearer\s+)[A-Za-z0-9._-]{12,}", r"\1<REDACTED>", cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r"(bot\d+:[A-Za-z0-9_-]{16,})", "<TELEGRAM_BOT_HIDDEN>", cleaned)
    return cleaned


def _build_error_detail(
    slug: str,
    build: Path,
    action: str,
    command: list[str] | None,
    returncode: int | None,
    raw_output: str,
    summary_override: str = "",
) -> dict:
    sanitized = _sanitize_error_log((raw_output or "").strip())
    lines = [ln.rstrip() for ln in sanitized.splitlines() if ln.strip()]
    tail_lines = lines[-120:]
    log_text = "\n".join(tail_lines)
    if len(log_text) > 7000:
        log_text = "...\n" + log_text[-6995:]

    summary = summary_override.strip()
    if not summary:
        head = sanitized.split("Traceback (most recent call last):")[0].strip()
        src = head if any(t in head for t in ("[FAIL]", "[ERR]", "CAPTION_", "QA CHECKS FAILED", "[SECURITY]")) else sanitized
        src_lines = [ln.strip() for ln in src.splitlines() if ln.strip()]
        priority = [ln for ln in src_lines if any(t in ln for t in ("[FAIL]", "[ERR]", "Error:", "ValueError:", "CAPTION_", "QA CHECKS FAILED", "[SECURITY]"))]
        summary = "\n".join((priority or src_lines)[-4:])
        if len(summary) > 360:
            summary = summary[:357] + "..."
    if not summary:
        summary = "Этап завершился с ошибкой. Откройте лог и передайте его агенту."

    cmd_str = "./reel " + " ".join(str(x) for x in command) if command else f"stage:{action}"
    stage_label = STAGE_LABELS.get(action, action)
    err_id = f"{action}:{int(time.time() * 1000)}"
    agent_prompt = (
        f"Ошибка в Flow Reels на этапе «{stage_label}».\n"
        f"Выпуск: {slug}\n"
        f"Команда: {cmd_str}\n"
        f"Код выхода: {returncode if returncode is not None else 'n/a'}\n"
        f"Папка сборки: {build}\n\n"
        f"Лог ошибки:\n```\n{log_text or summary}\n```\n\n"
        f"Разберись в причине сбоя и исправь его."
    )
    return {
        "id": err_id,
        "slug": slug,
        "action": action,
        "stageLabel": stage_label,
        "command": cmd_str,
        "exitCode": returncode,
        "summary": summary,
        "log": log_text or summary,
        "agentPrompt": agent_prompt,
        "timestamp": time.strftime("%Y-%m-%d %H:%M:%S"),
    }


def _save_last_error(build: Path, detail: dict | None) -> None:
    err_file = build / "out" / "last_error.json"
    if detail is None:
        try:
            err_file.unlink(missing_ok=True)
        except OSError:
            pass
        return
    err_file.parent.mkdir(parents=True, exist_ok=True)
    sync_design_system.atomic_write(err_file, json.dumps(detail, ensure_ascii=False, indent=2) + "\n")


def _load_last_error(build: Path) -> dict | None:
    err_file = build / "out" / "last_error.json"
    if not err_file.is_file():
        return None
    try:
        data = json.loads(err_file.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def job_state(slug, build):
    if slug in JOBS:
        rec = JOBS[slug]
        if rec.get("status") == "error" and not rec.get("errorDetail"):
            detail = _load_last_error(build)
            if detail:
                rec = dict(rec, errorDetail=detail)
        return rec
    path = build / "studio-job.json"
    if not path.is_file():
        return {"status": "idle"}
    record = json.loads(path.read_text())
    if record["status"] in {"queued", "running"}:
        detail = _build_error_detail(
            slug, build, record.get("action") or "draft", None, None,
            "Процесс студии был остановлен до завершения задачи.",
            summary_override="Студия была остановлена. Проверьте результат перед повторным запуском.",
        )
        return dict(record, status="error", error=detail["summary"], errorDetail=detail)
    if record.get("status") == "error" and not record.get("errorDetail"):
        detail = _load_last_error(build)
        if detail:
            record = dict(record, errorDetail=detail)
    return record


def set_job(slug, build, **record):
    sync_design_system.atomic_write(build / "studio-job.json", json.dumps(record, ensure_ascii=False))
    JOBS[slug] = record


def file_revision(path):
    try:
        info = path.stat()
    except FileNotFoundError:
        return None
    return f"{info.st_size}-{info.st_mtime_ns}" if info.st_size else None


def production_row(slug, build, mode):
    info = studio_preview.details(slug, build)
    step = studio_workflow.workflow(slug, build)
    job = job_state(slug, build)
    activity = studio_activity.read(build)
    if activity.get("status") != "running" and job["status"] in {"queued", "running"}:
        activity = job
    elif job.get("status") == "error" and activity.get("status") not in {"queued", "running"}:
        activity = job
    files = studio_preview.review_files(slug, build)
    other_rev = file_revision(files["other"]) or file_revision(files["youtube"]) or file_revision(files["tiktok"])
    clean_rev = file_revision(files["clean"])
    results = {
        "instagram": file_revision(files["instagram"]),
        "other": other_rev,
        "clean": clean_rev,
        "cover": file_revision(files["cover"]),
    }
    primary = step["primaryPlatform"]
    primary_rev = results[primary]
    voice = file_revision(studio_workflow.voice_file(build))
    voice_tracks = []
    if step["step"] == "approve-voice":
        voice_tracks = [
            {"kind": kind, "label": label, "revision": file_revision(path)}
            for kind, label, path in studio_workflow.voice_review_tracks(build)
        ]
    plan = studio_preview.plan_path(build)
    style = build / "release-style.json"
    plan_rev = file_revision(plan)
    style_rev = file_revision(style)
    plan_time = int(plan_rev.split("-")[1]) if plan_rev else 0
    style_time = int(style_rev.split("-")[1]) if style_rev else 0
    source_time = max(plan_time, style_time)
    primary_time = int(primary_rev.split("-")[1]) if primary_rev else 0
    changed = bool(primary_rev and source_time > primary_time)
    ui_edit_marker = build / ".ui-card-edit-mtime"
    ui_edit_time = 0
    if ui_edit_marker.is_file():
        try:
            ui_edit_time = int(ui_edit_marker.read_text(encoding="utf-8").strip() or "0")
        except (OSError, ValueError):
            ui_edit_time = 0
    # Если план изменился через встроенный редактор карточек, не перехватываем плеер в тяжёлый live iframe —
    # пользователь уже видит мгновенное превью прямо поверх видео и сам жмёт «Пересобрать видео».
    ui_card_edit_only = bool(changed and ui_edit_time and plan_time <= ui_edit_time and style_time <= primary_time)
    live_revision = (
        studio_preview.review_version(build)
        if info["ready"] and not info["missing"] and ((changed and not ui_card_edit_only) or not primary_rev)
        else None
    )
    prompt = next((rev for folder in (build.parent, build)
                   if (rev := file_revision(folder / "gif-inbox/prompts.md"))), None)
    ready_platforms = (
        [results["other"]] if (not step["singleVersion"] and results["instagram"] and results["other"] and (not step["needsCover"] or results["cover"]))
        else ([results["cover"]] if (step["singleVersion"] and step["needsCover"] and primary_rev and results["cover"]) else None)
    )
    return dict(info, **step, hasScript=(build / "voice-script.txt").is_file(), job=job, voiceTracks=voice_tracks,
                activity=activity, gifMode=mode, hasKieKey=bool(studio_client.env_value("KIE_API_KEY")),
                media=results, liveRevision=live_revision,
                hasPendingCardEdits=bool(ui_card_edit_only),
                speakerVideoUrl=(f"/result/speaker-video/{slug}" if info.get("speakerVideo") else None),
                canStartGifs=mode == "kie" and step["step"] == "gifs" and
                bool(set(info["missing"]) - set(info["manualGifs"])),
                readySignals={
                    "voice": voice,
                    "prompts": prompt if mode == "manual" and info["prompts"] else None,
                    "gifs": file_revision(build / "studio-materials.json") if info["prompts"] and not info["missing"] else None,
                    "draft": primary_rev,
                    "platforms": ready_platforms,
                    "revision": live_revision,
                })


def run_stage(slug, build, action):
    started = time.monotonic()
    active_action = action
    active_cmd = None
    set_job(slug, build, status="running", action=action)
    wf_state = studio_workflow.workflow(slug, build)
    primary = wf_state["primaryPlatform"]
    single_ver = wf_state["singleVersion"]
    existing_files = studio_preview.review_files(slug, build)
    if action == "quick_render":
        has_other = existing_files["other"].is_file()
        has_clean = existing_files["clean"].is_file()
        target_plat = "all" if (not single_ver and (has_other or has_clean)) else primary
        commands = [["render", slug, "--platform", target_plat]]
    else:
        commands = ([["prep-voice", slug], ["lint-voice", slug], ["voice", slug]] if action == "voice"
                    else [["materials", slug]] if action == "materials"
                    else [["gif", slug]] if action == "gif"
                    else ([["cover", slug, "--kie"]] if single_ver else [["cover", slug, "--kie"], ["render", slug, "--platform", "all"]]) if action == "cover"
                    else [["cover", slug, "--kie"]] if action == "cover_only"
                    else [["render", slug, "--platform", "all", *(["--no-cover"] if wf_state.get("skipCover") else [])]] if action == "platforms"
                    else [["render", slug, "--platform", primary]])
    try:
        env = os.environ.copy()
        for key, configured in studio_client.env_status().items():
            if configured:
                env.pop(key, None)
        if action == "quick_render":
            env["FLOW_SKIP_QA"] = "1"
            env["FLOW_QUICK_RENDER"] = "1"
        for command in commands:
            active_cmd = command
            if action == "cover" and command[0] == "render":
                active_action = "platforms"
                set_job(slug, build, status="running", action="platforms")
            result = subprocess.run([ROOT_DIR / "reel", *command], cwd=ROOT_DIR,
                                    stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, env=env)
            if result.returncode:
                summary_override = (
                    f"Ошибка на этапе {command[0]}. Проверьте текст, ключ и выбранный голос."
                    if action == "voice"
                    else ""
                )
                detail = _build_error_detail(
                    slug, build, active_action, command, result.returncode,
                    result.stdout or "", summary_override=summary_override,
                )
                _save_last_error(build, detail)
                set_job(slug, build, status="error", action=active_action, error=detail["summary"], errorDetail=detail)
                return
        files = studio_preview.review_files(slug, build)
        if action == "gif":
            if studio_preview.details(slug, build)["missing"]:
                raise ValueError("Некоторые GIF ещё не готовы.")
        elif action == "cover":
            if not files["cover"].is_file() or (not single_ver and not files["other"].is_file()):
                raise ValueError("Не удалось завершить обложку и сборку версий" if not single_ver else "Файл обложки отсутствует")
        elif action == "cover_only":
            if not files["cover"].is_file():
                raise ValueError("Файл обложки отсутствует")
        elif action == "platforms":
            if not files["other"].is_file():
                raise ValueError("Файл 2-й версии (_other.mp4) отсутствует")
        elif action == "quick_render":
            if not files[primary].is_file():
                raise ValueError("Файл пересобранного видео отсутствует")
            try:
                import studio_calibration
                studio_calibration.record_review(slug, build, "Ручная правка карточки в редакторе студии")
                if not single_ver and files["other"].is_file():
                    studio_calibration.auto_record_other_review(slug, build)
            except Exception:
                pass
        else:
            output = (studio_workflow.voice_file(build) if action == "voice"
                      else studio_preview.plan_path(build) if action == "materials"
                      else files[primary])
            if not output.is_file():
                raise ValueError("Файл результата отсутствует")
        _save_last_error(build, None)
        if action in {"quick_render", "draft", "platforms"}:
            try:
                (build / ".ui-card-edit-mtime").unlink(missing_ok=True)
                (build / ".ui-clean-plan.json").unlink(missing_ok=True)
            except OSError:
                pass
        done_action = "cover_only" if (action == "cover" and single_ver) else ("platforms" if action == "cover" else action)
        set_job(slug, build, status="done", action=done_action, seconds=round(time.monotonic() - started))
    except Exception as err:
        detail = _build_error_detail(
            slug, build, active_action, active_cmd, 1, str(err), summary_override=str(err),
        )
        _save_last_error(build, detail)
        set_job(slug, build, status="error", action=active_action, error=detail["summary"], errorDetail=detail)


def queue_stage(items, builds, action):
    if action not in {"voice", "draft", "materials", "gif", "cover", "cover_only", "platforms", "quick_render"} or not isinstance(items, list) or not items or len(items) > 100:
        raise ValueError("Выберите действие и выпуски")
    slugs = list(dict.fromkeys(items))
    for slug in slugs:
        if slug not in builds:
            raise ValueError("Выпуск не найден")
        build = builds[slug]
        if JOBS.get(slug, {}).get("status") in {"queued", "running"}:
            raise ValueError(f"{slug} уже в очереди")
        if action == "voice":
            if studio_workflow.voice_ready(build):
                raise ValueError(f"{slug}: озвучка уже существует")
            voice_error = studio_client.voice_configuration_error(studio_client.voice_style_for_build(build))
            if voice_error:
                raise ValueError(f"{slug}: {voice_error}")
        elif action == "materials":
            if not studio_workflow.workflow(slug, build)["approved"]["voice"]:
                raise ValueError("Сначала утвердите озвучку")
        elif action == "gif":
            if not production_row(slug, build, studio_client.gif_mode())["canStartGifs"]:
                raise ValueError("Выберите «Автоматический · Kie.ai API» и подготовьте план GIF после утверждения озвучки")
            if studio_activity.read(build).get("status") == "running":
                raise ValueError("Генерация для этого выпуска уже идёт")
        elif action in {"cover", "cover_only"}:
            wf = studio_workflow.workflow(slug, build)
            if not wf["approved"]["draft"] or not wf["needsCover"]:
                raise ValueError("Сначала утвердите черновик")
            if not studio_client.env_value("KIE_API_KEY"):
                raise ValueError("Для автогенерации обложки укажите KIE_API_KEY в Настройках → Ключи и боты")
        elif action == "platforms":
            wf = studio_workflow.workflow(slug, build)
            if wf["singleVersion"]:
                raise ValueError("Для этого выпуска 2-я версия не требуется")
            if not wf["approved"]["draft"]:
                raise ValueError("Сначала утвердите черновик")
            if wf["needsCover"] and not studio_preview.review_files(slug, build)["cover"].is_file():
                raise ValueError("Сначала загрузите или сгенерируйте обложку 9:16")
        elif action == "quick_render":
            if not studio_preview.plan_path(build).is_file():
                raise ValueError("Не найден scene-plan.json выпуска")
        elif not (studio_preview.details(slug, build)["canRender"] and studio_workflow.workflow(slug, build)["approved"]["voice"]):
            raise ValueError(f"{slug}: сначала утвердите озвучку и подготовьте сцены и GIF")
    for slug in slugs:
        set_job(slug, builds[slug], status="queued", action=action)
        worker = GIF_WORKER if action in {"gif", "cover", "cover_only"} else WORKER
        worker.submit(run_stage, slug, builds[slug], action)


_HEX_COLOR_RE = re.compile(r"^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$")


_POPULAR_LUCIDE_ICONS = [
    "zap", "flame", "sparkles", "brain", "bot", "code", "cpu", "rocket",
    "trending-up", "bar-chart-3", "clock", "shield-check", "check-circle-2",
    "alert-triangle", "x-circle", "target", "layers", "workflow", "message-circle",
    "send", "play", "video", "mic", "file-text", "folder", "settings", "search",
    "eye", "heart", "star", "award", "dollar-sign", "users", "globe", "lock",
    "lightbulb", "wand-sparkles", "smartphone", "laptop", "database", "terminal",
    "calendar", "bell", "bookmark", "link", "download", "upload", "refresh-cw",
]


def search_icon_catalog(query: str = "", limit: int = 48) -> dict:
    """Возвращает список иконок (ai_icon + Lucide SVG) для визуального пикера редактора."""
    import icon_library

    q = str(query or "").strip().lower()
    cap = max(8, min(96, int(limit or 48)))
    ai_files = icon_library.list_ai_icons()
    all_lucide = icon_library.list_all_icons()
    lucide_set = set(all_lucide)

    names: list[str] = []
    if not q:
        for p in ai_files:
            names.append(f"ai_icon:{p.name}")
        for nm in _POPULAR_LUCIDE_ICONS:
            if nm in lucide_set and nm not in names:
                names.append(nm)
    else:
        for p in ai_files:
            tag = f"ai_icon:{p.name}"
            if q in p.stem.lower() or q in p.name.lower():
                if tag not in names:
                    names.append(tag)
        # Поддержка поиска по русским и английским синонимам из ICON_ALIASES
        for alias, target_name in icon_library.ICON_ALIASES.items():
            if q in alias.lower() and target_name in lucide_set and target_name not in names:
                names.append(target_name)
        for cand in icon_library.suggest_icons(q, limit=cap):
            if cand not in names:
                names.append(cand)

    items = []
    for raw_name in names[:cap]:
        if raw_name.startswith("ai_icon:"):
            ai_p = icon_library.resolve_ai_icon_path(raw_name)
            if not ai_p:
                continue
            svg = icon_library.load_ai_icon_html(str(ai_p))
            if not svg:
                continue
            items.append({
                "name": f"ai_icon:{ai_p.name}",
                "label": ai_p.stem,
                "isBrand": ai_p.suffix.lower() != ".svg",
                "svg": svg,
            })
        else:
            svg = icon_library.load_icon_svg(raw_name)
            if not svg:
                continue
            items.append({
                "name": raw_name,
                "label": raw_name,
                "isBrand": False,
                "svg": svg,
            })
    return {"icons": items, "query": q}


def _plan_content_hash(plan: dict) -> str:
    """Нормализованный хэш содержимого scene-plan.json (игнорирует пустые дефолтные поля карточек)."""
    def _norm_card(c: dict) -> dict:
        out = {}
        for k, v in c.items():
            if k in {"icon_svg", "icon_resolved", "icon_is_brand", "icons_svg"}:
                continue
            if v is None or v == "" or (k in {"media_zoom", "text_scale"} and v == 1) or (k in {"media_x", "media_y"} and v == 0):
                continue
            out[k] = v
        return out

    norm_screens = []
    for sc in plan.get("screens") or []:
        if not isinstance(sc, dict):
            continue
        sc_copy = dict(sc)
        if isinstance(sc_copy.get("cards"), list):
            sc_copy["cards"] = [_norm_card(c) if isinstance(c, dict) else c for c in sc_copy["cards"]]
        norm_screens.append(sc_copy)
    return hashlib.sha256(
        json.dumps({"screens": norm_screens}, sort_keys=True, ensure_ascii=False).encode("utf-8")
    ).hexdigest()


def patch_plan_cards(slug: str, build: Path, edits: list[dict]) -> dict:
    """Точечно обновляет элементы scene-plan.json (карточки + иконки, леттеринг, шапки/рельсы, оверлеи)."""
    import icon_library

    if not isinstance(edits, list) or not edits:
        raise ValueError("Не переданы изменения")
    plan_file = studio_preview.plan_path(build)
    if not plan_file.is_file():
        raise ValueError("Файл scene-plan.json не найден")
    plan = json.loads(plan_file.read_text(encoding="utf-8"))
    screens = plan.get("screens") or []
    updated = []

    # Запоминаем хэш и mtime чистого плана до первой UI-правки, чтобы при откате всех правок
    # вернуть исходный mtime и статус approve-draft («Утвердить»).
    clean_marker = build / ".ui-clean-plan.json"
    if not clean_marker.is_file():
        try:
            rf = studio_preview.review_files(slug, build)
            primary_plat = studio_workflow.workflow(slug, build).get("primaryPlatform", "instagram")
            prim_mp4 = rf.get(primary_plat) or rf.get("instagram")
            if prim_mp4 and prim_mp4.is_file() and plan_file.stat().st_mtime_ns <= prim_mp4.stat().st_mtime_ns:
                clean_hash = _plan_content_hash(plan)
                sync_design_system.atomic_write(
                    clean_marker,
                    json.dumps({"sha256": clean_hash, "mtime_ns": plan_file.stat().st_mtime_ns}),
                )
        except OSError:
            pass

    for item in edits:
        if not isinstance(item, dict):
            continue
        kind = str(item.get("kind") or "card").strip().lower()
        s_idx = int(item.get("screenIndex", -1))
        patch = item.get("patch")
        if s_idx < 0 or s_idx >= len(screens) or not isinstance(patch, dict):
            raise ValueError(f"Некорректный индекс сцены: {s_idx}")
        sc = screens[s_idx]

        if kind == "lettering":
            raw_txt = platform_cta.strip_emojis(str(patch.get("text") or "")).replace("\r\n", "\n").strip()
            if not raw_txt:
                sc["lettering"] = None
            else:
                prev = sc.get("lettering")
                if isinstance(prev, dict):
                    sc["lettering"] = {**prev, "text": raw_txt}
                else:
                    sc["lettering"] = {"text": raw_txt, "at": 16, "arrow": "none"}
            updated.append({"kind": "lettering", "screenIndex": s_idx, "lettering": sc.get("lettering")})
            continue

        if kind == "label":
            raw_lbl = platform_cta.strip_emojis(str(patch.get("label") or "")).strip()[:32]
            if not raw_lbl:
                raise ValueError("Текст шапки / этапа не может быть пустым")
            sc["label"] = raw_lbl
            updated.append({"kind": "label", "screenIndex": s_idx, "label": sc["label"]})
            continue

        if kind == "overlay":
            o_idx = int(item.get("overlayIndex", -1))
            overlays = sc.get("overlays") or []
            if o_idx < 0 or o_idx >= len(overlays) or not isinstance(overlays[o_idx], dict):
                raise ValueError(f"Некорректный индекс оверлея: {o_idx}")
            ov = overlays[o_idx]
            if "text" in patch:
                ov["text"] = platform_cta.strip_emojis(str(patch.get("text") or "")).strip()[:48]
            if "hidden" in patch:
                if patch.get("hidden"):
                    ov["hidden"] = True
                else:
                    ov.pop("hidden", None)
            updated.append({"kind": "overlay", "screenIndex": s_idx, "overlayIndex": o_idx, "overlay": ov})
            continue

        c_idx = int(item.get("cardIndex", -1))
        cards = sc.get("cards") or []
        if c_idx < 0 or c_idx >= len(cards):
            raise ValueError(f"Некорректный индекс карточки: {c_idx}")
        card = cards[c_idx]

        if "text" in patch:
            card["text"] = platform_cta.strip_emojis(str(patch["text"] or "")).strip()
        if "kpi" in patch:
            val = platform_cta.strip_emojis(str(patch["kpi"] or "")).strip()
            if val:
                card["kpi"] = val
            else:
                card.pop("kpi", None)
        if "num" in patch:
            val = platform_cta.strip_emojis(str(patch["num"] or "")).strip()
            card["num"] = val
        if "badge" in patch:
            val = platform_cta.strip_emojis(str(patch["badge"] or "")).strip()
            if val:
                card["badge"] = val
            else:
                card.pop("badge", None)
        if "card_bg" in patch:
            raw_bg = str(patch["card_bg"] or "").strip()
            if not raw_bg or raw_bg.lower() == "auto":
                card.pop("card_bg", None)
            elif _HEX_COLOR_RE.match(raw_bg) or raw_bg.lower() in {"white", "paper", "dark", "black", "red", "alert", "accent", "yellow"}:
                card["card_bg"] = raw_bg
            else:
                raise ValueError(f"Некорректный цвет плашки: {raw_bg}")
        if "card_ink" in patch:
            raw_ink = str(patch["card_ink"] or "").strip()
            if not raw_ink or raw_ink.lower() == "auto":
                card.pop("card_ink", None)
            elif _HEX_COLOR_RE.match(raw_ink):
                card["card_ink"] = raw_ink
            else:
                raise ValueError(f"Некорректный цвет текста: {raw_ink}")
        if "fit" in patch:
            fit_val = str(patch["fit"] or "").strip().lower()
            if fit_val in {"contain", "cover"}:
                card["fit"] = fit_val
            elif not fit_val:
                card.pop("fit", None)
        if "media_zoom" in patch:
            raw_z = patch["media_zoom"]
            if raw_z is None or raw_z == "":
                card.pop("media_zoom", None)
            else:
                z = round(max(0.4, min(3.0, float(raw_z))), 3)
                if abs(z - 1.0) < 0.002:
                    card.pop("media_zoom", None)
                else:
                    card["media_zoom"] = z
        if "media_x" in patch:
            raw_x = patch["media_x"]
            if raw_x is None or raw_x == "":
                card.pop("media_x", None)
            else:
                vx = round(max(-60.0, min(60.0, float(raw_x))), 1)
                if abs(vx) < 0.1:
                    card.pop("media_x", None)
                else:
                    card["media_x"] = vx
        if "media_y" in patch:
            raw_y = patch["media_y"]
            if raw_y is None or raw_y == "":
                card.pop("media_y", None)
            else:
                vy = round(max(-60.0, min(60.0, float(raw_y))), 1)
                if abs(vy) < 0.1:
                    card.pop("media_y", None)
                else:
                    card["media_y"] = vy
        if "icon" in patch:
            raw_icon = str(patch["icon"] or "").strip()
            if not raw_icon:
                for k in ("icon", "icons", "icon_svg", "icon_resolved", "icon_is_brand", "icons_svg"):
                    card.pop(k, None)
                if "num" not in patch and not str(card.get("num") or "").strip():
                    card["num"] = ""
            else:
                resolved = icon_library.resolve_icon_name(raw_icon) or raw_icon
                card["icon"] = resolved
                for k in ("icons", "icons_svg", "icon_svg", "icon_resolved", "icon_is_brand"):
                    card.pop(k, None)
                if "num" not in patch and not str(card.get("num") or "").strip():
                    card["num"] = ""
        if "text_scale" in patch:
            raw_ts = patch["text_scale"]
            if raw_ts is None or raw_ts == "":
                card.pop("text_scale", None)
            else:
                ts = round(max(0.6, min(1.35, float(raw_ts))), 2)
                if abs(ts - 1.0) < 0.005:
                    card.pop("text_scale", None)
                else:
                    card["text_scale"] = ts
        card_out = dict(card)
        if card.get("icon"):
            ai_p = icon_library.resolve_ai_icon_path(str(card["icon"]))
            if ai_p is not None:
                card_out["icon_svg"] = icon_library.load_ai_icon_html(str(ai_p)) or ""
                card_out["icon_is_brand"] = ai_p.suffix.lower() != ".svg"
            else:
                card_out["icon_svg"] = icon_library.load_icon_svg(str(card["icon"])) or ""
                card_out["icon_is_brand"] = False
        updated.append({"kind": "card", "screenIndex": s_idx, "cardIndex": c_idx, "card": card_out})

    serialized = json.dumps(plan, ensure_ascii=False, indent=2) + "\n"
    sync_design_system.atomic_write(plan_file, serialized)
    build_plan = build / "scene-plan.json"
    if build_plan.resolve() != plan_file.resolve():
        sync_design_system.atomic_write(build_plan, serialized)
    # Если пользователь в редакторе поправил цвет/подпись у уже импортированной GIF/картинки,
    # обновляем её подпись в studio-materials.json, чтобы студия не считала файл отсутствующим.
    materials_path = build / "studio-materials.json"
    if materials_path.is_file():
        try:
            mat_data = json.loads(materials_path.read_text(encoding="utf-8"))
            imports = mat_data.get("imports")
            if isinstance(imports, dict):
                style = sync_design_system.style_for_build(build)
                rail = (build / "src/Reel.tsx").is_file()
                gif_roots = (build / ("public/gifs" if rail else "assets/gifs"), build.parent / "gifs")
                mat_changed = False
                for entry in updated:
                    c = entry.get("card")
                    if not isinstance(c, dict):
                        continue
                    name = c.get("name")
                    if c.get("type") in {"gif", "image"} and name and any((r / name / "f_0.png").is_file() for r in gif_roots):
                        new_sig = studio_preview.gif_signature(c, style)
                        if imports.get(name) != new_sig:
                            imports[name] = new_sig
                            mat_changed = True
                if mat_changed:
                    sync_design_system.atomic_write(materials_path, json.dumps(mat_data, ensure_ascii=False, indent=2) + "\n")
        except (OSError, ValueError):
            pass
    # Помечаем время UI-правки, либо при полном откате к чистому плану возвращаем исходный mtime и approve-draft
    reverted_to_clean = False
    try:
        new_hash = _plan_content_hash(plan)
        if clean_marker.is_file():
            clean_info = json.loads(clean_marker.read_text(encoding="utf-8"))
            if clean_info.get("sha256") == new_hash and clean_info.get("mtime_ns"):
                orig_ns = int(clean_info["mtime_ns"])
                os.utime(plan_file, ns=(orig_ns, orig_ns))
                if build_plan.is_file() and build_plan.resolve() != plan_file.resolve():
                    os.utime(build_plan, ns=(orig_ns, orig_ns))
                (build / ".ui-card-edit-mtime").unlink(missing_ok=True)
                clean_marker.unlink(missing_ok=True)
                reverted_to_clean = True
        if not reverted_to_clean:
            plan_mtime_ns = max(
                plan_file.stat().st_mtime_ns,
                build_plan.stat().st_mtime_ns if build_plan.is_file() else 0,
            )
            sync_design_system.atomic_write(build / ".ui-card-edit-mtime", str(plan_mtime_ns))
    except (OSError, ValueError):
        pass
    # Сбрасываем кэш разметки review-map.json, чтобы UI сразу читал свежие карточки
    try:
        (build / "review-map.json").unlink(missing_ok=True)
    except OSError:
        pass
    return {"ok": True, "updated": updated, "revertedToClean": reverted_to_clean, "revision": studio_preview.review_version(build)}


def update_speaker_video_crop(slug: str, build: Path, payload: dict) -> dict:
    """Обновляет параметры кадрирования реального видео спикера (zoom, pos_x, pos_y) в meta.json и scene-plan.json."""
    if not isinstance(payload, dict):
        raise ValueError("Некорректные параметры кадрирования")
    z = round(max(1.0, min(3.0, float(payload.get("zoom", 1.0) or 1.0))), 3)
    px = round(max(0.0, min(100.0, float(50.0 if payload.get("pos_x") is None else payload.get("pos_x")))), 2)
    py = round(max(0.0, min(100.0, float(22.0 if payload.get("pos_y") is None else payload.get("pos_y")))), 2)

    meta_file = next((p for p in (build.parent.parent / "meta.json", build.parent / "meta.json", build / "meta.json") if p.is_file()), None)
    sv_obj = None
    if meta_file:
        meta_data = json.loads(meta_file.read_text(encoding="utf-8"))
        if isinstance(meta_data.get("speaker_video"), dict) and meta_data["speaker_video"].get("enabled"):
            sv_obj = {**meta_data["speaker_video"], "zoom": z, "pos_x": px, "pos_y": py}
            meta_data["speaker_video"] = sv_obj
            sync_design_system.atomic_write(meta_file, json.dumps(meta_data, ensure_ascii=False, indent=2) + "\n")

    plan_file = studio_preview.plan_path(build)
    if plan_file.is_file():
        plan = json.loads(plan_file.read_text(encoding="utf-8"))
        base_sv = sv_obj or (plan.get("speaker_video") if isinstance(plan.get("speaker_video"), dict) else {"enabled": True})
        sv_obj = {**base_sv, "enabled": True, "zoom": z, "pos_x": px, "pos_y": py}
        plan["speaker_video"] = sv_obj
        serialized = json.dumps(plan, ensure_ascii=False, indent=2) + "\n"
        sync_design_system.atomic_write(plan_file, serialized)
        build_plan = build / "scene-plan.json"
        if build_plan.resolve() != plan_file.resolve():
            sync_design_system.atomic_write(build_plan, serialized)

    if not sv_obj:
        raise ValueError("В этом выпуске не подключено реальное видео спикера")
    try:
        (build / "review-map.json").unlink(missing_ok=True)
    except OSError:
        pass
    return {"ok": True, "speakerVideo": sv_obj, "revision": studio_preview.review_version(build)}


def _extract_prompt_from_markdown(md_path: Path) -> str:
    if not md_path.is_file():
        return ""
    text = md_path.read_text(encoding="utf-8")
    match = re.search(r"```text\s*\n([\s\S]*?)\n```", text)
    return match.group(1).strip() if match else ""


def ensure_cover_prompt(
    slug: str,
    build: Path,
    *,
    bg: str = "auto",
    layout: str = "auto",
    headline: str = "",
    subtitle: str = "",
    scene: str = "",
) -> dict:
    """Создаёт или обновляет готовый промпт обложки 9:16 (строго без персонажа, в цветах ролика и с затемнением внизу)."""
    import reels
    reels.generate_reel_cover(
        slug,
        headline=headline,
        subtitle=subtitle,
        scene=scene,
        bg=bg,
        layout=layout,
        no_ref=True,
        prompt_only=True,
    )
    return cover_prompt_payload(slug, build, auto_create=False) or {}


def cover_prompt_payload(slug: str, build: Path, *, auto_create: bool = True) -> dict | None:
    inbox = build.parent / "cover-inbox"
    meta_path = inbox / "meta.json"
    prompt_md = inbox / "prompt.md"
    if not meta_path.is_file() and not prompt_md.is_file():
        if not auto_create:
            return None
        try:
            return ensure_cover_prompt(slug, build)
        except Exception:
            return None
    meta = {}
    if meta_path.is_file():
        try:
            meta = json.loads(meta_path.read_text(encoding="utf-8"))
        except Exception:
            meta = {}
    has_cover_img = (build.parent / "cover_9x16.png").is_file() or (build.parent.parent / f"{slug}_cover.png").is_file()
    prompt = str(meta.get("prompt") or "").strip() or _extract_prompt_from_markdown(prompt_md)
    if auto_create and ((not prompt) or (int(meta.get("prompt_version") or 1) < 2 and not has_cover_img)):
        try:
            return ensure_cover_prompt(slug, build)
        except Exception:
            if not prompt:
                return None
    return {
        "prompt": prompt,
        "headline": str(meta.get("headline") or ""),
        "subtitle": str(meta.get("subtitle") or ""),
        "scene": str(meta.get("scene") or ""),
        "bg": str(meta.get("bg") or "auto"),
        "layout": str(meta.get("layout") or "auto"),
    }


def import_cover_upload(slug: str, build: Path, raw_bytes: bytes, filename: str = "") -> None:
    """Проверяет загруженную картинку, нормализует в 1080x1920 и сохраняет как обложку выпуска."""
    if not isinstance(raw_bytes, (bytes, bytearray)) or not 0 < len(raw_bytes) <= 25 * 1024 * 1024:
        raise ValueError("Выберите файл изображения PNG, JPG или WEBP до 25 МБ")
    suffix = Path(filename or "cover.png").suffix.lower()
    if suffix not in {".png", ".jpg", ".jpeg", ".webp"}:
        suffix = ".png"
    inbox = build.parent / "cover-inbox"
    inbox.mkdir(parents=True, exist_ok=True)
    import tempfile
    import reels
    with tempfile.NamedTemporaryFile(dir=inbox, prefix=".upload_", suffix=suffix, delete=False) as tmp:
        tmp.write(raw_bytes)
        tmp_path = Path(tmp.name)
    try:
        from PIL import Image
        with Image.open(tmp_path) as im:
            im.verify()
        reels.generate_reel_cover(slug, import_path=str(tmp_path))
    except ValueError:
        raise
    except Exception as err:
        raise ValueError("Не удалось прочитать изображение. Загрузите PNG, JPG или WEBP.") from err
    finally:
        tmp_path.unlink(missing_ok=True)


def get_publish_meta(slug: str, build: Path) -> dict:
    from publish_metadata import metadata
    meta = metadata(slug, build)
    base_title = meta.get("title") or slug.replace("-", " ")
    meta_titles = meta.get("titles", {})
    meta_descs = meta.get("descriptions", {})

    raw_yt_title = meta_titles.get("youtube") or base_title
    raw_yt_title = re.sub(r"\s*#shorts\b", "", raw_yt_title, flags=re.IGNORECASE).strip()

    result = {
        "instagram": {
            "label": "INSTAGRAM REELS",
            "title": meta_titles.get("instagram") or base_title,
            "description": meta_descs.get("instagram", "").strip(),
        },
        "tiktok": {
            "label": "TIKTOK",
            "title": meta_titles.get("tiktok") or base_title,
            "description": meta_descs.get("tiktok", "").strip(),
        },
        "youtube": {
            "label": "YOUTUBE SHORTS",
            "title": raw_yt_title,
            "description": meta_descs.get("youtube", "").strip(),
        }
    }
    extra_description = meta_descs.get("extra", "").strip()
    if extra_description:
        result["extra"] = {"label": "ЕЩЁ · ОБЩЕЕ ОПИСАНИЕ", "description": extra_description}
    return result


def make_release_archive(slug: str, build: Path) -> Path:
    folder = build.parent.parent
    archive_path = folder / f"{slug}_pack.zip"

    wf = studio_workflow.workflow(slug, build)
    single = wf["singleVersion"]
    primary = wf["primaryPlatform"]
    video_platforms = (primary, "clean") if single else ("instagram", "other", "clean")
    files_to_pack = []
    for plat in video_platforms:
        vf = folder / f"{slug}_{plat}.mp4"
        if not vf.is_file() and plat == "other":
            vf = next((folder / f"{slug}_{p}.mp4" for p in ("youtube", "tiktok") if (folder / f"{slug}_{p}.mp4").is_file()), vf)
        if vf.is_file():
            files_to_pack.append((vf, f"{slug}_{plat}.mp4"))
    cover = folder / f"{slug}_cover.png"
    if wf["needsCover"] and cover.is_file():
        files_to_pack.append((cover, f"{slug}_cover.png"))

    if not files_to_pack:
        return None

    if archive_path.is_file():
        try:
            arc_mtime = archive_path.stat().st_mtime_ns
            meta_source = folder / "meta.json"
            receipt = build / "studio-approvals.json"
            dependencies = [src for src, _ in files_to_pack] + [p for p in (meta_source, receipt) if p.is_file()]
            if all(arc_mtime >= src.stat().st_mtime_ns for src in dependencies):
                return archive_path
        except Exception:
            pass

    import zipfile
    with zipfile.ZipFile(archive_path, "w", compression=zipfile.ZIP_DEFLATED) as zf:
        for src, arcname in files_to_pack:
            zf.write(src, arcname)

        meta = get_publish_meta(slug, build)
        text_platforms = tuple(wf["metaPlatforms"])
        txt_lines = []
        for plat in text_platforms:
            p_data = meta.get(plat, {})
            label = p_data.get("label", plat.upper())
            txt_lines.append("=" * 60)
            txt_lines.append(f"{label}")
            txt_lines.append("=" * 60)
            if p_data.get("title"):
                txt_lines.append(f"Заголовок: {p_data['title']}\n")
            if p_data.get("description"):
                txt_lines.append(f"Описание:\n{p_data['description']}\n")
            txt_lines.append("\n")
        zf.writestr("тексты_для_публикации.txt", "\n".join(txt_lines).encode("utf-8"))

    return archive_path


def delete_reel(slug: str, delete_gifs: bool = False) -> dict:
    from export_paths import find_existing_export_dir, REELS_DIR, ROOT_DIR
    import shutil

    if not isinstance(slug, str) or slug in {"", ".", ".."} or Path(slug).name != slug:
        raise ValueError("Некорректное имя выпуска")
    clean_slug = slug
    build = studio_preview.releases().get(clean_slug)
    if build is None:
        raise ValueError("Выпуск не найден")
    if JOBS.get(clean_slug, {}).get("status") in {"queued", "running"}:
        raise ValueError("Дождитесь завершения текущей задачи выпуска")
    exp_dir = find_existing_export_dir(clean_slug)
    if exp_dir and (exp_dir.is_symlink() or not exp_dir.resolve().is_relative_to(ROOT_DIR / "exports")):
        raise ValueError("Папка выпуска находится вне каталога экспорта")
    deleted_items = []

    # 1. Если включено удаление GIF из общей библиотеки
    if delete_gifs:
        plan_p = studio_preview.plan_path(build)
        gif_names = set()
        if plan_p.is_file():
            try:
                plan_data = json.loads(plan_p.read_text(encoding="utf-8"))
                for sc in plan_data.get("screens", []):
                    for c in sc.get("cards", []):
                        if c.get("type") == "gif" and c.get("name"):
                            gif_names.add(c["name"])
            except Exception:
                pass

        shared_gifs_dir = ROOT_DIR / "assets" / "gifs"
        for gname in gif_names:
            if not isinstance(gname, str) or gname in {"", ".", ".."} or Path(gname).name != gname:
                continue
            gpath = shared_gifs_dir / gname
            if gpath.is_dir() and not gpath.is_symlink():
                shutil.rmtree(gpath)
                deleted_items.append(f"gif:{gname}")

    # 2. Удаляем папку экспорта со всеми файлами (видео, превью, аудио, build)
    if exp_dir and exp_dir.is_dir():
        shutil.rmtree(exp_dir)
        deleted_items.append(f"export:{exp_dir.name}")

    # 3. Удаляем симлинк или директорию в reels/<slug>
    reel_link = REELS_DIR / clean_slug
    if reel_link.is_symlink() or reel_link.is_file():
        reel_link.unlink(missing_ok=True)
        deleted_items.append(f"reel_link:{clean_slug}")
    elif reel_link.is_dir():
        shutil.rmtree(reel_link)
        deleted_items.append(f"reel_dir:{clean_slug}")

    # 4. Очищаем из очереди задач
    if clean_slug in JOBS:
        JOBS.pop(clean_slug, None)

    return {"ok": True, "slug": clean_slug, "deleted": deleted_items}


def send_to_telegram(slug: str) -> dict:
    build = studio_preview.releases().get(slug) if isinstance(slug, str) else None
    if not build:
        return {"ok": False, "error": "Выпуск не найден."}

    configured = studio_client.env_status()
    fields = {"TELEGRAM_BOT_TOKEN": "токен бота", "TELEGRAM_CHAT_ID": "ID чата"}
    missing = [label for key, label in fields.items()
               if not ((os.environ.get(key) or "").strip() or configured[key])]
    if missing:
        return {"ok": False, "code": "telegram_not_configured",
                "error": f"Укажите {' и '.join(missing)} в разделе «Настройки» → «Подключения»."}

    files = studio_preview.review_files(slug, build)
    other_file = files["other"] if files["other"].is_file() else (files["youtube"] if files["youtube"].is_file() else files["tiktok"])
    file_map = {"instagram": files["instagram"], "other": other_file, "cover": files["cover"]}
    labels = {"instagram": "Instagram", "other": "Остальные (Shorts / TikTok)", "cover": "обложка"}
    wf = studio_workflow.workflow(slug, build)
    single = wf["singleVersion"]
    primary = wf["primaryPlatform"]
    needs_cover = wf["needsCover"]
    if not single:
        required = ("instagram", "other", "cover")
    elif needs_cover:
        required = (primary, "cover")
    else:
        required = (primary,)
    unavailable = [labels[key] for key in required if not file_map[key].is_file()]
    if unavailable:
        return {"ok": False, "error": f"В комплекте не хватает материалов: {', '.join(unavailable)}."}

    has_clean = files["clean"].is_file()
    if wf["mode"] == "no_cta":
        tg_platform = "single"
    elif single:
        tg_platform = f"{primary},clean" if has_clean else primary
    else:
        tg_platform = "instagram,other,clean" if has_clean else "instagram,other"
    try:
        proc = subprocess.run(
            [sys.executable, str(ROOT_DIR / "scripts" / "reels.py"), "telegram", slug,
             "--platform", tg_platform,
             *(["--no-cover"] if not needs_cover else [])],
            cwd=ROOT_DIR,
            capture_output=True,
            text=True,
            timeout=180,
        )
    except subprocess.TimeoutExpired:
        return {"ok": False, "error": "Telegram не ответил вовремя. Проверьте, какие материалы уже появились в чате."}
    except OSError:
        return {"ok": False, "error": "Не удалось запустить отправку. Попробуйте ещё раз."}

    if proc.returncode:
        details = f"{proc.stdout}\n{proc.stderr}".lower()
        if re.search(r"http(?: error)? (401|404)\b|unauthorized", details):
            message = "Telegram отклонил токен бота. Проверьте его в разделе «Подключения»."
        elif re.search(r"http(?: error)? 403\b|chat not found|bot was blocked", details):
            message = "Бот не может отправить сообщение в этот чат. Проверьте ID чата и права бота."
        elif re.search(r"http(?: error)? 429\b|too many requests", details):
            message = "Telegram временно ограничил отправку. Попробуйте позже."
        else:
            message = "Telegram не подтвердил отправку комплекта. Проверьте подключение и сообщения в чате перед повтором."
        return {"ok": False, "error": message}

    return {"ok": True, "message": "Все материалы успешно отправлены в Telegram."}


def parse_multipart_form(
    content_type_header: str,
    raw_body: bytes,
    *,
    file_fields: set[str],
    require_meta: bool = False,
) -> tuple[dict, dict[str, bytes], dict[str, str]]:
    """Разбирает multipart/form-data без Base64-кодирования."""
    header_bytes = f"Content-Type: {content_type_header}\r\nMIME-Version: 1.0\r\n\r\n".encode("latin-1")
    msg = BytesParser(policy=email_policy_default).parsebytes(header_bytes + raw_body)
    if not msg.is_multipart():
        raise ValueError("Некорректный формат отправки формы")
    payload: dict = {}
    has_meta = False
    files: dict[str, bytes] = {}
    filenames: dict[str, str] = {}
    for part in msg.iter_parts():
        field_name = part.get_param("name", header="content-disposition")
        if not field_name:
            continue
        data = part.get_payload(decode=True)
        if data is None:
            continue
        if field_name == "meta":
            parsed = json.loads(data.decode("utf-8"))
            if not isinstance(parsed, dict):
                raise ValueError("Некорректные данные формы")
            payload.update(parsed)
            has_meta = True
        elif field_name in file_fields:
            files[field_name] = data
            fname = part.get_filename()
            if fname:
                filenames[field_name] = fname
        else:
            payload[field_name] = data.decode("utf-8", errors="replace")
    if require_meta and not has_meta:
        raise ValueError("Некорректные данные нового ролика")
    return payload, files, filenames


class StyleStudioHandler(BaseHTTPRequestHandler):
    server_version = "FlowReelsStudio/2.0"

    def log_message(self, fmt: str, *args: object) -> None:
        # Тихий режим, чтобы не спамить в консоль каждым запросом статики
        if self.path.startswith("/api/") and self.path != "/api/production":
            super().log_message(fmt, *args)

    def send_json(self, data: object, status: int = HTTPStatus.OK) -> None:
        body = json.dumps(data, ensure_ascii=False, indent=2).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
        self.end_headers()
        self.wfile.write(body)

    def serve_file(self, path: Path, filename: str = None) -> None:
        if not path or not path.is_file():
            self.send_error(HTTPStatus.NOT_FOUND, "File not found")
            return

        ctype, _ = mimetypes.guess_type(str(path))
        if not ctype:
            if path.suffix in (".woff2", ".woff"):
                ctype = f"font/{path.suffix[1:]}"
            elif path.suffix in (".ttf", ".otf"):
                ctype = "font/ttf"
            elif path.suffix == ".mjs":
                ctype = "application/javascript"
            else:
                ctype = "application/octet-stream"

        size = path.stat().st_size
        start, end = 0, size - 1
        requested = self.headers.get("Range")
        if requested:
            try:
                unit, _, span = requested.partition("=")
                first, last = span.split("-")
                if unit != "bytes" or not (first or last):
                    raise ValueError()
                start = int(first) if first else max(0, size - int(last))
                end = min(int(last), end) if first and last else end
                if not 0 <= start <= end:
                    raise ValueError()
            except ValueError:
                self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                self.send_header("Content-Range", f"bytes */{size}")
                self.end_headers()
                return
        self.send_response(HTTPStatus.PARTIAL_CONTENT if requested else HTTPStatus.OK)
        self.send_header("Content-Type", ctype)
        self.send_header("Accept-Ranges", "bytes")
        if filename:
            from urllib.parse import quote
            safe_filename = quote(filename)
            self.send_header("Content-Disposition", f'attachment; filename="{safe_filename}"; filename*=UTF-8\'\'{safe_filename}')
        if requested:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.send_header("Content-Length", str(end - start + 1))
        cache = (
            "private, max-age=86400, immutable"
            if self.path.startswith(("/stage/", "/fonts/", "/template/fonts/", "/template/assets/", "/template-rail/public/"))
            else "no-cache, no-store, must-revalidate"
        )
        self.send_header("Cache-Control", cache)
        self.end_headers()
        with path.open("rb") as src:
            src.seek(start)
            remaining = end - start + 1
            try:
                while remaining:
                    block = src.read(min(remaining, 256 * 1024))
                    if not block:
                        break
                    self.wfile.write(block)
                    remaining -= len(block)
            except (BrokenPipeError, ConnectionResetError):
                pass

    def parse_request(self):
        if not super().parse_request():
            return False
        host = self.headers.get("Host", "").split(":")[0]
        if host not in {"127.0.0.1", "localhost"}:
            self.send_error(HTTPStatus.FORBIDDEN)
            return False
        return True

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        # REST API: Лёгкая проверка версии design-system.json для автообновления открытого окна
        if path == "/api/tokens/version":
            try:
                if DESIGN_PATH.is_file():
                    st = DESIGN_PATH.stat()
                    ver = f"{st.st_mtime_ns}:{st.st_size}"
                else:
                    ver = "none"
                self.send_json({"version": ver})
            except Exception as err:
                self.send_json({"error": str(err)}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        # REST API: Загрузка текущей дизайн-системы
        if path == "/api/tokens":
            if not DESIGN_PATH.is_file():
                self.send_json({"error": "design-system.json не найден"}, status=HTTPStatus.NOT_FOUND)
                return
            try:
                data = json.loads(DESIGN_PATH.read_text(encoding="utf-8"))
                self.send_json(data)
            except Exception as err:
                self.send_json({"error": str(err)}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        # REST API: Каталог визуальных пресетов студии
        if path == "/api/style-presets":
            try:
                self.send_json(studio_wizard.load_presets())
            except Exception as err:
                self.send_json({"error": str(err)}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
            return

        # REST API: Каталог стилей GIF
        if path == "/api/gif-styles":
            if PRESETS_FILE.is_file():
                try:
                    data = json.loads(PRESETS_FILE.read_text(encoding="utf-8"))
                    sample_dirs = [GIFS_DIR / "samples", EDITOR_DIR / "gif_samples"]
                    for item in data.get("styles", []):
                        sid = str(item.get("id") or "").strip()
                        found_url = ""
                        for ext in ("gif", "webp", "png", "jpg", "jpeg"):
                            fname = f"{sid}.{ext}"
                            if any((d / fname).is_file() for d in sample_dirs):
                                found_url = f"/gif-samples/{fname}"
                                break
                        item["has_sample"] = bool(found_url)
                        if found_url:
                            item["sample_gif"] = found_url
                    self.send_json(data)
                    return
                except Exception as err:
                    self.send_json({"error": str(err)}, status=HTTPStatus.INTERNAL_SERVER_ERROR)
                    return
            self.send_json({"styles": []})
            return

        # Образцы стилей GIF: /gif-samples/<filename>
        if path.startswith("/gif-samples/"):
            rel_name = path[len("/gif-samples/") :]
            for base_dir in (GIFS_DIR / "samples", EDITOR_DIR / "gif_samples"):
                base_res = base_dir.resolve()
                target = (base_dir / rel_name).resolve()
                if target.is_relative_to(base_res) and target.is_file():
                    self.serve_file(target)
                    return

        # Шрифты студии: /fonts/<filename>
        if path.startswith("/fonts/"):
            rel_name = path[len("/fonts/") :]
            target = (FONTS_DIR / rel_name).resolve()
            if target.is_relative_to(FONTS_DIR) and target.is_file():
                self.serve_file(target)
                return

        # Персонаж и маскот: /char/<path>
        if path.startswith("/char/"):
            rel_name = path[len("/char/") :]
            target = (CHAR_DIR / rel_name).resolve()
            if target.is_relative_to(CHAR_DIR) and target.is_file():
                self.serve_file(target)
                return

        # GIF-библиотека: /gifs/<filename>
        if path.startswith("/gifs/"):
            rel_name = path[len("/gifs/") :]
            target = (GIFS_DIR / rel_name).resolve()
            if target.is_relative_to(GIFS_DIR) and target.is_file():
                self.serve_file(target)
                return

        # Фоновая музыка студии: /music/studio/<filename>
        if path.startswith("/music/studio/"):
            rel_name = path[len("/music/studio/") :]
            target = (MUSIC_STUDIO_DIR / rel_name).resolve()
            if target.is_relative_to(MUSIC_STUDIO_DIR) and target.is_file():
                self.serve_file(target)
                return

        if path.startswith("/template/"):
            target = (TEMPLATE_DIR / path.removeprefix("/template/")).resolve()
            if target.is_relative_to(TEMPLATE_DIR):
                self.serve_file(target / "index.html" if target.is_dir() else target)
                return
        if path.startswith("/template-rail/"):
            rail_stage = studio_preview.ensure_template_rail_stage().resolve()
            rail_public = (studio_preview.RAIL / "public").resolve()
            rel = path.removeprefix("/template-rail/")
            target = (rail_stage / rel).resolve()
            if any(target.is_relative_to(folder) for folder in (rail_stage, rail_public)) and target.is_file():
                self.serve_file(target)
                return
        if path.startswith("/reels/"):
            slug, _, rel = path.removeprefix("/reels/").partition("/")
            build = studio_preview.releases().get(slug)
            if build:
                target = (build / (rel or "index.html")).resolve()
                if any(target.is_relative_to(folder) for folder in (build, build.parent / "gifs", CHAR_DIR)):
                    self.serve_file(target)
                    return
        if path == "/api/icons":
            qs = parse_qs(urlparse(self.path).query)
            q_val = (qs.get("q") or [""])[0]
            lim_val = int((qs.get("limit") or ["48"])[0] or "48")
            self.send_json(search_icon_catalog(q_val, lim_val))
            return
        if path == "/api/admin":
            self.send_json(studio_client.profile())
            return
        if path == "/api/music-tracks":
            self.send_json(studio_production.list_music_tracks())
            return
        if path == "/api/onboarding":
            self.send_json(studio_client.onboarding_status(len(studio_preview.releases())))
            return
        if path == "/api/production":
            rows = []
            mode = studio_client.gif_mode()
            for slug, build in studio_preview.releases().items():
                try:
                    rows.append(production_row(slug, build, mode))
                except (FileNotFoundError, json.JSONDecodeError):
                    # Входные материалы могут обновляться в момент опроса.
                    self.send_json({"error": "Материалы обновляются"}, HTTPStatus.SERVICE_UNAVAILABLE)
                    return
            self.send_json(sorted(rows, key=lambda row: row["slug"]))
            return
        if path == "/api/reels":
            items = [studio_preview.details(slug, build) for slug, build in studio_preview.releases().items()]
            self.send_json({"reels": sorted(items, key=lambda r: (not r["ready"], r["title"]))})
            return
        parts = path.strip("/").split("/")
        if len(parts) == 3 and parts[0] in {"api", "result"}:
            slug = parts[2]
            build = studio_preview.releases().get(slug)
            if build:
                if parts[:2] == ["api", "extra"]:
                    self.send_json(extra_state(slug, build))
                    return
                if parts[0] == "result" and parts[1] in {"extra", "extra-download"}:
                    if studio_extra.ready(slug, build):
                        _, video = studio_extra.paths(slug, build)
                        self.serve_file(video, filename=video.name if parts[1] == "extra-download" else None)
                    else:
                        self.send_error(HTTPStatus.NOT_FOUND)
                    return
                if parts[0] == "result" and parts[1] == "archive":
                    zip_file = make_release_archive(slug, build)
                    if zip_file and zip_file.is_file():
                        self.serve_file(zip_file, filename=f"{slug}_pack.zip")
                    else:
                        self.send_error(HTTPStatus.NOT_FOUND, "Материалы для архива ещё не готовы")
                    return
                if parts[0] == "result" and parts[1] == "speaker-video":
                    from video_assets import resolve_speaker_video_cfg
                    sv = resolve_speaker_video_cfg(build)
                    vid_p = Path(sv["main_path"]) if (sv and sv.get("main_path")) else None
                    if vid_p and vid_p.is_file():
                        self.serve_file(vid_p)
                    else:
                        self.send_error(HTTPStatus.NOT_FOUND)
                    return
                if parts[0] == "result" and parts[1] in {"voice-main", "voice-instagram", "voice-other"}:
                    track = next((path for kind, _, path in studio_workflow.voice_review_tracks(build)
                                  if kind == parts[1] and path.is_file()), None)
                    if track:
                        self.serve_file(track)
                    else:
                        self.send_error(HTTPStatus.NOT_FOUND)
                    return
                if parts[0] == "result" and parts[1] in {"voice", "script", "other", "clean", "no_cta", "youtube", "tiktok", "shorts"}:
                    plat = "youtube" if parts[1] == "shorts" else ("clean" if parts[1] == "no_cta" else parts[1])
                    if plat == "voice":
                        file = studio_workflow.voice_file(build)
                    elif plat == "script":
                        file = next((p for p in (build / "voice-script.txt", build / "script.txt") if p.is_file()), build / "script.txt")
                    elif plat == "clean":
                        file = build.parent.parent / f"{slug}_clean.mp4"
                    elif plat == "other":
                        file = next((build.parent.parent / f"{slug}_{p}.mp4" for p in ("other", "youtube", "tiktok")
                                     if (build.parent.parent / f"{slug}_{p}.mp4").is_file()),
                                    build.parent.parent / f"{slug}_other.mp4")
                    else:
                        cand = build.parent.parent / f"{slug}_{plat}.mp4"
                        file = cand if cand.is_file() else build.parent.parent / f"{slug}_other.mp4"
                    self.serve_file(file)
                    return
                if parts[:2] == ["api", "review-version"]:
                    self.send_json({"version": studio_preview.review_version(build)})
                    return
                if parts[:2] == ["api", "review"]:
                    folder = build.parent.parent
                    rf = studio_preview.review_files(slug, build)
                    wf = studio_workflow.workflow(slug, build)
                    primary = wf["primaryPlatform"]
                    has_other = rf["other"].is_file() or rf["youtube"].is_file() or rf["tiktok"].is_file()
                    has_clean = rf["clean"].is_file()
                    platforms = {
                        "instagram": rf["instagram"].is_file(),
                        "other": has_other,
                        "clean": has_clean,
                    }
                    if wf["singleVersion"] and primary == "instagram":
                        platforms["other"] = False
                    elif wf["singleVersion"] and primary == "other":
                        platforms["instagram"] = False
                    has_video = bool(rf[primary].is_file() or platforms["instagram"] or platforms["other"] or platforms["clean"])
                    data = studio_preview.review_data(slug, build)
                    info_meta = studio_preview.details(slug, build)
                    data["voiceMode"] = info_meta.get("voiceMode", "text")
                    if info_meta.get("speakerVideo") and not data.get("speakerVideo"):
                        data["speakerVideo"] = info_meta["speakerVideo"]
                    if data.get("speakerVideo"):
                        data["speakerVideoUrl"] = f"/result/speaker-video/{slug}"
                    data["hasVideo"] = has_video
                    data["slug"] = slug
                    data["step"] = wf.get("step", "voice")
                    data["platforms"] = platforms
                    data["primaryPlatform"] = primary
                    data["needsCover"] = wf["needsCover"]
                    data["skipCover"] = bool(wf.get("skipCover"))
                    data["mode"] = wf["mode"]
                    data["metaPlatforms"] = wf["metaPlatforms"]
                    data["hasCover"] = rf["cover"].is_file()
                    data["singleVersion"] = wf["singleVersion"]
                    data["hasVersions"] = sum(1 for v in platforms.values() if v) >= 2
                    all_files_ready = bool(
                        (platforms["instagram"] and platforms["other"] and (not wf["needsCover"] or rf["cover"].is_file()))
                        if not wf["singleVersion"]
                        else (rf[primary].is_file() and (not wf["needsCover"] or rf["cover"].is_file()))
                    )
                    data["isComplete"] = bool(all_files_ready or (wf["singleVersion"] and not wf["needsCover"] and wf["approved"]["final"]))
                    data["isFinal"] = bool(wf.get("approved", {}).get("final") or wf.get("step") in {"done", "delivery"})
                    data["publishMeta"] = get_publish_meta(slug, build)
                    data["calibration"] = (build / "calibration-inputs.json").is_file()
                    if data["calibration"]:
                        from studio_calibration import needs_gif_review
                        data["calibrationPreview"] = needs_gif_review(build)
                    data["approved"] = wf["approved"]
                    data["gifMode"] = studio_client.gif_mode()
                    data["hasKieKey"] = bool(studio_client.env_value("KIE_API_KEY"))
                    ui_edit_marker = build / ".ui-card-edit-mtime"
                    plan_rev_cur = file_revision(studio_preview.plan_path(build))
                    prim_rev_cur = file_revision(rf[primary])
                    data["hasPendingCardEdits"] = bool(
                        ui_edit_marker.is_file()
                        and plan_rev_cur
                        and prim_rev_cur
                        and int(plan_rev_cur.split("-")[1]) > int(prim_rev_cur.split("-")[1])
                    )
                    if wf["approved"]["draft"] and not data["calibration"] and wf["needsCover"]:
                        data["coverMeta"] = cover_prompt_payload(slug, build, auto_create=True)
                    else:
                        data["coverMeta"] = None
                    data["previewVersion"] = (studio_preview.review_version(build) if data["screens"] and not studio_preview.details(slug, build)["missing"] else None)
                    if not has_video and not any(platforms.values()):
                        data["notReady"] = True
                    self.send_json(data)
                    return
                if parts[1] == "tokens":
                    self.send_json(sync_design_system.style_for_build(build))
                    return
                if parts[1] == "job":
                    self.send_json(job_state(slug, build))
                    return
                if parts[0] == "result" and parts[1] in {"instagram", "contact", "scenes", "cover", "cover-prompt"}:
                    self.serve_file(studio_preview.review_files(slug, build)[parts[1]])
                    return
                if parts[1] == "prompts":
                    self.serve_file(build.parent / "gif-inbox/prompts.md")
                    return
        if len(parts) >= 3 and parts[0] == "stage" and parts[1] in studio_preview.STAGES:
            stage = studio_preview.STAGES[parts[1]][2]
            target = stage.joinpath(*parts[2:]).resolve()
            allowed = [stage.resolve(), CHAR_DIR, FONTS_DIR]
            owner = studio_preview.STAGES[parts[1]][0]
            build = studio_preview.releases().get(owner)
            if build:
                allowed.extend([
                    (build / "fonts").resolve(),
                    (build / "assets").resolve(),
                    (build / "public").resolve(),
                    (build.parent / "gifs").resolve(),
                    (ROOT_DIR / "library").resolve(),
                ])
            if any(target.is_relative_to(base) for base in allowed):
                self.serve_file(target)
                return
        if path == "/favicon.ico":
            self.send_response(HTTPStatus.NO_CONTENT)
            self.end_headers()
            return

        # Файлы редактора студии
        if path in {"", "/", "/index.html"}:
            if not parsed.query and not studio_client.is_setup_complete() and not studio_preview.releases():
                self.send_response(HTTPStatus.FOUND)
                self.send_header("Location", "/wizard.html")
                self.send_header("Cache-Control", "no-cache, no-store, must-revalidate")
                self.end_headers()
                return
            target = EDITOR_DIR / "review.html"
        elif path == "/setup.html":
            target = EDITOR_DIR / "wizard.html"
        else:
            clean_rel = path.lstrip("/")
            target = (EDITOR_DIR / clean_rel).resolve()

        if target.is_relative_to(EDITOR_DIR) and target.is_file():
            self.serve_file(target)
        else:
            self.send_error(HTTPStatus.NOT_FOUND, "Not found")

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        path = unquote(parsed.path)

        origin = self.headers.get("Origin")
        content_type = self.headers.get_content_type()
        is_wizard_multipart = path == "/api/intake/wizard" and content_type == "multipart/form-data"
        is_music_multipart = path == "/api/music-tracks" and content_type == "multipart/form-data"
        is_cover_multipart = path.startswith("/api/cover/") and content_type == "multipart/form-data"
        if (origin and urlparse(origin).netloc != self.headers.get("Host")) or (
            content_type != "application/json" and not is_wizard_multipart and not is_music_multipart and not is_cover_multipart
        ):
            self.send_error(HTTPStatus.FORBIDDEN)
            return
        if path == "/api/admin/keys/reveal":
            host = self.headers.get("Host", "")
            if urlparse(f"//{host}").hostname not in {"127.0.0.1", "localhost", "::1"} or origin != f"http://{host}":
                self.send_json({"error": "Откройте настройки на локальном адресе студии."}, HTTPStatus.FORBIDDEN)
                return
        try:
            length = int(self.headers.get("Content-Length", 0))
            limit = (26 if is_cover_multipart else {
                "/api/admin/profile": 34,
                "/api/admin/skin": 44,
                "/api/admin/skin/update": 44,
                "/api/admin/portrait/update": 12,
                "/api/admin/pose/detect": 12,
                "/api/admin/pose/test": 12,
                "/api/admin/production": 33,
                "/api/admin/calibration": 33,
                "/api/music-tracks": 33,
                "/api/wizard/save": 78,
                "/api/intake": 8,
                "/api/intake/wizard": 540,
            }.get(path, 1)) * 1024 * 1024
            if not 0 < length <= limit:
                raise ValueError("Недопустимый размер запроса")
            raw_body = self.rfile.read(length)
            if len(raw_body) != length:
                raise ValueError("Неполный запрос")
            files: dict[str, bytes] = {}
            filenames: dict[str, str] = {}
            if is_wizard_multipart:
                media_fields = {
                    "mainAudio", "igCtaAudio", "otherCtaAudio", "ytCtaAudio", "ttCtaAudio", "musicAudio",
                    "mainVideo", "igCtaVideo", "otherCtaVideo",
                }
                payload, files, filenames = parse_multipart_form(
                    self.headers.get("Content-Type", ""),
                    raw_body,
                    file_fields=media_fields,
                    require_meta=True,
                )
            elif is_music_multipart:
                payload, files, filenames = parse_multipart_form(
                    self.headers.get("Content-Type", ""),
                    raw_body,
                    file_fields={"audio"},
                    require_meta=False,
                )
            elif is_cover_multipart:
                payload, files, filenames = parse_multipart_form(
                    self.headers.get("Content-Type", ""),
                    raw_body,
                    file_fields={"cover"},
                    require_meta=False,
                )
            else:
                payload = json.loads(raw_body)
            parts = path.strip("/").split("/")
            if path == "/api/admin/keys/reveal":
                key = payload.get("key") if isinstance(payload, dict) else None
                if key not in studio_client.KEYS:
                    raise ValueError("Неизвестная настройка доступа")
                value = studio_client.env_value(key)
                if not value:
                    self.send_json({"error": "Значение ещё не сохранено."}, HTTPStatus.NOT_FOUND)
                    return
                self.send_json({"value": value})
                return
            if path == "/api/admin/elevenlabs/voices":
                from elevenlabs_tts import list_voices

                self.send_json({"voices": list_voices()})
                return
            if path == "/api/delete-reel":
                req_slug = payload.get("slug")
                req_delete_gifs = bool(payload.get("delete_gifs"))
                if not req_slug:
                    self.send_json({"error": "Укажите slug выпуска"}, status=HTTPStatus.BAD_REQUEST)
                    return
                with SAVE_LOCK:
                    res = delete_reel(req_slug, delete_gifs=req_delete_gifs)
                self.send_json(res)
                return
            if path == "/api/telegram-send":
                req_slug = payload.get("slug")
                if not req_slug:
                    self.send_json({"ok": False, "error": "Укажите slug выпуска"}, status=HTTPStatus.BAD_REQUEST)
                    return
                res = send_to_telegram(req_slug)
                status_code = HTTPStatus.OK if res.get("ok") else HTTPStatus.BAD_REQUEST
                self.send_json(res, status=status_code)
                return
            if len(parts) == 3 and parts[:2] == ["api", "frame"]:
                frame_ds = payload
                if parts[2] == "template" and isinstance(payload, dict) and (payload.get("presetId") or "palettes" not in payload or "backgrounds" not in payload):
                    base_ds = json.loads(DESIGN_PATH.read_text(encoding="utf-8"))
                    frame_ds = (
                        studio_wizard.apply_preset_and_overrides(base_ds, payload)
                        if payload.get("presetId")
                        else {**base_ds, **payload}
                    )
                    for passthrough in (
                        "preview_background",
                        "preview_template",
                        "preview_character_url",
                        "preview_speaker_video",
                        "default_speaker_mode",
                        "speaker_video_defaults",
                        "character_defaults",
                        "brand",
                        "cta",
                    ):
                        if passthrough in payload:
                            if isinstance(payload[passthrough], dict) and isinstance(frame_ds.get(passthrough), dict):
                                frame_ds[passthrough] = {**frame_ds[passthrough], **payload[passthrough]}
                            else:
                                frame_ds[passthrough] = payload[passthrough]
                self.send_json({"html": studio_preview.frame_document(parts[2], frame_ds)})
                return
            builds = studio_preview.releases()
            slug = parts[2] if len(parts) >= 3 else ""
            build = builds.get(slug)
            if build and parts[:2] == ["api", "extra"]:
                source, _ = studio_extra.paths(slug, build)
                if not source.is_file():
                    raise ValueError("Сначала соберите версию TikTok.")
                with SAVE_LOCK:
                    state = extra_state(slug, build)
                    if state["status"] in {"idle", "error"}:
                        state = EXTRA_JOBS[slug] = {"status": "running"}
                        WORKER.submit(run_extra, slug, build)
                self.send_json(state)
                return
            if path == "/api/admin/kie/test":
                from kie_gifs import test_kie_key

                key = (payload.get("key") if isinstance(payload, dict) else "") or studio_client.env_value("KIE_API_KEY")
                ok, message = test_kie_key(str(key or "").strip())
                self.send_json({"ok": ok, "message": message})
                return
            if path == "/api/admin/pose/detect":
                if not isinstance(payload, dict) or (not payload.get("image") and not payload.get("portraitKey")):
                    raise ValueError("Загрузите изображение позы")
                self.send_json(studio_client.detect_pose(payload.get("image"), portrait_key=payload.get("portraitKey")))
                return
            if path == "/api/admin/pose/test":
                if not isinstance(payload, dict) or (not payload.get("image") and not payload.get("portraitKey")):
                    raise ValueError("Загрузите изображение позы")
                self.send_json(studio_client.test_pose(payload.get("image"), payload.get("calibration"), portrait_key=payload.get("portraitKey")))
                return
            if path == "/api/onboarding/complete":
                self.send_json(studio_client.complete_onboarding())
                return
            if path == "/api/onboarding/reset":
                self.send_json(studio_client.reset_onboarding())
                return
            if path in {"/api/admin/keys", "/api/admin/gif", "/api/admin/profile", "/api/admin/skin", "/api/admin/skin/update", "/api/admin/portrait/update", "/api/admin/skin/delete", "/api/style/reset", "/api/style-presets", "/api/style-presets/delete", "/api/admin/production", "/api/admin/calibration", "/api/music-tracks", "/api/music-tracks/delete", "/api/intake", "/api/intake/wizard", "/api/wizard/save", "/api/batch"}:
                with SAVE_LOCK:
                    reply = {"ok": True}
                    if path == "/api/admin/keys":
                        studio_client.save_keys(payload)
                    elif path == "/api/admin/gif":
                        studio_client.save_gif_settings(payload)
                    elif path == "/api/admin/profile":
                        studio_client.save_profile(payload, builds.values())
                    elif path == "/api/admin/skin":
                        studio_client.save_skin(payload, builds.values())
                    elif path == "/api/admin/skin/update":
                        reply = studio_client.update_skin(payload, builds.values())
                    elif path == "/api/admin/portrait/update":
                        reply = studio_client.update_portrait(payload, builds.values())
                    elif path == "/api/admin/skin/delete":
                        reply = studio_client.delete_skin(payload, builds.values())
                    elif path == "/api/style/reset":
                        reply = studio_wizard.reset_style_to_factory(builds.values())
                    elif path == "/api/admin/production":
                        studio_production.save_production(payload, builds.values())
                    elif path == "/api/music-tracks":
                        raw_audio = files.get("audio")
                        if raw_audio is None:
                            raw_audio = studio_production.audio_bytes(payload.get("audio"))
                        track_name = str(payload.get("name") or filenames.get("audio") or "music.wav").strip()
                        set_active = str(payload.get("setActive") or "").lower() in {"1", "true"}
                        reply = studio_production.add_music_track(raw_audio, track_name, builds.values(), set_active=set_active)
                    elif path == "/api/music-tracks/delete":
                        reply = studio_production.remove_music_track(payload.get("id") if isinstance(payload, dict) else "", builds.values())
                    elif path == "/api/style-presets":
                        reply = studio_wizard.save_custom_preset(payload)
                    elif path == "/api/style-presets/delete":
                        reply = studio_wizard.delete_custom_preset(payload.get("id") if isinstance(payload, dict) else "")
                    elif path == "/api/admin/calibration":
                        from studio_calibration import upload
                        reply = upload(payload)
                        build = studio_preview.releases()[reply["slug"]]
                        if studio_workflow.workflow(reply["slug"], build)["step"] == "materials":
                            queue_stage([reply["slug"]], {reply["slug"]: build}, "materials")
                    elif path == "/api/intake":
                        reply = {"items": studio_workflow.intake(payload["items"], payload["format"])}
                    elif path == "/api/intake/wizard":
                        reply = studio_wizard.wizard_intake(payload, files=files, filenames=filenames)
                    elif path == "/api/wizard/save":
                        reply = studio_wizard.save_wizard(payload, builds.values())
                    else:
                        queue_stage(payload["slugs"], builds, payload["action"])
                self.send_json(reply)
                return
            if build and parts[:2] == ["api", "approve"]:
                with SAVE_LOCK:
                    if JOBS.get(slug, {}).get("status") in {"queued", "running"}:
                        raise ValueError("Дождитесь завершения задачи")
                    step = studio_workflow.workflow(
                        slug,
                        build,
                        payload["gate"],
                        single=payload.get("singleVersion") is True,
                        skip_cover=payload.get("skipCover") is True,
                    )
                    if payload["gate"] == "voice" and step["step"] in {"materials", "gifs"}:
                        queue_stage([slug], builds, "materials")
                    elif payload["gate"] == "draft":
                        if step["step"] == "cover":
                            try:
                                ensure_cover_prompt(slug, build)
                            except Exception:
                                pass
                            if studio_client.gif_mode() == "kie" and studio_client.env_value("KIE_API_KEY"):
                                stage_act = "cover_only" if step["singleVersion"] else "cover"
                                msg = (
                                    "Запущена генерация обложки 9:16 через Kie.ai."
                                    if step["singleVersion"]
                                    else "Запущена генерация обложки через Kie.ai и сборка 2-й версии."
                                )
                                queue_stage([slug], builds, stage_act)
                                step = {**step, "queued": stage_act, "task": msg}
                        elif step["step"] == "platforms":
                            queue_stage([slug], builds, "platforms")
                            step = {**step, "queued": "platforms", "task": "Запущена сборка 2-й версии для площадок."}
                    self.send_json(step)
                return
            if build and parts[:2] == ["api", "cover"]:
                with SAVE_LOCK:
                    if JOBS.get(slug, {}).get("status") in {"queued", "running"}:
                        raise ValueError("Дождитесь завершения текущей задачи выпуска")
                    if is_cover_multipart:
                        raw_cover = files.get("cover")
                        if not raw_cover:
                            raise ValueError("Выберите файл обложки PNG, JPG или WEBP")
                        import_cover_upload(slug, build, raw_cover, filenames.get("cover", "cover.png"))
                        wf = studio_workflow.workflow(slug, build)
                        queued = False
                        if wf["step"] == "platforms":
                            queue_stage([slug], builds, "platforms")
                            queued = True
                        self.send_json({"ok": True, "step": wf["step"], "queued": queued, "hasCover": True})
                        return
                    action = str(payload.get("action") or "").strip()
                    if action == "prompt":
                        bg = str(payload.get("bg") or "auto").strip().lower()
                        if bg not in {"paper", "white", "dark", "red", "accent", "auto"}:
                            bg = "auto"
                        layout = str(payload.get("layout") or "auto").strip()
                        if layout not in {"auto", "hero_object", "split_vs", "ui_focus", "macro_type", "editorial_action", "bento_duo"}:
                            layout = "auto"
                        meta = ensure_cover_prompt(
                            slug,
                            build,
                            bg=bg,
                            layout=layout,
                            headline=str(payload.get("headline") or "").strip(),
                            subtitle=str(payload.get("subtitle") or "").strip(),
                            scene=str(payload.get("scene") or "").strip(),
                        )
                        self.send_json({"ok": True, "coverMeta": meta})
                        return
                    if action == "generate":
                        studio_workflow.set_skip_cover(slug, build, False)
                        wf = studio_workflow.workflow(slug, build)
                        has_other = studio_preview.review_files(slug, build)["other"].is_file()
                        stage_action = "cover_only" if (wf["singleVersion"] or has_other) else "cover"
                        queue_stage([slug], builds, stage_action)
                        self.send_json({"ok": True, "queued": stage_action, "job": JOBS[slug]})
                        return
                    if action == "skip_cover":
                        wf = studio_workflow.workflow(slug, build)
                        if not wf["approved"]["draft"]:
                            raise ValueError("Сначала утвердите черновик")
                        wf = studio_workflow.set_skip_cover(slug, build, True)
                        has_other = studio_preview.review_files(slug, build)["other"].is_file()
                        if not wf["singleVersion"] and not has_other and payload.get("render") is not False:
                            queue_stage([slug], builds, "platforms")
                            self.send_json({
                                "ok": True,
                                "queued": "platforms",
                                "job": JOBS[slug],
                                "step": wf["step"],
                                "skipCover": True,
                            })
                            return
                        if payload.get("approveFinal") is True and wf["step"] == "approve-final":
                            wf = studio_workflow.workflow(slug, build, "final", skip_cover=True)
                        self.send_json({
                            "ok": True,
                            "queued": False,
                            "step": wf["step"],
                            "skipCover": bool(wf.get("skipCover")),
                            "approved": wf["approved"],
                        })
                        return
                    if action == "restore_cover":
                        wf = studio_workflow.set_skip_cover(slug, build, False)
                        self.send_json({
                            "ok": True,
                            "step": wf["step"],
                            "skipCover": bool(wf.get("skipCover")),
                            "needsCover": wf["needsCover"],
                        })
                        return
                    if action == "render_platforms":
                        wf = studio_workflow.workflow(slug, build)
                        if wf["singleVersion"]:
                            raise ValueError("Для этого выпуска 2-я версия не требуется")
                        queue_stage([slug], builds, "platforms")
                        self.send_json({"ok": True, "queued": "platforms", "job": JOBS[slug]})
                        return
                    raise ValueError("Неизвестное действие с обложкой")
                return
            if build and parts[:2] == ["api", "plan"] and len(parts) == 4 and parts[3] == "card":
                with SAVE_LOCK:
                    edits = payload.get("edits") if isinstance(payload.get("edits"), list) else [payload]
                    res = patch_plan_cards(slug, build, edits)
                    if payload.get("render") is True:
                        cur_job = JOBS.get(slug, {})
                        if cur_job.get("status") in {"queued", "running"} and cur_job.get("action") == "quick_render":
                            res["alreadyQueued"] = True
                            res["job"] = cur_job
                        else:
                            queue_stage([slug], builds, "quick_render")
                            res["queued"] = "quick_render"
                            res["job"] = JOBS[slug]
                    self.send_json(res)
                return
            if build and parts[:2] == ["api", "speaker-video"]:
                with SAVE_LOCK:
                    res = update_speaker_video_crop(slug, build, payload)
                    if payload.get("render") is True:
                        cur_job = JOBS.get(slug, {})
                        if cur_job.get("status") in {"queued", "running"} and cur_job.get("action") == "quick_render":
                            res["alreadyQueued"] = True
                            res["job"] = cur_job
                        else:
                            queue_stage([slug], builds, "quick_render")
                            res["queued"] = "quick_render"
                            res["job"] = JOBS[slug]
                    self.send_json(res)
                return
            if build and parts[:2] == ["api", "retry"]:
                with SAVE_LOCK:
                    cur_job = job_state(slug, build)
                    retry_action = str(payload.get("action") or cur_job.get("action") or "").strip()
                    if retry_action not in {"voice", "draft", "materials", "gif", "cover", "cover_only", "platforms", "quick_render"}:
                        raise ValueError("Нет упавшего этапа для повтора")
                    queue_stage([slug], builds, retry_action)
                    self.send_json({"ok": True, "queued": retry_action, "job": JOBS[slug]})
                return
            if build and parts[:2] == ["api", "open"]:
                wf = studio_workflow.workflow(slug, build)
                req_plat = str(payload.get("platform") or "").strip().lower()
                primary = req_plat if req_plat in {"instagram", "other", "clean"} else wf["primaryPlatform"]
                key = studio_preview.prepare(slug, build)
                stage = studio_preview.STAGES[key][2]
                plan = json.loads((stage / "scene-plan.json").read_text())
                audio_cands = (
                    ("public/audio_mix_clean.wav", "out/voice_clean_spliced.wav", "public/audio_mix.wav", "voice.wav")
                    if primary == "clean"
                    else ("public/audio_mix_other.wav", "out/voice_other_spliced.wav", "public/audio_mix.wav", "voice.wav")
                    if primary == "other"
                    else ("public/audio_mix.wav", "voice.wav")
                )
                audio = next((cand for cand in audio_cands if (stage / cand).is_file()), "voice.wav")
                result = {"key": key, "fps": plan.get("fps", 30),
                          "audio": f"/stage/{key}/{audio}" if (stage / audio).is_file() else None}
                if payload.get("review"):
                    result["map"] = studio_preview.review_map(stage, payload["review"], platform=primary)
                    ds = sync_design_system.style_for_build(stage)
                    if primary in {"other", "clean"}:
                        ds.setdefault("cta", {})["preview_platform"] = primary
                    result["html"] = studio_preview.frame_document(key, ds)
                self.send_json(result)
                return
            if build and parts[:2] in (["api", "draft"], ["api", "gif"]):
                with SAVE_LOCK:
                    queue_stage([slug], builds, parts[1])
                self.send_json(JOBS[slug])
                return
            if path == "/api/tokens" or (build and parts[:2] == ["api", "tokens"]):
                with SAVE_LOCK:
                    save_editor_style(payload, build, builds)
                self.send_json({"ok": True})
                return
            self.send_error(HTTPStatus.NOT_FOUND)
        except (ValueError, KeyError, TypeError) as err:
            self.send_json({"error": str(err)}, HTTPStatus.BAD_REQUEST)
        except Exception as err:
            self.send_json({"error": str(err)}, HTTPStatus.INTERNAL_SERVER_ERROR)


def save_editor_style(payload, build, builds):
    """Сохранить настройки редактора в студии или в выбранном выпуске."""
    targets = [build] if build else []
    if any(JOBS.get(slug, {}).get("status") in {"queued", "running"}
           for slug, current in builds.items() if current in targets):
        raise ValueError("Дождитесь завершения текущей задачи выпуска")
    fields = ("animation_preferences", "active_theme", "palettes", "backgrounds", "background_style",
              "caption_style", "card_defaults", "typography", "gif_prompt_profile", "arrow_defaults",
              "bento_grids", "style_preset", "visual_style_preset")
    changes = {key: payload[key] for key in fields if key in payload}
    writes = {}

    def prepare_style(current):
        path = current / "release-style.json" if current else DESIGN_PATH
        ds = sync_design_system.style_for_build(current) if current else json.loads(path.read_text())
        if "animation_preferences" in changes:
            requested = changes["animation_preferences"]
            if not isinstance(requested, dict):
                raise ValueError("Укажите настройки оформления.")
            preferences = studio_appearance.validate_preferences({**studio_appearance.preferences(ds), **requested})
            merged_prefs = {**ds.get("animation_preferences", {}), **preferences}
            if "direction" in requested and "direction" not in preferences:
                merged_prefs.pop("direction", None)
            if "image_direction" in requested and "image_direction" not in preferences:
                merged_prefs.pop("image_direction", None)
            ds["animation_preferences"] = merged_prefs
        # The editor submits complete groups. Replacing the group clears removed overrides.
        ds.update({key: value for key, value in changes.items() if key != "animation_preferences"})
        writes[path] = json.dumps(ds, ensure_ascii=False, indent=2) + "\n"
        if current:
            rail = (current / "src/Reel.tsx").is_file()
            dest = current / "src" / ("theme_tokens.ts" if rail else "theme_tokens.js")
            writes[dest] = sync_design_system.serialize_tokens(ds, "explainer" if rail else "tactile")
        else:
            writes[sync_design_system.TACTILE_OUT] = sync_design_system.serialize_tokens(ds, "tactile")
            writes[sync_design_system.EXPLAINER_OUT] = sync_design_system.serialize_tokens(ds, "explainer")

    if not build:
        # Именованные цвета ссылаются на палитру общего шаблона.
        changes.setdefault("palettes", json.loads(DESIGN_PATH.read_text())["palettes"])
        prepare_style(None)
    for target in targets:
        prepare_style(target)

    previous = {}
    try:
        for path, content in writes.items():
            old = path.read_text() if path.is_file() else None
            if old != content:
                previous[path] = old
                sync_design_system.atomic_write(path, content)
    except OSError:
        for path, old in reversed(previous.items()):
            if old is None:
                path.unlink(missing_ok=True)
            else:
                sync_design_system.atomic_write(path, old)
        raise


def find_available_port(start_port: int, max_attempts: int = 20) -> int:
    for port in range(start_port, start_port + max_attempts):
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
            try:
                s.bind(("127.0.0.1", port))
                return port
            except OSError:
                continue
    return start_port


def main() -> None:
    parser = argparse.ArgumentParser(description="Локальный сервер студии Flow Reels.")
    parser.add_argument("--port", type=int, default=8765, help="Порт сервера (по умолчанию 8765)")
    parser.add_argument("--no-open", action="store_true", help="Не открывать браузер автоматически")
    parser.add_argument("--reel", default="")
    parser.add_argument("--review", default="")
    args = parser.parse_args()
    page = ("/review.html?reel=" + quote(args.review, safe="") if args.review else
            "/?reel=" + quote(args.reel, safe="") if args.reel else "")

    # Одна очередь задач на клиентскую копию, в том числе при повторном открытии студии.
    state_dir = ROOT_DIR / "exports/.studio"
    state_dir.mkdir(parents=True, exist_ok=True)
    instance = (state_dir / "server.lock").open("a+")
    try:
        fcntl.flock(instance, fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        instance.seek(0)
        url = instance.read().strip()
        if not url:
            raise SystemExit("Студия запускается. Повторите открытие через секунду.")
        url += page
        print(f"Студия уже работает: {url}")
        return

    port = find_available_port(args.port)
    server_address = ("127.0.0.1", port)
    server = ThreadingHTTPServer(server_address, StyleStudioHandler)
    url = f"http://127.0.0.1:{port}"

    instance.seek(0)
    instance.truncate()
    instance.write(url)
    instance.flush()

    url += page

    print(f"\n==================================================================")
    print(f"FLOW REELS — СТУДИЯ РОЛИКОВ")
    print(f"==================================================================")
    print(f"Локальный адрес:  {url}")
    print(f"Дизайн-система:   {DESIGN_PATH}")
    print(f"Остановить:       Ctrl+C\n")

    if not args.no_open:
        threading.Timer(0.4, lambda: webbrowser.open(url)).start()

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[INFO] Сервер студии остановлен.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
