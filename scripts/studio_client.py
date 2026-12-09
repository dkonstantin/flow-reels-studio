"""Настройки локальной клиентской копии и импорт портрета."""
import base64
import hashlib
import io
import json
import os
import re
import shutil
import tempfile
from pathlib import Path

from sync_design_system import DESIGN_PATH, ROOT_DIR, atomic_write, sync

SKINS_DIR = ROOT_DIR / "char" / "skins"
SKIN_ID = re.compile(r"[0-9a-f]{64}")
SETUP_MARKER = ROOT_DIR / "tools" / "style_editor" / "setup-complete.json"
LIPS_SCRIPTS_DIR = str(ROOT_DIR / "character-lipsync" / "scripts")

KEYS = ("LUMEAN_API_KEY", "ELEVENLABS_API_KEY", "KIE_API_KEY", "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID")
BRAND_FIELDS = ("name", "handle", "telegram_bot", "telegram_url")
VOICE_PROVIDERS = ("lumean", "elevenlabs")


def env_values():
    path = ROOT_DIR / ".env"
    values = {}
    for line in path.read_text().splitlines() if path.is_file() else []:
        key, _, value = line.partition("=")
        values[key.strip()] = value.strip().strip("\"'")
    return values


def env_value(key):
    value = env_values().get(key, "")
    if not value or value.startswith("your_"):
        value = os.environ.get(key, "").strip()
    return value if value and not value.startswith("your_") else ""


def env_status():
    values = env_values()
    return {key: bool(values.get(key) and not values[key].startswith("your_")) for key in KEYS}


def voice_style_for_build(build):
    local = build / "release-style.json"
    if local.is_file():
        style = json.loads(local.read_text(encoding="utf-8"))
        if style.get("voice_provider_override") is True:
            return style
    return json.loads(DESIGN_PATH.read_text(encoding="utf-8"))


def voice_configuration_error(style, provider=None):
    provider = provider or style.get("voice_provider", "lumean")
    if provider == "elevenlabs":
        if not env_value("ELEVENLABS_API_KEY"):
            return "Добавьте ключ ElevenLabs в настройках студии."
        from elevenlabs_tts import VOICE_ID

        voice_id = style.get("elevenlabs_voice_id")
        if not isinstance(voice_id, str) or not VOICE_ID.fullmatch(voice_id):
            return "Выберите голос ElevenLabs в настройках студии."
    elif not env_value("LUMEAN_API_KEY"):
        return "Добавьте ключ Lumean в настройках студии."
    return ""


def gif_mode():
    return "kie" if env_value("FLOW_GIF_MODE") == "kie" else "manual"


def save_gif_settings(payload):
    if not isinstance(payload, dict):
        raise ValueError("Выберите режим GIF")
    mode = payload.get("mode")
    if mode not in ("manual", "kie"):
        raise ValueError("Выберите режим GIF")
    save_keys({}, gif_mode=mode)


def save_keys(changes, *, gif_mode=None):
    if not isinstance(changes, dict) or any(k not in KEYS for k in changes):
        raise ValueError("Неизвестная настройка доступа")
    for value in changes.values():
        if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9@_.:\-]{1,512}", value):
            raise ValueError("Проверьте значение ключа или идентификатора")
    path = ROOT_DIR / ".env"
    lines = path.read_text().splitlines() if path.is_file() else []
    if gif_mode is not None:
        changes = {**changes, "FLOW_GIF_MODE": gif_mode}
    lines = [s for s in lines if s.partition("=")[0].strip() not in changes]
    lines.extend(f"{k}={v}" for k, v in changes.items())
    with tempfile.NamedTemporaryFile(mode="w", dir=ROOT_DIR, delete=False) as f:
        try:
            f.write("\n".join(lines) + "\n")
            f.flush()
            os.replace(f.name, path)
        finally:
            Path(f.name).unlink(missing_ok=True)


def header_url(key):
    if not isinstance(key, str) or not SKIN_ID.fullmatch(key):
        return ""
    path = ROOT_DIR / "char/portraits" / key / "header.jpg"
    return "/" + path.relative_to(ROOT_DIR).as_posix() if path.is_file() else ""


