import json
import os

import pytest

from rib.clients import BACKUP_SUFFIX, SERVER_NAME, ClientBook, server_entry
from rib.engine import Engine
from rib.errors import RibError
from rib.tools import CommandResult

ENTRY = {"command": "/bin/uv", "args": ["run", "--directory", "/x/rib", "rib", "mcp"]}


class FakeTools:
    def __init__(self, returncode=0):
        self.calls = []
        self.returncode = returncode

    def run(self, argv, *, cwd, on_line, timeout=600):
        raise AssertionError("not used")

    def start(self, argv, *, cwd, console=False):
        raise AssertionError("not used")

    def capture(self, argv, *, cwd=None, timeout=30):
        self.calls.append(argv)
        return CommandResult(self.returncode, stdout="", tail=["boom"])


def book(tmp_path, tools=None, which=None, platform="darwin"):
    found = which or {}
    return ClientBook(
        tools or FakeTools(),
        home=tmp_path,
        platform=platform,
        environ={},
        which=lambda name: found.get(name),
        entry=ENTRY,
    )


def desktop_file(tmp_path):
    folder = tmp_path / "Library" / "Application Support" / "Claude"
    folder.mkdir(parents=True)
    return folder / "claude_desktop_config.json"


def test_listing_marks_what_is_installed_and_connected(tmp_path):
    path = desktop_file(tmp_path)
    path.write_text(json.dumps({"mcpServers": {SERVER_NAME: ENTRY}}))
    result = book(tmp_path, which={"claude": "/bin/claude"}).listing()
    by_id = {client["id"]: client for client in result["clients"]}
    assert by_id["claude_desktop"]["detected"] and by_id["claude_desktop"]["connected"]
    assert by_id["claude_desktop"]["config_path"].startswith("~/Library/")
    assert by_id["claude_code"]["detected"] and not by_id["claude_code"]["connected"]
    assert not by_id["gemini_cli"]["detected"]
    assert result["entry"] == ENTRY
    assert json.loads(result["manual_config"]) == {"mcpServers": {SERVER_NAME: ENTRY}}


def test_connect_adds_only_our_entry_and_keeps_the_rest(tmp_path):
    path = desktop_file(tmp_path)
    other = {"command": "npx", "args": ["x"]}
    path.write_text(json.dumps({"theme": "dark", "mcpServers": {"other": other}}))
    result = book(tmp_path).connect("claude_desktop")
    data = json.loads(path.read_text())
    assert data["theme"] == "dark"
    assert data["mcpServers"] == {"other": other, SERVER_NAME: ENTRY}
    assert result["changed"] and result["needs_restart"]
    backup = path.with_name(path.name + BACKUP_SUFFIX)
    assert json.loads(backup.read_text()) == {
        "theme": "dark",
        "mcpServers": {"other": other},
    }


def test_connect_twice_changes_nothing_and_keeps_the_first_backup(tmp_path):
    path = desktop_file(tmp_path)
    path.write_text("{}")
    first = book(tmp_path)
    first.connect("claude_desktop")
    again = first.connect("claude_desktop")
    assert again["changed"] is False and again["needs_restart"] is False
    backup = path.with_name(path.name + BACKUP_SUFFIX)
    assert backup.read_text() == "{}"


def test_invalid_json_is_never_touched(tmp_path):
    path = desktop_file(tmp_path)
    path.write_text("{ not json")
    with pytest.raises(RibError) as caught:
        book(tmp_path).connect("claude_desktop")
    assert caught.value.code == "client_config_invalid"
    assert path.read_text() == "{ not json"
    assert not path.with_name(path.name + BACKUP_SUFFIX).exists()


def test_wrong_shape_is_refused(tmp_path):
    path = desktop_file(tmp_path)
    path.write_text(json.dumps({"mcpServers": ["a"]}))
    with pytest.raises(RibError) as caught:
        book(tmp_path).connect("claude_desktop")
    assert caught.value.code == "client_config_invalid"


def test_disconnect_removes_only_our_entry(tmp_path):
    path = desktop_file(tmp_path)
    other = {"command": "npx"}
    path.write_text(json.dumps({"mcpServers": {"other": other, SERVER_NAME: ENTRY}}))
    result = book(tmp_path).disconnect("claude_desktop")
    assert result["changed"]
    assert json.loads(path.read_text())["mcpServers"] == {"other": other}
    assert book(tmp_path).disconnect("claude_desktop")["changed"] is False


def test_disconnect_without_a_file_does_nothing(tmp_path):
    desktop_file(tmp_path).parent.mkdir(exist_ok=True)
    assert book(tmp_path).disconnect("claude_desktop")["changed"] is False


def test_missing_program_is_reported(tmp_path):
    with pytest.raises(RibError) as caught:
        book(tmp_path).connect("claude_desktop")
    assert caught.value.code == "client_not_found"


