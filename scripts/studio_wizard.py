"""Логика мастеров настройки студии и создания нового выпуска."""

from __future__ import annotations

import copy
import json
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

from platform_cta import resolve_release_platforms
from studio_appearance import GIF_STYLES, preferences, validate_preferences
from studio_client import (
    BRAND_FIELDS,
    VOICE_PROVIDERS,
    complete_onboarding,
    import_skin,
    save_defaults,
    save_gif_settings,
    save_keys,
    skin_path,
    voice_configuration_error,
)
from studio_production import (
    DEFAULT_GIF_COUNT,
    audio_bytes,
    convert_audio,
    normalize_production,
    parse_gif_count,
    resolve_gif_count,
    resolve_music_selection,
    store_studio_music_bytes,
    upsert_music_track,
    validate_audio_bytes,
)
from studio_workflow import workflow
from sync_design_system import DESIGN_PATH, ROOT_DIR, atomic_write, serialize_tokens

PRESETS_PATH = ROOT_DIR / "tools" / "style_editor" / "style_presets.json"
CUSTOM_PRESETS_PATH = ROOT_DIR / "tools" / "style_editor" / "custom_style_presets.json"
GIF_PRESETS_PATH = ROOT_DIR / "tools" / "style_editor" / "gif_presets.json"
STUDIO_PRESET_SENTINEL = "__studio__"
HEX_COLOR = re.compile(r"^#[0-9a-fA-F]{6}$")
CUSTOM_PRESET_PATCH_KEYS = (
    "active_theme",
    "accent_gradient",
    "palettes",
    "default_template",
    "backgrounds",
    "background_style",
    "typography",
    "lettering_defaults",
    "card_defaults",
    "arrow_defaults",
    "caption_style",
    "animation_preferences",
    "cta",
)
SLUG_ALPHABET = dict(
    zip(
        "абвгдеёжзийклмнопрстуфхцчшщъыьэюя",
        "a b v g d e yo zh z i y k l m n o p r s t u f kh ts ch sh shch _ y _ e yu ya".split(),
    )
)

STUDIO_ALLOWED_FONTS = {
    "Bebas Neue Cyrillic",
    "Manrope",
    "JetBrains Mono",
    "Caveat",
    "Bitter",
    "Press Start 2P",
    "Pangolin",
}
ALLOWED_DISPLAY_FONTS = STUDIO_ALLOWED_FONTS
ALLOWED_SANS_FONTS = STUDIO_ALLOWED_FONTS
ALLOWED_KEYWORD_FONTS = STUDIO_ALLOWED_FONTS
ALLOWED_LETTERING_FONTS = STUDIO_ALLOWED_FONTS
ALLOWED_PATTERNS = {"grid", "dots", "diagonal", "clean"}
ALLOWED_BADGE_STYLES = {"solid", "bordered", "soft_tint", "outline", "minimal"}
ALLOWED_CARD_SURFACES = {"solid", "glass"}
ALLOWED_SHADOW_STYLES = {"halftone", "hard", "soft", "glow", "none"}
ALLOWED_KEYWORD_STYLES = {"italic_accent", "highlight_pill", "outline_box"}
ALLOWED_CTA_PROFILE_MODES = {"auto", "link_input", "header"}
ALLOWED_CTA_BGS = {"", "paper", "dark", "red"}
ALLOWED_PLATFORMS = {"instagram", "youtube", "tiktok", "other"}
RGBA_COLOR = re.compile(r"^rgba?\(\s*\d{1,3}\s*,\s*\d{1,3}\s*,\s*\d{1,3}(?:\s*,\s*(?:0|1|0?\.\d+))?\s*\)$")
OPTIONAL_BG_KEYS = (
    "card_ink",
    "accent_card",
    "accent_card_ink",
    "highlight",
    "highlight_bg",
    "card_grad_to",
    "card_grad_angle",
    "accent_card_grad_to",
    "accent_card_grad_angle",
    "shadow_style",
    "shadow_glow_color",
    "shadow_glow_opacity",
    "soft_shadow_blur",
    "soft_shadow_opacity",
    "glow_color",
    "glow_opacity",
    "stamp_color",
    "stamp_bg",
    "stamp_text_color",
    "badge_fill",
    "badge_ink",
    "accent_badge_fill",
    "accent_badge_ink",
    "arrow_color",
    "lettering_color",
    "kpi_color",
    "border_color",
)


