#!/usr/bin/env python3
"""render_queue.py - Честная FIFO-очередь и контроль ресурсов (RAM/CPU) для рендера роликов.

Позволяет запускать 5-10 чатов параллельно на MacBook Pro (M1 Pro, 16 GB RAM):
одновременно рендерится строго 1 тяжелый проект (3 Chromium + FFmpeg / Remotion),
а остальные процессы ждут в строгой FIFO-очереди без перегрузки памяти и swap.
"""

from __future__ import annotations

from contextlib import contextmanager
import json
import os
import re
import shutil
import subprocess
import time
from pathlib import Path

DATA_DIR = Path(os.environ.get("ASSEMBLER_DATA_DIR") or (Path.home() / ".assembler")).resolve()
QUEUE_ROOT = DATA_DIR / "render_queue"
TICKETS_DIR = QUEUE_ROOT / "tickets"
LOCK_DIR = QUEUE_ROOT / "active.lock"
OWNER_FILE = LOCK_DIR / "owner.json"

_SEQ = 0


def _is_pid_alive(pid: int) -> bool:
    if not isinstance(pid, int) or pid <= 0:
        return False
    try:
        os.kill(pid, 0)
        return True
    except ProcessLookupError:
        return False
    except PermissionError:
        return True
    except OSError:
        return False


def _read_json_safe(path: Path) -> dict | None:
    try:
        if not path.is_file():
            return None
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return None


def get_system_health() -> dict:
    """Возвращает доступную RAM (GB) и loadavg(1m) на macOS/Linux."""
    avail_gb = None
    try:
        if os.uname().sysname == "Darwin":
            out = subprocess.check_output(["vm_stat"], text=True, timeout=2)
            page_m = re.search(r"page size of (\d+) bytes", out)
            page_size = int(page_m.group(1)) if page_m else 16384
            pages = {}
            for k in ("Pages free", "Pages inactive", "Pages speculative", "Pages purgeable"):
                m = re.search(rf"{re.escape(k)}:\s+(\d+)", out)
                if m:
                    pages[k] = int(m.group(1))
            total_avail = sum(pages.values()) * page_size
            avail_gb = round(total_avail / (1024 ** 3), 2)
    except Exception:
        avail_gb = None

    try:
        load1 = round(os.getloadavg()[0], 2)
    except Exception:
        load1 = 0.0

    return {"avail_ram_gb": avail_gb, "load1": load1}


def _cleanup_stale_lock(stale_sec: float = 45 * 60) -> None:
    if not LOCK_DIR.exists():
        return
    owner = _read_json_safe(OWNER_FILE)
    try:
        age = time.time() - LOCK_DIR.stat().st_mtime
    except Exception:
        return

    if owner is None:
        if age > 5.0:
            shutil.rmtree(LOCK_DIR, ignore_errors=True)
        return

    pid = int(owner.get("pid") or 0)
    updated_at = float(owner.get("updatedAt") or owner.get("startedAt") or 0)
    expired = updated_at > 0 and (time.time() - updated_at) > stale_sec
    if not _is_pid_alive(pid) or expired:
        shutil.rmtree(LOCK_DIR, ignore_errors=True)


def _list_live_tickets(stale_sec: float = 3 * 3600) -> list[dict]:
    if not TICKETS_DIR.is_dir():
        return []
    live = []
    for fpath in sorted(TICKETS_DIR.glob("*.json")):
        data = _read_json_safe(fpath)
        if not data:
            try:
                if (time.time() - fpath.stat().st_mtime) > 5.0:
                    fpath.unlink(missing_ok=True)
            except Exception:
                pass
            continue
        pid = int(data.get("pid") or 0)
        created_at = float(data.get("createdAt") or 0)
        expired = created_at > 0 and (time.time() - created_at) > stale_sec
        if not _is_pid_alive(pid) or expired:
            try:
                fpath.unlink(missing_ok=True)
            except Exception:
                pass
            continue
        live.append({"name": fpath.name, "path": fpath, "data": data})
    return live


