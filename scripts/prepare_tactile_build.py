#!/usr/bin/env python3
"""prepare_tactile_build.py - Компилирует src/scene_data.js из scene-plan.json, char_config.json и mouth_envelope.json."""

import json
import shutil
import sys
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT_DIR / "scripts"))
from index_gifs import detect_edge_bg_and_aspect
from video_assets import (
    extract_video_frames_tactile,
    prepare_other_speaker_source,
    render_cropped_speaker_video,
    resolve_speaker_video_cfg,
    stage_video_link,
)
from icon_library import inject_card_icons
from studio_appearance import apply as apply_appearance
from sync_design_system import sync_build, style_for_build
from studio_client import SKINS_DIR, copy_portrait, skin_path
from platform_cta import sync_profile_assets, build_platform_payloads
from core_integrity import copy_writable


def sync_tactile_core(build_dir: Path) -> None:
    """Keep Tactile core template sources, profiles and scene-plan synchronized into build_dir."""
    assets_plan = build_dir.parent / "scene-plan.json"
    build_plan = build_dir / "scene-plan.json"
    if assets_plan.is_file():
        copy_writable(assets_plan, build_plan)
    assets_caps = build_dir.parent / "captions.json"
    if assets_caps.is_file():
        copy_writable(assets_caps, build_dir / "captions.json")
    tpl_root = ROOT_DIR / "assets" / "template"
    if (tpl_root / "index.html").is_file():
        copy_writable(tpl_root / "index.html", build_dir / "index.html")
    tpl_src = tpl_root / "src"
    dst_src = build_dir / "src"
    if tpl_src.is_dir() and dst_src.is_dir():
        for fname in ("engine.js", "theme.js", "style.css", "components.js", "components_ru.js", "plan_runner.js"):
            src_f = tpl_src / fname
            if src_f.is_file():
                copy_writable(src_f, dst_src / fname)
    tpl_fonts = ROOT_DIR / "assets" / "template" / "fonts"
    dst_fonts = build_dir / "fonts"
    if tpl_fonts.is_dir() and dst_fonts.is_dir():
        for font_f in tpl_fonts.iterdir():
            if font_f.is_file() and not (dst_fonts / font_f.name).exists():
                shutil.copy2(font_f, dst_fonts / font_f.name)
    sync_build(build_dir, "tactile")
    sync_profile_assets(build_dir / "assets" / "profiles", style_for_build(build_dir).get("profile_headers"))
    av_src_dir = ROOT_DIR / "assets" / "templates" / "explainer-rail" / "public"
    if av_src_dir.is_dir():
        av_dst_dir = build_dir / "assets" / "avatar"
        av_dst_dir.mkdir(parents=True, exist_ok=True)
        for av_png in av_src_dir.glob("avatar_mouth_*.png"):
            shutil.copy2(av_png, av_dst_dir / av_png.name)


def stage_cta_avatar(sprite_dir: Path, avatar_dir: Path) -> bool:
    from PIL import Image

    frames = [sprite_dir / f"pose1_mouth_{level}.png" for level in range(9)]
    if not all(frame.is_file() for frame in frames):
        return False

    avatar_dir.mkdir(parents=True, exist_ok=True)
    for level, frame in enumerate(frames):
        with Image.open(frame) as source:
            source = source.convert("RGBA")
            crop_h = min(source.height, round(source.height * 368 / 535))
            crop_w = min(source.width, round(crop_h * 585 / 640))
            left = (source.width - crop_w) // 2
            portrait = source.crop((left, 0, left + crop_w, crop_h))
            portrait = portrait.resize((585, 640), Image.Resampling.LANCZOS)
            portrait.save(avatar_dir / f"avatar_mouth_{level}.png")
    return True


