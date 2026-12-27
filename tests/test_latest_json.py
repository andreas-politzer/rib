"""`latest.json` of a release (docs/contract.md, 11.8)."""

import importlib.util
import json
from datetime import UTC, datetime
from pathlib import Path

import pytest

ROOT = Path(__file__).parents[1]
spec = importlib.util.spec_from_file_location(
    "make_latest_json", ROOT / "packaging/make_latest_json.py"
)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

FILES = [
    "Rib_aarch64.app.tar.gz",
    "Rib_x64.app.tar.gz",
    "Rib_0.18.0_amd64.AppImage",
    "Rib_0.18.0_x64-setup.exe",
]


def signatures(folder: Path, names) -> Path:
    for name in names:
        (folder / f"{name}.sig").write_text(f"sig of {name}\n", "utf-8")
    return folder


def test_every_system_gets_its_file_and_signature(tmp_path):
    result = module.latest_json(
        "v0.18.0", "o/r", signatures(tmp_path, FILES), datetime.now(UTC)
    )

    assert result["version"] == "0.18.0"
    assert set(result["platforms"]) == set(module.PLATFORMS)
    assert result["platforms"]["darwin-x86_64"] == {
        "url": "https://github.com/o/r/releases/download/v0.18.0/Rib_x64.app.tar.gz",
        "signature": "sig of Rib_x64.app.tar.gz",
    }


@pytest.mark.parametrize("missing", range(len(FILES)))
def test_a_missing_system_stops_the_release(tmp_path, missing):
    names = [name for i, name in enumerate(FILES) if i != missing]
    with pytest.raises(ValueError):
        module.latest_json(
            "v0.18.0", "o/r", signatures(tmp_path, names), datetime.now(UTC)
        )


def test_the_app_asks_the_releases_of_rib_and_has_a_public_key():
    config = json.loads((ROOT / "app/src-tauri/tauri.conf.json").read_text("utf-8"))
    updater = config["plugins"]["updater"]

    assert updater["endpoints"][0].endswith("/rib/releases/latest/download/latest.json")
    assert len(updater["pubkey"]) > 100
