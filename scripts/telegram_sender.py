#!/usr/bin/env python3
"""
scripts/telegram_sender.py - Отправка готовых рилсов и текста в Telegram через Bot API
Документация Telegram Bot API: https://core.telegram.org/bots/api#sendvideo
"""

from __future__ import annotations

import os
import sys
import json
import uuid
import shutil
import subprocess
import tempfile
import mimetypes
import urllib.request
import urllib.error
from pathlib import Path


def load_env(env_path=None):
    """Загружает переменные из файла .env в os.environ"""
    if env_path is None:
        curr = Path.cwd()
        candidates = [curr / ".env", curr.parent / ".env", Path(__file__).resolve().parent.parent / ".env"]
        for c in candidates:
            if c.exists():
                env_path = c
                break
    if env_path and Path(env_path).exists():
        with open(env_path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


def _tg_api_base() -> str:
    return (os.environ.get("TELEGRAM_API_BASE") or "https://api.telegram.org").strip().rstrip("/")


def get_telegram_creds():
    """Получает токен бота и chat_id из .env или окружения"""
    load_env()
    token = os.environ.get("TELEGRAM_BOT_TOKEN")
    chat_id = os.environ.get("TELEGRAM_CHAT_ID")
    return token, chat_id


def _is_thread_missing_error(res_data: dict) -> bool:
    desc = str(res_data.get("description") or "").lower()
    return any(k in desc for k in ("thread not found", "topic_deleted", "topic_closed"))


def test_telegram_connection(token=None, chat_id=None):
    """Проверяет подключение к боту и отправляет тестовое приветствие"""
    t, c = token, chat_id
    if not t or not c:
        env_t, env_c = get_telegram_creds()
        t = t or env_t
        c = c or env_c

    if not t:
        print("[ERR] Не задан TELEGRAM_BOT_TOKEN в файле .env.")
        return False
    if not c:
        print("[ERR] Не задан TELEGRAM_CHAT_ID в файле .env.")
        return False

    url = f"https://api.telegram.org/bot{t}/getMe"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "AlexeevReels/5.1"})
        with urllib.request.urlopen(req, timeout=10) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if data.get("ok"):
                bot_info = data.get("result", {})
                bot_name = bot_info.get("first_name", "Bot")
                bot_user = bot_info.get("username", "")
                print(f"[OK] Бот подключен: {bot_name} (@{bot_user})")
            else:
                print(f"[ERR] Ошибка проверки токена бота: {data}")
                return False
    except Exception as e:
        print(f"[ERR] Ошибка подключения к Telegram Bot API: {e}")
        return False

    # Отправка тестового сообщения
    msg_url = f"https://api.telegram.org/bot{t}/sendMessage"
    payload = json.dumps({
        "chat_id": c,
        "text": "*Бот Flow Reels подключен.*\nСистема готова отправлять видео и тексты для публикации в Reels, TikTok и Shorts.",
        "parse_mode": "Markdown"
    }).encode("utf-8")
    req = urllib.request.Request(msg_url, data=payload, headers={"Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            res_data = json.loads(resp.read().decode("utf-8"))
            if res_data.get("ok"):
                print(f"[OK] Тестовое сообщение успешно доставлено в чат {c}.")
                return True
            else:
                print(f"[ERR] Не удалось отправить сообщение: {res_data}")
                return False
    except Exception as e:
        print(f"[ERR] Ошибка отправки сообщения в чат {c}: {e}")
        return False


def build_multipart_formdata(fields, files):
    """
    Формирует multipart/form-data payload без сторонних библиотек.
    fields: dict {name: value}
    files: dict {name: (filename, bytes_data, content_type)}
    """
    boundary = f"----WebKitFormBoundary{uuid.uuid4().hex}"
    body = bytearray()

    for name, value in fields.items():
        body.extend(f"--{boundary}\r\n".encode("utf-8"))
        body.extend(f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode("utf-8"))
        body.extend(f"{value}\r\n".encode("utf-8"))

    for name, (filename, file_bytes, ctype) in files.items():
        body.extend(f"--{boundary}\r\n".encode("utf-8"))
        body.extend(f'Content-Disposition: form-data; name="{name}"; filename="{filename}"\r\n'.encode("utf-8"))
        body.extend(f"Content-Type: {ctype}\r\n\r\n".encode("utf-8"))
        body.extend(file_bytes)
        body.extend(b"\r\n")

    body.extend(f"--{boundary}--\r\n".encode("utf-8"))
    content_type = f"multipart/form-data; boundary={boundary}"
    return body, content_type


def _truncate_plain_caption(caption: str, limit: int = 1024) -> str:
    """Обрезает подпись только если в ней нет незакрытых HTML-тегов."""
    if len(caption) <= limit:
        return caption
    import re
    plain = re.sub(r"<[^>]+>", "", caption)
    return plain[:limit]


def send_photo_to_telegram(photo_path, caption="", token=None, chat_id=None, thread_id=None):
    """
    Отправляет изображение (например, обложку 9:16) в Telegram в полном качестве (sendPhoto).
    """
    t, c = token, chat_id
    if not t or not c:
        env_t, env_c = get_telegram_creds()
        t = t or env_t
        c = c or env_c

    if not t or not c:
        print("[ERR] TELEGRAM_BOT_TOKEN или TELEGRAM_CHAT_ID не заданы в .env.")
        sys.exit(1)

    ppath = Path(photo_path)
    if not ppath.exists():
        print(f"[ERR] Файл изображения не найден: {ppath}")
        sys.exit(1)

    with open(ppath, "rb") as f:
        photo_bytes = f.read()

    mime, _ = mimetypes.guess_type(str(ppath))
    ctype = mime or "image/png"
    short_caption = _truncate_plain_caption(caption, 1024) if len(caption) > 1024 else caption

    fields = {
        "chat_id": str(c),
        "caption": short_caption,
        "parse_mode": "HTML",
    }
    if thread_id:
        fields["message_thread_id"] = str(thread_id)
    files = {
        "photo": (ppath.name, photo_bytes, ctype),
    }

    body, content_type = build_multipart_formdata(fields, files)
    url = f"{_tg_api_base()}/bot{t}/sendPhoto"
    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Content-Type": content_type,
            "User-Agent": "AlexeevReels/5.2",
        },
    )

    try:
        with urllib.request.urlopen(req, timeout=120) as resp:
            res_data = json.loads(resp.read().decode("utf-8"))
            if res_data.get("ok"):
                print(f"[OK] Изображение отправлено в Telegram: {ppath.name}")
                if len(caption) > 1024:
                    send_text_message(caption, token=t, chat_id=c, thread_id=thread_id)
                return True
            print(f"[ERR] Ошибка отправки изображения: {res_data}")
            if _is_thread_missing_error(res_data):
                sys.exit(3)
            return False
    except urllib.error.HTTPError as e:
        raw_err = e.read().decode("utf-8", errors="ignore")
        print(f"[ERR] HTTP {e.code} при отправке изображения в Telegram: {raw_err}")
        try:
            if _is_thread_missing_error(json.loads(raw_err)):
                sys.exit(3)
        except Exception:
            pass
        return False
    except Exception as e:
        print(f"[ERR] Ошибка при отправке изображения в Telegram: {e}")
        return False


