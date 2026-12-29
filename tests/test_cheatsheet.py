"""The commands shown in "My projects" (docs/contract.md, section 5.6)."""

from pathlib import Path

import pytest

from rib import cheatsheet

FOLDER = Path("/work/my project")


@pytest.fixture(autouse=True)
def unix(monkeypatch):
    monkeypatch.setattr(cheatsheet.sys, "platform", "darwin")


def table(ecosystems, addons=(), extras=(), name="Shop", folder=FOLDER):
    entries = cheatsheet.commands(
        folder, name, list(ecosystems), list(addons), list(extras)
    )
    return {entry["id"]: entry["command"] for entry in entries}


def test_the_folder_is_quoted():
    assert table(["python"])["folder"] == f"cd '{FOLDER}'"


def test_a_folder_name_with_a_line_break_gives_no_cd():
    assert "folder" not in table(["python"], folder=Path("/work/a\nrm x"))


@pytest.mark.parametrize(
    ("language", "addons", "start"),
    [
        ("python", [], "uv run shop"),
        ("python", ["api", "mcp_server"], "uv run shop-api"),
        ("python", ["mcp_server"], "uv run shop-mcp"),
        ("node", ["hono"], "npm run api"),
        ("rust", ["axum"], "cargo run --bin api"),
        ("go", [], "go run ."),
        ("go", ["nethttp"], "go run ./cmd/api"),
    ],
)
def test_the_start_command_fits_language_and_addon(language, addons, start):
    assert table([language], addons)["start"] == start


def test_postgres_comes_before_the_start_and_never_overwrites_env():
    ids = list(table(["go"], extras=["postgres"]))
    assert ids.index("env_file") < ids.index("db_start") < ids.index("start")
    assert table(["go"], extras=["postgres"])["env_file"].startswith("cp -n ")
    assert ids[-1] == "compose_down"


def test_with_a_dockerfile_compose_starts_the_app_too():
    result = table(["python"], extras=["dockerfile", "postgres"])
    assert "compose_up" in result
    assert "db_start" not in result
    assert "docker_build" not in result
    assert table(["python"], extras=["dockerfile"])["docker_build"] == (
        "docker build -t shop ."
    )


def test_windows_gets_no_shell_syntax_for_env(monkeypatch):
    monkeypatch.setattr(cheatsheet.sys, "platform", "win32")
    result = table(["python"], extras=["postgres"])
    assert "env_load" not in result
    assert "Test-Path" in result["env_file"]


def test_a_frontend_next_to_a_backend_is_in_its_folder_and_comes_last():
    result = table(["python", "frontend", "desktop"])
    ids = list(result)
    assert ids.index("lint") < ids.index("frontend_folder")
    assert result["frontend_window"] == "npm run tauri dev"
    assert "frontend_start" not in result


def test_a_frontend_alone_is_in_the_project_root():
    result = table(["frontend"])
    assert result["start"] == "npm run dev"
    assert "frontend_folder" not in result
