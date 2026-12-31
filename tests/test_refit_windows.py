"""On Windows npm is started by the full path of `npm.cmd`."""

from __future__ import annotations

import pytest

from rib.refit import _waits_for_install


@pytest.mark.parametrize(
    "npm", ["npm", "/usr/bin/npm", r"C:\Program Files\nodejs\npm.CMD"]
)
def test_npm_checks_wait_for_the_install_however_npm_is_called(npm):
    selection = [{"path": "frontend/package.json"}]
    assert _waits_for_install([npm, "test"], "frontend", selection)
    assert not _waits_for_install(["uv", "run", "pytest"], "frontend", selection)
