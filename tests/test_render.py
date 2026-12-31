import tomllib
from pathlib import Path

import pytest

from rib.draft import validate_draft
from rib.errors import RibError
from rib.names import derive_names
from rib.render import (
    DEFAULT_TEMPLATE_DIR,
    STAGING_PREFIX,
    copier_answers,
    create_project_dir,
    preview_tree,
)


def make_draft(**overrides):
    raw = {"ecosystem": "python", "project_name": "Mein Tool"}
    raw.update(overrides)
    return validate_draft(raw)


def render(tmp_path, draft, *, holder="Max Muster"):
    names = derive_names(draft["project_name"])
    answers = copier_answers(draft, names, copyright_holder=holder, year=2026)
    target = tmp_path / "Developer" / names.folder
    create_project_dir(DEFAULT_TEMPLATE_DIR, target, answers, draft["folders"])
    return target


def files_in(root: Path) -> set[str]:
    return {p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()}


def test_template_is_inert():
    text = (DEFAULT_TEMPLATE_DIR / "copier.yml").read_text()
    for forbidden in ("_tasks", "_migrations", "_jinja_extensions"):
        assert forbidden not in text


def test_answers_follow_the_draft():
    draft = make_draft(
        readme_intro="Reads CSV.",
        template_options={"python_version": "3.13", "ci": True},
        github={"create": True, "visibility": "public", "license": "MIT"},
    )
    answers = copier_answers(draft, derive_names("Mein Tool"))
    assert answers["slug"] == "mein-tool"
    assert answers["package"] == "mein_tool"
    assert answers["python_version"] == "3.13"
    assert answers["ci"] is True
    assert answers["dockerfile"] is False
    assert answers["license"] == "MIT"
    assert answers["readme_intro"] == "Reads CSV."


def test_default_python_version_and_no_license():
    answers = copier_answers(make_draft(), derive_names("Mein Tool"))
    assert answers["python_version"] == "3.12"
    assert answers["license"] == "none"


def test_minimal_project(tmp_path):
    target = render(tmp_path, make_draft())
    assert files_in(target) == {
        ".env.example",
        ".gitignore",
        ".python-version",
        "README.md",
        "pyproject.toml",
        "src/mein_tool/__init__.py",
        "src/mein_tool/__main__.py",
        "tests/test_smoke.py",
    }
    project = tomllib.loads((target / "pyproject.toml").read_text())
    assert project["project"]["name"] == "mein-tool"
    assert project["project"]["requires-python"] == ">=3.12"
    assert project["project"]["scripts"] == {"mein-tool": "mein_tool:main"}
    assert "license" not in project["project"]
    assert (target / ".python-version").read_text() == "3.12\n"


def test_all_options(tmp_path):
    draft = make_draft(
        template_options={"ci": True, "dockerfile": True, "agents_md": True},
        folders=["data", "docs/notes"],
        github={"create": True, "visibility": "public", "license": "MIT"},
    )
    target = render(tmp_path, draft)
    assert {
        ".github/workflows/ci.yml",
        "Dockerfile",
        ".dockerignore",
        "AGENTS.md",
        "LICENSE",
        "data/.gitkeep",
        "docs/notes/.gitkeep",
    } <= files_in(target)
    assert "Copyright (c) 2026 Max Muster" in (target / "LICENSE").read_text()
    docker = (target / "Dockerfile").read_text()
    assert "USER app" in docker
    assert 'CMD ["mein-tool"]' in docker
    assert "uv run ty check" in (target / ".github/workflows/ci.yml").read_text()


def test_other_licenses_are_left_to_the_engine(tmp_path):
    target = render(
        tmp_path,
        make_draft(
            github={"create": True, "visibility": "public", "license": "GPL-3.0"}
        ),
    )
    assert "LICENSE" not in files_in(target)
    project = tomllib.loads((target / "pyproject.toml").read_text())
    assert project["project"]["license"] == "GPL-3.0-only"


