"""The SQLite option: its own names, on its own or next to Postgres."""

import pytest
from test_refit import make_project, manifest_of
from test_refit_add import committed_project
from test_retrofit import preview, retrofit, tools  # noqa: F401 - the fixture

from rib import draft as draft_module
from rib.errors import RibError

FILES = {
    "python": "src/alpha/sqlite.py",
    "node": "src/sqlite.ts",
    "rust": "src/sqlite.rs",
    "go": "sqlite/sqlite.go",
    "java": "src/main/java/app/sqlite/SqliteDatabase.java",
    "kotlin": "src/main/kotlin/app/sqlite/SqliteDatabase.kt",
}


def _project(tmp_path, language, options):
    return make_project(
        tmp_path / "p", name="alpha", ecosystems=(language,), options=options
    )


@pytest.mark.parametrize("language", FILES)
def test_sqlite_alone_has_its_own_names_and_no_server(tmp_path, language):
    project = _project(tmp_path, language, {"sqlite": True})

    assert (project / FILES[language]).is_file()
    assert not (project / "compose.yaml").exists()
    example = (project / ".env.example").read_text(encoding="utf-8")
    assert "SQLITE_PATH=data/app.sqlite" in example
    assert "DATABASE_URL" not in example
    assert "*.sqlite\n" in (project / ".gitignore").read_text(encoding="utf-8")
    readme = (project / "README.md").read_text(encoding="utf-8")
    assert "## SQLite database" in readme and "Postgres" not in readme


@pytest.mark.parametrize("language", FILES)
def test_both_databases_live_next_to_each_other(tmp_path, language):
    project = _project(tmp_path, language, {"sqlite": True, "postgres": True})

    assert (project / FILES[language]).is_file()
    assert (project / "compose.yaml").is_file()
    example = (project / ".env.example").read_text(encoding="utf-8")
    assert "SQLITE_PATH=" in example and "DATABASE_URL=" in example
    readme = (project / "README.md").read_text(encoding="utf-8")
    assert "and Postgres for data that several programs" in readme


@pytest.mark.parametrize("language", FILES)
def test_the_docker_build_leaves_the_database_file_out(tmp_path, language):
    project = _project(tmp_path, language, {"sqlite": True, "dockerfile": True})

    ignored = (project / ".dockerignore").read_text(encoding="utf-8")
    assert "**/*.sqlite\n" in ignored


def test_sqlite_needs_a_backend():
    with pytest.raises(RibError) as error:
        draft_module.validate_draft(
            {
                "project_name": "alpha",
                "ecosystems": ["frontend"],
                "template_options": {"sqlite": True},
            }
        )
    assert error.value.details["reason_key"] == "draft.option_needs_backend"


@pytest.mark.parametrize("language", FILES)
def test_sqlite_can_be_added_later_next_to_postgres(
    engine,
    root,
    tools,  # noqa: F811
    language,
):
    project = committed_project(
        root, ecosystems=(language,), options={"postgres": True}
    )

    seen = preview(engine, project, {"options": ["sqlite"]})

    assert seen["blocked"] is None, seen
    added = FILES[language].replace("alpha", "diff_probe")
    assert added in seen["would_add"]
    assert retrofit(engine, project, {"options": ["sqlite"]})[-1]["ok"] is True
    assert (project / added).is_file()
    assert (project / "compose.yaml").is_file()
    assert manifest_of(project)["options"]["template_options"]["sqlite"] is True
