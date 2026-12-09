"""Настройки производства и загрузка аудио для локальной студии."""
import base64
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path

from sync_design_system import ROOT_DIR, style_for_build

AUDIO_LIMIT = 24 * 1024 * 1024
GIF_MAX_COUNT = 14
DEFAULT_GIF_COUNT = 8
MUSIC_STUDIO_DIR = ROOT_DIR / "music" / "studio"
VALID_TRACK_ID = re.compile(r"^[0-9a-f]{64}$")


def calibration_preview(build):
    path = build / "calibration-inputs.json"
    return path.is_file() and json.loads(path.read_text()).get("preview_without_gifs") is True


def resolve_gif_count(prod, default=DEFAULT_GIF_COUNT):
    """Возвращает целое число GIF (0..14) из production с поддержкой legacy gif_percent."""
    if not isinstance(prod, dict):
        return default
    if prod.get("gif_count") is not None:
        return max(0, min(GIF_MAX_COUNT, int(prod["gif_count"])))
    if prod.get("gif_percent") is not None:
        pct = max(0, min(100, int(prod["gif_percent"])))
        return max(0, min(GIF_MAX_COUNT, round(GIF_MAX_COUNT * pct / 100)))
    return default


def parse_gif_count(payload, default=None):
    """Извлекает количество GIF (0..14) из payload API (gifCount или legacy gifPercent)."""
    raw_count = payload.get("gifCount")
    if raw_count is not None:
        if type(raw_count) is not int or not 0 <= raw_count <= GIF_MAX_COUNT:
            raise ValueError(f"Количество GIF должно быть целым числом от 0 до {GIF_MAX_COUNT}")
        return raw_count
    raw_pct = payload.get("gifPercent")
    if raw_pct is not None:
        if type(raw_pct) is not int or not 0 <= raw_pct <= 100:
            raise ValueError("Доля GIF должна быть целым числом от 0 до 100")
        return round(GIF_MAX_COUNT * raw_pct / 100)
    if default is not None:
        return default
    raise ValueError(f"Количество GIF должно быть целым числом от 0 до {GIF_MAX_COUNT}")


def gif_target_for_build(build, style):
    if calibration_preview(build):
        return 0
    prod = style.get("production", {})
    if prod.get("gif_count") is not None:
        return ("count", max(0, min(GIF_MAX_COUNT, int(prod["gif_count"]))))
    if prod.get("gif_percent") is not None:
        return ("percent", max(0, min(100, int(prod["gif_percent"]))))
    return None


def gif_card_count(build, card_count, target):
    if target is None or card_count <= 0:
        return 0
    if isinstance(target, tuple):
        mode, value = target
        expected = value if mode == "count" else min(GIF_MAX_COUNT, round(card_count * value / 100))
        nonzero = bool(value)
    else:
        expected = min(GIF_MAX_COUNT, int(target))
        nonzero = bool(expected)
    if card_count and expected == 0 and nonzero and (build / "calibration-inputs.json").is_file():
        return 1
    return min(card_count, expected)


def validate_audio_bytes(raw: bytes) -> bytes:
    """Проверяет размер бинарного аудиофайла (до 24 МБ)."""
    if not isinstance(raw, (bytes, bytearray)) or not 0 < len(raw) <= AUDIO_LIMIT:
        raise ValueError("Выберите аудиофайл до 24 МБ")
    return bytes(raw)


def audio_bytes(encoded):
    if not isinstance(encoded, str) or len(encoded) > ((AUDIO_LIMIT + 2) // 3) * 4:
        raise ValueError("Выберите аудиофайл до 24 МБ")
    raw = base64.b64decode(encoded, validate=True)
    return validate_audio_bytes(raw)


def convert_audio(source, destination, *, mono=False):
    destination.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=destination.parent) as tmp:
        output = Path(tmp) / "audio.wav"
        result = subprocess.run(
            ["ffmpeg", "-nostdin", "-v", "error", "-i", str(source), "-map", "0:a:0",
             "-vn", "-t", "601", "-ac", "1" if mono else "2", "-ar", "44100", str(output)],
            capture_output=True,
        )
        if result.returncode or not output.is_file() or output.stat().st_size < 100:
            raise ValueError("Не удалось прочитать аудио. Проверьте файл.")
        if output.stat().st_size > 600 * 44100 * (2 if mono else 4) + 1024:
            raise ValueError("Аудио должно быть не длиннее 10 минут")
        output.replace(destination)


def _clean_track_name(raw_name: str) -> str:
    cleaned = re.sub(r"[\r\n<>]+", " ", str(raw_name or "")).strip()[:160]
    return cleaned or "music.wav"


