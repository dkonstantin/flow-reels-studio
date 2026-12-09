"""Merge script.json + out/words.json -> src/timeline.json (chapters, caption groups, keyword flags)."""
import json, re, pathlib, difflib
root = pathlib.Path(__file__).resolve().parent.parent
cfg = json.loads((root / "script.json").read_text())
asr = json.loads((root / "out/words.json").read_text())
norm = lambda t: re.sub(r"[^a-zа-яё0-9]", "", t.lower())

# script tokens with chapter index (the script text is the source of truth for spelling)
toks = []
for ci, ch in enumerate(cfg["chapters"]):
    kws = {norm(k) for k in ch.get("keywords", [])}
    for t in ch["text"].split():
        toks.append({"w": t, "ch": ci, "kw": norm(t) in kws})

# align script tokens to ASR tokens, then interpolate any unmatched timings
sm = difflib.SequenceMatcher(a=[norm(t["w"]) for t in toks], b=[norm(w["w"]) for w in asr], autojunk=False)
for a, b, n in sm.get_matching_blocks():
    for k in range(n):
        toks[a + k]["s"], toks[a + k]["e"] = asr[b + k]["s"], asr[b + k]["e"]
for i, t in enumerate(toks):
    if "s" not in t:
        prev = next((toks[j]["e"] for j in range(i - 1, -1, -1) if "e" in toks[j]), 0.0)
        nxt = next((toks[j]["s"] for j in range(i + 1, len(toks)) if "s" in toks[j]), prev + 0.3)
        t["s"], t["e"] = prev, max(prev + 0.1, nxt)

# caption groups: break on punctuation or after 4 words or at chapter change
groups, cur = [], []
for i, t in enumerate(toks):
    cur.append(t)
    last = i == len(toks) - 1
    if last or re.search(r"[.,!?;:]$", t["w"]) or len(cur) >= 4 or sum(len(x["w"]) + 1 for x in cur) + len(toks[i + 1]["w"] if not last else "") > 24 or toks[i + 1]["ch"] != t["ch"]:
        groups.append({"start": cur[0]["s"], "end": cur[-1]["e"], "ch": t["ch"],
                       "words": [{"w": x["w"], "s": x["s"], "kw": x["kw"]} for x in cur]})
        cur = []
for g, nx in zip(groups, groups[1:] + [None]):   # hold each group until the next starts
    g["end"] = nx["start"] if nx else g["end"] + 1.0

vo_end = toks[-1]["e"]
chapters = []
for ci, ch in enumerate(cfg["chapters"]):
    first = next(t for t in toks if t["ch"] == ci)
    chapters.append({"id": ch["id"], "label": ch["label"], "scene": ch["scene"], "start": max(0, first["s"] - 0.15)})
for c, nx in zip(chapters, chapters[1:] + [None]):
    c["end"] = nx["start"] if nx else vo_end + 3.0
out = {"fps": 30, "duration": round(vo_end + 3.0, 2), "handle": cfg["handle"], "cta_word": cfg.get("cta_word", "EDITOR"),
       "chapters": chapters, "groups": groups, "words": [{"w": t["w"], "s": t["s"], "ch": t["ch"]} for t in toks]}
(root / "src/timeline.json").write_text(json.dumps(out, indent=1))
print("duration", out["duration"], "chapters", [(c["id"], round(c["start"], 2)) for c in chapters])
