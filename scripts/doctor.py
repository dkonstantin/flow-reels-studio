#!/usr/bin/env python3
"""doctor.py - Диагностика окружения, зависимостей и доступов Flow Reels.

Проверяет:
1. Системные утилиты: python3, node, ffmpeg, ffprobe, chrome (для headless-рендера видео).
2. Python-окружение и библиотеки: pillow, numpy, scipy, cv2, faster-whisper.
3. Node.js пакеты: puppeteer-core, lucide-static.
4. Конфигурацию .env и валидность API-ключей (Lumean, Telegram).
5. Наличие правил (AGENTS.md, SKILL.md, AGENT.md) и целостность структуры проекта.
"""

from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

ROOT_DIR = Path(__file__).resolve().parent.parent


def check_mark(status: bool) -> str:
    return "[OK]" if status else "[FAIL]"


def warn_mark() -> str:
    return "[WARN]"


def info_mark() -> str:
    return "[INFO]"


def load_env_dict(path: Path) -> dict:
    env_vars = {}
    if not path.is_file():
        return env_vars
    try:
        with open(path, "r", encoding="utf-8") as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    val = v.strip().strip('"').strip("'")
                    env_vars[k.strip()] = val
    except Exception:
        pass
    return env_vars


def find_chrome() -> str | None:
    custom = os.environ.get("ASSEMBLER_CHROME_PATH") or os.environ.get("CHROME")
    if custom and os.path.exists(custom):
        return custom

    candidates = [
        "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
        str(Path.home() / "Applications/Google Chrome.app/Contents/MacOS/Google Chrome"),
        "/Applications/Chromium.app/Contents/MacOS/Chromium",
        "/usr/bin/google-chrome",
        "/usr/bin/google-chrome-stable",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
        "/snap/bin/chromium",
        r"C:\Program Files\Google\Chrome\Application\chrome.exe",
        r"C:\Program Files (x86)\Google\Chrome\Application\chrome.exe",
    ]
    for c in candidates:
        if os.path.exists(c):
            return c
    return shutil.which("google-chrome") or shutil.which("chromium")


def test_telegram_token(token: str, chat_id: str | None = None) -> tuple[bool, str]:
    if not token or token == "your_telegram_bot_token_here":
        return False, "токен не задан или оставлен по умолчанию"
    url = f"https://api.telegram.org/bot{token}/getMe"
    try:
        req = urllib.request.Request(url, headers={"User-Agent": "AlexeevReelsDoctor/1.0"})
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            if data.get("ok"):
                username = data.get("result", {}).get("username", "unknown")
                return True, f"бот @{username} активен"
            return False, data.get("description", "неизвестная ошибка")
    except urllib.error.HTTPError as e:
        return False, f"HTTP {e.code}"
    except Exception as e:
        return False, str(e)


def test_lumean_key(api_key: str) -> tuple[bool, str]:
    if not api_key or api_key == "your_lumean_api_key_here":
        return False, "ключ не задан или оставлен по умолчанию"
    search_q = urllib.parse.quote("Константин")
    url = f"https://api.lumean.app/api/public/templates?search={search_q}&page=1&per_page=1"
    headers = {
        "X-API-KEY": api_key,
        "Accept": "application/json",
        "User-Agent": "AlexeevReelsDoctor/1.0",
    }
    try:
        req = urllib.request.Request(url, headers=headers)
        with urllib.request.urlopen(req, timeout=15) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            items = data.get("data", {}).get("items", [])
            msg = f"доступ подтвержден (найдено шаблонов: {len(items)})"
            try:
                sys.path.insert(0, str(ROOT_DIR / "scripts"))
                from lumean_tts import format_balance_line, get_lumean_balance_summary
                bal_line = format_balance_line(get_lumean_balance_summary(api_key=api_key))
                if bal_line:
                    msg = f"{msg} | {bal_line}"
            except Exception:
                pass
            return True, msg
    except urllib.error.HTTPError as e:
        return False, f"HTTP {e.code} (неверный ключ или ошибка доступа)"
    except Exception as e:
        return False, str(e)


