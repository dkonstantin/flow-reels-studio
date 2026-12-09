#!/usr/bin/env python3
"""
scripts/voice_linter.py - Семантический аудит и линтинг дикторского текста перед отправкой в TTS (Lumean).

Проверяет текст на 6 критических дефектов синтеза:
1. [LATIN_TERM] Английские и иностранные термины без кириллической транскрипции.
2. [RAW_NUMBER] Сырые цифры, знаки валют и процентов без буквенного раскрытия в падеже.
3. [MISSING_YO] Пропущенная буква 'ё' в критических словах ('все' вместо 'всё', 'еще' вместо 'ещё').
4. [HOMOGRAPH] Омографы без явного ударения ('стоит', 'платите', 'большая').
5. [LONG_PHRASE] Слишком длинные предложения (>15 слов) без смысловых пауз {{pause=...}}.
6. [EMPTY_TAGS] Скобки и ремарки, которые TTS прочитает вслух ('(пауза)', '*шёпотом*').
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
PRONUNCIATION_DICT_PATH = ROOT_DIR / "memory" / "pronunciation_dict.json"

# Разрешенные SSML-теги и макросы пауз Lumean
ALLOWED_TAGS_RE = re.compile(
    r"<emotion\s+value=\"[^\"]+\"\s*/>"
    r"|<break\s+time=\"[^\"]+\"\s*/>"
    r"|<prosody\s+rate=\"[^\"]+\">|</prosody>"
    r"|\{\{pause(?:=[^}]+)?\}\}"
    r"|\{\{pause:[^}]+\}\}"
    r"|\{\{pause-[^}]+\}\}",
    re.IGNORECASE,
)

# Омографы и рискованные слова для контекстной проверки (знак '+' категорически запрещен!)
HOMOGRAPHS_RE = {
    "стоит": "цена vs находится",
    "платите": "настоящее время vs призыв",
    "большая": "часть vs крупная",
    "замок": "дворец vs дверной запор",
    "пропасть": "бездна vs исчезнуть",
    "вычитаете": "математика vs чтение текста",
    "мука": "страдание vs пшеничная",
    "орган": "биология vs музыкальный инструмент",
    "узнаете": "будущее время vs настоящее",
}

# Слова, в которых критически важна буква 'ё' (без неё TTS Cartesia читает искажённое 'е')
CRITICAL_YO_WORDS = {
    "все": "всё (если речь о предметах/событиях) или все (если о людях)",
    "еще": "ещё",
    "ее": "её",
    "мое": "моё",
    "твое": "твоё",
    "свое": "своё",
    "вперед": "вперёд",
    "берет": "берёт",
    "дает": "даёт",
    "идет": "идёт",
    "найдем": "найдём",
    "соберет": "соберёт",
    "пришлем": "пришлём",
    "придется": "придётся",
    "тяжелый": "тяжёлый",
    "тяжело": "тяжело́ / тяжел+о",
    "самолет": "самолёт",
    "счет": "счёт",
    "подсчет": "подсчёт",
    "расчет": "расчёт",
    "партнер": "партнёр",
    "партнеры": "партнёры",
    "четко": "чётко",
    "перейдет": "перейдёт",
    "уйдет": "уйдёт",
    "займет": "займёт",
    "начнет": "начнёт",
    "живет": "живёт",
    "приемка": "приёмка",
    "надежно": "надёжно",
}

# Регулярные выражения для поиска сырых цифр и валют
RAW_NUMBERS_RE = re.compile(
    r"(?:\b\d+(?:[.,]\d+)?\s*(?:₽|\$|€|руб|рубл|долл|евро|x|х|%|k|к|тыс|млн|млрд)\b)"
    r"|(?:\b\d+\s*[-—]\s*\d+\b)"
    r"|(?:\b\d+(?:[.,]\d+)?\b)"
)

# Подозрительные скобки, которые диктор прочтет вслух
SPOKEN_BRACKETS_RE = re.compile(r"\([^)]*\)|\*+[^*]+\*+|\[(?!шёпот|confident|pause)[^\]]+\]")


def load_pronunciation_dict() -> dict:
    if PRONUNCIATION_DICT_PATH.is_file():
        try:
            return json.loads(PRONUNCIATION_DICT_PATH.read_text(encoding="utf-8"))
        except Exception:
            return {}
    return {}


def parse_pause_ms(tag_str: str) -> int | None:
    """Извлекает длительность паузы в миллисекундах из {{pause=150ms}} или <break time="..."/>."""
    m = re.search(r"(\d+(?:\.\d+)?)\s*(ms|s)", tag_str, re.IGNORECASE)
    if not m:
        return None
    val, unit = float(m.group(1)), m.group(2).lower()
    if unit == "s":
        return int(round(val * 1000))
    return int(round(val))


def strip_allowed_tags(text: str) -> str:
    """Удаляет легитимные теги разметки, оставляя чистый произносимый текст."""
    return ALLOWED_TAGS_RE.sub(" ", text)


def lint_voice_script(text: str) -> dict:
    """
    Выполняет полный линтинг текста дикторской озвучки.
    Возвращает dict с результатами:
    {
        "valid": bool,
        "errors": list[dict],
        "warnings": list[dict],
        "suggestions": list[dict],
        "stats": dict
    }
    """
    p_dict = load_pronunciation_dict()
    abbrevs = p_dict.get("abbreviations", {})
    stress_overrides = p_dict.get("stress_overrides", {})
    yo_fixes = p_dict.get("yo_fixes", {})

    clean_text = strip_allowed_tags(text)
    lines = text.strip().splitlines()

    errors = []
    warnings = []
    suggestions = []

    # 1. Проверка на категорически запрещённый знак плюса '+' (ломает синтез Cartesia)
    for line_idx, line in enumerate(lines, 1):
        if "+" in line:
            plus_words = [w for w in line.split() if "+" in w]
            for pw in plus_words:
                errors.append({
                    "type": "FORBIDDEN_STRESS_PLUS",
                    "line": line_idx,
                    "text": pw,
                    "message": f"Запрещённый знак '+' в слове '{pw}'. Знаки плюса категорически запрещены — они ломают синтез Cartesia. Используйте обычные чистые слова русского языка без знаков плюса.",
                })

    # 2. Проверка пауз: длительность строго <= 150мс, отсутствие спама пауз
    pause_pattern = re.compile(
        r"\{\{pause(?:=[^}]+)?\}\}|\{\{pause:[^}]+\}\}|\{\{pause-[^}]+\}\}|<break\s+time=\"[^\"]+\"\s*/>",
        re.IGNORECASE,
    )
    all_pauses = []
    for line_idx, line in enumerate(lines, 1):
        for m in pause_pattern.finditer(line):
            tag_str = m.group(0)
            ms = parse_pause_ms(tag_str)
            all_pauses.append((line_idx, tag_str, ms))
            if ms is None:
                errors.append({
                    "type": "INVALID_PAUSE_DURATION",
                    "line": line_idx,
                    "text": tag_str,
                    "message": f"Пауза '{tag_str}' без явного указания длительности в миллисекундах. Укажите не более 150мс, например: '{{{{pause=150ms}}}}'.",
                })
            elif ms > 150:
                errors.append({
                    "type": "INVALID_PAUSE_DURATION",
                    "line": line_idx,
                    "text": tag_str,
                    "message": f"Пауза '{tag_str}' ({ms}мс) превышает лимит 150мс! Максимально допустимая длительность — 150мс (например: '{{{{pause=150ms}}}}' или '{{{{pause=100ms}}}}'). Паузы >150мс делают речь рваной.",
                })

    pause_count = len(all_pauses)
    words_total = len(clean_text.split())
    if pause_count > 2 or (pause_count > 1 and words_total < 50):
        warnings.append({
            "type": "EXCESSIVE_PAUSES",
            "line": 0,
            "text": f"{pause_count} пауз на {words_total} слов",
            "message": f"В тексте обнаружено {pause_count} пауз (слишком много). Речь будет рваной. Паузы должны быть редкими (не более 1–2 на ролик). Cartesia сама держит естественный ритм по знакам препинания.",
        })

    # 3. Проверка на скобочные ремарки, которые будут озвучены вслух
    for line_idx, line in enumerate(lines, 1):
        stripped_line = ALLOWED_TAGS_RE.sub(" ", line)
        for m in SPOKEN_BRACKETS_RE.finditer(stripped_line):
            bad_span = m.group(0)
            errors.append({
                "type": "SPOKEN_REMARK",
                "line": line_idx,
                "text": bad_span,
                "message": f"Скобки/звёздочки '{bad_span}' будут прочитаны диктором вслух! Удалите визуальную ремарку.",
            })

    # 4. Проверка на сырые цифры, валюты и проценты
    for line_idx, line in enumerate(lines, 1):
        stripped_line = ALLOWED_TAGS_RE.sub(" ", line)
        for m in RAW_NUMBERS_RE.finditer(stripped_line):
            raw_num = m.group(0)
            errors.append({
                "type": "RAW_NUMBER",
                "line": line_idx,
                "text": raw_num,
                "message": f"Сырое число/валюта '{raw_num}'. Раскройте словами в нужном падеже чистыми русскими буквами (например: 'пятисот рублей', 'пять долларов', 'в десять раз'). Без знаков плюса!",
            })

    # 5. Проверка на непереведенные английские и иностранные слова
    latin_word_re = re.compile(r"\b[A-Za-z0-9_.-]*[A-Za-z]+[A-Za-z0-9_.-]*\b")
    for line_idx, line in enumerate(lines, 1):
        stripped_line = ALLOWED_TAGS_RE.sub(" ", line)
        for m in latin_word_re.finditer(stripped_line):
            word = m.group(0)
            suggested = abbrevs.get(word) or abbrevs.get(word.upper()) or abbrevs.get(word.capitalize())
            msg = f"Английский термин '{word}'. Модель Cartesia исказит произношение!"
            if suggested:
                msg += f" Рекомендуемая транскрипция: '{suggested}'."
            else:
                msg += " Транскрибируйте чистыми русскими буквами без знака '+'."
            errors.append({
                "type": "LATIN_TERM",
                "line": line_idx,
                "text": word,
                "suggested": suggested,
                "message": msg,
            })

    # 6. Проверка на критические слова без 'ё'
    word_token_re = re.compile(r"[А-Яа-яЁё+\u0301́-]+")
    for line_idx, line in enumerate(lines, 1):
        stripped_line = ALLOWED_TAGS_RE.sub(" ", line)
        tokens = word_token_re.findall(stripped_line)
        for tok in tokens:
            norm = tok.lower().replace("+", "").replace("\u0301", "").replace("́", "")
            if norm in CRITICAL_YO_WORDS and "ё" not in tok.lower():
                repl = CRITICAL_YO_WORDS[norm]
                if norm == "все":
                    if re.search(r"\bвсе\s+(?:это|готово|просто|начинается|работает|считаем|будет)\b", stripped_line, re.IGNORECASE):
                        warnings.append({
                            "type": "MISSING_YO",
                            "line": line_idx,
                            "text": tok,
                            "message": f"Слово '{tok}' в контексте скорее всего означает 'всё' (Cartesia без точек читает 'е').",
                        })
                else:
                    warnings.append({
                        "type": "MISSING_YO",
                        "line": line_idx,
                        "text": tok,
                        "message": f"Слово '{tok}' пишется через 'ё' ({repl}). Добавьте точки.",
                    })

    # 7. Проверка омографов (информационное предупреждение о контексте, без знаков '+')
    for line_idx, line in enumerate(lines, 1):
        stripped_line = ALLOWED_TAGS_RE.sub(" ", line)
        tokens = word_token_re.findall(stripped_line)
        for tok in tokens:
            norm = tok.lower().replace("ё", "е")
            if norm in HOMOGRAPHS_RE:
                warnings.append({
                    "type": "HOMOGRAPH_CONTEXT",
                    "line": line_idx,
                    "text": tok,
                    "message": f"Омограф '{tok}' ({HOMOGRAPHS_RE[norm]}). Убедитесь, что смысл очевиден из контекста фразы. Знак '+' ставить категорически запрещено!",
                })

    # 8. Проверка ритма: длинные фразы без точек
    sentences = re.split(r"[.!?…]+", clean_text)
    for s_idx, s in enumerate(sentences):
        words = s.strip().split()
        if len(words) > 16:
            warnings.append({
                "type": "LONG_PHRASE",
                "line": 0,
                "text": " ".join(words[:6]) + " ... " + " ".join(words[-3:]),
                "message": f"Длинная фраза ({len(words)} слов). Диктор будет звучать монотонно без дыхания. Разбейте предложение точкой на два коротких.",
            })

    # Статистика текста
    plus_count = sum(line.count("+") for line in lines)
    has_pauses = pause_count > 0

    stats = {
        "chars": len(text),
        "words": words_total,
        "pause_count": pause_count,
        "plus_count": plus_count,
        "error_count": len(errors),
        "warning_count": len(warnings),
    }

    is_valid = len(errors) == 0

    return {
        "valid": is_valid,
        "errors": errors,
        "warnings": warnings,
        "suggestions": suggestions,
        "stats": stats,
    }


def format_lint_report(result: dict, title: str = "Voice Script Lint") -> str:
    lines = []
    lines.append(f"=== {title} ===")
    stats = result["stats"]
    lines.append(
        f"Символов: {stats['chars']} | Слов: {stats['words']} | "
        f"Пауз {{pause}}: {stats['pause_count']} (макс. 150мс) | "
        f"Знаков плюса (+): {stats['plus_count']} (запрещены)"
    )

    if result["errors"]:
        lines.append(f"\n[ОШИБКИ] Найдено {len(result['errors'])} блокирующих дефектов:")
        for err in result["errors"]:
            ln = f"Строка {err['line']}: " if err.get("line") else ""
            lines.append(f"  * {ln}[{err['type']}] {err['message']}")

    if result["warnings"]:
        lines.append(f"\n[ПРЕДУПРЕЖДЕНИЯ] Найдено {len(result['warnings'])} замечаний к естественности речи:")
        for w in result["warnings"]:
            ln = f"Строка {w['line']}: " if w.get("line") else ""
            lines.append(f"  * {ln}[{w['type']}] {w['message']}")

    if result["valid"] and not result["warnings"]:
        lines.append("\n[OK] Текст диктора полностью подготовлен и соответствует стандартам Lumean TTS.")
    elif result["valid"]:
        lines.append("\n[OK] Блокирующих ошибок нет. Проверьте предупреждения для идеальной дикции.")
    else:
        lines.append("\n[БЛОКИРОВКА] Текст содержит дефекты (знаки '+', паузы >150мс, латиницу или сырые числа). Синтез отклонен во избежание брака.")

    return "\n".join(lines)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Семантический линтер дикторского текста для Lumean TTS")
    parser.add_argument("input", help="Файл сценария (voice-script.txt), проект или текст")
    parser.add_argument("--strict", action="store_true", help="Считать предупреждения ошибками")
    args = parser.parse_args()

    inp = args.input
    text = ""
    is_path_candidate = ("\n" not in inp) and (len(inp) < 255)
    file_path = Path(inp) if is_path_candidate else None
    if file_path and file_path.is_file():
        text = file_path.read_text(encoding="utf-8")
        print(f"[INFO] Проверка дикторского файла: {file_path}")
    elif is_path_candidate:
        # Проверяем, может это slug ролика или директория
        candidates = [
            ROOT_DIR / "reels" / inp / "voice-script.txt",
            ROOT_DIR / "reels" / inp / "assets" / "voice-script.txt",
            Path(inp) / "voice-script.txt",
            Path(inp) / "assets" / "voice-script.txt",
        ]
        try:
            from export_paths import find_existing_export_dir
            exp_d = find_existing_export_dir(Path(inp).name)
            if exp_d:
                candidates.extend([
                    exp_d / "assets" / "voice-script.txt",
                    exp_d / "voice-script.txt",
                    exp_d / "assets" / "build" / "voice-script.txt",
                ])
        except Exception:
            pass

        found = next((c for c in candidates if c and c.is_file()), None)
        if not found and not inp.startswith("/") and len(inp.split()) == 1:
            # Ищем рекурсивно в exports
            found = next((p for p in (ROOT_DIR / "exports").rglob("voice-script.txt") if inp in str(p)), None)

        if found:
            text = found.read_text(encoding="utf-8")
            print(f"[INFO] Проверка дикторского файла: {found}")
        else:
            text = inp
    else:
        text = inp

    res = lint_voice_script(text)
    print(format_lint_report(res, title=f"Аудит дикторского текста"))
    if not res["valid"] or (args.strict and res["warnings"]):
        sys.exit(1)
    sys.exit(0)