def profile():
    data = json.loads((ROOT_DIR / "design-system.json").read_text())
    char = data.get("character_defaults", {})
    folder = None
    if char.get("skin"):
        try:
            folder = portrait_path(data)
        except ValueError:
            folder = None
    folder = folder or single_portrait_path(char)
    single_key = char.get("portrait", "") if not char.get("skin") else ""
    portrait_meta = {}
    if single_key and SKIN_ID.fullmatch(single_key):
        try:
            p_params, p_detected, pw, ph = _read_calibration_params(single_key)
            p_folder = portrait_folder(single_key)
            portrait_meta = {
                "portrait_key": single_key,
                "portrait_calibration": f"/char/portraits/{single_key}/calibration.jpg" if (p_folder / "calibration.jpg").is_file() else "",
                "portrait_params": p_params,
                "portrait_detected": p_detected,
                "portrait_width": pw,
                "portrait_height": ph,
            }
        except ValueError:
            portrait_meta = {}
    from studio_production import normalize_production

    return dict(brand={k: data.get("brand", {}).get(k, "") for k in BRAND_FIELDS},
                voice=data.get("voice_template", "Константин"),
                voiceProvider=data.get("voice_provider", "lumean"),
                voiceProviders={provider: not voice_configuration_error(data, provider) for provider in VOICE_PROVIDERS},
                elevenlabsVoiceId=data.get("elevenlabs_voice_id", ""),
                portrait=char.get("portrait", ""),
                portrait_url="/" + (folder / "mouth_0.png").relative_to(ROOT_DIR).as_posix() if folder else "",
                **portrait_meta,
                isPlaceholder=False,
                keys=env_status(), gifMode=gif_mode(), skins=list_skins(),
                headers={platform: header_url((data.get("profile_headers") or {}).get(platform))
                         for platform in ("youtube", "tiktok")},
                active_skin=char.get("skin", ""),
                characterEnabled=char.get("enabled", True) is not False,
                stylePreset=data.get("style_preset", "tactile-signature"),
                defaultTemplate=data.get("default_template", "tactile"),
                production=normalize_production(data.get("production")))


def is_setup_complete():
    return SETUP_MARKER.is_file()


def complete_onboarding():
    atomic_write(SETUP_MARKER, '{"complete": true}\n')
    return {"ok": True, "setupComplete": True}


def reset_onboarding():
    SETUP_MARKER.unlink(missing_ok=True)
    return {"ok": True, "setupComplete": False}


def onboarding_status(reels_count=0):
    prof = profile()
    data = json.loads((ROOT_DIR / "design-system.json").read_text())
    keys = prof["keys"]
    has_voice_key = bool(keys.get("LUMEAN_API_KEY") or keys.get("ELEVENLABS_API_KEY"))
    has_custom_char = bool(prof["skins"] or prof["portrait"] or not prof["characterEnabled"])
    tg_val = (prof["brand"].get("telegram_bot") or "").strip()
    tg_url = (prof["brand"].get("telegram_url") or "").strip()
    has_tg = bool((tg_val and tg_val != "@your_bot") or (tg_url and tg_url != "t.me/your_bot"))
    brand_name = (prof["brand"].get("name") or "").strip()
    brand_configured = bool(brand_name and brand_name.upper() not in ("FLOW REELS", "ПОТОК КОНТЕНТА"))
    return {
        "setupComplete": is_setup_complete(),
        "styleConfigured": is_setup_complete() or brand_configured or bool(data.get("calibration")),
        "hasCharacter": has_custom_char,
        "isPlaceholder": prof["isPlaceholder"],
        "characterEnabled": prof["characterEnabled"],
        "hasVoiceKey": has_voice_key,
        "hasKieKey": bool(keys.get("KIE_API_KEY")),
        "voiceProvider": prof["voiceProvider"],
        "gifMode": prof["gifMode"],
        "hasTelegram": has_tg,
        "hasCalibration": bool(data.get("calibration")),
        "reelsCount": reels_count,
    }


def read_image(encoded):
    from PIL import Image, ImageOps, UnidentifiedImageError
    raw = base64.b64decode(encoded, validate=True)
    try:
        with Image.open(io.BytesIO(raw)) as src:
            if src.format not in {"JPEG", "PNG", "WEBP"} or src.width * src.height > 16000000:
                raise ValueError("Выберите PNG, JPEG или WebP до 16 мегапикселей")
            img = ImageOps.exif_transpose(src).convert("RGBA")
    except (UnidentifiedImageError, OSError) as err:
        raise ValueError("Не удалось открыть изображение") from err
    return raw, img


def calibration_adjustment(adjustment):
    offset = adjustment.get("offset", [0, 0])
    opening = adjustment.get("opening", 1)
    if (not isinstance(offset, list) or len(offset) != 2
            or not all(type(value) in (int, float) and -.05 <= value <= .05 for value in offset)
            or type(opening) not in (int, float) or not .55 <= opening <= 1.25):
        raise ValueError("Проверьте смещение губ и коэффициент раскрытия")
    return {"offset": offset, "opening": opening}