@contextmanager
def acquire_render_slot(
    slug: str,
    platform: str = "instagram",
    min_free_ram_gb: float = 2.0,
    poll_sec: float = 1.5,
    log_interval_sec: float = 15.0,
):
    """Занимает единственный активный слот рендера строго в FIFO-очереди."""
    global _SEQ
    if os.environ.get("REEL_SKIP_RENDER_QUEUE") == "1":
        yield
        return

    TICKETS_DIR.mkdir(parents=True, exist_ok=True)
    _SEQ += 1
    pid = os.getpid()
    ts_ms = int(time.time() * 1000)
    ticket_name = f"{ts_ms:015d}_{pid:07d}_{_SEQ:04d}.json"
    ticket_path = TICKETS_DIR / ticket_name
    ticket_path.write_text(
        json.dumps(
            {"pid": pid, "slug": slug, "platform": platform, "createdAt": time.time()},
            ensure_ascii=False,
        ),
        encoding="utf-8",
    )

    acquired = False
    announced = False
    wait_started = time.time()
    last_log_at = 0.0
    head_since = None

    try:
        while True:
            _cleanup_stale_lock()
            queue = _list_live_tickets()
            my_pos = next((idx for idx, item in enumerate(queue) if item["name"] == ticket_name), 0)
            is_head = my_pos == 0

            if is_head and not LOCK_DIR.exists():
                if head_since is None:
                    head_since = time.time()
                health = get_system_health()
                avail = health["avail_ram_gb"]
                # Если RAM критически сжата (<2GB) сразу после предыдущего процесса — даем системе до 20с остыть, но не вешаем дедлок
                ram_ok = avail is None or avail >= min_free_ram_gb or (time.time() - head_since) > 20.0
                if ram_ok:
                    try:
                        LOCK_DIR.mkdir()
                        OWNER_FILE.write_text(
                            json.dumps(
                                {
                                    "pid": pid,
                                    "slug": slug,
                                    "platform": platform,
                                    "startedAt": time.time(),
                                    "updatedAt": time.time(),
                                },
                                ensure_ascii=False,
                                indent=2,
                            ),
                            encoding="utf-8",
                        )
                        acquired = True
                        ticket_path.unlink(missing_ok=True)
                        break
                    except FileExistsError:
                        pass

            owner = _read_json_safe(OWNER_FILE)
            now = time.time()
            if not announced or (now - last_log_at) >= log_interval_sec:
                waited = int(now - wait_started)
                health = get_system_health()
                ram_txt = f", свободно RAM: {health['avail_ram_gb']} GB" if health["avail_ram_gb"] is not None else ""
                if owner:
                    owner_desc = f"{owner.get('slug', '?')} ({owner.get('platform', '?')}, PID {owner.get('pid')})"
                else:
                    owner_desc = "освобождение памяти"
                pos_txt = f" [позиция в очереди: {my_pos + 1} из {max(1, len(queue))}]"
                if not announced:
                    print(
                        f"[RENDER QUEUE] Рендер сейчас занят ({owner_desc}{ram_txt}).{pos_txt} Ожидаем своей очереди...",
                        flush=True,
                    )
                    announced = True
                else:
                    print(
                        f"[RENDER QUEUE] Ждем слот рендера ({owner_desc}{ram_txt}, прошло {waited} с){pos_txt}...",
                        flush=True,
                    )
                last_log_at = now

            time.sleep(poll_sec)

        if announced:
            waited = int(time.time() - wait_started)
            print(f"[RENDER QUEUE] Слот рендера свободен (ждали {waited} с). Запускаем рендер: {slug} ({platform})", flush=True)

        yield
    finally:
        ticket_path.unlink(missing_ok=True)
        if acquired:
            cur = _read_json_safe(OWNER_FILE)
            if cur is None or int(cur.get("pid") or 0) == pid:
                shutil.rmtree(LOCK_DIR, ignore_errors=True)
