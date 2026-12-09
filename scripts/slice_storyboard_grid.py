#!/usr/bin/env python3
"""
scripts/slice_storyboard_grid.py
Нарезка листов раскадровки (сеток 2х2) на 4 чистых исходных кадра для последующего AI-апскейла в GPT.
Каждый квадрант вырезается без потерь и искажений.
"""

import os
import sys
import argparse
from pathlib import Path
from PIL import Image


def slice_grid_2x2(image_path):
    """
    Разрезает сетку 2х2 на 4 оригинальных квадранта без растяжения и потерь качества.
    1: Top-Left
    2: Top-Right
    3: Bottom-Left
    4: Bottom-Right
    """
    img = Image.open(image_path).convert("RGB")
    w, h = img.size
    mid_x = w // 2
    mid_y = h // 2

    return [
        img.crop((0, 0, mid_x, mid_y)),
        img.crop((mid_x, 0, w, mid_y)),
        img.crop((0, mid_y, mid_x, h)),
        img.crop((mid_x, mid_y, w, h)),
    ]


def process_grids(input_paths, output_dir, start_index=1):
    out_path = Path(output_dir)
    out_path.mkdir(parents=True, exist_ok=True)

    current_idx = start_index
    created_files = []

    for grid_file in sorted(input_paths):
        p = Path(grid_file)
        if not p.is_file():
            print(f"Пропуск (файл не найден): {p}")
            continue

        print(f"Нарезка сетки: {p.name} ({Image.open(p).size[0]}x{Image.open(p).size[1]})")
        shots = slice_grid_2x2(p)

        for shot in shots:
            shot_filename = f"shot_{current_idx:02d}_raw.png"
            dest = out_path / shot_filename
            shot.save(dest, format="PNG")
            created_files.append(dest)
            print(f"  -> Исходный вырезанный кадр: {dest.name} ({shot.size[0]}x{shot.size[1]})")
            current_idx += 1

    print(f"\nВсего вырезано исходных кадров: {len(created_files)} в директории {out_path}")
    print("Готово к отправке в GPT для апскейла 9 на 16.")
    return created_files


def main():
    parser = argparse.ArgumentParser(description="Нарезка сеток раскадровки 2х2 на исходные кадры для GPT апскейла")
    parser.add_argument("inputs", nargs="+", help="Пути к файлам сеток 2х2")
    parser.add_argument("-o", "--output", default="raw_shots", help="Папка для сохранения исходных кадров (по умолчанию raw_shots/)")
    parser.add_argument("-s", "--start", type=int, default=1, help="Начальный номер кадра (по умолчанию 1)")

    args = parser.parse_args()
    process_grids(args.inputs, args.output, start_index=args.start)


if __name__ == "__main__":
    main()