def _ensure_lips_path():
    import sys
    if LIPS_SCRIPTS_DIR not in sys.path:
        sys.path.insert(0, LIPS_SCRIPTS_DIR)


def validate_calibration_params(calibration):
    if not isinstance(calibration, dict):
        raise ValueError("Укажите параметры калибровки рта")
    left = calibration.get("left")
    right = calibration.get("right")
    if (not isinstance(left, (list, tuple)) or len(left) != 2
            or not isinstance(right, (list, tuple)) or len(right) != 2):
        raise ValueError("Укажите оба уголка рта")
    for pt in (left, right):
        if not all(type(n) in (int, float) and 0.0 <= float(n) < 1.0 for n in pt):
            raise ValueError("Точки рта должны находиться на портрете")
    if abs(float(right[0]) - float(left[0])) < 0.015:
        raise ValueError("Укажите левый и правый уголки рта дальше друг от друга")
    bend = calibration.get("bend", 0.0)
    opening = calibration.get("opening", 1.0)
    if type(bend) not in (int, float) or not -0.15 <= float(bend) <= 0.15:
        raise ValueError("Проверьте изгиб линии губ")
    if type(opening) not in (int, float) or not 0.50 <= float(opening) <= 1.50:
        raise ValueError("Проверьте высоту раскрытия рта")
    pts = sorted([(round(float(left[0]), 5), round(float(left[1]), 5)),
                  (round(float(right[0]), 5), round(float(right[1]), 5))], key=lambda p: p[0])
    return {
        "left": [pts[0][0], pts[0][1]],
        "right": [pts[1][0], pts[1][1]],
        "bend": round(float(bend), 5),
        "opening": round(float(opening), 3),
    }


def _load_pose_image(encoded=None, portrait_key=None):
    from PIL import Image, ImageOps
    if encoded:
        _, img = read_image(encoded)
        img.thumbnail((960, 960))
        return img
    if portrait_key:
        folder = portrait_folder(portrait_key)
        with Image.open(folder / "mouth_0.png") as src:
            img = ImageOps.exif_transpose(src).convert("RGBA")
        img.thumbnail((960, 960))
        return img
    raise ValueError("Загрузите изображение позы")


def detect_pose(encoded=None, *, portrait_key=None):
    img = _load_pose_image(encoded, portrait_key)
    _ensure_lips_path()
    from auto_calibrate import detect_pose_lips
    return detect_pose_lips(img, ROOT_DIR / ".cache")


def test_pose(encoded=None, calibration=None, *, portrait_key=None):
    img = _load_pose_image(encoded, portrait_key)
    clean_cal = validate_calibration_params(calibration)
    _ensure_lips_path()
    from auto_calibrate import render_test_preview
    return render_test_preview(img, clean_cal)


def _read_calibration_params(key):
    from PIL import Image
    folder = portrait_folder(key)
    with Image.open(folder / "mouth_0.png") as src:
        w, h = src.size
    cal_file = folder / "calibration.json"
    if not cal_file.is_file():
        return None, False, w, h
    try:
        cal = json.loads(cal_file.read_text(encoding="utf-8"))
    except Exception:
        return None, False, w, h
    if isinstance(cal.get("params"), dict):
        try:
            return validate_calibration_params(cal["params"]), True, w, h
        except ValueError:
            pass
    corners = cal.get("corners")
    curve = cal.get("curve")
    if isinstance(corners, list) and len(corners) == 2 and isinstance(curve, list) and curve and w > 1 and h > 1:
        pts = sorted([(float(p[0]), float(p[1])) for p in corners], key=lambda item: item[0])
        (x0, y0), (x1, y1) = pts
        y_mid = (y0 + y1) / 2.0
        bend_val = max(-0.15, min(0.15, (float(curve[0]) - y_mid) / w))
        opening_val = max(0.50, min(1.50, float((cal.get("adjustment") or {}).get("opening", 1.0))))
        try:
            params = validate_calibration_params({
                "left": [max(0.0, min(0.99, x0 / (w - 1))), max(0.0, min(0.99, y0 / (h - 1)))],
                "right": [max(0.0, min(0.99, x1 / (w - 1))), max(0.0, min(0.99, y1 / (h - 1)))],
                "bend": bend_val,
                "opening": opening_val,
            })
            return params, True, w, h
        except ValueError:
            pass
    return None, False, w, h


