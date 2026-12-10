#!/usr/bin/env python3
"""render_cache.py - Посценное инкрементальное кэширование и аппаратный профиль рендера."""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import platform as py_platform
import shutil
import subprocess
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
CACHE_SCHEMA_VERSION = "sc_v2"


def detect_hardware_profile() -> dict:
    """Определяет число ядер, RAM и безопасный параллелизм для Mac и слабых ПК."""
    cpus = max(1, os.cpu_count() or 2)
    mem_gb = 8.0
    try:
        if hasattr(os, "sysconf") and "SC_PAGE_SIZE" in os.sysconf_names and "SC_PHYS_PAGES" in os.sysconf_names:
            mem_gb = (os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES")) / (1024 ** 3)
    except Exception:
        pass
    is_mac = py_platform.system() == "Darwin"

    env_conc = os.environ.get("FLOW_REMOTION_CONCURRENCY", "").strip()
    if env_conc.isdigit() and int(env_conc) > 0:
        remotion_conc = max(1, min(12, int(env_conc)))
    elif mem_gb <= 9 or cpus <= 4:
        remotion_conc = 2
    elif cpus >= 10 and mem_gb >= 24:
        remotion_conc = 6
    elif cpus >= 8 and mem_gb >= 14:
        remotion_conc = 4
    else:
        remotion_conc = 3

    env_workers = os.environ.get("FLOW_RENDER_WORKERS", "").strip()
    if env_workers.isdigit() and int(env_workers) > 0:
        tactile_workers = max(1, min(8, int(env_workers)))
    elif mem_gb <= 9 or cpus <= 4:
        tactile_workers = 2
    elif cpus >= 10 and mem_gb >= 24:
        tactile_workers = 5
    elif cpus >= 8 and mem_gb >= 14:
        tactile_workers = 4
    else:
        tactile_workers = 3

    x264_preset = os.environ.get("FLOW_X264_PRESET", "").strip() or (
        "veryfast" if (cpus <= 4 or mem_gb <= 9) else "fast"
    )
    return {
        "cpus": cpus,
        "mem_gb": round(mem_gb, 1),
        "is_mac": is_mac,
        "remotion_concurrency": remotion_conc,
        "tactile_workers": tactile_workers,
        "x264_preset": x264_preset,
    }


def _file_sig(p: Path) -> str:
    if not p.is_file():
        return "missing"
    data = p.read_bytes()
    return f"{len(data)}:{hashlib.sha256(data).hexdigest()[:12]}"


def _hash_files(paths: list[Path]) -> str:
    h = hashlib.sha256()
    for p in paths:
        if p.is_file():
            h.update(str(p.name).encode("utf-8"))
            h.update(b":")
            h.update(p.read_bytes())
            h.update(b"\n")
    return h.hexdigest()[:16]


def _extract_js_json(scene_data_text: str, var_name: str):
    marker = f"window.{var_name} = "
    idx = scene_data_text.find(marker)
    if idx < 0:
        return None
    start = idx + len(marker)
    end = scene_data_text.find(";\n", start)
    if end < 0:
        end = scene_data_text.rfind(";")
    raw = scene_data_text[start:end].strip()
    return json.loads(raw)


def _media_sig_for_cards(build_dir: Path, cards: list[dict], *, is_explainer: bool = False) -> list[str]:
    sigs: list[str] = []
    gif_root = build_dir / ("public/gifs" if is_explainer else "assets/gifs")
    for card in cards or []:
        ctype = card.get("type")
        if ctype in ("gif", "image"):
            gname = str(card.get("name") or "")
            gdir = gif_root / gname
            if gdir.is_dir():
                frames = sorted(gdir.glob("f_*.png"))
                sigs.append(f"g:{gname}:{len(frames)}:{_file_sig(frames[0]) if frames else '0'}")
        elif ctype == "video":
            fdir = card.get("frames_dir") or card.get("video_file") or ""
            p = build_dir / ("public" if is_explainer else "") / str(fdir)
            if p.is_dir():
                items = sorted(p.glob("f_*.*"))
                sigs.append(f"v:{fdir}:{len(items)}:{_file_sig(items[0]) if items else '0'}")
            elif p.is_file():
                sigs.append(f"vf:{fdir}:{_file_sig(p)}")
    return sigs


def _prune_cache(cache_dir: Path, keep_paths: set[Path], max_extra: int = 48) -> None:
    if not cache_dir.is_dir():
        return
    all_mp4 = [p for p in cache_dir.glob("*.mp4") if p.is_file()]
    extras = [p for p in all_mp4 if p.resolve() not in keep_paths]
    if len(extras) <= max_extra:
        return
    extras.sort(key=lambda p: p.stat().st_mtime, reverse=True)
    for stale in extras[max_extra:]:
        try:
            stale.unlink()
        except OSError:
            pass


def build_tactile_segments(
    build_dir: Path,
    platform: str,
    encoder_sig: str,
    concat_out: str,
) -> dict:
    """Строит манифест посценных сегментов для Tactile Kinetic с SHA-256 хэшами."""
    scene_data_path = build_dir / "src" / "scene_data.js"
    if not scene_data_path.is_file():
        raise FileNotFoundError(f"Не найден {scene_data_path}")
    raw_js = scene_data_path.read_text(encoding="utf-8")
    plan = _extract_js_json(raw_js, "SCENE_PLAN") or {}
    char_cfg = _extract_js_json(raw_js, "CHAR_CONFIG") or {}
    mouth_env = _extract_js_json(raw_js, "MOUTH_ENVELOPE") or {}
    platform_cta = _extract_js_json(raw_js, "PLATFORM_CTA") or {}

    plat_key = platform if platform in platform_cta else ("other" if platform in ("youtube", "tiktok") and "other" in platform_cta else platform)
    plat_cta = platform_cta.get(plat_key) if isinstance(platform_cta, dict) else None

    screens = [dict(sc) for sc in (plan.get("screens") or [])]
    if plat_cta and plat_cta.get("disable_outro"):
        screens = [sc for sc in screens if not (sc.get("cta_platform_outro") or sc.get("id") == "cta" or sc.get("scene") == "Outro")]
        if screens and plat_cta.get("duration_frames"):
            screens[-1]["end"] = int(plat_cta["duration_frames"])
    elif plat_cta and plat_cta.get("append_outro") and screens:
        start_f = int(plat_cta.get("outro_start_frame") or screens[-1].get("end") or 0)
        end_f = max(start_f + 45, int(plat_cta.get("duration_frames") or start_f))
        screens[-1]["end"] = start_f
        screens.append({
            "id": "cta",
            "label": f"{len(screens) + 1:02d} · финал",
            "start": start_f,
            "end": end_f,
            "bg": "paper",
            "layout": "cta",
            "cards": [{"type": "code", "text": ""}],
            "overlays": [],
            "lettering": None,
            "cta_platform_outro": True,
        })
    elif plat_cta and not plat_cta.get("disable_outro") and screens:
        last = screens[-1]
        if last.get("cta_platform_outro") or last.get("id") == "cta" or last.get("scene") == "Outro":
            last["end"] = max(int(last.get("end") or 0), int(plat_cta.get("duration_frames") or 0))

    raw_caps = (
        plat_cta.get("captions")
        if (plat_cta and isinstance(plat_cta.get("captions"), list) and plat_cta.get("captions"))
        else (plan.get("captions") or [])
    )

    core_sig = _hash_files([
        build_dir / "index.html",
        build_dir / "src" / "engine.js",
        build_dir / "src" / "theme.js",
        build_dir / "src" / "theme_tokens.js",
        build_dir / "src" / "style.css",
        build_dir / "src" / "components.js",
        build_dir / "src" / "components_ru.js",
        build_dir / "src" / "plan_runner.js",
    ])

    avatar_sigs: list[str] = []
    for folder in (build_dir / "assets/avatar", build_dir / "assets/profiles", build_dir / "char/sprites"):
        if folder.is_dir():
            for img in sorted(folder.glob("*.png"))[:40]:
                avatar_sigs.append(f"{folder.name}/{img.name}:{_file_sig(img)}")
            for img in sorted(folder.glob("*.jpg"))[:10]:
                avatar_sigs.append(f"{folder.name}/{img.name}:{_file_sig(img)}")

    mouth_arr = mouth_env.get("mouth") if isinstance(mouth_env, dict) else []
    shapes_arr = mouth_env.get("shapes") if isinstance(mouth_env, dict) else []
    mouth_tail = (plat_cta.get("mouth_tail") or []) if isinstance(plat_cta, dict) else []
    voice_start_f = int((plat_cta or {}).get("voice_start_frame") or 0)
    bg_trans = plan.get("background_transition") or "cut"
    cta_cfg = plan.get("cta") or {}
    total_dur = int((plat_cta or {}).get("duration_frames") or plan.get("duration_frames") or (screens[-1]["end"] if screens else 0))

    cache_dir = build_dir / "out" / ".scene_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    segments = []
    keep_paths: set[Path] = set()

    for idx, sc in enumerate(screens):
        f0 = int(sc.get("start", 0))
        f1 = int(sc.get("end", 0))
        if f1 <= f0:
            continue
        is_cta_scene = bool(sc.get("cta_platform_outro") or sc.get("id") == "cta" or sc.get("scene") == "Outro")
        # Не-CTA сцены до границы voice_start_f идентичны между instagram, other и clean — делим общий кэш!
        shares_body = not is_cta_scene and (not plat_cta or f1 <= voice_start_f or plat_cta.get("disable_outro"))
        caps_slice = [c for c in raw_caps if int(c.get("end", 0)) >= f0 and int(c.get("f", 0)) <= f1]
        m_slice = mouth_arr[f0:f1] if isinstance(mouth_arr, list) else []
        sh_slice = shapes_arr[f0:f1] if isinstance(shapes_arr, list) else []
        tail_slice = (
            mouth_tail[max(0, f0 - voice_start_f):max(0, f1 - voice_start_f)]
            if (mouth_tail and f1 > voice_start_f)
            else []
        )

        # Шапка зависит только от текущей и предыдущей секции (ролл заголовка при входе), а не от будущих CTA-сцен
        prev_sc = screens[idx - 1] if idx > 0 else None
        header_sig = (
            (prev_sc.get("label"), prev_sc.get("bg")) if prev_sc else None,
            (sc.get("label"), sc.get("bg")),
        )
        neighbor_bg = None
        if bg_trans != "cut":
            neighbor_bg = (
                screens[idx - 1].get("bg") if idx > 0 else None,
                screens[idx + 1].get("bg") if idx + 1 < len(screens) else None,
            )

        payload = {
            "v": CACHE_SCHEMA_VERSION,
            "enc": encoder_sig,
            "core": core_sig,
            "scope": "body" if shares_body else plat_key,
            "idx": idx,
            "from": f0,
            "to": f1,
            "total_dur": total_dur if is_cta_scene else 0,
            "bg_trans": bg_trans,
            "neighbor_bg": neighbor_bg,
            "scene": sc,
            "caps": caps_slice,
            "mouth": m_slice,
            "shapes": sh_slice,
            "tail": tail_slice,
            "char_cfg": char_cfg,
            "speaker_video_enabled": bool((plan.get("speaker_video") or {}).get("enabled")),
            "cta_cfg": cta_cfg if is_cta_scene else None,
            "header": header_sig,
            "media": _media_sig_for_cards(build_dir, sc.get("cards") or [], is_explainer=False),
            "avatars": avatar_sigs,
        }
        digest = hashlib.sha256(
            json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        ).hexdigest()[:20]
        sid = str(sc.get("id") or f"s{idx + 1}").replace("/", "_")
        out_rel = f"out/.scene_cache/{sid}_{digest}.mp4"
        keep_paths.add((build_dir / out_rel).resolve())
        segments.append({
            "id": sid,
            "from": f0,
            "to": f1,
            "out": out_rel,
            "hash": digest,
        })

    _prune_cache(cache_dir, keep_paths)
    return {
        "platform": platform,
        "encoder_sig": encoder_sig,
        "concat_out": concat_out,
        "segments": segments,
    }


def build_explainer_segments(
    build_dir: Path,
    platform: str,
    encoder_sig: str,
) -> dict:
    """Строит посценные сегменты (по главам timeline.json) для Explainer Rail (Remotion)."""
    tl_path = build_dir / "src" / "timeline.json"
    if not tl_path.is_file():
        raise FileNotFoundError(f"Не найден {tl_path}")
    tl = json.loads(tl_path.read_text(encoding="utf-8"))
    fps = int(tl.get("fps") or 30)
    plat_cta = (tl.get("platform_cta") or {}).get(platform) if platform != "instagram" else None
    dur = float((plat_cta or {}).get("duration") or tl.get("duration") or 0)
    total_frames = max(1, int(round(dur * fps)))

    chapters = [dict(c) for c in (tl.get("chapters") or [])]
    if plat_cta and plat_cta.get("disable_outro"):
        chapters = [c for c in chapters if c.get("id") != "cta" and c.get("scene") != "Outro"]
    elif plat_cta and plat_cta.get("append_outro"):
        chapters.append({
            "id": "cta",
            "label": "финал",
            "scene": "Outro",
            "start": float(plat_cta.get("outro_start") or 0),
            "end": dur,
            "bg": plat_cta.get("outro_bg") or "paper",
        })

    bg_trans = tl.get("background_transition") or "cut"
    src_files = sorted((build_dir / "src").rglob("*.ts")) + sorted((build_dir / "src").rglob("*.tsx"))
    core_sig = _hash_files(src_files)
    mouth_path = build_dir / "src" / "mouth_envelope.json"
    mouth_data = json.loads(mouth_path.read_text(encoding="utf-8")) if mouth_path.is_file() else {}
    mouth_arr = mouth_data.get("mouth") if isinstance(mouth_data, dict) else []
    groups = (plat_cta.get("groups") if plat_cta else None) or tl.get("groups") or []
    words = (plat_cta.get("words") if plat_cta else None) or tl.get("words") or []
    mouth_tail = (plat_cta.get("mouth_tail") or []) if plat_cta else []
    voice_start_f = int((plat_cta or {}).get("voice_start_frame") or 0)
    rail_labels = [c.get("label") for c in chapters if c.get("id") != "cta" and c.get("scene") != "Outro"]

    pub_dir = build_dir / "public"
    avatar_sigs = []
    for pat in ("avatar_mouth_*.png", "pose*.png", "profiles/*"):
        for f in sorted(pub_dir.glob(pat))[:40]:
            if f.is_file():
                avatar_sigs.append(f"{f.name}:{_file_sig(f)}")
    sv_tl = tl.get("speaker_video") if isinstance(tl.get("speaker_video"), dict) else None
    plat_sv_file = (plat_cta or {}).get("speaker_file") or (sv_tl.get("file") if sv_tl else "")

    cache_dir = build_dir / "out" / ".scene_cache"
    cache_dir.mkdir(parents=True, exist_ok=True)
    segments = []
    keep_paths: set[Path] = set()

    # Формируем строго смежные целочисленные диапазоны [f0, f1), покрывающие 0..total_frames без дыр
    boundaries = []
    for idx, ch in enumerate(chapters):
        f0 = 0 if idx == 0 else boundaries[-1][1]
        if idx == len(chapters) - 1:
            f1 = total_frames
        else:
            raw_end = int(round(float(ch.get("end", 0)) * fps))
            f1 = max(f0, min(total_frames, raw_end))
        boundaries.append((f0, f1, ch))

    for idx, (f0, f1, ch) in enumerate(boundaries):
        if f1 <= f0:
            continue
        is_cta = ch.get("id") == "cta" or ch.get("scene") == "Outro"
        t0, t1 = f0 / fps, f1 / fps
        ch_groups = [g for g in groups if float(g.get("end", 0)) >= t0 - 0.1 and float(g.get("start", 0)) <= t1 + 0.1]
        ch_words = [w for w in words if t0 - 0.25 <= float(w.get("s", 0)) <= t1 + 0.25]
        m_slice = mouth_arr[f0:f1] if isinstance(mouth_arr, list) else []
        tail_slice = (
            mouth_tail[max(0, f0 - voice_start_f):max(0, f1 - voice_start_f)]
            if (mouth_tail and f1 > voice_start_f)
            else []
        )
        # Если переходы плавные (не cut), включаем соседние главы в хэш для 100% бесшовности
        neighbors = None
        if bg_trans != "cut":
            neighbors = (
                chapters[idx - 1] if idx > 0 else None,
                chapters[idx + 1] if idx + 1 < len(chapters) else None,
            )
        shares_body = not is_cta and (not plat_cta or f1 <= voice_start_f or plat_cta.get("disable_outro"))
        eff_sv_file = ((sv_tl.get("file") if sv_tl else "") if shares_body else plat_sv_file) if sv_tl else ""
        eff_sv_path = (pub_dir / eff_sv_file) if eff_sv_file else None
        eff_sv_sig = _file_sig(eff_sv_path) if (eff_sv_path and eff_sv_path.is_file()) else ""
        payload = {
            "v": CACHE_SCHEMA_VERSION,
            "tpl": "explainer",
            "enc": encoder_sig,
            "core": core_sig,
            "scope": "body" if shares_body else platform,
            "idx": idx,
            "from": f0,
            "to": f1,
            "bg_trans": bg_trans,
            "chapter": ch,
            "neighbors": neighbors,
            "rail_labels": rail_labels,
            "handle": tl.get("handle"),
            "cta": tl.get("cta") if is_cta else None,
            "cta_word": tl.get("cta_word") if is_cta else None,
            "cta_other": tl.get("cta_other") if is_cta else None,
            "speaker_video": sv_tl,
            "speaker_file": eff_sv_file,
            "speaker_sig": eff_sv_sig,
            "char_sched": tl.get("character_schedule"),
            "cal_poses": tl.get("calibrated_poses"),
            "groups": ch_groups,
            "words": ch_words,
            "mouth": m_slice,
            "tail": tail_slice,
            "media": _media_sig_for_cards(build_dir, ch.get("cards") or [], is_explainer=True),
            "avatars": avatar_sigs,
        }
        digest = hashlib.sha256(
            json.dumps(payload, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        ).hexdigest()[:20]
        sid = str(ch.get("id") or f"ch{idx + 1}").replace("/", "_")
        out_rel = f"out/.scene_cache/{sid}_{digest}.mp4"
        out_abs = build_dir / out_rel
        keep_paths.add(out_abs.resolve())
        cached = out_abs.is_file() and out_abs.stat().st_size > 1024
        segments.append({
            "id": sid,
            "from": f0,
            "to": f1,
            "out": out_rel,
            "hash": digest,
            "cached": cached,
        })

    _prune_cache(cache_dir, keep_paths)
    return {
        "platform": platform,
        "total_frames": total_frames,
        "encoder_sig": encoder_sig,
        "segments": segments,
    }


def audio_sig(voice_path: Path, cues_path: Path, music_name: str, build_dir: Path) -> str:
    h = hashlib.sha256()
    h.update(f"v:{_file_sig(voice_path)}|c:{_file_sig(cues_path)}|m:{music_name}".encode("utf-8"))
    if cues_path.is_file():
        h.update(cues_path.read_bytes())
    rs = build_dir / "release-style.json"
    if rs.is_file():
        h.update(_file_sig(rs).encode("utf-8"))
    return h.hexdigest()[:20]


def main() -> int:
    ap = argparse.ArgumentParser(description="Scene-level render cache helper")
    sub = ap.add_subparsers(dest="cmd", required=True)

    sub.add_parser("profile", help="Print detected hardware profile as JSON")

    p_tac = sub.add_parser("tactile-manifest", help="Generate Tactile Kinetic scene segments manifest")
    p_tac.add_argument("build_dir")
    p_tac.add_argument("--platform", default="instagram")
    p_tac.add_argument("--encoder-sig", required=True)
    p_tac.add_argument("--concat-out", required=True)
    p_tac.add_argument("--out-manifest", required=True)

    p_exp = sub.add_parser("explainer-manifest", help="Generate Explainer Rail chapter segments manifest")
    p_exp.add_argument("build_dir")
    p_exp.add_argument("--platform", default="instagram")
    p_exp.add_argument("--encoder-sig", required=True)
    p_exp.add_argument("--out-manifest", required=True)

    p_aud = sub.add_parser("audio-sig", help="Compute audio mix cache signature")
    p_aud.add_argument("build_dir")
    p_aud.add_argument("--voice", required=True)
    p_aud.add_argument("--cues", required=True)
    p_aud.add_argument("--music", default="")

    args = ap.parse_args()
    if args.cmd == "profile":
        print(json.dumps(detect_hardware_profile()))
        return 0
    if args.cmd == "tactile-manifest":
        data = build_tactile_segments(Path(args.build_dir).resolve(), args.platform, args.encoder_sig, args.concat_out)
        Path(args.out_manifest).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        return 0
    if args.cmd == "explainer-manifest":
        data = build_explainer_segments(Path(args.build_dir).resolve(), args.platform, args.encoder_sig)
        Path(args.out_manifest).write_text(json.dumps(data, ensure_ascii=False, indent=2), encoding="utf-8")
        return 0
    if args.cmd == "audio-sig":
        print(audio_sig(Path(args.voice), Path(args.cues), args.music, Path(args.build_dir).resolve()))
        return 0
    return 1


if __name__ == "__main__":
    sys.exit(main())
