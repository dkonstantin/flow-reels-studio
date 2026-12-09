"""Состояние команд производства для открытой панели студии."""
from contextlib import contextmanager
import fcntl
import json
import os
from pathlib import Path
import subprocess
import sys

from sync_design_system import ROOT_DIR, atomic_write


def read(build):
    try:
        record = json.loads((build / "studio-activity.json").read_text())
        if record["status"] == "running":
            with (build / ".studio-activity.lock").open("rb") as lock:
                try:
                    fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
                except BlockingIOError:
                    return record
                # Команда могла завершиться между чтением состояния и захватом замка.
                record = json.loads((build / "studio-activity.json").read_text())
                if record["status"] == "running":
                    return dict(record, status="error")
        return record
    except (OSError, ValueError):
        return {}


@contextmanager
def track(slug, build, action, *, open_studio=True):
    if not build.is_dir():
        yield None
        return

    path = build / "studio-activity.json"
    with (build / ".studio-activity.lock").open("a") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            sys.exit("Для этого выпуска уже выполняется другая команда производства.")

        def write(status="running", **fields):
            atomic_write(path, json.dumps(dict(action=action, status=status, **fields)))

        write()
        try:
            if open_studio and os.environ.get("FLOW_REELS_NO_OPEN") != "1":
                try:
                    subprocess.Popen([sys.executable, ROOT_DIR / "scripts/style_editor_server.py",
                                      "--review", Path(slug).name], cwd=ROOT_DIR, stdin=subprocess.DEVNULL,
                                     stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
                except OSError:
                    print("Не удалось открыть панель студии.", file=sys.stderr)
            yield write
        except BaseException as err:
            write("done" if isinstance(err, SystemExit) and err.code in (0, None) else "error")
            raise
        else:
            write("done")