def _fit_pose_image_and_cal(img, calibration, target_size):
    from PIL import Image
    tw, th = target_size
    if img.size == (tw, th):
        return img, calibration
    w, h = img.size
    if w <= 0 or h <= 0:
        return img, calibration
    if abs((w / h) - (tw / th)) <= 0.03:
        return img.resize((tw, th), Image.Resampling.LANCZOS), calibration
    scale = min(tw / w, th / h)
    rw = max(1, int(round(w * scale)))
    rh = max(1, int(round(h * scale)))
    ox = (tw - rw) // 2
    oy = (th - rh) // 2
    canvas = Image.new("RGBA", (tw, th), (0, 0, 0, 0))
    canvas.paste(img.resize((rw, rh), Image.Resampling.LANCZOS), (ox, oy))
    if isinstance(calibration, dict):
        cal = validate_calibration_params(calibration)
        cal["left"] = [
            round(max(0.01, min(0.99, (cal["left"][0] * rw + ox) / tw)), 5),
            round(max(0.01, min(0.99, (cal["left"][1] * rh + oy) / th)), 5),
        ]
        cal["right"] = [
            round(max(0.01, min(0.99, (cal["right"][0] * rw + ox) / tw)), 5),
            round(max(0.01, min(0.99, (cal["right"][1] * rh + oy) / th)), 5),
        ]
        cal["bend"] = round(max(-0.15, min(0.15, cal["bend"] * rw / tw)), 5)
        return canvas, cal
    return canvas, calibration


def _store_portrait_image(raw, img, points, *, automatic=False, adjustment=None, calibration=None):
    lips = []
    clean_cal = validate_calibration_params(calibration) if calibration else None
    if clean_cal is None and points:
        if not isinstance(points, list) or len(points) != 2:
            raise ValueError("Укажите оба уголка рта")
        for point in points:
            if not isinstance(point, (list, tuple)) or len(point) != 2 or not all(isinstance(n, (int, float)) and 0 <= n < 1 for n in point):
                raise ValueError("Точки рта должны находиться на портрете")
            lips.append((round(point[0]*(img.width-1)), round(point[1]*(img.height-1))))
        lips.sort()
        if lips[1][0] - lips[0][0] < 8:
            raise ValueError("Укажите левый и правый уголки рта дальше друг от друга")
    version = ""
    if clean_cal is not None:
        _ensure_lips_path()
        version = "manual-2:" + json.dumps(clean_cal, sort_keys=True)
    elif automatic and not lips:
        _ensure_lips_path()
        from auto_calibrate import VERSION
        adjustment = calibration_adjustment(adjustment or {})
        version = VERSION + json.dumps(adjustment, sort_keys=True)
    key = hashlib.sha256(raw + (repr(lips) + version).encode()).hexdigest()
    parent = ROOT_DIR / "char/portraits"
    parent.mkdir(exist_ok=True)
    dest = parent / key
    if not dest.exists():
        with tempfile.TemporaryDirectory(dir=parent) as tmp:
            frames = Path(tmp) / "frames"
            frames.mkdir()
            img.save(frames / "mouth_0.png")
            if clean_cal is not None:
                from auto_calibrate import render_calibration_from_params
                render_calibration_from_params(img, frames, clean_cal)
            elif version:
                from auto_calibrate import render_calibration
                render_calibration(img, frames, ROOT_DIR / ".cache", adjustment)
            elif lips:
                from PIL import Image
                import numpy as np
                from prepare_character_sprites import open_mouth
                pixels = np.array(img)
                for level in range(1, 9):
                    height = (lips[1][0] - lips[0][0]) * .186 * level / 8
                    Image.fromarray(open_mouth(pixels, lips, height)).save(frames / f"mouth_{level}.png")
            frames.rename(dest)
    return key


def import_portrait(encoded, points, *, automatic=False, adjustment=None, calibration=None, target_size=None):
    raw, img = read_image(encoded)
    img.thumbnail((960, 960))
    if target_size and img.size != tuple(target_size):
        img, calibration = _fit_pose_image_and_cal(img, calibration, tuple(target_size))
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        raw = buf.getvalue()
    return _store_portrait_image(raw, img, points, automatic=automatic, adjustment=adjustment, calibration=calibration)


def list_skins():
    skins = []
    for manifest in SKINS_DIR.glob("*/skin.json"):
        if SKIN_ID.fullmatch(manifest.parent.name):
            skin = json.loads(manifest.read_text())
            pose_list = []
            for key in skin["poses"]:
                folder = portrait_folder(key)
                cal_params, cal_detected, w, h = _read_calibration_params(key)
                pose_list.append({
                    "key": key,
                    "image": f"/char/portraits/{key}/mouth_0.png",
                    "calibration": f"/char/portraits/{key}/calibration.jpg" if (folder / "calibration.jpg").is_file() else "",
                    "params": cal_params,
                    "detected": cal_detected,
                    "width": w,
                    "height": h,
                })
            skins.append({"id": manifest.parent.name, "name": skin["name"], "poses": pose_list})
    return sorted(skins, key=lambda skin: (skin["name"].casefold(), skin["id"]))


