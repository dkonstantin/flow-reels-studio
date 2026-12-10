#!/usr/bin/env python3
"""prepare_explainer_build.py - Собирает timeline.json, mouth_envelope.json и audio_mix.wav для Explainer Rail из scene-plan.json."""

import json
import re
import shutil
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "scripts"))
from audio_mixer import build_sfx_track, mix_audio
from studio_production import music_for_build
from index_gifs import detect_edge_bg_and_aspect
from video_assets import (
    pad_video_for_explainer,
    prepare_other_speaker_source,
    prepare_video_for_explainer,
    resolve_speaker_video_cfg,
)
from icon_library import inject_card_icons
from studio_appearance import apply as apply_appearance
from sync_design_system import sync_build, style_for_build
from platform_cta import sync_profile_assets, build_platform_payloads, _is_placeholder_brand
from core_integrity import copy_writable


def _cta_click_frame(ch: dict, ch_end: float, words_list: list[dict], platform: str, fps: int) -> int:
    """Вычисляет кадр нажатия кнопки в Outro (синхронно с логикой Outro.tsx)."""
    ch_start = float(ch["start"])
    if platform == "instagram":
        ig_targets = {"пришлю", "send", "отправлю", "канала", "профиля"}
        found = next(
            (w["s"] for w in words_list if w["s"] >= ch_start - 0.1 and re.sub(r"[^a-zа-яё0-9]", "", w["w"].lower()) in ig_targets),
            None,
        )
        hit_send = max(ch_start + 0.95, found if found is not None else ch_start + 0.95)
        end_typing = min(ch_end - 0.85, max(ch_start + 1.05, hit_send - 0.15))
        click_at = min(ch_end - 0.55, end_typing + 0.16)
    else:
        plat_targets = {
            "ссылка", "шапке", "профиля", "нажимай", "находи", "бота", "телеграм", "забирай",
            "сайте", "сайт", "описании", "закрепе", "комментариях", "ватсап", "переходи", "подписывайся",
        }
        found = next(
            (w["s"] for w in words_list if w["s"] >= ch_start + 0.6 and re.sub(r"[^a-zа-яё0-9]", "", w["w"].lower()) in plat_targets),
            None,
        )
        click_at = min(ch_end - 0.55, max(ch_start + 1.0, (found + 0.15) if found is not None else ch_start + (ch_end - ch_start) * 0.52))
    return int(round(click_at * fps))


def _cta_sfx_cues(click_f: int) -> list[dict]:
    return [
        {"f": click_f, "name": "click", "gain": 1.0},
        {"f": click_f + 2, "name": "ding", "gain": 0.9},
        {"f": click_f + 4, "name": "confetti", "gain": 1.0},
    ]


def sync_explainer_core(build_dir: Path) -> None:
    """Синхронизирует шаблонные TSX-компоненты, профили и scene-plan в Explainer-билд."""
    assets_plan = build_dir.parent / "scene-plan.json"
    build_plan = build_dir / "scene-plan.json"
    if assets_plan.is_file():
        shutil.copy2(assets_plan, build_plan)
    assets_caps = build_dir.parent / "captions.json"
    if assets_caps.is_file():
        shutil.copy2(assets_caps, build_dir / "captions.json")
    tpl_src = ROOT_DIR / "assets" / "templates" / "explainer-rail" / "src"
    dst_src = build_dir / "src"
    if tpl_src.is_dir() and dst_src.is_dir():
        for rel in (
            "Reel.tsx",
            "Root.tsx",
            "lib.tsx",
            "theme.ts",
            "components/Avatar.tsx",
            "components/Background.tsx",
            "components/Captions.tsx",
            "components/Card.tsx",
            "components/Rail.tsx",
            "components/Watermark.tsx",
            "scenes/Outro.tsx",
            "scenes/DynamicRailScene.tsx",
        ):
            src_f = tpl_src / rel
            dst_f = dst_src / rel
            if src_f.is_file():
                copy_writable(src_f, dst_f)
    tpl_fonts = ROOT_DIR / "assets" / "templates" / "explainer-rail" / "public" / "fonts"
    dst_fonts = build_dir / "public" / "fonts"
    if tpl_fonts.is_dir() and dst_fonts.is_dir():
        for font_f in tpl_fonts.iterdir():
            if font_f.is_file() and not (dst_fonts / font_f.name).exists():
                shutil.copy2(font_f, dst_fonts / font_f.name)
    sync_build(build_dir, "explainer")
    sync_profile_assets(build_dir / "public" / "profiles", style_for_build(build_dir).get("profile_headers"))