def run_diagnostics(verbose: bool = True) -> bool:
    print("==================================================================")
    print("ДИАГНОСТИКА СИСТЕМЫ FLOW REELS")
    print(f"Рабочая директория: {ROOT_DIR}")
    print("==================================================================")

    all_ok = True
    warnings = []

    # 1. Системные утилиты
    print("\n--- 1. Системные утилиты ---")
    py_ver = f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"
    py_ok = sys.version_info >= (3, 10)
    print(f"{check_mark(py_ok)} Python: {py_ver} ({sys.executable})")
    if not py_ok:
        all_ok = False
        print("    [!] Требуется Python 3.10 или выше")

    node_bin = shutil.which("node") or "/opt/homebrew/bin/node"
    if os.path.exists(node_bin):
        try:
            node_ver = subprocess.check_output([node_bin, "--version"], text=True).strip()
            print(f"{check_mark(True)} Node.js: {node_ver} ({node_bin})")
        except Exception:
            print(f"{check_mark(False)} Node.js: ошибка запуска ({node_bin})")
            all_ok = False
    else:
        print(f"{check_mark(False)} Node.js: не найден в PATH")
        all_ok = False
        print("    [!] Установите Node.js 18+ (например: brew install node)")

    ffmpeg_bin = shutil.which("ffmpeg") or "/opt/homebrew/bin/ffmpeg"
    if os.path.exists(ffmpeg_bin):
        print(f"{check_mark(True)} FFmpeg: {ffmpeg_bin}")
    else:
        print(f"{check_mark(False)} FFmpeg: не найден в PATH")
        all_ok = False
        print("    [!] Установите FFmpeg (например: brew install ffmpeg)")

    ffprobe_bin = shutil.which("ffprobe") or "/opt/homebrew/bin/ffprobe"
    if os.path.exists(ffprobe_bin):
        print(f"{check_mark(True)} FFprobe: {ffprobe_bin}")
    else:
        print(f"{warn_mark()} FFprobe: не найден в PATH")
        warnings.append("FFprobe не найден (рекомендуется brew install ffmpeg)")

    chrome_bin = find_chrome()
    if chrome_bin:
        print(f"{check_mark(True)} Google Chrome: {chrome_bin}")
    else:
        print(f"{check_mark(False)} Google Chrome: исполняемый файл не найден")
        all_ok = False
        print("    [!] Установите Google Chrome или укажите путь в ASSEMBLER_CHROME_PATH")

    # 2. Python-библиотеки
    print("\n--- 2. Python-библиотеки (.venv) ---")
    in_venv = sys.prefix != sys.base_prefix
    if in_venv:
        print(f"{check_mark(True)} Виртуальное окружение venv: активно ({sys.prefix})")
    else:
        print(f"{warn_mark()} Виртуальное окружение venv: не активно (используется системный Python)")
        warnings.append("Рекомендуется запускать через .venv (выполните ./setup.sh)")

    import importlib.util
    pkgs = [
        ("PIL", "Pillow"),
        ("numpy", "numpy"),
        ("scipy", "scipy"),
        ("cv2", "opencv-python-headless"),
        ("faster_whisper", "faster-whisper"),
    ]
    for mod_name, pkg_name in pkgs:
        if importlib.util.find_spec(mod_name) is not None:
            print(f"{check_mark(True)} Библиотека {pkg_name}: установлена")
        else:
            print(f"{check_mark(False)} Библиотека {pkg_name}: НЕ установлена")
            all_ok = False
            print(f"    [!] Установите: pip install {pkg_name} или ./setup.sh")

    # 3. Node.js пакеты
    print("\n--- 3. Node.js пакеты ---")
    node_modules_dirs = [
        ROOT_DIR / "node_modules",
        ROOT_DIR / "assets" / "template" / "node_modules",
    ]
    puppeteer_found = False
    lucide_found = False

    for d in node_modules_dirs:
        if (d / "puppeteer-core").is_dir():
            puppeteer_found = True
        if (d / "lucide-static").is_dir():
            lucide_found = True

    if puppeteer_found:
        print(f"{check_mark(True)} Пакет puppeteer-core: найден (для headless-рендера видео)")
    else:
        print(f"{check_mark(False)} Пакет puppeteer-core: не найден")
        all_ok = False
        print("    [!] Запустите: npm install или ./setup.sh")

    if lucide_found:
        print(f"{check_mark(True)} Пакет lucide-static: найден")
    else:
        print(f"{warn_mark()} Пакет lucide-static: не найден (локальная библиотека SVG-иконок)")
        warnings.append("Пакет lucide-static не найден (выполните npm install)")

    # 4. Файл окружения и ключи
    print("\n--- 4. Конфигурация окружения и ключи (.env) ---")
    env_file = ROOT_DIR / ".env"
    if env_file.is_file():
        print(f"{check_mark(True)} Файл .env: присутствует")
        env_dict = load_env_dict(env_file)

        # Lumean API
        lumean_key = env_dict.get("LUMEAN_API_KEY")
        if lumean_key and lumean_key != "your_lumean_api_key_here":
            ok, msg = test_lumean_key(lumean_key)
            print(f"{check_mark(ok)} LUMEAN_API_KEY: {msg}")
            if not ok:
                warnings.append(f"Проблема с LUMEAN_API_KEY: {msg}")
        else:
            print(f"{warn_mark()} LUMEAN_API_KEY: не настроен в .env")
            warnings.append("LUMEAN_API_KEY не задан. Озвучка через Lumean API будет недоступна")

        # Telegram Bot
        tg_token = env_dict.get("TELEGRAM_BOT_TOKEN")
        tg_chat = env_dict.get("TELEGRAM_CHAT_ID")
        if tg_token and tg_token != "your_telegram_bot_token_here":
            ok, msg = test_telegram_token(tg_token, tg_chat)
            print(f"{check_mark(ok)} TELEGRAM_BOT_TOKEN: {msg}")
            if not ok:
                warnings.append(f"Проблема с TELEGRAM_BOT_TOKEN: {msg}")
        else:
            print(f"{info_mark()} TELEGRAM_BOT_TOKEN: не настроен в .env")

        if tg_chat and tg_chat != "your_telegram_chat_id_here":
            print(f"{check_mark(True)} TELEGRAM_CHAT_ID: {tg_chat}")
        else:
            print(f"{info_mark()} TELEGRAM_CHAT_ID: не настроен")

        # Kie.ai GIF API
        gif_mode_val = (env_dict.get("FLOW_GIF_MODE") or "manual").strip()
        kie_key = env_dict.get("KIE_API_KEY")
        print(f"{info_mark()} FLOW_GIF_MODE: {gif_mode_val}")
        if kie_key and kie_key != "your_kie_api_key_here":
            try:
                sys.path.insert(0, str(ROOT_DIR / "scripts"))
                from kie_gifs import test_kie_key
                ok, msg = test_kie_key(kie_key)
                print(f"{check_mark(ok)} KIE_API_KEY: {msg}")
                if not ok and gif_mode_val == "kie":
                    warnings.append(f"Проблема с KIE_API_KEY: {msg}")
            except Exception as exc:
                print(f"{warn_mark()} KIE_API_KEY: не удалось проверить ({exc})")
        elif gif_mode_val == "kie":
            print(f"{warn_mark()} KIE_API_KEY: не настроен в .env (требуется для FLOW_GIF_MODE=kie)")
            warnings.append("KIE_API_KEY не задан. Автоматическая генерация GIF через Kie.ai будет недоступна")
        else:
            print(f"{info_mark()} KIE_API_KEY: не настроен (активен ручной режим GIF)")
    else:
        print(f"{check_mark(False)} Файл .env: отсутствует!")
        all_ok = False
        print("    [!] Создайте .env на основе шаблона: cp .env.example .env")

    # 5. Интеграция с AI-ассистентами (Codex, Claude Code, Cursor, Antigravity)
    print("\n--- 5. Интеграция с AI-ассистентами и правила проекта ---")
    agents_md = ROOT_DIR / "AGENTS.md"
    skill_md = ROOT_DIR / "SKILL.md"
    agent_md = ROOT_DIR / "AGENT.md"
    if agents_md.is_file():
        print(f"{check_mark(True)} Главный регламент AGENTS.md: присутствует ({agents_md.stat().st_size} байт)")
    else:
        print(f"{check_mark(False)} Главный регламент AGENTS.md: не найден в корне проекта")
        all_ok = False
    if skill_md.is_file():
        print(f"{check_mark(True)} Документ SKILL.md: присутствует ({skill_md.stat().st_size} байт)")
    else:
        print(f"{warn_mark()} Документ SKILL.md: не найден в корне проекта")

    if agent_md.is_file():
        print(f"{check_mark(True)} Документ AGENT.md: присутствует ({agent_md.stat().st_size} байт)")
    else:
        print(f"{warn_mark()} Документ AGENT.md: не найден в корне проекта")

    # Проверка глобального скилла в Antigravity
    gemini_skill_dir = Path.home() / ".gemini" / "config" / "skills" / "alexeev-reels"
    if gemini_skill_dir.is_dir() and (gemini_skill_dir / "SKILL.md").is_file():
        is_symlink = gemini_skill_dir.is_symlink()
        type_str = "симлинк на проект" if is_symlink else "каталог"
        print(f"{check_mark(True)} Глобальный скилл Antigravity: установлен ({type_str})")
    else:
        print(f"{info_mark()} Глобальный скилл Antigravity: не установлен в ~/.gemini/config/skills/alexeev-reels")
        print("    [i] Для автоматической установки выполните: ./setup.sh --install-skill")

    # 6. Каталоги и конфиги студии
    print("\n--- 6. Структура каталогов и конфиги ---")
    dirs = [
        ("reels", ROOT_DIR / "reels"),
        ("exports", ROOT_DIR / "exports"),
        ("templates", ROOT_DIR / "templates"),
        ("assets", ROOT_DIR / "assets"),
        ("library", ROOT_DIR / "library"),
        ("memory", ROOT_DIR / "memory"),
        ("sfx", ROOT_DIR / "sfx"),
        ("music", ROOT_DIR / "music"),
        ("char", ROOT_DIR / "char"),
        ("scripts", ROOT_DIR / "scripts"),
        ("tools", ROOT_DIR / "tools"),
    ]
    for name, p in dirs:
        if p.is_dir():
            print(f"{check_mark(True)} Каталог {name}/: OK")
        else:
            print(f"{check_mark(False)} Каталог {name}/: отсутствует")
            all_ok = False
    ds_file = ROOT_DIR / "design-system.json"
    if ds_file.is_file():
        print(f"{check_mark(True)} Дизайн-система design-system.json: OK")
    else:
        print(f"{check_mark(False)} Дизайн-система design-system.json: отсутствует")
        all_ok = False

    # Итог
    print("\n==================================================================")
    if all_ok and not warnings:
        print("ИТОГ ДИАГНОСТИКИ: ВСЕ СИСТЕМЫ ГОТОВЫ К РАБОТЕ [100% OK]")
    elif all_ok and warnings:
        print("ИТОГ ДИАГНОСТИКИ: БАЗОВАЯ ГОТОВНОСТЬ [OK], НО ЕСТЬ ЗАМЕЧАНИЯ:")
        for w in warnings:
            print(f"  - {w}")
    else:
        print("ИТОГ ДИАГНОСТИКИ: ОБНАРУЖЕНЫ КРИТИЧЕСКИЕ ОШИБКИ [ТРЕБУЕТСЯ НАСТРОЙКА]")
        print("Выполните скрипт автонастройки: ./setup.sh")
    print("==================================================================")

    return all_ok


if __name__ == "__main__":
    success = run_diagnostics()
    sys.exit(0 if success else 1)