def skin_path(data):
    key = data.get("character_defaults", {}).get("skin")
    if not key:
        return None
    if not isinstance(key, str) or not SKIN_ID.fullmatch(key):
        raise ValueError("Некорректный идентификатор скина")
    folder = SKINS_DIR / key
    if not (folder / "skin.json").is_file():
        raise ValueError("Скин этого выпуска отсутствует в студии")
    return folder


def save_skin(payload, builds):
    path = ROOT_DIR / "design-system.json"
    original = path.read_text()
    data = json.loads(original)
    char = data.setdefault("character_defaults", {})
    if "poses" in payload:
        key = import_skin(payload.get("name"), payload["poses"])
    else:
        key = payload.get("skin")
        if not isinstance(key, str):
            raise ValueError("Выберите скин")
        skin_path({"character_defaults": {"skin": key}})
    if key:
        char["skin"] = key
    else:
        char.pop("skin", None)
    save_defaults(data, original, builds)


def _cleanup_unreferenced_portraits(candidate_keys, data, remaining_skins):
    referenced = set()
    char = data.get("character_defaults", {})
    if char.get("portrait"):
        referenced.add(char["portrait"])
    for skin in remaining_skins:
        try:
            s_poses = json.loads((SKINS_DIR / skin["id"] / "skin.json").read_text()).get("poses", [])
            referenced.update(s_poses)
        except Exception:
            pass
    for pose_key in candidate_keys:
        if isinstance(pose_key, str) and SKIN_ID.fullmatch(pose_key) and pose_key not in referenced:
            shutil.rmtree(ROOT_DIR / "char/portraits" / pose_key, ignore_errors=True)


def delete_skin(payload, builds):
    skin_id = payload.get("skin") if isinstance(payload, dict) else None
    if not isinstance(skin_id, str) or not SKIN_ID.fullmatch(skin_id):
        raise ValueError("Выберите скин для удаления")
    folder = SKINS_DIR / skin_id
    manifest_path = folder / "skin.json"
    if not manifest_path.is_file():
        raise ValueError("Скин не найден в студии")
    try:
        removed_poses = json.loads(manifest_path.read_text()).get("poses", [])
    except Exception:
        removed_poses = []

    shutil.rmtree(folder)

    path = ROOT_DIR / "design-system.json"
    original = path.read_text()
    data = json.loads(original)
    char = data.setdefault("character_defaults", {})
    remaining = list_skins()
    if char.get("skin") == skin_id:
        if remaining:
            char["skin"] = remaining[0]["id"]
        else:
            char.pop("skin", None)
        char["use_placeholder"] = False
    save_defaults(data, original, builds)

    _cleanup_unreferenced_portraits(removed_poses, data, remaining)
    return {"ok": True, "activeSkin": char.get("skin", ""), "skins": remaining}


def _write_skin_bundle(name, keys):
    manifest = json.dumps({"name": name, "poses": keys}, ensure_ascii=False)
    key = hashlib.sha256(manifest.encode()).hexdigest()
    SKINS_DIR.mkdir(parents=True, exist_ok=True)
    dest = SKINS_DIR / key
    if not dest.exists():
        with tempfile.TemporaryDirectory(dir=SKINS_DIR) as tmp:
            folder = Path(tmp) / "skin"
            sprites = folder / "sprites"
            sprites.mkdir(parents=True)
            for idx, pose in enumerate(keys, 1):
                source = portrait_folder(pose)
                for level in range(9):
                    frame = source / f"mouth_{level}.png"
                    shutil.copyfile(frame if frame.is_file() else source / "mouth_0.png",
                                    sprites / f"pose{idx}_mouth_{level}.png")
                for frame in source.glob("viseme_*.png"):
                    shutil.copyfile(frame, sprites / f"pose{idx}_{frame.name}")
            (folder / "skin.json").write_text(manifest, encoding="utf-8")
            folder.rename(dest)
    return key


