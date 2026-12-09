#!/usr/bin/env python3
"""icon_library.py - Локальная библиотека иконок: 2350+ Lucide SVG + бренд-иконки нейросетей из ai_icon/."""

from __future__ import annotations

import argparse
import base64
import difflib
import io
import json
import re
from functools import lru_cache
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
LUCIDE_ICONS_DIR = ROOT_DIR / "node_modules" / "lucide-static" / "icons"
AI_ICONS_DIR = ROOT_DIR / "ai_icon"
AI_ICON_EXTS = {".webp", ".png", ".jpg", ".jpeg", ".icns", ".svg"}

AI_ICON_ALIASES = {
    "claude": ("claude",),
    "клод": ("claude",),
    "anthropic": ("claude",),
    "gpt": ("gpt", "chatgpt", "openai"),
    "chatgpt": ("gpt", "chatgpt", "openai"),
    "чатгпт": ("gpt", "chatgpt", "openai"),
    "openai": ("gpt", "openai", "chatgpt"),
    "гпт": ("gpt",),
    "deepseek": ("дипсик", "deepseek"),
    "дипсик": ("дипсик", "deepseek"),
    "qwen": ("qwen",),
    "квен": ("qwen",),
    "kimi": ("kimi-ai", "kimi"),
    "kimiai": ("kimi-ai", "kimi"),
    "kimi-ai": ("kimi-ai", "kimi"),
    "кими": ("kimi-ai", "kimi"),
    "moonshot": ("kimi-ai", "kimi"),
    "antigravity": ("antigraviti", "antigravity"),
    "antigraviti": ("antigraviti", "antigravity"),
    "антигравити": ("antigraviti", "antigravity"),
}

ICON_ALIASES = {
    "ai": "sparkles",
    "нейросеть": "sparkles",
    "ии": "bot",
    "бот": "bot",
    "robot": "bot",
    "робот": "bot",
    "видео": "clapperboard",
    "video": "clapperboard",
    "камера": "video",
    "голос": "mic",
    "микрофон": "mic",
    "звук": "volume-2",
    "аудио": "audio-lines",
    "волна": "audio-lines",
    "код": "terminal",
    "code": "terminal",
    "терминал": "terminal",
    "промпт": "terminal",
    "документ": "file-text",
    "текст": "file-text",
    "doc": "file-text",
    "файл": "file-check-2",
    "файлы": "files",
    "папка": "folder",
    "загрузка": "download",
    "скачать": "download",
    "отправить": "send",
    "передать": "send",
    "идея": "lightbulb",
    "идеи": "lightbulb",
    "анализ": "search-check",
    "поиск": "search",
    "лупа": "search",
    "время": "clock",
    "часы": "clock",
    "таймер": "timer",
    "быстро": "zap",
    "скорость": "zap",
    "молния": "zap",
    "ракета": "rocket",
    "чек": "check-circle-2",
    "галочка": "check-circle-2",
    "готово": "badge-check",
    "проверка": "shield-check",
    "защита": "shield-check",
    "график": "trending-up",
    "рост": "trending-up",
    "деньги": "wallet",
    "сетка": "layout-grid",
    "сетки": "layout-grid",
    "огонь": "flame",
    "блог": "smartphone",
    "телефон": "smartphone",
    "настройки": "sliders-horizontal",
    "ссылка": "link",
    "цель": "target",
}


def _norm_key(s: str) -> str:
    return re.sub(r"[^a-zа-яё0-9]+", "", str(s or "").strip().lower().replace("ё", "е"))


def list_ai_icons() -> list[Path]:
    if not AI_ICONS_DIR.is_dir():
        return []
    return sorted(
        (p for p in AI_ICONS_DIR.iterdir() if p.is_file() and p.suffix.lower() in AI_ICON_EXTS and not p.name.startswith(".")),
        key=lambda p: p.name.lower(),
    )


