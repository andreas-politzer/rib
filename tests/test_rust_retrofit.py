"""Adding axum to a Rust project (docs/contract.md, 5.18 and 5.19), with real git."""

from pathlib import Path

from test_refit import manifest_of
from test_refit_add import committed_project, git
from test_retrofit import retrofit, tools  # noqa: F401 - the fixture

from rib import manifest as manifest_module


def rust_project(root: Path) -> Path:
    return committed_project(root, ecosystems=("rust",))


def cargo_calls(tools):  # noqa: F811
    return [
        (Path(c[0]).stem, *c[1:]) for c in tools.commands if Path(c[0]).stem == "cargo"
    ]


def test_axum_replaces_an_untouched_cargo_toml(engine, root, tools):  # noqa: F811
    project = rust_project(root)

    result = retrofit(engine, project, {"addons": ["axum"]})[-1]

    assert result["ok"] is True, result
    assert (project / "src/bin/api/main.rs").is_file()
    assert 'axum = "0.8"' in (project / "Cargo.toml").read_text("utf-8")
    calls = cargo_calls(tools)
    assert ("cargo", "fetch") in calls
    assert not [c for c in calls if c[1] == "add"]
    assert manifest_of(project)["files"]["Cargo.toml"] == manifest_module.file_digest(
        project / "Cargo.toml"
    )


def test_axum_is_added_with_cargo_to_a_changed_cargo_toml(engine, root, tools):  # noqa: F811
    project = rust_project(root)
    path = project / "Cargo.toml"
    mine = path.read_text("utf-8").replace(
        "[dependencies]", '[dependencies]\nserde = "1"'
    )
    path.write_text(mine, "utf-8")
    git(project, "commit", "-q", "-am", "serde")

    result = retrofit(engine, project, {"addons": ["axum"]})[-1]

    assert result["ok"] is True, result
    # The fake cargo writes nothing: Rib itself leaves the changed file as it is.
    assert path.read_text("utf-8") == mine
    added = [c[2:] for c in cargo_calls(tools) if c[1] == "add"]
    assert added == [
        ("axum@0.8",),
        ("serde_json@1",),
        ("tokio@1", "--features", "macros,net,rt-multi-thread,signal"),
        ("--dev", "tower@0.5", "--features", "util"),
    ]
    assert manifest_of(project)["files"]["Cargo.toml"] != manifest_module.file_digest(
        path
    )