def _captions_to_explainer(captions: list[dict], chapters: list[dict], fps: int) -> tuple[list[dict], list[dict]]:
    """Преобразует список cap из scene-plan формата в группы и плоские слова Explainer Rail."""
    groups = []
    flat_words = []
    ext_last_end = max(chapters[-1]["end"], 9999.0) if chapters else 9999.0
    for cap in captions:
        f0 = int(cap.get("f", 0))
        f1 = int(cap.get("end", f0 + 30))
        times = cap.get("times", [])
        raw_tokens = " ".join(cap.get("lines", [])).split()
        mid_sec = ((f0 + f1) / 2.0) / fps
        ch_idx = 0
        for ci, ch in enumerate(chapters):
            upper = ext_last_end if ci == len(chapters) - 1 else ch["end"]
            if ch["start"] <= mid_sec < upper:
                ch_idx = ci
                break
        g_words = []
        for wi, tok in enumerate(raw_tokens):
            kw = tok.startswith("*") and ("*" in tok[1:])
            clean_w = tok.replace("*", "")
            rel_f = times[wi] if wi < len(times) else wi * 6
            w_sec = round((f0 + rel_f) / fps, 3)
            g_words.append({"w": clean_w, "s": w_sec, "kw": kw})
            flat_words.append({"w": clean_w, "s": w_sec, "ch": ch_idx})
        groups.append({
            "start": round(f0 / fps, 3),
            "end": round(f1 / fps, 3),
            "ch": ch_idx,
            "words": g_words,
        })
    return groups, flat_words


