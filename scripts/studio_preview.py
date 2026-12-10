"""Готовит приватную рабочую копию сцены для живого предпросмотра."""
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from threading import Lock
from uuid import uuid4

from platform_cta import build_platform_payloads, resolve_release_platforms
from studio_production import calibration_preview, gif_target_for_build
from sync_design_system import ROOT_DIR, font_stylesheet, serialize_tokens, style_for_build

RAIL = ROOT_DIR / "assets/templates/explainer-rail"
EDITOR = ROOT_DIR / "tools/style_editor"
CACHE = tempfile.TemporaryDirectory(prefix="flow-scenes-")
STAGES = {}
TEMPLATE_RAIL_STATE = {"stamp": None, "stage": None}
LOCK = Lock()


def ensure_template_rail_stage():
    timeline_src = EDITOR / "sample_rail_timeline.json"
    bundler_src = EDITOR / "bundle_player.cjs"
    inputs = sorted(p for p in (RAIL / "src").rglob("*") if p.is_file()) + [timeline_src, bundler_src]
    stamp = tuple((str(p), p.stat().st_mtime_ns) for p in inputs if p.exists())
    with LOCK:
        cached_stage = TEMPLATE_RAIL_STATE.get("stage")
        if TEMPLATE_RAIL_STATE.get("stamp") == stamp and cached_stage and (cached_stage / "rail.js").is_file():
            return cached_stage
        stage = Path(CACHE.name) / f"template-rail-{uuid4().hex[:8]}" / "build"
        stage.mkdir(parents=True, exist_ok=True)
        try:
            shutil.copytree(RAIL / "src", stage / "src")
            shutil.copy2(timeline_src, stage / "src/timeline.json")
            if (RAIL / "public").is_dir():
                (stage / "public").symlink_to(RAIL / "public", target_is_directory=True)
            node_bin = shutil.which("node") or "/opt/homebrew/bin/node"
            subprocess.run([node_bin, bundler_src, stage, RAIL], check=True)
        except Exception:
            shutil.rmtree(stage.parent, ignore_errors=True)
            raise
        old_stage = TEMPLATE_RAIL_STATE.get("stage")
        TEMPLATE_RAIL_STATE["stamp"] = stamp
        TEMPLATE_RAIL_STATE["stage"] = stage
        if old_stage and old_stage.parent.exists():
            shutil.rmtree(old_stage.parent, ignore_errors=True)
        return stage


def releases():
    result = {}
    for link in (ROOT_DIR / "reels").iterdir():
        build = link.resolve()
        if not (build.is_relative_to(ROOT_DIR / "exports") or build.parent == ROOT_DIR / "reels"):
            continue
        if (build / "index.html").is_file() or (build / "src/Reel.tsx").is_file():
            result[link.name] = build
    return result


def plan_path(build):
    primary = build.parent / "scene-plan.json"
    return primary if primary.is_file() else build / "scene-plan.json"


def review_files(slug, build):
    folder = build.parent.parent
    files = {"cover": folder / f"{slug}_cover.png", "cover-prompt": build.parent / "cover-inbox/prompt.md",
             "instagram": folder / f"{slug}_instagram.mp4", "contact": folder / f"{slug}_contact_sheet.jpg",
             "scenes": folder / f"{slug}_scene_review.jpg",
             "other": folder / f"{slug}_other.mp4",
             "clean": folder / f"{slug}_clean.mp4",
             "youtube": folder / f"{slug}_youtube.mp4", "tiktok": folder / f"{slug}_tiktok.mp4"}
    if not files["scenes"].is_file():
        files["scenes"] = build / "out/contact_sheet_scene_review.jpg"
    return files


