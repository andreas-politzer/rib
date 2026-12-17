"""Command line entry point: `rib engine` talks to the app through stdin and stdout."""

from __future__ import annotations

import argparse
import sys
from collections.abc import Sequence

from .engine import serve


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        prog="rib", description="Frame the hull, ship the code."
    )
    commands = parser.add_subparsers(dest="command", required=True)
    commands.add_parser(
        "engine", help="answer JSON lines from the app on stdin and stdout"
    )
    args = parser.parse_args(argv)
    if args.command == "engine":
        serve(sys.stdin, sys.stdout)
    return 0