def _find_ffmpeg_tool(name: str) -> str:
    found = shutil.which(name)
    if found:
        return found
    hb = f"/opt/homebrew/bin/{name}"
    if Path(hb).is_file():
        return hb
    return f"/usr/local/bin/{name}"


def probe_video_metadata(video_path) -> tuple[int, int, float | None]:
    """Определяет реальные width, height (с учетом rotation) и длительность видео через ffprobe."""
    ffprobe_bin = _find_ffmpeg_tool("ffprobe")
    try:
        res = subprocess.run(
            [
                ffprobe_bin,
                "-v", "error",
                "-select_streams", "v:0",
                "-show_entries", "stream=width,height,duration:stream_tags=rotate:stream_side_data=rotation",
                "-show_entries", "format=duration",
                "-of", "json",
                str(video_path),
            ],
            capture_output=True,
            text=True,
            check=True,
            timeout=15,
        )
        data = json.loads(res.stdout or "{}")
        streams = data.get("streams") or []
        if not streams:
            return 1080, 1920, None
        st = streams[0]
        w = int(st.get("width") or 1080)
        h = int(st.get("height") or 1920)
        rot = None
        tags = st.get("tags") or {}
        if tags.get("rotate") is not None:
            try:
                rot = int(float(tags["rotate"]))
            except Exception:
                pass
        if rot is None:
            for sd in (st.get("side_data_list") or []):
                if sd.get("rotation") is not None:
                    try:
                        rot = int(float(sd["rotation"]))
                        break
                    except Exception:
                        pass
        if rot is not None and abs(rot) % 180 == 90:
            w, h = h, w
        dur_raw = st.get("duration") or (data.get("format") or {}).get("duration")
        dur = float(dur_raw) if dur_raw is not None else None
        return max(w, 2), max(h, 2), dur
    except Exception:
        return 1080, 1920, None


