"""Connect Rib's MCP server to chat programs (docs/contract.md, section 5.5).

Rib only ever adds or removes its own entry, named `rib`, and leaves every other entry
and setting alone. A config file is never touched if it is not valid JSON. Before the
first change a copy is kept next to it. Nothing secret is written: the entry holds a
command and its arguments, no environment values.
"""

from __future__ import annotations

import json
import os
import shutil
import sys
import tempfile
from collections.abc import Callable
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from .errors import RibError
from .messages import text
from .system import EXTRA_PATH
from .tools import Tools

SERVER_NAME = "rib"
BACKUP_SUFFIX = ".rib-backup"
INSTALLED_LAUNCH = "import sys; from rib import main; sys.exit(main(['mcp']))"


def _fail(code: str, **details: Any) -> RibError:
    return RibError(code, text(f"error.{code}"), details)


@dataclass(frozen=True)
class ClientSpec:
    id: str
    name: str
    kind: str  # "config_file" or "cli"


SPECS = (
    ClientSpec("claude_desktop", "Claude Desktop", "config_file"),
    ClientSpec("claude_code", "Claude Code", "cli"),
    ClientSpec("gemini_cli", "Gemini CLI", "config_file"),
)


def server_entry(
    frozen: bool | None = None,
    which: Callable[[str], str | None] = shutil.which,
    package_root: Path | None = None,
) -> dict[str, Any]:
    """The command a chat program starts to reach `rib mcp`."""
    if frozen is None:
        frozen = bool(getattr(sys, "frozen", False))
    if frozen:
        return {"command": sys.executable, "args": ["mcp"]}
    root = package_root or Path(__file__).resolve().parents[2]
    if (root / "pyproject.toml").is_file() and (uv := which("uv")):
        return {
            "command": uv,
            "args": ["run", "--directory", str(root), SERVER_NAME, "mcp"],
        }
    return {"command": sys.executable, "args": ["-c", INSTALLED_LAUNCH]}