def studio_music_path(rel_path: str) -> Path | None:
    """Проверяет, что путь музыки указывает на существующий файл внутри music/studio/."""
    raw = str(rel_path or "").strip()
    if not raw:
        return None
    candidate = (ROOT_DIR / raw).resolve()
    studio_root = MUSIC_STUDIO_DIR.resolve()
    if not candidate.is_relative_to(studio_root) or not candidate.is_file():
        return None
    return candidate


def _track_id_from_music(rel_path: str) -> str:
    stem = Path(str(rel_path or "")).stem
    return stem if VALID_TRACK_ID.fullmatch(stem) else hashlib.sha256(str(rel_path).encode()).hexdigest()


def upsert_music_track(tracks: list[dict], track: dict) -> list[dict]:
    """Добавляет трек в список библиотеки или обновляет его имя без дубликатов."""
    out = []
    replaced = False
    for item in tracks:
        if item.get("music") == track["music"] or item.get("id") == track["id"]:
            out.append({"id": track["id"], "music": track["music"], "name": track["name"]})
            replaced = True
        else:
            out.append(item)
    if not replaced:
        out.append({"id": track["id"], "music": track["music"], "name": track["name"]})
    return out


def normalize_production(prod: dict | None) -> dict:
    """Приводит настройки production к актуальному формату со списком треков music_tracks."""
    raw = prod if isinstance(prod, dict) else {}
    gif_count = resolve_gif_count(raw, default=DEFAULT_GIF_COUNT)
    volume = raw.get("music_percent", 22)
    if type(volume) is not int or not 0 <= volume <= 100:
        volume = 22

    tracks: list[dict] = []
    seen: set[str] = set()
    for entry in raw.get("music_tracks") or []:
        if not isinstance(entry, dict):
            continue
        rel = str(entry.get("music") or "").strip()
        if not studio_music_path(rel):
            continue
        if rel in seen:
            continue
        seen.add(rel)
        tid = str(entry.get("id") or "").strip()
        if not VALID_TRACK_ID.fullmatch(tid):
            tid = _track_id_from_music(rel)
        tracks.append({"id": tid, "music": rel, "name": _clean_track_name(entry.get("name") or Path(rel).name)})

    cur_music = str(raw.get("music") or "").strip()
    cur_name = str(raw.get("music_name") or "").strip()
    if cur_music and studio_music_path(cur_music):
        if cur_music not in seen:
            tracks.append({
                "id": _track_id_from_music(cur_music),
                "music": cur_music,
                "name": _clean_track_name(cur_name or Path(cur_music).name),
            })
        elif not cur_name:
            cur_name = next((t["name"] for t in tracks if t["music"] == cur_music), "Фоновый трек")
    else:
        cur_music = ""
        cur_name = ""

    return {
        "gif_count": gif_count,
        "music_percent": volume,
        "music": cur_music,
        "music_name": cur_name,
        "music_tracks": tracks,
    }


def store_studio_music_bytes(raw: bytes, raw_name: str = "") -> dict:
    """Сохраняет бинарное аудио в music/studio/ и возвращает запись трека."""
    clean_raw = validate_audio_bytes(raw)
    key = hashlib.sha256(clean_raw).hexdigest()
    music = f"music/studio/{key}.wav"
    name = _clean_track_name(raw_name)
    destination = ROOT_DIR / music
    if not destination.is_file():
        with tempfile.TemporaryDirectory() as tmp:
            source = Path(tmp) / "upload"
            source.write_bytes(clean_raw)
            convert_audio(source, destination)
    return {"id": key, "music": music, "name": name}


def store_studio_music(encoded: str, raw_name: str = "") -> tuple[str, str]:
    """Сохраняет загруженный трек фоновой музыки в music/studio/ и возвращает (относительный путь, имя файла)."""
    track = store_studio_music_bytes(audio_bytes(encoded), raw_name)
    return track["music"], track["name"]


def resolve_music_selection(
    prod: dict,
    *,
    track_id: str = "",
    music_path: str = "",
    remove_music: bool = False,
) -> tuple[str, str]:
    """Возвращает (music, music_name) для выбранного трека из библиотеки или пустую пару."""
    if remove_music:
        return "", ""
    needle = str(track_id or music_path or "").strip()
    if not needle or needle == "__default__":
        return prod.get("music") or "", prod.get("music_name") or ""
    if needle == "__none__":
        return "", ""
    for item in prod.get("music_tracks") or []:
        if item.get("id") == needle or item.get("music") == needle:
            if studio_music_path(item["music"]):
                return item["music"], item["name"]
    cand_rel = f"music/studio/{needle}.wav" if VALID_TRACK_ID.fullmatch(needle) else needle
    if studio_music_path(cand_rel):
        return cand_rel, Path(cand_rel).name
    raise ValueError("Выбранный фоновый трек не найден в библиотеке студии")