def _probe_image_dimensions(image_path) -> tuple[int, int] | None:
    ffprobe_bin = _find_ffmpeg_tool("ffprobe")
    try:
        res = subprocess.run(
            [ffprobe_bin, "-v", "error", "-select_streams", "v:0", "-show_entries", "stream=width,height", "-of", "json", str(image_path)],
            capture_output=True,
            text=True,
            check=True,
            timeout=10,
        )
        streams = (json.loads(res.stdout or "{}").get("streams") or [])
        if streams:
            return int(streams[0]["width"]), int(streams[0]["height"])
    except Exception:
        pass
    return None


def make_video_thumbnail(video_path, max_dim: int = 320, target_width: int | None = None, target_height: int | None = None) -> tuple[bytes, str] | None:
    """Создает JPEG-обложку для Telegram sendVideo строго <= 320px и < 200KB в точных пропорциях видео."""
    ffmpeg_bin = _find_ffmpeg_tool("ffmpeg")
    if target_width and target_height:
        vw, vh, vdur = target_width, target_height, None
    else:
        vw, vh, vdur = probe_video_metadata(video_path)
    if vh >= vw:
        th = max_dim
        tw = max(2, int(round(max_dim * vw / vh / 2.0)) * 2)
    else:
        tw = max_dim
        th = max(2, int(round(max_dim * vh / vw / 2.0)) * 2)
    seek_sec = min(1.0, max(0.2, (vdur or 2.0) * 0.15)) if vdur else 0.5
    with tempfile.TemporaryDirectory() as tmpdir:
        out_jpg = Path(tmpdir) / "thumb.jpg"
        try:
            subprocess.run(
                [
                    ffmpeg_bin, "-y", "-v", "error",
                    "-ss", f"{seek_sec:.2f}",
                    "-i", str(video_path),
                    "-frames:v", "1",
                    "-vf", f"scale={tw}:{th}:flags=lanczos,setsar=1",
                    "-q:v", "4",
                    str(out_jpg),
                ],
                check=True,
                timeout=20,
            )
            if out_jpg.is_file() and 0 < out_jpg.stat().st_size <= 200 * 1024:
                return out_jpg.read_bytes(), "thumb.jpg"
        except Exception:
            pass
    return None


