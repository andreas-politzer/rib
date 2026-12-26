"""Running the checks of a project on request (docs/contract.md, 5.20)."""

from test_refit import call, make_project
from test_refit_add import steps


def check(engine, project):
    return engine.handle(
        {"v": 1, "id": "c1", "type": "check_project", "path": str(project)}
    )


def listing(folder):
    return sorted(
        (path.relative_to(folder).as_posix(), path.read_bytes())
        for path in folder.rglob("*")
        if path.is_file()
    )


def test_a_python_project_runs_its_three_checks_and_changes_nothing(
    engine, root, tools
):
    project = make_project(root / "alpha")
    before = listing(project)
    replies = check(engine, project)
    result = replies[-1]
    assert result["type"] == "result" and result["ok"] is True
    assert result["checks"] == [
        {"name": "pytest", "ok": True},
        {"name": "ruff", "ok": True},
        {"name": "ty", "ok": True},
    ]
    assert result["all_ok"] is True
    assert tools.ran("uv", "run", "pytest")
    assert tools.ran("uv", "run", "ruff", "check")
    assert tools.ran("uv", "run", "ty", "check")
    assert not tools.ran("git")
    assert listing(project) == before
    assert steps(replies) == [
        ("check_state", "started"),
        ("check_state", "done"),
        ("run_checks", "started"),
        ("run_checks", "done"),
    ]


def test_a_failing_check_is_a_result_not_an_error(engine, root, tools):
    project = make_project(root / "alpha")
    tools.fail[("uv", "run", "ruff")] = (1, ["E501 line too long"])
    result = check(engine, project)[-1]
    assert result["ok"] is True
    assert result["all_ok"] is False
    assert {c["name"]: c["ok"] for c in result["checks"]} == {
        "pytest": True,
        "ruff": False,
        "ty": True,
    }
    assert len(tools.ran("uv", "run", "ty")) == 1  # the others still run


def test_a_frontend_project_also_runs_its_frontend_checks(engine, root, tools):
    project = make_project(root / "alpha", ecosystems=("python", "frontend"))
    result = check(engine, project)[-1]
    assert [c["name"] for c in result["checks"]] == [
        "pytest",
        "ruff",
        "ty",
        "lint",
        "test",
        "build",
    ]


def test_a_desktop_project_also_checks_the_rust_part(engine, root, tools):
    project = make_project(root / "alpha", ecosystems=("python", "frontend", "desktop"))
    result = check(engine, project)[-1]
    assert result["checks"][-1]["name"] == "cargo"
    cargo = [c for c in tools.commands if c[1:2] == ("check",)]
    assert len(cargo) == 1 and "--target-dir" not in cargo[0]


def test_a_folder_that_is_not_a_listed_project_is_refused(engine, root):
    plain = root / "plain"
    plain.mkdir()
    reply = check(engine, plain)[-1]
    assert reply["type"] == "error"
    assert reply["code"] == "project_not_found"


def test_the_check_needs_no_git_repository(engine, root, tools):
    project = make_project(root / "alpha")  # no git init
    assert check(engine, project)[-1]["ok"] is True
    assert call(engine, "list_projects")["ok"] is True