def prepare_build(build_dir: Path, instagram_preview: bool = False, skip_speaker_crop: bool = False) -> None:
    sync_tactile_core(build_dir)
    plan_file = build_dir / "scene-plan.json"
    if not plan_file.is_file():
        return

    style = style_for_build(build_dir)
    from scene_planner import hydrate_plan_captions
    raw_plan = hydrate_plan_captions(json.loads(plan_file.read_text(encoding="utf-8")), plan_file, build_dir)
    plan = apply_appearance(raw_plan, style)
    fps = int(plan.get("fps", 30))
    total_frames = int(plan.get("duration_frames") or max((int(s.get("end", 0)) for s in plan.get("screens", [])), default=300))
    speaker_cfg = resolve_speaker_video_cfg(build_dir, plan)
    has_speaker_video = bool(speaker_cfg and speaker_cfg.get("enabled"))
    if has_speaker_video:
        if speaker_cfg.get("main_path"):
            stage_video_link(Path(speaker_cfg["main_path"]), build_dir / "assets" / "videos" / "speaker_main.mp4")
        plan["speaker_video"] = {
            "enabled": True,
            "main_url": "assets/videos/speaker_main.mp4",
            "zoom": speaker_cfg["zoom"],
            "pos_x": speaker_cfg["pos_x"],
            "pos_y": speaker_cfg["pos_y"],
            "src_width": speaker_cfg.get("src_width"),
            "src_height": speaker_cfg.get("src_height"),
            "duration": speaker_cfg.get("duration"),
        }
        plan["character_schedule"] = []
    else:
        for stale in ("speaker_cropped_instagram.mp4", "speaker_cropped_other.mp4"):
            (build_dir / "out" / stale).unlink(missing_ok=True)
    gifs_dir = build_dir / "assets" / "gifs"
    lib_index = {}
    idx_path = ROOT_DIR / "library" / "gifs" / "index.json"
    if idx_path.is_file():
        try:
            lib_index = {it["name"]: it for it in json.loads(idx_path.read_text(encoding="utf-8")).get("items", [])}
        except Exception:
            lib_index = {}

    # Проставляем реальное число кадров, edge_bg и аспект для каждого GIF и картинки
    for sc in plan.get("screens", []):
        for card in sc.get("cards", []):
            if card.get("type") in ("gif", "image"):
                gname = card.get("name", "")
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
                    frames = sorted(gpath.glob("f_*.png"))
                    if frames:
                        card["frames_count"] = 1 if card.get("type") == "image" else len(frames)
                        card["frames_dir"] = f"assets/gifs/{gname}"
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
                vmeta = extract_video_frames_tactile(card, build_dir)
                if vmeta:
                    card["frames_dir"] = vmeta["frames_dir"]
                    card["frames_count"] = vmeta["frames_count"]
                    card["frame_ext"] = vmeta["frame_ext"]
                    card["fps"] = vmeta["fps"]
                    card.setdefault("aspect", vmeta["aspect"])
                else:
                    print(f"[WARN] Видео-вставка не найдена: {card.get('src') or card.get('name')}")

    missing_icons = inject_card_icons(plan)
    if missing_icons:
        print(f"[WARN] Неизвестные иконки Lucide: {', '.join(missing_icons)}")

    char_cfg_path = build_dir / "char_config.json"
    char_cfg = {"enabled": False, "schedule": []} if has_speaker_video else (json.loads(char_cfg_path.read_text(encoding="utf-8")) if char_cfg_path.is_file() else {"enabled": False})
    char_cfg.pop("studio_portrait", None)
    if not has_speaker_video and plan.get("character_schedule") and isinstance(char_cfg, dict):
        char_cfg["schedule"] = plan["character_schedule"]

    mouth_env = None
    voice_wav = build_dir / "voice.wav"
    if not voice_wav.is_file():
        voice_wav = build_dir.parent / "voice.wav"

    char_allowed = (not has_speaker_video) and (style.get("character_defaults", {}).get("enabled", True) is not False)
    if char_allowed and char_cfg.get("enabled", True) is not False and voice_wav.is_file():
        from prepare_character_sprites import SPRITES_DIR, build_envelope, build_sprites
        outfit_name = plan.get("outfit") or (plan.get("character") or {}).get("outfit") or char_cfg.get("outfit", "turtleneck")
        outfit_dir = ROOT_DIR / "char" / "outfits" / str(outfit_name).lower()

        studio_skin = skin_path(style)
        char_link = build_dir / "char"
        if not studio_skin and char_link.is_symlink() and char_link.resolve().is_relative_to(SKINS_DIR):
            char_link.unlink()
        if studio_skin:
            copy_portrait(style, build_dir / "assets/avatar")
            char_cfg.pop("studio_portrait", None)
            if char_link.is_dir() and not char_link.is_symlink():
                raise ValueError("Путь char в сборке занят папкой. Скин можно подключить к сборке со ссылкой на персонажа.")
            char_link.unlink(missing_ok=True)
            char_link.symlink_to(studio_skin, target_is_directory=True)
        elif copy_portrait(style, build_dir / "assets/avatar"):
            char_cfg["studio_portrait"] = True
        elif outfit_dir.is_dir() and all((outfit_dir / f"pose{i}.png").is_file() for i in range(1, 5)):
            out_sprites = outfit_dir / "sprites"
            outfit_cfg = (outfit_dir / "char_config.json") if (outfit_dir / "char_config.json").is_file() else ROOT_DIR / "char_config.json"
            build_sprites(outfit_cfg, out_sprites, force=False, outfit_dir=outfit_dir)
            char_link = build_dir / "char"
            if char_link.is_symlink() or char_link.exists():
                char_link.unlink(missing_ok=True)
            char_link.symlink_to(outfit_dir, target_is_directory=True)
            if stage_cta_avatar(out_sprites, build_dir / "assets" / "avatar"):
                print(f"[OK] CTA-аватар синхронизирован с гардеробом '{outfit_name}'")
            print(f"[OK] Персонаж настроен: гардероб '{outfit_name}' ({outfit_dir.name})")
        else:
            build_sprites(ROOT_DIR / "char_config.json", SPRITES_DIR, force=False)
            char_link = build_dir / "char"
            if not char_link.exists():
                char_link.symlink_to(ROOT_DIR / "char", target_is_directory=True)

        env_path = build_dir / "mouth_envelope.json"
        words_path = next((p for p in (build_dir / "words.json", build_dir.parent / "words.json") if p.is_file()), None)
        from studio_client import calibrated_poses
        char_cfg["calibrated_poses"] = calibrated_poses(style)
        out_dir_env = build_dir / "out"
        out_dir_env.mkdir(parents=True, exist_ok=True)
        env_sig_file = out_dir_env / ".env_sig"
        v_st = voice_wav.stat()
        w_st = words_path.stat() if words_path else None
        c_st = char_cfg_path.stat() if char_cfg_path.is_file() else None
        env_sig = f"{v_st.st_size}:{v_st.st_mtime_ns}:{w_st.st_size if w_st else 0}:{w_st.st_mtime_ns if w_st else 0}:{c_st.st_mtime_ns if c_st else 0}:{fps}"
        if not env_path.is_file() or (env_sig_file.read_text(encoding="utf-8").strip() if env_sig_file.is_file() else "") != env_sig:
            words = json.loads(words_path.read_text()).get("words", []) if words_path else []
            build_envelope(voice_wav, char_cfg_path, env_path, fps=fps, words=words)
            env_sig_file.write_text(env_sig, encoding="utf-8")
        mouth_env = json.loads(env_path.read_text())

    plat_payloads = {}
    if not instagram_preview:
        cta_bounds, plat_payloads = build_platform_payloads(
            build_dir=build_dir,
            plan=plan,
            base_voice_wav=voice_wav if voice_wav.is_file() else None,
            char_cfg_path=char_cfg_path,
            fps=fps,
        )

        out_dir = build_dir / "out"
        out_dir.mkdir(parents=True, exist_ok=True)
        (out_dir / "cta_meta.json").write_text(json.dumps(cta_bounds, ensure_ascii=False, indent=2), encoding="utf-8")

    js_platform_cta = {}
    for plat, pdata in plat_payloads.items():
        js_platform_cta[plat] = {
            "duration_frames": pdata["duration_frames"],
            "voice_start_frame": pdata["voice_start_frame"],
            "t_cut": pdata["t_cut"],
            "captions": pdata["captions"],
            "mouth_tail": pdata["mouth_tail"],
            "disable_outro": bool(pdata.get("disable_outro")),
            "append_outro": bool(pdata.get("append_outro")),
            "outro_start_frame": int(pdata.get("outro_start_frame", 0) or 0),
        }

    if speaker_cfg and speaker_cfg.get("main_path") and not skip_speaker_crop:
        out_dir = build_dir / "out"
        out_dir.mkdir(parents=True, exist_ok=True)
        main_src = Path(speaker_cfg["main_path"])
        render_cropped_speaker_video(
            main_src,
            out_dir / "speaker_cropped_instagram.mp4",
            box_w=1080,
            box_h=500,
            zoom=speaker_cfg["zoom"],
            pos_x=speaker_cfg["pos_x"],
            pos_y=speaker_cfg["pos_y"],
            total_frames=total_frames,
            fps=fps,
            sig_file=out_dir / ".speaker_crop_ig.sig",
        )
        for p_key in ("other", "clean"):
            if p_key not in plat_payloads:
                continue
            pdata = plat_payloads[p_key]
            other_src = prepare_other_speaker_source(speaker_cfg, pdata, out_dir, fps=fps)
            if other_src:
                stage_video_link(other_src, build_dir / "assets" / "videos" / f"speaker_{p_key}.mp4")
                js_platform_cta[p_key]["speaker_url"] = f"assets/videos/speaker_{p_key}.mp4"
                render_cropped_speaker_video(
                    other_src,
                    out_dir / f"speaker_cropped_{p_key}.mp4",
                    box_w=1080,
                    box_h=500,
                    zoom=speaker_cfg["zoom"],
                    pos_x=speaker_cfg["pos_x"],
                    pos_y=speaker_cfg["pos_y"],
                    total_frames=int(pdata["duration_frames"]),
                    fps=fps,
                    sig_file=out_dir / f".speaker_crop_{p_key}.sig",
                )

    out_js = build_dir / "src" / "scene_data.js"
    code = (
        "// AUTO-GENERATED BY prepare_tactile_build.py\n"
        f"window.SCENE_PLAN = {json.dumps(plan, ensure_ascii=False)};\n"
        f"window.CHAR_CONFIG = {json.dumps(char_cfg, ensure_ascii=False)};\n"
        f"window.MOUTH_ENVELOPE = {json.dumps(mouth_env)};\n"
        f"window.PLATFORM_CTA = {json.dumps(js_platform_cta, ensure_ascii=False)};\n"
    )
    out_js.write_text(code, encoding="utf-8")
    print(f"[OK] Скомпилирован Tactile data-bundle: {out_js}")


if __name__ == "__main__":
    target = Path(sys.argv[1]) if len(sys.argv) > 1 else Path.cwd()
    prepare_build(
        target.resolve(),
        instagram_preview="--instagram-preview" in sys.argv[2:],
        skip_speaker_crop="--skip-speaker-crop" in sys.argv[2:],
    )
