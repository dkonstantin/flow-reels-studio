#!/usr/bin/env python3
"""notion_bridge.py - Маппинг записи из контент-плана клиента в Notion в проект ролика.

Создает структуру выпуска в exports/<год>/<месяц>/<дата>/<slug>/, сохраняет:
- meta.json (метаданные из Notion + формат + платформы + CTA)
- descriptions.md (описания под Instagram, YouTube, TikTok)
- assets/script.txt (чистый исходный текст озвучки)
- assets/tz.txt (режиссерское техзадание из Notion)
- assets/voice-script.txt (подготовленный черновик для озвучки по pronunciation_dict.json)
"""

from __future__ import annotations

import argparse
import html
import json
import re
import subprocess
import sys
from pathlib import Path

from export_paths import export_dir, ensure_release_layout
from platform_cta import (
    has_explicit_cta_phrase,
    infer_platform_cta_texts,
    strip_emojis,
    normalize_platform_description,
    build_youtube_title,
)

ROOT_DIR = Path(__file__).resolve().parent.parent
PRONUNCIATION_DICT = ROOT_DIR / "memory" / "pronunciation_dict.json"

TRANSLIT_MAP = {
    "а": "a", "б": "b", "в": "v", "г": "g", "д": "d", "е": "e", "ё": "yo",
    "ж": "zh", "з": "z", "и": "i", "й": "y", "к": "k", "л": "l", "м": "m",
    "н": "n", "о": "o", "п": "p", "р": "r", "с": "s", "т": "t", "у": "u",
    "ф": "f", "х": "kh", "ц": "ts", "ч": "ch", "ш": "sh", "щ": "shch",
    "ъ": "", "ы": "y", "ь": "", "э": "e", "ю": "yu", "я": "ya",
}


def slugify(text: str, max_len: int = 44) -> str:
    res = []
    for ch in text.lower():
        if ch in TRANSLIT_MAP:
            res.append(TRANSLIT_MAP[ch])
        elif "a" <= ch <= "z" or "0" <= ch <= "9":
            res.append(ch)
        else:
            res.append("-")
    slug = re.sub(r"-+", "-", "".join(res)).strip("-")
    if len(slug) > max_len:
        slug = slug[:max_len].rstrip("-")
    return slug or "reel-project"


def clean_notion_text(raw: str) -> str:
    if not raw:
        return ""
    text = re.sub(r"<br\s*/?>", "\n", raw, flags=re.IGNORECASE)
    text = re.sub(r"</p>\s*<p>", "\n\n", text, flags=re.IGNORECASE)
    text = re.sub(r"<[^>]+>", "", text)
    text = html.unescape(text)
    text = re.sub(r"\n{3,}", "\n\n", text)
    return text.strip()


def map_format(notion_format: str) -> str:
    fmt = (notion_format or "").strip().lower()
    if "этап" in fmt or "rail" in fmt or "explainer" in fmt:
        return "explainer"
    return "tactile"


def map_platforms(raw_nets) -> list[str]:
    if isinstance(raw_nets, str):
        try:
            raw_nets = json.loads(raw_nets)
        except Exception:
            raw_nets = [x.strip() for x in raw_nets.split(",") if x.strip()]
    if not isinstance(raw_nets, list) or not raw_nets:
        return ["instagram", "youtube", "tiktok"]
    mapping = {
        "reels": "instagram",
        "instagram": "instagram",
        "shorts": "youtube",
        "youtube": "youtube",
        "tiktok": "tiktok",
    }
    out = []
    for item in raw_nets:
        norm = mapping.get(str(item).strip().lower())
        if norm and norm not in out:
            out.append(norm)
    return out or ["instagram", "youtube", "tiktok"]