def test_the_short_description_feeds_the_readme_not_pyproject(tmp_path):
    draft = make_draft(github={"create": True, "description": "Prüfstand für Größe"})
    target = render(tmp_path, draft)
    project = tomllib.loads((target / "pyproject.toml").read_text(encoding="utf-8"))
    assert "description" not in project["project"]
    assert "Prüfstand für Größe" in (target / "README.md").read_text(encoding="utf-8")


def test_the_short_description_is_kept_without_a_github_repository(tmp_path):
    draft = make_draft(github={"create": False, "description": "Käse und Bier"})
    assert draft["github"] == {"create": False, "description": "Käse und Bier"}
    target = render(tmp_path, draft)
    assert "Käse und Bier" in (target / "README.md").read_text(encoding="utf-8")


def test_existing_target_is_never_touched(tmp_path):
    draft = make_draft()
    names = derive_names("Mein Tool")
    target = tmp_path / names.folder
    target.mkdir()
    (target / "mine.txt").write_text("keep")
    answers = copier_answers(draft, names)
    with pytest.raises(RibError) as info:
        create_project_dir(DEFAULT_TEMPLATE_DIR, target, answers, [])
    assert info.value.code == "target_exists"
    assert [p.name for p in target.iterdir()] == ["mine.txt"]


def test_no_staging_folder_is_left_behind(tmp_path):
    target = render(tmp_path, make_draft())
    assert [p.name for p in target.parent.iterdir()] == [target.name]


def test_failure_leaves_nothing_behind(tmp_path):
    names = derive_names("Mein Tool")
    target = tmp_path / names.folder
    with pytest.raises(RibError) as info:
        create_project_dir(tmp_path / "no-such-template", target, {}, [])
    assert info.value.code == "step_failed"
    assert info.value.details["step"] == "create_project"
    assert not target.exists()
    assert not [p for p in tmp_path.iterdir() if p.name.startswith(STAGING_PREFIX)]


def test_preview_tree_matches_what_is_created(tmp_path):
    draft = make_draft(
        template_options={"ci": True},
        folders=["data"],
        github={"create": True, "visibility": "public", "license": "Apache-2.0"},
    )
    names = derive_names("Mein Tool")
    tree = preview_tree(DEFAULT_TEMPLATE_DIR, draft, names)
    assert tree["name"] == "mein-tool"

    def collect(node, prefix=""):
        out = set()
        for child in node["children"]:
            path = f"{prefix}{child['name']}"
            if child["type"] == "dir":
                out |= collect(child, path + "/")
            else:
                out.add(path)
        return out

    created = files_in(render(tmp_path, draft))
    # The engine writes the LICENSE text for licenses the template does not carry.
    assert collect(tree) == created | {"LICENSE"}
    assert tree["children"][0]["type"] == "dir"  # Folders come first.


def test_an_mcp_server_project_has_a_server_a_start_test_and_the_how_to(tmp_path):
    draft = make_draft(
        template_options={
            "addons": ["mcp_server"],
            "agents_md": True,
            "dockerfile": True,
        }
    )
    target = render(tmp_path, draft)
    assert {
        "src/mein_tool/server.py",
        "src/mein_tool/__main__.py",
        "tests/test_smoke.py",
    } <= files_in(target)
    assert (
        "from .server import main" in (target / "src/mein_tool/__init__.py").read_text()
    )
    server = (target / "src/mein_tool/server.py").read_text()
    assert "MCPServer" in server and "def ping" in server
    assert "list_tools" in (target / "tests/test_smoke.py").read_text()
    readme = (target / "README.md").read_text()
    assert "claude mcp add mein-tool" in readme and "run mein-tool-mcp" in readme
    assert "/path/to/mein-tool" in readme and str(tmp_path) not in readme
    assert "uv run mein-tool\n" not in readme
    assert (
        'mein-tool-mcp = "mein_tool.server:main"'
        in (target / "pyproject.toml").read_text()
    )
    assert (
        "never print to standard output" in (target / "AGENTS.md").read_text().lower()
    )
    assert 'CMD ["mein-tool"]' in (target / "Dockerfile").read_text()


