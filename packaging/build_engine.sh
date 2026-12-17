#!/usr/bin/env bash
# Build the Rib engine as a standalone program (no Python or uv needed to run it).
# Result: app/src-tauri/engine/  (the program `rib-engine` plus its libraries).
# Run on the system you build for: a Mac build runs on a Mac, a Windows build on Windows.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/app/src-tauri/engine"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

cd "$ROOT"
uv run --with pyinstaller python -m PyInstaller \
  --noconfirm --name rib-engine --onedir \
  --paths "$ROOT/src" \
  --add-data "$ROOT/src/rib/template:rib/template" \
  --add-data "$ROOT/src/rib/catalog.json:rib" \
  --add-data "$ROOT/src/rib/messages.json:rib" \
  --collect-all copier \
  --collect-all jinja2_ansible_filters \
  --hidden-import jinja2_ansible_filters \
  --distpath "$WORK/dist" --workpath "$WORK/work" --specpath "$WORK" \
  "$ROOT/packaging/rib_entry.py"

rm -rf "$OUT"
mv "$WORK/dist/rib-engine" "$OUT"
echo "Built: $OUT/rib-engine"
