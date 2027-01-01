"""Commit, push and a new GitHub repository for a listed project
(docs/contract.md, sections 5.11 to 5.13).

Rib only proposes. Nothing here runs unless the request names exactly what is to
happen: the files of a commit, the push of the branch, the repository to create. Rib
never uses `git add -A` or `-a`, `--amend`, `--no-verify`, `--force`, a pull, a merge
or a rebase, and it never shows or keeps the raw address of the remote. Hooks of the
project run as they would in a terminal and their output is passed on.
"""

from __future__ import annotations

import json
import re
from collections.abc import Callable, Mapping
from pathlib import Path, PurePosixPath
from typing import Any

from .branches import contains, merged_branches
from .catalog import addons, frontend_addons
from .errors import RibError
from .license import has_license_file
from .messages import text
from .projects import github_url
from .tools import NOT_FOUND, TIMED_OUT, CommandResult, Tools

Emit = Callable[[dict[str, Any]], None]

GIT_TIMEOUT = 30
COMMIT_TIMEOUT = (
    600  # hooks (formatters, tests) may take a while; a hung prompt must end
)
PUSH_TIMEOUT = 600
GH_TIMEOUT = 120
MAX_CHANGES = 500
MAX_LEFT_OUT = 50
MAX_MESSAGE_CHARS = 5000
MAX_DESCRIPTION_CHARS = 350
SUGGESTED_MESSAGE = "Update project files"
MANIFEST = ".rib/manifest.json"
_PART_NAMES = {
    "python": "Python",
    "node": "Node/TypeScript",
    "rust": "Rust",
    "go": "Go",
    "java": "Java",
    "kotlin": "Kotlin",
    "frontend": "frontend",
    "desktop": "desktop app",
}
_FLAG_NAMES = {
    "dockerfile": "Dockerfile",
    "ci": "CI",
    "precommit": "pre-commit",
    "dependabot": "Dependabot",
    "postgres": "Postgres",
    "sqlite": "SQLite",
    "agents_md": "AGENTS.md",
}

COMMIT_STEPS = ("check_state", "stage_files", "commit")
PUSH_STEPS = ("check_state", "push")
GITHUB_STEPS = ("check_state", "create_repo")

_MAIN = ("main", "master")

# Marks of a git operation that has not been finished (names inside the git folder).
_UNFINISHED = (
    "MERGE_HEAD",
    "CHERRY_PICK_HEAD",
    "REVERT_HEAD",
    "rebase-merge",
    "rebase-apply",
)
_STATE_OF = {
    "M": "modified",
    "T": "modified",
    "D": "deleted",
    "A": "new",
    "R": "renamed",
    "C": "new",
}
_REPO_NAME = re.compile(r"^[A-Za-z0-9._-]{1,100}$")
_REPO_URL = re.compile(r"^https://github\.com/([^/\s]+)/([^/\s]+?)(?:\.git)?/?$")
_URL_WITH_USER = re.compile(r"(?i)\b([a-z][a-z0-9+.-]*)://[^\s/@]*@")

_KEY_SUFFIXES = (".pem", ".key", ".p12", ".pfx", ".keystore", ".jks")
_KEY_PREFIXES = ("id_rsa", "id_ed25519", "id_ecdsa", "id_dsa")
_KEY_NAMES = frozenset({".netrc", ".pypirc"})
_KEY_FOLDERS = frozenset({".ssh", ".aws", ".gnupg"})
_ENV_EXAMPLES = (".example", ".sample", ".template", ".dist")

_REJECTED = (
    "non-fast-forward",
    "fetch first",
    "[rejected]",
    "updates were rejected",
    "failed to update ref",
)
_AUTH = (
    "authentication failed",
    "permission denied",
    "could not read username",
    "could not read password",
    "invalid username or password",
    "terminal prompts disabled",
    "access denied",
    "repository not found",
    "denied to",
    "error: 403",
    "returned error: 403",
)
_NETWORK = (
    "could not resolve host",
    "unable to access",
    "connection timed out",
    "connection refused",
    "network is unreachable",
)


