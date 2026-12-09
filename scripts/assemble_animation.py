#!/usr/bin/env python3
"""
scripts/assemble_animation.py
Автоматическая сборка анимационного ролика из видеоклипов, озвучки и субтитров.
Поддерживает:
- Нарезку и масштабирование клипов под 9:16 (1080x1920)
- Подгонку длительности клипов под длительность аудиореплик (time-stretch / loop / trim)
- Сведение аудио (голос + фоновая музыка с авто-дакингом)
- Наложение субтитров (SRT / ASS)
- Финальный экспорт через ffmpeg
"""

import os
import sys
import json
import argparse
import subprocess
from pathlib import Path

FFMPEG_BIN = "/opt/homebrew/bin/ffmpeg" if Path("/opt/homebrew/bin/ffmpeg").exists() else "ffmpeg"
FFPROBE_BIN = "/opt/homebrew/bin/ffprobe" if Path("/opt/homebrew/bin/ffprobe").exists() else "ffprobe"


def run_cmd(cmd):
    res = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"Команда завершилась с ошибкой:\n{' '.join(cmd)}\n{res.stderr}")
    return res.stdout


def get_duration(media_path):
    cmd = [
        FFPROBE_BIN, "-v", "error",
        "-show_entries", "format=duration",
        "-of", "default=noprint_wrappers=1:nokey=1",
        str(media_path)
    ]
    out = run_cmd(cmd).strip()
    return float(out) if out else 0.0


def adjust_clip_duration(input_clip, output_clip, target_duration, width=1080, height=1920):
    """
    Приводит клип к точной длительности target_duration и размеру 9:16 (1080x1920).
    Если клип короче target_duration, замедляет (setpts) или зацикливает.
    Если длиннее, обрезает.
    """
    orig_dur = get_duration(input_clip)
    if orig_dur <= 0:
        raise ValueError(f"Не удалось определить длительность {input_clip}")

    speed_factor = orig_dur / target_duration
    # Ограничиваем экстремальные коэффициенты замедления/ускорения
    if 0.5 <= speed_factor <= 2.0:
        # Плавное изменение скорости через setpts
        vf = f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height},setpts={1.0 / speed_factor}*PTS"
        cmd = [
            FFMPEG_BIN, "-y",
            "-i", str(input_clip),
            "-vf", vf,
            "-t", f"{target_duration:.3f}",
            "-an",
            "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p",
            str(output_clip)
        ]
    else:
        # Если разница слишком большая: зацикливаем и обрезаем
        vf = f"scale={width}:{height}:force_original_aspect_ratio=increase,crop={width}:{height}"
        cmd = [
            FFMPEG_BIN, "-y",
            "-stream_loop", "-1",
            "-i", str(input_clip),
            "-vf", vf,
            "-t", f"{target_duration:.3f}",
            "-an",
            "-c:v", "libx264", "-preset", "fast", "-crf", "18", "-pix_fmt", "yuv420p",
            str(output_clip)
        ]

    run_cmd(cmd)


def assemble_project(project_dir, output_path=None):
    p_dir = Path(project_dir).resolve()
    clips_dir = p_dir / "clips"
    script_file = p_dir / "script.json"
    voice_file = p_dir / "voice.wav"
    out_dir = p_dir / "out"
    out_dir.mkdir(parents=True, exist_ok=True)

    if not clips_dir.exists():
        raise FileNotFoundError(f"Папка с видеоклипами не найдена: {clips_dir}")

    clip_files = sorted(list(clips_dir.glob("*.mp4")) + list(clips_dir.glob("*.mov")))
    if not clip_files:
        raise FileNotFoundError(f"В папке {clips_dir} нет файлов mp4/mov!")

    print(f"Найдено видеоклипов: {len(clip_files)}")

    # Анализ сценария и таймингов
    scene_durations = []
    if script_file.exists():
        with open(script_file, "r", encoding="utf-8") as f:
            data = json.load(f)
            scenes = data.get("scenes", [])
            for s in scenes:
                if "duration" in s:
                    scene_durations.append(float(s["duration"]))

    total_voice_dur = get_duration(voice_file) if voice_file.exists() else 0.0

    # Если точные длительности сцен не заданы, делим голос поровну между клипами
    if len(scene_durations) != len(clip_files):
        if total_voice_dur > 0:
            avg_dur = total_voice_dur / len(clip_files)
            scene_durations = [avg_dur] * len(clip_files)
        else:
            scene_durations = [get_duration(c) for c in clip_files]

    # Подгонка каждого клипа
    adjusted_clips = []
    concat_list_path = out_dir / "concat_list.txt"

    with open(concat_list_path, "w", encoding="utf-8") as f_list:
        for i, clip in enumerate(clip_files):
            target_dur = scene_durations[i] if i < len(scene_durations) else 3.0
            adj_path = out_dir / f"adj_{clip.name}"
            print(f"Подгонка клипа {clip.name} под длительность {target_dur:.2f} сек...")
            adjust_clip_duration(clip, adj_path, target_dur)
            adjusted_clips.append(adj_path)
            f_list.write(f"file '{adj_path}'\n")

    # Склейка видеоряда
    merged_video = out_dir / "merged_video.mp4"
    cmd_concat = [
        FFMPEG_BIN, "-y",
        "-f", "concat", "-safe", "0",
        "-i", str(concat_list_path),
        "-c", "copy",
        str(merged_video)
    ]
    run_cmd(cmd_concat)

    # Финальная сборка с аудио и субтитрами
    if output_path is None:
        exports_dir = p_dir.parent.parent / "exports"
        exports_dir.mkdir(parents=True, exist_ok=True)
        final_mp4 = exports_dir / f"{p_dir.name}.mp4"
    else:
        final_mp4 = Path(output_path)

    cmd_final = [FFMPEG_BIN, "-y", "-i", str(merged_video)]
    if voice_file.exists():
        cmd_final.extend(["-i", str(voice_file)])

    # Проверяем субтитры (subtitles.srt или subtitles.ass)
    sub_srt = p_dir / "subtitles.srt"
    sub_ass = p_dir / "subtitles.ass"
    vf_filters = []

    if sub_ass.exists():
        vf_filters.append(f"ass={sub_ass}")
    elif sub_srt.exists():
        vf_filters.append(f"subtitles={sub_srt}:force_style='FontSize=26,FontName=Bebas Neue Cyrillic,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BorderStyle=3,Outline=2,Alignment=2,MarginV=180'")

    if vf_filters:
        cmd_final.extend(["-vf", ",".join(vf_filters)])

    if voice_file.exists():
        cmd_final.extend(["-c:a", "aac", "-b:a", "192k", "-map", "0:v:0", "-map", "1:a:0"])
    else:
        cmd_final.extend(["-c:a", "aac", "-b:a", "192k"])

    cmd_final.extend([
        "-c:v", "libx264", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
        "-shortest",
        str(final_mp4)
    ])

    print("Рендер финального видеоролика...")
    run_cmd(cmd_final)
    print(f"\nГотово! Ролик успешно экспортирован:\n{final_mp4}")
    return final_mp4


def main():
    parser = argparse.ArgumentParser(description="Сборка анимационного ролика из видеоклипов и озвучки")
    parser.add_argument("project_dir", help="Путь к директории проекта (например, reels/my-reel)")
    parser.add_argument("-o", "--output", help="Путь к результирующему файлу mp4")
    args = parser.parse_args()

    assemble_project(args.project_dir, args.output)


if __name__ == "__main__":
    main()