def test_gemini_cli_file_is_created_when_the_program_exists(tmp_path):
    (tmp_path / ".gemini").mkdir()
    book(tmp_path, which={"gemini": "/bin/gemini"}).connect("gemini_cli")
    data = json.loads((tmp_path / ".gemini" / "settings.json").read_text())
    assert data == {"mcpServers": {SERVER_NAME: ENTRY}}


def test_the_gemini_folder_alone_does_not_count_as_installed(tmp_path):
    (tmp_path / ".gemini").mkdir()
    listing = book(tmp_path).listing()
    gemini = next(c for c in listing["clients"] if c["id"] == "gemini_cli")
    assert gemini["detected"] is False
    with pytest.raises(RibError) as caught:
        book(tmp_path).connect("gemini_cli")
    assert caught.value.code == "client_not_found"
    (tmp_path / ".gemini" / "settings.json").write_text("{}")
    again = next(
        c for c in book(tmp_path).listing()["clients"] if c["id"] == "gemini_cli"
    )
    assert again["detected"] is True


def test_programs_are_found_even_with_a_short_path(tmp_path):
    folder = tmp_path / ".local" / "bin"
    folder.mkdir(parents=True)
    # Windows only finds files with an extension from PATHEXT.
    name = "rib-probe-program.cmd" if os.name == "nt" else "rib-probe-program"
    program = folder / name
    program.write_text("#!/bin/sh\n")
    program.chmod(0o755)
    found = ClientBook(
        FakeTools(), home=tmp_path, platform="darwin", environ={"PATH": "/usr/bin"}
    )
    assert os.path.normcase(found.which("rib-probe-program")) == os.path.normcase(
        program
    )
    assert found.which("no-such-program-xyz") is None


def test_unknown_client_is_an_error(tmp_path):
    with pytest.raises(RibError) as caught:
        book(tmp_path).connect("emacs")
    assert caught.value.code == "client_unknown"


def test_no_desktop_support_on_linux(tmp_path):
    listing = book(tmp_path, platform="linux").listing()
    desktop = next(c for c in listing["clients"] if c["id"] == "claude_desktop")
    assert desktop["detected"] is False and desktop["config_path"] is None


def test_claude_code_uses_its_own_command_at_user_scope(tmp_path):
    tools = FakeTools()
    result = book(tmp_path, tools, which={"claude": "/bin/claude"}).connect(
        "claude_code"
    )
    assert tools.calls == [
        [
            "/bin/claude",
            "mcp",
            "add",
            "--scope",
            "user",
            "rib",
            "--",
            "/bin/uv",
            "run",
            "--directory",
            "/x/rib",
            "rib",
            "mcp",
        ]
    ]
    assert result["changed"] and not result["needs_restart"]


def test_claude_code_replaces_an_existing_entry(tmp_path):
    (tmp_path / ".claude.json").write_text(
        json.dumps({"mcpServers": {SERVER_NAME: {"command": "old"}}})
    )
    tools = FakeTools()
    book(tmp_path, tools, which={"claude": "/bin/claude"}).connect("claude_code")
    assert [call[2] for call in tools.calls] == ["remove", "add"]


def test_claude_code_failure_is_reported(tmp_path):
    with pytest.raises(RibError) as caught:
        book(
            tmp_path, FakeTools(returncode=1), which={"claude": "/bin/claude"}
        ).connect("claude_code")
    assert caught.value.code == "client_command_failed"


def test_server_entry_variants(tmp_path):
    (tmp_path / "pyproject.toml").write_text("")
    source = server_entry(
        frozen=False, which=lambda n: "/bin/uv", package_root=tmp_path
    )
    assert source["command"] == "/bin/uv"
    assert source["args"] == ["run", "--directory", str(tmp_path), "rib", "mcp"]
    frozen = server_entry(frozen=True)
    assert frozen["args"] == ["mcp"]
    installed = server_entry(frozen=False, which=lambda n: None, package_root=tmp_path)
    assert installed["args"][0] == "-c"


def test_engine_answers_the_three_requests(tmp_path):
    (tmp_path / ".gemini").mkdir()
    engine = Engine(
        settings_path=tmp_path / "local.yaml",
        clients=book(tmp_path, which={"gemini": "/bin/gemini"}),
    )

    def ask(**message):
        return engine.handle({"v": 1, "id": "1", **message})[-1]

    listing = ask(type="list_clients")
    assert listing["ok"] and listing["clients"][2]["detected"]
    assert ask(type="connect_client", client_id="gemini_cli")["changed"]
    assert ask(type="disconnect_client", client_id="gemini_cli")["changed"]
    bad = ask(type="connect_client")
    assert bad["type"] == "error" and bad["code"] == "invalid_request"
