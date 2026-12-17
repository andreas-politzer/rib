"""Command line entry point.

`rib engine` talks to the app through stdin and stdout. `rib new` and `rib resume`
run the same steps from the terminal.
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

from .engine import Engine, serve
from .newcmd import run_new, run_resume


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="rib", description="Frame the hull, ship the code."
    )
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser(
        "engine", help="answer JSON lines from the app on stdin and stdout"
    )
    new = commands.add_parser(
        "new", help="review a draft file, then create the project"
    )
    new.add_argument("draft_file", type=Path, help="JSON file with the draft")
    new.add_argument(
        "--target", type=Path, help="target folder (default: project root + name)"
    )
    new.add_argument("--yes", action="store_true", help="do not ask for confirmation")
    resume = commands.add_parser("resume", help="continue a run that stopped")
    resume.add_argument("draft_id")
    args = parser.parse_args(argv)
    if args.command == "engine":
        serve(sys.stdin, sys.stdout)
        return 0
    if args.command == "new":
        return run_new(
            Engine(),
            args.draft_file,
            args.target,
            assume_yes=args.yes,
            out=sys.stdout,
            ask=input,
        )
    return run_resume(Engine(), args.draft_id, out=sys.stdout)
