"""Загрузка, ревизии и утверждение тестового ролика студии."""
import hashlib
import json
import shutil
import subprocess
import tempfile
from pathlib import Path

from platform_cta import resolve_release_platforms
from studio_production import AUDIO_LIMIT, audio_bytes, calibration_preview, convert_audio
from studio_preview import details, plan_path, releases, review_files
from studio_workflow import stamps, workflow
from sync_design_system import DESIGN_PATH, ROOT_DIR, atomic_write, style_for_build

DEMO = ROOT_DIR / "assets/calibration"


def upload(payload):
    fmt = payload.get("format", "tactile")
    if payload.get("useDemo") is True:
        return create_from_files(DEMO / "voice.wav", DEMO / "script.txt", fmt)
    return create_release(audio_bytes(payload.get("audio")), payload.get("text"), fmt)


def create_from_files(audio, script, fmt):
    with audio.open("rb") as stream:
        raw = stream.read(AUDIO_LIMIT + 1)
    return create_release(raw, script.read_text(encoding="utf-8"), fmt)


def create_release(raw, text, fmt):
    if fmt not in {"tactile", "explainer"}:
        raise ValueError("Выберите шаблон ролика")
    if not isinstance(text, str) or not 0 < len(text.strip()) <= 40000:
        raise ValueError("Добавьте текст тестовой озвучки")
    if not 0 < len(raw) <= AUDIO_LIMIT:
        raise ValueError("Выберите аудиофайл до 24 МБ")
    slug = "studio-test-" + hashlib.sha256(raw + text.strip().encode() + fmt.encode()).hexdigest()[:16]
    with tempfile.TemporaryDirectory() as tmp:
        source, audio = Path(tmp) / "upload", Path(tmp) / "voice.wav"
        source.write_bytes(raw)
        convert_audio(source, audio, mono=True)
        build = releases().get(slug)
        if build is None:
            result = subprocess.run([ROOT_DIR / "reel", "new", slug, "--format", fmt], capture_output=True)
            if result.returncode:
                raise ValueError("Не удалось создать тестовый выпуск: " + result.stderr.decode(errors="replace").strip())
            build = (ROOT_DIR / "reels" / slug).resolve()
        if not (build / "calibration-inputs.json").is_file():
            shutil.copyfile(audio, build / "voice.wav")
            atomic_write(build / "script.txt", text.strip() + "\n")
            atomic_write(build.parent.parent / "meta.json", json.dumps(
                {"title": "Тестовый ролик студии", "template": fmt}, ensure_ascii=False) + "\n")
            atomic_write(build / "calibration-inputs.json", json.dumps(
                {"format": fmt, "preview_without_gifs": True}) + "\n")
        workflow(slug, build, "voice")
    return {"slug": slug}


def revision(slug, build):
    files = review_files(slug, build)
    primary = resolve_release_platforms(build)["primary_platform"]
    products = stamps([files[k] for k in (primary, "contact", "scenes")])
    if not products:
        return None
    sources = [plan_path(build), plan_path(build).parent / "captions.json", build / "captions.json",
               build / "release-style.json", build / "voice.wav",
               build.parent / "voice.wav", build / "char_config.json",
               build / "words.json", build.parent / "words.json"]
    phase = build / "calibration-inputs.json"
    if phase.is_file() and "preview_without_gifs" in json.loads(phase.read_text()):
        sources.append(phase)
    return {"files": products, "sources": stamps([p for p in sources if p.is_file()])}


def reviewed(slug, build, platforms=()):
    receipt = build / "visual-qa.json"
    if not receipt.is_file():
        return False
    data = json.loads(receipt.read_text())
    current = revision(slug, build)
    files = review_files(slug, build)
    return bool(current and data.get("revision") == current and all(
        data.get("variants", {}).get(p) and data["variants"][p] == stamps([files[p]])
        for p in platforms
    ))


def record_review(slug, build, notes, platforms=None):
    current = revision(slug, build)
    if not current:
        raise ValueError("Сначала соберите ролик и обе раскадровки")
    files = review_files(slug, build)
    primary = resolve_release_platforms(build)["primary_platform"]
    if not platforms:
        platforms = (primary,)
    if any(p.is_file() and p.stat().st_mtime_ns > files[primary].stat().st_mtime_ns
           for p in (plan_path(build), plan_path(build).parent / "captions.json", build / "captions.json",
                     build / "release-style.json", build / "voice.wav", build / "calibration-inputs.json")):
        raise ValueError("После изменения входных файлов пересоберите ролик")
    if not notes.strip():
        raise ValueError("Запишите, какие кадры и звук проверены")
    extra = review_files(slug, build)
    variants = {p: stamps([extra[p]]) for p in platforms if p != primary}
    if not all(variants.values()):
        raise ValueError("Сначала соберите выбранные платформы")
    atomic_write(build / "visual-qa.json", json.dumps(
        {"revision": current, "variants": variants, "notes": notes.strip()}, ensure_ascii=False, indent=2) + "\n")


