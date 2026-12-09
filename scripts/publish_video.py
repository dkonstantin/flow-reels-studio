"""Публикует готовый MP4 атомарно, сохраняя имена без дублирования файла."""
import os
import shutil
import sys
from pathlib import Path
from tempfile import TemporaryDirectory


def publish(source: Path, destination: Path) -> None:
    with TemporaryDirectory(dir=destination.parent) as folder:
        staged = Path(folder) / destination.name
        try:
            os.link(source, staged)
        except OSError:
            shutil.copy2(source, staged)
        os.replace(staged, destination)


if __name__ == "__main__":
    publish(Path(sys.argv[1]), Path(sys.argv[2]))