def import_skin(name, poses):
    if not isinstance(name, str) or not 0 < len(name.strip()) <= 80 or not name.strip().isprintable():
        raise ValueError("Введите название скина до 80 символов")
    if not isinstance(poses, list) or len(poses) != 4:
        raise ValueError("Загрузите четыре позы")
    name = name.strip()
    keys = []
    from PIL import Image
    size = None
    for idx, pose in enumerate(poses, 1):
        encoded = pose.get("image") if isinstance(pose, dict) else None
        if not isinstance(encoded, str) or not encoded or len(encoded) > (8 * 1024 * 1024 + 2) // 3 * 4:
            raise ValueError(f"Загрузите изображение до 8 МБ для позы {idx}")
        try:
            pose_cal = pose.get("calibration")
            key = import_portrait(
                encoded,
                pose.get("points", []),
                automatic=not pose.get("static", False) and not pose_cal,
                adjustment=pose.get("adjustment"),
                calibration=pose_cal,
            )
        except ValueError as error:
            raise ValueError(f"Поза {idx}. {error}") from error
        with Image.open(portrait_folder(key) / "mouth_0.png") as source:
            if size is not None and source.size != size:
                raise ValueError("У четырёх поз должен быть одинаковый размер холста")
            size = source.size
        keys.append(key)
    return _write_skin_bundle(name, keys)


def _migrate_builds_skin(builds, old_skin_id, new_skin_id):
    for build in builds:
        rs = build / "release-style.json"
        if rs.is_file():
            try:
                bdata = json.loads(rs.read_text(encoding="utf-8"))
            except Exception:
                continue
            bchar = bdata.get("character_defaults") or {}
            if bchar.get("skin") == old_skin_id:
                bchar["skin"] = new_skin_id
                atomic_write(rs, json.dumps(bdata, ensure_ascii=False, indent=2) + "\n")
                char_link = build / "char"
                if char_link.is_symlink() and char_link.resolve() == (SKINS_DIR / old_skin_id).resolve():
                    char_link.unlink(missing_ok=True)
                    char_link.symlink_to(SKINS_DIR / new_skin_id, target_is_directory=True)


def update_skin(payload, builds):
    if not isinstance(payload, dict):
        raise ValueError("Некорректные данные обновления скина")
    skin_id = payload.get("skinId")
    if not isinstance(skin_id, str) or not SKIN_ID.fullmatch(skin_id):
        raise ValueError("Укажите корректный идентификатор скина")
    folder = SKINS_DIR / skin_id
    manifest_path = folder / "skin.json"
    if not manifest_path.is_file():
        raise ValueError("Скин не найден в студии")
    old_manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    old_name = str(old_manifest.get("name") or "Персонаж").strip()
    old_keys = list(old_manifest.get("poses") or [])
    poses = payload.get("poses")
    if not isinstance(poses, list) or len(poses) != 4 or len(old_keys) != 4:
        raise ValueError("Нужны четыре позы персонажа")

    from PIL import Image, ImageOps
    ref_size = None
    for idx, pose in enumerate(poses):
        if not (isinstance(pose, dict) and pose.get("image")):
            old_key = old_keys[idx]
            with Image.open(portrait_folder(old_key) / "mouth_0.png") as src:
                ref_size = src.size
                break
    if ref_size is None:
        with Image.open(portrait_folder(old_keys[0]) / "mouth_0.png") as src:
            ref_size = src.size

    new_keys = []
    for idx, (old_key, pose) in enumerate(zip(old_keys, poses), 1):
        if not isinstance(pose, dict):
            raise ValueError(f"Поза {idx}: некорректные данные")
        encoded = pose.get("image")
        pose_cal = pose.get("calibration")
        if encoded:
            if not isinstance(encoded, str) or len(encoded) > (8 * 1024 * 1024 + 2) // 3 * 4:
                raise ValueError(f"Поза {idx}: выберите изображение до 8 МБ")
            try:
                key = import_portrait(
                    encoded,
                    pose.get("points", []),
                    automatic=not pose_cal,
                    calibration=pose_cal,
                    target_size=ref_size,
                )
            except ValueError as error:
                raise ValueError(f"Поза {idx}. {error}") from error
            new_keys.append(key)
        else:
            existing_cal, has_cal, _, _ = _read_calibration_params(old_key)
            if pose_cal:
                clean_cal = validate_calibration_params(pose_cal)
                if has_cal and existing_cal == clean_cal:
                    new_keys.append(old_key)
                else:
                    src_path = portrait_folder(old_key) / "mouth_0.png"
                    raw_bytes = src_path.read_bytes()
                    with Image.open(src_path) as src:
                        img = ImageOps.exif_transpose(src).convert("RGBA")
                    img.thumbnail((960, 960))
                    key = _store_portrait_image(raw_bytes, img, [], calibration=clean_cal)
                    new_keys.append(key)
            else:
                new_keys.append(old_key)

    new_skin_id = _write_skin_bundle(old_name, new_keys)
    path = ROOT_DIR / "design-system.json"
    original = path.read_text()
    data = json.loads(original)
    char = data.setdefault("character_defaults", {})
    if new_skin_id != skin_id:
        if char.get("skin") == skin_id or payload.get("setActive"):
            char["skin"] = new_skin_id
            char["enabled"] = True
        save_defaults(data, original, builds)
        _migrate_builds_skin(builds, skin_id, new_skin_id)
        shutil.rmtree(folder, ignore_errors=True)
    remaining = list_skins()
    _cleanup_unreferenced_portraits(old_keys, data, remaining)
    return {"ok": True, "activeSkin": char.get("skin", ""), "skinId": new_skin_id, "skins": remaining}