def _extra_gif_style_tokens(style):
    extra = {}
    ag = style.get("accent_gradient")
    if isinstance(ag, dict) and ag.get("enabled") and ag.get("color2"):
        extra["accent_gradient"] = {"enabled": True, "color2": ag.get("color2")}
    cd = style.get("card_defaults") or {}
    for key in ("badge_fill", "badge_ink", "kpi_color", "stamp_color", "shadow_glow_color"):
        val = cd.get(key)
        if val:
            extra[f"card_defaults.{key}"] = val
    arrow_def = style.get("arrow_defaults") or {}
    if arrow_def.get("color"):
        extra["arrow_defaults.color"] = arrow_def["color"]
    dark_hl = str(((style.get("backgrounds") or {}).get("dark") or {}).get("highlight") or "").strip().upper()
    arrow_yellow = str(((arrow_def.get("colors") or {}).get("yellow")) or "").strip()
    if arrow_yellow and arrow_yellow.upper() != dark_hl:
        extra["arrow_defaults.colors.yellow"] = arrow_yellow
    letter_color = (style.get("lettering_defaults") or {}).get("color")
    if letter_color:
        extra["lettering_defaults.color"] = letter_color
    dark_kw = str((style.get("caption_style") or {}).get("dark_keyword_color") or "").strip()
    if dark_kw and dark_kw.upper() != dark_hl:
        extra["caption_style.dark_keyword_color"] = dark_kw
    bs = style.get("background_style") or {}
    for key in ("white_glow_color", "outro_glow_color"):
        val = str(bs.get(key) or "").strip()
        if val and val.upper() != "#FFFFFF":
            extra[f"background_style.{key}"] = val
    cta = style.get("cta") or {}
    for key in ("badge_bg", "button_bg", "done_bg"):
        val = cta.get(key)
        if val:
            extra[f"cta.{key}"] = val
    return extra