def prepare_telegram_video(vpath: Path) -> tuple[Path, Path | None]:
    """Сжимает видео, если оно больше 48 MB для Telegram Bot API, и возвращает (path_to_send, tmp_to_cleanup)."""
    file_size_mb = vpath.stat().st_size / (1024 * 1024)
    if file_size_mb <= 48.0:
        return vpath, None
    ffmpeg_bin = _find_ffmpeg_tool("ffmpeg")
    tmp_compressed = vpath.with_name(f".tg_{vpath.name}")
    print(f"[WARN] Файл больше 48 MB ({file_size_mb:.1f} MB). Сжимаем копию для Telegram Bot API...")
    subprocess.run([
        ffmpeg_bin, "-y", "-v", "error", "-i", str(vpath),
        "-c:v", "libx264", "-preset", "fast", "-crf", "23", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", str(tmp_compressed)
    ], check=True)
    print(f"[OK] Сжатая копия для Telegram: {tmp_compressed.stat().st_size / (1024 * 1024):.1f} MB")
    return tmp_compressed, tmp_compressed


def send_reel_to_telegram(video_path, caption="", thumb_path=None, token=None, chat_id=None, follow_up_text="", thread_id=None):
    """
    Отправляет готовое MP4 видео в Telegram со всеми метаданными для корректного отображения пропорций видео
    """
    t, c = token, chat_id
    if not t or not c:
        env_t, env_c = get_telegram_creds()
        t = t or env_t
        c = c or env_c

    if not t or not c:
        print("[ERR] TELEGRAM_BOT_TOKEN или TELEGRAM_CHAT_ID не заданы в .env.")
        sys.exit(1)

    vpath = Path(video_path)
    if not vpath.exists():
        print(f"[ERR] Файл видео не найден: {vpath}")
        sys.exit(1)

    file_size_mb = vpath.stat().st_size / (1024 * 1024)
    print(f"\n[INFO] Отправка ролика в Telegram ({file_size_mb:.1f} MB)...")
    send_path, tmp_compressed = prepare_telegram_video(vpath)
    vw, vh, vdur = probe_video_metadata(send_path)

    with open(send_path, "rb") as f:
        video_bytes = f.read()

    thumb_payload = None
    if thumb_path and Path(thumb_path).is_file():
        tp = Path(thumb_path)
        t_dims = _probe_image_dimensions(tp)
        video_ratio = vw / max(vh, 1)
        dims_ok = (
            t_dims is not None
            and max(t_dims) <= 320
            and abs((t_dims[0] / max(t_dims[1], 1)) - video_ratio) <= 0.08
            and tp.stat().st_size <= 200 * 1024
            and tp.suffix.lower() in (".jpg", ".jpeg")
        )
        if dims_ok:
            thumb_payload = (tp.name, tp.read_bytes(), "image/jpeg")

    if thumb_payload is None:
        generated_thumb = make_video_thumbnail(send_path, target_width=vw, target_height=vh)
        if generated_thumb:
            t_bytes, t_name = generated_thumb
            thumb_payload = (t_name, t_bytes, "image/jpeg")

    if tmp_compressed and tmp_compressed.exists():
        tmp_compressed.unlink(missing_ok=True)

    short_caption = _truncate_plain_caption(caption, 1024) if len(caption) > 1024 else caption

    fields = {
        "chat_id": str(c),
        "caption": short_caption,
        "parse_mode": "HTML",
        "supports_streaming": "true",
        "width": str(vw),
        "height": str(vh),
    }
    if vdur:
        fields["duration"] = str(max(1, int(round(vdur))))
    if thread_id:
        fields["message_thread_id"] = str(thread_id)

    files = {
        "video": (vpath.name, video_bytes, "video/mp4")
    }
    if thumb_payload:
        files["thumbnail"] = thumb_payload

    body, content_type = build_multipart_formdata(fields, files)
    url = f"{_tg_api_base()}/bot{t}/sendVideo"

    req = urllib.request.Request(
        url,
        data=body,
        headers={
            "Content-Type": content_type,
            "User-Agent": "AlexeevReels/5.2"
        }
    )

    try:
        with urllib.request.urlopen(req, timeout=180) as resp:
            res_data = json.loads(resp.read().decode("utf-8"))
            if res_data.get("ok"):
                print("Ролик успешно отправлен в Telegram.")
                if len(caption) > 1024:
                    send_text_message(caption, token=t, chat_id=c, thread_id=thread_id)
                if follow_up_text:
                    send_text_message(follow_up_text, token=t, chat_id=c, thread_id=thread_id)
                return True
            else:
                print(f"[ERR] Ошибка отправки видео: {res_data}")
                if _is_thread_missing_error(res_data):
                    sys.exit(3)
                return False
    except urllib.error.HTTPError as e:
        raw_err = e.read().decode("utf-8", errors="ignore")
        print(f"[ERR] HTTP {e.code} при отправке видео в Telegram: {raw_err}")
        try:
            if _is_thread_missing_error(json.loads(raw_err)):
                sys.exit(3)
        except Exception:
            pass
        return False
    except Exception as e:
        print(f"[ERR] Ошибка при отправке видео в Telegram: {e}")
        return False


