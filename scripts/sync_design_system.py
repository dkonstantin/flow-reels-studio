#!/usr/bin/env python3
"""sync_design_system.py - Синхронизирует единый design-system.json в токены Tactile Kinetic и Explainer Rail."""

import json
import re
import os
import tempfile
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DESIGN_PATH = ROOT_DIR / "design-system.json"
TACTILE_OUT = ROOT_DIR / "assets" / "template" / "src" / "theme_tokens.js"
EXPLAINER_OUT = ROOT_DIR / "assets" / "templates" / "explainer-rail" / "src" / "theme_tokens.ts"


def convert_palettes_js(palettes: dict) -> dict:
    out = {}
    for key, p in palettes.items():
        out[key] = {
            "name": p["name"],
            "accent": p["accent"],
            "dark": p["dark"],
            "soft": p["soft"],
            "glow": p["glow"],
            "badgeGlow": p.get("badge_glow", p["glow"]),
        }
    return out


def atomic_write(path: Path, text: str) -> None:
    if path.is_file() and path.read_text(encoding="utf-8") == text:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    with tempfile.NamedTemporaryFile(mode="w", encoding="utf-8", dir=path.parent, delete=False) as tmp:
        try:
            tmp.write(text)
            tmp.flush()
            os.chmod(tmp.name, path.stat().st_mode & 0o777 if path.exists() else 0o644)
            os.replace(tmp.name, path)
        finally:
            Path(tmp.name).unlink(missing_ok=True)


def style_for_build(build: Path) -> dict:
    local = build / "release-style.json"
    path = local if local.is_file() else DESIGN_PATH
    return json.loads(path.read_text(encoding="utf-8"))


FONT_SPECS = {
    "Bebas Neue Cyrillic": ("Bebas", "Bebas", 400, "normal", "BebasCyrillic", "BebasCyrillic"),
    "Manrope": ("Grotesk", "Grotesk", 800, "normal", "ManropeLocal", "ManropeLocal"),
    "JetBrains Mono": ("Mono", "Mono", 700, "normal", "JetBrainsMonoLocal", "JetBrainsMonoLocal"),
    "Caveat": ("Hand", "Hand", 700, "normal", "CaveatHand", "CaveatHand"),
    "Bitter": ("Bitter", "BitterIt", 800, "italic", "BitterLocal", "BitterItalicLocal"),
    "Press Start 2P": ("PressStart2P", "PressStart2P", 400, "normal", "PressStart2PLocal", "PressStart2PLocal"),
    "Pangolin": ("Pangolin", "Pangolin", 400, "normal", "PangolinLocal", "PangolinLocal"),
}


