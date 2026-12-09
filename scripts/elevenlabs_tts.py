"""Доступные голоса и синтез речи через ElevenLabs."""

import json
import re
import subprocess
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen

from lumean_tts import convert_mp3_to_wav, polish_voice_wav, prepare_tts_text
from studio_client import env_value
from voice_linter import format_lint_report, lint_voice_script

VOICE_ID = re.compile(r"[A-Za-z0-9_-]{1,100}")


def api_request(path, payload=None):
    key = env_value("ELEVENLABS_API_KEY")
    if not key:
        raise ValueError("Укажите ключ ElevenLabs в разделе «Подключения».")
    headers = {"xi-api-key": key}
    data = None
    if payload is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(payload, ensure_ascii=False).encode("utf-8")
    request = Request("https://api.elevenlabs.io" + path, headers=headers, data=data)
    try:
        with urlopen(request, timeout=60 if data else 12) as response:
            return response.read()
    except HTTPError as error:
        if error.code in (401, 403):
            permission = "Text to Speech" if data else "Voices (Read)"
            message = f"ElevenLabs отклонил запрос (HTTP {error.code}). Проверьте ключ и доступ «{permission}»."
        elif error.code == 429:
            message = "ElevenLabs ограничил частоту запросов (HTTP 429). Повторите позже."
        else:
            message = f"ElevenLabs вернул ошибку (HTTP {error.code}). Проверьте доступность голоса и лимит аккаунта."
        raise ValueError(message) from None
    except (URLError, TimeoutError, OSError):
        raise ValueError("Не удалось связаться с ElevenLabs. Проверьте сеть и повторите запрос.") from None


def list_voices():
    voices = {}
    params = {"page_size": 100, "include_total_count": "false"}
    seen_tokens = set()
    while True:
        try:
            page = json.loads(api_request("/v2/voices?" + urlencode(params)))
        except (UnicodeError, json.JSONDecodeError):
            raise ValueError("ElevenLabs вернул некорректный список голосов.") from None
        for voice in page["voices"]:
            voice_id = voice["voice_id"]
            if VOICE_ID.fullmatch(voice_id):
                voices[voice_id] = dict(id=voice_id, name=voice["name"], category=voice.get("category"))
        if not page.get("has_more"):
            return sorted(voices.values(), key=lambda voice: (voice["name"].casefold(), voice["id"]))
        token = page.get("next_page_token")
        if not token or token in seen_tokens:
            raise ValueError("ElevenLabs не смог загрузить все страницы списка голосов.")
        seen_tokens.add(token)
        params["next_page_token"] = token


def synthesize_voice(text, target_dir, voice_id, *, out_name="voice.wav",
                     lead_in_sec=0.40, tail_sec=0.35, force=False):
    if not isinstance(voice_id, str) or not VOICE_ID.fullmatch(voice_id):
        raise ValueError("Выберите голос ElevenLabs в настройках выпуска или студии.")
    prepared = prepare_tts_text(text).strip()
    report = lint_voice_script(prepared)
    if report["warnings"] or not report["valid"]:
        print(format_lint_report(report, title=f"Аудит дикторского текста ({out_name})"))
    if not report["valid"] and not force:
        raise ValueError("Исправьте ошибки дикторского текста или передайте --force.")

    def break_tag(match):
        duration = float(match[1]) / (1000 if match[2].lower() == "ms" else 1)
        return f'<break time="{duration:g}s" />'

    prepared = re.sub(r"\{\{pause[=:\-]\s*(\d+(?:\.\d+)?)\s*(ms|s)\s*\}\}",
                      break_tag, prepared, flags=re.IGNORECASE)
    if not prepared:
        raise ValueError("Подготовьте непустой дикторский текст.")
    audio = api_request(f"/v1/text-to-speech/{voice_id}?output_format=mp3_44100_128",
                        {"text": prepared, "model_id": "eleven_multilingual_v2"})
    target = Path(target_dir) / out_name
    with TemporaryDirectory(dir=target.parent) as folder:
        raw = Path(folder) / "voice.mp3"
        wav = Path(folder) / out_name
        raw.write_bytes(audio)
        try:
            convert_mp3_to_wav(raw, wav)
            polish_voice_wav(wav, target_lead_in_sec=lead_in_sec, target_tail_sec=tail_sec)
        except (OSError, subprocess.CalledProcessError):
            raise ValueError("Не удалось подготовить WAV из ответа ElevenLabs.") from None
        wav.replace(target)
