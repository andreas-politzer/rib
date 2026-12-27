"""Rib's own working branches, `rib-refit` and `rib-refit-<n>`
(docs/contract.md, 5.23).

A name is only ever removed or used again when every commit on it is also part of the
branch it is compared with. Branches with other names are never listed here."""

import re
from pathlib import Path

from rib.tools import Tools

BRANCH = "rib-refit"
_OWN = re.compile(r"rib-refit(-[1-9][0-9]*)?")


def _git(tools: Tools, folder: Path, *args: str):
    return tools.capture(["git", "--no-optional-locks", *args], cwd=folder)


def is_own(name: str) -> bool:
    return _OWN.fullmatch(name) is not None


def contains(tools: Tools, folder: Path, older: str, newer: str) -> bool:
    return (
        _git(tools, folder, "merge-base", "--is-ancestor", older, newer).returncode == 0
    )


def merged_branches(
    tools: Tools, folder: Path, into: str, *, remote: bool = False
) -> list[tuple[str, str]]:
    """Rib's branches whose commits are all part of `into`, as (name, commit). With
    `remote`, those known of `origin`. A local branch that is checked out anywhere is
    left out."""
    prefix = "refs/remotes/origin/" if remote else "refs/heads/"
    listed = _git(
        tools,
        folder,
        "for-each-ref",
        "--format=%(refname)%09%(objectname)%09%(worktreepath)",
        prefix,
    )
    if listed.returncode != 0:
        return []
    found = []
    for line in listed.stdout.splitlines():
        ref, _, rest = line.partition("\t")
        commit, _, worktree = rest.partition("\t")
        name = ref.removeprefix(prefix)
        if not _OWN.fullmatch(name) or (worktree and not remote):
            continue
        if contains(tools, folder, commit, into):
            found.append((name, commit))
    return sorted(found, key=lambda item: (len(item[0]), item[0]))