# --- small helpers ---------------------------------------------------------------------


def _blocked(reason: str, **details: Any) -> RibError:
    return RibError(
        "publish_blocked",
        text("error.publish_blocked"),
        {"reason": reason, **details},
    )


def _invalid(reason: str, field: str, **details: Any) -> RibError:
    return RibError(
        "invalid_request",
        text("error.invalid_request"),
        {"reason": reason, "field": field, **details},
    )


def _git(
    tools: Tools, folder: Path, *args: str, timeout: float = GIT_TIMEOUT
) -> CommandResult:
    """A short read-only git call. It never starts a helper of the project."""
    return tools.capture(
        ["git", "--no-optional-locks", "-c", "core.fsmonitor=false", *args],
        cwd=folder,
        timeout=timeout,
    )


def _basics(tools: Tools, folder: Path) -> dict[str, Any]:
    state: dict[str, Any] = {
        "is_repo": (folder / ".git").exists(),
        "branch": None,
        "detached": None,
    }
    if not state["is_repo"]:
        return state
    head = _git(tools, folder, "symbolic-ref", "-q", "--short", "HEAD")
    if head.returncode == 0 and head.stdout.strip():
        state["branch"], state["detached"] = head.stdout.strip(), False
    elif head.returncode == 1:
        state["detached"] = True
    return state


def _has_remote(tools: Tools, folder: Path) -> bool:
    return _git(tools, folder, "remote", "get-url", "origin").returncode == 0


def _unfinished_operation(tools: Tools, folder: Path) -> bool:
    found = _git(tools, folder, "rev-parse", "--absolute-git-dir")
    if found.returncode != 0 or not found.stdout.strip():
        return False
    git_dir = Path(found.stdout.strip())
    return any((git_dir / name).exists() for name in _UNFINISHED)


def _identity(tools: Tools, folder: Path) -> dict[str, bool]:
    def has(key: str) -> bool:
        done = _git(tools, folder, "config", key)
        return done.returncode == 0 and bool(done.stdout.strip())

    return {"name": has("user.name"), "email": has("user.email")}


def is_suspicious(path: str) -> bool:
    """Does the name look like a key or a credential? Only names are looked at, never
    what a file holds."""
    parts = PurePosixPath(path).parts
    name = parts[-1].lower() if parts else ""
    if any(part.lower() in _KEY_FOLDERS for part in parts[:-1]):
        return True
    if name in _KEY_NAMES or name.endswith(_KEY_SUFFIXES):
        return True
    if name.startswith(_KEY_PREFIXES) and not name.endswith(".pub"):
        return True
    if name.startswith(".env") and not name.endswith(_ENV_EXAMPLES):
        return True
    return "credentials" in name or "secret" in name


def parse_status(raw: str) -> list[tuple[str, str]]:
    """(XY, path) for each entry of `git status --porcelain=v1 -z`."""
    entries: list[tuple[str, str]] = []
    parts = raw.split("\0")
    index = 0
    while index < len(parts):
        item = parts[index]
        index += 1
        if len(item) < 4:
            continue
        code, path = item[:2], item[3:]
        if "R" in code or "C" in code:
            index += 1  # the old name follows
        entries.append((code, path))
    return entries


def _changes(raw: str) -> tuple[list[dict[str, Any]], list[str], bool, bool]:
    """(changes, left out, something is staged, something is in conflict)."""
    changes: list[dict[str, Any]] = []
    left_out: list[str] = []
    staged = conflict = False
    for code, path in parse_status(raw):
        first, second = code[0], code[1]
        if "U" in code or code in ("AA", "DD"):
            conflict = True
            continue
        if code != "??" and first not in " ?":
            staged = True
        if path.endswith("/"):
            # A folder with a repository of its own: `git add` would record a link.
            left_out.append(path)
            continue
        state = (
            "new"
            if code == "??"
            else _STATE_OF.get(second if second != " " else first, "modified")
        )
        changes.append(
            {"path": path, "state": state, "suspicious": is_suspicious(path)}
        )
    changes.sort(key=lambda item: item["path"])
    return changes, sorted(left_out)[:MAX_LEFT_OUT], staged, conflict