def resolve_ai_icon_path(name: str) -> Path | None:
    files = list_ai_icons()
    if not files:
        return None
    raw = str(name or "").strip()
    if raw.lower().startswith("ai_icon:"):
        raw = raw.split(":", 1)[1].strip()
    raw_low = raw.lower()
    raw_norm = _norm_key(raw)
    if not raw_norm:
        return None

    # 1. Точное совпадение с именем файла или stem
    for p in files:
        if p.name.lower() == raw_low or p.stem.lower() == raw_low or _norm_key(p.stem) == raw_norm:
            return p

    # 2. Алиасы нейросетей (gpt/chatgpt/openai, claude, deepseek/дипсик, qwen, kimi, antigravity...)
    candidates = AI_ICON_ALIASES.get(raw_low) or AI_ICON_ALIASES.get(raw_norm) or ()
    for cand in candidates:
        cand_norm = _norm_key(cand)
        for p in files:
            if p.stem.lower() == cand or _norm_key(p.stem) == cand_norm:
                return p

    # 3. Нечеткое вхождение для новых иконок в ai_icon/ (например "perplexity-logo.png" по "perplexity")
    for p in files:
        sn = _norm_key(p.stem)
        if len(raw_norm) >= 3 and (raw_norm in sn or sn in raw_norm):
            return p
    return None