def gif_signature(card, style=None):
    fields = {k: card.get(k) for k in ("type", "name", "prompt", "text", "aspect", "style", "card_bg")}
    for opt_key in ("loop_mode", "framing", "frames"):
        if card.get(opt_key):
            fields[opt_key] = card.get(opt_key)
    if style is not None:
        fields["style_profile"] = {key: style.get(key) for key in (
            "active_theme", "palettes", "backgrounds", "animation_preferences", "gif_prompt_profile", "bento_grids")}
        fields["style_profile"]["media_fill"] = style.get("card_defaults", {}).get("media_fill")
        extra_colors = _extra_gif_style_tokens(style)
        if extra_colors:
            fields["style_profile"]["extra_colors"] = extra_colors
    return hashlib.sha256(json.dumps(fields, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def load_gif_fallback(build):
    fallback = build / ".gif-manual-fallback.json"
    return json.loads(fallback.read_text()) if fallback.is_file() else {}


def details(slug, build):
    plan = plan_path(build)
    try:
        data = json.loads(plan.read_text()) if plan.is_file() else {}
        if data:
            from scene_planner import hydrate_plan_captions
            data = hydrate_plan_captions(data, plan, build)
    except (OSError, ValueError):
        data = {}

    rail = (build / "src/Reel.tsx").is_file()
    names = {c["name"] for s in data.get("screens", []) for c in s.get("cards", [])
             if c.get("type") in {"gif", "image"} and c.get("name")}
    gifs = build / ("public/gifs" if rail else "assets/gifs")
    missing = sorted(n for n in names if not any((root / n / "f_0.png").is_file() for root in (gifs, build.parent / "gifs")))
    cards = [c for screen in data.get("screens", []) for c in screen.get("cards", []) if c.get("type") in {"gif", "image"}]
    style = style_for_build(build)
    receipt = build / "studio-materials.json"
    if receipt.is_file():
        imports = json.loads(receipt.read_text()).get("imports", {})
        snapshot = build / "release-style.json"
        style_time = snapshot.stat().st_mtime_ns if snapshot.is_file() else 0
        for card in cards:
            name = card.get("name")
            if not name or card.get("reuse_confirmed") or name in missing:
                continue
            imported = imports.get(name)
            if imported == gif_signature(card, style):
                continue
            frame = next((root / name / "f_0.png" for root in (gifs, build.parent / "gifs")
                          if (root / name / "f_0.png").is_file()), None)
            if imported != gif_signature(card) or not frame or frame.stat().st_mtime_ns < style_time:
                missing.append(name)
        missing.sort()
    fallback = load_gif_fallback(build)
    manual_gifs = sorted({c["name"] for c in cards if c.get("name") in missing
                          and fallback.get(c["name"]) == gif_signature(c, style)})
    described = [(c.get("name"), "png" if c.get("type") == "image" else "gif") for c in cards if c.get("prompt")]
    prompt_file = next((p for root in (build.parent, build) if (p := root / "gif-inbox/prompts.md").is_file()),
                       build.parent / "gif-inbox/prompts.md")
    published = prompt_file.read_text() if prompt_file.is_file() else ""
    prompts = bool(described) and all(f"Файл — {name}.{ext}\n" in published for name, ext in described)
    captions = bool(data.get("captions")) and all(
        isinstance(c, dict) and any(isinstance(line, str) and line.strip() for line in c.get("lines", []))
        and isinstance(c.get("f"), int) and isinstance(c.get("end"), int) and c["end"] > c["f"] >= 0
        for c in data.get("captions", []))
    if captions:
        fps = data.get("fps", 30)
        word_file = next((p for p in (build / "words.json", build.parent / "words.json") if p.is_file()), None)
        words = json.loads(word_file.read_text()).get("words", []) if word_file else []
        spans = [(c["f"], c["end"]) for c in data["captions"]]
        # Допуск в два кадра учитывает округление времён Whisper.
        spoken = [round((w["s"] + w["e"]) * fps / 2) for w in words if "s" in w and "e" in w]
        if spoken:
            covered = sum(any(start - 2 <= t < end + 2 for start, end in spans) for t in spoken)
            captions = covered >= len(spoken) * .95
    is_calibration = (build / "calibration-inputs.json").is_file()
    ready = bool(data.get("screens"))
    target = gif_target_for_build(build, style)
    issue = ""
    if ready and not captions:
        issue = "Добавьте субтитры по таймингам озвучки"
    elif ready and not is_calibration and data.get("editorial_ready") is False:
        issue = "Каркас сцен требует режиссуры: перепишите label, тексты плашек (num/kpi), оверлеи, lettering и сюжеты GIF/картинок в scene-plan.json и установите editorial_ready: true"
    elif ready and target is not None and calibration_preview(build):
        content = [card for screen in data["screens"] if not screen.get("cta_platform_outro")
                   for card in screen.get("cards", []) if card.get("type") in {"code", "gif", "image"}]
        actual = sum(card["type"] in {"gif", "image"} for card in content)
        if actual > 0:
            issue = f"На этапе калибровки без GIF в плане {actual} визуальных вставок — уберите их для чистого теста оформления"
    if ready and not issue and any(not c.get("prompt") and not c.get("reuse_confirmed") for c in cards):
        issue = "Опишите вставки или явно отметьте точное совпадение с библиотекой (reuse_confirmed)"
    elif ready and not issue and described and not prompts:
        issue = "Подготовьте и покажите промпты GIF/картинок"

    meta = build.parent.parent / "meta.json"
    meta_status = ""
    voice_mode = "text"
    speaker_video = None
    try:
        if meta.is_file():
            meta_data = json.loads(meta.read_text())
            title = meta_data.get("title")
            meta_status = str(meta_data.get("status", "")).strip()
            voice_mode = str(meta_data.get("voice_mode") or "text").strip().lower() or "text"
            if isinstance(meta_data.get("speaker_video"), dict) and meta_data["speaker_video"].get("enabled"):
                speaker_video = meta_data["speaker_video"]
        else:
            title = None
    except (ValueError, OSError):
        title = None
    if speaker_video is None and isinstance(data.get("speaker_video"), dict) and data["speaker_video"].get("enabled"):
        speaker_video = data["speaker_video"]

    has_voice = (build / "voice.wav").is_file() or (build.parent / "voice.wav").is_file()

    approved = {"voice": False, "draft": False, "final": False}
    receipt = build / "studio-approvals.json"
    if receipt.is_file():
        try:
            saved = json.loads(receipt.read_text())
            approved = {k: bool(saved.get(k)) for k in ("voice", "draft", "final")}
        except Exception:
            pass

    if meta_status.lower() in ("создано", "опубликовано", "архив", "готово") or approved.get("final"):
        status = "Создано"
    elif not has_voice:
        status = "Подготовьте озвучку"
    elif not ready:
        status = "После утверждения озвучки подготовьте план сцен"
    elif issue:
        status = issue
    elif missing:
        status = f"Импортировано GIF: {len(names)-len(missing)} из {len(names)}"
        if manual_gifs:
            status += f" · ручной импорт: {len(manual_gifs)}"
    elif (build.parent.parent / f"{slug}_cover.png").is_file():
        status = "Обложка готова · проверьте версии перед отправкой"
    elif (build.parent.parent / f"{slug}_instagram.mp4").is_file() or (build.parent.parent / f"{slug}_other.mp4").is_file():
        policy = resolve_release_platforms(build)
        if (build / "calibration-inputs.json").is_file():
            status = "Тестовый ролик готов к просмотру"
        elif not policy["needs_cover"] and (policy["single_version"] or (build.parent.parent / f"{slug}_other.mp4").is_file()):
            status = "Версии готовы (без обложки) · проверьте перед утверждением"
        elif not policy["needs_cover"]:
            status = "Черновик готов · соберите 2-ю версию без превью"
        else:
            status = "Черновик готов · после утверждения подготовьте обложку"
    else:
        status = "Сцены готовы к проверке и сборке черновика"

    return dict(slug=slug, title=title or data.get("title") or slug, format="explainer" if rail else "tactile",
                ready=ready, issue=issue, captions=captions, canRender=ready and has_voice and not missing and not issue, status=status, missing=missing, prompts=prompts,
                approved=approved, manualGifs=manual_gifs,
                voiceMode=voice_mode,
                speakerVideo=speaker_video,
                gifProgress={"done": len(names) - len(missing), "total": len(names)},
                results=[kind for kind, file in review_files(slug, build).items() if file.is_file()])


def prepare(slug, build):
    info = details(slug, build)
    if not info["ready"]:
        raise ValueError(info["status"])
    rail = info["format"] == "explainer"
    inputs = [plan_path(build), plan_path(build).parent / "captions.json", build / "captions.json",
              build / "voice.wav", build.parent / "voice.wav", build / "words.json",
              build.parent / "words.json", build / "char_config.json", build / "release-style.json",
              build.parent.parent / "meta.json", build.parent / "meta.json", build / "meta.json"]
    for cta_name in ("voice_cta_other.wav", "voice_cta_other.words.json", "voice_cta_youtube.wav",
                     "voice_cta_youtube.words.json", "voice_cta_tiktok.wav", "voice_cta_tiktok.words.json",
                     "voice-main.txt", "voice-cta-instagram.txt",
                     "voice-cta-other.txt", "voice-cta-youtube.txt", "voice-cta-tiktok.txt"):
        inputs.extend((build / cta_name, build.parent / cta_name))
    if not (build / "release-style.json").is_file():
        inputs.append(ROOT_DIR / "design-system.json")
    template = RAIL if rail else ROOT_DIR / "assets/template"
    inputs.extend(p for p in (template / "src").rglob("*") if p.is_file())
    inputs.extend([template / "index.html", ROOT_DIR / "scripts/sync_design_system.py"])
    media = build / ("public" if rail else "assets")
    gifs = media / "gifs"
    if gifs.is_dir():
        inputs.extend(gifs.rglob("*.png"))
    vids = build.parent / "videos"
    if vids.is_dir():
        inputs.extend(vids.glob("*.mp4"))
    signature = tuple((p.name, p.stat().st_mtime_ns) for p in inputs if p.exists())
    policy = resolve_release_platforms(build)
    with LOCK:
        for key, (owner, stamp, _) in STAGES.items():
            if owner == slug and stamp == signature:
                return key
        key = uuid4().hex
        stage = Path(CACHE.name) / key / "build"
        stage.mkdir(parents=True)
        try:
            shutil.copytree(build / "src", stage / "src")
            stage_media = stage / media.name
            stage_media.mkdir(parents=True, exist_ok=True)
            for item in media.iterdir():
                if item.name.startswith("audio_mix") and item.suffix == ".wav":
                    continue
                dst = stage_media / item.name
                if item.is_dir() and item.name in {"gifs", "character", "ai_icon", "videos"}:
                    if item.name in {"gifs", "videos"}:
                        dst.mkdir(parents=True, exist_ok=True)
                        for sub in item.iterdir():
                            (dst / sub.name).symlink_to(sub, target_is_directory=sub.is_dir())
                    else:
                        dst.symlink_to(item, target_is_directory=True)
                elif item.is_dir():
                    shutil.copytree(item, dst)
                else:
                    shutil.copy2(item, dst)
            videos = build.parent / "videos"
            if videos.is_dir():
                (stage.parent / "videos").symlink_to(videos, target_is_directory=True)
            for source in build.parent.iterdir():
                if source.is_file() and source.suffix.lower() in {".mp4", ".mov", ".webm", ".m4v"}:
                    (stage.parent / source.name).symlink_to(source)

            shutil.copy2(plan_path(build), stage / "scene-plan.json")
            for name in ("captions.json", "voice.wav", "words.json", "char_config.json", "release-style.json", "index.html", "mouth_envelope.json"):
                src = build / name
                if not src.is_file():
                    src = build.parent / name
                if src.is_file():
                    shutil.copy2(src, stage / name)
            env_sig_src = build / "out" / ".env_sig"
            if env_sig_src.is_file():
                (stage / "out").mkdir(parents=True, exist_ok=True)
                shutil.copy2(env_sig_src, stage / "out" / ".env_sig")
            meta_src = next((p for p in (build.parent.parent / "meta.json", build.parent / "meta.json", build / "meta.json") if p.is_file()), None)
            if meta_src:
                shutil.copy2(meta_src, stage / "meta.json")
            for cta_name in ("voice_cta_other.wav", "voice_cta_other.words.json", "voice_cta_youtube.wav",
                             "voice_cta_youtube.words.json", "voice_cta_tiktok.wav", "voice_cta_tiktok.words.json",
                             "voice-main.txt", "voice-cta-instagram.txt",
                             "voice-cta-other.txt", "voice-cta-youtube.txt", "voice-cta-tiktok.txt"):
                cta_src = next((d / cta_name for d in (build, build.parent) if (d / cta_name).is_file()), None)
                if cta_src:
                    shutil.copy2(cta_src, stage / cta_name)
            if not (stage / "release-style.json").is_file():
                shutil.copy2(ROOT_DIR / "design-system.json", stage / "release-style.json")
            if not rail:
                (stage / "fonts").symlink_to(build / "fonts", target_is_directory=True)
            script = "prepare_explainer_build.py" if rail else "prepare_tactile_build.py"
            prep_cmd = [sys.executable, ROOT_DIR / "scripts" / script, stage]
            if not (policy["primary_platform"] == "other" or policy["has_other"]):
                prep_cmd.append("--instagram-preview")
            if not rail:
                prep_cmd.append("--skip-speaker-crop")
            subprocess.run(prep_cmd, check=True)
            if rail:
                subprocess.run(["node", EDITOR / "bundle_player.cjs", stage, RAIL], check=True)
            else:
                shutil.copy2(ROOT_DIR / "assets/template/index.html", stage / "index.html")
            STAGES[key] = slug, signature, stage
        except Exception:
            shutil.rmtree(stage.parent, ignore_errors=True)
            raise
        return key


def frame_document(key, ds):
    if key == "template":
        stage, base = ROOT_DIR / "assets/template", "/template/"
    else:
        stage, base = STAGES[key][2], f"/stage/{key}/"
    if (stage / "rail.js").is_file():
        safe_json = json.dumps(ds, ensure_ascii=False).replace("<", "\\u003c")
        css = font_stylesheet(ds, "explainer")
        return (f'<base href="{base}"><style>*{{margin:0}}{css}</style><div id="player"></div>'
                f'<script>window.releaseStyle={safe_json};window.remotion_staticBase="{base}public"</script>'
                f'<script src="{base}rail.js"></script>')
    is_rail_preview = key == "template" and (ds.get("preview_template") == "explainer" or ds.get("default_template") == "explainer")
    if is_rail_preview:
        ensure_template_rail_stage()
        safe_json = json.dumps(ds, ensure_ascii=False).replace("<", "\\u003c")
        css = font_stylesheet(ds, "explainer")
        return (f'<base href="/template-rail/"><style>*{{margin:0}}{css}</style><div id="player"></div>'
                f'<script>window.releaseStyle={safe_json};window.remotion_staticBase="/template-rail/public"</script>'
                f'<script src="/template-rail/rail.js"></script>')
    effective_ds = ds
    html = (stage / "index.html").read_text()
    if key == "template":
        sample_js = re.sub(r"</(script)", r"<\/\1", (EDITOR / "sample_scene.js").read_text(), flags=re.IGNORECASE)
        html = html.replace('<script src="src/scene_data.js"></script>', f"<script>{sample_js}</script>")
        html = re.sub(
            r"<script>\s*if\s*\(!window\.SCENE_PLAN\)[\s\S]*?</script>",
            "",
            html,
            count=1,
        )
        html = html.replace("seek(q.has('f') ? +q.get('f') : 0);", "seek(q.has('f') ? +q.get('f') : 36);")
        forced_bg = effective_ds.get("preview_background") if effective_ds.get("preview_background") in ("paper", "dark", "red") else ""
        prefs_json = json.dumps(effective_ds.get("animation_preferences") or {}, ensure_ascii=False)
        hand_lettering = bool((effective_ds.get("card_defaults") or {}).get("hand_lettering", True))
        allowed_bgs_json = json.dumps((effective_ds.get("animation_preferences") or {}).get("backgrounds") or ["paper", "dark", "red"])
        preview_filters = (
            f"<script>(function(){{const p={prefs_json};const hl={json.dumps(hand_lettering)};"
            f"const allowed={allowed_bgs_json};const forced={json.dumps(forced_bg)};"
            "window._forcedPreviewBg=Boolean(forced);"
            "const plan=window.SCENE_PLAN;if(!plan)return;"
            "plan.background_transition=p.transition||'animated';"
            "const ovMap={arrow:'arrows',connector:'arrows',arrow_pointer:'arrows',stamp:'stamps',cursor_click:'clicks'};"
            "for(const s of plan.screens||[]){"
            "if(Array.isArray(s.overlays))s.overlays=s.overlays.filter(o=>o&&p[ovMap[o.type]]!==false);"
            "if(p.icons===false)for(const c of s.cards||[]){delete c.icon_svg;delete c.icons_svg;}"
            "if(!hl)s.lettering=null;"
            "if(forced){s.bg=forced;}else if(allowed.length&&!allowed.includes(s.bg)){s.bg=allowed.includes('dark')?'dark':allowed[0];}"
            "}"
            "for(const c of plan.captions||[]){const sc=(plan.screens||[]).find(s=>((c.f+c.end)/2)>=s.start&&((c.f+c.end)/2)<s.end);"
            "if(sc){c.dark=sc.bg==='dark';c.red=sc.bg==='red'||sc.bg==='alert';}}"
            "})();</script>"
        )
        html = html.replace('<script src="src/plan_runner.js">', preview_filters + '<script src="src/plan_runner.js">')
    background = effective_ds.get("preview_background")
    if key != "template" and background in ("paper", "dark", "red"):
        override = (f"<script>const previewBg={json.dumps(background)};"
                    "for(const s of window.SCENE_PLAN?.screens || []) s.bg=previewBg;"
                    "for(const c of window.SCENE_PLAN?.captions || []) {"
                    "c.dark=previewBg==='dark'; c.red=previewBg==='red';}</script>")
        html = html.replace('<script src="src/plan_runner.js">', override + '<script src="src/plan_runner.js">')
    code = serialize_tokens(effective_ds, "tactile").replace("</", "<\\/")
    html = html.replace('<script src="src/theme_tokens.js"></script>', f"<script>{code}</script>")
    html = (html.replace("<head>", f'<head><base href="{base}">')
            .replace('src="src/', f'src="{base}src/').replace('href="src/', f'href="{base}src/'))
    if key == "template":
        style_css = re.sub(
            r"</(style)",
            r"<\/\1",
            (stage / "src/style.css").read_text().replace("url('../fonts/", "url('/fonts/"),
            flags=re.IGNORECASE,
        )
        html = html.replace(f'<link rel="stylesheet" href="{base}src/style.css">', f"<style>{style_css}</style>")
        for src_rel in (
            "src/theme.js",
            "src/engine.js",
            "src/components.js",
            "src/components_ru.js",
            "src/plan_runner.js",
        ):
            js_body = re.sub(r"</(script)", r"<\/\1", (stage / src_rel).read_text(), flags=re.IGNORECASE)
            html = html.replace(f'<script src="{base}{src_rel}"></script>', f"<script>{js_body}</script>")
    return html


def review_data(slug, build):
    """Разметка привязана к конкретному экспортированному видео."""
    primary = resolve_release_platforms(build)["primary_platform"]
    video = review_files(slug, build)[primary]
    revision = "0-0"
    if video.is_file():
        stat = video.stat()
        revision = f"{stat.st_size}-{stat.st_mtime_ns}"
    snapshot = build / "review-map.json"
    if snapshot.is_file():
        try:
            stored = json.loads(snapshot.read_text())
            if stored.get("revision") == revision and stored.get("screens"):
                return stored
        except Exception:
            pass
    plan = plan_path(build)
    if plan.is_file():
        return review_map(build, revision, platform=primary)
    return {"revision": revision, "fps": 30, "screens": [], "captions": [], "grids": {}}


def _append_other_outro_to_map(build, screens, captions, style, fps):
    has_cta = any(sc.get("cta_platform_outro") or sc.get("id") == "cta" or sc.get("scene") == "Outro" for sc in screens)
    if has_cta or not screens:
        return screens, captions
    other_cta = None
    scene_data_js = build / "src" / "scene_data.js"
    if scene_data_js.is_file():
        try:
            m = re.search(r"window\.PLATFORM_CTA\s*=\s*(\{.*\});", scene_data_js.read_text(encoding="utf-8"))
            if m:
                other_cta = (json.loads(m.group(1)) or {}).get("other")
        except Exception:
            other_cta = None
    if not other_cta:
        voice_wav = next((p for p in (build / "voice.wav", build.parent / "voice.wav") if p.is_file()), None)
        if voice_wav:
            try:
                _, payloads = build_platform_payloads(
                    build_dir=build,
                    plan={"screens": screens, "captions": captions, "fps": fps},
                    base_voice_wav=voice_wav,
                    char_cfg_path=build / "char_config.json",
                    fps=fps,
                )
                other_cta = payloads.get("other")
            except Exception:
                other_cta = None
    if not other_cta or not other_cta.get("append_outro"):
        return screens, captions
    start_f = int(other_cta.get("outro_start_frame") or screens[-1].get("end") or 0)
    end_f = max(start_f + 45, int(other_cta.get("duration_frames") or start_f))
    next_screens = [dict(sc) for sc in screens]
    next_screens[-1]["end"] = start_f
    next_screens.append({
        "id": "cta",
        "label": f"{len(next_screens) + 1:02d} · финал",
        "start": start_f,
        "end": end_f,
        "bg": ((style.get("cta") or {}).get("bg") or "paper"),
        "layout": "cta",
        "cards": [{"type": "code", "text": ""}],
        "overlays": [],
        "lettering": None,
        "cta_platform_outro": True,
    })
    next_caps = other_cta.get("captions") or captions
    return next_screens, next_caps


def review_map(build, revision, platform=None):
    plan_file = plan_path(build)
    from scene_planner import hydrate_plan_captions
    plan = hydrate_plan_captions(json.loads(plan_file.read_text()), plan_file, build)
    style = style_for_build(build)
    safe = style.get("safe_zones", {})
    fps = plan.get("fps", 30)
    screens = plan.get("screens", [])
    captions = plan.get("captions", [])
    plat = platform or resolve_release_platforms(build)["primary_platform"]
    if plat == "other":
        screens, captions = _append_other_outro_to_map(build, screens, captions, style, fps)
    meta_sv = None
    for cand in (build.parent.parent / "meta.json", build.parent / "meta.json", build / "meta.json"):
        if cand.is_file():
            try:
                m_data = json.loads(cand.read_text(encoding="utf-8"))
                if isinstance(m_data.get("speaker_video"), dict) and m_data["speaker_video"].get("enabled"):
                    meta_sv = m_data["speaker_video"]
                break
            except Exception:
                pass
    if meta_sv is None and isinstance(plan.get("speaker_video"), dict) and plan["speaker_video"].get("enabled"):
        meta_sv = plan["speaker_video"]
    return {"revision": revision, "title": plan.get("title"), "fps": fps, "screens": screens,
            "captions": captions, "format": "explainer" if (build / "src/Reel.tsx").exists() else "tactile",
            "speakerVideo": meta_sv,
            "grids": style.get("bento_grids", {}),
            "tactileLayout": {"left": safe.get("left_margin", 90),
                              "right": safe.get("right_ui_margin", 105),
                              "gap": style.get("card_defaults", {}).get("gap", 24)}}


def review_version(build):
    """Недорогая проверка изменений для открытой страницы правок."""
    plan = plan_path(build)
    if not plan.is_file():
        return None
    from sync_design_system import DESIGN_PATH
    style = build / "release-style.json"
    inputs = (plan, plan.parent / "captions.json", build / "captions.json",
              style if style.is_file() else DESIGN_PATH, build / "voice.wav",
              build / "src/scene_data.js", build / "src/timeline.json")
    return "-".join(str(path.stat().st_mtime_ns) for path in inputs if path.is_file())


def save_review(slug, build):
    from sync_design_system import atomic_write
    primary = resolve_release_platforms(build)["primary_platform"]
    stat = review_files(slug, build)[primary].stat()
    data = review_map(build, f"{stat.st_size}-{stat.st_mtime_ns}", platform=primary)
    atomic_write(build / "review-map.json", json.dumps(data, ensure_ascii=False))