class _Stream:
    """The progress and output lines of a request, in the form of section 4."""

    def __init__(
        self, emit: Emit, request_id: Any, scrub: Callable[[str], str | None] | None
    ):
        self._emit = emit
        self._id = request_id
        self._scrub = scrub

    def progress(self, **fields: Any) -> None:
        self._emit({"v": 1, "id": self._id, "type": "progress", **fields})

    def steps(self, names: tuple[str, ...]) -> None:
        self.progress(steps=[{"step": name, "status": "pending"} for name in names])

    def line(self, step: str) -> Callable[[str, str], None]:
        def send(stream: str, content: str) -> None:
            shown = self._scrub(content) if self._scrub else content
            if shown is None:
                return
            self._emit(
                {
                    "v": 1,
                    "id": self._id,
                    "type": "output",
                    "step": step,
                    "stream": stream,
                    "text": shown,
                }
            )

        return send


# --- commit (5.11) ---------------------------------------------------------------------


def _what_was_added(tools: Tools, folder: Path) -> str:
    """A commit message that says what Rib added, read from the difference between the
    committed manifest and the one in the folder. Nothing has to be remembered."""
    before = _git(tools, folder, "show", f"HEAD:{MANIFEST}")
    try:
        old = json.loads(before.stdout)["options"]
        new = json.loads((folder / MANIFEST).read_text("utf-8"))["options"]
        was, now = old["template_options"], new["template_options"]
        added = [
            _PART_NAMES[part]
            for part in new["ecosystems"]
            if part not in old["ecosystems"]
        ]
        for key, names in (
            ("addons", addons()),
            ("frontend_addons", frontend_addons()),
        ):
            labels = {entry["id"]: entry["label"]["en"] for entry in names}
            have = was.get(key) or []
            added += [labels[i] for i in now.get(key) or [] if i not in have]
        added += [
            label
            for key, label in _FLAG_NAMES.items()
            if now.get(key) and not was.get(key)
        ]
    except (OSError, ValueError, KeyError, TypeError, AttributeError):
        return SUGGESTED_MESSAGE
    if before.returncode != 0 or not added:
        return SUGGESTED_MESSAGE
    return f"Add {', '.join(added)}"[:MAX_MESSAGE_CHARS]


def commit_preview(tools: Tools, folder: Path) -> dict[str, Any]:
    """The answer to `project_commit_preview`. Nothing is written."""
    base = _basics(tools, folder)
    result: dict[str, Any] = {
        "branch": base["branch"],
        "detached": base["detached"],
        "has_remote": False,
        "identity": {"name": False, "email": False},
        "changes": [],
        "left_out": [],
        "suggested_message": SUGGESTED_MESSAGE,
        "blocked": None,
    }
    if not base["is_repo"]:
        result["blocked"] = "not_a_repo"
        return result
    result["has_remote"] = _has_remote(tools, folder)
    result["identity"] = _identity(tools, folder)
    status = _git(
        tools, folder, "status", "--porcelain=v1", "-z", "--untracked-files=all"
    )
    if status.returncode != 0 or base["branch"] is None and base["detached"] is None:
        result["blocked"] = "git_unreadable"
        return result
    changes, left_out, staged, conflict = _changes(status.stdout)
    result["changes"], result["left_out"] = changes, left_out
    if base["detached"]:
        result["blocked"] = "detached"
    elif conflict or _unfinished_operation(tools, folder):
        result["blocked"] = "operation_in_progress"
    elif staged:
        result["blocked"] = "already_staged"
    elif not all(result["identity"].values()):
        result["blocked"] = "identity_missing"
    elif len(changes) > MAX_CHANGES:
        result["blocked"] = "too_many_changes"
    elif not changes:
        result["blocked"] = "nothing_to_commit"
    if any(item["path"] == MANIFEST for item in changes):
        result["suggested_message"] = _what_was_added(tools, folder)
    return result