def load_custom_presets() -> list[dict]:
    """Возвращает сохранённые пользователем пресеты дизайна."""
    if not CUSTOM_PRESETS_PATH.is_file():
        return []
    try:
        raw = json.loads(CUSTOM_PRESETS_PATH.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return []
    items = raw.get("presets", []) if isinstance(raw, dict) else []
    result: list[dict] = []
    for item in items:
        if not isinstance(item, dict):
            continue
        pid = str(item.get("id") or "").strip()
        name = str(item.get("name") or "").strip()
        if not pid or not name:
            continue
        entry = copy.deepcopy(item)
        entry["id"] = pid
        entry["name"] = name
        entry["custom"] = True
        result.append(entry)
    return result


def load_presets() -> dict:
    """Возвращает каталог встроенных и пользовательских визуальных пресетов студии."""
    version = "1.0.0"
    builtin: list[dict] = []
    if PRESETS_PATH.is_file():
        raw = json.loads(PRESETS_PATH.read_text(encoding="utf-8"))
        version = str(raw.get("version") or "1.0.0")
        for item in raw.get("presets", []):
            if not isinstance(item, dict):
                continue
            entry = copy.deepcopy(item)
            entry["custom"] = False
            builtin.append(entry)
    custom_items = load_custom_presets()
    return {
        "version": version,
        "presets": builtin + custom_items,
        "custom_presets": custom_items,
    }


def find_preset(preset_id: str) -> dict | None:
    pid = str(preset_id or "").strip()
    if not pid or pid == STUDIO_PRESET_SENTINEL:
        return None
    for item in load_presets().get("presets", []):
        if item.get("id") == pid:
            return item
    return None


def _save_custom_presets_list(items: list[dict]) -> None:
    payload = {"version": "1.0.0", "presets": items}
    atomic_write(CUSTOM_PRESETS_PATH, json.dumps(payload, ensure_ascii=False, indent=2) + "\n")


def save_custom_preset(payload: dict) -> dict:
    """Сохраняет текущий дизайн в каталог пользовательских пресетов."""
    if not isinstance(payload, dict):
        raise ValueError("Некорректные данные пресета")
    raw_name = re.sub(r"\s+", " ", str(payload.get("name") or "")).strip()
    if not raw_name:
        raise ValueError("Укажите название пресета")
    name = raw_name[:60].strip()
    raw_tagline = re.sub(r"\s+", " ", str(payload.get("tagline") or "")).strip()[:120]

    base_ds = json.loads(DESIGN_PATH.read_text(encoding="utf-8"))
    design_input = payload.get("design")
    if isinstance(design_input, dict):
        filtered = {
            k: copy.deepcopy(v)
            for k, v in design_input.items()
            if k not in {"presetId", "style_preset", "brand", "production", "calibration", "character_pack"}
        }
        normalized_ds = apply_preset_and_overrides(base_ds, filtered)
    else:
        normalized_ds = copy.deepcopy(base_ds)

    design_patch: dict = {}
    for key in CUSTOM_PRESET_PATCH_KEYS:
        if key in normalized_ds:
            design_patch[key] = copy.deepcopy(normalized_ds[key])
    if isinstance(design_patch.get("cta"), dict):
        design_patch["cta"].pop("preview_platform", None)
        design_patch["cta"].pop("texts", None)

    template = str(design_patch.get("default_template") or "tactile").strip()
    default_theme = str(design_patch.get("active_theme") or "coral").strip()
    if not raw_tagline:
        tpl_label = "Explainer Rail" if template == "explainer" else "Tactile Kinetic"
        raw_tagline = f"{tpl_label} · Сохранённый пресет"

    existing_custom = load_custom_presets()
    existing_ids = {p.get("id") for p in load_presets().get("presets", [])}
    base_slug = transliterate_slug(name) or "preset"
    base_id = base_slug if base_slug.startswith("custom-") else f"custom-{base_slug}"
    candidate = base_id
    counter = 2
    while candidate in existing_ids:
        candidate = f"{base_id}-{counter}"
        counter += 1

    new_preset = {
        "id": candidate,
        "name": name,
        "tagline": raw_tagline,
        "template": template,
        "default_theme": default_theme,
        "custom": True,
        "design_patch": design_patch,
    }
    updated_custom = existing_custom + [new_preset]
    _save_custom_presets_list(updated_custom)
    catalog = load_presets()
    return {
        "status": "ok",
        "preset": new_preset,
        "presets": catalog["presets"],
        "custom_presets": catalog["custom_presets"],
    }


def delete_custom_preset(preset_id: str) -> dict:
    """Удаляет пользовательский пресет дизайна по ID."""
    pid = str(preset_id or "").strip()
    if not pid:
        raise ValueError("Не указан идентификатор пресета")
    builtin_ids = set()
    if PRESETS_PATH.is_file():
        raw = json.loads(PRESETS_PATH.read_text(encoding="utf-8"))
        builtin_ids = {str(p.get("id") or "") for p in raw.get("presets", []) if isinstance(p, dict)}
    if pid in builtin_ids:
        raise ValueError("Встроенный пресет нельзя удалить")

    existing = load_custom_presets()
    remaining = [item for item in existing if item.get("id") != pid]
    if len(remaining) == len(existing):
        raise ValueError("Пользовательский пресет не найден")

    _save_custom_presets_list(remaining)
    catalog = load_presets()
    return {
        "status": "ok",
        "deleted": pid,
        "presets": catalog["presets"],
        "custom_presets": catalog["custom_presets"],
    }


def gif_style_label(prefs: dict) -> str:
    """Возвращает человекочитаемое описание выбранного стиля GIF/картинок для промпта."""
    media_mode = str(prefs.get("media_mode") or "gif").strip()
    direction = str(prefs.get("direction") or "").strip()
    image_direction = str(prefs.get("image_direction") or "").strip()
    if direction:
        base_label = f"свой стиль («{direction}»)"
    else:
        style_id = str(prefs.get("style") or "illustration").strip()
        base_label = f"`{style_id}`"
        if GIF_PRESETS_PATH.is_file():
            catalog = json.loads(GIF_PRESETS_PATH.read_text(encoding="utf-8")).get("styles", [])
            for item in catalog:
                if item.get("id") == style_id and item.get("name"):
                    base_label = f"«{item['name']}» (`{style_id}`)"
                    break
    if media_mode == "image":
        img_part = f"свой стиль («{image_direction}»)" if image_direction else base_label
        return f"только картинки, {img_part}"
    if media_mode == "mixed":
        img_part = f"; стиль картинок — «{image_direction}»" if image_direction else ""
        return f"GIF + картинки, {base_label}{img_part}"
    return base_label


def _deep_merge(target: dict, patch: dict) -> dict:
    out = copy.deepcopy(target)
    for key, val in patch.items():
        if isinstance(val, dict) and isinstance(out.get(key), dict):
            out[key] = _deep_merge(out[key], val)
        else:
            out[key] = copy.deepcopy(val)
    return out


def apply_preset_and_overrides(base_ds: dict, payload: dict) -> dict:
    """Применяет выбранный пресет и точечные правки из мастера к словарю дизайн-системы."""
    ds = copy.deepcopy(base_ds)
    preset = find_preset(str(payload.get("presetId") or payload.get("style_preset") or ""))
    if preset:
        # Очищаем опциональные переопределения плашек от предыдущего стиля перед накатом пресета
        if isinstance(ds.get("backgrounds"), dict):
            for mode_key, bucket in ds["backgrounds"].items():
                if isinstance(bucket, dict):
                    for opt_k in OPTIONAL_BG_KEYS:
                        bucket.pop(opt_k, None)
                    if mode_key == "paper":
                        bucket.pop("highlight", None)
        ds.pop("accent_gradient", None)
        if isinstance(ds.get("card_defaults"), dict):
            for opt_cd in (
                "badge_fill",
                "badge_ink",
                "shadow_glow_color",
                "shadow_glow_opacity",
                "soft_shadow_blur",
                "soft_shadow_opacity",
                "kpi_color",
                "stamp_color",
                "stamp_bg",
                "stamp_text_color",
                "card_opacity",
                "hand_lettering",
                "auto_badges",
                "auto_highlight",
                "gap",
            ):
                ds["card_defaults"].pop(opt_cd, None)
        if isinstance(ds.get("arrow_defaults"), dict):
            ds["arrow_defaults"].pop("color", None)
        if isinstance(ds.get("lettering_defaults"), dict):
            ds["lettering_defaults"].pop("color", None)
        if isinstance(ds.get("background_style"), dict):
            for opt_bs in ("white_glow_color", "outro_glow_color"):
                ds["background_style"].pop(opt_bs, None)
        if isinstance(ds.get("cta"), dict):
            for opt_cta in ("bg", "card_bg", "bar_bg", "button_bg", "done_bg", "badge_bg", "confetti"):
                ds["cta"].pop(opt_cta, None)
        if isinstance(ds.get("caption_style"), dict):
            ds["caption_style"].pop("dark_keyword_color", None)
        if isinstance(ds.get("animation_preferences"), dict):
            ds["animation_preferences"].pop("direction", None)
            ds["animation_preferences"].pop("image_direction", None)
            ds["animation_preferences"].pop("visual_wishes", None)
        if not payload.get("accent_gradient"):
            ds["accent_gradient"] = "none"
        ds = _deep_merge(ds, preset.get("design_patch", {}))
        if not payload.get("active_theme") and preset.get("default_theme"):
            ds["active_theme"] = preset["default_theme"]

    if "active_theme" in payload:
        theme = str(payload["active_theme"]).strip()
        palettes = ds.get("palettes", {})
        if theme not in palettes and not HEX_COLOR.fullmatch(theme):
            raise ValueError("Выберите цвет акцента из палитры или укажите #RRGGBB")
        ds["active_theme"] = theme

    if "default_template" in payload and payload["default_template"] in ("tactile", "explainer"):
        ds["default_template"] = payload["default_template"]

    speaker_mode = payload.get("default_speaker_mode") or (
        "real_video" if payload.get("characterMode") == "real_video"
        else ("none" if payload.get("characterMode") == "none" else ("character" if payload.get("characterMode") in ("default", "new_skin", "skinId") else None))
    )
    if speaker_mode in ("character", "real_video", "none"):
        ds["default_speaker_mode"] = speaker_mode
    if isinstance(payload.get("speaker_video_defaults"), dict):
        svd = payload["speaker_video_defaults"]
        ds["speaker_video_defaults"] = {
            "zoom": round(max(1.0, min(3.0, float(svd.get("zoom", 1.0) or 1.0))), 3),
            "pos_x": round(max(0.0, min(100.0, float(50.0 if svd.get("pos_x") is None else svd.get("pos_x")))), 2),
            "pos_y": round(max(0.0, min(100.0, float(22.0 if svd.get("pos_y") is None else svd.get("pos_y")))), 2),
        }

    if isinstance(payload.get("accent_gradient"), dict):
        ag = payload["accent_gradient"]
        color2 = str(ag.get("color2") or "").strip()
        if ag.get("enabled") and HEX_COLOR.fullmatch(color2):
            try:
                angle = max(0, min(360, int(ag.get("angle", 135))))
            except (TypeError, ValueError):
                angle = 135
            ds["accent_gradient"] = {"enabled": True, "color2": color2, "angle": angle}
        else:
            ds.pop("accent_gradient", None)

    if isinstance(payload.get("backgrounds"), dict):
        merged_bgs = copy.deepcopy(ds.get("backgrounds", {}))
        for mode_key in ("paper", "dark", "alert"):
            inc_bucket = payload["backgrounds"].get(mode_key)
            if not isinstance(inc_bucket, dict):
                continue
            target_bucket = dict(merged_bgs.get(mode_key, {}))
            for k, v in inc_bucket.items():
                if k in OPTIONAL_BG_KEYS and (v is None or str(v).strip() == ""):
                    target_bucket.pop(k, None)
                elif k in ("card_grad_angle", "accent_card_grad_angle"):
                    try:
                        target_bucket[k] = max(0, min(360, int(v)))
                    except (TypeError, ValueError):
                        pass
                elif k == "shadow_style":
                    s = str(v).strip()
                    if s in ALLOWED_SHADOW_STYLES:
                        target_bucket[k] = s
                elif k == "soft_shadow_blur":
                    try:
                        target_bucket[k] = max(2, min(60, int(round(float(v)))))
                    except (TypeError, ValueError):
                        pass
                elif k in ("shadow_glow_opacity", "soft_shadow_opacity", "glow_opacity"):
                    try:
                        lo, hi = (0.05, 1.0) if k == "shadow_glow_opacity" else ((0.04, 0.8) if k == "soft_shadow_opacity" else (0.0, 0.6))
                        target_bucket[k] = round(max(lo, min(hi, float(v))), 3)
                    except (TypeError, ValueError):
                        pass
                elif k in ("stamp_color", "stamp_text_color", "arrow_color", "lettering_color", "kpi_color"):
                    s = str(v).strip()
                    if HEX_COLOR.fullmatch(s) or s in ("accent", "yellow"):
                        target_bucket[k] = s
                elif k == "stamp_bg":
                    s = str(v).strip()
                    if s == "transparent" or HEX_COLOR.fullmatch(s) or RGBA_COLOR.fullmatch(s):
                        target_bucket[k] = s
                elif isinstance(v, str):
                    s = v.strip()
                    if HEX_COLOR.fullmatch(s) or RGBA_COLOR.fullmatch(s) or k == "stamp_tone":
                        target_bucket[k] = s
            merged_bgs[mode_key] = target_bucket
        ds["backgrounds"] = merged_bgs
        dark_hl = str((ds.get("backgrounds") or {}).get("dark", {}).get("highlight") or "").strip()
        if HEX_COLOR.fullmatch(dark_hl):
            arrows = dict(ds.get("arrow_defaults", {}))
            cols = dict(arrows.get("colors", {}))
            cols["yellow"] = dark_hl
            arrows["colors"] = cols
            ds["arrow_defaults"] = arrows

    if isinstance(payload.get("background_style"), dict):
        bs = dict(ds.get("background_style", {}))
        incoming_bs = payload["background_style"]
        if "pattern" in incoming_bs:
            if incoming_bs["pattern"] not in ALLOWED_PATTERNS:
                raise ValueError("Неизвестный фоновый узор")
            bs["pattern"] = incoming_bs["pattern"]
        if "pattern_size" in incoming_bs:
            bs["pattern_size"] = max(16, min(96, int(incoming_bs["pattern_size"])))
        if "pattern_opacity" in incoming_bs:
            bs["pattern_opacity"] = round(max(0.0, min(1.0, float(incoming_bs["pattern_opacity"]))), 3)
        if "grain_opacity" in incoming_bs:
            bs["grain_opacity"] = round(max(0.0, min(1.0, float(incoming_bs["grain_opacity"]))), 3)
        if "vignette_opacity" in incoming_bs:
            bs["vignette_opacity"] = round(max(0.0, min(1.0, float(incoming_bs["vignette_opacity"]))), 3)
        if "dark_white_glow_opacity" in incoming_bs:
            bs["dark_white_glow_opacity"] = round(max(0.0, min(1.0, float(incoming_bs["dark_white_glow_opacity"]))), 3)
        if "alert_white_glow_opacity" in incoming_bs:
            bs["alert_white_glow_opacity"] = round(max(0.0, min(1.0, float(incoming_bs["alert_white_glow_opacity"]))), 3)
        if "outro_glow_opacity" in incoming_bs:
            bs["outro_glow_opacity"] = round(max(0.0, min(0.6, float(incoming_bs["outro_glow_opacity"]))), 3)
        for clr_bs in ("white_glow_color", "outro_glow_color"):
            if clr_bs in incoming_bs:
                val = str(incoming_bs[clr_bs] or "").strip()
                if not val:
                    bs.pop(clr_bs, None)
                elif HEX_COLOR.fullmatch(val):
                    bs[clr_bs] = val
        ds["background_style"] = bs

    if isinstance(payload.get("typography"), dict):
        tp = dict(ds.get("typography", {}))
        incoming_tp = payload["typography"]
        if "display" in incoming_tp:
            if incoming_tp["display"] not in ALLOWED_DISPLAY_FONTS:
                raise ValueError("Неизвестный заголовочный шрифт")
            tp["display"] = incoming_tp["display"]
        if "sans" in incoming_tp:
            if incoming_tp["sans"] not in ALLOWED_SANS_FONTS:
                raise ValueError("Неизвестный основной шрифт")
            tp["sans"] = incoming_tp["sans"]
        ds["typography"] = tp

    if isinstance(payload.get("lettering_defaults"), dict):
        ld = dict(ds.get("lettering_defaults", {}))
        inc_ld = payload["lettering_defaults"]
        if "font" in inc_ld:
            if inc_ld["font"] not in ALLOWED_LETTERING_FONTS:
                raise ValueError("Неизвестный шрифт леттеринга")
            ld["font"] = inc_ld["font"]
        if "size_px" in inc_ld:
            ld["size_px"] = max(32, min(96, int(inc_ld["size_px"])))
        if "rot_deg" in inc_ld:
            ld["rot_deg"] = round(max(-15.0, min(15.0, float(inc_ld["rot_deg"]))), 1)
        if "color" in inc_ld:
            col = str(inc_ld["color"] or "").strip()
            if not col:
                ld.pop("color", None)
            elif col in ("accent", "yellow") or HEX_COLOR.fullmatch(col):
                ld["color"] = col
        ds["lettering_defaults"] = ld

    if isinstance(payload.get("card_defaults"), dict):
        cd = dict(ds.get("card_defaults", {}))
        inc = payload["card_defaults"]
        if "radius" in inc:
            r = max(0, min(48, int(inc["radius"])))
            cd["radius"] = r
            cd["sticker_card_radius"] = int(inc.get("sticker_card_radius", r))
        if "badge_radius" in inc:
            cd["badge_radius"] = max(0, min(999, int(inc["badge_radius"])))
        if "badge_style" in inc:
            if inc["badge_style"] not in ALLOWED_BADGE_STYLES:
                raise ValueError("Неизвестный стиль иконок")
            cd["badge_style"] = inc["badge_style"]
        if "card_surface" in inc:
            if inc["card_surface"] not in ALLOWED_CARD_SURFACES:
                raise ValueError("Неизвестный тип поверхности карточек")
            cd["card_surface"] = inc["card_surface"]
        if "card_opacity" in inc:
            raw_op = inc["card_opacity"]
            if raw_op is None or raw_op == "":
                cd.pop("card_opacity", None)
            else:
                cd["card_opacity"] = round(max(0.05, min(1.0, float(raw_op))), 2)
        if "gap" in inc:
            cd["gap"] = max(8, min(48, int(inc["gap"])))
        if "auto_badges" in inc and isinstance(inc["auto_badges"], bool):
            cd["auto_badges"] = inc["auto_badges"]
        if "auto_highlight" in inc and isinstance(inc["auto_highlight"], bool):
            cd["auto_highlight"] = inc["auto_highlight"]
        if "hand_lettering" in inc and isinstance(inc["hand_lettering"], bool):
            cd["hand_lettering"] = inc["hand_lettering"]
        if "shadow_style" in inc:
            if inc["shadow_style"] not in ALLOWED_SHADOW_STYLES:
                raise ValueError("Неизвестный стиль тени")
            cd["shadow_style"] = inc["shadow_style"]
        if "halftone_offset" in inc:
            cd["halftone_offset"] = max(0, min(36, int(inc["halftone_offset"])))
        if "border_width" in inc:
            cd["border_width"] = max(0, min(8, int(inc["border_width"])))
        if "border_color" in inc and isinstance(inc["border_color"], str):
            bc = inc["border_color"].strip()[:40]
            if bc:
                cd["border_color"] = bc
            else:
                cd.pop("border_color", None)
        for clr_key in ("badge_fill", "badge_ink", "shadow_glow_color", "kpi_color", "stamp_color", "stamp_text_color"):
            if clr_key in inc:
                val = str(inc[clr_key] or "").strip()
                if not val:
                    cd.pop(clr_key, None)
                elif HEX_COLOR.fullmatch(val) or (clr_key in ("kpi_color", "stamp_color", "stamp_text_color") and val in ("accent", "yellow")):
                    cd[clr_key] = val
        if "stamp_bg" in inc:
            sbg = str(inc["stamp_bg"] or "").strip()
            if not sbg:
                cd.pop("stamp_bg", None)
            elif sbg == "transparent" or HEX_COLOR.fullmatch(sbg) or RGBA_COLOR.fullmatch(sbg):
                cd["stamp_bg"] = sbg
        if "shadow_glow_opacity" in inc:
            raw_glow_op = inc["shadow_glow_opacity"]
            if raw_glow_op is None or str(raw_glow_op).strip() == "":
                cd.pop("shadow_glow_opacity", None)
            else:
                cd["shadow_glow_opacity"] = round(max(0.05, min(1.0, float(raw_glow_op))), 3)
        if "soft_shadow_blur" in inc:
            raw_blur = inc["soft_shadow_blur"]
            if raw_blur is None or str(raw_blur).strip() == "":
                cd.pop("soft_shadow_blur", None)
            else:
                cd["soft_shadow_blur"] = max(2, min(60, int(round(float(raw_blur)))))
        if "soft_shadow_opacity" in inc:
            raw_soft_op = inc["soft_shadow_opacity"]
            if raw_soft_op is None or str(raw_soft_op).strip() == "":
                cd.pop("soft_shadow_opacity", None)
            else:
                cd["soft_shadow_opacity"] = round(max(0.04, min(0.8, float(raw_soft_op))), 3)
        ds["card_defaults"] = cd

    if isinstance(payload.get("arrow_defaults"), dict):
        ad = dict(ds.get("arrow_defaults", {}))
        inc_ad = payload["arrow_defaults"]
        if "color" in inc_ad:
            val = str(inc_ad["color"] or "").strip()
            if not val:
                ad.pop("color", None)
            elif HEX_COLOR.fullmatch(val) or val in ("accent", "yellow"):
                ad["color"] = val
        ds["arrow_defaults"] = ad

    if isinstance(payload.get("caption_style"), dict):
        cs = dict(ds.get("caption_style", {}))
        inc = payload["caption_style"]
        if "keyword_style" in inc:
            if inc["keyword_style"] not in ALLOWED_KEYWORD_STYLES:
                raise ValueError("Неизвестный стиль ключевого слова в субтитрах")
            cs["keyword_style"] = inc["keyword_style"]
        if "keyword_font" in inc:
            if inc["keyword_font"] not in ALLOWED_KEYWORD_FONTS:
                raise ValueError("Неизвестный шрифт ключевого слова")
            cs["keyword_font"] = inc["keyword_font"]
        if "font_size" in inc:
            cs["font_size"] = max(42, min(72, int(inc["font_size"])))
        if "dark_keyword_color" in inc:
            dk = str(inc["dark_keyword_color"] or "").strip()
            if HEX_COLOR.fullmatch(dk):
                cs["dark_keyword_color"] = dk
        ds["caption_style"] = cs

    if isinstance(payload.get("animation_preferences"), dict):
        merged_prefs = {**(ds.get("animation_preferences") or {}), **payload["animation_preferences"]}
        ds["animation_preferences"] = validate_preferences(merged_prefs)

    if isinstance(payload.get("cta"), dict):
        cta = dict(ds.get("cta", {}))
        inc_cta = payload["cta"]
        if "profile_mode" in inc_cta:
            pm = str(inc_cta["profile_mode"] or "").strip()
            if pm not in ALLOWED_CTA_PROFILE_MODES:
                raise ValueError("Неизвестный режим финала для YouTube/TikTok")
            cta["profile_mode"] = pm
        if "bg" in inc_cta:
            cta_bg = str(inc_cta["bg"] or "").strip()
            if not cta_bg:
                cta.pop("bg", None)
            elif cta_bg in ALLOWED_CTA_BGS:
                cta["bg"] = cta_bg
        for clr_key in ("card_bg", "bar_bg", "button_bg", "done_bg", "badge_bg"):
            if clr_key in inc_cta:
                val = str(inc_cta[clr_key] or "").strip()
                if not val:
                    cta.pop(clr_key, None)
                elif HEX_COLOR.fullmatch(val):
                    cta[clr_key] = val
        if "confetti" in inc_cta and isinstance(inc_cta["confetti"], bool):
            cta["confetti"] = inc_cta["confetti"]
        if "preview_platform" in inc_cta:
            pp = str(inc_cta["preview_platform"] or "").strip()
            if pp in ALLOWED_PLATFORMS:
                cta["preview_platform"] = pp
        ds["cta"] = cta

    if isinstance(payload.get("brand"), dict):
        brand = dict(ds.get("brand", {}))
        for key in BRAND_FIELDS:
            if key in payload["brand"]:
                val = str(payload["brand"][key] or "").strip()
                if len(val) > 100 or any(c in val for c in "<>\r\n"):
                    raise ValueError("Проверьте поля бренда")
                brand[key] = val
        ds["brand"] = brand

    return ds


def reset_style_to_factory(builds) -> dict:
    """Сбрасывает визуальное оформление студии и стиль GIF до заводских значений, сохраняя бренд, персонажа и озвучку."""
    original = DESIGN_PATH.read_text(encoding="utf-8")
    ds = json.loads(original)
    next_ds = apply_preset_and_overrides(ds, {"presetId": "tactile-signature", "active_theme": "red"})
    next_ds["default_template"] = "tactile"
    next_ds["style_preset"] = "tactile-signature"
    next_ds["visual_style_preset"] = "risograph"
    next_ds["active_theme"] = "red"
    next_ds["lettering_defaults"] = {"font": "Caveat", "size_px": 58, "rot_deg": -4.5}
    next_ds.setdefault("arrow_defaults", {}).setdefault("colors", {})["yellow"] = "#FFE600"
    next_ds.setdefault("typography", {})["serif_italic"] = "Bitter"
    next_ds.setdefault("caption_style", {})["keyword_font"] = "Bitter"
    next_ds["cta"] = {"profile_mode": "link_input", "confetti": True}
    bs = next_ds.setdefault("background_style", {})
    bs["pattern_opacity"] = 0.1
    bs.pop("white_glow_color", None)
    bs.pop("outro_glow_color", None)
    prefs = next_ds.setdefault("animation_preferences", {})
    prefs.pop("direction", None)
    prefs.pop("image_direction", None)
    prefs.pop("visual_wishes", None)
    prefs.update({
        "backgrounds": ["paper", "dark", "red"],
        "transition": "animated",
        "arrows": True,
        "stamps": True,
        "icons": True,
        "clicks": True,
        "show_header": True,
        "show_brand": True,
        "style": "illustration",
        "media_mode": "gif",
        "style_mix": "mix",
        "allowed": ["character", "text", "diagrams", "icons", "charts", "objects", "arrows", "interfaces", "photo"],
    })
    save_defaults(next_ds, original, builds)
    return {
        "ok": True,
        "stylePreset": next_ds["style_preset"],
        "defaultTemplate": next_ds["default_template"],
        "activeTheme": next_ds["active_theme"],
    }


def save_wizard(payload: dict, builds) -> dict:
    """Атомарно сохраняет полную конфигурацию студии из мастера настройки."""
    if not isinstance(payload, dict):
        raise ValueError("Некорректные данные мастера")
    original = DESIGN_PATH.read_text(encoding="utf-8")
    ds = apply_preset_and_overrides(json.loads(original), payload)
    if isinstance(ds.get("cta"), dict):
        ds["cta"].pop("preview_platform", None)

    if isinstance(payload.get("brand"), dict):
        brand = dict(ds.get("brand", {}))
        if not brand.get("name"):
            raise ValueError("Укажите название студии")
        ds["brand"] = brand

    prod = normalize_production(ds.get("production"))
    if payload.get("gifCount") is not None or payload.get("gifPercent") is not None:
        prod["gif_count"] = parse_gif_count(payload)
    if payload.get("removeMusic"):
        prod["music"] = ""
        prod["music_name"] = ""
    elif payload.get("musicAudio"):
        track = store_studio_music_bytes(audio_bytes(payload["musicAudio"]), payload.get("musicName") or "music.wav")
        prod["music"] = track["music"]
        prod["music_name"] = track["name"]
        prod["music_tracks"] = upsert_music_track(prod["music_tracks"], track)
        if not prod.get("music_percent"):
            prod["music_percent"] = 22
    elif "selectedMusic" in payload:
        sel = str(payload.get("selectedMusic") or "").strip()
        if not sel or sel == "__none__":
            prod["music"] = ""
            prod["music_name"] = ""
        else:
            prod["music"], prod["music_name"] = resolve_music_selection(prod, track_id=sel)
            if not prod.get("music_percent"):
                prod["music_percent"] = 22
    if prod.get("music") and not prod.get("music_percent"):
        prod["music_percent"] = 22
    ds["production"] = prod

    # Персонаж / формат спикера по умолчанию
    char = dict(ds.get("character_defaults", {}))
    char_mode = payload.get("characterMode")
    if char_mode == "none":
        char["enabled"] = False
        ds["default_speaker_mode"] = "none"
    elif char_mode == "real_video":
        ds["default_speaker_mode"] = "real_video"
    elif char_mode == "new_skin":
        poses = payload.get("newSkinPoses")
        skin_name = payload.get("newSkinName") or "Персонаж"
        skin_key = import_skin(skin_name, poses)
        char["enabled"] = True
        char["skin"] = skin_key
        ds["default_speaker_mode"] = "character"
    elif "skinId" in payload:
        char["enabled"] = True
        skin_id = str(payload.get("skinId") or "").strip()
        if skin_id:
            skin_path({"character_defaults": {"skin": skin_id}})
            char["skin"] = skin_id
            char["use_placeholder"] = False
        else:
            char.pop("skin", None)
            char.pop("portrait", None)
            char["use_placeholder"] = False
        ds["default_speaker_mode"] = "character"
    ds["character_defaults"] = char
    if isinstance(payload.get("speakerCrop"), dict):
        sc = payload["speakerCrop"]
        ds["speaker_video_defaults"] = {
            "zoom": round(max(1.0, min(3.0, float(sc.get("zoom", 1.0) or 1.0))), 3),
            "pos_x": round(max(0.0, min(100.0, float(50.0 if sc.get("pos_x") is None else sc.get("pos_x")))), 2),
            "pos_y": round(max(0.0, min(100.0, float(22.0 if sc.get("pos_y") is None else sc.get("pos_y")))), 2),
        }

    # Голос и ключи
    voice_mode = payload.get("voiceMode")
    if voice_mode in ("lumean", "elevenlabs"):
        ds["voice_provider"] = voice_mode
        if voice_mode == "lumean":
            tpl = str(payload.get("voiceTemplate") or ds.get("voice_template") or "Константин").strip()
            if not 0 < len(tpl) <= 150:
                raise ValueError("Укажите шаблон голоса Lumean")
            ds["voice_template"] = tpl
        else:
            vid = str(payload.get("elevenlabsVoiceId") or ds.get("elevenlabs_voice_id") or "").strip()
            if vid:
                from elevenlabs_tts import VOICE_ID
                if not VOICE_ID.fullmatch(vid):
                    raise ValueError("Проверьте ID голоса ElevenLabs")
                ds["elevenlabs_voice_id"] = vid

    env_changes = {}
    if isinstance(payload.get("keys"), dict):
        for key in ("LUMEAN_API_KEY", "ELEVENLABS_API_KEY", "KIE_API_KEY", "TELEGRAM_BOT_TOKEN", "TELEGRAM_CHAT_ID"):
            raw_val = payload["keys"].get(key)
            if isinstance(raw_val, str) and raw_val.strip():
                env_changes[key] = raw_val.strip()
    if env_changes:
        save_keys(env_changes)
    if payload.get("gifMode") in ("manual", "kie"):
        save_gif_settings({"mode": payload["gifMode"]})
    if payload.get("completeOnboarding") is True:
        complete_onboarding()

    save_defaults(ds, original, builds)
    return {
        "ok": True,
        "stylePreset": ds.get("style_preset"),
        "defaultTemplate": ds.get("default_template", "tactile"),
        "defaultSpeakerMode": ds.get("default_speaker_mode", "character"),
        "activeSkin": ds.get("character_defaults", {}).get("skin", ""),
        "characterEnabled": ds.get("character_defaults", {}).get("enabled", True) is not False,
    }


def transliterate_slug(title: str) -> str:
    latin = "".join(SLUG_ALPHABET.get(c, c) for c in str(title or "").lower())
    return re.sub(r"[^a-z0-9]+", "-", latin).strip("-")[:64].rstrip("-")


def _concat_or_convert_wav(
    main_raw: bytes,
    ig_raw: bytes | None,
    dest: Path,
    *,
    ig_dest: Path | None = None,
) -> float | None:
    from platform_cta import get_wav_duration

    with tempfile.TemporaryDirectory(dir=dest.parent) as tmp:
        tmp_dir = Path(tmp)
        main_src = tmp_dir / "main_upload"
        main_wav = tmp_dir / "main.wav"
        main_src.write_bytes(main_raw)
        convert_audio(main_src, main_wav, mono=False)
        if not ig_raw:
            main_wav.replace(dest)
            return None
        main_dur = get_wav_duration(main_wav)
        ig_src = tmp_dir / "ig_upload"
        ig_wav = tmp_dir / "ig.wav"
        out_wav = tmp_dir / "combined.wav"
        ig_src.write_bytes(ig_raw)
        convert_audio(ig_src, ig_wav, mono=False)
        if ig_dest is not None:
            ig_dest.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy2(ig_wav, ig_dest)
        res = subprocess.run(
            [
                "ffmpeg", "-nostdin", "-v", "error", "-y",
                "-i", str(main_wav), "-i", str(ig_wav),
                "-filter_complex", "[0:a][1:a]concat=n=2:v=0:a=1[out]",
                "-map", "[out]", "-ar", "44100", "-ac", "2", "-c:a", "pcm_s16le",
                str(out_wav),
            ],
            capture_output=True,
        )
        if res.returncode or not out_wav.is_file() or out_wav.stat().st_size < 100:
            raise ValueError("Не удалось склеить основную озвучку и Instagram CTA")
        out_wav.replace(dest)
        return main_dur


def wizard_intake(
    payload: dict,
    files: dict[str, bytes] | None = None,
    filenames: dict[str, str] | None = None,
) -> dict:
    """Создаёт новый выпуск из браузерного мастера и формирует готовый промпт для агента."""
    from video_assets import SPEAKER_VIDEO_LIMIT, ingest_speaker_videos_for_reel

    if not isinstance(payload, dict):
        raise ValueError("Некорректные данные нового ролика")
    title = str(payload.get("title") or "").strip()
    if not 0 < len(title) <= 160:
        raise ValueError("Укажите название ролика (до 160 символов)")

    raw_slug = str(payload.get("slug") or "").strip()
    slug = transliterate_slug(raw_slug or title)
    if not slug or slug in {"assets", "exports", "templates", "char", "library", "scripts"}:
        raise ValueError("Не удалось сформировать корректный slug из названия")

    voice_mode = payload.get("voiceMode")
    if voice_mode not in ("text", "audio", "video"):
        raise ValueError("Выберите формат выпуска: озвучка с персонажем или реальное видео")

    script = str(payload.get("script") or "").strip()
    if voice_mode == "text" and not script:
        raise ValueError("Вставьте текст озвучки")

    voice_provider = payload.get("voiceProvider") if voice_mode == "text" else None
    if voice_provider is not None and voice_provider not in VOICE_PROVIDERS:
        raise ValueError("Выберите сервис озвучки")

    raw_files = files or {}
    raw_names = filenames or {}

    def pick_audio(field: str) -> bytes | None:
        if field in raw_files:
            return validate_audio_bytes(raw_files[field])
        encoded = payload.get(field)
        return audio_bytes(encoded) if encoded else None

    def pick_video(field: str) -> tuple[bytes, str] | None:
        raw = raw_files.get(field)
        if raw is None:
            return None
        if not raw:
            raise ValueError("Загруженный видеофайл пуст")
        if len(raw) > SPEAKER_VIDEO_LIMIT:
            raise ValueError("Размер видео не должен превышать 500 МБ")
        fname = Path(str(raw_names.get(field) or f"{field}.mp4")).name
        ext = Path(fname).suffix.lower()
        if ext not in {".mp4", ".mov", ".m4v", ".webm", ".mkv", ".avi", ".ts"}:
            ext = ".mp4"
        return raw, ext

    main_raw = pick_audio("mainAudio") if voice_mode == "audio" else None
    if voice_mode == "audio" and not main_raw:
        raise ValueError("Загрузите основной аудиофайл озвучки")

    main_vid = pick_video("mainVideo") if voice_mode == "video" else None
    if voice_mode == "video" and not main_vid:
        raise ValueError("Загрузите основное видео со звуком речи")

    ig_raw = pick_audio("igCtaAudio") if voice_mode == "audio" else None
    other_raw = pick_audio("otherCtaAudio") if voice_mode == "audio" else None
    yt_raw = (pick_audio("ytCtaAudio") if voice_mode == "audio" else None) or other_raw
    tt_raw = (pick_audio("ttCtaAudio") if voice_mode == "audio" else None) or other_raw

    ig_vid = pick_video("igCtaVideo") if voice_mode == "video" else None
    other_vid = pick_video("otherCtaVideo") if voice_mode == "video" else None

    ig_only_mode = bool(payload.get("igOnly")) and voice_mode not in ("audio", "video")
    ig_cta_text = str(payload.get("igCtaText") or "").strip()
    other_cta_text = "" if ig_only_mode else str(payload.get("otherCtaText") or "").strip()
    ig_cta_target = str(payload.get("igCtaTarget") or "").strip()
    other_cta_target = "" if ig_only_mode else str(payload.get("otherCtaTarget") or "").strip()
    if len(ig_cta_text) > 2000 or len(other_cta_text) > 2000:
        raise ValueError("Текст озвучки призыва слишком длинный (максимум 2000 символов)")
    if len(ig_cta_target) > 120 or len(other_cta_target) > 120:
        raise ValueError("Адрес или слово для экрана призыва слишком длинные (максимум 120 символов)")

    if voice_mode == "text":
        for cta_text in (ig_cta_text, other_cta_text):
            if not cta_text or not script.endswith(cta_text):
                continue
            main_text = script.removesuffix(cta_text)
            if main_text and main_text[-1].isspace():
                script = main_text.rstrip()
                break

    desc_ig = str(payload.get("descInstagram") or "").strip()
    desc_other = str(payload.get("descOther") or "").strip()
    if len(desc_ig) > 5000 or len(desc_other) > 5000:
        raise ValueError("Описание слишком длинное (максимум 5000 символов)")

    studio_ds = json.loads(DESIGN_PATH.read_text(encoding="utf-8"))
    voice_error = voice_configuration_error(studio_ds, voice_provider) if voice_mode == "text" else ""
    if voice_provider is not None and voice_error:
        raise ValueError(voice_error)
    raw_preset = str(payload.get("stylePreset") or "").strip()
    explicit_preset = bool(raw_preset and raw_preset != STUDIO_PRESET_SENTINEL)
    preset = find_preset(raw_preset) if explicit_preset else None
    if explicit_preset and preset is None:
        raise ValueError(f"Пресет дизайна не найден: {raw_preset}")
    preset_id = raw_preset if explicit_preset else (
        STUDIO_PRESET_SENTINEL if raw_preset == STUDIO_PRESET_SENTINEL else str(studio_ds.get("style_preset") or "").strip()
    )
    fmt = payload.get("template") or (preset.get("template") if preset else None) or studio_ds.get("default_template", "tactile")
    if fmt not in ("tactile", "explainer"):
        raise ValueError("Выберите формат: tactile или explainer")

    default_gif_count = resolve_gif_count(studio_ds.get("production"), default=DEFAULT_GIF_COUNT)
    gif_count = parse_gif_count(payload, default=default_gif_count)

    studio_prod = normalize_production(studio_ds.get("production"))
    music_mode = str(payload.get("musicMode") or "").strip()
    music_track = str(payload.get("musicTrack") or "").strip()
    if music_mode == "none" or music_track == "__none__":
        chosen_music, chosen_music_name = "", ""
    elif music_track and music_track != "__default__":
        chosen_music, chosen_music_name = resolve_music_selection(studio_prod, track_id=music_track)
    else:
        chosen_music, chosen_music_name = studio_prod.get("music") or "", studio_prod.get("music_name") or ""

    gif_style = str(payload.get("gifStyle") or "").strip()
    gif_style_mode = str(payload.get("gifStyleMode") or "").strip()
    gif_direction = str(payload.get("gifDirection") or "").strip()[:400]
    raw_wishes = payload.get("wishes", payload.get("visualWishes", ""))
    if not isinstance(raw_wishes, str):
        raise ValueError("ТЗ к ролику должно быть текстом")
    raw_wishes = raw_wishes.replace("\r\n", "\n").replace("\r", "\n")
    reel_wishes = raw_wishes if raw_wishes.strip() else ""
    if gif_style_mode == "custom" and not gif_direction:
        raise ValueError("Опишите свой стиль GIF или выберите готовый пресет")
    if gif_style and gif_style != "__default__" and gif_style not in GIF_STYLES:
        raise ValueError("Неизвестный стиль GIF")

    skin_choice = str(payload.get("skinId") or "__default__").strip()
    no_char = (voice_mode == "video") or (skin_choice == "__none__")
    if not no_char and skin_choice not in ("__default__", ""):
        skin_path({"character_defaults": {"skin": skin_choice}})

    raw_bg_mode = str(payload.get("backgroundMode") or "").strip()
    bg_mode = raw_bg_mode or "preset"
    if raw_bg_mode and raw_bg_mode not in ("auto", "paper", "dark", "red"):
        raise ValueError("Выберите цвет фона ролика: авто, белый, чёрный или акцентный")

    link = ROOT_DIR / "reels" / slug
    if link.exists() or link.is_symlink():
        raise ValueError(f"Выпуск '{slug}' уже существует. Укажите другое название или slug.")

    cmd = [str(ROOT_DIR / "reel"), "new", slug, "--format", fmt]
    if no_char:
        cmd.append("--no-char")
    proc = subprocess.run(cmd, cwd=ROOT_DIR, capture_output=True, text=True)
    if proc.returncode:
        raise ValueError(proc.stderr.strip() or proc.stdout.strip() or "Не удалось создать ролик")

    build = (ROOT_DIR / "reels" / slug).resolve()
    assets_dir = build.parent
    release_dir = assets_dir.parent

    # Применяем персональный стиль выпуска поверх release-style.json
    release_style = copy.deepcopy(studio_ds)
    if explicit_preset and preset is not None:
        release_style = apply_preset_and_overrides(release_style, {"presetId": raw_preset})
    if voice_provider is not None:
        release_style["voice_provider"] = voice_provider
        release_style["voice_provider_override"] = True
    release_style["default_template"] = fmt
    music_pct = studio_prod.get("music_percent", 22)
    if chosen_music and music_pct == 0:
        music_pct = 22
    release_style["production"] = {
        "gif_count": gif_count,
        "music_percent": music_pct,
        "music": chosen_music,
        "music_name": chosen_music_name,
    }

    app_prefs = preferences(release_style)
    if gif_style_mode == "custom" or (not gif_style and gif_direction):
        app_prefs["direction"] = gif_direction
        if gif_style in GIF_STYLES:
            app_prefs["style"] = gif_style
    elif gif_style in GIF_STYLES:
        app_prefs["style"] = gif_style
        app_prefs.pop("direction", None)
        if app_prefs.get("media_mode") == "image":
            app_prefs.pop("image_direction", None)
    app_prefs.pop("visual_wishes", None)
    if bg_mode == "preset":
        release_style["animation_preferences"] = validate_preferences(app_prefs)
    elif bg_mode == "auto":
        if len(app_prefs["backgrounds"]) < 2:
            single_studio_bg = app_prefs["backgrounds"][0] if app_prefs["backgrounds"] else ""
            app_prefs["backgrounds"] = ["paper", "dark", "red"]
            cta_cfg = dict(release_style.get("cta") or {})
            if single_studio_bg and cta_cfg.get("bg") == single_studio_bg:
                cta_cfg.pop("bg", None)
                release_style["cta"] = cta_cfg
        release_style["animation_preferences"] = validate_preferences(app_prefs)
    else:
        app_prefs["backgrounds"] = [bg_mode]
        release_style["animation_preferences"] = validate_preferences(app_prefs)
        cta_cfg = dict(release_style.get("cta") or {})
        cta_cfg["bg"] = bg_mode
        release_style["cta"] = cta_cfg

    char_cfg = dict(release_style.get("character_defaults", {}))
    if no_char:
        char_cfg["enabled"] = False
        char_cfg.pop("skin", None)
    elif skin_choice == "__default__":
        char_cfg["enabled"] = char_cfg.get("enabled", True) is not False
    else:
        char_cfg["enabled"] = True
        char_cfg["skin"] = skin_choice
    release_style["character_defaults"] = char_cfg

    atomic_write(build / "release-style.json", json.dumps(release_style, ensure_ascii=False, indent=2) + "\n")
    token_file = build / "src" / ("theme_tokens.ts" if fmt == "explainer" else "theme_tokens.js")
    atomic_write(token_file, serialize_tokens(release_style, fmt))

    if script:
        if voice_mode == "text":
            if ig_cta_text and script.endswith(ig_cta_text):
                prefix = script[:-len(ig_cta_text)]
                if prefix and prefix[-1].isspace() and prefix.strip():
                    script = prefix.rstrip()
            atomic_write(build / "voice-main.txt", script + "\n")
            atomic_write(assets_dir / "voice-main.txt", script + "\n")
        full_script = script
        if ig_cta_text and (voice_mode == "text" or ig_cta_text not in script):
            full_script = f"{script}\n\n{ig_cta_text}"
        atomic_write(build / "script.txt", full_script + "\n")
        atomic_write(assets_dir / "script.txt", full_script + "\n")
    if ig_cta_text:
        atomic_write(build / "voice-cta-instagram.txt", ig_cta_text + "\n")
        atomic_write(assets_dir / "voice-cta-instagram.txt", ig_cta_text + "\n")
    if other_cta_text:
        atomic_write(build / "voice-cta-other.txt", other_cta_text + "\n")
        atomic_write(assets_dir / "voice-cta-other.txt", other_cta_text + "\n")

    skin_label = "реальное видео спикера" if voice_mode == "video" else "без персонажа"
    if not no_char:
        skin_id_effective = char_cfg.get("skin")
        if skin_id_effective:
            try:
                skin_json = json.loads((ROOT_DIR / "char" / "skins" / skin_id_effective / "skin.json").read_text(encoding="utf-8"))
                skin_label = skin_json.get("name") or skin_id_effective[:8]
            except Exception:
                skin_label = skin_id_effective[:8]
        else:
            skin_label = "базовый персонаж студии"

    ig_start_sec = None
    sv_res = None
    if main_vid is not None:
        raw_crop = payload.get("speakerCrop") if isinstance(payload.get("speakerCrop"), dict) else {}
        def_crop = studio_ds.get("speaker_video_defaults") if isinstance(studio_ds.get("speaker_video_defaults"), dict) else {}
        crop_zoom = float(raw_crop.get("zoom", def_crop.get("zoom", 1.0)) or 1.0)
        crop_x = float(raw_crop.get("pos_x", def_crop.get("pos_x", 50.0)) if raw_crop.get("pos_x") is not None else def_crop.get("pos_x", 50.0))
        crop_y = float(raw_crop.get("pos_y", def_crop.get("pos_y", 22.0)) if raw_crop.get("pos_y") is not None else def_crop.get("pos_y", 22.0))
        try:
            with tempfile.TemporaryDirectory(dir=release_dir) as vtmp:
                vtmp_dir = Path(vtmp)
                m_bytes, m_ext = main_vid
                m_file = vtmp_dir / f"main{m_ext}"
                m_file.write_bytes(m_bytes)
                ig_file = None
                if ig_vid is not None:
                    ib, ie = ig_vid
                    ig_file = vtmp_dir / f"ig_cta{ie}"
                    ig_file.write_bytes(ib)
                other_file = None
                if other_vid is not None:
                    ob, oe = other_vid
                    other_file = vtmp_dir / f"other_cta{oe}"
                    other_file.write_bytes(ob)
                sv_res = ingest_speaker_videos_for_reel(
                    build,
                    assets_dir,
                    m_file,
                    ig_path=ig_file,
                    other_path=other_file,
                    zoom=crop_zoom,
                    pos_x=crop_x,
                    pos_y=crop_y,
                )
                ig_start_sec = sv_res["ig_start_sec"]
        except Exception:
            link.unlink(missing_ok=True)
            shutil.rmtree(release_dir, ignore_errors=True)
            raise
    elif main_raw:
        voice_dest = build / "voice.wav"
        ig_cta_dest = build / "voice_cta_instagram.wav"
        ig_start_sec = _concat_or_convert_wav(main_raw, ig_raw, voice_dest, ig_dest=ig_cta_dest if ig_raw else None)
        shutil.copy2(voice_dest, assets_dir / "voice.wav")
        if ig_raw and ig_cta_dest.is_file():
            shutil.copy2(ig_cta_dest, assets_dir / "voice_cta_instagram.wav")
        if other_raw:
            with tempfile.TemporaryDirectory(dir=build) as tmp:
                src = Path(tmp) / "cta_other"
                src.write_bytes(other_raw)
                other_wav = build / "voice_cta_other.wav"
                convert_audio(src, other_wav, mono=False)
                shutil.copy2(other_wav, assets_dir / "voice_cta_other.wav")
        else:
            for plat, cta_raw in (("youtube", yt_raw), ("tiktok", tt_raw)):
                if cta_raw:
                    with tempfile.TemporaryDirectory(dir=build) as tmp:
                        src = Path(tmp) / f"cta_{plat}"
                        src.write_bytes(cta_raw)
                        out_wav = build / f"voice_cta_{plat}.wav"
                        convert_audio(src, out_wav, mono=False)
                        shutil.copy2(out_wav, assets_dir / f"voice_cta_{plat}.wav")

    meta_file = release_dir / "meta.json"
    meta = json.loads(meta_file.read_text(encoding="utf-8")) if meta_file.is_file() else {}
    descriptions = dict(meta.get("descriptions") or {})
    if desc_ig:
        descriptions["instagram"] = desc_ig
    if desc_other:
        descriptions["youtube"] = desc_other
        descriptions["tiktok"] = desc_other
        descriptions["extra"] = desc_other
    if descriptions:
        meta["descriptions"] = descriptions
    cta_meta = dict(meta.get("cta") or {})
    if ig_cta_target:
        cta_meta["instagram"] = ig_cta_target
    if other_cta_target:
        cta_meta["other"] = other_cta_target
        cta_meta["youtube"] = other_cta_target
        cta_meta["tiktok"] = other_cta_target
    if cta_meta:
        meta["cta"] = cta_meta
    cta_voice_meta = dict(meta.get("cta_voice") or {})
    if ig_cta_text:
        cta_voice_meta["instagram"] = ig_cta_text
    if other_cta_text:
        cta_voice_meta["other"] = other_cta_text
        cta_voice_meta["youtube"] = other_cta_text
        cta_voice_meta["tiktok"] = other_cta_text
    if cta_voice_meta:
        meta["cta_voice"] = cta_voice_meta
    if ig_only_mode:
        meta["cta_mode"] = "instagram_only"
    elif meta.get("cta_mode") == "instagram_only":
        meta.pop("cta_mode", None)
    if voice_mode in ("audio", "video"):
        cta_audio_meta = {
            "instagram": bool(sv_res["has_ig_cta"] if sv_res else ig_raw),
            "other": bool(sv_res["has_other_cta"] if sv_res else (other_raw or yt_raw or tt_raw)),
        }
        if ig_start_sec is not None:
            cta_audio_meta["instagram_start_sec"] = ig_start_sec
        meta["cta_audio"] = cta_audio_meta
    if sv_res is not None:
        meta["speaker_video"] = sv_res["speaker_video"]
    effective_prefs = release_style["animation_preferences"]
    meta_patch = {
        "title": title,
        "template": fmt,
        "style_preset": "" if raw_preset == STUDIO_PRESET_SENTINEL else (preset_id or release_style.get("style_preset", "")),
        "background_mode": bg_mode,
        "backgrounds": effective_prefs["backgrounds"],
        "gif_count": gif_count,
        "gif_style": effective_prefs.get("style", "illustration"),
        "music": chosen_music,
        "music_name": chosen_music_name,
        "skin": "" if no_char else (char_cfg.get("skin") or ""),
        "voice_mode": voice_mode,
    }
    if effective_prefs.get("direction"):
        meta_patch["gif_direction"] = effective_prefs["direction"]
    else:
        meta.pop("gif_direction", None)
    meta.pop("visual_wishes", None)
    if reel_wishes:
        meta_patch["wishes"] = reel_wishes
    else:
        meta.pop("wishes", None)
    meta.update(meta_patch)
    atomic_write(meta_file, json.dumps(meta, ensure_ascii=False, indent=2) + "\n")

    preset_label = (
        preset.get("name")
        if preset
        else (
            "текущий стиль студии"
            if (not preset_id or preset_id == STUDIO_PRESET_SENTINEL)
            else preset_id
        )
    )
    fmt_label = "2D этапы (explainer)" if fmt == "explainer" else "Стандартный 2D (tactile)"
    bg_labels = {
        "preset": "как в выбранном пресете",
        "auto": "авто (чередование фонов)",
        "paper": "только белый",
        "dark": "только чёрный",
        "red": "только акцентный",
    }
    bg_chip_labels = {
        "preset": "Фоны из пресета",
        "auto": "Авто · чередование фонов",
        "paper": "Только белый фон",
        "dark": "Только чёрный фон",
        "red": "Только акцентный фон",
    }
    bg_label = bg_labels.get(bg_mode, bg_labels["auto"])
    desc_note = " Описания для публикации уже сохранены в `meta.json`." if (desc_ig or desc_other) else ""
    gif_style_text = gif_style_label(effective_prefs)
    music_text = f"трек «{chosen_music_name}»" if chosen_music else "без музыки"
    params_line = (
        f"Параметры уже сохранены в папке выпуска: формат «{fmt_label}» (`{fmt}`), "
        f"стиль «{preset_label}», фон — {bg_label}, скин — {skin_label}, "
        f"количество GIF — {gif_count} шт., стиль GIF — {gif_style_text}, "
        f"фоновая музыка — {music_text}.{desc_note}"
    )
    wishes_line = (
        "\n\nУчти ТЗ клиента в плане сцен и при сборке ролика. Сверь таймкоды, фоны, надписи, GIF и остальные указания.\n"
        f"ТЗ клиента (поле `wishes` в `meta.json`):\n{reel_wishes}\n"
        if reel_wishes else ""
    )
    if voice_mode == "video":
        has_ig_v = bool(sv_res and sv_res["has_ig_cta"])
        has_other_v = bool(sv_res and sv_res["has_other_cta"])
        sv_info = sv_res["speaker_video"] if sv_res else {}
        if has_ig_v and has_other_v:
            cta_note = " и видео призывов к действию (Instagram и YouTube/TikTok)"
            draft_cmd = f"черновик для Instagram (`./reel render {slug} --platform instagram`)"
        elif has_ig_v:
            cta_note = " и видео призыва (только Instagram)"
            draft_cmd = f"ролик для Instagram (`./reel render {slug} --platform instagram`)"
        elif has_other_v:
            cta_note = " и видео призыва (только YouTube/TikTok)"
            draft_cmd = f"черновик для YouTube/TikTok (`./reel render {slug} --platform other`)"
        else:
            cta_note = ""
            draft_cmd = f"ролик (`./reel render {slug} --platform instagram`)"
        script_note = "Сценарий записан в script.txt." if script else "Текст речи автоматически расшифруется из видео в script.txt при запуске inspect/materials."
        crop_note = f"Кадрирование спикера уже настроено (zoom {sv_info.get('zoom', 1.0)}, pos_y {sv_info.get('pos_y', 22)}%)."
        prompt = (
            f"Продолжи выпуск `{slug}` («{title}») в режиме реального видео.\n"
            f"{params_line}{wishes_line}\n"
            f"Видео спикера{cta_note} загружено, звук уже извлечён в `voice.wav`. {crop_note} {script_note}\n"
            f"Выполни `./reel inspect {slug}` (для снятия таймингов слов), подготовь план сцен и GIF (`./reel materials {slug}`) и собери {draft_cmd}."
        )
        wf = workflow(slug, build, "voice")
    elif voice_mode == "audio":
        has_ig_audio = bool(ig_raw)
        has_other_audio = bool(other_raw or yt_raw or tt_raw)
        if has_ig_audio and has_other_audio:
            cta_note = " и призывы к действию (Instagram и YouTube/TikTok)"
            no_cta_note = ""
            draft_cmd = f"черновик для Instagram (`./reel render {slug} --platform instagram`)"
        elif has_ig_audio:
            cta_note = " и призыв к действию (только Instagram)"
            no_cta_note = " Загружен только CTA для Instagram — соберётся 1 версия."
            draft_cmd = f"ролик для Instagram (`./reel render {slug} --platform instagram`)"
        elif has_other_audio:
            cta_note = " и призыв к действию (только YouTube/TikTok)"
            no_cta_note = " Загружен только CTA для YouTube/TikTok — соберётся 1 версия для YouTube/TikTok и обложка 9:16."
            draft_cmd = f"черновик для YouTube/TikTok (`./reel render {slug} --platform other`)"
        else:
            cta_note = ""
            no_cta_note = " Отдельные озвучки CTA не загружены — соберётся 1 видео без фрагмента CTA и обложка 9:16."
            draft_cmd = f"ролик (`./reel render {slug} --platform instagram`)"
        cta_txt_parts = []
        if ig_cta_text:
            cta_txt_parts.append("Instagram CTA -> `voice-cta-instagram.txt`")
        if other_cta_text:
            cta_txt_parts.append("Остальные CTA -> `voice-cta-other.txt`")
        cta_txt_note = f" Тексты призывов сохранены ({', '.join(cta_txt_parts)})." if cta_txt_parts else ""
        script_note = "Сценарий записан в script.txt (сверь по факту речи)." if script else "Расшифруй речь из voice.wav в script.txt."
        prompt = (
            f"Продолжи выпуск `{slug}` («{title}»).\n"
            f"{params_line}{wishes_line}\n"
            f"Готовая озвучка{cta_note} уже импортирована в `voice.wav`.{no_cta_note}{cta_txt_note} {script_note}\n"
            f"Выполни `./reel inspect {slug}`, затем `./reel next {slug} --approve voice`, подготовь план сцен и GIF и собери {draft_cmd}."
        )
    else:
        pol = resolve_release_platforms(build, assets_dir, meta=meta)
        mode = pol["mode"]
        voice_review = ["основную озвучку `voice_main.wav`"]
        if ig_cta_text:
            voice_review.append("призыв для Instagram `voice_cta_instagram.wav`")
        if other_cta_text:
            voice_review.append("призыв для YouTube и TikTok `voice_cta_other.wav`")
        if mode == "both":
            mode_note = " Режим сборки: 2 версии (Instagram и YouTube/TikTok) + обложка 9:16."
        elif mode == "instagram_only":
            mode_note = " Режим сборки: только 1 версия для Instagram (без версии для YouTube/TikTok и без обложки)."
        elif mode == "other_only":
            mode_note = " Режим сборки: призыв только для YouTube/TikTok — соберётся 1 версия для YouTube/TikTok и обложка 9:16."
        else:
            mode_note = " Призыв к действию не указан — соберётся 1 видео без концовки CTA и обложка 9:16."
        prompt = (
            f"Сделай ролик `{slug}` («{title}»).\n"
            f"{params_line}{wishes_line}\n"
            f"Основной текст сохранён в `reels/{slug}/voice-main.txt`.{mode_note}\n"
            f"Если озвучка ещё не готова, выполни `./reel prep-voice {slug} && ./reel lint-voice {slug} && ./reel voice {slug}`. "
            f"Покажи отдельными файлами {', '.join(voice_review)}. "
            "Дождись явного утверждения всего комплекта, затем переходи к сценам."
        )

    if voice_mode not in ("video",):
        wf = workflow(slug, build)
    complete_onboarding()
    return {
        "ok": True,
        "slug": slug,
        "title": title,
        "template": fmt,
        "stylePreset": preset_id if explicit_preset else STUDIO_PRESET_SENTINEL,
        "stylePresetLabel": preset_label,
        "backgroundMode": bg_mode,
        "backgroundLabel": bg_chip_labels.get(bg_mode, bg_chip_labels["auto"]),
        "skinLabel": skin_label,
        "gifCount": gif_count,
        "gifStyle": effective_prefs.get("style", "illustration"),
        "gifStyleLabel": gif_style_text,
        "wishes": reel_wishes,
        "music": chosen_music,
        "musicName": chosen_music_name,
        "voiceMode": voice_mode,
        "voiceProvider": (voice_provider or studio_ds.get("voice_provider", "lumean")) if voice_mode == "text" else None,
        "canStartVoice": voice_mode == "text" and not voice_error,
        "canStartMaterials": voice_mode == "video",
        "speakerVideo": sv_res["speaker_video"] if sv_res else None,
        "step": wf.get("step"),
        "prompt": prompt,
    }