def test_a_plain_app_has_none_of_the_addon_files(tmp_path):
    target = render(tmp_path, make_draft(template_options={"agents_md": True}))
    names = files_in(target)
    assert "src/mein_tool/server.py" not in names
    assert "src/mein_tool/api.py" not in names
    assert "claude mcp add" not in (target / "README.md").read_text()
    assert "standard output" not in (target / "AGENTS.md").read_text()
    assert "-mcp" not in (target / "pyproject.toml").read_text()
    assert "uv run mein-tool\n" in (target / "README.md").read_text()


def test_an_api_project_has_a_health_route_a_test_and_a_container_that_listens(
    tmp_path,
):
    target = render(
        tmp_path, make_draft(template_options={"addons": ["api"], "dockerfile": True})
    )
    api = (target / "src/mein_tool/api.py").read_text()
    assert '"/health"' in api and "uvicorn.run" in api
    assert "TestClient" in (target / "tests/test_smoke.py").read_text()
    readme = (target / "README.md").read_text()
    assert "http://127.0.0.1:8000/docs" in readme and "uv run mein-tool-api" in readme
    docker = (target / "Dockerfile").read_text()
    assert "ENV HOST=0.0.0.0" in docker and "EXPOSE 8000" in docker
    assert 'CMD ["mein-tool-api"]' in docker
    assert "claude mcp add" not in readme


def test_both_addons_live_side_by_side_and_the_plain_command_lists_them(tmp_path):
    target = render(
        tmp_path,
        make_draft(
            template_options={"addons": ["mcp_server", "api"], "dockerfile": True}
        ),
    )
    names = files_in(target)
    assert {"src/mein_tool/server.py", "src/mein_tool/api.py"} <= names
    init = (target / "src/mein_tool/__init__.py").read_text()
    assert (
        "mein-tool-mcp" in init and "mein-tool-api" in init and "SystemExit(2)" in init
    )
    scripts = (target / "pyproject.toml").read_text()
    assert 'mein-tool-mcp = "mein_tool.server:main"' in scripts
    assert 'mein-tool-api = "mein_tool.api:main"' in scripts
    tests = (target / "tests/test_smoke.py").read_text()
    assert "list_tools" in tests and "TestClient" in tests
    assert '"mein_tool.server"' in tests
    readme = (target / "README.md").read_text()
    assert "claude mcp add" in readme and "Run the API" in readme
    assert "more than one program" in readme
    docker = (target / "Dockerfile").read_text()
    assert 'CMD ["mein-tool-api"]' in docker and "EXPOSE 8000" in docker


def test_the_old_kind_still_renders_the_matching_addon(tmp_path):
    target = render(tmp_path, make_draft(template_options={"kind": "api"}))
    assert "src/mein_tool/api.py" in files_in(target)


def test_the_other_addons_leave_no_trace_in_a_plain_app(tmp_path):
    target = render(tmp_path, make_draft(template_options={"dockerfile": True}))
    names = files_in(target)
    assert not {n for n in names if n.startswith(("data/", "notebooks/"))}
    assert "src/mein_tool/api.py" not in names
    assert "HOST" not in (target / "Dockerfile").read_text()


def test_pre_commit_option_adds_the_config_and_mentions_it(tmp_path):
    target = render(
        tmp_path, make_draft(template_options={"agents_md": True, "precommit": True})
    )
    config = (target / ".pre-commit-config.yaml").read_text()
    assert "uv run ruff check" in config and "stages: [pre-push]" in config
    assert "pre-commit install" in (target / "README.md").read_text()
    assert "Hooks:" in (target / "AGENTS.md").read_text()


def test_no_pre_commit_files_by_default(tmp_path):
    target = render(tmp_path, make_draft(template_options={"agents_md": True}))
    assert ".pre-commit-config.yaml" not in files_in(target)
    assert "pre-commit" not in (target / "README.md").read_text()
    assert "Hooks:" not in (target / "AGENTS.md").read_text()


