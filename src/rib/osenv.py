"""What differs between macOS, Linux and Windows, and which programs open a folder.

Everything that depends on the operating system lives here: where Rib keeps its data,
which program opens a folder, a terminal or the editor, and what the apps are called.
Callers pass the system name in, so tests can try all of them on one machine.

The terminal and the editor are choices, not part of the system: `auto` takes the first
one that is installed. Windows opens Windows Terminal (or PowerShell, or the Command Prompt), the editor and
the File Explorer.
"""

from __future__ import annotations

import sys
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path

MACOS = "macos"
LINUX = "linux"
WINDOWS = "windows"

AUTO = "auto"
DATA_FOLDER = "project-generator"

# macOS programs: id -> (name for `open -a`, bundle folder in /Applications).
MACOS_TERMINALS = {
    "warp": ("Warp", "Warp.app"),
    "iterm2": ("iTerm", "iTerm.app"),
    "apple-terminal": ("Terminal", "Terminal.app"),
}
MACOS_EDITORS = {
    "codium": ("VSCodium", "VSCodium.app"),
    "code": ("Visual Studio Code", "Visual Studio Code.app"),
    "cursor": ("Cursor", "Cursor.app"),
}
# Linux terminals are programs; the id is the command. Tried in this order by `auto`.
LINUX_TERMINALS = (
    "warp-terminal",
    "gnome-terminal",
    "konsole",
    "xfce4-terminal",
    "kitty",
    "alacritty",
    "x-terminal-emulator",
)
# Windows terminals: id -> the program to start in the folder.
WINDOWS_TERMINALS = ("windows-terminal", "powershell", "cmd")
_WINDOWS_COMMANDS = {
    "windows-terminal": "wt",
    "powershell": "powershell",
    "cmd": "cmd",
}
EDITORS = tuple(MACOS_EDITORS)  # the commands on Linux are the same words
TERMINALS = (*MACOS_TERMINALS, *LINUX_TERMINALS, *WINDOWS_TERMINALS)

TERMINAL_LABELS = {
    "warp": "Warp",
    "iterm2": "iTerm2",
    "apple-terminal": "Terminal",
    "warp-terminal": "Warp",
    "gnome-terminal": "GNOME Terminal",
    "konsole": "Konsole",
    "xfce4-terminal": "Xfce Terminal",
    "kitty": "kitty",
    "alacritty": "Alacritty",
    "x-terminal-emulator": "Terminal",
    "windows-terminal": "Windows Terminal",
    "powershell": "PowerShell",
    "cmd": "Command Prompt",
}
EDITOR_LABELS = {"codium": "VSCodium", "code": "VS Code", "cursor": "Cursor"}
_FILE_MANAGER = {MACOS: "Finder", LINUX: "File manager", WINDOWS: "File Explorer"}

Which = Callable[[str], str | None]


@dataclass(frozen=True)
class Launch:
    """One program to start. A detached program is not waited for (terminals,
    editors and file managers may keep running until the user closes them).
    `console` (Windows terminals) asks for a new console window of its own."""

    argv: list[str]
    detached: bool
    console: bool = False


def detect(platform: str | None = None) -> str:
    name = platform if platform is not None else sys.platform
    if name == "darwin":
        return MACOS
    if name.startswith("win"):
        return WINDOWS
    return LINUX


def data_dir(os_name: str, home: Path, environ: Mapping[str, str]) -> Path:
    if os_name == MACOS:
        return home / "Library" / "Application Support" / DATA_FOLDER
    if os_name == WINDOWS:
        return (
            Path(environ.get("APPDATA") or home / "AppData" / "Roaming") / DATA_FOLDER
        )
    return Path(environ.get("XDG_DATA_HOME") or home / ".local" / "share") / DATA_FOLDER


def has_desktop_app(os_name: str, app: str) -> bool:
    """Rib opens Docker Desktop only on macOS. On Linux Docker runs without a desktop
    app, and the Windows start is not built yet."""
    return not (app == "docker" and os_name != MACOS)


def candidates(os_name: str, app: str, choice: str) -> list[str]:
    """The ids to try for the terminal (`warp`) or the editor, best first."""
    if os_name == MACOS:
        terminals: tuple[str, ...] = tuple(MACOS_TERMINALS)
    elif os_name == LINUX:
        terminals = LINUX_TERMINALS
    else:
        terminals = WINDOWS_TERMINALS
    if app == "warp":
        known = terminals
    elif app == "editor":
        known = EDITORS
    else:
        return []
    if choice == AUTO:
        return list(known)
    return [choice] if choice in known else []


def resolve(
    os_name: str, app: str, choice: str, installed: Callable[[str], bool]
) -> str | None:
    """The terminal or editor to use: the chosen one if installed, with `auto` the
    first installed one."""
    return next((c for c in candidates(os_name, app, choice) if installed(c)), None)


def app_labels(
    os_name: str, terminal: str | None, editor: str | None = None
) -> dict[str, str]:
    """Names for the four apps of "open afterwards": the terminal and editor that
    will open, or a general name if none is installed."""
    return {
        "warp": TERMINAL_LABELS.get(terminal or "", "Terminal"),
        "editor": EDITOR_LABELS.get(editor or "", "Editor"),
        "finder": _FILE_MANAGER[os_name],
        "docker": "Docker Desktop",
    }


def launch_plan(
    os_name: str, app: str, chosen: str | None, target: Path, which: Which
) -> Launch | None:
    """The command that opens `app` on `target`, or None if this system cannot.
    `chosen` is the resolved terminal or editor id (None for the other apps)."""
    folder = str(target)
    if os_name == MACOS:
        if app == "warp" and chosen in MACOS_TERMINALS:
            return Launch(["open", "-a", MACOS_TERMINALS[chosen][0], folder], False)
        if app == "editor" and chosen in MACOS_EDITORS:
            return Launch(["open", "-a", MACOS_EDITORS[chosen][0], folder], False)
        if app == "finder":
            return Launch(["open", folder], False)
        if app == "docker":
            return Launch(["open", "-a", "Docker"], False)
        return None
    if os_name == LINUX and app in ("warp", "editor") and chosen:
        command = which(chosen)
        if command is None:
            return None
        return Launch([command] if app == "warp" else [command, folder], True)
    if os_name == LINUX and app == "finder":
        opener = which("xdg-open")
        return Launch([opener, folder], True) if opener else None
    if os_name == WINDOWS:
        return _windows_plan(app, chosen, folder, which)
    return None


def windows_command(program_id: str) -> str:
    """The program behind a Windows terminal id, or the editor command itself."""
    return _WINDOWS_COMMANDS.get(program_id, program_id)


def _windows_plan(
    app: str, chosen: str | None, folder: str, which: Which
) -> Launch | None:
    if app == "finder":
        explorer = which("explorer")
        return Launch([explorer, folder], True) if explorer else None
    if not chosen:
        return None
    command = which(windows_command(chosen))
    if command is None:
        return None
    if app == "editor":
        return Launch([command, folder], True)
    if chosen == "windows-terminal":
        return Launch([command, "-d", folder], True)
    return Launch([command], True, console=True)  # opens in the folder it starts in
