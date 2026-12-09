#!/usr/bin/env python3
"""unpack_gif.py - Convert any animated GIF (or image sequence) into a transparent frame sequence (f_0.png .. f_N.png)
optimized for C.gifSticker in Flow Reels.

Usage:
    python3 scripts/unpack_gif.py <path_to_gif> <output_dir> [--max-frames 12] [--size 400]

Example:
    python3 scripts/unpack_gif.py my_robot.gif assets/gifs/my_robot/
"""

import argparse
import os
import sys
from collections import deque
from PIL import Image, ImageSequence
import numpy as np


def remove_outer_white(im):
    """Remove outer pure/near white background using BFS from borders while preserving white sticker die-cut outline."""
    arr = np.array(im.convert("RGBA"))
    h, w = arr.shape[:2]
    # Check pixels near border that are nearly white
    is_white = (arr[:, :, 0] > 235) & (arr[:, :, 1] > 235) & (arr[:, :, 2] > 235)
    visited = np.zeros((h, w), dtype=bool)
    q = deque()

    for x in range(w):
        if is_white[0, x]:
            q.append((0, x))
            visited[0, x] = True
        if is_white[h - 1, x]:
            q.append((h - 1, x))
            visited[h - 1, x] = True
    for y in range(h):
        if is_white[y, 0]:
            q.append((y, 0))
            visited[y, 0] = True
        if is_white[y, w - 1]:
            q.append((y, w - 1))
            visited[y, w - 1] = True

    while q:
        cy, cx = q.popleft()
        for dy, dx in [(-1, 0), (1, 0), (0, -1), (0, 1)]:
            ny, nx = cy + dy, cx + dx
            if 0 <= ny < h and 0 <= nx < w and not visited[ny, nx]:
                if is_white[ny, nx]:
                    visited[ny, nx] = True
                    q.append((ny, nx))

    arr[visited, 3] = 0
    return Image.fromarray(arr)


def unpack_gif(gif_path, out_dir, max_frames=24, max_size=0, *, keep_background=False):
    if not os.path.exists(gif_path):
        print(f"Error: GIF not found: {gif_path}")
        sys.exit(1)

    os.makedirs(out_dir, exist_ok=True)
    with Image.open(gif_path) as im:
        frames = [f.copy().convert("RGBA") for f in ImageSequence.Iterator(im)]

    total = len(frames)
    if total == 0:
        print("Error: No frames found in GIF!")
        sys.exit(1)

    # Preserve full animation unless max_frames > 0 and total exceeds it
    if keep_background and 0 < max_frames < total:
        selected = [frames[i * total // max_frames] for i in range(max_frames)]
    else:
        step = max(1, total // max_frames) if (max_frames > 0 and total > max_frames) else 1
        selected = frames[::step][:max_frames] if max_frames > 0 else frames

    print(f"[GIF] Unpacking {total} frames -> {len(selected)} frames to {out_dir} (max_size={max_size or 'full'})...")
    for idx, frame in enumerate(selected):
        # Resize only if explicitly capped via max_size > 0
        if max_size > 0 and max(frame.size) > max_size:
            ratio = max_size / max(frame.size)
            nw = int(frame.width * ratio)
            nh = int(frame.height * ratio)
            frame = frame.resize((nw, nh), Image.Resampling.LANCZOS)

        if not keep_background:
            frame = remove_outer_white(frame)

        out_file = os.path.join(out_dir, f"f_{idx}.png")
        frame.save(out_file, "PNG", optimize=True)

    print(f"[OK] Сохранено {len(selected)} кадров: {out_dir}/f_0.png .. f_{len(selected)-1}.png")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description="Unpack animated GIF into transparent PNG sequence")
    parser.add_argument("gif", help="Path to input animated GIF")
    parser.add_argument("out_dir", help="Output directory for PNG frames")
    parser.add_argument("--max-frames", type=int, default=24, help="Max frames to extract, 0 = all (default 24)")
    parser.add_argument("--size", type=int, default=0, help="Max width/height in px, 0 = original resolution (default 0)")
    args = parser.parse_args()

    unpack_gif(args.gif, args.out_dir, max_frames=args.max_frames, max_size=args.size)
