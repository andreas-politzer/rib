"""Run the programs the engine needs (uv, git, gh, docker, open).

Always a list of arguments, never a shell. Output is streamed line by line and
passes through `mask_secrets` before anyone sees it. The engine starts programs only
from fixed command lists in `runner.py`; nothing here takes a command from a draft.
"""

from __future__ import annotations

import os
import queue
import shutil
import subprocess
import sys
import threading
import time
from collections import deque
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Protocol

from .draft import mask_secrets

# Docker Desktop keeps `docker` and its credential helpers in the app bundle, and links
# them into `~/.docker/bin` when it is set up without administrator rights.
EXTRA_PATH = (
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/usr/local/go/bin",
    "/Applications/Docker.app/Contents/Resources/bin",
)
USER_PATH = (".local/bin", ".cargo/bin", ".volta/bin", ".asdf/shims", ".docker/bin")
# Node version managers keep one folder per installed version. (folder, bin folder
# below each version)
VERSIONED_NODE = (
    (".nvm/versions/node", "bin"),
    (".local/share/fnm/node-versions", "installation/bin"),
    ("Library/Application Support/fnm/node-versions", "installation/bin"),
)
TAIL_LINES = 30
NOT_FOUND = 127
TIMED_OUT = 124

# Called with (stream, text) for each output line: stream is "stdout" or "stderr".
LineHandler = Callable[[str, str], None]


@dataclass
class CommandResult:
    returncode: int
    stdout: str = ""
    tail: list[str] = field(default_factory=list)

    @property
    def ok(self) -> bool:
        return self.returncode == 0


class Tools(Protocol):
    def run(
        self,
        argv: list[str],
        *,
        cwd: Path,
        on_line: LineHandler,
        timeout: float = 600,
    ) -> CommandResult:
        """Run a program, streaming its output. `tail` holds the last masked lines."""
        ...

    def capture(
        self, argv: list[str], *, cwd: Path | None = None, timeout: float = 30
    ) -> CommandResult:
        """Run a short program and return its (unmasked) standard output."""
        ...

    def start(self, argv: list[str], *, cwd: Path, console: bool = False) -> bool:
        """Start a program and do not wait for it (a window the user closes later).
        `console` asks for a new console window (Windows terminals). Returns False if
        the program could not be started."""
        ...


def _version_key(name: str) -> tuple[int, ...]:
    """`v22.23.1` -> (22, 23, 1); anything that is not a version sorts first."""
    parts = name.lstrip("v").split(".")
    return tuple(int(p) for p in parts) if all(p.isdigit() for p in parts) else (-1,)


def _newest_node_bin(home: Path) -> list[str]:
    """The `bin` folder of the newest Node that nvm or fnm installed, if any. Which
    version the user made the default is not read: the newest is the safer guess."""
    found: list[str] = []
    for folder, bin_folder in VERSIONED_NODE:
        root = home / folder
        try:
            versions = sorted(
                (d for d in root.iterdir() if (d / bin_folder).is_dir()),
                key=lambda d: _version_key(d.name),
            )
        except OSError:
            continue
        if versions:
            found.append(str(versions[-1] / bin_folder))
    return found


def search_path_extras() -> list[str]:
    """Folders that an app started from the desktop often misses in its PATH."""
    home = Path.home()
    return [
        *EXTRA_PATH,
        *(str(home / folder) for folder in USER_PATH),
        *_newest_node_bin(home),
    ]


def which(name: str) -> str | None:
    """Find a program the way the engine will start it."""
    return shutil.which(name, path=command_environment()["PATH"])


def program(name: str) -> str:
    """How to start a program that may be a script. On Windows `npm` is `npm.cmd`, which
    a program cannot start by its bare name, so the full path is used there."""
    if sys.platform != "win32":
        return name
    return which(name) or name


