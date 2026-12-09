#!/usr/bin/env python3
"""learn_memory.py - Система самообучения студии на правках пользователя.

Сохраняет:
- Правила верстки, GIF-промптов, таймингов и визуала в memory/lessons.json
- Новые ударения, ёфикации и транскрипции терминов в memory/pronunciation_dict.json
- Хронологию правок и решений в memory/corrections_log.md
"""

import argparse
from contextlib import contextmanager
import fcntl
import json
import sys
from datetime import datetime
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
MEMORY_DIR = ROOT_DIR / "memory"
LESSONS_PATH = MEMORY_DIR / "lessons.json"
DICT_PATH = MEMORY_DIR / "pronunciation_dict.json"
LOG_PATH = MEMORY_DIR / "corrections_log.md"
LOCK_PATH = MEMORY_DIR / ".memory.lock"


@contextmanager
def _memory_lock():
    MEMORY_DIR.mkdir(parents=True, exist_ok=True)
    with open(LOCK_PATH, "w", encoding="utf-8") as lf:
        fcntl.flock(lf.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(lf.fileno(), fcntl.LOCK_UN)


def load_json(path: Path, default: dict) -> dict:
    if path.is_file():
        return json.loads(path.read_text(encoding="utf-8"))
    return default


def add_lesson(category: str, rule: str, severity: str = "high", source: str = "user_feedback", check: str = "") -> dict:
    with _memory_lock():
        data = load_json(LESSONS_PATH, {"version": "1.0.0", "rules": []})
        rules = data.setdefault("rules", [])

        for r in rules:
            if r.get("rule", "").strip().lower() == rule.strip().lower():
                print(f"[INFO] Правило уже есть в базе ({r['id']}): {r['rule']}")
                return r

        next_num = len(rules) + 1
        new_id = f"L{next_num:03d}"
        today = datetime.now().strftime("%Y-%m-%d")
        entry = {
            "id": new_id,
            "category": category,
            "severity": severity,
            "rule": rule.strip(),
            "check": check.strip() or "manual_review",
            "source": source,
            "created_at": today,
        }
        rules.append(entry)
        LESSONS_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")

        # Лог в corrections_log.md
        log_entry = f"\n## {today} — {new_id} [{category} / {severity}]\n- **Урок:** {rule.strip()}\n- **Источник:** {source}\n"
        with open(LOG_PATH, "a", encoding="utf-8") as f:
            f.write(log_entry)

        print(f"[OK] Урок {new_id} добавлен в memory/lessons.json и corrections_log.md.")
        return entry


def add_pronunciation(word: str, spoken: str, kind: str = "stress_overrides") -> None:
    with _memory_lock():
        data = load_json(DICT_PATH, {"version": "1.0.0", "abbreviations": {}, "stress_overrides": {}, "yo_fixes": {}})
        if kind not in ("abbreviations", "stress_overrides", "yo_fixes"):
            kind = "stress_overrides"
        data.setdefault(kind, {})[word.strip()] = spoken.strip()
        DICT_PATH.write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")

        today = datetime.now().strftime("%Y-%m-%d")
        with open(LOG_PATH, "a", encoding="utf-8") as f:
            f.write(f"\n## {today} — Словарь произношения [{kind}]\n- `{word.strip()}` -> `{spoken.strip()}`\n")

        print(f"[OK] Добавлено в pronunciation_dict.json ({kind}): '{word}' -> '{spoken}'")


def list_memory() -> None:
    lessons = load_json(LESSONS_PATH, {"rules": []}).get("rules", [])
    print(f"\n=== АКТИВНЫЕ УРОКИ СТУДИИ ({len(lessons)}) ===")
    for r in lessons:
        print(f"  [{r['id']}] ({r['category']} / {r['severity']}): {r['rule']}")

    pdict = load_json(DICT_PATH, {})
    print("\n=== СЛОВАРЬ ПРОИЗНОШЕНИЙ ===")
    for k in ("abbreviations", "stress_overrides", "yo_fixes"):
        items = pdict.get(k, {})
        print(f"  {k}: {len(items)} записей")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Manage studio self-learning memory")
    parser.add_argument("--list", action="store_true", help="List learned rules and pronunciation dictionary")
    parser.add_argument("--category", default="layout", choices=["voice", "prompts_gif", "layout", "captions", "timing", "sfx", "cta", "notion"])
    parser.add_argument("--severity", default="high", choices=["critical", "high", "normal"])
    parser.add_argument("--rule", default="", help="Rule text to remember")
    parser.add_argument("--source", default="user_feedback", help="Context/slug of the feedback")
    parser.add_argument("--pronounce", nargs=2, metavar=("WORD", "SPOKEN"), help="Add pronunciation/stress fix")
    parser.add_argument("--kind", default="stress_overrides", choices=["abbreviations", "stress_overrides", "yo_fixes"])
    args = parser.parse_args()

    if args.list or (not args.rule and not args.pronounce):
        list_memory()
    if args.rule:
        add_lesson(args.category, args.rule, severity=args.severity, source=args.source)
    if args.pronounce:
        add_pronunciation(args.pronounce[0], args.pronounce[1], kind=args.kind)
