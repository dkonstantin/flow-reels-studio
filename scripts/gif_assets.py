"""Проверка и установка GIF в материалы выпуска."""
import json
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw, ImageFont, ImageOps, ImageSequence

from studio_preview import gif_signature
from sync_design_system import atomic_write

ASPECTS = {"square": (1, 1), "wide": (16, 9), "portrait": (3, 4)}


def _frame_index(path: Path) -> int:
    try:
        return int(path.stem.split("_", 1)[1])
    except (IndexError, ValueError):
        return 0


def build_gif_preview_strip(frames_dir: Path) -> Path | None:
    """Собирает контакт-стрип из 4 ключевых кадров GIF для быстрой визуальной приёмки."""
    frames = sorted(frames_dir.glob("f_*.png"), key=_frame_index)
    if not frames:
        return None
    n = len(frames)
    if n <= 4:
        indices = list(range(n))
    else:
        indices = []
        for idx in (0, n // 3, (2 * n) // 3, n - 1):
            if idx not in indices:
                indices.append(idx)

    tile_h = 280
    gap = 12
    tiles = []
    for idx in indices:
        with Image.open(frames[idx]) as im:
            rgb = im.convert("RGB")
            tile_w = max(80, round(rgb.width * tile_h / max(1, rgb.height)))
            resized = rgb.resize((tile_w, tile_h), Image.Resampling.LANCZOS)
            tiles.append((idx, resized))

    strip_w = sum(t.width for _, t in tiles) + gap * (len(tiles) + 1)
    strip_h = tile_h + gap * 2
    canvas = Image.new("RGB", (strip_w, strip_h), (232, 232, 236))
    draw = ImageDraw.Draw(canvas)
    x = gap
    for idx, tile in tiles:
        canvas.paste(tile, (x, gap))
        draw.rectangle([x, gap, x + tile.width - 1, gap + tile.height - 1], outline=(160, 160, 168), width=2)
        tag = f"f{idx}"
        draw.rectangle([x + 6, gap + 6, x + 6 + len(tag) * 8 + 10, gap + 24], fill=(17, 17, 22))
        draw.text((x + 11, gap + 9), tag, fill=(255, 255, 255))
        x += tile.width + gap

    out_path = frames_dir / "preview_strip.jpg"
    canvas.save(out_path, "JPEG", quality=92)
    return out_path


def build_gif_review_sheet(media_dir: Path, names: list[str], out_path: Path | None = None) -> Path | None:
    """Склеивает единый обзорный лист из preview_strip.jpg всех вставок выпуска (1 картинка вместо 12)."""
    seen: set[str] = set()
    entries: list[tuple[str, Image.Image]] = []
    target_w = 720
    for raw_name in names:
        name = str(raw_name or "").strip()
        if not name or name in seen:
            continue
        seen.add(name)
        frames_dir = media_dir / name
        if not frames_dir.is_dir():
            continue
        strip_path = frames_dir / "preview_strip.jpg"
        if not strip_path.is_file():
            built = build_gif_preview_strip(frames_dir)
            if not built:
                continue
            strip_path = built
        with Image.open(strip_path) as im:
            rgb = im.convert("RGB")
            scale_h = max(120, round(rgb.height * target_w / max(1, rgb.width)))
            entries.append((name, rgb.resize((target_w, scale_h), Image.Resampling.LANCZOS)))
    if not entries:
        return None

    cols = 2 if len(entries) > 1 else 1
    gap = 16
    hdr_h = 34
    rows = (len(entries) + cols - 1) // cols
    row_heights: list[int] = []
    for r in range(rows):
        chunk = entries[r * cols : (r + 1) * cols]
        row_heights.append(max(img.height for _, img in chunk) + hdr_h)

    sheet_w = cols * target_w + gap * (cols + 1)
    sheet_h = sum(row_heights) + gap * (rows + 1)
    canvas = Image.new("RGB", (sheet_w, sheet_h), (24, 24, 29))
    draw = ImageDraw.Draw(canvas)
    try:
        font = ImageFont.load_default(size=18)
    except TypeError:
        font = ImageFont.load_default()

    y = gap
    for r in range(rows):
        chunk = entries[r * cols : (r + 1) * cols]
        row_h = row_heights[r]
        for c_idx, (name, tile) in enumerate(chunk):
            idx_num = r * cols + c_idx + 1
            x = gap + c_idx * (target_w + gap)
            draw.rectangle([x, y, x + target_w, y + hdr_h], fill=(14, 14, 18))
            draw.text((x + 12, y + 7), f"#{idx_num}  {name}", fill=(216, 248, 40), font=font)
            canvas.paste(tile, (x, y + hdr_h))
            draw.rectangle([x, y, x + target_w, y + hdr_h + tile.height], outline=(62, 66, 78), width=2)
        y += row_h + gap

    dest = out_path or (media_dir.parent / "gif_review_sheet.jpg")
    dest.parent.mkdir(parents=True, exist_ok=True)
    canvas.save(dest, "JPEG", quality=88, optimize=True)
    return dest


def prepare_image(source, target, aspect):
    with Image.open(source) as image:
        rgb = image.convert("RGB")
        width, height = rgb.size
        ratio_w, ratio_h = ASPECTS[aspect]
        if width * ratio_h == height * ratio_w:
            rgb.save(target, format="PNG")
            return
        scale = max((width + ratio_w - 1) // ratio_w, (height + ratio_h - 1) // ratio_h)
        size = (ratio_w * scale, ratio_h * scale)
        background = rgb.getpixel((0, 0))
        ImageOps.pad(rgb, size, color=background).save(target, format="PNG")


def prepare_gif(source, target, aspect):
    with Image.open(source) as image:
        if image.format != "GIF" or not image.is_animated:
            raise ValueError("Полученный файл не содержит GIF-анимации")
        width, height = image.size
        ratio_w, ratio_h = ASPECTS[aspect]
        if width * ratio_h == height * ratio_w:
            shutil.copyfile(source, target)
            return
        scale = max((width + ratio_w - 1) // ratio_w, (height + ratio_h - 1) // ratio_h)
        size = (ratio_w * scale, ratio_h * scale)
        background = image.convert("RGB").getpixel((0, 0))
        frames, durations = [], []
        for frame in ImageSequence.Iterator(image):
            frames.append(ImageOps.pad(frame.convert("RGB"), size, color=background))
            durations.append(frame.info.get("duration", 110))
        frames[0].save(target, save_all=True, append_images=frames[1:], duration=durations, loop=0)


def publish_gif(gif, media, receipt, card, source, original_plan, revised_plan, existing_cards):
    if source.read_text() != original_plan:
        raise ValueError("План изменился во время генерации. Проверьте правки и повторите команду")
    name = card["name"]
    media.mkdir(parents=True, exist_ok=True)
    with TemporaryDirectory(dir=media, prefix=".gif-backup-") as backup_dir:
        backup = Path(backup_dir)
        receipt_before = receipt.read_text() if receipt.is_file() else None
        log = json.loads(receipt_before) if receipt_before else {"imports": existing_cards}
        from sync_design_system import style_for_build
        log.setdefault("imports", {})[name] = gif_signature(card, style_for_build(receipt.parent))
        installed = []
        try:
            staged_frames = gif.with_suffix("")
            if staged_frames.is_dir():
                build_gif_preview_strip(staged_frames)
            for staged in (gif, staged_frames):
                target = media / staged.name
                if target.exists():
                    target.rename(backup / target.name)
                staged.rename(target)
                installed.append(target)
            atomic_write(receipt, json.dumps(log, indent=2) + "\n")
            atomic_write(source, revised_plan)
            source.touch()
        except OSError:
            for path in installed:
                if path.is_dir():
                    shutil.rmtree(path)
                else:
                    path.unlink()
            for path in backup.iterdir():
                path.rename(media / path.name)
            if receipt_before is None:
                receipt.unlink(missing_ok=True)
            else:
                atomic_write(receipt, receipt_before)
            atomic_write(source, original_plan)
            raise


