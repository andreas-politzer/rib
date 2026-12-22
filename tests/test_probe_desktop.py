"""Real runs of the desktop part: Rust, Node and the network are needed.

Off by default. Set RIB_PROBE_DESKTOP=1 to run them; the "Probe desktop" workflow does
that on Linux, macOS and Windows. A project with the desktop part is created for real,
and Rib's own step `verify_desktop` (`cargo check`) has to pass. The probe also
measures how long the run takes and how big the temporary build folder gets, so the
numbers in the docs come from a run and not from a guess.
"""

import os
import threading
import time
from pathlib import Path
from typing import Self

import pytest

from tests.test_probe_real import _run

pytestmark = pytest.mark.skipif(
    os.environ.get("RIB_PROBE_DESKTOP") != "1",
    reason="set RIB_PROBE_DESKTOP=1 for real runs",
)

POLL_SECONDS = 2.0


def _folder_size(folder: Path) -> int:
    total = 0
    for path in folder.rglob("*"):
        try:
            if path.is_file() and not path.is_symlink():
                total += path.stat().st_size
        except OSError:
            continue
    return total


class Meter:
    """Watches the temporary build folders of the run and keeps the biggest size."""

    def __init__(self, scratch: Path) -> None:
        self.scratch = scratch
        self.largest = 0
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._watch, daemon=True)

    def _watch(self) -> None:
        while not self._stop.is_set():
            for folder in self.scratch.glob("rib-cargo-*"):
                self.largest = max(self.largest, _folder_size(folder))
            self._stop.wait(POLL_SECONDS)

    def __enter__(self) -> Self:
        self._thread.start()
        return self

    def __exit__(self, *exc) -> None:
        self._stop.set()
        self._thread.join()


def _report(name: str, seconds: float, largest: int) -> None:
    line = f"RIB_PROBE_MEASURE {name}: {seconds:.0f} s, build folder up to {largest / 1e6:.0f} MB"
    print(line)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as handle:
            handle.write(line + "\n\n")


def _probe(tmp_path, monkeypatch, name, draft):
    scratch = tmp_path / "scratch"
    scratch.mkdir()
    monkeypatch.setattr("tempfile.tempdir", str(scratch))
    started = time.monotonic()
    with Meter(scratch) as meter:
        project, text = _run(tmp_path, draft)
    _report(name, time.monotonic() - started, meter.largest)
    return project, text, scratch


def _check_desktop(project: Path, folder: Path, text: str, scratch: Path) -> None:
    import subprocess

    base = project / folder
    assert (base / "src-tauri" / "Cargo.lock").is_file(), text
    assert not (base / "src-tauri" / "target").exists(), text
    assert not list(scratch.glob("rib-cargo-*")), "the temporary build folder is left"
    tracked = subprocess.run(
        ["git", "ls-files", "--", "src-tauri/Cargo.lock"],
        check=False,
        cwd=base,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert tracked.stdout.strip() == "src-tauri/Cargo.lock", text
    assert "verify_desktop" in text, text


def test_a_real_frontend_and_desktop_project_passes_the_rust_check(
    tmp_path, monkeypatch
):
    project, text, scratch = _probe(
        tmp_path,
        monkeypatch,
        "react + desktop",
        {
            "ecosystems": ["frontend", "desktop"],
            "project_name": "Probe desktop",
            "template_options": {"ci": True, "agents_md": True},
            "apps_to_open": [],
        },
    )
    _check_desktop(project, Path("."), text, scratch)


def test_a_real_project_with_python_frontend_and_desktop_passes_the_rust_check(
    tmp_path, monkeypatch
):
    project, text, scratch = _probe(
        tmp_path,
        monkeypatch,
        "python + vue + desktop",
        {
            "ecosystems": ["python", "frontend", "desktop"],
            "project_name": "Probe desktop all",
            "template_options": {
                "frontend_framework": "vue",
                "addons": ["api"],
                "ci": True,
            },
            "apps_to_open": [],
        },
    )
    _check_desktop(project, Path("frontend"), text, scratch)