class ClientBook:
    def __init__(
        self,
        tools: Tools,
        home: Path | None = None,
        platform: str | None = None,
        environ: dict[str, str] | None = None,
        which: Callable[[str], str | None] | None = None,
        entry: dict[str, Any] | None = None,
    ) -> None:
        self.tools = tools
        self.home = home or Path.home()
        self.platform = platform or sys.platform
        self.environ = environ if environ is not None else dict(os.environ)
        self.which = which or self._search
        self._entry = entry

    @property
    def entry(self) -> dict[str, Any]:
        return self._entry or server_entry(which=self.which)

    def _search(self, name: str) -> str | None:
        """Find a program like a terminal would. An app started from the Dock has a
        short PATH, so Homebrew's and the usual user folders are added."""
        extra = [
            *EXTRA_PATH,
            str(self.home / ".local" / "bin"),
            str(self.home / ".claude" / "local"),
            str(self.home / ".npm-global" / "bin"),
        ]
        path = [p for p in self.environ.get("PATH", "").split(os.pathsep) if p]
        path += [p for p in extra if p not in path]
        return shutil.which(name, path=os.pathsep.join(path))

    # --- where things live ---------------------------------------------------------

    def _config_path(self, client_id: str) -> Path | None:
        if client_id == "gemini_cli":
            return self.home / ".gemini" / "settings.json"
        if client_id == "claude_desktop":
            if self.platform == "darwin":
                base = self.home / "Library" / "Application Support" / "Claude"
            elif self.platform.startswith("win"):
                appdata = self.environ.get("APPDATA")
                if not appdata:
                    return None
                base = Path(appdata) / "Claude"
            else:
                return None
            return base / "claude_desktop_config.json"
        return None

    def _user_config(self) -> Path:
        return self.home / ".claude.json"

    def _display(self, path: Path | None) -> str | None:
        if path is None:
            return None
        try:
            return "~/" + path.relative_to(self.home).as_posix()
        except ValueError:
            return str(path)

    def _spec(self, client_id: Any) -> ClientSpec:
        for spec in SPECS:
            if spec.id == client_id:
                return spec
        raise _fail("client_unknown", client_id=str(client_id)[:50])

    # --- reading -------------------------------------------------------------------

    @staticmethod
    def _read(path: Path) -> dict[str, Any]:
        """Return the parsed file, `{}` if it does not exist. Raise if it is unusable."""
        if not path.exists():
            return {}
        try:
            data = json.loads(path.read_text(encoding="utf-8"))
        except (OSError, UnicodeDecodeError, json.JSONDecodeError, RecursionError):
            raise _fail("client_config_invalid", path=path.name) from None
        servers = data.get("mcpServers", {}) if isinstance(data, dict) else None
        if not isinstance(data, dict) or not isinstance(servers, dict):
            raise _fail("client_config_invalid", path=path.name)
        return data

    def _is_connected(self, spec: ClientSpec) -> bool:
        path = self._user_config() if spec.kind == "cli" else self._config_path(spec.id)
        if path is None:
            return False
        try:
            return SERVER_NAME in self._read(path).get("mcpServers", {})
        except RibError:
            return False

    def _detected(self, spec: ClientSpec) -> bool:
        if spec.kind == "cli":
            return self.which("claude") is not None
        path = self._config_path(spec.id)
        if path is None:
            return False
        if spec.id == "gemini_cli":
            # The folder `~/.gemini` also belongs to other Google tools, so it proves
            # nothing. The program itself or an existing settings file does.
            return self.which("gemini") is not None or path.is_file()
        return path.parent.is_dir()

    def listing(self) -> dict[str, Any]:
        clients = []
        for spec in SPECS:
            path = None if spec.kind == "cli" else self._config_path(spec.id)
            clients.append(
                {
                    "id": spec.id,
                    "name": spec.name,
                    "kind": spec.kind,
                    "detected": self._detected(spec),
                    "connected": self._is_connected(spec),
                    "config_path": self._display(path),
                    "needs_restart": spec.kind == "config_file",
                }
            )
        entry = self.entry
        manual = json.dumps({"mcpServers": {SERVER_NAME: entry}}, indent=2)
        return {"clients": clients, "entry": entry, "manual_config": manual}

    # --- changing ------------------------------------------------------------------

    def connect(self, client_id: Any) -> dict[str, Any]:
        spec = self._spec(client_id)
        if not self._detected(spec):
            raise _fail("client_not_found", client_id=spec.id)
        if spec.kind == "cli":
            return self._cli(spec, add=True)
        return self._edit(spec, add=True)

    def disconnect(self, client_id: Any) -> dict[str, Any]:
        spec = self._spec(client_id)
        if spec.kind == "cli":
            if not self._is_connected(spec):
                return self._result(spec, None, changed=False, backup=None)
            return self._cli(spec, add=False)
        return self._edit(spec, add=False)

    def _result(
        self, spec: ClientSpec, path: Path | None, changed: bool, backup: Path | None
    ) -> dict[str, Any]:
        return {
            "client_id": spec.id,
            "config_path": self._display(path),
            "backup_path": self._display(backup),
            "changed": changed,
            "needs_restart": spec.kind == "config_file" and changed,
        }

    def _edit(self, spec: ClientSpec, add: bool) -> dict[str, Any]:
        path = self._config_path(spec.id)
        if path is None:
            raise _fail("client_not_found", client_id=spec.id)
        data = self._read(path)
        servers = data.setdefault("mcpServers", {})
        if add:
            if servers.get(SERVER_NAME) == self.entry:
                return self._result(spec, path, changed=False, backup=None)
            servers[SERVER_NAME] = self.entry
        else:
            if SERVER_NAME not in servers:
                return self._result(spec, path, changed=False, backup=None)
            del servers[SERVER_NAME]
        backup = self._backup(path)
        self._write(path, data)
        return self._result(spec, path, changed=True, backup=backup)

    @staticmethod
    def _backup(path: Path) -> Path | None:
        """Keep the first copy of a file that existed. Never overwrite a copy."""
        if not path.exists():
            return None
        target = path.with_name(path.name + BACKUP_SUFFIX)
        if not target.exists():
            try:
                shutil.copy2(path, target)
            except OSError:
                raise _fail("client_write_failed", path=path.name) from None
        return target

    @staticmethod
    def _write(path: Path, data: dict[str, Any]) -> None:
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            fd, temp = tempfile.mkstemp(
                dir=path.parent, prefix=path.name, suffix=".tmp"
            )
            try:
                with os.fdopen(fd, "w", encoding="utf-8") as handle:
                    json.dump(data, handle, indent=2, ensure_ascii=False)
                    handle.write("\n")
                os.replace(temp, path)
            except BaseException:
                Path(temp).unlink(missing_ok=True)
                raise
        except OSError:
            raise _fail("client_write_failed", path=path.name) from None

    def _cli(self, spec: ClientSpec, add: bool) -> dict[str, Any]:
        claude = self.which("claude") or "claude"
        if add and self._is_connected(spec):
            self._run([claude, "mcp", "remove", "--scope", "user", SERVER_NAME])
        if add:
            entry = self.entry
            argv = [claude, "mcp", "add", "--scope", "user", SERVER_NAME, "--"]
            self._run([*argv, entry["command"], *entry["args"]])
        else:
            self._run([claude, "mcp", "remove", "--scope", "user", SERVER_NAME])
        return self._result(spec, None, changed=True, backup=None)

    def _run(self, argv: list[str]) -> None:
        done = self.tools.capture(argv, timeout=60)
        if not done.ok:
            raise _fail(
                "client_command_failed", output=" | ".join(done.tail[-3:])[:300]
            )
