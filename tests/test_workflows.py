"""The workflows run next to the update signing key: no action may move under us."""

import re
from pathlib import Path

WORKFLOWS = Path(__file__).resolve().parents[1] / ".github" / "workflows"


def test_every_action_is_pinned_to_a_commit():
    uses = [
        (path.name, line.strip())
        for path in sorted(WORKFLOWS.glob("*.yml"))
        for line in path.read_text(encoding="utf-8").splitlines()
        if re.match(r"\s*(- )?uses:", line)
    ]
    assert uses
    loose = [item for item in uses if not re.search(r"@[0-9a-f]{40}( |$)", item[1])]
    assert not loose