@lru_cache(maxsize=64)
def load_ai_icon_html(path_str: str, max_px: int = 256) -> str | None:
    p = Path(path_str)
    if not p.is_file():
        return None
    if p.suffix.lower() == ".svg":
        svg = re.sub(r"<!--.*?-->", "", p.read_text(encoding="utf-8"), flags=re.S).strip()
        return " ".join(svg.split())
    try:
        from PIL import Image
        with Image.open(p) as im:
            rgba = im.convert("RGBA")
            if max(rgba.size) > max_px:
                rgba.thumbnail((max_px, max_px), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            rgba.save(buf, format="PNG", optimize=True)
            b64 = base64.b64encode(buf.getvalue()).decode("ascii")
            return f'<img src="data:image/png;base64,{b64}" alt="{p.stem}" style="width:100%;height:100%;object-fit:contain;display:block" />'
    except Exception:
        ext = p.suffix.lower().lstrip(".")
        mime = "image/webp" if ext == "webp" else "image/png"
        b64 = base64.b64encode(p.read_bytes()).decode("ascii")
        return f'<img src="data:{mime};base64,{b64}" alt="{p.stem}" style="width:100%;height:100%;object-fit:contain;display:block" />'


def list_all_icons() -> list[str]:
    if not LUCIDE_ICONS_DIR.is_dir():
        return []
    return sorted(p.stem for p in LUCIDE_ICONS_DIR.glob("*.svg"))


def resolve_icon_name(name: str) -> str | None:
    ai_p = resolve_ai_icon_path(name)
    if ai_p is not None:
        return f"ai_icon:{ai_p.name}"
    raw = str(name or "").strip().lower().replace("_", "-")
    if not raw or not LUCIDE_ICONS_DIR.is_dir():
        return None
    mapped = ICON_ALIASES.get(raw, raw)
    if (LUCIDE_ICONS_DIR / f"{mapped}.svg").is_file():
        return mapped
    if (LUCIDE_ICONS_DIR / f"{raw}.svg").is_file():
        return raw
    return None


def suggest_icons(query: str, limit: int = 8) -> list[str]:
    q = str(query or "").strip().lower().replace("_", "-")
    ai_files = list_ai_icons()
    all_names = list_all_icons()
    if not q:
        ai_hits = [f"ai_icon:{p.stem}" for p in ai_files]
        lucide_hits = [ICON_ALIASES.get(k, k) for k in ("ai", "code", "mic", "doc", "загрузка", "отправить", "идея", "анализ", "защита", "время", "быстро", "график") if (LUCIDE_ICONS_DIR / f"{ICON_ALIASES.get(k, k)}.svg").is_file()]
        return (ai_hits + lucide_hits)[:limit]
    hits = []
    ai_hit = resolve_ai_icon_path(q)
    if ai_hit is not None:
        hits.append(f"ai_icon:{ai_hit.name}")
    for p in ai_files:
        tag = f"ai_icon:{p.name}"
        if (q in p.stem.lower() or _norm_key(q) in _norm_key(p.stem)) and tag not in hits:
            hits.append(tag)
    if q in ICON_ALIASES and (LUCIDE_ICONS_DIR / f"{ICON_ALIASES[q]}.svg").is_file():
        hits.append(ICON_ALIASES[q])
    substr = [n for n in all_names if q in n and n not in hits]
    fuzzy = difflib.get_close_matches(q, all_names, n=limit, cutoff=0.45)
    for item in substr + fuzzy:
        if item not in hits:
            hits.append(item)
    return hits[:limit]


def load_icon_svg(name: str, stroke_width: float = 2.4) -> str | None:
    ai_p = resolve_ai_icon_path(name)
    if ai_p is not None:
        return load_ai_icon_html(str(ai_p))
    resolved = resolve_icon_name(name)
    if not resolved or resolved.startswith("ai_icon:"):
        return None
    svg = (LUCIDE_ICONS_DIR / f"{resolved}.svg").read_text(encoding="utf-8")
    svg = re.sub(r"<!--.*?-->", "", svg, flags=re.S).strip()

    def _rewrite_root(m: re.Match) -> str:
        attrs = m.group(1)
        attrs = re.sub(r'(?<![-\w])width="[^"]+"', 'width="100%"', attrs)
        attrs = re.sub(r'(?<![-\w])height="[^"]+"', 'height="100%"', attrs)
        attrs = re.sub(r'stroke-width="[^"]+"', f'stroke-width="{stroke_width}"', attrs)
        return f"<svg{attrs}>"

    svg = re.sub(r"^<svg([^>]*)>", _rewrite_root, svg, count=1, flags=re.S)
    return " ".join(svg.split())


def inject_card_icons(plan: dict) -> list[str]:
    """Проставляет готовый vector SVG или бренд-иконку из ai_icon/ в каждую плашку с полем icon или icons."""
    missing = []

    def _resolve_entry(val: str) -> tuple[str | None, str | None, bool]:
        ai_p = resolve_ai_icon_path(val)
        if ai_p is not None:
            html_str = load_ai_icon_html(str(ai_p))
            if html_str:
                return html_str, f"ai_icon:{ai_p.name}", ai_p.suffix.lower() != ".svg"
        svg = load_icon_svg(val)
        if svg:
            return svg, resolve_icon_name(val), False
        return None, None, False

    for sc in plan.get("screens", []):
        for card in sc.get("cards", []):
            icon_name = card.get("icon")
            if icon_name:
                html_str, resolved, is_brand = _resolve_entry(str(icon_name))
                if html_str:
                    card["icon_svg"] = html_str
                    card["icon_resolved"] = resolved
                    card["icon_is_brand"] = is_brand
                else:
                    missing.append(str(icon_name))

            icons_list = card.get("icons")
            if isinstance(icons_list, list) and icons_list:
                out_list = []
                for item in icons_list:
                    html_str, resolved, is_brand = _resolve_entry(str(item))
                    if html_str:
                        out_list.append({
                            "name": resolved or str(item),
                            "svg": html_str,
                            "is_brand": is_brand,
                        })
                    else:
                        missing.append(str(item))
                if out_list:
                    card["icons_svg"] = out_list
    return missing


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Search and inspect built-in Lucide icon library and ai_icon/")
    parser.add_argument("--search", default="", help="Search query (RU or EN)")
    args = parser.parse_args()
    ai_ic = list_ai_icons()
    all_ic = list_all_icons()
    print(f"Иконки нейросетей (ai_icon/): {', '.join(p.name for p in ai_ic) if ai_ic else 'нет'}")
    print(f"Локальная библиотека Lucide: {len(all_ic)} SVG иконок ({LUCIDE_ICONS_DIR})")
    if args.search:
        matches = suggest_icons(args.search, limit=20)
        print(f"По запросу '{args.search}': {', '.join(matches) if matches else 'ничего не найдено'}")
    else:
        print("Популярные алиасы (RU/EN):", json.dumps(dict(list(ICON_ALIASES.items())[:18]), ensure_ascii=False))
