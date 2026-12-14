"""Следующий производственный шаг по материалам и согласованиям выпуска."""
import json
import re
import subprocess
from shlex import quote
import fcntl

import studio_activity
from platform_cta import _load_release_meta, has_split_voice_inputs, resolve_release_platforms
from studio_client import gif_mode
from studio_preview import details, plan_path, review_files
from sync_design_system import ROOT_DIR, atomic_write

GATES = ("voice", "draft", "final")


def voice_file(build):
    f = build / "voice.wav"
    return f if f.is_file() else build.parent / "voice.wav"


def reel_wishes(build):
    """Читает ТЗ выпуска с поддержкой ранее сохранённых пожеланий."""
    meta = _load_release_meta(build)
    wishes = meta.get("wishes") or meta.get("visual_wishes")
    if isinstance(wishes, str) and wishes.strip():
        return wishes

    for source in (plan_path(build), build / "release-style.json"):
        try:
            data = json.loads(source.read_text(encoding="utf-8"))
        except (OSError, ValueError):
            continue
        if not isinstance(data, dict):
            continue
        prefs = data.get("animation_preferences")
        if isinstance(prefs, dict):
            data = prefs
        wishes = data.get("wishes") or data.get("visual_wishes")
        if isinstance(wishes, str) and wishes.strip():
            return wishes
    return ""


def voice_review_tracks(build):
    if not has_split_voice_inputs(build):
        return []
    folders = (build, build.parent) if build.name == "build" and build.parent.name == "assets" else (build,)
    tracks = []
    for kind, label, name, optional_text in (
        ("voice-main", "Основная дорожка", "voice_main.wav", None),
        ("voice-instagram", "Призыв для Instagram", "voice_cta_instagram.wav", "voice-cta-instagram.txt"),
        ("voice-other", "Призыв для TikTok и YouTube", "voice_cta_other.wav", "voice-cta-other.txt"),
    ):
        if optional_text and not any(
            (folder / optional_text).is_file()
            and (folder / optional_text).read_text(encoding="utf-8").strip()
            for folder in folders
        ):
            continue
        path = next((folder / name for folder in folders if (folder / name).is_file()), build / name)
        tracks.append((kind, label, path))
    return tracks


def voice_gate_paths(build):
    return [voice_file(build), *(path for _, _, path in voice_review_tracks(build))]


def voice_ready(build):
    return bool(stamps(voice_gate_paths(build)))


def gate_files(slug, build, single=False, *, primary="instagram", needs_cover=True):
    files = review_files(slug, build)
    draft = [files[k] for k in (primary, "scenes", "contact")]
    if not single:
        final = [files["cover"], files["other"]] if needs_cover else [files["other"]]
    elif needs_cover:
        final = [files["cover"]]
    else:
        final = draft
    return {"voice": voice_gate_paths(build),
            "draft": draft,
            "final": final}


def stamps(paths):
    if not all(p.is_file() and p.stat().st_size for p in paths):
        return None
    return [[p.name, p.stat().st_size, p.stat().st_mtime_ns] for p in paths]