def list_music_tracks() -> dict:
    """Возвращает библиотеку фоновых треков и активный трек студии."""
    path = ROOT_DIR / "design-system.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    prod = normalize_production(data.get("production"))
    return {
        "tracks": prod["music_tracks"],
        "activeMusic": prod["music"],
        "activeName": prod["music_name"],
        "musicPercent": prod["music_percent"],
    }


def add_music_track(raw: bytes, raw_name: str, builds, *, set_active: bool = False) -> dict:
    """Добавляет аудиофайл в библиотеку фоновых треков студии."""
    from studio_client import save_defaults

    track = store_studio_music_bytes(raw, raw_name)
    path = ROOT_DIR / "design-system.json"
    original = path.read_text(encoding="utf-8")
    data = json.loads(original)
    prod = normalize_production(data.get("production"))
    prod["music_tracks"] = upsert_music_track(prod["music_tracks"], track)
    if set_active:
        prod["music"] = track["music"]
        prod["music_name"] = track["name"]
        if prod["music_percent"] == 0:
            prod["music_percent"] = 22
    data["production"] = prod
    save_defaults(data, original, builds)
    return {"ok": True, "track": track, "production": prod}


def remove_music_track(track_id: str, builds) -> dict:
    """Удаляет трек из библиотеки студии и очищает неиспользуемый WAV-файл."""
    from studio_client import save_defaults

    needle = str(track_id or "").strip()
    if not needle:
        raise ValueError("Укажите идентификатор трека")

    path = ROOT_DIR / "design-system.json"
    original = path.read_text(encoding="utf-8")
    data = json.loads(original)
    prod = normalize_production(data.get("production"))
    target = next((t for t in prod["music_tracks"] if t["id"] == needle or t["music"] == needle), None)
    if not target:
        raise ValueError("Фоновый трек не найден")

    prod["music_tracks"] = [t for t in prod["music_tracks"] if t["music"] != target["music"]]
    if prod["music"] == target["music"]:
        prod["music"] = ""
        prod["music_name"] = ""
    data["production"] = prod
    save_defaults(data, original, builds)

    still_used = False
    for build in builds:
        rs = build / "release-style.json"
        if not rs.is_file():
            continue
        try:
            bdata = json.loads(rs.read_text(encoding="utf-8"))
        except Exception:
            continue
        if (bdata.get("production") or {}).get("music") == target["music"]:
            still_used = True
            break
    if not still_used:
        disk_path = studio_music_path(target["music"])
        if disk_path is not None:
            disk_path.unlink(missing_ok=True)

    return {"ok": True, "removedId": target["id"], "production": prod}


def save_production(payload, builds):
    from studio_client import save_defaults

    path = ROOT_DIR / "design-system.json"
    original = path.read_text()
    data = json.loads(original)
    current = normalize_production(data.get("production"))
    gif_count = parse_gif_count(payload)
    volume = payload.get("musicPercent")
    if volume is None:
        volume = current.get("music_percent", 22)
        if type(volume) is not int or not 0 <= volume <= 100:
            volume = 22
    elif type(volume) is not int or not 0 <= volume <= 100:
        raise ValueError("Громкость должна быть целым числом от 0 до 100")
    music = current.get("music") or ""
    name = current.get("music_name") or ""
    tracks = list(current.get("music_tracks") or [])
    if payload.get("removeMusic"):
        music = name = ""
    elif payload.get("audio"):
        track = store_studio_music_bytes(audio_bytes(payload["audio"]), payload.get("name", ""))
        music, name = track["music"], track["name"]
        tracks = upsert_music_track(tracks, track)
        if volume == 0:
            volume = 22
    elif "selectedMusic" in payload:
        sel = str(payload.get("selectedMusic") or "").strip()
        if not sel or sel == "__none__":
            music = name = ""
        else:
            music, name = resolve_music_selection(current, track_id=sel)
            if volume == 0:
                volume = 22
    data["production"] = {
        "gif_count": gif_count,
        "music_percent": volume,
        "music": music,
        "music_name": name,
        "music_tracks": tracks,
    }
    save_defaults(data, original, builds)


def music_for_build(build, plan_music=None):
    from audio_mixer import find_music_track

    prefs = style_for_build(build).get("production")
    if prefs is None:
        return find_music_track(plan_music or None), 0.22
    value = prefs.get("music_percent", 22) / 100
    source = prefs.get("music")
    if not source or value == 0:
        return None, value
    path = (ROOT_DIR / source).resolve()
    if not path.is_relative_to(ROOT_DIR / "music/studio") or not path.is_file():
        raise ValueError("Фоновая музыка из настроек выпуска отсутствует")
    return path, value
