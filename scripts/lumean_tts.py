#!/usr/bin/env python3
"""
scripts/lumean_tts.py - Интеграция с API Lumean Studio для генерации озвучки
Документация: https://lumean.app/llms.txt и https://api.lumean.app/docs/llm.md
"""

from __future__ import annotations

import os
import sys
import re
import time
import json
import shutil
import subprocess
import urllib.request
import urllib.error
import urllib.parse
from pathlib import Path

BASE_URL = "https://api.lumean.app/api/public"


def load_env(env_path=None):
    """Загружает переменные из файла .env в os.environ"""
    if env_path is None:
        # Ищем .env в корне репозитория или в текущей папке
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


def get_api_key():
    """Получает LUMEAN_API_KEY из окружения или .env"""
    load_env()
    key = os.environ.get("LUMEAN_API_KEY")
    if not key:
        print("[ERR] Не задан LUMEAN_API_KEY.")
        print("[INFO] Создайте файл .env в корне проекта со строкой:")
        print("   LUMEAN_API_KEY=ваш_ключ_из_lumean_app\n")
        sys.exit(1)
    return key.strip()


def api_request(endpoint, method="GET", data=None, api_key=None, retries=6):
    """Выполняет HTTPS запрос к публичному API Lumean с ретраями при сетевых таймаутах"""
    key = api_key or get_api_key()
    url = f"{BASE_URL}{endpoint}"
    headers = {
        "X-API-KEY": key,
        "Accept": "application/json",
        "User-Agent": "FlowReels/1.0 (Python/urllib)",
    }
    encoded_data = None
    if data is not None:
        headers["Content-Type"] = "application/json"
        encoded_data = json.dumps(data).encode("utf-8")

    last_err = None
    for attempt in range(1, retries + 1):
        req = urllib.request.Request(url, data=encoded_data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=30) as resp:
                body = resp.read().decode("utf-8")
                return json.loads(body)
        except urllib.error.HTTPError as e:
            err_body = e.read().decode("utf-8")
            try:
                err_json = json.loads(err_body)
                msg = err_json.get("message", err_body)
                reason = err_json.get("reason", "")
                print(f"[ERR] Ошибка API ({e.code}): {msg} [reason: {reason}]")
            except Exception:
                print(f"[ERR] Ошибка API ({e.code}): {err_body}")
            raise
        except Exception as e:
            last_err = e
            if attempt < retries:
                print(f"[WARN] Сетевой сбой ({e}), повтор {attempt}/{retries - 1}...")
                time.sleep(min(8.0, 1.5 * attempt))
                continue
            print(f"[ERR] Ошибка сети при запросе к {url}: {e}")
            raise last_err


def find_template(template_name="Константин", api_key=None):
    """Ищет шаблон по названию через GET /templates?search=..."""
    query = urllib.parse.urlencode({"search": template_name, "page": 1, "per_page": 10})
    res = api_request(f"/templates?{query}", method="GET", api_key=api_key)
    items = res.get("data", {}).get("items", [])
    
    # Ищем точное или частичное совпадение
    target_lower = template_name.lower()
    for t in items:
        name = t.get("name", "")
        if name.lower() == target_lower:
            return t
            
    # Если точного нет, пробуем подстроку
    for t in items:
        if target_lower in t.get("name", "").lower():
            return t

    # Если через search не нашли, запросим первую страницу без фильтра
    if not items:
        res_all = api_request("/templates?page=1&per_page=30", method="GET", api_key=api_key)
        all_items = res_all.get("data", {}).get("items", [])
        for t in all_items:
            if target_lower in t.get("name", "").lower():
                return t
        
        # Выведем список доступных
        names = [f"'{x.get('name')}' (service: {x.get('service_key')})" for x in all_items]
        print(f"[ERR] Шаблон '{template_name}' не найден в Lumean.")
        if names:
            print(f"Доступные шаблоны в аккаунте: {', '.join(names)}")
        sys.exit(1)

    sys.exit(f"Шаблон голоса «{template_name}» отсутствует в этом аккаунте Lumean")


