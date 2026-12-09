import json
import re
import pathlib

root = pathlib.Path(__file__).resolve().parent.parent
cfg = json.loads((root / "script.json").read_text(encoding="utf-8"))

norm = lambda t: re.sub(r"[^a-zа-яё0-9]", "", t.lower())

# Chapter timing definitions matching the template's 68s duration:
chapter_times = [
    {"id": "hook", "label": "Интро", "scene": "Hook", "start": 0.0, "end": 9.03},
    {"id": "script", "label": "Сценарий", "scene": "ScriptDoc", "start": 9.03, "end": 13.55},
    {"id": "voice", "label": "Озвучка", "scene": "Voice", "start": 13.55, "end": 17.35},
    {"id": "timings", "label": "Тайминги", "scene": "Timings", "start": 17.35, "end": 21.87},
    {"id": "rail", "label": "Таймлайн", "scene": "Rail", "start": 21.87, "end": 26.13},
    {"id": "captions", "label": "Субтитры", "scene": "CaptionDemo", "start": 26.13, "end": 31.75},
    {"id": "cards", "label": "Карточки", "scene": "Cards", "start": 31.75, "end": 37.35},
    {"id": "motion", "label": "Анимация", "scene": "Motion", "start": 37.35, "end": 42.63},
    {"id": "sound", "label": "Саунд", "scene": "Sound", "start": 42.63, "end": 47.29},
    {"id": "render", "label": "Рендер", "scene": "Render", "bg": "dark", "start": 47.29, "end": 51.69},
    {"id": "recap", "label": "Финал", "scene": "Recap", "start": 51.69, "end": 59.01},
    {"id": "cta", "label": "Подписка", "scene": "Outro", "start": 59.01, "end": 68.0}
]

toks = []
for ci, ch_def in enumerate(chapter_times):
    ch_cfg = cfg["chapters"][ci]
    kws = {norm(k) for k in ch_cfg.get("keywords", [])}
    raw_words = ch_cfg["text"].split()
    n_words = len(raw_words)
    ch_start = ch_def["start"]
    ch_end = ch_def["end"]
    available_time = (ch_end - ch_start) - 0.5
    time_per_word = available_time / max(1, n_words)
    
    cur_t = ch_start + 0.15
    for idx, w in enumerate(raw_words):
        # Add slight extra time for punctuation
        pause = 0.15 if re.search(r"[.,!?:;]$", w) else 0.0
        dur = max(0.2, min(0.65, time_per_word * 0.95))
        s = round(cur_t, 2)
        e = round(cur_t + dur, 2)
        toks.append({
            "w": w,
            "ch": ci,
            "kw": norm(w) in kws,
            "s": s,
            "e": e
        })
        cur_t += dur + 0.05 + pause

# Build caption groups (break on punctuation, or max 3-4 words, or max 24 chars)
groups = []
cur = []
for i, t in enumerate(toks):
    cur.append(t)
    last = (i == len(toks) - 1)
    ch_changed = not last and toks[i + 1]["ch"] != t["ch"]
    punct = bool(re.search(r"[.,!?;:]$", t["w"]))
    too_long = len(cur) >= 3 or (sum(len(x["w"]) + 1 for x in cur) > 17)
    
    if last or punct or too_long or ch_changed:
        groups.append({
            "start": cur[0]["s"],
            "end": cur[-1]["e"],
            "ch": t["ch"],
            "words": [{"w": x["w"], "s": x["s"], "kw": x["kw"]} for x in cur]
        })
        cur = []

# Extend group ends so there is no flicker between phrases
for i in range(len(groups) - 1):
    groups[i]["end"] = groups[i + 1]["start"]
if groups:
    groups[-1]["end"] = round(groups[-1]["end"] + 1.2, 2)

out = {
    "fps": 30,
    "duration": 68.0,
    "handle": cfg["handle"],
    "cta_word": cfg.get("cta_word", "ШАБЛОН"),
    "chapters": chapter_times,
    "groups": groups,
    "words": [{"w": t["w"], "s": t["s"], "ch": t["ch"]} for t in toks]
}

(root / "src/timeline.json").write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding="utf-8")
print(f"Successfully generated Russian timeline with {len(toks)} words and {len(groups)} caption groups.")
