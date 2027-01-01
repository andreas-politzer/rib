#!/usr/bin/env bash
# Build the Rib engine as a standalone program (no Python or uv needed to run it).
# Result: app/src-tauri/engine/  (the program `rib-engine` plus its libraries).
# Run on the system you build for: a Mac build runs on a Mac, a Windows build on Windows.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
OUT="$ROOT/app/src-tauri/engine"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

# On Windows (Git Bash) PyInstaller needs Windows paths and ";" between source and target.
SEP=":"
NATIVE_ROOT="$ROOT"
NATIVE_WORK="$WORK"
if command -v cygpath >/dev/null 2>&1; then
  SEP=";"
  NATIVE_ROOT="$(cygpath -m "$ROOT")"
  NATIVE_WORK="$(cygpath -m "$WORK")"
fi

cd "$ROOT"
uv run --with pyinstaller python -m PyInstaller \
  --noconfirm --name rib-engine --onedir \
  --paths "$NATIVE_ROOT/src" \
  --add-data "$NATIVE_ROOT/src/rib/template${SEP}rib/template" \
  --add-data "$NATIVE_ROOT/src/rib/template_frontend${SEP}rib/template_frontend" \
  --add-data "$NATIVE_ROOT/src/rib/template_backend${SEP}rib/template_backend" \
  --add-data "$NATIVE_ROOT/src/rib/licenses${SEP}rib/licenses" \
  --add-data "$NATIVE_ROOT/src/rib/card${SEP}rib/card" \
  --add-data "$NATIVE_ROOT/src/rib/catalog.json${SEP}rib" \
  --add-data "$NATIVE_ROOT/src/rib/messages.json${SEP}rib" \
  --add-data "$NATIVE_ROOT/src/rib/top_packages.txt${SEP}rib" \
  --add-data "$NATIVE_ROOT/src/rib/top_packages_npm.txt${SEP}rib" \
  --add-data "$NATIVE_ROOT/src/rib/top_packages_crates.txt${SEP}rib" \
  --add-data "$NATIVE_ROOT/src/rib/top_packages_go.txt${SEP}rib" \
  --add-data "$NATIVE_ROOT/src/rib/top_packages_java.txt${SEP}rib" \
  --add-data "$NATIVE_ROOT/src/rib/top_packages_kotlin.txt${SEP}rib" \
  --collect-all copier \
  --collect-all send2trash \
  --collect-all jinja2_ansible_filters \
  --hidden-import jinja2_ansible_filters \
  --distpath "$NATIVE_WORK/dist" --workpath "$NATIVE_WORK/work" --specpath "$NATIVE_WORK" \
  "$NATIVE_ROOT/packaging/rib_entry.py"

rm -rf "$OUT"
mv "$WORK/dist/rib-engine" "$OUT"
ls "$OUT" | head -3
echo "Built: $OUT"