def prepare_explainer(build_dir: Path, instagram_preview: bool = False) -> None:
    sync_explainer_core(build_dir)
    plan_path = build_dir / "scene-plan.json"
    if not plan_path.is_file():
        return

    ds = style_for_build(build_dir)
    from scene_planner import hydrate_plan_captions
    raw_plan = hydrate_plan_captions(json.loads(plan_path.read_text(encoding="utf-8")), plan_path, build_dir)
    plan = apply_appearance(raw_plan, ds)
    missing_icons = inject_card_icons(plan)
    if missing_icons:
        print(f"[WARN] Неизвестные иконки Lucide: {', '.join(missing_icons)}")
    from studio_client import calibrated_poses, copy_explainer_skin, copy_portrait
    fps = int(plan.get("fps", 30))
    screens = plan.get("screens", [])
    total_frames = int(plan.get("duration_frames") or max((s.get("end", 0) for s in screens), default=300))
    dur = round(total_frames / fps, 3)

    speaker_cfg = resolve_speaker_video_cfg(build_dir, plan)
    has_speaker_video = bool(speaker_cfg and speaker_cfg.get("enabled"))
    char_allowed = (not has_speaker_video) and (ds.get("character_defaults", {}).get("enabled", True) is not False)
    if char_allowed:
        copy_portrait(ds, build_dir / "public")
        has_skin = copy_explainer_skin(ds, build_dir / "public")
    else:
        has_skin = False

    speaker_tl = None
    if has_speaker_video:
        if speaker_cfg.get("main_path"):
            pad_video_for_explainer(
                Path(speaker_cfg["main_path"]),
                build_dir / "public" / "videos" / "speaker_main.mp4",
                total_frames,
                fps=fps,
            )
        speaker_tl = {
            "enabled": True,
            "file": "videos/speaker_main.mp4",
            "zoom": speaker_cfg["zoom"],
            "pos_x": speaker_cfg["pos_x"],
            "pos_y": speaker_cfg["pos_y"],
            "src_width": speaker_cfg.get("src_width"),
            "src_height": speaker_cfg.get("src_height"),
        }
    lib_index = {}
    idx_path = ROOT_DIR / "library" / "gifs" / "index.json"
    if idx_path.is_file():
        try:
            lib_index = {it["name"]: it for it in json.loads(idx_path.read_text(encoding="utf-8")).get("items", [])}
        except Exception:
            lib_index = {}
    words_path = build_dir / "words.json"
    if not words_path.is_file():
        words_path = build_dir.parent / "words.json"
    words_data = json.loads(words_path.read_text(encoding="utf-8")) if words_path.is_file() else {}

    import shutil
    gifs_dir = build_dir / "public" / "gifs"
    gifs_dir.mkdir(parents=True, exist_ok=True)
    chapters = []
    cues = []
    for idx, sc in enumerate(screens):
        is_last = bool(sc.get("cta_platform_outro"))
        cards = sc.get("cards", [])
        for card in cards:
            if card.get("type") in ("gif", "image") and card.get("name"):
                gname = card["name"]
                gpath = gifs_dir / gname
                if not gpath.is_dir() or not (gpath / "f_0.png").is_file():
                    for cand_root in (build_dir.parent / "gifs", ROOT_DIR / "library" / "gifs"):
                        src_g = cand_root / gname
                        if src_g.is_dir() and (src_g / "f_0.png").is_file():
                            gpath.mkdir(parents=True, exist_ok=True)
                            for fpng in src_g.glob("f_*.png"):
                                shutil.copy2(fpng, gpath / fpng.name)
                            break
                if gpath.is_dir():
                    frames = list(gpath.glob("f_*.png"))
                    if frames:
                        card["frames_count"] = 1 if card.get("type") == "image" else len(frames)
                        meta_it = lib_index.get(gname)
                        if meta_it and "aspect" in meta_it:
                            card.setdefault("aspect", meta_it["aspect"])
                            if meta_it.get("edge_bg") and not card.get("edge_bg"):
                                card["edge_bg"] = meta_it["edge_bg"]
                        elif (gpath / "f_0.png").is_file():
                            ebg, asp, _ = detect_edge_bg_and_aspect(gpath / "f_0.png")
                            card.setdefault("aspect", asp)
                            if ebg and not card.get("edge_bg"):
                                card["edge_bg"] = ebg
            elif card.get("type") == "video":
                vmeta = prepare_video_for_explainer(card, build_dir, project_fps=fps)
                if vmeta:
                    card["video_file"] = vmeta["video_file"]
                    card["video_frames"] = vmeta["video_frames"]
                    card.setdefault("aspect", vmeta["aspect"])
                else:
                    print(f"[WARN] Видео-вставка не найдена: {card.get('src') or card.get('name')}")
            cues.append({"f": int(sc["start"]) + int(card.get("at", 0)), "name": "paper" if card.get("type") in ("gif", "image", "video") else "pop", "gain": 0.75})

        for ov in sc.get("overlays", []):
            ov_type = ov.get("type")
            ov_at = int(sc["start"]) + int(ov.get("at", 28))
            if ov_type == "cursor_click":
                cues.append({"f": ov_at, "name": "click", "gain": 0.92})
            else:
                cues.append({"f": ov_at, "name": "stamp" if ov_type == "stamp" else "pop", "gain": 0.85})

        if idx > 0 and plan["background_transition"] != "cut":
            cues.append({"f": int(sc["start"]), "name": "whoosh", "gain": 0.8})

        chapters.append({
            "id": "cta" if is_last else sc.get("id", f"ch_{idx + 1}"),
            "label": (sc.get("label", "").split("·")[-1].strip() or f"Этап {idx + 1}")[:24],
            "scene": "Outro" if is_last else "Dynamic",
            "start": round(sc["start"] / fps, 3),
            "end": round(sc["end"] / fps, 3),
            "bg": sc.get("bg", "paper"),
            "layout": sc.get("layout", ""),
            "cards": cards,
            "overlays": sc.get("overlays", []),
            "lettering": sc.get("lettering") or None,
        })

    # Convert plan.captions to Explainer Rail groups + flat words
    groups, flat_words = _captions_to_explainer(plan.get("captions", []), chapters, fps)

    cta_cfg = plan.get("cta", {})
    preview_img = plan.get("preview_image")
    if not preview_img:
        for cand in ("preview_video.jpg", "preview_cover.jpg"):
            if (build_dir / "public" / cand).is_file():
                preview_img = cand
                break

    brand_cfg = ds.get("brand", {})
    raw_brand_url = str(brand_cfg.get("telegram_url") or "").strip()
    raw_brand_bot = str(brand_cfg.get("telegram_bot") or "").strip()
    clean_brand_url = "" if _is_placeholder_brand(raw_brand_url) else raw_brand_url
    clean_brand_bot = "" if _is_placeholder_brand(raw_brand_bot) else raw_brand_bot
    timeline = {
        "mode": "dynamic",
        "background_transition": plan["background_transition"],
        "fps": fps,
        "duration": dur,
        "handle": brand_cfg.get("handle", "@flow.reels"),
        "cta": cta_cfg,
        "cta_word": (cta_cfg.get("instagram") or "ГАЙД").upper(),
        "cta_other": cta_cfg.get("other") or cta_cfg.get("youtube") or cta_cfg.get("tiktok") or clean_brand_url or clean_brand_bot or "",
        "cta_youtube": cta_cfg.get("youtube") or cta_cfg.get("other") or clean_brand_url or "ССЫЛКА В ШАПКЕ",
        "cta_tiktok": cta_cfg.get("tiktok") or cta_cfg.get("other") or clean_brand_bot or clean_brand_url or "",
        "preview_image": preview_img,
        "audio_file": "audio_mix.wav",
        "chapters": chapters,
        "groups": groups,
        "words": flat_words,
        "platform_cta": {},
        **({"speaker_video": speaker_tl} if speaker_tl else {}),
        "character_schedule": (
            []
            if has_speaker_video
            else (
                [[0.0, str((plan.get("character_schedule") or [[0.0, "1"]])[0][1] or "1")]]
                if has_skin
                else []
            )
        ),
        "calibrated_poses": calibrated_poses(ds),
    }

    # Compute mouth envelope & audio mixes (base + YouTube/TikTok spliced endings)
    voice_wav = build_dir / "voice.wav"
    if not voice_wav.is_file():
        voice_wav = build_dir.parent / "voice.wav"
    if voice_wav.is_file():
        import hashlib as _hl
        out_dir = build_dir / "out"
        out_dir.mkdir(parents=True, exist_ok=True)
        env_out = build_dir / "src" / "mouth_envelope.json"
        if has_speaker_video:
            if not env_out.is_file():
                env_out.write_text(json.dumps({"fps": fps, "levels": []}), encoding="utf-8")
        else:
            env_sig_f = out_dir / ".env_sig"
            v_st = voice_wav.stat()
            w_st = words_path.stat() if words_path.is_file() else None
            env_sig = f"{v_st.st_size}:{v_st.st_mtime_ns}:{w_st.st_size if w_st else 0}:{w_st.st_mtime_ns if w_st else 0}:{fps}"
            if not env_out.is_file() or (env_sig_f.read_text(encoding="utf-8").strip() if env_sig_f.is_file() else "") != env_sig:
                from prepare_character_sprites import build_envelope
                build_envelope(voice_wav, ROOT_DIR / "char_config.json", env_out,
                               fps=fps, words=words_data.get("words", []))
                env_sig_f.write_text(env_sig, encoding="utf-8")

        cta_ch = next((c for c in chapters if c["id"] == "cta"), None)
        ig_cues = list(cues)
        if cta_ch is not None:
            ig_click_f = _cta_click_frame(cta_ch, float(cta_ch["end"]), flat_words, "instagram", fps)
            ig_cues.extend(_cta_sfx_cues(ig_click_f))
        (out_dir / "cues.json").write_text(json.dumps(ig_cues), encoding="utf-8")
        mus, music_volume = music_for_build(build_dir, plan.get("music"))

        def _mix_cached(v_src: Path, cues_list: list[dict], sfx_path: Path, mix_path: Path, tag: str, tot_f: int):
            sig_path = out_dir / f".mix_sig_{tag}"
            vst = v_src.stat()
            mst = mus.stat() if (mus and mus.is_file()) else None
            raw_sig = json.dumps({
                "v": [vst.st_size, vst.st_mtime_ns],
                "m": [str(mus), mst.st_size if mst else 0, mst.st_mtime_ns if mst else 0, music_volume],
                "f": tot_f,
                "c": cues_list,
            }, sort_keys=True)
            cur_h = _hl.sha256(raw_sig.encode("utf-8")).hexdigest()[:20]
            if mix_path.is_file() and sig_path.is_file() and sig_path.read_text(encoding="utf-8").strip() == cur_h:
                return
            sfx_w = build_sfx_track(cues_list, total_frames=tot_f, fps=fps, out_wav=sfx_path)
            mix_audio(v_src, sfx_w, mix_path, music_path=mus, music_vol=music_volume)
            sig_path.write_text(cur_h, encoding="utf-8")

        _mix_cached(voice_wav, ig_cues, out_dir / "sfx.wav", build_dir / "public" / "audio_mix.wav", "ig", total_frames)

        if not instagram_preview:
            _, plat_payloads = build_platform_payloads(
                build_dir=build_dir,
                plan=plan,
                base_voice_wav=voice_wav,
                char_cfg_path=ROOT_DIR / "char_config.json",
                fps=fps,
            )
            for plat, pdata in plat_payloads.items():
                if pdata.get("append_outro"):
                    p_chapters = list(chapters) + [{
                        "id": "cta",
                        "label": "финал",
                        "scene": "Outro",
                        "start": pdata["outro_start"],
                        "end": pdata["duration"],
                        "bg": (ds.get("cta") or {}).get("bg") or "paper",
                    }]
                elif pdata.get("disable_outro"):
                    p_chapters = [c for c in chapters if c["id"] != "cta" and c.get("scene") != "Outro"]
                else:
                    p_chapters = chapters
                p_groups, p_words = _captions_to_explainer(pdata["captions"], p_chapters, fps)
                p_cues = list(cues)
                p_cta_ch = next((c for c in p_chapters if c["id"] == "cta"), None)
                if p_cta_ch is not None and not pdata.get("disable_outro"):
                    p_click_f = _cta_click_frame(p_cta_ch, float(pdata["duration"]), p_words, plat, fps)
                    p_cues.extend(_cta_sfx_cues(p_click_f))
                elif pdata.get("disable_outro"):
                    cut_f = int(round(float(pdata["duration"]) * fps)) - 2
                    p_cues = [c for c in p_cues if int(c.get("f", 0)) < cut_f]
                mix_name = f"audio_mix_{plat}.wav"
                _mix_cached(Path(pdata["voice_path"]), p_cues, out_dir / f"sfx_{plat}.wav", build_dir / "public" / mix_name, plat, pdata["duration_frames"])
                other_speaker_file = ""
                if has_speaker_video and speaker_cfg.get("main_path"):
                    other_src = prepare_other_speaker_source(speaker_cfg, pdata, out_dir, fps=fps)
                    if other_src:
                        other_speaker_file = f"videos/speaker_{plat}.mp4"
                        pad_video_for_explainer(other_src, build_dir / "public" / other_speaker_file, int(pdata["duration_frames"]), fps=fps)
                timeline["platform_cta"][plat] = {
                    "duration": pdata["duration"],
                    "duration_frames": pdata["duration_frames"],
                    "audio_file": mix_name,
                    **({"speaker_file": other_speaker_file} if other_speaker_file else {}),
                    "voice_start_frame": pdata["voice_start_frame"],
                    "t_cut": pdata["t_cut"],
                    "mouth_tail": pdata["mouth_tail"],
                    "groups": p_groups,
                    "words": p_words,
                    "disable_outro": bool(pdata.get("disable_outro")),
                    "append_outro": bool(pdata.get("append_outro")),
                    "outro_start": float(pdata.get("outro_start", 0.0) or 0.0),
                    "outro_bg": (ds.get("cta") or {}).get("bg") or "paper",
                }

    (build_dir / "src" / "timeline.json").write_text(json.dumps(timeline, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"[OK] Собран Explainer timeline.json ({len(chapters)} глав, {dur:.1f}s)")


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.cwd()
    prepare_explainer(target.resolve(), instagram_preview="--instagram-preview" in sys.argv[2:])