def update_portrait(payload, builds):
    if not isinstance(payload, dict):
        raise ValueError("Некорректные данные обновления портрета")
    path = ROOT_DIR / "design-system.json"
    original = path.read_text()
    data = json.loads(original)
    char = data.setdefault("character_defaults", {})
    old_key = char.get("portrait", "")
    encoded = payload.get("image")
    pose_cal = payload.get("calibration")
    if encoded:
        new_key = import_portrait(
            encoded,
            payload.get("points", []),
            automatic=not pose_cal,
            calibration=pose_cal,
        )
    else:
        if not old_key or not SKIN_ID.fullmatch(old_key):
            raise ValueError("Активный портрет не найден")
        if not pose_cal:
            return {"ok": True, "portrait": old_key, "portrait_url": f"/char/portraits/{old_key}/mouth_0.png"}
        clean_cal = validate_calibration_params(pose_cal)
        existing_cal, has_cal, _, _ = _read_calibration_params(old_key)
        if has_cal and existing_cal == clean_cal:
            new_key = old_key
        else:
            from PIL import Image, ImageOps
            src_path = portrait_folder(old_key) / "mouth_0.png"
            raw_bytes = src_path.read_bytes()
            with Image.open(src_path) as src:
                img = ImageOps.exif_transpose(src).convert("RGBA")
            img.thumbnail((960, 960))
            new_key = _store_portrait_image(raw_bytes, img, [], calibration=clean_cal)
    if new_key != old_key:
        char["portrait"] = new_key
        char["enabled"] = True
        char.pop("skin", None)
        save_defaults(data, original, builds)
        for build in builds:
            rs = build / "release-style.json"
            if rs.is_file():
                try:
                    bdata = json.loads(rs.read_text(encoding="utf-8"))
                except Exception:
                    continue
                bchar = bdata.get("character_defaults") or {}
                if bchar.get("portrait") == old_key:
                    bchar["portrait"] = new_key
                    atomic_write(rs, json.dumps(bdata, ensure_ascii=False, indent=2) + "\n")
        if old_key:
            _cleanup_unreferenced_portraits([old_key], data, list_skins())
    return {"ok": True, "portrait": new_key, "portrait_url": f"/char/portraits/{new_key}/mouth_0.png"}


def portrait_folder(key):
    if not isinstance(key, str) or not SKIN_ID.fullmatch(key):
        raise ValueError("Некорректный идентификатор портрета")
    folder = ROOT_DIR / "char/portraits" / key
    if not (folder / "mouth_0.png").is_file():
        raise ValueError("Портрет этого выпуска отсутствует в студии")
    return folder


def portrait_path(data):
    skin = skin_path(data)
    if skin:
        return portrait_folder(json.loads((skin / "skin.json").read_text())["poses"][0])
    return single_portrait_path(data.get("character_defaults", {}))



def calibrated_poses(data):
    skin = skin_path(data)
    if skin:
        poses = json.loads((skin / "skin.json").read_text())["poses"]
        return [str(i) for i, key in enumerate(poses, 1)
                if (portrait_folder(key) / "calibration.json").is_file()]
    folder = portrait_path(data)
    return ["1"] if folder and (folder / "calibration.json").is_file() else []


def single_portrait_path(char):
    if char.get("portrait"):
        return portrait_folder(char["portrait"])
    return None


def copy_portrait(data, dest):
    folder = portrait_path(data)
    if folder:
        dest.mkdir(parents=True, exist_ok=True)
        for level in range(9):
            frame = folder / f"mouth_{level}.png"
            shutil.copyfile(frame if frame.exists() else folder / "mouth_0.png", dest / f"avatar_mouth_{level}.png")
        for frame in folder.glob("viseme_*.png"):
            shutil.copyfile(frame, dest / f"avatar_{frame.name}")
    return bool(folder)