def test_the_dependabot_option_writes_one_valid_file_for_the_parts(tmp_path):
    import yaml

    target = render(
        tmp_path, make_draft(template_options={"dependabot": True, "ci": True})
    )
    config = yaml.safe_load((target / ".github" / "dependabot.yml").read_text())
    assert config["version"] == 2
    assert [u["package-ecosystem"] for u in config["updates"]] == [
        "github-actions",
        "uv",
    ]
    assert all(u["schedule"] == {"interval": "weekly"} for u in config["updates"])


def test_no_dependabot_file_by_default(tmp_path):
    target = render(tmp_path, make_draft(template_options={"ci": True}))
    assert ".github/dependabot.yml" not in files_in(target)


FRONTEND_FILES = {
    "biome.json",
    "index.html",
    "package.json",
    "vite.config.ts",
    "tsconfig.json",
    "tsconfig.app.json",
    "tsconfig.node.json",
    "src/App.tsx",
    "src/App.test.tsx",
    "src/index.css",
    "src/main.tsx",
}


def test_a_frontend_only_project_has_no_python_files(tmp_path):
    target = render(
        tmp_path,
        make_draft(
            ecosystems=["frontend"], template_options={"ci": True, "agents_md": True}
        ),
    )
    files = files_in(target)
    assert FRONTEND_FILES <= files
    assert {".github/workflows/ci.yml", "AGENTS.md", "README.md", ".gitignore"} <= files
    assert not {"pyproject.toml", ".python-version"} & files
    assert not any(name.startswith(("src/mein_tool", "tests/")) for name in files)
    assert "node_modules/" in (target / ".gitignore").read_text()
    package = (target / "package.json").read_text()
    assert '"name": "mein-tool"' in package
    assert '"node": ">=22.22.2"' in package
    ci = (target / ".github/workflows/ci.yml").read_text()
    assert "working-directory: ." in ci and "uv sync" not in ci
    assert "package-lock.json" in ci
    readme = (target / "README.md").read_text()
    assert "npm install" in readme and "uv sync" not in readme
    assert "cd frontend" not in readme


def test_next_to_python_the_frontend_lives_in_its_own_folder(tmp_path):
    target = render(
        tmp_path,
        make_draft(
            ecosystems=["python", "frontend"],
            template_options={"addons": ["api"], "ci": True, "agents_md": True},
        ),
    )
    files = files_in(target)
    assert {f"frontend/{name}" for name in FRONTEND_FILES} <= files
    assert {"pyproject.toml", "src/mein_tool/api.py", "tests/test_smoke.py"} <= files
    assert "package.json" not in files
    config = (target / "frontend/vite.config.ts").read_text()
    assert '"/api"' in config and "127.0.0.1:8000" in config
    ci = (target / ".github/workflows/ci.yml").read_text()
    assert "working-directory: frontend" in ci
    assert "cache-dependency-path: frontend/package-lock.json" in ci
    assert "uv run pytest" in ci
    assert "cd frontend" in (target / "README.md").read_text()


def test_the_proxy_needs_the_api_and_the_frontend_together(tmp_path):
    without_api = render(tmp_path, make_draft(ecosystems=["python", "frontend"]))
    assert "proxy" not in (without_api / "frontend/vite.config.ts").read_text()


def test_the_frontend_template_is_part_of_the_revision(tmp_path):
    from rib.system import template_revision

    before = template_revision(DEFAULT_TEMPLATE_DIR)
    copy = tmp_path / "template"
    import shutil

    shutil.copytree(DEFAULT_TEMPLATE_DIR, copy)
    shutil.copytree(
        DEFAULT_TEMPLATE_DIR.with_name("template_frontend"),
        tmp_path / "template_frontend",
    )
    shutil.copytree(
        DEFAULT_TEMPLATE_DIR.with_name("template_backend"),
        tmp_path / "template_backend",
    )
    assert template_revision(copy) == before
    (
        tmp_path / "template_frontend" / "react" / "project" / "src" / "index.css.jinja"
    ).write_text("x")
    assert template_revision(copy) != before
