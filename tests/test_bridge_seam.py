"""The seam between the app and the engine, without a stand-in on either side.

The request lines come from the app's own `requestLine` (app/src/engine/tauriBridge.ts),
the answers from the real engine. Saving settings was broken for months while the tests
of both sides were green.
"""

from __future__ import annotations

import json
import shutil
import subprocess
from pathlib import Path

import pytest

from rib.engine import Engine

APP = Path(__file__).resolve().parents[1] / "app"

SCRIPT = """
const fs = require("node:fs");
const ts = require("typescript");
const source = fs.readFileSync("src/engine/tauriBridge.ts", "utf8");
const start = source.indexOf("export function requestLine");
const end = source.indexOf("export async function sendEngineRequest");
const js = ts.transpileModule(source.slice(start, end), {
  compilerOptions: { target: ts.ScriptTarget.ES2022 },
}).outputText.replace("export ", "");
const requestLine = new Function(js + "; return requestLine;")();
const [type, id, payload] = JSON.parse(fs.readFileSync(0, "utf8"));
process.stdout.write(requestLine(type, id, payload));
"""


def app_line(kind: str, request_id: str, payload: dict) -> dict:
    node = shutil.which("node")
    if not node or not (APP / "node_modules" / "typescript").is_dir():
        pytest.skip("needs node and the app's installed packages")
    result = subprocess.run(
        [node, "-e", SCRIPT],
        cwd=APP,
        input=json.dumps([kind, request_id, payload]),
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=True,
        timeout=60,
    )
    return json.loads(result.stdout)


@pytest.mark.parametrize(
    "change",
    [
        {"language": "de"},
        {"editor": "cursor"},
        {"check_updates": False},
        {"chat_reads_projects": True},
    ],
)
def test_a_setting_saved_the_way_the_app_does_it_is_still_there(tmp_path, change):
    settings_path = tmp_path / "local.yaml"
    engine = Engine(settings_path=settings_path)

    # The app keeps the whole answer as its settings and sends it back with a change.
    answer = engine.handle(app_line("get_settings", "app-1", {}))[-1]
    saved = engine.handle(app_line("save_settings", "app-2", {**answer, **change}))[-1]

    assert (saved["type"], saved["id"]) == ("result", "app-2"), saved
    fresh = Engine(settings_path=settings_path)
    again = fresh.handle(app_line("get_settings", "app-3", {}))[-1]
    assert {key: again[key] for key in change} == change
