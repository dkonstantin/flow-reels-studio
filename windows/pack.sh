#!/usr/bin/env bash
set -euo pipefail

root=$(cd "$(dirname "$0")/.." && pwd)
guide="${1:-}"
output="${2:-$root/exports/flow-reels-windows.zip}"
if [[ -n "$guide" && ! -f "$guide" ]]; then
  echo "Файл инструкции Windows не найден: $guide" >&2
  exit 1
fi
guide=${guide:-"$root/docs/Обучение Поток контента — Windows.docx"}
stage=$(mktemp -d)
trap 'rm -rf -- "$stage"' EXIT
"$root/scripts/export_client_pack.sh" --out "$stage/studio"
mkdir -p "$stage/windows"
COPYFILE_DISABLE=1 tar -czf "$stage/windows/flow-reels.tar.gz" -C "$stage/studio" .
cp "$root/windows/"{Install-Flow-Reels.cmd,Open-Flow-Reels.cmd,Flow-Reels.ps1,install.sh,START.md,AGENTS.md} "$stage/windows/"
if [[ -f "$guide" ]]; then
  cp "$guide" "$stage/windows/Обучение Поток контента — Windows.docx"
fi
python3 - "$stage/windows" "$output" <<'PY'
import os
from pathlib import Path
import sys
from tempfile import NamedTemporaryFile
from zipfile import ZIP_DEFLATED, ZIP_STORED, ZipFile

folder, output = map(Path, sys.argv[1:])
with NamedTemporaryFile(dir=output.parent, delete=False) as file:
    temp_path = Path(file.name)
try:
    # TAR уже сжат. ZipFile отмечает имена с кириллицей как UTF-8.
    with ZipFile(temp_path, "w") as archive:
        for item in sorted(folder.rglob("*")):
            if item.is_file():
                compression = ZIP_STORED if item.name == "flow-reels.tar.gz" else ZIP_DEFLATED
                archive.write(item, item.relative_to(folder), compress_type=compression)
    os.replace(temp_path, output)
finally:
    temp_path.unlink(missing_ok=True)
PY
echo "Готово: $output"
