"""Run the checks of a project on request (docs/contract.md, 5.20). Nothing in the
project is changed: no branch, no files, no packages."""

from __future__ import annotations

from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any

from .backends import expand_check
from .refit import CHECK_TIMEOUT, Emit, _answers
from .retrofit import _run_checks_for
from .tools import Tools

STEPS = ("check_state", "run_checks")


def check_project(
    tools: Tools,
    folder: Path,
    manifest: Mapping[str, Any],
    *,
    emit: Emit,
    request_id: Any,
    keep_tail: bool = False,
) -> dict[str, Any]:
    """The answer to `check_project`: every check that belongs to the parts of the
    project, one after the other, each reported as it ends. A failing check is a result,
    not an error."""

    def progress(**fields: Any) -> None:
        emit({"v": 1, "id": request_id, "type": "progress", **fields})

    def line(step: str) -> Callable[[str, str], None]:
        def send(stream: str, content: str) -> None:
            emit(
                {
                    "v": 1,
                    "id": request_id,
                    "type": "output",
                    "step": step,
                    "stream": stream,
                    "text": content,
                }
            )

        return send

    progress(steps=[{"step": step, "status": "pending"} for step in STEPS])
    progress(step="check_state", status="started")
    answers, _ = _answers(manifest)
    planned = _run_checks_for(answers, str(answers.get("frontend_dir") or ""), None)
    progress(step="check_state", status="done")
    if not planned:
        progress(step="run_checks", status="skipped")
        return {"checks": [], "all_ok": True}

    root = folder.resolve()
    checks: list[dict[str, Any]] = []
    progress(step="run_checks", status="started")
    for name, argv, sub in planned:
        argv = expand_check(argv, root / sub if sub else root)
        line("run_checks")("stdout", "$ " + " ".join(argv))
        try:
            outcome = tools.run(
                argv,
                cwd=root / sub if sub else root,
                on_line=line("run_checks"),
                timeout=CHECK_TIMEOUT,
            )
            passed, tail = outcome.ok, outcome.tail
        except Exception:  # noqa: BLE001 - a missing program is a failed check
            passed, tail = False, []
        check: dict[str, Any] = {"name": name, "ok": passed}
        if keep_tail and not passed:
            check["tail"] = tail
        checks.append(check)
    progress(step="run_checks", status="done")
    return {"checks": checks, "all_ok": all(check["ok"] for check in checks)}
