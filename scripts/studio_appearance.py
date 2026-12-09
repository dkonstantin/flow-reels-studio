"""Общие настройки фонов, эффектов и стиля GIF для тестовых и обычных выпусков."""

BACKGROUNDS = ("paper", "dark", "red")
EFFECTS = ("arrows", "stamps", "icons", "clicks")
GIF_STYLES = ("illustration", "neon", "minimal", "clay", "blueprint", "collage", "ui", "photo")
MEDIA_MODES = ("gif", "mixed", "image")
STYLE_MIX_MODES = ("mix", "strict")
GIF_ALLOWED_ITEMS = ("character", "text", "diagrams", "objects", "interfaces", "arrows", "charts", "icons", "photo")
DEFAULT_GIF_ALLOWED = ["character", "text", "diagrams", "objects", "interfaces", "arrows", "charts", "icons", "photo"]
OVERLAY_EFFECTS = {
    "arrow": "arrows", "connector": "arrows", "arrow_pointer": "arrows",
    "stamp": "stamps", "cursor_click": "clicks",
}


def preferences(ds):
    saved = ds.get("animation_preferences", {})
    raw_style = str(saved.get("style") or "illustration").strip()
    gif_style = raw_style if raw_style in GIF_STYLES else "illustration"
    raw_media_mode = str(saved.get("media_mode") or "gif").strip()
    media_mode = raw_media_mode if raw_media_mode in MEDIA_MODES else "gif"
    raw_style_mix = str(saved.get("style_mix") or "mix").strip()
    style_mix = raw_style_mix if raw_style_mix in STYLE_MIX_MODES else "mix"
    raw_allowed = saved.get("allowed")
    if isinstance(raw_allowed, list):
        gif_allowed = [item for item in GIF_ALLOWED_ITEMS if item in raw_allowed]
    else:
        gif_allowed = list(DEFAULT_GIF_ALLOWED)
    result = {
        "backgrounds": saved.get("backgrounds", list(BACKGROUNDS)),
        "transition": saved.get("transition", "animated"),
        **{effect: saved.get(effect, True) for effect in EFFECTS},
        "show_header": saved.get("show_header", True) is not False,
        "show_brand": saved.get("show_brand", True) is not False,
        "style": gif_style,
        "media_mode": media_mode,
        "style_mix": style_mix,
        "allowed": gif_allowed,
    }
    direction = str(saved.get("direction") or "").strip()[:400]
    if direction:
        result["direction"] = direction
    image_direction = str(saved.get("image_direction") or "").strip()[:400]
    if image_direction:
        result["image_direction"] = image_direction
    return result


def validate_preferences(values):
    if not isinstance(values, dict):
        raise ValueError("Укажите настройки оформления.")
    backgrounds = values.get("backgrounds")
    if not isinstance(backgrounds, list) or not backgrounds or any(bg not in BACKGROUNDS for bg in backgrounds):
        raise ValueError("Оставьте хотя бы один фон.")
    transition = values.get("transition")
    if transition not in ("animated", "cut"):
        raise ValueError("Выберите переход или склейку.")
    if any(type(values.get(effect)) is not bool for effect in EFFECTS):
        raise ValueError("Выберите, какие эффекты включены.")
    result = {
        "backgrounds": [bg for bg in BACKGROUNDS if bg in backgrounds],
        "transition": transition,
        **{effect: values[effect] for effect in EFFECTS},
    }
    for vis_flag in ("show_header", "show_brand"):
        raw_vis = values.get(vis_flag)
        if raw_vis is None:
            result[vis_flag] = True
        elif type(raw_vis) is not bool:
            raise ValueError("Укажите видимость шапки и бренда логическим значением.")
        else:
            result[vis_flag] = raw_vis
    if "style" in values and values.get("style") is not None:
        gif_style = str(values.get("style")).strip()
        if gif_style not in GIF_STYLES:
            raise ValueError("Неизвестный формат GIF.")
        result["style"] = gif_style
    if "media_mode" in values and values.get("media_mode") is not None:
        media_mode = str(values.get("media_mode")).strip()
        if media_mode not in MEDIA_MODES:
            raise ValueError("Неизвестный режим визуальных вставок.")
        result["media_mode"] = media_mode
    else:
        result["media_mode"] = "gif"
    if "style_mix" in values and values.get("style_mix") is not None:
        style_mix = str(values.get("style_mix")).strip()
        if style_mix not in STYLE_MIX_MODES:
            raise ValueError("Неизвестный режим разнообразия стилей GIF.")
        result["style_mix"] = style_mix
    else:
        result["style_mix"] = "mix"
    if "allowed" in values and values.get("allowed") is not None:
        raw_allowed = values.get("allowed")
        if not isinstance(raw_allowed, list):
            raise ValueError("Укажите разрешённые элементы GIF списком.")
        result["allowed"] = [item for item in GIF_ALLOWED_ITEMS if item in raw_allowed]
    if isinstance(values.get("direction"), str) and values["direction"].strip():
        result["direction"] = values["direction"].strip()[:400]
    if isinstance(values.get("image_direction"), str) and values["image_direction"].strip():
        result["image_direction"] = values["image_direction"].strip()[:400]
    return result


def allowed_background(bg, allowed):
    if bg == "alert":
        bg = "red"
    return bg if bg in allowed else ("dark" if "dark" in allowed else allowed[0])


def apply(plan, ds):
    prefs = preferences(ds)
    plan["background_transition"] = prefs["transition"]
    changed = []
    for screen in plan.get("screens", []):
        before = screen.get("bg", "paper")
        after = allowed_background(before, prefs["backgrounds"])
        if after != before and (before, after) != ("alert", "red"):
            screen["bg"] = after
            changed.append(screen)
        if "overlays" in screen:
            screen["overlays"] = [
                overlay for overlay in screen["overlays"]
                if not isinstance(overlay, dict)
                or prefs.get(OVERLAY_EFFECTS.get(overlay.get("type")), True)
            ]
        if not prefs["icons"]:
            for card in screen.get("cards", []):
                for field in ("icon", "icons", "icon_svg", "icons_svg", "icon_is_brand", "icon_resolved"):
                    card.pop(field, None)
    for caption in plan.get("captions", []):
        middle = (caption["f"] + caption["end"]) / 2
        screen = next((s for s in changed if s["start"] <= middle < s["end"]), None)
        if screen:
            caption.update(dark=screen["bg"] == "dark", red=screen["bg"] == "red")
    return plan