def _chosen_files(raw: Any, preview: Mapping[str, Any]) -> list[str]:
    if not isinstance(raw, list) or not raw:
        raise _invalid("files must be a list of paths", "files")
    known = {item["path"] for item in preview["changes"]}
    chosen: list[str] = []
    for item in raw:
        if not isinstance(item, str) or not item or "\0" in item or item in chosen:
            raise _invalid(
                "files must be paths, each once",
                "files",
                path=item if isinstance(item, str) else None,
            )
        chosen.append(item)
    for item in chosen:
        if item not in known:
            # Listed in the preview once, but no longer a change: it changed back, or
            # it was committed in a terminal in the meantime.
            raise RibError("file_changed", text("error.file_changed"), {"path": item})
    return sorted(chosen)


def _checked_message(raw: Any) -> str:
    if (
        not isinstance(raw, str)
        or not raw.strip()
        or len(raw) > MAX_MESSAGE_CHARS
        or "\0" in raw
    ):
        raise _invalid(
            f"message must be a text with 1 to {MAX_MESSAGE_CHARS} characters",
            "message",
        )
    return raw.strip()


def commit_project(
    tools: Tools,
    folder: Path,
    raw_files: Any,
    raw_message: Any,
    *,
    emit: Emit,
    request_id: Any,
) -> dict[str, Any]:
    """The answer to `commit_project`: stage exactly the chosen files and commit them.
    If the commit fails (a hook, a signing prompt, a timeout) the files Rib staged are
    unstaged again and nothing is left behind."""
    message = _checked_message(raw_message)
    stream = _Stream(emit, request_id, None)
    stream.steps(COMMIT_STEPS)
    stream.progress(step="check_state", status="started")
    preview = commit_preview(tools, folder)
    if preview["blocked"] is not None:
        stream.progress(step="check_state", status="failed")
        raise _blocked(preview["blocked"])
    files = _chosen_files(raw_files, preview)
    stream.progress(step="check_state", status="done")

    step = "stage_files"
    stream.progress(step=step, status="started")
    stage = ["git", "--literal-pathspecs", "add", "--", *files]
    stream.line(step)("stdout", f"$ git add ({len(files)} files)")
    staged = tools.run(
        stage, cwd=folder, on_line=stream.line(step), timeout=GIT_TIMEOUT
    )
    if not staged.ok:
        _unstage(tools, folder, files)
        stream.progress(step=step, status="failed")
        raise _step_failed(step, staged)
    stream.progress(step=step, status="done")

    step = "commit"
    stream.progress(step=step, status="started")
    argv = ["git", "commit", "-m", message]
    stream.line(step)("stdout", "$ git commit")
    done = tools.run(
        argv, cwd=folder, on_line=stream.line(step), timeout=COMMIT_TIMEOUT
    )
    if not done.ok:
        _unstage(tools, folder, files)
        stream.progress(step=step, status="failed")
        raise RibError(
            "commit_failed",
            text("error.commit_failed"),
            {
                "step": step,
                "exit_code": done.returncode,
                "timed_out": done.returncode == TIMED_OUT,
                "output": done.tail,
            },
        )
    stream.progress(step=step, status="done")
    short = _git(tools, folder, "rev-parse", "--short", "HEAD")
    return {
        "branch": preview["branch"],
        "committed": files,
        "commit": short.stdout.strip() or None,
        "has_remote": preview["has_remote"],
    }


def _unstage(tools: Tools, folder: Path, files: list[str]) -> None:
    tools.run(
        ["git", "--literal-pathspecs", "reset", "-q", "--", *files],
        cwd=folder,
        on_line=lambda stream, line: None,
        timeout=GIT_TIMEOUT,
    )


def _step_failed(step: str, result: CommandResult) -> RibError:
    return RibError(
        "step_failed",
        text("error.step_failed"),
        {"step": step, "exit_code": result.returncode, "output": result.tail},
    )


# --- push (5.12) -----------------------------------------------------------------------


