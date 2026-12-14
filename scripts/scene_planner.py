#!/usr/bin/env python3
"""scene_planner.py - Генератор каркаса и валидатор scene-plan.json (режиссер сцен).

Учитывает:
- words.json (точные таймкоды речи)
- design-system.json (цвета, шрифты, ритм, безопасные зоны)
- memory/lessons.json (правила из прошлых правок)
- library/gifs/index.json (переиспользование готовых GIF)
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
DESIGN_PATH = ROOT_DIR / "design-system.json"
LESSONS_PATH = ROOT_DIR / "memory" / "lessons.json"
GIFS_INDEX_PATH = ROOT_DIR / "library" / "gifs" / "index.json"

sys.path.insert(0, str(Path(__file__).resolve().parent))
from export_paths import resolve_assets_dir, resolve_build_dir
from index_gifs import copy_gif_to_project

STOPWORDS = {
    "что", "это", "как", "или", "для", "про", "при", "без", "под", "над", "если",
    "когда", "только", "чтобы", "чтоб", "тебе", "меня", "себе", "есть", "было",
    "будет", "просто", "здесь", "там", "где", "уже", "еще", "ещё", "всё", "все",
    "его", "неё", "нее", "они", "она", "оно", "мы", "вы", "он", "ты", "я", "но", "да",
}

# Короткие служебные слова, которые нельзя оставлять висячими на конце строки/блока или одними на строке
NO_HANG_WORDS = {
    "и", "а", "но", "да", "в", "во", "на", "с", "со", "к", "ко", "о", "об", "обо",
    "от", "ото", "до", "по", "за", "из", "изо", "под", "подо", "над", "при", "про",
    "без", "для", "у", "не", "ни", "же", "ли", "бы", "то", "или", "либо", "что",
    "как", "чем", "чтоб", "чтобы", "если", "хотя", "ведь",
}

HANGING_CARD_END_WORDS = NO_HANG_WORDS | {
    "которая", "который", "которое", "которые", "какой", "какая", "какие",
    "такой", "такая", "такие", "этот", "эта", "это", "эти",
}
HANGING_CARD_START_WORDS = {
    "и", "а", "но", "или", "которая", "который", "которое", "которые", "чтобы", "чтоб",
}
SCAFFOLD_OVERLAY_TEXTS = {"ПО ШАГАМ", "БЕЗ РУТИНЫ"}
SCAFFOLD_PROMPT_MARKERS = (
    "illustrate one concrete object or action from this line",
    "illustrate one symbolic object or geometric icon mechanism from this line",
    "isolate the key physical object that explains this scene",
    "animate one clean visual diagram or chart node flow explaining this line",
    "hold a stable portrait framing throughout, with one subtle change",
)
TEXT_CARRIER_PATTERN = re.compile(
    r"(текст|надпис|слов|цифр|числ|печат|штамп|экран|таблич|график|шкал|бейд|бирк|плакат|стикер|букв|кнопк|"
    r"text|word|number|digit|percent|stamp|badge|label|title|sign|chart|screen|card|banner|caption)",
    re.I,
)


def norm_text(text: str) -> str:
    tokens = re.findall(r"[a-zа-я0-9]+", text.lower().replace("ё", "е"))
    return " ".join(tokens)


def has_meaning_overlap(a: str, b: str) -> bool:
    na, nb = norm_text(a), norm_text(b)
    if not na or not nb:
        return False
    if na == nb:
        return True
    if len(na) >= 4 and len(nb) >= 4 and (na in nb or nb in na):
        return True
    wa = {w for w in na.split() if len(w) >= 4 and w not in STOPWORDS}
    wb = {w for w in nb.split() if len(w) >= 4 and w not in STOPWORDS}
    if not wa or not wb:
        return False
    shared = len(wa & wb)
    return shared > 0 and shared >= min(len(wa), len(wb))


def load_json_safe(path: Path, default):
    if path.is_file():
        try:
            return json.loads(path.read_text(encoding="utf-8"))
        except Exception:
            pass
    return default


def _clean_word_core(word: str) -> str:
    return re.sub(r"[^a-zа-яё0-9-]", "", word.lower().replace("*", ""))


def _is_no_hang_word(word: str) -> bool:
    """True для предлогов/союзов/частиц без финального знака препинания."""
    clean = word.replace("*", "").strip()
    if re.search(r"[.,!?;:—…]$", clean):
        return False
    return _clean_word_core(clean) in NO_HANG_WORDS


def _est_word_px(word: str, is_kw: bool = False) -> float:
    """Оценивает ширину слова в пикселях в шрифте Manrope 54px / Playfair Display Italic 70px."""
    clean = word.replace("*", "")
    scale = 68.0 if is_kw else 56.0
    units = 0.0
    for ch in clean:
        if ch in "iIl1.,!:;()'\"- ":
            units += 0.36
        elif ch in "жмшщюфыЖМШЩЮФЫДWMW":
            units += 0.80
        elif ch.isupper():
            units += 0.70
        else:
            units += 0.58
    pad = 22.0 if (is_kw and clean) else 0.0
    return units * scale + pad


def _est_line_px(toks: list[dict], start_idx: int, kw_idx: int) -> float:
    total = 0.0
    for k, tok in enumerate(toks):
        is_kw = ((start_idx + k) == kw_idx) or ("*" in tok.get("w", ""))
        total += _est_word_px(tok["w"], is_kw=is_kw)
        if k < len(toks) - 1:
            total += 27.0 if is_kw else 21.0
    return total


def _clean_block_text_len(toks: list[dict]) -> int:
    parts = [
        _clean_caption_word(t.get("w", "")).replace("*", "")
        for t in toks
    ]
    return len(" ".join(p for p in parts if p))


def _choose_keyword_idx(toks: list[dict]) -> int:
    """Выбирает индекс одного ударного знаменательного слова в блоке."""
    best_idx = -1
    best_len = 0
    for idx, x in enumerate(toks):
        clean = _clean_word_core(x["w"])
        if len(clean) > best_len and clean not in STOPWORDS and clean not in NO_HANG_WORDS:
            best_len = len(clean)
            best_idx = idx
    return best_idx if best_len >= 4 else -1


def _wrap_caption_lines(
    toks: list[dict], kw_idx: int, max_line_px: float = 800.0, max_lines: int = 2
) -> list[list[int]] | None:
    """Подбирает оптимальное разбиение токенов строго на 1-2 плотные строки (L048: запрет 3-4 строк)."""
    m = len(toks)
    if m == 0:
        return []

    def line_width(a: int, b: int) -> float:
        return _est_line_px(toks[a:b], a, kw_idx)

    # Быстрая проверка: если <= 2 слов, стараемся оставить 1 плотной строкой если влезает
    if m <= 2:
        if line_width(0, m) <= max_line_px and (m == 1 or not _is_no_hang_word(toks[0]["w"]) or m == 2):
            return [[0, m]]
        if m == 2 and line_width(0, 1) <= max_line_px and line_width(1, 2) <= max_line_px:
            return [[0, 1], [1, 2]]
        return None

    # Перебор разбиений строго на 2 строки (L048)
    candidates = []
    if m >= 2:
        for i1 in range(1, m):
            if line_width(0, i1) <= max_line_px and line_width(i1, m) <= max_line_px:
                candidates.append([[0, i1], [i1, m]])

    if not candidates:
        return None

    best_split = None
    best_cost = float("inf")
    for split in candidates:
        widths = [line_width(a, b) for a, b in split]
        avg_w = sum(widths) / len(widths)
        cost = 0.0
        for li, (a, b) in enumerate(split):
            cnt = b - a
            w_last = toks[b - 1]["w"]
            w_first = toks[a]["w"]
            is_last_line = li == len(split) - 1
            # Жестко наказываем одиночное короткое/служебное слово на строке (например "и" или "на")
            if cnt == 1:
                core_len = len(_clean_word_core(w_first))
                if _is_no_hang_word(w_first) or core_len <= 4:
                    cost += 6000.0
                elif not is_last_line:
                    cost += 420.0
                else:
                    cost += 750.0 if widths[li] < 420.0 else 340.0
            # Запрещаем висячий предлог/союз/частицу в конце не-последней строки
            if not is_last_line and _is_no_hang_word(w_last):
                cost += 4000.0
            # Наказываем сверхкороткие недозаполненные строки
            if widths[li] < 300.0:
                cost += (300.0 - widths[li]) * 1.8
            # Поощряем естественную границу на запятой/тире
            if not is_last_line and re.search(r"[,;:—]$", w_last):
                cost -= 75.0
            # Балансировка длин строк
            cost += ((widths[li] - avg_w) ** 2) * 0.0022
        # Небольшое предпочтение плотным 2-3 строкам без пустоты (средняя ширина >= 460px лучше слишком дробных)
        if avg_w < 380.0 and len(split) == 3:
            cost += 180.0
        if cost < best_cost:
            best_cost = cost
            best_split = split

    if best_split and line_width(0, m) <= max_line_px:
        for a, b in best_split:
            if b - a == 1 and len(_clean_word_core(toks[a]["w"]).replace("-", "")) <= 3:
                # Если фраза целиком помещается, короткое слово остаётся рядом с остальными.
                return [[0, m]]

    return best_split


def _split_sentence_segments(words: list[dict]) -> list[list[dict]]:
    """Делит поток слов на предложения / крупные речевые сегменты."""
    segments = []
    cur = []
    n = len(words)
    for i, tok in enumerate(words):
        cur.append(tok)
        is_last = i == n - 1
        has_end_punct = bool(re.search(r"[.!?…]$", tok["w"]))
        gap_next = (words[i + 1]["s"] - tok["e"]) if not is_last else 0.0
        # Разрываем на конце предложения или заметной дикторской паузе, не оставляя висячий предлог
        if is_last:
            segments.append(cur)
            cur = []
        elif (has_end_punct or gap_next >= 0.65) and not _is_no_hang_word(tok["w"]):
            segments.append(cur)
            cur = []
    if cur:
        segments.append(cur)
    return segments


def _partition_segment_dp(
    seg: list[dict], max_line_px: float = 800.0, max_block_chars: int = 0
) -> list[tuple[int, int, list[list[int]], int]]:
    """Делит один речевой сегмент на минимальное число плотных 1-2-строчных субтитровых блоков (L048)."""
    n = len(seg)
    total_dur = max(0.2, seg[-1]["e"] - seg[0]["s"])
    whole_kw = _choose_keyword_idx(seg)
    whole_wrap = _wrap_caption_lines(seg, whole_kw, max_line_px=max_line_px)
    whole_fits_chars = (
        max_block_chars <= 0 or n <= 1 or _clean_block_text_len(seg) <= max_block_chars
    )

    # Если вся фраза целиком умещается в 1 плотный блок до 2 строк (до ~3.2с и до 7 слов) — не дробим
    if whole_wrap is not None and whole_fits_chars and n <= 7 and total_dur <= 3.2:
        return [(0, n, whole_wrap, whole_kw)]

    dp = [float("inf")] * (n + 1)
    choice: list[tuple[int, list[list[int]], int] | None] = [None] * (n + 1)
    dp[0] = 0.0

    for a in range(n):
        if dp[a] == float("inf"):
            continue
        for b in range(a + 1, min(n + 1, a + 8)):
            sub = seg[a:b]
            dur = max(0.15, sub[-1]["e"] - sub[0]["s"])
            if b - a > 1 and dur > 3.6:
                break
            if b - a > 1 and max_block_chars > 0 and _clean_block_text_len(sub) > max_block_chars:
                break
            kw = _choose_keyword_idx(sub)
            wrap = _wrap_caption_lines(sub, kw, max_line_px=max_line_px)
            if wrap is None:
                continue

            cost = 320.0  # Базовая стоимость нового блока
            # Запрещаем висячий предлог/союз в конце не-финального блока
            if b < n and _is_no_hang_word(sub[-1]["w"]):
                cost += 6000.0
            # Штрафуем слишком маленькие/короткие блоки, если в сегменте еще много слов
            if n >= 4 and len(sub) < 3:
                cost += 2600.0 if len(sub) <= 1 else 1400.0
            if dur < 1.4 and n >= 4:
                cost += (1.4 - dur) * 1100.0
            elif dur > 3.4:
                cost += (dur - 3.4) * 450.0
            # Предпочитаем 2 строки вместо 1 при >= 4 слов
            if len(wrap) == 1 and len(sub) >= 4:
                cost += 600.0
            # Бонус за разрез по запятой / тире / паузе диктора
            if b < n:
                gap = seg[b]["s"] - sub[-1]["e"]
                if re.search(r"[,;:—]$", sub[-1]["w"]):
                    cost -= 280.0
                elif gap >= 0.18:
                    cost -= 160.0
                # Бонус за идеальную заполненность (4-6 слов на 2 строки)
                cost += abs(len(sub) - 5.0) * 20.0
            avg_chars = sum(len(x["w"]) for x in sub) / max(1, len(wrap))
            if avg_chars < 10:
                cost += 140.0

            cand = dp[a] + cost
            if cand < dp[b]:
                dp[b] = cand
                choice[b] = (a, wrap, kw)

    # Аварийный фоллбек, если какое-то длинное слово не влезло в max_line_px
    if choice[n] is None:
        chunks = []
        idx = 0
        fb_px = min(max_line_px + 40.0, 840.0)
        while idx < n:
            end_i = min(n, idx + 5)
            while end_i - idx > 1 and max_block_chars > 0 and _clean_block_text_len(seg[idx:end_i]) > max_block_chars:
                end_i -= 1
            sub = seg[idx:end_i]
            kw = _choose_keyword_idx(sub)
            wrap = _wrap_caption_lines(sub, kw, max_line_px=fb_px)
            if wrap is None:
                wrap = _wrap_caption_lines(sub, kw, max_line_px=fb_px, max_lines=3)
            if wrap is None:
                if len(sub) > 1:
                    mid = max(1, len(sub) // 2)
                    wrap = [[0, mid], [mid, len(sub)]]
                else:
                    wrap = [[0, 1]]
            chunks.append((idx, end_i, wrap, kw))
            idx = end_i
        return chunks

    res = []
    cur_idx = n
    while cur_idx > 0:
        prev_idx, wrap, kw = choice[cur_idx]
        res.append((prev_idx, cur_idx, wrap, kw))
        cur_idx = prev_idx
    res.reverse()
    return res


def _clean_caption_word(word: str) -> str:
    """Убирает конечные точки/многоточия у слова субтитров, не затрагивая числа вроде 2.5 или ?/!/,."""
    w = word or ""
    if w.startswith("*") and len(w) > 2:
        inner_end = w.rfind("*")
        if inner_end > 0:
            core = re.sub(r"(?:\.{1,3}|…)+$", "", w[1:inner_end])
            tail = re.sub(r"(?:\.{1,3}|…)+$", "", w[inner_end + 1:])
            return f"*{core}*{tail}"
    return re.sub(r"(?:\.{1,3}|…)+$", "", w)


def build_caption_groups(
    words: list[dict], fps: int = 30, max_line_px: float = 800.0, max_block_chars: int = 0
) -> list[dict]:
    """Разбивает слова с таймингами на плотные 2-3 строчные блоки без частых смен, точек и висячих предлогов."""
    if not words:
        return []

    segments = _split_sentence_segments(words)
    groups = []
    global_offset = 0
    total_words = len(words)

    for seg in segments:
        blocks = _partition_segment_dp(
            seg, max_line_px=max_line_px, max_block_chars=max_block_chars
        )
        for a, b, wrap, kw_idx in blocks:
            cur = seg[a:b]
            g_start = global_offset + a
            g_end = global_offset + b

            # Формируем строки с *...* вокруг ударного слова и без конечных точек в субтитрах
            joined_raw = " ".join(x["w"] for x in cur)
            use_kw = kw_idx if "*" not in joined_raw else -1
            lines = []
            for la, lb in wrap[:3]:
                out_parts = []
                for pos in range(la, lb):
                    w_txt = _clean_caption_word(cur[pos]["w"])
                    if pos == use_kw:
                        core = w_txt.strip("*")
                        w_txt = f"*{core}*" if core else ""
                    if w_txt:
                        out_parts.append(w_txt)
                lines.append(" ".join(out_parts))

            is_last_block = g_end >= total_words
            start_f = max(0, int(round(cur[0]["s"] * fps)))
            next_start = (
                int(round(words[g_end]["s"] * fps))
                if not is_last_block
                else int(round((cur[-1]["e"] + 1.0) * fps))
            )
            end_f = max(start_f + 12, next_start)

            times = []
            prev_t = -2
            for k, x in enumerate(cur):
                raw_t = max(0, int(round((x["s"] - cur[0]["s"]) * fps)))
                t_val = 0 if k == 0 else max(raw_t, prev_t + 2)
                prev_t = t_val
                times.append(t_val)

            groups.append({
                "f": start_f,
                "end": end_f,
                "lines": lines,
                "times": times,
            })
        global_offset += len(seg)

    return groups


def infer_bg_mode(text: str, idx: int, total: int) -> str:
    low = text.lower()
    if any(k in low for k in ("ошиб", "фейк", "вран", "соврал", "утеч", "бред", "галлюц", "стоп", "опас", "нет кнопки", "не работает")):
        return "red"
    if any(k in low for k in ("код", "терминал", "api", "эй-пи-ай", "скрипт", "алгоритм", "миллиард", "промпт", "нейросет", "модел", "whisper", "виспер", "remotion")):
        return "dark"
    if idx == 0 or idx == total - 1:
        return "paper"
    return "paper"


PHOTO_HARDWARE_PATTERN = re.compile(
    r"\b(?:чип|процессор|микросхем|плат[аы]|видеокарт|сервер|стойк|желез[оа]|дата[- ]?центр|цод|ноутбук|"
    r"смартфон|телефон|камер[аы]|микрофон|компьютер|девайс|устройств|гигаватт|энерги|кремни|транзистор|"
    r"фабрик|завод)\w*",
    re.I
)
PHOTO_PERSON_PATTERN = re.compile(
    r"\b(?:альтман|маск|хуанг|джобс|цукерберг|гейтс|торвальдс|карпати|суцкевер|разработчик|основател|инженер|учен[ыо]|архитектор|создател|директор|спикер|эксперт)\w*",
    re.I
)


def classify_card_style(
    phrase: str,
    screen_index: int,
    aspect: str,
    *,
    pref_style: str | None = None,
    allowed: list[str] | None = None,
    media_type: str = "gif",
) -> tuple[str, str, str]:
    """Подбирает стиль, сюжет вставки и подпись с учётом настроек стиля и разрешённых элементов."""
    phrase_lower = phrase.lower()
    allowed_set = set(allowed) if isinstance(allowed, list) else None
    allow_char = True if allowed_set is None else ("character" in allowed_set)
    allow_text = True if allowed_set is None else ("text" in allowed_set)
    allow_diagrams = True if allowed_set is None else ("diagrams" in allowed_set or "charts" in allowed_set)

    has_hardware = bool(PHOTO_HARDWARE_PATTERN.search(phrase_lower))
    has_person = bool(allow_char and PHOTO_PERSON_PATTERN.search(phrase_lower))
    chosen_style = (pref_style or "").strip()
    if chosen_style:
        style = chosen_style
    elif screen_index > 0 and (has_hardware or has_person):
        style = "photo"
    else:
        style = "illustration"

    is_static = media_type == "image"
    if style == "photo" or has_hardware:
        if re.search(r"чип|процессор|микросхем|видеокарт", phrase_lower):
            prompt = (
                f"Show a crisp microchip seated on a circuit board with glowing accent traces. Scene context: {phrase}"
                if is_static
                else f"Show a microchip seated on a circuit board. One short pulse travels from the chip along the traces, fades, and returns to the starting image. Scene context: {phrase}"
            )
            badge = "ЧИП"
        elif re.search(r"сервер|стойк|дата[- ]?центр|цод", phrase_lower):
            prompt = (
                f"Show one clean server rack with active indicator lights. Scene context: {phrase}"
                if is_static
                else f"Show one server rack. Its status lights turn on in sequence, hold briefly, then reset. Scene context: {phrase}"
            )
            badge = "СЕРВЕР"
        elif has_person:
            prompt = (
                f"Show a clear expressive portrait of the person described in the scene. Scene context: {phrase}"
                if is_static
                else f"Show the person described in the scene. Hold a stable portrait framing throughout, with one subtle change in expression and return. Scene context: {phrase}"
            )
            badge = "ФАКТ"
        else:
            prompt = (
                f"Isolate the key physical object that explains this scene in crisp studio framing. Scene context: {phrase}"
                if is_static
                else f"Isolate the key physical object that explains this scene. Show a single change from the initial state to the result and reset. Scene context: {phrase}"
            )
            badge = "СИСТЕМА"
    elif allow_diagrams and re.search(r"схем|шаг|этап|рост|график|поток|алгоритм|сравн|результат|процент", phrase_lower):
        prompt = (
            f"Illustrate one clean visual diagram or chart explaining this line of narration. Scene context: {phrase}"
            if is_static
            else f"Animate one clean visual diagram or chart node flow explaining this line of narration. Show input turning into output, hold briefly, then reset. Scene context: {phrase}"
        )
        badge = ""
    elif not allow_char:
        prompt = (
            f"Illustrate one symbolic object or geometric icon from this line of narration (without any people or faces). Scene context: {phrase}"
            if is_static
            else f"Illustrate one symbolic object or geometric icon mechanism from this line of narration (without any people or faces). Hold the result briefly, then return to the initial frame. Scene context: {phrase}"
        )
        badge = ""
    else:
        prompt = (
            f"Illustrate one concrete key object or visual metaphor from this line of narration. Scene context: {phrase}"
            if is_static
            else f"Illustrate one concrete object or action from this line of narration. Hold the result briefly, then return to the initial arrangement. Scene context: {phrase}"
        )
        badge = ""

    if not allow_text:
        badge = ""

    return style, prompt, badge


def build_scaffold_plan(project_dir: Path, assets_dir: Path | None = None) -> dict:
    words_path = project_dir / "words.json"
    if not words_path.is_file() and assets_dir:
        words_path = assets_dir / "words.json"
    if not words_path.is_file():
        print(f"[ERR] Сначала выполни ./reel voice или ./reel inspect для создания {words_path.name}.")
        sys.exit(1)

    words_data = json.loads(words_path.read_text(encoding="utf-8"))
    words = words_data.get("words", [])
    fps = int(words_data.get("fps", 30))
    duration = float(words_data.get("duration", 30.0))
    total_frames = int(round(duration * fps))

    meta = {}
    if assets_dir and (assets_dir.parent / "meta.json").is_file():
        meta = load_json_safe(assets_dir.parent / "meta.json", {})
    elif project_dir.name == "build" and project_dir.parent.name == "assets" and (project_dir.parent.parent / "meta.json").is_file():
        meta = load_json_safe(project_dir.parent.parent / "meta.json", {})

    from platform_cta import detect_cta_state, locate_ig_cta_start
    cta_state = detect_cta_state(project_dir, assets_dir, meta=meta)
    has_ig_cta = bool(cta_state["has_ig_cta"])
    cta_split_f = None
    if has_ig_cta and cta_state.get("instagram_start_sec"):
        cand_f = int(round(float(cta_state["instagram_start_sec"]) * fps))
        if 0 < cand_f < total_frames - 10:
            cta_split_f = cand_f
    elif has_ig_cta:
        ig_sec = locate_ig_cta_start([d for d in (assets_dir, project_dir) if d is not None], words, meta=meta)
        if ig_sec is not None:
            cand_f = int(round(float(ig_sec) * fps))
            if 0 < cand_f < total_frames - 10:
                cta_split_f = cand_f

    captions = build_caption_groups(words, fps=fps)

    def _group_captions(cap_list: list[dict]) -> list[list[dict]]:
        grouped = []
        cur = []
        for i, cap in enumerate(cap_list):
            cur.append(cap)
            span_sec = (cap["end"] - cur[0]["f"]) / fps
            if i == len(cap_list) - 1 or span_sec >= 3.2:
                grouped.append(cur)
                cur = []
        return grouped

    if cta_split_f is not None:
        body_caps = [c for c in captions if ((c["f"] + c["end"]) / 2.0) < cta_split_f]
        cta_caps = [c for c in captions if ((c["f"] + c["end"]) / 2.0) >= cta_split_f]
        raw_screens = _group_captions(body_caps)
        raw_screens.append(
            cta_caps if cta_caps else [{"f": cta_split_f, "end": total_frames, "lines": [""], "times": [0]}]
        )
    else:
        # Объединяем субтитровые фразы в экраны по 2.8-5.0 сек (или по scene_cuts)
        raw_screens = _group_captions(captions)

    if not raw_screens:
        raw_screens = [[{
            "f": 12,
            "end": total_frames,
            "lines": ["Сцена 1"],
            "times": [0],
        }]]

    from studio_production import gif_card_count, gif_target_for_build
    from sync_design_system import style_for_build
    ds = style_for_build(project_dir)
    gif_target = gif_target_for_build(project_dir, ds)
    from studio_appearance import allowed_background, preferences
    app_prefs = preferences(ds)
    allowed_bgs = app_prefs["backgrounds"]
    pref_gif_style = app_prefs.get("style", "illustration")
    pref_gif_allowed = app_prefs.get("allowed")
    pref_media_mode = app_prefs.get("media_mode", "gif")
    bento_grids = ds.get("bento_grids", {})
    bento_cycle = [
        "grid_1_hero",
        "grid_2_1",
        "grid_1_2",
        "grid_2x2",
        "grid_1_3",
        "grid_3_1",
        "grid_2_stack",
        "grid_6",
    ]
    screens = []
    gif_count = 0
    content_slots = []
    prev_chosen_layout = None
    prev_chosen_count = None
    calibration = (project_dir / "calibration-inputs.json").is_file()
    tactile_calibration = calibration and meta.get("template", "tactile") == "tactile"
    bento_palette = [
        "grid_2_stack",
        "grid_2_1",
        "grid_1_2",
        "grid_2x2",
        "grid_1_3",
        "grid_3_1",
        "grid_6",
    ]
    for idx, caps in enumerate(raw_screens):
        is_last_screen = (idx == len(raw_screens) - 1) and not calibration and has_ig_cta
        f0 = 0 if idx == 0 else (cta_split_f if (is_last_screen and cta_split_f is not None) else caps[0]["f"])
        if idx == len(raw_screens) - 1:
            f1 = total_frames
        elif idx == len(raw_screens) - 2 and not calibration and has_ig_cta and cta_split_f is not None:
            f1 = cta_split_f
        else:
            f1 = raw_screens[idx + 1][0]["f"]
        t0, t1 = f0 / fps, f1 / fps
        time_label = f"{int(t0 // 60)}:{int(t0 % 60):02d}–{int(t1 // 60)}:{int(t1 % 60):02d}"
        phrase_text = " ".join(" ".join(c["lines"]).replace("*", "") for c in caps)
        if calibration and ds.get("animation_preferences", {}).get("backgrounds"):
            bg = allowed_bgs[idx % len(allowed_bgs)]
        else:
            preferred_bg = "paper" if is_last_screen else infer_bg_mode(phrase_text, idx, len(raw_screens))
            bg = allowed_background(preferred_bg, allowed_bgs)

        dur_f = f1 - f0
        if is_last_screen:
            layout_key = "cta"
            slots = [{"aspect": "square"}]
        elif idx == 0:
            layout_key = "grid_1_hero"
            slots = (bento_grids.get(layout_key) or {}).get("slots") or [{"aspect": "square"}]
        else:
            # Выбираем раскладку с гарантированной сменой конструкции и чередованием плотности
            candidates = [k for k in bento_palette if k != prev_chosen_layout]
            if dur_f < 110:
                # На коротких сценах исключаем тяжелые сетки (grid_6, grid_1_3, grid_3_1)
                short_pool = [k for k in ("grid_2_stack", "grid_1_2", "grid_2_1", "grid_1_hero") if k != prev_chosen_layout]
                # Чередуем количество плашек: избегаем повторения одинакового числа карточек
                if prev_chosen_count is not None:
                    diff_count_pool = [k for k in short_pool if len((bento_grids.get(k) or {}).get("slots", [])) != prev_chosen_count]
                    layout_key = diff_count_pool[0] if diff_count_pool else short_pool[0]
                else:
                    layout_key = short_pool[0]
            else:
                # Чередуем плотность: отдаем приоритет раскладкам с другим количеством карточек
                if prev_chosen_count is not None:
                    diff_candidates = [k for k in candidates if len((bento_grids.get(k) or {}).get("slots", [])) != prev_chosen_count]
                    pool_to_use = diff_candidates if diff_candidates else candidates
                else:
                    pool_to_use = candidates
                layout_key = pool_to_use[(idx - 1) % len(pool_to_use)]

            slots = (bento_grids.get(layout_key) or {}).get("slots") or [{"aspect": "square"}]

        prev_chosen_layout = layout_key
        prev_chosen_count = len(slots)

        n_cards = len(slots)
        terms = re.findall(r"[\w–-]+", phrase_text)
        step_f = max(10, min(24, int(dur_f / max(1, n_cards + 1))))
        default_card_bg = "dark" if bg == "dark" else ("red" if bg == "red" and idx % 2 == 0 else "white")
        cards = []
        for ci, slot in enumerate(slots):
            aspect = slot.get("aspect", "square")
            # В широкую полосу можно как GIF под цвет плашки (aspect=wide), так и текстовый тезис;
            # чередуем GIF и текстовые плашки с цифрами
            use_gif = (n_cards == 1) or (aspect == "square" and ci % 2 == 0) or (aspect == "wide" and ci == 0 and n_cards == 2) or (n_cards >= 4 and ci in (0, 2))
            if gif_target is not None:
                use_gif = False
                if not is_last_screen:
                    content_slots.append((cards, ci, idx, aspect, default_card_bg, phrase_text, ci * step_f))
            if use_gif and gif_count < 14:
                slot_type = (
                    "image" if pref_media_mode == "image"
                    else ("image" if pref_media_mode == "mixed" and gif_count % 2 == 1 else "gif")
                )
                gif_count += 1
                suffix = f"_{ci + 1}" if ci > 0 else ""
                sticker_style, prompt_desc, suggested_badge = classify_card_style(
                    phrase_text, screen_index=idx, aspect=aspect,
                    pref_style=pref_gif_style, allowed=pref_gif_allowed, media_type=slot_type,
                )
                name_prefix = "img" if slot_type == "image" else "sticker"
                cards.append({
                    "type": slot_type,
                    "name": f"scene_{idx + 1}_{name_prefix}{suffix}",
                    "text": suggested_badge,
                    "style": sticker_style,
                    "aspect": aspect,
                    "card_bg": default_card_bg,
                    "prompt": prompt_desc,
                    "at": ci * step_f,
                    "motion": "toss",
                    "idle": True,
                })
            else:
                auto_icons = ["sparkles", "star", "zap", "layers", "crown"]
                cards.append({
                    "type": "code",
                    "icon": auto_icons[(idx + ci) % len(auto_icons)],
                    "text": " ".join(terms[ci * len(terms) // n_cards:][:min(3, max(1, len(terms) // n_cards))]),
                    "num": "",
                    "at": ci * step_f,
                    "motion": "pop",
                    "idle": True,
                })

        overlays = []
        if (calibration and not tactile_calibration and ds.get("card_defaults", {}).get("auto_overlays", True)
                and not is_last_screen and n_cards >= 2 and idx % 2 == 1):
            if idx % 4 == 3 and n_cards >= 2:
                overlays.append({
                    "type": "arrow",
                    "from": 0,
                    "to": 1,
                    "at": min(dur_f - 18, max(20, int(dur_f * 0.45))),
                })
            else:
                overlays.append({
                    "type": "pill" if idx % 3 == 1 else "stamp",
                    "text": "ПО ШАГАМ" if idx % 3 == 1 else "БЕЗ РУТИНЫ",
                    "target": min(1, n_cards - 1),
                    "pos": "tr",
                    "at": min(dur_f - 18, max(20, int(dur_f * 0.45))),
                    **({"tone": "yellow"} if idx % 3 == 1 else {}),
                })

        if calibration:
            label_words = [w.strip(".,!?;:—-\"'«»()") for w in phrase_text.split() if len(w.strip(".,!?;:—-\"'«»()")) >= 3]
            auto_label_topic = " ".join(label_words[:2]).upper() if label_words else ("ФИНАЛ" if is_last_screen else "СЦЕНА")
        else:
            auto_label_topic = "ЧЕРНОВИК"
        screens.append({
            "id": f"s{idx + 1}",
            "label": f"{idx + 1:02d} · {auto_label_topic}",
            "time": time_label,
            "start": f0,
            "end": f1,
            "bg": bg,
            "layout": layout_key,
            "thought": phrase_text,
            "cards": cards,
            "overlays": overlays,
            "lettering": None,
            "cta_platform_outro": is_last_screen,
        })

    if gif_target is not None:
        count = gif_card_count(project_dir, len(content_slots), gif_target)
        for slot_index in range(count):
            position = int((slot_index + 0.5) * len(content_slots) / count)
            cards, ci, idx, aspect, bg, phrase, at = content_slots[position]
            slot_type = (
                "image" if pref_media_mode == "image"
                else ("image" if pref_media_mode == "mixed" and count >= 2 and slot_index % 2 == 1 else "gif")
            )
            style, prompt, text = classify_card_style(
                phrase, idx, aspect, pref_style=pref_gif_style, allowed=pref_gif_allowed, media_type=slot_type,
            )
            name_prefix = "img" if slot_type == "image" else "sticker"
            cards[ci] = {"type": slot_type, "name": f"scene_{idx + 1}_{name_prefix}_{ci + 1}",
                         "text": text, "style": style, "aspect": aspect,
                         "card_bg": bg,
                         "prompt": prompt, "at": at, "motion": "toss", "idle": True}

    if tactile_calibration and ds.get("card_defaults", {}).get("overlays") is not False:
        add_calibration_overlays(screens)

    # Проставляем bg на captions в соответствии с экранами
    for cap in captions:
        mid = (cap["f"] + cap["end"]) / 2
        for sc in screens:
            if sc["start"] <= mid < sc["end"]:
                if sc["bg"] == "dark":
                    cap["dark"] = True
                elif sc["bg"] == "red":
                    cap["red"] = True
                break

    speaker_video = meta.get("speaker_video") if isinstance(meta.get("speaker_video"), dict) else None
    speaker_video_enabled = bool(speaker_video and speaker_video.get("enabled"))

    # Расписание смены поз персонажа: в формате этапов (explainer) поза в кружочке фиксирована,
    # при реальном видео 2D-персонаж отключён
    tpl_name = meta.get("template", "tactile")
    if speaker_video_enabled:
        char_schedule = []
    elif tpl_name == "explainer":
        char_schedule = [[0.0, "1"]]
    else:
        char_schedule = []
        poses = ["1", "2", "3", "4"]
        for idx, sc in enumerate(screens):
            sec_val = round(sc["start"] / fps, 2)
            pose = poses[idx % len(poses)]
            char_schedule.append([sec_val, pose])

    wishes = meta.get("wishes") or meta.get("visual_wishes") or app_prefs.get("visual_wishes")
    plan = {
        "version": "1.0",
        "title": meta.get("title", project_dir.name),
        "template": meta.get("template", "tactile"),
        "editorial_ready": bool(calibration),
        "fps": fps,
        "duration_frames": total_frames,
        "music": "",
        "cta": meta.get("cta", {}),
        **({"cta_voice_start_frame": cta_split_f} if (has_ig_cta and not calibration and cta_split_f is not None) else {}),
        **({"speaker_video": speaker_video} if speaker_video_enabled else {}),
        **({"wishes": wishes} if isinstance(wishes, str) and wishes.strip() else {}),
        "character_schedule": char_schedule,
        "cover": {
            "headline": "",
            "scene": "",
            "bg": "auto",
        },
        "screens": screens,
        "captions": captions,
    }
    return plan


def add_calibration_overlays(screens):
    candidates = [screen for screen in screens if len(screen["cards"]) >= 2
                  and not screen.get("cta_platform_outro") and screen["end"] - screen["start"] >= 60]
    if not candidates:
        return
    effects = (
        {"type": "arrow", "from": 0, "to": 1, "tone": "accent"},
        {"type": "stamp", "text": "ПРИМЕР", "target": 0, "pos": "tc", "tone": "accent"},
        {"type": "cursor_click", "target": 0, "effect": "accent", "tone": "accent"},
    )
    for index, effect in enumerate(effects):
        screen = candidates[index * len(candidates) // len(effects)]
        target = effect.get("to", effect.get("target", 0))
        at = max(18, int(screen["cards"][target].get("at", 0)) + 12)
        screen["overlays"].append({**effect, "at": min(at, screen["end"] - screen["start"] - 24)})


def _validate_editorial_quality(
    plan: dict,
    screens: list[dict],
    ds: dict,
    is_calibration: bool,
    errors: list[str],
    warnings: list[str],
) -> None:
    """Проверяет смысловую проработку плана и блокирует шаблонные заглушки скаффолда."""
    for idx, sc in enumerate(screens):
        lbl = str(sc.get("label") or "").strip()
        if re.search(r"·\s*(сцена|финал|черновик)\s*$", lbl, re.IGNORECASE):
            errors.append(
                f"Экран {idx + 1}: шаблонный label '{lbl}'. Замени на осмысленный заголовок КАПСОМ (например: '{idx + 1:02d} · ПЕРЕЛОМ')."
            )

    if is_calibration:
        return

    if plan.get("editorial_ready") is False:
        errors.append(
            "План в статусе сырого каркаса (editorial_ready: false). "
            "Перепишите label, плашки (тезисы, num/kpi), оверлеи, lettering и сюжеты GIF по смыслу, затем установите \"editorial_ready\": true."
        )

    from studio_appearance import preferences
    app_prefs = preferences(ds)
    allowed_elems = app_prefs.get("allowed")
    text_allowed = allowed_elems is None or "text" in allowed_elems
    allowed_bgs = app_prefs.get("backgrounds") or ["paper"]

    non_cta_bgs = []
    code_cards_count = 0
    code_enriched_count = 0
    gif_cards_by_name = {}

    for idx, sc in enumerate(screens):
        loc = f"Экран {idx + 1} ({sc.get('time', sc.get('id', '?'))})"
        is_outro = bool(sc.get("cta_platform_outro") or sc.get("id") == "cta")
        if not is_outro:
            bg_val = str(sc.get("bg") or "paper").lower()
            non_cta_bgs.append("red" if bg_val == "alert" else bg_val)

        thought = str(sc.get("thought") or "").strip()
        norm_thought = norm_text(thought)

        for oi, ov in enumerate(sc.get("overlays") or []):
            if ov.get("type") in ("stamp", "pill"):
                ov_txt = str(ov.get("text") or "").strip().upper()
                if ov_txt in SCAFFOLD_OVERLAY_TEXTS or ov_txt == "ПРИМЕР":
                    errors.append(
                        f"{loc}, оверлей {oi + 1}: шаблонная заглушка «{ov_txt}». Замени на осмысленную реакцию под сцену."
                    )

        for ci, card in enumerate(sc.get("cards") or []):
            cloc = f"{loc}, плашка {ci + 1}"
            ctype = card.get("type")
            if ctype == "code" and not is_outro:
                code_cards_count += 1
                if card.get("num") or card.get("kpi") or card.get("accent"):
                    code_enriched_count += 1
                raw_txt = str(card.get("text") or "").strip()
                if raw_txt:
                    raw_words = re.findall(r"[a-zа-яё0-9-]+", raw_txt, re.I)
                    low_words = [w.lower().replace("ё", "е") for w in raw_words]
                    if len(low_words) >= 2 and low_words[-1] in HANGING_CARD_END_WORDS:
                        errors.append(
                            f"{cloc}: плашка «{raw_txt}» обрывается на служебном/связочном слове '{raw_words[-1]}'. Сформулируй законченный тезис."
                        )
                    norm_card = norm_text(raw_txt)
                    is_exact_echo = bool(
                        norm_card and norm_thought
                        and re.search(rf"(?:^|\s){re.escape(norm_card)}(?:\s|$)", norm_thought)
                    )
                    if is_exact_echo and low_words and low_words[0] in HANGING_CARD_START_WORDS:
                        errors.append(
                            f"{cloc}: «{raw_txt}» — обрывок фразы из дикторского текста. Переформулируй в самостоятельный тезис или num + kpi."
                        )
                    elif is_exact_echo and len(low_words) >= 3:
                        first_alpha = next((ch for ch in raw_txt if ch.isalpha()), "")
                        if first_alpha and first_alpha.islower():
                            errors.append(
                                f"{cloc}: «{raw_txt}» выглядит как механически вырезанный кусок фразы диктора. Перепиши в осмысленную плашку."
                            )
                        else:
                            warnings.append(
                                f"{cloc}: «{raw_txt}» дословно повторяет субтитры; лучше заменить на вывод, сравнение или num + kpi."
                            )
            elif ctype in ("gif", "image"):
                gname = str(card.get("name") or "").strip()
                gprompt = str(card.get("prompt") or "").strip()
                gtext = str(card.get("text") or "").strip()
                is_reused = bool(card.get("reuse_confirmed"))
                kind_lbl = "картинка" if ctype == "image" else "GIF"
                if gname and (gprompt or not is_reused):
                    gif_cards_by_name[gname] = (cloc, gprompt, gtext, is_reused)
                if gprompt:
                    low_prompt = gprompt.lower()
                    if any(marker in low_prompt for marker in SCAFFOLD_PROMPT_MARKERS):
                        errors.append(
                            f"{cloc}: {kind_lbl} '{gname}' использует шаблонный мета-промпт скаффолда. "
                            f"Опиши конкретный визуальный сюжет без 'Scene context:'."
                        )
                    elif "scene context:" in low_prompt:
                        msg = (
                            f"{cloc}: убери технический хвост 'Scene context:' из prompt {kind_lbl} '{gname}', "
                            f"чтобы он не сбивал генератор."
                        )
                        if "editorial_ready" in plan or not is_reused:
                            errors.append(msg)
                        else:
                            warnings.append(msg)
                    if gtext and not TEXT_CARRIER_PATTERN.search(gprompt):
                        warnings.append(
                            f"{cloc}: в {kind_lbl} '{gname}' задан текст «{gtext}», но в prompt не указано, на чём он размещён (печать, экран, шкала)."
                        )

    if len(allowed_bgs) >= 2 and len(non_cta_bgs) >= 4 and len(set(non_cta_bgs)) == 1:
        errors.append(
            f"Все {len(non_cta_bgs)} сцен ролика на одном фоне '{non_cta_bgs[0]}'. "
            f"Чередуй фоны по драматургии ({', '.join(allowed_bgs)}): dark для фактов/технологий/контраста, red для конфликта и кульминации."
        )

    if text_allowed and len(gif_cards_by_name) >= 3:
        min_text_gifs = 1 if len(gif_cards_by_name) < 5 else 2
        gifs_with_text = sum(1 for _, _, txt, _ in gif_cards_by_name.values() if txt)
        if gifs_with_text < min_text_gifs:
            text_msg = (
                f"В настройках разрешён текст в GIF (allowed: text), но сейчас текст задан только у {gifs_with_text} из {len(gif_cards_by_name)} GIF "
                f"(требуется минимум {min_text_gifs}). Добавь короткую кириллическую надпись/цифру в card.text (1–2 слова) и впиши её носитель в prompt."
            )
            all_legacy_reused = ("editorial_ready" not in plan) and all(reused for _, _, _, reused in gif_cards_by_name.values())
            if all_legacy_reused:
                warnings.append(text_msg)
            else:
                errors.append(text_msg)

    if code_cards_count >= 3 and code_enriched_count == 0:
        warnings.append(
            "Все текстовые плашки без цифр и акцентов (num / kpi / accent). Добавь фактовые акценты (num + kpi) для визуального ритма."
        )


def sync_caption_colors(plan: dict) -> dict:
    """Синхронизирует dark/red флаги субтитров с текущим bg экранов в scene-plan.json."""
    screens = plan.get("screens") or []
    for cap in plan.get("captions") or []:
        mid = (cap.get("f", 0) + cap.get("end", 0)) / 2
        for sc in screens:
            if sc.get("start", 0) <= mid < sc.get("end", 0):
                bg = sc.get("bg", "paper")
                if bg == "dark":
                    cap["dark"] = True
                    cap.pop("red", None)
                elif bg in ("red", "alert"):
                    cap["red"] = True
                    cap.pop("dark", None)
                else:
                    cap.pop("dark", None)
                    cap.pop("red", None)
                break
    return plan


def hydrate_plan_captions(plan: dict, source_path: Path | None = None, project_dir: Path | None = None) -> dict:
    """Подгружает субтитры из captions.json, если в scene-plan.json они вынесены отдельно."""
    if not isinstance(plan, dict):
        return plan
    if isinstance(plan.get("captions"), list) and plan["captions"]:
        return sync_caption_colors(plan)
    cap_name = str(plan.get("captions_file") or "captions.json").strip() or "captions.json"
    candidates: list[Path] = []
    for base in (source_path.parent if source_path else None, project_dir, project_dir.parent if project_dir else None):
        if base is not None:
            cand = base / cap_name
            if cand not in candidates:
                candidates.append(cand)
    for cand in candidates:
        if cand.is_file():
            try:
                raw = json.loads(cand.read_text(encoding="utf-8"))
                caps = raw.get("captions") if isinstance(raw, dict) else raw
                if isinstance(caps, list):
                    plan["captions"] = caps
                    return sync_caption_colors(plan)
            except Exception:
                pass
    return plan


def split_plan_captions(plan: dict) -> tuple[dict, list[dict] | None]:
    """Отделяет тяжёлый массив captions от рабочего scene-plan.json (если он там есть)."""
    if not isinstance(plan, dict):
        return plan, None
    caps = plan.get("captions")
    if not isinstance(caps, list) or not caps:
        return plan, None
    slim = dict(plan)
    slim.pop("captions", None)
    slim["captions_file"] = str(plan.get("captions_file") or "captions.json")
    return slim, caps


def write_split_plan(plan: dict, dest_paths: list[Path] | set[Path]) -> None:
    """Пишет компактный scene-plan.json (без массива captions) и отдельный captions.json рядом."""
    slim, caps = split_plan_captions(plan)
    slim_text = json.dumps(slim, ensure_ascii=False, indent=2) + "\n"
    cap_text = (json.dumps(caps, ensure_ascii=False, indent=2) + "\n") if caps is not None else None
    seen_dirs: set[Path] = set()
    for dest in dest_paths:
        dest.parent.mkdir(parents=True, exist_ok=True)
        dest.write_text(slim_text, encoding="utf-8")
        if cap_text is not None and dest.parent not in seen_dirs:
            (dest.parent / (slim.get("captions_file") or "captions.json")).write_text(cap_text, encoding="utf-8")
            seen_dirs.add(dest.parent)


def validate_plan(plan: dict, sync_gifs_dir: Path | None = None, project_dir: Path | None = None) -> tuple[list[str], list[str]]:
    if project_dir is not None:
        hydrate_plan_captions(plan, project_dir / "scene-plan.json", project_dir)
    errors = []
    warnings = []
    from sync_design_system import style_for_build
    ds = style_for_build(project_dir) if project_dir else load_json_safe(DESIGN_PATH, {})
    is_calibration = bool(project_dir and (project_dir / "calibration-inputs.json").is_file())
    try:
        from studio_appearance import GIF_STYLES as valid_gif_styles
    except Exception:
        valid_gif_styles = ("illustration", "neon", "minimal", "clay", "blueprint", "collage", "ui", "photo")
    lessons = load_json_safe(LESSONS_PATH, {}).get("rules", [])
    gif_index = load_json_safe(GIFS_INDEX_PATH, {}).get("items", [])
    lib_names = {item["name"] for item in gif_index}

    screens = plan.get("screens", [])
    if not isinstance(screens, list) or not screens:
        return ["Массив screens пуст или отсутствует."], warnings

    # Проверка аутфита персонажа
    outfit = plan.get("outfit") or (plan.get("character") or {}).get("outfit")
    if outfit:
        outfit_name = str(outfit).lower()
        valid_outfits = {"turtleneck", "shirt", "hoodie", "bomber"}
        if outfit_name not in valid_outfits:
            warnings.append(
                f"Неизвестный аутфит персонажа '{outfit}'. "
                f"Доступные комплекты в char/outfits/: {', '.join(sorted(valid_outfits))}."
            )

    cta_cfg = plan.get("cta")
    if isinstance(cta_cfg, dict):
        from platform_cta import _is_placeholder_brand, _load_release_meta

        brand_cfg = ds.get("brand") or {}
        has_real_brand_target = not (
            _is_placeholder_brand(brand_cfg.get("telegram_url", ""))
            and _is_placeholder_brand(brand_cfg.get("telegram_bot", ""))
        )
        release_meta = _load_release_meta(project_dir) if project_dir is not None else {}
        meta_cta_cfg = release_meta.get("cta") if isinstance(release_meta.get("cta"), dict) else {}
        forbidden_cta_placeholders = {
            "В ПРОФИЛЕ",
            "В ШАПКЕ",
            "В ШАПКЕ ПРОФИЛЯ",
            "ССЫЛКА В ШАПКЕ",
            "ССЫЛКА В ПРОФИЛЕ",
            "ССЫЛКА",
        }
        for ck in ("other", "youtube", "tiktok"):
            cval = str(cta_cfg.get(ck) or "").strip()
            norm_cval = re.sub(r"\s+", " ", cval.upper())
            norm_meta = re.sub(r"\s+", " ", str(meta_cta_cfg.get(ck) or "").strip().upper())
            if cval and has_real_brand_target and norm_cval in forbidden_cta_placeholders and norm_cval != norm_meta:
                errors.append(
                    f"cta.{ck}: запрещена самовольная заглушка «{cval}». "
                    f"Оставь cta.{ck} пустым (подставится адрес из design-system.json) или укажи точный адрес из meta.json."
                )

    emoji_re = re.compile(r"[\U0001F300-\U0001FAFF\u2600-\u27BF]")
    cover_cfg = plan.get("cover")
    if isinstance(cover_cfg, dict):
        cov_bg = str(cover_cfg.get("bg") or "").strip().lower()
        if cov_bg and cov_bg not in ("auto", "paper", "white", "dark", "red", "accent"):
            errors.append(f"cover.bg: недопустимое значение '{cov_bg}' (ожидается auto/paper/dark/red/accent).")
        cov_layout = str(cover_cfg.get("layout") or "").strip()
        if cov_layout and cov_layout not in ("auto", "hero_object", "split_vs", "ui_focus", "macro_type", "editorial_action", "bento_duo"):
            errors.append(f"cover.layout: неизвестный архетип '{cov_layout}'.")
        for ck in ("headline", "subtitle"):
            cv = str(cover_cfg.get(ck) or "").strip()
            if cv and emoji_re.search(cv):
                errors.append(f"cover.{ck}: обнаружен эмодзи в «{cv}» (Zero Emoji Policy).")
    elif cover_cfg is not None:
        errors.append("Поле cover должно быть объектом {\"headline\", \"scene\", \"bg\"}.")
    allowed_en = {
        "AI", "PNG", "TG", "BOT", "API", "GPT", "CHATGPT", "OPENAI", "CLAUDE", "ANTHROPIC",
        "DEEPSEEK", "QWEN", "KIMI", "ANTIGRAVITY", "ANTIGRAVITI", "GEMINI", "GROK", "LLAMA",
        "MISTRAL", "PERPLEXITY", "MIDJOURNEY", "SORA", "RUNWAY", "CURSOR", "KLING",
        "URL", "VPN", "WIFI", "WI-FI", "CTA", "SHORTS", "TIKTOK", "REELS", "TELEGRAM",
        "YOUTUBE", "INSTAGRAM", "NOTION", "WHISPER", "REMOTION", "ALEXEEV", "JSON", "MP4",
        "OK", "PRO", "CODEX", "CODE", "GOOGLE", "LUMEAN", "GIF", "SFX", "LUFS", "KPI",
    }
    try:
        from icon_library import AI_ICON_ALIASES, list_ai_icons
        for ai_p in list_ai_icons():
            for tok in re.findall(r"[A-Za-z]{2,}", ai_p.stem):
                allowed_en.add(tok.upper())
        for alias_key in AI_ICON_ALIASES.keys():
            for tok in re.findall(r"[A-Za-z]{2,}", alias_key):
                allowed_en.add(tok.upper())
    except Exception:
        pass

    allowed_counts = set(ds.get("motion_dynamics", {}).get("allowed_card_counts", [1, 2, 3, 4, 6]))
    bento_grids = ds.get("bento_grids", {})
    prev_layout_name = None
    prev_card_count = None
    card_count_streak = 0
    cursor_click_total = 0
    for idx, sc in enumerate(screens):
        loc = f"Экран {idx + 1} ({sc.get('time', sc.get('id', '?'))})"

        # 1. Валидация поля 'label' (выводится в верхней плашке/шапке видео!)
        label = str(sc.get("label") or "").strip()
        if label:
            if emoji_re.search(label):
                errors.append(f"{loc}: обнаружен эмодзи в поле label «{label}» (Zero Emoji Policy).")
            label_words = [w for w in label.split() if any(c.isalnum() for c in w)]
            if len(label) > 24 or len(label_words) > 4:
                errors.append(
                    f"{loc}: 'label'='{label}' слишком длинный ({len(label)} симв., {len(label_words)} слов). "
                    f"Поле 'label' выводится в верхней шапке видео и должно быть короткой рубрикой (1–3 слова, до 24 симв., "
                    f"например: «01 · ХУК», «02 · ШАГ 1», «РАСХОДЫ»), а не развернутым предложением! "
                    f"Полную мысль экрана записывай в поле 'thought'."
                )

        cards = sc.get("cards", [])
        if not isinstance(cards, list) or len(cards) not in allowed_counts:
            errors.append(f"{loc}: допустимо 1, 2, 3, 4 или 6 плашек (сейчас {len(cards) if isinstance(cards, list) else 0}).")
            continue

        layout_name = sc.get("layout", "")
        if layout_name.startswith("grid_"):
            if layout_name not in bento_grids:
                errors.append(f"{loc}: неизвестная bento-сетка '{layout_name}'.")
            else:
                exp_slots = len(bento_grids[layout_name].get("slots", []))
                if exp_slots != len(cards):
                    errors.append(f"{loc}: сетка '{layout_name}' требует {exp_slots} плашек, сейчас {len(cards)}.")

        # Контроль разнообразия Bento-сеток и плотности контента
        if layout_name.startswith("grid_") and prev_layout_name == layout_name:
            errors.append(
                f"{loc}: Bento-сетка '{layout_name}' повторяется 2 экрана подряд (такая же была на экране {idx})! "
                f"Конструкция сетки ОБЯЗАНА меняться на каждом экране для визуальной динамики ленты "
                f"(например: grid_1_hero -> grid_2_stack -> grid_2_1 -> grid_2x2 / grid_1_2 -> grid_2_stack -> CTA)."
            )

        if prev_card_count == len(cards):
            card_count_streak += 1
            allow_third_three_card_screen = (
                card_count_streak == 2
                and len(cards) == 3
                and sc.get("allow_three_card_repeat") is True
            )
            if card_count_streak >= 2 and not allow_third_three_card_screen:
                errors.append(
                    f"{loc}: плотность контента ({len(cards)} плашек) повторяется 3 экрана подряд! "
                    f"Чередуйте ритм: меняйте число плашек от экрана к экрану "
                    f"(например: 1 hero -> 2 stack -> 3 bento -> 4 grid / 3 bento -> 2 stack -> CTA)."
                )
        else:
            card_count_streak = 0

        prev_layout_name = layout_name
        prev_card_count = len(cards)

        seen_texts = []
        for ci, card in enumerate(cards):
            cloc = f"{loc}, плашка {ci + 1}"
            ctype = card.get("type")
            text = card.get("text", "")
            if ctype not in ("gif", "image", "code", "video"):
                errors.append(f"{cloc}: неверный type '{ctype}' (нужен 'gif', 'image', 'code' или 'video').")
                continue
            if not isinstance(text, str):
                errors.append(f"{cloc}: text должен быть строкой.")
                continue
            if "text_scale" in card and card.get("text_scale") is not None:
                ts = card.get("text_scale")
                if isinstance(ts, bool) or not isinstance(ts, (int, float)) or not (0.75 <= float(ts) <= 1.15):
                    errors.append(f"{cloc}: text_scale должен быть числом в диапазоне 0.75..1.15 (сейчас {ts!r}).")
            if emoji_re.search(text):
                errors.append(f"{cloc}: обнаружен эмодзи в тексте «{text}» (Zero Emoji Policy).")
            for latin in re.findall(r"\b[A-Za-z]{2,}\b", text):
                if latin.upper() not in allowed_en:
                    errors.append(f"{cloc}: обнаружено английское слово '{latin}' в «{text}» (требуется кириллица).")

            for prev_idx, prev_txt in seen_texts:
                if has_meaning_overlap(text, prev_txt):
                    errors.append(f"{cloc}: «{text}» дублирует или пересказывает плашку {prev_idx + 1} («{prev_txt}»).")
            if text.strip():
                seen_texts.append((ci, text))

            if ctype == "video":
                vsrc = str(card.get("src") or card.get("name") or "").strip()
                if not vsrc:
                    errors.append(f"{cloc}: для type='video' укажи src или name (имя/путь к файлу из assets/videos/ или library/videos/).")
                else:
                    from video_assets import resolve_video_path
                    build_cand = project_dir or (sync_gifs_dir.parent.parent if sync_gifs_dir else None)
                    if not resolve_video_path(card, build_cand):
                        warnings.append(f"{cloc}: видео-вставка '{vsrc}' пока не найдена (положи файл в assets/videos/ или library/videos/).")

            if card.get("icon") or card.get("icons"):
                from icon_library import resolve_icon_name, suggest_icons
                icon_vals = []
                if card.get("icon"):
                    icon_vals.append(str(card.get("icon")))
                if isinstance(card.get("icons"), list):
                    icon_vals.extend(str(x) for x in card.get("icons") if x)
                for icon_val in icon_vals:
                    if not resolve_icon_name(icon_val):
                        hints = suggest_icons(icon_val, limit=5)
                        hint_msg = f" Возможно, вы имели в виду: {', '.join(hints)}" if hints else ""
                        errors.append(f"{cloc}: неизвестная иконка '{icon_val}'.{hint_msg}")

            if ctype in ("gif", "image"):
                kind_lbl = "картинки" if ctype == "image" else "GIF"
                card_style = card.get("style")
                if card_style and card_style not in valid_gif_styles:
                    errors.append(
                        f"{cloc}: недопустимый style='{card_style}' для {kind_lbl} (допустимы: {', '.join(valid_gif_styles)})."
                    )
                gname = card.get("name", "")
                if not gname or not re.match(r"^[a-z0-9_-]+$", gname, re.I):
                    errors.append(f"{cloc}: укажи корректное имя {kind_lbl} (латиница/цифры/_/-).")
                if len(cards) >= 3 and len(re.findall(r"[a-zа-яё0-9-]+", text, re.I)) > 2:
                    errors.append(f"{cloc}: при 3–6 плашках на экране в {kind_lbl} допускается не более 2 слов («{text}»).")
                if card.get("fit") == "cover":
                    if text.strip():
                        errors.append(
                            f"{cloc}: для {kind_lbl} с текстом («{text}») запрещён fit='cover' — кроп обрежет надпись. "
                            f"Используй fit='contain' с edge_bg или переставь в подходящий слот."
                        )
                    slots = bento_grids.get(layout_name, {}).get("slots", [])
                    if ci < len(slots):
                        sl = slots[ci]
                        stage_ratio = 0.784 if plan.get("template") == "explainer" else 1.068
                        slot_ratio = (float(sl.get("w", 1)) * stage_ratio) / max(0.01, float(sl.get("h", 1)))
                        cand_dirs = [d for d in (
                            sync_gifs_dir,
                            project_dir / "public/gifs" if project_dir else None,
                            project_dir / "assets/gifs" if project_dir else None,
                            project_dir.parent / "gifs" if project_dir else None,
                        ) if d]
                        img_wh = None
                        for d in cand_dirs:
                            fp = d / gname / "f_0.png"
                            if fp.is_file():
                                try:
                                    from PIL import Image as _PilImg
                                    with _PilImg.open(fp) as _im:
                                        img_wh = _im.size
                                    break
                                except Exception:
                                    pass
                        if not img_wh:
                            lib_it = next((it for it in gif_index if it.get("name") == gname), None)
                            if lib_it and isinstance(lib_it.get("size"), list) and len(lib_it["size"]) == 2:
                                img_wh = tuple(lib_it["size"])
                        if img_wh and img_wh[0] > 0 and img_wh[1] > 0:
                            img_ratio = img_wh[0] / img_wh[1]
                            if (img_ratio > 1.15 and slot_ratio < 0.85) or (img_ratio < 0.85 and slot_ratio > 1.15):
                                errors.append(
                                    f"{cloc}: при fit='cover' ориентация {kind_lbl} ({img_wh[0]}x{img_wh[1]}) противоположна узкому/широкому слоту "
                                    f"({sl.get('aspect', '?')}, ratio={slot_ratio:.2f}) — кроп обрежет объект! Используй fit='contain' с edge_bg или переставь плашку в подходящий слот."
                                )
                            elif max(img_ratio / slot_ratio, slot_ratio / img_ratio) > 1.45:
                                warnings.append(
                                    f"{cloc}: при fit='cover' аспект {kind_lbl} ({img_wh[0]}x{img_wh[1]}) отличается от слота (ratio={slot_ratio:.2f}) более чем на 45% — проверь края."
                                )
                if sync_gifs_dir and gname in lib_names and not (sync_gifs_dir / gname / "f_0.png").is_file() and not card.get("prompt"):
                    copied = copy_gif_to_project(gname, sync_gifs_dir)
                    if copied:
                        print(f"[CACHE] Скопирован готовый ассет из библиотеки: {gname} -> {sync_gifs_dir}")
                elif gname not in lib_names and not card.get("prompt"):
                    warnings.append(f"{cloc}: ассет '{gname}' не найден в библиотеке и у него не задан prompt.")

        # Валидация оверлеев (штампы/мини-плашки/курсор)
        overlays = sc.get("overlays") or []
        non_cursor_overlays = [ov for ov in overlays if ov.get("type") != "cursor_click"]
        if len(non_cursor_overlays) > 2:
            warnings.append(f"{loc}: слишком много оверлеев ({len(non_cursor_overlays)}), рекомендуется до 2 на экран.")
        cursor_in_scene = 0
        for oi, ov in enumerate(overlays):
            if ov.get("type") == "cursor_click":
                cursor_in_scene += 1
                cursor_click_total += 1
                if sc.get("cta_platform_outro") or sc.get("id") == "cta":
                    errors.append(f"{loc}, оверлей {oi + 1}: cursor_click в финале не ставится (у Outro свой курсор).")
                if len(cards) < 1:
                    errors.append(f"{loc}, оверлей {oi + 1}: cursor_click требует хотя бы 1 карточку.")
                t_idx = int(ov.get("target", 0))
                if t_idx < 0 or t_idx >= len(cards):
                    errors.append(f"{loc}, оверлей {oi + 1}: неверный target={t_idx} для cursor_click (карточек: {len(cards)}).")
                if ov.get("effect") and ov.get("effect") not in ("both", "zoom", "accent"):
                    errors.append(f"{loc}, оверлей {oi + 1}: неверный effect='{ov.get('effect')}' (both/zoom/accent).")
                if ov.get("tone") and ov.get("tone") not in ("accent", "green", "yellow", "dark"):
                    errors.append(f"{loc}, оверлей {oi + 1}: неверный tone='{ov.get('tone')}' (accent/green/yellow/dark).")
                continue
            if ov.get("type") in ("arrow", "connector"):
                f_idx = ov.get("from")
                t_idx = ov.get("to")
                if f_idx is None or t_idx is None:
                    if ov.get("target") is not None:
                        t_target = int(ov.get("target", 0))
                        if t_target < 0 or t_target >= len(cards):
                            errors.append(f"{loc}, оверлей {oi + 1}: неверный target={t_target} для стрелки (карточек: {len(cards)}).")
                    else:
                        errors.append(f"{loc}, оверлей {oi + 1}: для стрелки укажи 'from' и 'to' (индексы карточек) или 'target'.")
                else:
                    f_idx = int(f_idx)
                    t_idx = int(t_idx)
                    if f_idx < 0 or f_idx >= len(cards) or t_idx < 0 or t_idx >= len(cards):
                        errors.append(f"{loc}, оверлей {oi + 1}: индексы from={f_idx}, to={t_idx} выходят за пределы карточек ({len(cards)}).")
                    if f_idx == t_idx:
                        errors.append(f"{loc}, оверлей {oi + 1}: стрелка from и to указывают на одну и ту же карточку ({f_idx}).")
                if ov.get("tone") and ov.get("tone") not in ("accent", "yellow", "dark", "white", "green"):
                    errors.append(f"{loc}, оверлей {oi + 1}: неверный tone='{ov.get('tone')}' для стрелки (accent/yellow/dark/white/green).")
                continue
            if ov.get("type") == "arrow_pointer":
                t_target = int(ov.get("target", 0))
                if t_target < 0 or t_target >= len(cards):
                    errors.append(f"{loc}, оверлей {oi + 1}: неверный target={t_target} для arrow_pointer (карточек: {len(cards)}).")
                if ov.get("tone") and ov.get("tone") not in ("accent", "yellow", "dark", "white", "green"):
                    errors.append(f"{loc}, оверлей {oi + 1}: неверный tone='{ov.get('tone')}' (accent/yellow/dark/white/green).")
                continue
            ov_txt = str(ov.get("text", ""))
            if emoji_re.search(ov_txt):
                errors.append(f"{loc}, оверлей {oi + 1}: обнаружен эмодзи «{ov_txt}».")
            for latin in re.findall(r"\b[A-Za-z]{2,}\b", ov_txt):
                if latin.upper() not in allowed_en:
                    errors.append(f"{loc}, оверлей {oi + 1}: английское слово '{latin}' в «{ov_txt}».")
        if cursor_in_scene > 1:
            warnings.append(f"{loc}: на одном экране не рекомендуется больше 1 cursor_click.")

        # Валидация леттеринга (нижний левый угол)
        let_cfg = sc.get("lettering")
        if let_cfg:
            let_txt = let_cfg.get("text", "") if isinstance(let_cfg, dict) else str(let_cfg)
            clean_let = let_txt.replace("*", "")
            if emoji_re.search(clean_let):
                errors.append(f"{loc}, леттеринг: обнаружен эмодзи в «{clean_let}».")
            for latin in re.findall(r"\b[A-Za-z]{2,}\b", clean_let):
                if latin.upper() not in allowed_en:
                    errors.append(f"{loc}, леттеринг: английское слово '{latin}' в «{clean_let}».")
            if len(re.findall(r"[a-zа-яё0-9-]+", clean_let, re.I)) > 6:
                warnings.append(f"{loc}, леттеринг длиннее 6 слов — сделай короче для быстрой считываемости.")
            for prev_idx, prev_txt in seen_texts:
                if has_meaning_overlap(clean_let, prev_txt):
                    errors.append(f"{loc}, леттеринг «{clean_let}» дублирует плашку {prev_idx + 1} («{prev_txt}»).")

        # Проверка темпа событий (каждую ~1 сек)
        dur_f = int(sc.get("end", 0)) - int(sc.get("start", 0))
        if dur_f > 60 and len(cards) == 1 and not any(c.get("idle", True) for c in cards):
            warnings.append(f"{loc}: длительность >2с с 1 статичной карточкой — добавь idle или вторую фазу/элемент.")

    # Проверка плотности и переносов субтитров (L048: строго максимум 2 строки)
    captions = plan.get("captions") or []
    for ci, cap in enumerate(captions):
        lns = cap.get("lines") or []
        if len(lns) > 2:
            errors.append(f"Субтитры {ci + 1}: содержит {len(lns)} строк (по уроку L048 строго максимум 2 строки): {lns}")
        for li, ln in enumerate(lns):
            toks = ln.strip().split()
            if len(toks) == 1 and len(lns) >= 2 and _is_no_hang_word(toks[0]):
                warnings.append(f"Субтитры {ci + 1}, строка {li + 1}: одинокое служебное слово «{toks[0]}» на строке.")
            if toks and (li < len(lns) - 1 or ci < len(captions) - 1) and _is_no_hang_word(toks[-1]):
                warnings.append(f"Субтитры {ci + 1}, строка {li + 1}: висячее служебное слово «{toks[-1]}» на конце.")

    # Проверка штампов (L049: не лепить близко к субтитрам и использовать строго умеренно)
    stamp_total = sum(
        1 for sc in screens
        for ov in sc.get("overlays", [])
        if ov.get("type") == "stamp"
    )
    if stamp_total > 2:
        warnings.append(f"Слишком много плашек-печатей stamp ({stamp_total}); по уроку L049 штампы используются строго умеренно (максимум 1–2 на ролик).")

    if cursor_click_total > 4:
        warnings.append(f"Слишком много акцентов cursor_click в теле ролика ({cursor_click_total}); рекомендуется 2–4 на ролик, чтобы не перебарщивать.")

    arrow_total = sum(
        1 for sc in screens
        for ov in sc.get("overlays", [])
        if ov.get("type") in ("arrow", "connector", "arrow_pointer")
    )
    if arrow_total > 2:
        warnings.append(
            f"Слишком много стрелок в ролике ({arrow_total} шт). "
            f"Стрелки должны использоваться строго в меру (максимум 1–2 сцены на ролик) "
            f"и только там, где есть реальная логическая связка («Шаг 1 -> Шаг 2», «Было -> Стало», «Причина -> Следствие»). "
            f"Запрещено спамить стрелками во всех сценах подряд."
        )

    # 2. Проверка количества визуальных ассетов (мягкое предупреждение без блокировки сборки)
    total_gifs = sum(1 for sc in screens for c in sc.get("cards", []) if c.get("type") in ("gif", "image"))
    total_videos = sum(1 for sc in screens for c in sc.get("cards", []) if c.get("type") == "video")
    prod = ds.get("production", {})
    has_gif_cfg = prod.get("gif_count") is not None or prod.get("gif_percent") is not None
    if not total_gifs and not total_videos and not has_gif_cfg:
        errors.append("Добавьте хотя бы одну GIF-вставку, картинку или видео, которое поясняет сценарий.")
    elif total_gifs > 14:
        warnings.append(
            f"Много визуальных вставок GIF/картинок ({total_gifs} шт, обычно достаточно до 12–14). "
            f"Сборка продолжена без блокировки."
        )

    from platform_cta import _load_release_meta
    release_meta_sv = _load_release_meta(project_dir) if project_dir is not None else {}
    sv_cfg = plan.get("speaker_video") or release_meta_sv.get("speaker_video") or {}
    has_speaker_video = isinstance(sv_cfg, dict) and bool(sv_cfg.get("enabled"))

    # 3. Проверка рукописного леттеринга для Tactile Kinetic (при реальном видео нижняя зона занята видео)
    is_explainer = False
    if project_dir:
        is_explainer = (project_dir / "src" / "scenes" / "RailScenes.tsx").exists() or (project_dir / "remotion.config.ts").exists()
    if not is_explainer and str(plan.get("template", "")).lower() != "explainer" and ds.get("card_defaults", {}).get("hand_lettering", True):
        if not has_speaker_video:
            lettering_count = sum(
                1 for sc in screens
                if sc.get("lettering") and str((sc.get("lettering").get("text") if isinstance(sc.get("lettering"), dict) else sc.get("lettering"))).strip()
            )
            if lettering_count < min(2, len(screens)):
                errors.append(
                    f"В формате Tactile Kinetic найдено всего {lettering_count} сцен с рукописным леттерингом (поле 'lettering'). "
                    f"Обязательно добавь рукописные акценты Caveat минимум в 2–4 сценах слева от персонажа "
                    f"(например: {{'text': 'Считаем\\nбез мифов', 'at': 18, 'arrow': 'none'}})."
                )
        for si_lbl, sc in enumerate(screens):
            for ci_card, c in enumerate(sc.get("cards", [])):
                if c.get("type") == "code" and str(c.get("text") or "").strip() and not (c.get("icon") or c.get("icons") or c.get("num") or c.get("kpi")):
                    errors.append(
                        f"Экран {si_lbl + 1}, плашка {ci_card + 1}: текстовая плашка без иконки ('icon'). Добавь подходящую Lucide-иконку (например: 'sparkles', 'star', 'crown')."
                    )

    _validate_editorial_quality(plan, screens, ds, is_calibration, errors, warnings)

    # 4. Проверка иконок нейросетей и сервисов
    ai_keywords = {"чатгпт", "chatgpt", "gpt", "claude", "клод", "deepseek", "дипсик", "qwen", "квен", "kimi", "кими", "notion", "ноушен", "telegram", "телеграм"}
    has_ai_mention = any(any(kw in c.get("text", "").lower() for kw in ai_keywords) for sc in screens for c in sc.get("cards", []))
    has_icons = any(c.get("icon") or c.get("icons") for sc in screens for c in sc.get("cards", []))
    if has_ai_mention and not has_icons:
        warnings.append(
            "В карточках упоминаются AI-сервисы, но не найдены фирменные логотипы нейросетей. "
            "Рекомендуется добавить векторные логотипы через icon='claude' или icons=['claude', 'gpt']."
        )

    if lessons:
        print(f"[INFO] Проверено с учетом {len(lessons)} правил из memory/lessons.json (design v{ds.get('version', '1.0')}).")
    return errors, warnings


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Build or validate scene-plan.json")
    parser.add_argument("slug", help="Reel slug or path to build dir")
    parser.add_argument("--init", action="store_true", help="Generate scaffold scene-plan.json from words.json")
    parser.add_argument("--validate", action="store_true", help="Validate existing scene-plan.json")
    parser.add_argument("--sync-gifs", action="store_true", help="Copy matching GIFs from library into project assets/gifs/")
    args = parser.parse_args()

    slug_path = Path(args.slug)
    if slug_path.is_dir():
        proj_dir = slug_path
        assets_dir = proj_dir.parent if proj_dir.name == "build" else proj_dir
    else:
        proj_dir = resolve_build_dir(args.slug) or (ROOT_DIR / "reels" / args.slug)
        assets_dir = resolve_assets_dir(args.slug)

    if not proj_dir.exists():
        print(f"[ERR] Проект '{args.slug}' не найден.")
        sys.exit(1)

    plan_file = proj_dir / "scene-plan.json"
    if args.init:
        plan = build_scaffold_plan(proj_dir, assets_dir)
        dests = [plan_file]
        if assets_dir and assets_dir != proj_dir:
            dests.append(assets_dir / "scene-plan.json")
        write_split_plan(plan, dests)
        print(f"[OK] Сгенерирован каркас scene-plan.json: {plan_file} ({len(plan['screens'])} экранов, {len(plan.get('captions', []))} фраз в captions.json)")

    if args.validate or not args.init:
        if assets_dir and assets_dir != proj_dir and (assets_dir / "scene-plan.json").is_file():
            plan_file = assets_dir / "scene-plan.json"
        if not plan_file.is_file():
            print(f"[ERR] Не найден файл {plan_file}")
            sys.exit(1)
        plan = hydrate_plan_captions(json.loads(plan_file.read_text(encoding="utf-8")), plan_file, proj_dir)
        gifs_target = (assets_dir / "gifs") if (args.sync_gifs and assets_dir) else None
        errs, warns = validate_plan(plan, sync_gifs_dir=gifs_target, project_dir=proj_dir)
        for w in warns:
            print(f"[WARN] {w}")
        if errs:
            print("\n[ERR] Ошибки в scene-plan.json:")
            for e in errs:
                print(f"  - {e}")
            sys.exit(1)
        print(f"[OK] scene-plan.json прошел проверку ({len(plan.get('screens', []))} экранов).")