def set_skip_cover(slug, build, skip=True):
    """Включает или снимает режим выпуска без обложки 9:16 в studio-approvals.json."""
    with (build / ".studio-approvals.lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        receipt = build / "studio-approvals.json"
        saved = json.loads(receipt.read_text()) if receipt.is_file() else {}
        if skip:
            saved["skip_cover"] = True
        else:
            saved.pop("skip_cover", None)
        atomic_write(receipt, json.dumps(saved, indent=2) + "\n")
        return _workflow(slug, build)


def workflow(slug, build, approve=None, *, single=False, skip_cover=False):
    if approve:
        with (build / ".studio-approvals.lock").open("a") as lock:
            fcntl.flock(lock, fcntl.LOCK_EX)
            return _workflow(slug, build, approve, single=single, skip_cover=skip_cover)
    return _workflow(slug, build)


def _workflow(slug, build, approve=None, *, single=False, skip_cover=False):
    receipt = build / "studio-approvals.json"
    saved = json.loads(receipt.read_text()) if receipt.is_file() else {}
    if approve is not None and approve not in (*GATES, "delivered"):
        raise ValueError("Неизвестный этап согласования")
    if single and approve != "final":
        raise ValueError("Используйте --single-version при финальном утверждении")
    explicit_single = bool(single)
    effective_skip_cover = bool(skip_cover) or bool(saved.get("skip_cover", False))
    policy = resolve_release_platforms(
        build,
        explicit_single=explicit_single,
        saved_single=bool(saved.get("single_version", False)),
        skip_cover=effective_skip_cover,
    )
    single = bool(policy["single_version"])
    primary = policy["primary_platform"]
    needs_cover = bool(policy["needs_cover"])
    rf = review_files(slug, build)
    files = gate_files(slug, build, single, primary=primary, needs_cover=needs_cover)
    current = {k: stamps(paths) for k, paths in files.items()}
    # При обновлении озвучки прежние согласования следующих этапов теряют силу.
    valid = {}
    for i, gate in enumerate(GATES):
        valid[gate] = bool(current[gate] and saved.get(gate) == current[gate]
                           and all(valid[g] for g in GATES[:i]))
    info = details(slug, build)
    # После правки входных файлов старый черновик нельзя утвердить как новый.
    inputs = [plan_path(build), plan_path(build).parent / "captions.json", build / "captions.json",
              voice_file(build), build / "release-style.json", build / "calibration-inputs.json"]
    source_time = max((p.stat().st_mtime_ns for p in inputs if p.is_file()), default=0)
    if current["draft"] and source_time > files["draft"][0].stat().st_mtime_ns:
        current["draft"] = None
        valid["draft"] = valid["final"] = False
    if not single and current["final"] and current["draft"]:
        non_cover_finals = [p for p in files["final"] if p != rf["cover"]]
        if non_cover_finals and min(p.stat().st_mtime_ns for p in non_cover_finals) < source_time:
            current["final"] = None
            valid["final"] = False
    calibration = (build / "calibration-inputs.json").is_file()
    materials = build / "studio-materials.json"
    requires_qa = calibration or (materials.is_file() and json.loads(materials.read_text()).get("version", 1) >= 2)
    if requires_qa and current["draft"]:
        from studio_calibration import reviewed
        if not reviewed(slug, build):
            valid["draft"] = valid["final"] = False
        elif valid["final"] and not single and not reviewed(slug, build, ("other",)):
            valid["final"] = False
    if approve == "delivered":
        if not valid["final"]:
            raise ValueError("Сначала утвердите финальные материалы")
        saved["delivered"] = current["final"]
        atomic_write(receipt, json.dumps(saved, indent=2) + "\n")
        meta_candidates = [
            build.parent.parent / "meta.json",
            build.parent / "meta.json",
            build / "meta.json"
        ]
        meta_file = next((p for p in meta_candidates if p.is_file()), None)
        if meta_file:
            try:
                m_data = json.loads(meta_file.read_text(encoding="utf-8"))
                m_data["status"] = "Создано"
                atomic_write(meta_file, json.dumps(m_data, ensure_ascii=False, indent=2) + "\n")
            except Exception:
                pass
        return _workflow(slug, build)
    if approve:
        i = GATES.index(approve)
        if approve == "voice" and has_split_voice_inputs(build):
            activity = studio_activity.read(build)
            if activity.get("action") == "voice" and activity.get("status") == "running":
                raise ValueError("Дождитесь завершения озвучки")
        if (not current[approve] or not all(valid[g] for g in GATES[:i])
                or (approve != "voice" and not info["canRender"])):
            raise ValueError("Сначала подготовьте материалы этапа и согласуйте предыдущий этап")
        if requires_qa and approve in ("draft", "final"):
            from studio_calibration import reviewed
            variants = ("other",) if approve == "final" and not single else ()
            if not reviewed(slug, build, variants):
                raise ValueError("Проверьте кадры и звук текущего рендера и запишите результат через ./reel visual-qa")
        if approve == "final" and explicit_single:
            saved["single_version"] = True
        if approve == "final" and skip_cover:
            saved["skip_cover"] = True
        if not valid[approve]:
            saved.pop("delivered", None)
            for k in GATES[i:]:
                saved.pop(k, None)
            saved[approve] = current[approve]
            atomic_write(receipt, json.dumps(saved, indent=2) + "\n")
        return _workflow(slug, build)
    s = quote(slug)
    plan = quote(str(plan_path(build)))
    auto_gifs = gif_mode() == "kie"
    wishes = reel_wishes(build)
    wishes_note = f"\n\nУчтите ТЗ клиента при сборке ролика.\nТЗ клиента:\n{wishes}" if wishes else ""
    if not current["voice"]:
        step, task = "voice", f"Подготовить текст: ./reel prep-voice {s} && ./reel lint-voice {s}. По команде на озвучку: ./reel voice {s}.{wishes_note}"
    elif not valid["voice"]:
        tracks = voice_review_tracks(build)
        attachments = ", ".join(f"{label.lower()} — `{path.name}`" for _, label, path in tracks)
        task = f"Показать отдельно {attachments} и текст диктора. Дождаться утверждения озвучки." if tracks else (
            "Показать voice.wav и текст диктора. Дождаться утверждения озвучки."
        )
        step = "approve-voice"
    elif info["ready"] and info["issue"] and "промпты" not in info["issue"] and (
        info["captions"] or bool(json.loads(plan_path(build).read_text()).get("captions")) or (plan_path(build).parent / "captions.json").is_file()
    ):
        step, task = "plan", f"{info['issue']}. Исправьте {plan} по речи и вызовите ./reel materials {s}.{wishes_note}"
    elif not info["ready"] or info["issue"]:
        step, task = "materials", f"{info['issue'] or 'Подготовьте сцены и субтитры'}. ./reel materials {s}. Сверьте смысл сцен."
        if not auto_gifs:
            task += " Выдайте промпты отдельно."
        task += wishes_note
    elif info["missing"]:
        step = "gifs"
        instructions = []
        manual = info["manualGifs"] if auto_gifs else info["missing"]
        pending = [name for name in info["missing"] if name not in manual]
        if pending:
            instructions.append(
                f"Сверьте план, запустите ./reel gif {s} (Kie.ai API) и проверьте 1 общий лист gif_review_sheet.jpg (действие, кириллица, фон). "
                f"Если промпт отклонён или картинка слабая — модифицируйте его и повторите ./reel gif {s} --regenerate <имя> --prompt '...' (2–3 раза). "
                f"Ожидаются: {', '.join(pending)}."
            )
        if manual:
            if auto_gifs:
                instructions.append(
                    f"Отклонённые Kie.ai GIF: {', '.join(manual)}. НЕ отправляй пользователя генерировать вручную сразу — "
                    f"проанализируй ошибку, сильно измени визуальную метафору/сюжет и перезапусти ./reel gif {s} --regenerate <имя> --prompt '...' "
                    f"(до 3+ разных переосмыслений). Только если все попытки переосмысления отклонены, используй gif-inbox/prompts-fallback.md и --import."
                )
            else:
                instructions.append(
                    f"Передайте промпты из gif-inbox/prompts.md для GIF: {', '.join(manual)}. "
                    f"После получения файлов: ./reel sticker --plan {plan} --slug {s} --import и проверьте gif_review_sheet.jpg."
                )
        task = " ".join(instructions) + wishes_note
    elif not current["draft"]:
        plat_flag = f"--platform {primary}"
        step, task = "draft", f"Проверьте gif_review_sheet.jpg и соберите ./reel render {s} {plat_flag} (проверьте scene_review.jpg).{wishes_note}"
    elif requires_qa and not reviewed(slug, build):
        step, task = "visual-qa", f"Просмотрите scene_review.jpg (включая тест без звука на смысл плашек и GIF). Исправьте дефекты и запишите результат: ./reel visual-qa {s} --notes ..."
    elif not valid["draft"]:
        draft_label = "YouTube/TikTok" if primary == "other" else ("ролик" if policy["mode"] == "no_cta" else "Instagram")
        step, task = "approve-draft", f"Показать {draft_label} MP4 и раскадровку scene_review.jpg. Дождаться утверждения черновика."
    elif calibration:
        reference = json.loads((ROOT_DIR / "design-system.json").read_text()).get("calibration", {})
        from studio_calibration import needs_gif_review, revision
        if reference.get("slug") == slug and reference.get("revision") == revision(slug, build):
            step, task = "done", "Эталон студии утверждён."
        elif needs_gif_review(build):
            step, task = "calibration", (
                f"Перейдите к версии с GIF: ./reel calibration {s} --with-gifs. "
                f"Разместите GIF в согласованных сценах и вызовите ./reel materials {s} для промптов."
            )
        else:
            step, task = "calibration", f"После утверждения клиента сохраните эталон: ./reel calibration {s} --approve 'правила производства'."
    elif needs_cover and not rf["cover"].is_file():
        render_suffix = "" if single else " --render"
        if auto_gifs:
            action_hint = (
                f"Сгенерируйте обложку 9:16 через Kie.ai: ./reel cover {s} (или загрузите файл в студии)."
                if single
                else f"Сгенерируйте обложку через Kie.ai и соберите 2-ю версию одной командой: ./reel cover {s} --render (или загрузите файл в студии)."
            )
            step, task = "cover", action_hint
        else:
            step, task = "cover", f"Передайте готовый промпт из ./reel cover {s} --prompt-only (строго без персонажа, с затемнением внизу). После получения файла выполните: ./reel cover {s} --import <путь>{render_suffix} (или загрузите в студии)."
    elif not single and not current["final"]:
        step, task = "platforms", f"Соберите 2-ю версию одной командой: ./reel render {s} --platform all."
    elif requires_qa and not single and not reviewed(slug, build, ("other",)):
        step, task = "visual-qa", f"Запустите ./reel render {s} --platform other для автопроверки 2-й версии (либо ./reel visual-qa {s} --platform other --notes ...)."
    elif not valid["final"]:
        if single and needs_cover:
            final_msg = "Обложка и видео готовы. Покажите финальный комплект или утвердите в студии."
        elif single:
            final_msg = "Финальное видео готово. Покажите выпуск или утвердите в студии."
        elif needs_cover:
            final_msg = "Обложка и обе версии готовы. Покажите финальный комплект или утвердите в студии."
        else:
            final_msg = "Обе версии готовы (без обложки). Покажите финальный комплект или утвердите в студии."
        step, task = "approve-final", final_msg
    elif saved.get("delivered") == current["final"]:
        step, task = "done", "Выпуск сдан."
    else:
        if policy["mode"] == "other_only":
            approved_message = "Версия YouTube/TikTok и обложка утверждены." if needs_cover else "Версия YouTube/TikTok утверждена."
        elif policy["mode"] == "no_cta":
            approved_message = "Ролик и обложка утверждены." if needs_cover else "Ролик утверждён."
        elif single:
            approved_message = "Версия Instagram утверждена."
        else:
            approved_message = "Все версии утверждены."
        step, task = "delivery", approved_message + " Можно скачать материалы или отправить их по команде клиента."
    return {
        "step": step,
        "task": task,
        "approved": valid,
        "singleVersion": bool(single),
        "needsCover": bool(needs_cover),
        "skipCover": bool(effective_skip_cover),
        "primaryPlatform": primary,
        "mode": policy["mode"],
        "metaPlatforms": list(policy["meta_platforms"]),
    }


def intake(items, fmt):
    if fmt not in {"tactile", "explainer"} or not isinstance(items, list) or not 1 <= len(items) <= 100:
        raise ValueError("Выберите формат и добавьте от 1 до 100 сценариев")
    alphabet = dict(zip("абвгдеёжзийклмнопрстуфхцчшщъыьэюя",
                        "a b v g d e yo zh z i y k l m n o p r s t u f kh ts ch sh shch _ y _ e yu ya".split()))
    prepared = {}
    for item in items:
        title, script = item["title"].strip(), item["script"].strip()
        latin = "".join(alphabet.get(c, c) for c in title.lower())
        slug = re.sub("[^a-z0-9]+", "-", latin).strip("-")[:70].rstrip("-")
        if not slug or len(title)>160 or not script or slug in prepared or slug in {"assets","exports","templates","char"}:
            raise ValueError("Проверьте названия и тексты: каждому выпуску нужно уникальное название")
        prepared[slug] = (title, script)
    results = []
    for slug, (title, script) in prepared.items():
        build = ROOT_DIR / "reels" / slug
        source = build / "script.txt"
        if build.exists() or build.is_symlink():
            identical = source.is_file() and source.read_text().strip() == script
            results.append({"slug": slug, "status": "Уже добавлен" if identical else "Название занято"})
            continue
        proc = subprocess.run([ROOT_DIR / "reel", "new", slug, "--format", fmt], cwd=ROOT_DIR, capture_output=True)
        if proc.returncode:
            results.append({"slug": slug, "status": "Ошибка создания выпуска"})
            continue
        atomic_write(source, script + "\n")
        meta = build.resolve().parent.parent / "meta.json"
        record = json.loads(meta.read_text()) if meta.exists() else {}
        record["title"] = title
        atomic_write(meta, json.dumps(record, ensure_ascii=False, indent=2) + "\n")
        results.append({"slug": slug, "status": "Создан"})
    return results