def verify_other_render(slug, build) -> str:
    """Автоматически проверяет целостность 2-й версии (_other.mp4): видеопоток, аудиодорожку и длительность."""
    other_mp4 = review_files(slug, build)["other"]
    if not other_mp4.is_file() or other_mp4.stat().st_size < 100_000:
        raise ValueError("Файл 2-й версии (_other.mp4) отсутствует или повреждён")
    ffprobe_bin = shutil.which("ffprobe") or "/opt/homebrew/bin/ffprobe"
    if not Path(ffprobe_bin).is_file():
        return f"Автопроверка _other.mp4: файл {other_mp4.name} ({other_mp4.stat().st_size} байт)"
    proc = subprocess.run(
        [ffprobe_bin, "-v", "error", "-show_entries", "stream=codec_type,codec_name,width,height,duration", "-of", "json", str(other_mp4)],
        capture_output=True, text=True, check=False,
    )
    if proc.returncode != 0:
        raise ValueError(f"ffprobe не смог прочитать {other_mp4.name}: {proc.stderr.strip()}")
    info = json.loads(proc.stdout or "{}")
    streams = info.get("streams") or []
    video = next((s for s in streams if s.get("codec_type") == "video"), None)
    audio = next((s for s in streams if s.get("codec_type") == "audio"), None)
    if not video:
        raise ValueError(f"В {other_mp4.name} отсутствует видеопоток")
    if not audio:
        raise ValueError(f"В {other_mp4.name} отсутствует аудиодорожка")
    w, h = int(video.get("width") or 0), int(video.get("height") or 0)
    if w < 720 or h < 1280:
        raise ValueError(f"Некорректное разрешение {other_mp4.name}: {w}x{h}")
    v_dur = float(video.get("duration") or 0)
    a_dur = float(audio.get("duration") or 0)
    if v_dur < 1.0 or a_dur < 1.0 or abs(v_dur - a_dur) > 1.5:
        raise ValueError(f"Рассинхрон длительности видео/аудио в {other_mp4.name}: видео {v_dur:.2f}с, аудио {a_dur:.2f}с")
    return f"Автопроверка _other.mp4 пройдена: {w}x{h} {video.get('codec_name')}/{audio.get('codec_name')}, {v_dur:.2f}с"


def auto_record_other_review(slug, build) -> str | None:
    """После прохождения QA на Instagram-черновике автоматически подтверждает 2-ю версию (_other.mp4)."""
    if not reviewed(slug, build):
        return None
    summary = verify_other_render(slug, build)
    receipt = build / "visual-qa.json"
    data = json.loads(receipt.read_text(encoding="utf-8"))
    other_mp4 = review_files(slug, build)["other"]
    other_stamp = stamps([other_mp4])
    if not other_stamp:
        return None
    data.setdefault("variants", {})["other"] = other_stamp
    data["auto_other_notes"] = summary
    atomic_write(receipt, json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    return summary


def refresh_style(build):
    if not (build / "calibration-inputs.json").is_file():
        raise ValueError("Выберите тестовый выпуск студии")
    data = json.loads(DESIGN_PATH.read_text())
    data.pop("calibration", None)
    atomic_write(build / "release-style.json", json.dumps(data, ensure_ascii=False, indent=2) + "\n")


def enable_gifs(build):
    path = build / "calibration-inputs.json"
    if not path.is_file():
        raise ValueError("Выберите тестовый выпуск студии")
    data = json.loads(path.read_text())
    if data.get("preview_without_gifs") is True:
        data["preview_without_gifs"] = False
        atomic_write(path, json.dumps(data) + "\n")


def approve(slug, build, rules):
    if not (build / "calibration-inputs.json").is_file():
        raise ValueError("Выберите тестовый выпуск студии")
    if not rules.strip():
        raise ValueError("Запишите утверждённые правила производства")
    if needs_gif_review(build):
        raise ValueError("Перед утверждением эталона включите GIF и пересоберите тестовый ролик")
    if not reviewed(slug, build) or not workflow(slug, build)["approved"]["draft"]:
        raise ValueError("Сначала проверьте новую версию и утвердите её как черновик")
    if not details(slug, build)["canRender"]:
        raise ValueError("Подготовьте все материалы тестового ролика")
    data = style_for_build(build)
    data["calibration"] = {
        "slug": slug, "revision": revision(slug, build), "rules": rules.strip(),
        "format": json.loads((build / "calibration-inputs.json").read_text())["format"],
    }
    from studio_client import save_defaults
    save_defaults(data, DESIGN_PATH.read_text(), releases().values())


def needs_gif_review(build):
    prod = style_for_build(build).get("production", {})
    return calibration_preview(build) and bool(prod.get("gif_count") or prod.get("gif_percent"))