def apply_pronunciation_dict(text: str) -> str:
    """Подставляет известные ударения, ёфикации и транскрипции терминов из memory/pronunciation_dict.json."""
    if not PRONUNCIATION_DICT.is_file():
        return text
    try:
        data = json.loads(PRONUNCIATION_DICT.read_text(encoding="utf-8"))
    except Exception:
        return text

    out = text
    for group_key in ("abbreviations", "yo_fixes", "stress_overrides"):
        mapping = data.get(group_key, {})
        # Сортируем по убыванию длины ключа, чтобы более длинные токены заменялись первыми
        for src in sorted(mapping.keys(), key=len, reverse=True):
            dst = mapping[src]
            # Если ключ из латиницы/цифр или кириллицы, заменяем по границам слова (с учетом регистра для аббревиатур)
            flags = 0 if group_key == "abbreviations" and src.isupper() else re.IGNORECASE
            pattern = re.compile(rf"(?<![A-Za-zА-Яа-яЁё0-9]){re.escape(src)}(?![A-Za-zА-Яа-яЁё0-9])", flags)

            def _repl(m, replacement=dst, keep_case=(group_key != "abbreviations")):
                orig = m.group(0)
                if keep_case and orig[:1].isupper() and replacement[:1].islower():
                    return replacement[:1].upper() + replacement[1:]
                return replacement

            out = pattern.sub(_repl, out)

    # Категорический запрет плюсов '+' и ограничение пауз максимум 150мс
    out = out.replace("+", "")

    def _clamp_pause(m):
        raw = m.group(0)
        num_m = re.search(r"(\d+(?:\.\d+)?)\s*(ms|s)", raw, re.IGNORECASE)
        if not num_m:
            return "{{pause=150ms}}"
        val, unit = float(num_m.group(1)), num_m.group(2).lower()
        ms = int(round(val * 1000)) if unit == "s" else int(round(val))
        return "{{pause=150ms}}" if ms > 150 else raw

    out = re.sub(
        r"\{\{pause(?:=[^}]+)?\}\}|\{\{pause:[^}]+\}\}|\{\{pause-[^}]+\}\}",
        _clamp_pause,
        out,
        flags=re.IGNORECASE,
    )
    return out


def auto_prepare_voice_script(script_text: str) -> str:
    """Полная автоматическая подготовка текста сценария под стандарты Lumean Cartesia."""
    if not script_text:
        return ""

    # 1. Применяем словарь произношений (транскрипции брендов, терминов)
    out = apply_pronunciation_dict(script_text)

    # 2. Удаление визуальных скобок и ремарок
    out = re.sub(r"\([^)]*\)|\*+[^*]+\*+|\[(?!pause)[^\]]+\]", " ", out)

    # 3. Раскрытие чисел и валют словами
    try:
        from num2words import num2words
        has_num2words = True
    except Exception:
        has_num2words = False

    if has_num2words:
        # Рубли: 500 ₽, 5 рублей, 1000 руб
        def _repl_rub(m):
            n_str = m.group(1).replace(" ", "")
            try:
                n = int(n_str)
                words = num2words(n, lang="ru")
                last_two = n % 100
                last_one = n % 10
                if 11 <= last_two <= 19:
                    unit = "рублей"
                elif last_one == 1:
                    unit = "рубль"
                elif 2 <= last_one <= 4:
                    unit = "рубля"
                else:
                    unit = "рублей"
                return f"{words} {unit}"
            except Exception:
                return m.group(0)

        out = re.sub(r"\b(\d[\d\s]*)\s*(?:₽|(?:руб(?:л(?:я|ей)?)?\b))", _repl_rub, out)

        # Доллары: $20, 20 $, 20 долларов, 500 $
        def _repl_usd(m):
            n_str = (m.group(1) or m.group(2) or m.group(3) or "").replace(" ", "")
            try:
                n = int(n_str)
                words = num2words(n, lang="ru")
                last_two = n % 100
                last_one = n % 10
                if 11 <= last_two <= 19:
                    unit = "долларов"
                elif last_one == 1:
                    unit = "доллар"
                elif 2 <= last_one <= 4:
                    unit = "доллара"
                else:
                    unit = "долларов"
                return f"{words} {unit}"
            except Exception:
                return m.group(0)

        out = re.sub(
            r"\$\s*(\d[\d\s]*)\b|\b(\d[\d\s]*)\s*\$|\b(\d[\d\s]*)\s*(?:долл(?:ар(?:а|ов)?)?\b)",
            _repl_usd,
            out,
        )

        # Проценты: 40% -> сорок процентов
        def _repl_pct(m):
            n_str = m.group(1).replace(" ", "")
            try:
                n = int(n_str)
                words = num2words(n, lang="ru")
                last_two = n % 100
                last_one = n % 10
                if 11 <= last_two <= 19:
                    unit = "процентов"
                elif last_one == 1:
                    unit = "процент"
                elif 2 <= last_one <= 4:
                    unit = "процента"
                else:
                    unit = "процентов"
                return f"{words} {unit}"
            except Exception:
                return m.group(0)

        out = re.sub(r"\b(\d+)\s*%", _repl_pct, out)

        # Ускорение: "в 10x раз", "10x", "в 10х" -> "в десять раз"
        out = re.sub(
            r"(?:\bв\s+)?\b(\d+)\s*[xх]\b(?:\s*раз\b)?",
            lambda m: f"в {num2words(int(m.group(1)), lang='ru')} раз",
            out,
            flags=re.IGNORECASE,
        )

        # 2D -> два д
        out = re.sub(r"\b2[dDдД]\b", "два д", out)

        # Обычные числа (до 100 000)
        def _repl_nums(m):
            raw = m.group(0)
            try:
                n = int(raw)
                if n < 100000:
                    return num2words(n, lang="ru")
            except Exception:
                pass
            return raw

        out = re.sub(r"\b\d+\b", _repl_nums, out)

    # 4. Ёфикация критических слов
    try:
        from voice_linter import CRITICAL_YO_WORDS
        for plain, yo in CRITICAL_YO_WORDS.items():
            if plain == "все":
                out = re.sub(
                    r"\bвсе\s+(?=это|готово|просто|начинается|работает|считаем|будет)\b",
                    "всё ",
                    out,
                    flags=re.IGNORECASE,
                )
            else:
                out = re.sub(rf"\b{re.escape(plain)}\b", yo, out, flags=re.IGNORECASE)
    except Exception:
        pass

    # 5. Очистка от знаков '+' и сжатие пауз
    out = out.replace("+", "")
    return out


