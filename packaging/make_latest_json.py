"""Writes `latest.json`, the file the installed app reads to update itself.

Usage: make_latest_json.py <tag> <owner/repo> <folder with the .sig files>

Every system must be there: a list with a hole would leave its users without
updates and nobody would notice.
"""

from __future__ import annotations

import json
import re
import sys
from datetime import UTC, datetime
from pathlib import Path

# The system as the updater names it, and how its signed file ends.
PLATFORMS = {
    "darwin-aarch64": "_aarch64.app.tar.gz",
    "darwin-x86_64": "_x64.app.tar.gz",
    "linux-x86_64": ".AppImage",
    "windows-x86_64": "-setup.exe",
}


def latest_json(tag: str, repo: str, folder: Path, now: datetime) -> dict:
    match = re.fullmatch(r"v(\d+\.\d+\.\d+)", tag)
    if match is None:
        raise ValueError(f"not a release tag: {tag}")
    platforms = {}
    for platform, ending in PLATFORMS.items():
        found = sorted(folder.glob(f"*{ending}.sig"))
        if len(found) != 1:
            raise ValueError(
                f"{platform}: expected one *{ending}.sig, found {len(found)}"
            )
        name = found[0].name.removesuffix(".sig")
        platforms[platform] = {
            "url": f"https://github.com/{repo}/releases/download/{tag}/{name}",
            "signature": found[0].read_text(encoding="utf-8").strip(),
        }
    return {
        "version": match.group(1),
        "pub_date": now.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "platforms": platforms,
    }


if __name__ == "__main__":
    tag, repo, folder = sys.argv[1:4]
    print(json.dumps(latest_json(tag, repo, Path(folder), datetime.now(UTC)), indent=2))
