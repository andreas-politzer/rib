"""The Postgres option for all backend languages (docs/contract.md, section 1.9)."""

from pathlib import Path

import pytest
from test_refit import make_project, manifest_of
from test_refit_add import committed_project
from test_retrofit import preview, retrofit, tools  # noqa: F401 - the fixture

from rib import draft as draft_module
from rib.backends import GO_POSTGRES, PYTHON_POSTGRES
from rib.errors import RibError

ON = {"postgres": True}
FILES = {
    "python": ["src/diff_probe/db.py", "tests/test_db.py"],
    "node": ["src/db.ts", "tests/db.test.ts"],
    "rust": ["src/db.rs", "tests/db.rs"],
    "go": ["db/db.go", "db/db_test.go"],
}


def read(project: Path, name: str) -> str:
    return (project / name).read_text("utf-8")


@pytest.mark.parametrize("language", FILES)
def test_each_backend_gets_the_database_files(tmp_path, language):
    project = make_project(tmp_path / "p", ecosystems=(language,), options=ON)

    for name in [*FILES[language], "compose.yaml"]:
        assert (project / name).is_file(), name
    compose = read(project, "compose.yaml")
    assert '"127.0.0.1:${POSTGRES_PORT:-5432}:5432"' in compose
    assert "\n  app:" not in compose  # only with a Dockerfile
    assert "DATABASE_URL=" in read(project, ".env.example")


@pytest.mark.parametrize("language", FILES)
def test_without_the_option_nothing_of_it_is_there(tmp_path, language):
    project = make_project(tmp_path / "p", ecosystems=(language,))

    for name in [*FILES[language], "compose.yaml"]:
        assert not (project / name).exists(), name
    assert "DATABASE_URL" not in read(project, ".env.example")


def test_with_a_dockerfile_the_app_is_in_compose_and_only_listens_here(tmp_path):
    project = make_project(
        tmp_path / "p",
        options={**ON, "dockerfile": True, "addons": ["api"]},
    )

    compose = read(project, "compose.yaml")
    assert "\n  app:" in compose
    assert '"127.0.0.1:${APP_PORT:-8000}:8000"' in compose
    assert "@db:5432/app" in compose


def test_a_frontend_alone_cannot_have_a_database():
    raw = {
        "project_name": "Alone",
        "ecosystems": ["frontend"],
        "template_options": ON,
    }

    with pytest.raises(RibError) as error:
        draft_module.validate_draft(raw, catalog_ids=None)

    assert error.value.details["field"] == "template_options.postgres"


@pytest.mark.parametrize("language", FILES)
def test_it_can_be_added_later(engine, root, tools, language):  # noqa: F811
    project = committed_project(root, ecosystems=(language,))

    assert "postgres" in preview(engine, project, None)["available"]["options"]
    result = retrofit(engine, project, {"options": ["postgres"]})[-1]

    assert result["ok"] is True, result
    assert (project / "compose.yaml").is_file()
    assert manifest_of(project)["options"]["template_options"]["postgres"] is True
    ran = [(Path(c[0]).stem, *c[1:]) for c in tools.commands]
    if language == "python":
        assert ("uv", "add", PYTHON_POSTGRES) in ran
    if language == "go":
        assert ("go", "get", GO_POSTGRES) in ran
    if language == "node":
        assert ("npm", "install") in ran
        assert '"pg"' in read(project, "package.json")
    if language == "rust":
        assert "tokio-postgres" in read(project, "Cargo.toml")
        assert "pub mod db;" in read(project, "src/lib.rs")


def test_a_frontend_project_is_not_offered_a_database(engine, root):
    project = committed_project(root, ecosystems=("frontend",))

    assert "postgres" not in preview(engine, project, None)["available"]["options"]
