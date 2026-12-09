"""Conservative publication copy derived from local source materials."""
import json
import re

from platform_cta import build_youtube_title, normalize_platform_description, strip_emojis
from sync_design_system import atomic_write, style_for_build

PLATFORMS = ("instagram", "youtube", "tiktok")


def load(path):
    return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else {}


def metadata(slug, build, *, save=False):
    canonical = build.parent.parent / "meta.json"
    paths = (canonical, build.parent / "meta.json", build / "meta.json")
    path = next((p for p in paths if p.is_file()), canonical)
    meta = load(path)
    script = load(build / "script.json")
    sources = (build / "script.txt", build.parent / "script.txt",
               build / "voice-script.txt", build.parent / "voice-script.txt")
    text = next((p.read_text(encoding="utf-8").strip() for p in sources
                 if p.is_file() and p.stat().st_size), "")
    if not text:
        words = load(build / "words.json").get("words") or load(build.parent / "words.json").get("words", [])
        text = " ".join(word["w"] for word in words)
    lines = re.split(r"(?<=[.!?…])\s+|\n+", strip_emojis(text))
    lines = [line.strip(" #\t") for line in lines if line.strip(" #\t")]
    base = meta.get("title") or script.get("title") or (lines[0] if lines else slug.replace("-", " "))
    base = re.sub(r"\s*#shorts\b", "", strip_emojis(base), flags=re.I)[:92].strip().rstrip(".")
    hook = lines[0] if lines else ""
    description = script.get("description") or " ".join(lines[:3])
    if len(description) > 450:
        description = description[:450].rsplit(" ", 1)[0].rstrip(".,") + "…"
    titles = meta.setdefault("titles", {})
    descriptions = meta.setdefault("descriptions", {})
    brand = style_for_build(build).get("brand", {})
    for platform in PLATFORMS:
        if not titles.get(platform):
            titles[platform] = build_youtube_title(base, hook) if platform == "youtube" else base
        if not descriptions.get(platform) and description:
            descriptions[platform] = normalize_platform_description(description, platform, brand=brand)
    meta.setdefault("title", base)
    if save and description:
        atomic_write(path, json.dumps(meta, ensure_ascii=False, indent=2) + "\n")
    return meta