def create_order(template_id, text, api_key=None):
    """Создает заказ на TTS озвучку"""
    payload = {
        "template_id": template_id,
        "input_text": text,
    }
    res = api_request("/orders", method="POST", data=payload, api_key=api_key)
    order_data = res.get("data", {})
    order_id = order_data.get("id")
    if not order_id:
        print(f"[ERR] Не удалось получить ID заказа: {res}")
        sys.exit(1)
    return order_id


def wait_order(order_id, timeout=120, poll_interval=2.0, api_key=None):
    """Опрашивает статус заказа до завершения"""
    start_time = time.time()
    last_status = None
    
    while time.time() - start_time < timeout:
        res = api_request(f"/orders/{order_id}", method="GET", api_key=api_key)
        data = res.get("data", {})
        status = data.get("status")
        
        if status != last_status:
            print(f"[WAIT] Статус заказа {order_id}: {status}...")
            last_status = status
            
        if status == "completed":
            print(f"[OK] Заказ {order_id} успешно завершен.")
            return data
        elif status == "failed":
            print(f"[ERR] Заказ {order_id} завершился с ошибкой: {data.get('result')}")
            sys.exit(1)
        elif status == "cancelled":
            print(f"[ERR] Заказ {order_id} был отменен.")
            sys.exit(1)
        elif status == "partially_completed":
            print(f"[WARN] Заказ {order_id} частично завершен. Забираем доступные файлы.")
            return data
            
        time.sleep(poll_interval)
        
    print(f"[ERR] Таймаут ожидания заказа {order_id} ({timeout}s).")
    sys.exit(1)


def get_download_url(storage_path, api_key=None):
    """Обменивает путь в хранилище на временную ссылку скачивания"""
    payload = {"path": storage_path}
    res = api_request("/storage/url", method="POST", data=payload, api_key=api_key)
    url = res.get("data", {}).get("url")
    if not url:
        print(f"[ERR] Не удалось получить ссылку на скачивание для: {storage_path}")
        sys.exit(1)
    return url


def download_file(url, dest_path, retries=4):
    """Скачивает файл по ссылке с повторными попытками при сетевых сбоях"""
    dest = Path(dest_path)
    dest.parent.mkdir(parents=True, exist_ok=True)
    last_err = None
    for attempt in range(1, retries + 1):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "FlowReels/1.0"})
            with urllib.request.urlopen(req, timeout=30) as resp, open(dest, "wb") as out:
                shutil.copyfileobj(resp, out)
            return dest
        except Exception as e:
            last_err = e
            if attempt < retries:
                time.sleep(min(6.0, 1.5 * attempt))
                continue
            raise last_err


