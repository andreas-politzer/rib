"""Adding the API to a Go project (docs/contract.md, 5.18 and 5.19), with real git."""

from pathlib import Path

from test_refit_add import committed_project, git
from test_retrofit import retrofit, tools  # noqa: F401 - the fixture


def test_the_api_adds_its_folder_and_leaves_go_mod_alone(engine, root, tools):  # noqa: F811
    project = committed_project(root, ecosystems=("go",))
    mine = (project / "go.mod").read_text("utf-8") + "\nrequire example.com/x v1.0.0\n"
    (project / "go.mod").write_text(mine, "utf-8")
    git(project, "commit", "-q", "-am", "my module")

    result = retrofit(engine, project, {"addons": ["nethttp"]})[-1]

    assert result["ok"] is True, result
    assert (project / "cmd/api/main.go").is_file()
    assert (project / "go.mod").read_text("utf-8") == mine
    ran = [(Path(c[0]).stem, *c[1:]) for c in tools.commands]
    assert ("go", "vet", "./...") in ran
    # gofmt gets the files of the backend by name, not the whole folder.
    gofmt = next(c for c in ran if c[0] == "gofmt")
    assert "cmd" in gofmt and "." not in gofmt


def test_the_api_folder_is_not_ignored(engine, root, tools):  # noqa: F811
    project = committed_project(root, ecosystems=("go",))
    (project / "api").mkdir()
    (project / "api/types.go").write_text("package api\n", "utf-8")
    (project / "mein-dienst").write_text("built", "utf-8")

    status = git(project, "status", "--porcelain", "--untracked-files=all")

    assert "api/types.go" in str(status)
    assert "mein-dienst\n" not in str(status)