def font_stylesheet(ds: dict, template: str) -> str:
    family = ds.get("typography", {}).get("sans")
    tactile = template == "tactile"
    rules = []
    if family in FONT_SPECS:
        t_face, _, weight, _, e_face, _ = FONT_SPECS[family]
        face = t_face if tactile else e_face
        selector = "body, #stage, .cap" if tactile else '[style*="font-family: Manrope"]'
        rules.append(f'{selector} {{ font-family: "{face}", sans-serif !important; font-weight: {weight}; }}')
    keyword = ds.get("caption_style", {}).get("keyword_font")
    if keyword in FONT_SPECS:
        _, t_kw, weight, kw_style, _, e_kw = FONT_SPECS[keyword]
        face = t_kw if tactile else e_kw
        selector = ".cap .w.k" if tactile else 'span[style*="white-space: nowrap"][style*="outline:"]'
        rules.append(f'{selector} {{ font-family: "{face}" !important; font-weight: {weight}; font-style: {kw_style}; }}')
    text_card = ".card:has(> .bebas-bold)" if tactile else 'div[style*="box-shadow:"]:has(> div[style*="text-stroke:"])'
    media_card = '.card:has(> img)' if tactile else 'div:has(> img[src*="/gifs/"])'
    badge = ".card-badge" if tactile else text_card + ' > div[style*="background:"]'
    badge_style = ds.get("card_defaults", {}).get("badge_style", "solid")
    card_rules = [
        ("media_fill", media_card, "background-color"),
        ("text_fill", text_card, "background-color"),
        ("text_ink", text_card, "color"),
    ]
    if badge_style in ("solid", "bordered"):
        card_rules.append(("badge_fill", badge, "background-color"))
    for key, selector, prop in card_rules:
        color = ds.get("card_defaults", {}).get(key)
        if isinstance(color, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", color):
            rules.append(f"{selector} {{ {prop}: {color} !important; }}")
    caption = ds.get("caption_style", {})
    pill = caption.get("keyword_style") == "highlight_pill"
    for mode in ("paper", "dark", "red"):
        colors = caption.get("scene_colors", {}).get(mode, {})
        group = f'[data-caption-bg="{mode}"]'
        word = group + (" .w:not(.k)" if tactile else " > span")
        key = group + (" .w.k" if tactile else " [data-caption-keyword]")
        card = (f".bg-{mode} ~ .layer {text_card}" if tactile else f'[data-text-card-bg="{mode}"] {text_card}')
        settings = [("ink", word, "color"), ("keyword", key, "color"),
                    ("card_fill", card, "background-color"), ("card_ink", card, "color")]
        if pill:
            settings.extend([("pill_text", key, "color"), ("pill_fill", key, "background-color"),
                             ("pill_border", key, "outline")])
        for field, selector, prop in settings:
            value = colors.get(field)
            if isinstance(value, str) and re.fullmatch(r"#[0-9a-fA-F]{6}", value):
                if prop == "outline":
                    value = f"2px solid {value}"
                rules.append(f"{selector} {{ {prop}: {value} !important; }}")
    return "\n".join(rules)


def serialize_tokens(ds: dict, template: str) -> str:
    active = ds.get("active_theme", "red")
    palettes = convert_palettes_js(ds["palettes"])
    if not isinstance(active, str) or (active not in palettes and not re.fullmatch(r"#[0-9a-fA-F]{6}", active)):
        raise ValueError("Выберите цвет акцента из палитры или укажите #RRGGBB")
    bg = ds["backgrounds"]

    # 1. Tactile Kinetic (HTML5)
    tactile_payload = {
        "version": ds.get("version", "2.0.0"),
        "activeTheme": active,
        "accentGradient": ds.get("accent_gradient", {}),
        "stylePreset": ds.get("style_preset", "risograph"),
        "visualStylePreset": ds.get("visual_style_preset", "risograph"),
        "defaultTemplate": ds.get("default_template", "tactile"),
        "defaultSpeakerMode": ds.get("default_speaker_mode", "character"),
        "previewCharacterUrl": ds.get("preview_character_url", ""),
        "previewSpeakerVideo": ds.get("preview_speaker_video", None),
        "speakerVideoDefaults": ds.get("speaker_video_defaults", {}),
        "brand": ds.get("brand", {}),
        "backgrounds": bg,
        "backgroundStyle": ds.get("background_style", {}),
        "captionStyle": ds.get("caption_style", {}),
        "characterDefaults": ds.get("character_defaults", {}),
        "palettes": palettes,
        "typography": ds.get("typography", {}),
        "safeZones": ds.get("safe_zones", {}),
        "cardDefaults": ds.get("card_defaults", {}),
        "bentoGrids": ds.get("bento_grids", {}),
        "letteringDefaults": ds.get("lettering_defaults", {}),
        "arrowDefaults": ds.get("arrow_defaults", {}),
        "animationPreferences": ds.get("animation_preferences", {}),
        "motionDynamics": ds.get("motion_dynamics", {}),
        "cta": ds.get("cta", {}),
    }
    css = font_stylesheet(ds, template)
    install_font = (f'if (typeof document !== "undefined") {{ const style = document.createElement("style"); '
                    f'style.textContent = {json.dumps(css)}; document.head.appendChild(style); }}\n') if css else ""
    tactile_code = (
        "// AUTO-GENERATED FROM design-system.json BY scripts/sync_design_system.py\n"
        "(function () {\n"
        f"  window.DESIGN_SYSTEM = {json.dumps(tactile_payload, ensure_ascii=False, indent=2)};\n"
        f"{install_font}"
        "})();\n"
    )
    if template == "tactile":
        return tactile_code

    # 2. Explainer Rail (Remotion TS)
    explainer_code = (
        "// AUTO-GENERATED FROM design-system.json BY scripts/sync_design_system.py\n"
        f"export const DESIGN_SYSTEM = {json.dumps(ds, ensure_ascii=False, indent=2)} as const;\n"
        f"{install_font}"
        "export const PALETTES = DESIGN_SYSTEM.palettes;\n"
        f"export const ACTIVE_THEME: keyof typeof PALETTES = {json.dumps(active if active in palettes else 'red')} as keyof typeof PALETTES;\n"
        f"export const CUSTOM_ACCENT_HEX = {json.dumps(active if active.startswith('#') else '')};\n"
    )
    return explainer_code


def sync_build(build: Path, template: str) -> None:
    name = "theme_tokens.js" if template == "tactile" else "theme_tokens.ts"
    atomic_write(build / "src" / name, serialize_tokens(style_for_build(build), template))


def sync() -> dict:
    ds = json.loads(DESIGN_PATH.read_text(encoding="utf-8"))
    atomic_write(TACTILE_OUT, serialize_tokens(ds, "tactile"))
    atomic_write(EXPLAINER_OUT, serialize_tokens(ds, "explainer"))
    print(f"[OK] Стиль из {DESIGN_PATH.name} применён к обоим шаблонам")
    return ds


if __name__ == "__main__":
    sync()
