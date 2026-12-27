"""The app and its engine carry one version number.

The update hint compares the engine's version with the newest release, the
updater compares the app's. If they differ, an updated app keeps offering an
update that is not there.
"""

import json
import tomllib
from pathlib import Path

ROOT = Path(__file__).parents[1]


def test_app_and_engine_have_the_same_version():
    def toml(path):
        return tomllib.loads((ROOT / path).read_text("utf-8"))

    def config(path):
        return json.loads((ROOT / path).read_text("utf-8"))

    versions = {
        "pyproject.toml": toml("pyproject.toml")["project"]["version"],
        "Cargo.toml": toml("app/src-tauri/Cargo.toml")["package"]["version"],
        "tauri.conf.json": config("app/src-tauri/tauri.conf.json")["version"],
        "package.json": config("app/package.json")["version"],
    }

    assert len(set(versions.values())) == 1, versions