def copy_explainer_skin(data, dest):
    skin = skin_path(data)
    if skin:
        for frame in (skin / "sprites").glob("*.png"):
            shutil.copyfile(frame, dest / frame.name)
    return bool(skin)


def save_profile(payload, builds):
    path = ROOT_DIR / "design-system.json"
    original = path.read_text()
    data = json.loads(original)
    for key in BRAND_FIELDS:
        val = payload["brand"][key]
        if not isinstance(val, str) or len(val.strip()) > 100 or any(c in val for c in "<>\r\n"):
            raise ValueError("Проверьте поля бренда")
        data.setdefault("brand", {})[key] = val.strip()
    provider = payload.get("voiceProvider", data.get("voice_provider", "lumean"))
    if provider not in ("lumean", "elevenlabs"):
        raise ValueError("Выберите сервис озвучки")
    data["voice_provider"] = provider
    if provider == "lumean":
        voice = payload.get("voice")
        if not isinstance(voice, str) or not 0 < len(voice.strip()) <= 150:
            raise ValueError("Введите название шаблона голоса из кабинета Lumean")
        data["voice_template"] = voice.strip()
    else:
        from elevenlabs_tts import VOICE_ID

        voice_id = payload.get("elevenlabsVoiceId", data.get("elevenlabs_voice_id"))
        if not isinstance(voice_id, str) or not VOICE_ID.fullmatch(voice_id):
            raise ValueError("Выберите голос ElevenLabs")
        data["elevenlabs_voice_id"] = voice_id
    char = data.setdefault("character_defaults", {})
    if payload.get("image"):
        char.pop("skin", None)
        char["portrait"] = import_portrait(payload["image"], payload.get("points", []), automatic=True)
    elif payload.get("resetPortrait"):
        char.pop("skin", None)
        char.pop("portrait", None)
    for platform, encoded in payload.get("headers", {}).items():
        if platform not in {"youtube", "tiktok"}:
            raise ValueError("Неизвестная платформа")
        raw, img = read_image(encoded)
        img.thumbnail((1600, 1600))
        key = hashlib.sha256(raw).hexdigest()
        dest = ROOT_DIR / "char/portraits" / key / "header.jpg"
        if not dest.is_file():
            dest.parent.mkdir(parents=True, exist_ok=True)
            with tempfile.NamedTemporaryFile(dir=dest.parent, delete=False) as tmp:
                try:
                    img.convert("RGB").save(tmp, format="JPEG", quality=92)
                    tmp.flush()
                    os.replace(tmp.name, dest)
                finally:
                    Path(tmp.name).unlink(missing_ok=True)
        data.setdefault("profile_headers", {})[platform] = key
    save_defaults(data, original, builds)


def save_defaults(data, original, builds):
    path = ROOT_DIR / "design-system.json"
    for build in builds:
        if not (build / "release-style.json").is_file():
            atomic_write(build / "release-style.json", original)
            # Снимок прежнего стиля сохраняет актуальность прежнего рендера.
            stamp = path.stat().st_mtime_ns
            os.utime(build / "release-style.json", ns=(stamp, stamp))
    atomic_write(path, json.dumps(data, ensure_ascii=False, indent=2) + "\n")
    sync()


def set_character(file, mouth=None, reset=False):
    from studio_preview import releases

    path = ROOT_DIR / "design-system.json"
    original = path.read_text()
    data = json.loads(original)
    char = data.setdefault("character_defaults", {})
    char["use_placeholder"] = False
    char.pop("skin", None)
    if reset:
        char.pop("portrait", None)
    else:
        if file.stat().st_size > 8 * 1024 * 1024:
            raise ValueError("Выберите портрет до 8 МБ")
        points = [mouth[:2], mouth[2:]] if mouth else []
        char["portrait"] = import_portrait(base64.b64encode(file.read_bytes()), points, automatic=True)
    save_defaults(data, original, releases().values())


def set_skin_from_files(name, files, adjustments=None):
    from studio_preview import releases

    if adjustments is None:
        adjustments = [{} for _ in files]
    if not isinstance(adjustments, list) or len(adjustments) != 4 or not all(isinstance(a, dict) for a in adjustments):
        raise ValueError("Укажите четыре объекта поправок, по одному на позу")
    poses = []
    for file, adjustment in zip(files, adjustments):
        if file.stat().st_size > 8 * 1024 * 1024:
            raise ValueError(f"Выберите изображение до 8 МБ: {file.name}")
        poses.append({"image": base64.b64encode(file.read_bytes()).decode(), "adjustment": adjustment})
    save_skin({"name": name, "poses": poses}, releases().values())