def init_from_notion_record(record: dict, *, slug: str | None = None, no_char: bool = False) -> dict:
    props = record.get("properties", record)
    title = clean_notion_text(props.get("Название", "")) or "Без названия"
    target_slug = slug or slugify(title)
    fmt = map_format(props.get("Формат", ""))
    platforms = map_platforms(props.get("Соц сети"))
    date_start = props.get("date:Дата:start") or props.get("Дата") or None
    if isinstance(date_start, dict):
        date_start = date_start.get("start")

    script_text = strip_emojis(clean_notion_text(props.get("Текст озвучки", "")))
    tz_text = strip_emojis(clean_notion_text(props.get("Тех. задание", "")))
    common_description = strip_emojis(clean_notion_text(props.get("Общее описание", "")))
    raw_reels = clean_notion_text(props.get("Описание Reels", ""))
    desc_reels = normalize_platform_description(raw_reels or common_description, "instagram")
    raw_short_tt = clean_notion_text(props.get("Описание Shorts / TikTok", ""))
    short_description = raw_short_tt or common_description or desc_reels
    desc_yt = normalize_platform_description(short_description, "youtube")
    desc_tt = normalize_platform_description(short_description, "tiktok")
    yt_title = strip_emojis(clean_notion_text(props.get("Заголовок Shorts", "") or props.get("Заголовок YouTube", ""))) or build_youtube_title(title, desc_yt)
    cta_ig = strip_emojis(clean_notion_text(props.get("CTA", "")))
    cta_yt = strip_emojis(clean_notion_text(props.get("CTA YouTube", "")))
    cta_tt = strip_emojis(clean_notion_text(props.get("CTA TikTok", "")))

    # Инициализируем директорию проекта через new_reel.sh (если еще не инициализирована)
    new_reel_sh = ROOT_DIR / "scripts" / "new_reel.sh"
    rel_dir = export_dir(target_slug, date_str=date_start, create=True)
    build_dir = rel_dir / "assets" / "build"
    if not (build_dir / "package.json").exists():
        cmd = [str(new_reel_sh), target_slug, "--format", fmt]
        if date_start:
            cmd.extend(["--date", str(date_start)[:10]])
        if no_char:
            cmd.append("--no-char")
        subprocess.run(cmd, check=True)

    layout = ensure_release_layout(target_slug, date_str=date_start)
    assets_dir = layout["assets"]

    has_notion_cta = bool(cta_ig or cta_yt or cta_tt or has_explicit_cta_phrase(script_text))
    cta_voice = (
        infer_platform_cta_texts(
            script_text=script_text,
            cta_ig=cta_ig,
            lead_title=clean_notion_text(props.get("Заголовок лид-магнита", "")),
        )
        if has_notion_cta
        else {}
    )

    meta = {
        "slug": target_slug,
        "title": title,
        "notion_url": props.get("url") or record.get("url", ""),
        "notion_format": props.get("Формат", ""),
        "template": fmt,
        "platforms": platforms,
        "date": str(date_start)[:10] if date_start else None,
        "status": props.get("Статус", "Запланировано"),
        "cta": {
            "instagram": cta_ig,
            "other": cta_yt or cta_tt,
            "youtube": cta_yt,
            "tiktok": cta_tt,
        },
        "cta_voice": (
            {
                "reward": cta_voice["reward"],
                "bridge": cta_voice["bridge"],
                "has_bridge_question": cta_voice["has_bridge_question"],
                "other": cta_voice["other"],
                "youtube": cta_voice["youtube"],
                "tiktok": cta_voice["tiktok"],
            }
            if has_notion_cta
            else {}
        ),
        "lead_magnet": {
            "title": clean_notion_text(props.get("Заголовок лид-магнита", "")),
            "value": clean_notion_text(props.get("Лид-магнит", "")),
        },
        "descriptions": {
            "instagram": desc_reels,
            "youtube": desc_yt,
            "tiktok": desc_tt,
        },
        "titles": {
            "youtube": yt_title,
        },
    }
    if common_description:
        meta["descriptions"]["extra"] = common_description

    (layout["release"] / "meta.json").write_text(json.dumps(meta, ensure_ascii=False, indent=2), encoding="utf-8")

    # Универсальная концовка «Остальные» (Shorts / TikTok) для ./reel voice (только если CTA задан)
    cta_other_txt = str(cta_voice.get("other") or "").strip() if has_notion_cta else ""
    if cta_other_txt:
        fname = "voice-cta-other.txt"
        if not (assets_dir / fname).exists():
            (assets_dir / fname).write_text(cta_other_txt + "\n", encoding="utf-8")
        if not (layout["build"] / fname).exists():
            (layout["build"] / fname).write_text(cta_other_txt + "\n", encoding="utf-8")

    # Описания для удобного копирования и отправки в Telegram
    desc_md = (
        f"# Описания для публикации: {title}\n\n"
        f"## Instagram Reels\n\n{desc_reels}\n\n"
        f"## YouTube Shorts\n\n### Заголовок\n\n{yt_title}\n\n### Описание\n\n{desc_yt}\n\n"
        f"## TikTok\n\n{desc_tt}\n"
    )
    if common_description:
        desc_md += f"\n## Ещё\n\n{common_description}\n"
    (layout["release"] / "descriptions.md").write_text(desc_md, encoding="utf-8")

    if script_text:
        (assets_dir / "script.txt").write_text(script_text + "\n", encoding="utf-8")
        (layout["build"] / "script.txt").write_text(script_text + "\n", encoding="utf-8")
        voice_draft = auto_prepare_voice_script(script_text)
        if not (assets_dir / "voice-script.txt").exists():
            (assets_dir / "voice-script.txt").write_text(voice_draft + "\n", encoding="utf-8")
        if not (layout["build"] / "voice-script.txt").exists():
            (layout["build"] / "voice-script.txt").write_text(voice_draft + "\n", encoding="utf-8")

    if tz_text:
        (assets_dir / "tz.txt").write_text(tz_text + "\n", encoding="utf-8")

    # Синхронизируем script.json в build/ (описания и CTA для render и telegram)
    script_json_path = layout["build"] / "script.json"
    script_json = {}
    if script_json_path.is_file():
        try:
            script_json = json.loads(script_json_path.read_text(encoding="utf-8"))
        except Exception:
            script_json = {}
    script_json.update({
        "slug": target_slug,
        "title": title,
        "cta_word": cta_ig or (script_json.get("cta_word", "ГАЙД") if has_notion_cta else ""),
        "description": desc_reels,
        "descriptions": meta["descriptions"],
        "cta": {
            "instagram": {"word": cta_ig, "text": f"Напиши «{cta_ig}» в комментариях — отправлю материалы." if cta_ig else ""},
            "youtube": {"text": cta_yt},
            "tiktok": {"text": cta_tt},
        },
    })
    script_json_path.write_text(json.dumps(script_json, ensure_ascii=False, indent=2), encoding="utf-8")

    print(f"[OK] Инициализирован проект из Notion: {target_slug}")
    print(f"  Формат:      {fmt} (Notion: {props.get('Формат', '-')})")
    print(f"  Платформы:   {', '.join(platforms)}")
    print(f"  Выпуск:      {layout['release']}")
    print(f"  Ассеты:      {assets_dir}")
    return meta


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Initialize reel project from Notion JSON record")
    parser.add_argument("json_file", help="Path to JSON file with Notion page properties (or '-' for stdin)")
    parser.add_argument("--slug", default=None, help="Override project slug")
    parser.add_argument("--no-char", action="store_true", help="Disable character overlay")
    args = parser.parse_args()

    raw_json = sys.stdin.read() if args.json_file == "-" else Path(args.json_file).read_text(encoding="utf-8")
    rec = json.loads(raw_json)
    init_from_notion_record(rec, slug=args.slug, no_char=args.no_char)