def _default_branch(tools: Tools, folder: Path) -> str | None:
    head = _git(
        tools, folder, "symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"
    )
    if head.returncode == 0 and head.stdout.strip().startswith("origin/"):
        return head.stdout.strip().removeprefix("origin/")
    # A repository that was not cloned has no origin/HEAD: look for the usual names.
    for name in ("main", "master"):
        found = _git(
            tools,
            folder,
            "show-ref",
            "--verify",
            "--quiet",
            f"refs/remotes/origin/{name}",
        )
        if found.returncode == 0:
            return name
    return None


def _unpushed(tools: Tools, folder: Path, branch: str, revision: str) -> int | None:
    """What the branch of the same name on `origin` lacks, also when another branch
    there holds those commits already (after 5.23). A branch that was never pushed has
    none: then the commits that no ref of `origin` holds, and everything for a main
    branch that is not there yet."""
    known = f"refs/remotes/origin/{branch}"
    count = _git(tools, folder, "rev-list", "--count", f"{known}..{revision}")
    if count.returncode != 0:
        rest = [] if branch in _MAIN else ["--not", "--remotes=origin"]
        count = _git(tools, folder, "rev-list", "--count", revision, *rest)
    text = count.stdout.strip()
    return int(text) if count.returncode == 0 and text.isdigit() else None


def push_preview(tools: Tools, folder: Path) -> dict[str, Any]:
    """The answer to `project_push_preview`. Nothing is written, nothing is fetched."""
    base = _basics(tools, folder)
    result: dict[str, Any] = {
        "branch": base["branch"],
        "detached": base["detached"],
        "has_remote": False,
        "github_url": None,
        "upstream": False,
        "ahead": 0,
        "dirty": False,
        "is_default_branch": True,
        "removes_remote_branches": [],
        "blocked": None,
    }
    if not base["is_repo"]:
        result["blocked"] = "not_a_repo"
        return result
    remote = _git(tools, folder, "remote", "get-url", "origin")
    result["has_remote"] = remote.returncode == 0
    if result["has_remote"]:
        result["github_url"] = github_url(remote.stdout.strip())
    if base["detached"]:
        result["blocked"] = "detached"
        return result
    if base["branch"] is None:
        result["blocked"] = "git_unreadable"
        return result
    if not result["has_remote"]:
        result["blocked"] = "no_remote"
        return result
    upstream = _git(
        tools, folder, "rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"
    )
    result["upstream"] = upstream.returncode == 0 and bool(upstream.stdout.strip())
    count = _unpushed(tools, folder, base["branch"], "HEAD")
    if count is not None:
        result["ahead"] = count
    changes = _git(tools, folder, "-c", "core.fsmonitor=false", "status", "--porcelain")
    result["dirty"] = changes.returncode == 0 and bool(changes.stdout.strip())
    default = _default_branch(tools, folder)
    result["is_default_branch"] = (
        base["branch"] == default
        if default is not None
        else base["branch"] in ("main", "master")
    )
    if result["is_default_branch"]:
        result["removes_remote_branches"] = [
            name
            for name, _ in merged_branches(tools, folder, "HEAD", remote=True)
            if name != base["branch"]
        ]
    if result["ahead"] == 0:
        result["blocked"] = "nothing_to_push"
    return result


def _scrubber(raw_url: str | None) -> Callable[[str], str | None]:
    """Nothing that names the remote may leave: not the address, not a name or a
    password inside it, not git's `To <address>` line."""

    def scrub(line: str) -> str | None:
        if line.startswith("To "):
            return None
        if raw_url:
            line = line.replace(raw_url, "origin")
        return _URL_WITH_USER.sub(r"\1://", line)

    return scrub


def _hook_exists(tools: Tools, folder: Path, name: str) -> bool:
    found = _git(tools, folder, "rev-parse", "--git-path", f"hooks/{name}")
    if found.returncode != 0 or not found.stdout.strip():
        return False
    return (folder / found.stdout.strip()).is_file()