def send_text_message(text, token=None, chat_id=None, thread_id=None):
    """Отправляет текстовое сообщение (HTML)"""
    t, c = token, chat_id
    if not t or not c:
        env_t, env_c = get_telegram_creds()
        t = t or env_t
        c = c or env_c

    url = f"{_tg_api_base()}/bot{t}/sendMessage"
    obj = {
        "chat_id": c,
        "text": text,
        "parse_mode": "HTML",
        "disable_web_page_preview": True,
    }
    if thread_id:
        obj["message_thread_id"] = int(thread_id)
    payload = json.dumps(obj).encode("utf-8")
    req = urllib.request.Request(url, data=payload, headers={"Content-Type": "application/json"})
    with urllib.request.urlopen(req, timeout=15) as resp:
        result = json.loads(resp.read().decode("utf-8"))
    if not result.get("ok"):
        code = result.get("error_code")
        raise RuntimeError(f"Telegram отклонил текст (HTTP {code}).")
    return result


if __name__ == "__main__":
    import argparse
    if len(sys.argv) > 1 and sys.argv[1] == "test":
        print("[INFO] Проверка подключения Telegram бота...")
        test_telegram_connection()
    elif len(sys.argv) > 1 and sys.argv[1].startswith("--"):
        parser = argparse.ArgumentParser(description="Отправка видео/фото/текста в Telegram")
        parser.add_argument("--video", default="")
        parser.add_argument("--photo", default="")
        parser.add_argument("--caption", default="")
        parser.add_argument("--thumb", default="")
        parser.add_argument("--follow-up-file", default="")
        parser.add_argument("--text-file", default="")
        parser.add_argument("--token", default="")
        parser.add_argument("--chat-id", default="")
        parser.add_argument("--thread-id", type=int, default=None)
        args = parser.parse_args()
        tok = args.token or None
        cid = args.chat_id or None
        tid = args.thread_id
        if args.photo:
            ok = send_photo_to_telegram(args.photo, caption=args.caption, token=tok, chat_id=cid, thread_id=tid)
            if not ok:
                sys.exit(1)
        elif args.video:
            follow = Path(args.follow_up_file).read_text(encoding="utf-8") if args.follow_up_file and Path(args.follow_up_file).exists() else ""
            ok = send_reel_to_telegram(args.video, caption=args.caption, thumb_path=args.thumb or None, token=tok, chat_id=cid, follow_up_text=follow, thread_id=tid)
            if not ok:
                sys.exit(1)
        elif args.text_file:
            txt = Path(args.text_file).read_text(encoding="utf-8")
            send_text_message(txt, token=tok, chat_id=cid, thread_id=tid)
        else:
            parser.print_help()
            sys.exit(1)
    elif len(sys.argv) > 2:
        vid = sys.argv[1]
        cap = sys.argv[2]
        thumb = sys.argv[3] if len(sys.argv) > 3 else None
        ok = send_reel_to_telegram(vid, caption=cap, thumb_path=thumb)
        if not ok:
            sys.exit(1)
    else:
        print("Использование: python3 scripts/telegram_sender.py test")
        print("Или:           python3 scripts/telegram_sender.py <path_to_video.mp4> [caption] [thumb.jpg]")
