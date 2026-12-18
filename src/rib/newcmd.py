"""`rib new`: the whole path from a draft file to a project, without the app.

It does what the app will do: show the review page, wait for a yes, then run
`generate` and print its progress. Useful for the first real runs.
"""

from __future__ import annotations

import json
from collections.abc import Callable
from pathlib import Path
from typing import Any, TextIO

from .check import display_path
from .engine import Engine
from .errors import RibError
from .names import derive_names
from .settings import load_settings

STATUS_MARK = {"ok": "ok     ", "warning": "warning", "error": "ERROR  "}


def run_inbox(engine: Engine, *, out: TextIO) -> int:
    drafts = engine.store.list_inbox()
    if not drafts:
        print("The inbox is empty.", file=out)
        return 0
    for entry in drafts:
        changed = ", ".join(entry["changed_fields"]) or "-"
        print(
            f"{entry['draft_id']}  {entry['project_name']}  "
            f"(revision {entry['revision']}, from {entry['source']}, "
            f"{entry['updated_at']}, changed: {changed})",
            file=out,
        )
    return 0


def run_new(
    engine: Engine,
    source: str,
    target: Path | None,
    *,
    assume_yes: bool,
    out: TextIO,
    ask: Callable[[str], str],
) -> int:
    """`source` is a draft file, or the id of a draft in the inbox (from a chat)."""
    draft_file = Path(source).expanduser()
    created_here = draft_file.is_file()
    if created_here:
        try:
            raw = json.loads(draft_file.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError) as error:
            print(f"Cannot read the draft file: {error}", file=out)
            return 2
        try:
            draft_id = engine.store.open_draft(raw, source="app")["draft_id"]
        except RibError as error:
            print(f"The draft is not valid: {error.message} {error.details}", file=out)
            return 2
    else:
        draft_id = source
        try:
            if engine.store.get(draft_id)["status"] != "open":
                print("That draft is not open any more.", file=out)
                return 2
        except RibError:
            print("Neither a file nor a draft in the inbox: " + source[:60], file=out)
            return 2

    def leave() -> None:
        # A draft we made from a file goes away; one from a chat stays in the inbox.
        if created_here:
            engine.store.discard(draft_id)

    draft = engine.store.get(draft_id)["draft"]
    if target is None:
        root = Path(load_settings(engine.settings_path)["project_root"]).expanduser()
        target = root / derive_names(draft["project_name"]).folder
    target = target.expanduser()

    review = _call(engine, "check_draft", draft=draft, target_dir=str(target))
    if review.get("type") == "error":
        print(f"Review failed: {review['message']}", file=out)
        leave()
        return 2
    print(f"Review for {display_path(target)}", file=out)
    for item in review["items"]:
        print(
            f"  {STATUS_MARK[item['status']]} {item['label']}: {item['detail']}",
            file=out,
        )
    if not review["can_generate"]:
        print(f"Blocked: {review['blocking_message']}", file=out)
        leave()
        return 1
    if not assume_yes and ask("Generate this project? [y/N] ").strip().lower() != "y":
        print("Nothing was created.", file=out)
        leave()
        return 1

    def show(line: dict[str, Any]) -> None:
        if line["type"] == "output":
            print(f"    {line['text']}", file=out)
        elif "steps" in line:
            return
        elif line["status"] in ("started", "failed"):
            print(f"[{line['step']}] {line['status']}", file=out)

    replies = engine.handle(
        {
            "v": 1,
            "id": "cli",
            "type": "generate",
            "draft_id": draft_id,
            "target_dir": str(target),
        },
        emit=show,
    )
    return _report(replies[-1], draft_id, out)


def _call(engine: Engine, kind: str, **fields: Any) -> dict[str, Any]:
    return engine.handle({"v": 1, "id": "cli", "type": kind, **fields})[-1]


def _report(reply: dict[str, Any], draft_id: str, out: TextIO) -> int:
    if reply["type"] == "error":
        print(f"Stopped before anything was created: {reply['message']}", file=out)
        return 1
    print(f"\nFinal state: {reply['final_state']}", file=out)
    print(f"Project: {reply['project_path']}", file=out)
    if reply["repo_url"]:
        print(f"Repository: {reply['repo_url']}", file=out)
    if reply.get("local_image"):
        print(f"Local image: {reply['local_image']}", file=out)
    for reference in reply.get("image_refs", []):
        print(f"Image: {reference}", file=out)
    for warning in reply["warnings"]:
        print(f"Warning: {warning}", file=out)
    if reply["ok"]:
        return 0
    error = reply["error"]
    print(f"Failed at {reply['failed_step']}: {error['message']}", file=out)
    print(f"Continue later with: rib resume {draft_id}", file=out)
    return 1


def run_resume(engine: Engine, draft_id: str, *, out: TextIO) -> int:
    def show(line: dict[str, Any]) -> None:
        if line["type"] == "output":
            print(f"    {line['text']}", file=out)
        elif "step" in line and line["status"] in ("started", "failed"):
            print(f"[{line['step']}] {line['status']}", file=out)

    replies = engine.handle(
        {"v": 1, "id": "cli", "type": "resume", "draft_id": draft_id}, emit=show
    )
    return _report(replies[-1], draft_id, out)