def _push_failure(
    tools: Tools, folder: Path, result: CommandResult, tail: list[str]
) -> RibError:
    lowered = [line.lower() for line in tail]

    def has(words: tuple[str, ...]) -> bool:
        return any(word in line for line in lowered for word in words)

    details = {
        "step": "push",
        "exit_code": result.returncode,
        "timed_out": result.returncode == TIMED_OUT,
        "output": tail,
    }
    if result.returncode == TIMED_OUT:
        code = "push_failed"
    elif has(_REJECTED):
        code = "push_rejected"
    elif has(_AUTH):
        code = "push_auth"
        if has(("repository not found",)):
            # GitHub says this for a deleted repository and for one the signed-in
            # account may not see; the app tells the two apart for the user
            details["reason"] = "repository_not_found"
    elif has(_NETWORK):
        code = "push_failed"
    elif _hook_exists(tools, folder, "pre-push"):
        code = "push_hook_failed"
    else:
        code = "push_failed"
    message = text(f"error.{code}")
    if details.get("reason") == "repository_not_found":
        message = text("project.push_repo_missing")
    return RibError(code, message, details)


def unlink_remote(tools: Tools, folder: Path) -> dict[str, Any]:
    """The answer to `unlink_remote`: take the entry `origin` out of the Git settings
    of the folder, nothing else. No file, no commit and no other remote is touched, and
    nothing is asked of the network. Only `origin` ever, whatever the request says."""
    if not (folder / ".git").exists():
        raise _blocked("not_a_repo")
    raw = _git(tools, folder, "remote", "get-url", "origin")
    if raw.returncode != 0:
        raise _blocked("no_remote")
    scrub = _scrubber(raw.stdout.strip() or None)
    result = tools.capture(
        ["git", "remote", "remove", "origin"], cwd=folder, timeout=GIT_TIMEOUT
    )
    if result.returncode != 0:
        lines = [
            cleaned
            for line in (result.tail or [])
            if (cleaned := scrub(line)) is not None
        ][-20:]
        raise RibError(
            "remote_unlink_failed",
            text("error.remote_unlink_failed"),
            {"step": "unlink", "exit_code": result.returncode, "output": lines},
        )
    return {"unlinked": True}


def _main_to_send_first(tools: Tools, folder: Path, branch: str) -> str | None:
    """The main branch to push before `branch`: only when `origin` has nothing yet and
    every commit of it is part of `branch` anyway."""
    if branch in _MAIN:
        return None
    known = _git(tools, folder, "for-each-ref", "refs/remotes/origin/")
    if known.returncode != 0 or known.stdout.strip():
        return None
    for name in _MAIN:
        if contains(tools, folder, f"refs/heads/{name}", "HEAD"):
            return name
    return None


def _was_default_on_github(
    tools: Tools,
    folder: Path,
    name: str,
    main: str,
    on_line: Callable[[str, str], None],
) -> bool:
    """GitHub does not delete its default branch. When that is a merged branch of Rib,
    the main branch that was just pushed takes its place; True if it did."""
    view = ["gh", "repo", "view", "--json", "defaultBranchRef", "--jq"]
    shown = tools.capture(
        [*view, ".defaultBranchRef.name"], cwd=folder, timeout=GH_TIMEOUT
    )
    if shown.returncode != 0 or shown.stdout.strip() != name:
        return False
    on_line("stdout", f"$ gh repo edit --default-branch {main}")
    return tools.run(
        ["gh", "repo", "edit", "--default-branch", main],
        cwd=folder,
        on_line=on_line,
        timeout=GH_TIMEOUT,
    ).ok


