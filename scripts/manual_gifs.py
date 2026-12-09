"""Import visually matched GIFs from the release inbox into its local assets."""
import fcntl
import json
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory

from PIL import Image

from unpack_gif import unpack_gif


def import_gifs(plan_path: Path, assets_dir: Path, build: Path) -> int:
    with (assets_dir / ".gif-import.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            print("[GIF] Дождитесь завершения текущей операции с GIF.", file=sys.stderr)
            return 1
        return _import_gifs(plan_path, assets_dir, build)


def _import_gifs(plan_path: Path, assets_dir: Path, build: Path) -> int:
    plan = json.loads(plan_path.read_text(encoding="utf-8"))
    cards = {
        c["name"]: c
        for scene in plan["screens"]
        for c in scene["cards"]
        if c.get("type") in ("gif", "image") and c.get("name")
    }
    names = set(cards.keys())
    inbox = assets_dir / "gif-inbox"
    inbox.mkdir(parents=True, exist_ok=True)
    gifs_dir = assets_dir / "gifs"
    if assets_dir == build:
        gifs_dir = build / ("public/gifs" if (build / "src/Reel.tsx").is_file() else "assets/gifs")
    gifs_dir.mkdir(parents=True, exist_ok=True)

    from studio_preview import gif_signature, load_gif_fallback
    from sync_design_system import atomic_write, style_for_build
    from gif_assets import build_gif_preview_strip, build_gif_review_sheet, prepare_image, publish_gif
    receipt = build / "studio-materials.json"
    log = json.loads(receipt.read_text()) if receipt.is_file() else {}
    if log:
        log.setdefault("imports", {})
    style = style_for_build(build)
    fallback = load_gif_fallback(build)
    failed = False
    image_exts = {".png", ".jpg", ".jpeg", ".webp"}
    for source in sorted(inbox.iterdir()):
        ext = source.suffix.lower()
        if not source.is_file() or ext not in ({".gif"} | image_exts):
            continue
        if source.stem not in names:
            print(f"[GIF] Требуется сопоставление со сценой: {source.name}")
            continue

        card = cards[source.stem]
        is_image_card = card.get("type") == "image"
        target_ext = ".png" if is_image_card else ".gif"
        original = gifs_dir / f"{source.stem}{target_ext}"
        frames = gifs_dir / source.stem
        try:
            if is_image_card:
                if ext not in image_exts:
                    raise ValueError("для картинки ожидается PNG, JPG или WebP")
                with Image.open(source) as image:
                    image.verify()
            else:
                if ext != ".gif":
                    raise ValueError("для GIF-карточки ожидается анимированный .gif")
                with Image.open(source) as image:
                    if image.format != "GIF" or not image.is_animated:
                        raise ValueError("ожидался анимированный GIF")
            signature = gif_signature(card, style)
            previous = log.get("imports", {}).get(source.stem)
            replace_failed = previous != signature and (previous or fallback.get(source.stem) == signature)
            if frames.exists():
                if (frames / "f_0.png").is_file() and original.is_file() and original.read_bytes() == source.read_bytes():
                    if replace_failed:
                        raise ValueError("Файл совпадает с прежним. Загрузите обновлённую версию или подтвердите точное совпадение в плане.")
                    if log:
                        log["imports"][source.stem] = signature
                    print(f"[MEDIA] Уже импортирован: {source.name}")
                    continue
                if not replace_failed:
                    raise ValueError(f"кадры уже есть в {frames}")
            if original.exists() and not replace_failed and original.read_bytes() != source.read_bytes():
                raise ValueError(f"уже существует другой файл: {original}")

            with TemporaryDirectory(dir=gifs_dir) as temp:
                staging = Path(temp)
                staged_media = staging / original.name
                staged_frames = staged_media.with_suffix("")
                if is_image_card:
                    staged_frames.mkdir(parents=True, exist_ok=True)
                    prepare_image(source, staged_media, card.get("aspect") or "square")
                    shutil.copy2(staged_media, staged_frames / "f_0.png")
                else:
                    unpack_gif(source, staged_frames, keep_background=True)
                    shutil.copy2(source, staged_media)
                build_gif_preview_strip(staged_frames)
                if replace_failed and (frames.exists() or original.exists()):
                    if log:
                        atomic_write(receipt, json.dumps(log, indent=2) + "\n")
                    original_plan = plan_path.read_text()
                    publish_gif(staged_media, gifs_dir, receipt, card, plan_path,
                                original_plan, original_plan, {})
                    log = json.loads(receipt.read_text())
                else:
                    staged_media.replace(original)
                    staged_frames.rename(frames)
            if log:
                log["imports"][source.stem] = signature
            strip_path = frames / "preview_strip.jpg"
            strip_note = f" (превью: {strip_path})" if strip_path.is_file() else ""
            print(f"[MEDIA] Импортирован: {source.name} → {frames}{strip_note}")
        except (OSError, ValueError) as error:
            print(f"[MEDIA] {source.name}: {error}", file=sys.stderr)
            failed = True

    if log:
        atomic_write(receipt, json.dumps(log, indent=2) + "\n")
    sheet = build_gif_review_sheet(gifs_dir, list(cards.keys()), assets_dir / "gif_review_sheet.jpg")
    if sheet:
        print(f"[GIF] Единый лист проверки всех вставок: {sheet}")
    missing = sorted(name for name in names if not any(
        (root / name / "f_0.png").is_file() for root in (gifs_dir, build.parent / "gifs")))
    if missing:
        print(f"[MEDIA] Пока нет файлов: {', '.join(missing)}")
    return int(failed)
