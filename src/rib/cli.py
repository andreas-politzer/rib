"""Command line entry point.

`rib engine` talks to the app through stdin and stdout, `rib mcp` to a chat. `rib new`
and `rib resume` run the same steps from the terminal.
"""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence
from pathlib import Path

from .engine import Engine, serve
from .newcmd import run_inbox, run_new, run_resume


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="rib", description="Frame the hull, ship the code."
    )
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser(
        "engine", help="answer JSON lines from the app on stdin and stdout"
    )
    commands.add_parser("mcp", help="MCP server for chats (four tools, stdio)")
    card = commands.add_parser(
        "card-run", help="carry out a change confirmed on a card (started by `rib mcp`)"
    )
    card.add_argument("proposal_id")
    new = commands.add_parser(
        "new", help="review a draft file, then create the project"
    )
    new.add_argument("draft", help="a JSON draft file, or a draft id from `rib inbox`")
    new.add_argument(
        "--target", type=Path, help="target folder (default: project root + name)"
    )
    new.add_argument("--yes", action="store_true", help="do not ask for confirmation")
    commands.add_parser("inbox", help="list the drafts waiting for review")
    resume = commands.add_parser("resume", help="continue a run that stopped")
    resume.add_argument("draft_id")
    args = parser.parse_args(argv)
    # The app and the chats talk UTF-8; Windows pipes would default to a legacy code page.
    for stream in (sys.stdin, sys.stdout, sys.stderr):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is not None:
            reconfigure(encoding="utf-8")
    if args.command == "engine":
        serve(sys.stdin, sys.stdout)
        return 0
    if args.command == "mcp":
        from .mcp_server import serve_mcp

        serve_mcp()
        return 0
    if args.command == "card-run":
        from .cardrun import run

        return run(Engine(), args.proposal_id)
    if args.command == "new":
        return run_new(
            Engine(),
            args.draft,
            args.target,
            assume_yes=args.yes,
            out=sys.stdout,
            ask=input,
        )
    if args.command == "inbox":
        return run_inbox(Engine(), out=sys.stdout)
    return run_resume(Engine(), args.draft_id, out=sys.stdout)