def command_environment() -> dict[str, str]:
    """The environment for child programs.

    An app started from the Dock has a short PATH, so Homebrew's folders are added.
    Programs must never wait for a prompt.
    """
    env = dict(os.environ)
    # Rib itself runs inside its own virtual environment. The new project has its
    # own, so the variable would only make uv print a warning for every command.
    env.pop("VIRTUAL_ENV", None)
    path = [p for p in env.get("PATH", "").split(os.pathsep) if p]
    path += [p for p in search_path_extras() if p not in path]
    env.update(
        PATH=os.pathsep.join(path),
        GIT_TERMINAL_PROMPT="0",
        GH_PROMPT_DISABLED="1",
        GH_NO_UPDATE_NOTIFIER="1",
        NO_COLOR="1",
        UV_NO_PROGRESS="1",
        TERM="dumb",
        # The pre-commit hooks are shared by all branches. On a branch without the
        # configuration they would refuse every commit and push; let those pass.
        PRE_COMMIT_ALLOW_NO_CONFIG="1",
    )
    return env


class SubprocessTools:
    def start(self, argv: list[str], *, cwd: Path, console: bool = False) -> bool:
        options: dict[str, Any] = {}
        if sys.platform == "win32":
            # Detached from this program; no console flashes up unless one is wanted.
            options["creationflags"] = (
                subprocess.CREATE_NEW_CONSOLE
                if console
                else subprocess.CREATE_NO_WINDOW | subprocess.DETACHED_PROCESS
            ) | subprocess.CREATE_NEW_PROCESS_GROUP
        else:
            options["start_new_session"] = True
        try:
            subprocess.Popen(
                argv,
                cwd=cwd,
                env=command_environment(),
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                **options,
            )
        except OSError:
            return False
        return True

    def run(
        self,
        argv: list[str],
        *,
        cwd: Path,
        on_line: LineHandler,
        timeout: float = 600,
    ) -> CommandResult:
        try:
            process = subprocess.Popen(
                argv,
                cwd=cwd,
                env=command_environment(),
                stdin=subprocess.DEVNULL,
                stdout=subprocess.PIPE,
                stderr=subprocess.PIPE,
                text=True,
                encoding="utf-8",
                errors="replace",
            )
        except FileNotFoundError:
            line = f"program not found: {argv[0]}"
            on_line("stderr", line)
            return CommandResult(NOT_FOUND, tail=[line])

        lines: queue.Queue[tuple[str, str] | None] = queue.Queue()

        def pump(stream_name: str, pipe) -> None:
            for raw in pipe:
                lines.put((stream_name, raw.rstrip("\r\n")))
            lines.put(None)

        for name, pipe in (("stdout", process.stdout), ("stderr", process.stderr)):
            threading.Thread(target=pump, args=(name, pipe), daemon=True).start()

        tail: deque[str] = deque(maxlen=TAIL_LINES)
        deadline = time.monotonic() + timeout
        open_pipes = 2
        timed_out = False
        while open_pipes:
            try:
                item = lines.get(timeout=0.2)
            except queue.Empty:
                if time.monotonic() > deadline:
                    timed_out = True
                    process.kill()
                    break
                continue
            if item is None:
                open_pipes -= 1
                continue
            stream_name, text = item
            shown = mask_secrets(text)
            tail.append(shown)
            on_line(stream_name, shown)
        returncode = TIMED_OUT if timed_out else process.wait()
        if timed_out:
            message = f"timed out after {int(timeout)} seconds"
            tail.append(message)
            on_line("stderr", message)
        return CommandResult(returncode, tail=list(tail))

    def capture(
        self, argv: list[str], *, cwd: Path | None = None, timeout: float = 30
    ) -> CommandResult:
        try:
            done = subprocess.run(
                argv,
                cwd=cwd,
                env=command_environment(),
                stdin=subprocess.DEVNULL,
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=timeout,
                check=False,
            )
        except FileNotFoundError:
            return CommandResult(NOT_FOUND, tail=[f"program not found: {argv[0]}"])
        except subprocess.TimeoutExpired:
            return CommandResult(TIMED_OUT, tail=["timed out"])
        tail = [mask_secrets(line) for line in done.stderr.splitlines()[-TAIL_LINES:]]
        return CommandResult(done.returncode, stdout=done.stdout, tail=tail)