def _remove_from_remote(
    tools: Tools,
    folder: Path,
    names: list[str],
    main: str,
    on_line: Callable[[str, str], None],
) -> tuple[list[str], list[str]]:
    """Remove merged branches of Rib from `origin`, after the default branch arrived
    there. A branch that moved on in the meantime stays (`--force-with-lease`), and
    nothing here makes the push a failure."""
    known = dict(merged_branches(tools, folder, "HEAD", remote=True))
    removed: list[str] = []
    kept: list[str] = []
    for name in names:
        if name not in known:
            continue
        ref = f"refs/heads/{name}"
        argv = ["git", "push", f"--force-with-lease={ref}:{known[name]}", "origin"]
        argv.append(f":{ref}")
        on_line("stdout", f"$ git push origin --delete {name}")
        if tools.run(argv, cwd=folder, on_line=on_line, timeout=PUSH_TIMEOUT).ok:
            removed.append(name)
            continue
        if (
            _was_default_on_github(tools, folder, name, main, on_line)
            and tools.run(argv, cwd=folder, on_line=on_line, timeout=PUSH_TIMEOUT).ok
        ):
            removed.append(name)
            continue
        listed = tools.capture(
            ["git", "ls-remote", "--heads", "origin", ref],
            cwd=folder,
            timeout=GIT_TIMEOUT,
        )
        if listed.returncode == 0 and not listed.stdout.strip():
            # Already gone there (GitHub can do that itself): forget the old entry.
            tools.capture(["git", "branch", "-dr", f"origin/{name}"], cwd=folder)
            removed.append(name)
        else:
            kept.append(name)
    return removed, kept


def push_project(
    tools: Tools, folder: Path, *, emit: Emit, request_id: Any
) -> dict[str, Any]:
    """The answer to `push_project`. Pushes the current branch to `origin`; with no
    upstream it sets one. Never forced. After the default branch, merged branches of
    Rib are removed from `origin` (5.23)."""
    raw = _git(tools, folder, "remote", "get-url", "origin")
    scrub = _scrubber(raw.stdout.strip() if raw.returncode == 0 else None)
    stream = _Stream(emit, request_id, scrub)
    stream.steps(PUSH_STEPS)
    stream.progress(step="check_state", status="started")
    preview = push_preview(tools, folder)
    if preview["blocked"] is not None:
        stream.progress(step="check_state", status="failed")
        raise _blocked(preview["blocked"])
    stream.progress(step="check_state", status="done")

    step = "push"
    stream.progress(step=step, status="started")
    first = _main_to_send_first(tools, folder, preview["branch"])
    if first is not None:
        # GitHub makes the branch that arrives first the default one (5.23).
        argv = ["git", "push", "-u", "origin", first]
        stream.line(step)("stdout", "$ " + " ".join(argv))
        done = tools.run(
            argv, cwd=folder, on_line=stream.line(step), timeout=PUSH_TIMEOUT
        )
        if not done.ok:
            stream.progress(step=step, status="failed")
            tail = [shown for line in done.tail if (shown := scrub(line)) is not None]
            raise _push_failure(tools, folder, done, tail)
    argv = ["git", "push"]
    if not preview["upstream"]:
        argv += ["-u", "origin", preview["branch"]]
    stream.line(step)("stdout", "$ " + " ".join(argv))
    done = tools.run(argv, cwd=folder, on_line=stream.line(step), timeout=PUSH_TIMEOUT)
    if not done.ok:
        stream.progress(step=step, status="failed")
        tail = [shown for line in done.tail if (shown := scrub(line)) is not None]
        raise _push_failure(tools, folder, done, tail)
    removed, kept = _remove_from_remote(
        tools,
        folder,
        preview["removes_remote_branches"],
        preview["branch"],
        stream.line(step),
    )
    stream.progress(step=step, status="done")
    return {
        "removed_remote_branches": removed,
        "kept_remote_branches": kept,
        "branch": preview["branch"],
        "pushed": preview["ahead"],
        "upstream_set": not preview["upstream"],
        "github_url": preview["github_url"],
    }


# --- a GitHub repository for a project that has none (5.13) ----------------------------


def _suggested_repo_name(folder: Path) -> str:
    name = re.sub(r"[^A-Za-z0-9._-]+", "-", folder.name).strip("-.")[:100]
    return name if name and name not in {".", ".."} else "project"