def convert_mp3_to_wav(mp3_path, wav_path):
    """Конвертирует mp3 в 44.1kHz mono 16-bit PCM WAV"""
    ffmpeg_bin = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
    cmd = [
        ffmpeg_bin, "-y",
        "-i", str(mp3_path),
        "-ar", "44100",
        "-ac", "1",
        "-c:a", "pcm_s16le",
        str(wav_path)
    ]
    import subprocess
    subprocess.run(cmd, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    print(f"[OK] Аудио сконвертировано в WAV: {wav_path}")


def polish_voice_wav(wav_path, target_lead_in_sec=0.40, target_tail_sec=0.35):
    """Гарантирует чистый lead-in 0.40s, аккуратный хвост 0.35s и громкость -14 LUFS."""
    import wave
    import subprocess
    import numpy as np

    wav_file = Path(wav_path)
    with wave.open(str(wav_file), "rb") as w:
        sr = w.getframerate()
        raw = w.readframes(w.getnframes())
    samples = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768.0
    if len(samples) == 0:
        return

    # Определяем границы активной речи (-45 dBFS)
    amp_thresh = 10 ** (-45.0 / 20.0)
    active = np.where(np.abs(samples) >= amp_thresh)[0]
    if len(active) > 0:
        # Оставляем небольшой мягкий запас 30 мс до первой согласной и 80 мс после конца
        start_idx = max(0, int(active[0]) - int(0.03 * sr))
        end_idx = min(len(samples), int(active[-1]) + int(0.08 * sr))
        trimmed = samples[start_idx:end_idx]
    else:
        trimmed = samples

    lead = np.zeros(int(round(target_lead_in_sec * sr)), dtype=np.float32)
    tail = np.zeros(int(round(target_tail_sec * sr)), dtype=np.float32)
    padded = np.concatenate([lead, trimmed, tail])
    pcm = (np.clip(padded, -1.0, 1.0) * 32767.0).astype("<i2")

    tmp_padded = wav_file.with_name(wav_file.stem + "_padded.wav")
    with wave.open(str(tmp_padded), "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(pcm.tobytes())

    # Нормализация громкости под стандарт вертикальных площадок (-14 LUFS)
    ffmpeg_bin = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
    tmp_norm = wav_file.with_name(wav_file.stem + "_norm.wav")
    cmd = [
        ffmpeg_bin, "-y", "-v", "error",
        "-i", str(tmp_padded),
        "-af", "loudnorm=I=-14:TP=-1.5:LRA=11",
        "-ar", "44100", "-ac", "1", "-c:a", "pcm_s16le",
        str(tmp_norm)
    ]
    subprocess.run(cmd, check=True)
    tmp_norm.replace(wav_file)
    tmp_padded.unlink(missing_ok=True)
    print(f"[OK] Аудио нормализовано (-14 LUFS) с lead-in {target_lead_in_sec:.2f}s: {wav_file}")


def sanitize_voice_text(text: str) -> tuple[str, bool]:
    """
    Защищает синтез Cartesia:
    1. Удаляет знаки '+' (плюсы ломают произношение Cartesia).
    2. Ограничивает длительность любых пауз максимумом в 150мс.
    """
    orig = text
    cleaned = text.replace("+", "")

    def _clamp_pause(m):
        raw = m.group(0)
        num_m = re.search(r"(\d+(?:\.\d+)?)\s*(ms|s)", raw, re.IGNORECASE)
        if not num_m:
            return "{{pause=150ms}}"
        val, unit = float(num_m.group(1)), num_m.group(2).lower()
        ms = int(round(val * 1000)) if unit == "s" else int(round(val))
        if ms > 150:
            return "{{pause=150ms}}"
        return raw

    pause_re = re.compile(
        r"\{\{pause(?:=[^}]+)?\}\}|\{\{pause:[^}]+\}\}|\{\{pause-[^}]+\}\}|<break\s+time=\"[^\"]+\"\s*/>",
        re.IGNORECASE,
    )
    cleaned = pause_re.sub(_clamp_pause, cleaned)
    changed = cleaned != orig
    return cleaned, changed


def prepare_tts_text(raw_text: str) -> str:
    """Применяет словарь произношений memory/pronunciation_dict.json и санитайзит текст перед отправкой в TTS."""
    text = raw_text
    try:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from notion_bridge import apply_pronunciation_dict
        text = apply_pronunciation_dict(text)
    except Exception:
        pass

    sanitized, changed = sanitize_voice_text(text)
    if changed:
        print("[AUTOCLEAN] Из текста озвучки удалены знаки '+' и/или сокращены паузы >150мс для защиты синтеза Cartesia.")
    return sanitized


def _fmt_int(n: int) -> str:
    return f"{int(n):,}".replace(",", " ")


def _fmt_duration_ru(minutes_val: float) -> str:
    if minutes_val <= 0:
        return "0 мин"
    total_min = max(1, int(round(minutes_val)))
    if total_min >= 60:
        h, m = divmod(total_min, 60)
        return f"{h} ч {m} мин" if m else f"{h} ч"
    return f"{total_min} мин"


def get_lumean_balance_summary(api_key=None) -> dict | None:
    """Возвращает остаток токенов подписки/баланса Lumean и оценку времени озвучки."""
    try:
        key = api_key or get_api_key()
        subs_res = api_request("/subscriptions", method="GET", api_key=key, retries=2)
    except Exception:
        return None

    subs = (subs_res.get("data") or {}).get("subscriptions") or []
    tokens_remaining = 0
    token_allowance = 0
    period_end = ""
    plan_name = ""
    for s in subs:
        if s.get("status") != "active":
            continue
        for it in (s.get("items") or []):
            if it.get("status") == "active" or it.get("is_usable"):
                tokens_remaining += int(it.get("tokens_remaining") or 0)
                token_allowance += int(it.get("token_allowance") or 0)
                if not plan_name:
                    plan_name = str((it.get("plan") or {}).get("name") or "")
                pe = str(it.get("end_at") or s.get("current_period_end") or "")
                if pe and not period_end:
                    period_end = pe[:10]

    wallet_rub = 0.0
    try:
        w_res = api_request("/wallets", method="GET", api_key=key, retries=1)
        for w in (w_res.get("data") or {}).get("items") or []:
            if w.get("purpose") == "main":
                conv = w.get("balance_converted") or {}
                wallet_rub = float(conv.get("amount") or 0.0)
                break
    except Exception:
        pass

    # Считаем реальный средний расход токенов/мин по последним заказам (приоритет длинным роликам >= 15 сек)
    tokens_per_min = 600.0
    try:
        ord_res = api_request("/orders?page=1&per_page=15", method="GET", api_key=key, retries=1)
        items = (ord_res.get("data") or {}).get("items") or []
        long_tok, long_ms = 0, 0
        all_tok, all_ms = 0, 0
        for o in items:
            t = int(o.get("tokens_spent") or 0)
            ms = int(o.get("total_duration_ms") or 0)
            if t > 0 and ms > 0:
                all_tok += t
                all_ms += ms
                if ms >= 15000:
                    long_tok += t
                    long_ms += ms
        if long_ms >= 30000:
            tokens_per_min = long_tok / (long_ms / 60000.0)
        elif all_ms > 0:
            tokens_per_min = all_tok / (all_ms / 60000.0)
    except Exception:
        pass

    est_minutes = (tokens_remaining / tokens_per_min) if tokens_per_min > 0 else 0.0
    return {
        "tokens_remaining": tokens_remaining,
        "token_allowance": token_allowance,
        "tokens_per_min": round(tokens_per_min, 1),
        "est_minutes": round(est_minutes, 1),
        "est_duration_text": _fmt_duration_ru(est_minutes),
        "wallet_rub": wallet_rub,
        "period_end": period_end,
        "plan_name": plan_name,
    }


def format_balance_line(info: dict | None, spent_tokens: int | None = None, simple: bool = False) -> str:
    if not info:
        return ""
    rem = int(info.get("tokens_remaining") or 0)
    allow = int(info.get("token_allowance") or 0)
    dur = info.get("est_duration_text") or "0 мин"
    extra_rub = ""
    if float(info.get("wallet_rub") or 0.0) > 0:
        extra_rub = f", баланс {info['wallet_rub']:.0f} ₽"

    if simple:
        if allow > 0:
            return f"По озвучке осталось {_fmt_int(rem)} из {_fmt_int(allow)} токенов — хватит примерно на {dur} записи{extra_rub}."
        return f"По озвучке осталось {_fmt_int(rem)} токенов — хватит примерно на {dur} записи{extra_rub}."

    spent_part = f"Списано за ролик: {_fmt_int(spent_tokens)} токенов. " if spent_tokens else ""
    if allow > 0:
        return f"{spent_part}Остаток Lumean: {_fmt_int(rem)} / {_fmt_int(allow)} токенов (хватит примерно на {dur} озвучки{extra_rub})."
    return f"{spent_part}Остаток Lumean: {_fmt_int(rem)} токенов (хватит примерно на {dur} озвучки{extra_rub})."


def finalize_order(order_id, target_dir, api_key=None, out_name="voice.wav", lead_in_sec=0.40, tail_sec=0.35):
    """Дожидается завершения заказа Lumean, скачивает, нормализует WAV и сервисные файлы."""
    key = api_key or get_api_key()
    target_path = Path(target_dir)
    target_path.mkdir(parents=True, exist_ok=True)

    order_data = wait_order(order_id, api_key=key)
    result = order_data.get("result", {})
    files = result.get("files", [])
    service_files = result.get("service_files", [])

    if not files:
        print(f"[ERR] В заказе {order_id} отсутствуют готовые файлы.")
        sys.exit(1)

    audio_path = files[0]
    print(f"\n[INFO] Скачивание аудиофайла...")
    audio_url = get_download_url(audio_path, api_key=key)
    stem = Path(out_name).stem
    raw_audio_file = target_path / (f"{stem}_raw" + Path(audio_path).suffix)
    download_file(audio_url, raw_audio_file)
    print(f"[OK] Сохранен исходник: {raw_audio_file}")

    voice_wav = target_path / out_name
    convert_mp3_to_wav(raw_audio_file, voice_wav)
    polish_voice_wav(voice_wav, target_lead_in_sec=lead_in_sec, target_tail_sec=tail_sec)

    downloaded_services = []
    if out_name == "voice.wav":
        for sf in service_files:
            sf_name = Path(sf).name
            sf_url = get_download_url(sf, api_key=key)
            dest_file = target_path / sf_name
            download_file(sf_url, dest_file)
            downloaded_services.append(dest_file)
            print(f"[OK] Скачан сервисный файл: {sf_name}")

    print(f"\n[OK] ОЗВУЧКА УСПЕШНО ЗАВЕРШЕНА.")
    print(f"{out_name}: {voice_wav}")
    if downloaded_services:
        print(f"Сервисные файлы: {[f.name for f in downloaded_services]}")

    spent_tok = int(order_data.get("tokens_spent") or 0) or None
    bal = get_lumean_balance_summary(api_key=key)
    bal_line = format_balance_line(bal, spent_tokens=spent_tok)
    if bal_line:
        print(f"[INFO] {bal_line}")

    return {
        "order_id": order_id,
        "voice_wav": str(voice_wav),
        "service_files": [str(x) for x in downloaded_services],
        "tokens_spent": spent_tok,
        "balance": bal,
    }


def synthesize_voice(
    text,
    target_dir,
    template_name="Константин",
    api_key=None,
    out_name="voice.wav",
    emotion=None,
    lead_in_sec=0.40,
    tail_sec=0.35,
    force=False,
):
    """
    Полный сквозной цикл синтеза речи:
    1. Семантический аудит дикторского текста (voice_linter)
    2. Поиск шаблона
    3. Создание заказа (опционально с SSML-тегом эмоции для Cartesia)
    4. Ожидание готовности, скачивание и нормализация WAV
    """
    key = api_key or get_api_key()
    target_path = Path(target_dir)
    target_path.mkdir(parents=True, exist_ok=True)
    
    prepared_text = prepare_tts_text(text).strip()

    # Семантический аудит дикторского текста перед отправкой в платное API
    try:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from voice_linter import lint_voice_script, format_lint_report
        lint_res = lint_voice_script(prepared_text)
        if not lint_res["valid"]:
            print("\n" + format_lint_report(lint_res, title=f"Аудит дикторского текста перед синтезом ({out_name})"))
            if not force:
                print(f"\n[ERR] Озвучка '{out_name}' заблокирована во избежание списания токенов на брак.")
                print("[INFO] Раскройте цифры словами, транскрибируйте английские термины чистыми русскими буквами.")
                print("       Знаки плюса '+' и паузы >150мс категорически запрещены — пишите чистыми словами без знаков плюса.")
                print("       Или передайте флаг --force для принудительного синтеза.\n")
                sys.exit(1)
            else:
                print("[WARN] Флаг --force включен: отправляем текст в TTS, несмотря на ошибки.")
        elif lint_res["warnings"]:
            print("\n" + format_lint_report(lint_res, title=f"Рекомендации к дикторскому тексту ({out_name})"))
    except Exception as e:
        print(f"[WARN] Не удалось выполнить линтинг текста: {e}")

    print(f"\n[INFO] Поиск шаблона голоса '{template_name}' в Lumean...")
    template = find_template(template_name, api_key=key)
    t_id = template["id"]
    t_name = template.get("name")
    t_service = template.get("service_key", "cartesia")
    print(f"[OK] Найден шаблон: '{t_name}' (ID: {t_id}, сервис: {t_service})")
    
    if emotion and t_service == "cartesia" and not prepared_text.startswith("<emotion"):
        prepared_text = f'<emotion value="{emotion}"/>{prepared_text}'
    char_count = len(prepared_text)
    print(f"\n[INFO] Отправка текста на озвучку ({char_count} символов, файл {out_name})...")
    order_id = create_order(t_id, prepared_text, api_key=key)
    print(f"[OK] Заказ создан: {order_id}")
    
    return finalize_order(
        order_id,
        target_path,
        api_key=key,
        out_name=out_name,
        lead_in_sec=lead_in_sec,
        tail_sec=tail_sec,
    )


if __name__ == "__main__":
    import argparse

    if "--balance" in sys.argv[1:]:
        bal = get_lumean_balance_summary()
        print(format_balance_line(bal) or "[ERR] Не удалось получить баланс Lumean.")
        sys.exit(0 if bal else 1)

    parser = argparse.ArgumentParser(description="Lumean TTS synthesizer")
    parser.add_argument("target", help="Project directory or slug")
    parser.add_argument("text_input", help="Text, file path, or --order-id value")
    parser.add_argument("template", nargs="?", default="Константин", help="Lumean template name")
    parser.add_argument("--order-id", dest="order_mode", action="store_true", help="Treat second arg as Lumean order_id")
    parser.add_argument("--out", default="voice.wav", help="Output wav filename inside target dir")
    parser.add_argument("--emotion", default=None, help="Cartesia SSML emotion tag value (e.g. excited)")
    parser.add_argument("--lead-in", type=float, default=0.40, help="Target lead-in silence (seconds)")
    parser.add_argument("--tail", type=float, default=0.35, help="Target tail silence (seconds)")
    parser.add_argument("--force", action="store_true", help="Ignore voice linter errors and force TTS synthesis")
    parser.add_argument("--lint-only", action="store_true", help="Only run voice linter without calling TTS API")
    args = parser.parse_args()

    target = args.target
    if not os.path.exists(target) and not target.startswith("/"):
        reels_dir = Path(__file__).resolve().parent.parent / "reels" / target
        target = str(reels_dir)

    if args.order_mode:
        finalize_order(args.text_input, target, out_name=args.out, lead_in_sec=args.lead_in, tail_sec=args.tail)
        sys.exit(0)

    text_input = args.text_input
    if os.path.exists(text_input):
        with open(text_input, "r", encoding="utf-8") as f:
            text = f.read()
    elif (Path(target) / text_input).exists():
        with open(Path(target) / text_input, "r", encoding="utf-8") as f:
            text = f.read()
    else:
        text = text_input

    if args.lint_only:
        sys.path.insert(0, str(Path(__file__).resolve().parent))
        from voice_linter import lint_voice_script, format_lint_report
        res = lint_voice_script(prepare_tts_text(text))
        print(format_lint_report(res, title=f"Аудит дикторского текста ({args.out})"))
        sys.exit(0 if res["valid"] else 1)

    synthesize_voice(
        text,
        target,
        template_name=args.template,
        out_name=args.out,
        emotion=args.emotion,
        lead_in_sec=args.lead_in,
        tail_sec=args.tail,
        force=args.force,
    )
