"""Дополнительный экспорт TikTok с упрощённым финалом."""

import json
import os
import shutil
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory


STYLE = Path(__file__).resolve().parent.parent / "tools/style_editor/extra-outro.css"


def paths(slug, build):
    folder = build.parent.parent
    return folder / f"{slug}_tiktok.mp4", folder / f"{slug}_extra.mp4"


def ready(slug, build):
    source, output = paths(slug, build)
    try:
        return output.stat().st_mtime_ns >= max(source.stat().st_mtime_ns, STYLE.stat().st_mtime_ns)
    except FileNotFoundError:
        return False


def run(command, cwd):
    result = subprocess.run(command, cwd=cwd, stdout=subprocess.PIPE,
                            stderr=subprocess.STDOUT, text=True, timeout=900)
    if result.returncode:
        print(result.stdout[-4000:], flush=True)
        raise RuntimeError("Сборка не завершилась. Нажмите «ЕЩЁ», чтобы повторить.")
    return result.stdout


def frame_count(video, cwd):
    probe = run(["ffprobe", "-v", "error", "-select_streams", "v:0",
                 "-show_entries", "stream=nb_frames", "-of", "json", video], cwd)
    return int(json.loads(probe)["streams"][0]["nb_frames"])


def render(slug, build):
    source, output = paths(slug, build)
    source_revision = source.stat().st_mtime_ns
    with TemporaryDirectory(prefix=".extra-", dir=output.parent) as directory:
        stage = Path(directory)
        for item in build.iterdir():
            if item.name not in {"out", "src", "index.html"} and not item.name.startswith("."):
                (stage / item.name).symlink_to(item.resolve(), target_is_directory=item.is_dir())
        shutil.copytree(build / "src", stage / "src")
        shutil.copyfile(STYLE, stage / "src/extra-outro.css")
        (stage / "out").mkdir()
        video = stage / "out/video.mp4"
        frames = frame_count(source, stage)
        if (build / "src/Reel.tsx").is_file():
            entry = stage / "src/index.ts"
            entry.write_text('import "./extra-outro.css";\n' + entry.read_text(encoding="utf-8"),
                             encoding="utf-8")
            run([stage / "node_modules/.bin/remotion", "render", "src/index.ts",
                 "Reel-TikTok", video, "--muted", "--concurrency=4", "--codec=h264", "--crf=18"], stage)
        else:
            html = (build / "index.html").read_text(encoding="utf-8")
            (stage / "index.html").write_text(html.replace(
                "</head>", '<link rel="stylesheet" href="src/extra-outro.css">\n</head>', 1),
                encoding="utf-8")
            shutil.copyfile(build / "render.mjs", stage / "extra-render.mjs")
            run(["node", "extra-render.mjs", "--platform", "tiktok", "--workers", "3",
                 "--out", "out/video.mp4"], stage)

        if frame_count(video, stage) != frames or source.stat().st_mtime_ns != source_revision:
            raise RuntimeError("TikTok и его исходники разошлись. Обновите сборку TikTok и повторите.")
        pending = stage / "out/extra.mp4"
        run(["ffmpeg", "-nostdin", "-v", "error", "-i", video, "-i", source, "-map", "0:v:0",
             "-map", "1:a:0", "-c", "copy", "-movflags", "+faststart", pending], stage)
        os.replace(pending, output)