def github_preview(
    tools: Tools, folder: Path, manifest: Mapping[str, Any] | None
) -> dict[str, Any]:
    """The answer to `project_github_preview`. Nothing is written."""
    base = _basics(tools, folder)
    description = ""
    if manifest is not None:
        options = manifest.get("options")
        value = options.get("description") if isinstance(options, dict) else None
        if (
            isinstance(value, str)
            and len(value) <= MAX_DESCRIPTION_CHARS
            and not any(char in value for char in "\r\n")
        ):
            description = value
    result: dict[str, Any] = {
        "repo_name": _suggested_repo_name(folder),
        "visibility": "private",
        "description": description,
        "has_commits": False,
        "has_license": has_license_file(folder),
        "blocked": None,
    }
    if not base["is_repo"]:
        result["blocked"] = "not_a_repo"
        return result
    result["has_commits"] = (
        _git(tools, folder, "rev-parse", "-q", "--verify", "HEAD").returncode == 0
    )
    if _has_remote(tools, folder):
        result["blocked"] = "has_remote"
        return result
    signed_in = tools.capture(["gh", "auth", "status"], timeout=GH_TIMEOUT)
    if signed_in.returncode == NOT_FOUND:
        result["blocked"] = "gh_missing"
    elif signed_in.returncode != 0:
        result["blocked"] = "gh_not_logged_in"
    return result


def _checked_repo(message: Mapping[str, Any]) -> tuple[str, str, str]:
    name = message.get("repo_name")
    if (
        not isinstance(name, str)
        or not _REPO_NAME.fullmatch(name)
        or name in {".", ".."}
    ):
        raise _invalid("repo_name is not a valid repository name", "repo_name")
    visibility = message.get("visibility")
    if visibility not in ("private", "public"):
        raise _invalid("visibility must be private or public", "visibility")
    if visibility == "public" and message.get("confirm_public") is not True:
        raise _invalid(
            "a public repository needs confirm_public: true", "confirm_public"
        )
    description = message.get("description", "")
    if (
        not isinstance(description, str)
        or len(description) > MAX_DESCRIPTION_CHARS
        or any(char in description for char in "\0\r\n")
    ):
        raise _invalid(
            f"description must be one line of at most {MAX_DESCRIPTION_CHARS} characters",
            "description",
        )
    return name, visibility, description


def create_github_repo(
    tools: Tools,
    folder: Path,
    manifest: Mapping[str, Any] | None,
    message: Mapping[str, Any],
    *,
    emit: Emit,
    request_id: Any,
) -> dict[str, Any]:
    """The answer to `create_github_repo`. Creates the repository on the signed-in
    account and sets it as `origin`. Nothing is pushed. A public repository needs
    `confirm_public: true` in the request."""
    name, visibility, description = _checked_repo(message)

    stream = _Stream(emit, request_id, None)
    stream.steps(GITHUB_STEPS)
    stream.progress(step="check_state", status="started")
    preview = github_preview(tools, folder, manifest)
    if preview["blocked"] is not None:
        stream.progress(step="check_state", status="failed")
        raise _blocked(preview["blocked"])
    stream.progress(step="check_state", status="done")

    step = "create_repo"
    stream.progress(step=step, status="started")
    argv = [
        "gh",
        "repo",
        "create",
        name,
        "--public" if visibility == "public" else "--private",
        "--source",
        ".",
        "--remote",
        "origin",
    ]
    if description:
        argv += ["--description", description]
    stream.line(step)("stdout", f"$ gh repo create {name} --{visibility}")
    done = tools.run(argv, cwd=folder, on_line=stream.line(step), timeout=GH_TIMEOUT)
    if not done.ok:
        stream.progress(step=step, status="failed")
        if any("already exists" in line.lower() for line in done.tail):
            raise RibError(
                "repo_name_taken", text("error.repo_name_taken"), {"step": step}
            )
        raise _step_failed(step, done)
    stream.progress(step=step, status="done")
    view = tools.capture(
        ["gh", "repo", "view", "--json", "url", "--jq", ".url"], cwd=folder
    )
    url = view.stdout.strip()
    return {
        "repo_url": url if _REPO_URL.match(url) else None,
        "visibility": visibility,
        "has_commits": preview["has_commits"],
    }
