"""The Go backend (docs/contract.md, section 1)."""

from pathlib import Path

import pytest
from test_node_backend import draft, files_of, render

from rib.backends import expand_check
from rib.errors import RibError
from rib.manifest import schema_version_for
from rib.names import go_module


def read(root, name):
    return (root / name).read_text(encoding="utf-8")


def test_a_go_project_is_one_module_in_the_root(tmp_path):
    root = render(tmp_path, draft(("go",)))

    assert {"go.mod", "main.go", "greeting.go", "greeting_test.go"} <= files_of(root)
    assert not (root / "cmd").exists()
    assert read(root, "go.mod").startswith("module mein-dienst\n\ngo 1.25.0\n")
    assert schema_version_for(["go"]) == 2


def test_the_api_only_adds_files(tmp_path):
    plain = render(tmp_path / "a", draft(("go",)))
    api = render(tmp_path / "b", draft(("go",), addons=["nethttp"]))

    assert files_of(api) - files_of(plain) == {
        "cmd/api/app.go",
        "cmd/api/app_test.go",
        "cmd/api/main.go",
    }
    for name in ("go.mod", "main.go"):
        assert (api / name).read_bytes() == (plain / name).read_bytes()


def test_what_the_other_files_say_about_go(tmp_path):
    root = render(
        tmp_path,
        draft(
            ("go",),
            addons=["nethttp"],
            ci=True,
            dockerfile=True,
            agents_md=True,
            dependabot=True,
        ),
    )

    assert "go vet ./..." in read(root, ".github/workflows/ci.yml")
    assert "package-ecosystem: gomod" in read(root, ".github/dependabot.yml")
    assert "./cmd/api" in read(root, "Dockerfile")
    assert "go run ./cmd/api" in read(root, "README.md")
    assert "go mod tidy" in read(root, "AGENTS.md")


@pytest.mark.parametrize(
    ("ecosystems", "template"),
    [
        (["rust", "go"], {}),
        (["go"], {"precommit": True}),
        (["go"], {"addons": ["axum"]}),
        (["node"], {"addons": ["nethttp"]}),
    ],
)
def test_what_does_not_go_together(ecosystems, template):
    with pytest.raises(RibError):
        draft(ecosystems, **template)


def test_names_that_go_cannot_take_get_a_prefix():
    assert go_module("cmd") == "app-cmd"
    assert go_module("mein-dienst") == "mein-dienst"


def test_gofmt_leaves_the_frontend_alone(tmp_path):
    for name in ("cmd/api", "frontend/node_modules/x", ".git"):
        (tmp_path / name).mkdir(parents=True)
    (tmp_path / "main.go").write_text("package main\n")
    (tmp_path / "go.mod").write_text("module x\n")

    assert expand_check(["gofmt", "-d", "."], tmp_path) == [
        "gofmt",
        "-d",
        "cmd",
        "main.go",
    ]
    assert expand_check(["uv", "run", "ruff", "check", "."], Path(tmp_path))[-1] == "."
