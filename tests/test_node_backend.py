"""The Node/TypeScript backend (docs/contract.md, sections 1.3 to 1.5): the draft
rules, the rendered files, the steps and adding to a project."""

import json

import pytest

from rib.draft import validate_draft
from rib.errors import RibError
from rib.manifest import schema_version_for
from rib.names import derive_names
from rib.render import (
    DEFAULT_TEMPLATE_DIR,
    copier_answers,
    frontend_dir_of,
    render_project,
)
from rib.retrofit import _with_package_entries
from rib.runner import docker_images, planned_steps


def draft(ecosystems=("node",), **template):
    return validate_draft(
        {
            "project_name": "Mein Dienst",
            "ecosystems": list(ecosystems),
            "template_options": template,
        }
    )


def render(tmp_path, checked):
    answers = copier_answers(
        checked,
        derive_names(checked["project_name"]),
        uv_build_range=None,
        copyright_holder="",
        year=2026,
    )
    root = tmp_path / "project"
    render_project(DEFAULT_TEMPLATE_DIR, root, answers)
    return root


def files_of(root):
    return {p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file()}


ALL = {"ci": True, "dockerfile": True, "agents_md": True, "dependabot": True}


@pytest.mark.parametrize(
    ("ecosystems", "template", "key"),
    [
        (["python", "node"], {}, "draft.one_backend"),
        (["node"], {"precommit": True}, "draft.option_needs_python"),
        (["node"], {"addons": ["api"]}, "draft.option_needs_python"),
        (["python"], {"addons": ["hono"]}, "draft.option_needs_node"),
        (["frontend"], {"addons": ["hono"]}, "draft.option_needs_node"),
    ],
)
def test_what_does_not_go_together(ecosystems, template, key):
    with pytest.raises(RibError) as error:
        draft(ecosystems, **template)
    assert error.value.details["reason_key"] == key


def test_a_node_project_is_one_project_in_the_root(tmp_path):
    root = render(tmp_path, draft(**ALL))
    files = files_of(root)

    assert {"package.json", "tsconfig.json", "biome.json", "src/main.ts"} <= files
    assert {"Dockerfile", ".dockerignore", ".env.example", "AGENTS.md"} <= files
    assert not {"pyproject.toml", ".python-version", "src/app.ts"} & files
    package = json.loads((root / "package.json").read_text())
    assert package["engines"]["node"] == "^22.18.0 || ^24.12.0 || >=26"
    assert "dependencies" not in package and "api" not in package["scripts"]
    assert "node_modules/" in (root / ".gitignore").read_text()
    ci = (root / ".github/workflows/ci.yml").read_text()
    assert "  backend:\n" in ci and "setup-uv" not in ci
    docker = (root / "Dockerfile").read_text()
    assert 'CMD ["node", "src/main.ts"]' in docker and "EXPOSE" not in docker
    readme = (root / "README.md").read_text()
    assert "npm run typecheck" in readme and "uv " not in readme
    assert "uv " not in (root / "AGENTS.md").read_text()


def test_hono_adds_the_app_its_test_and_the_packages(tmp_path):
    root = render(tmp_path, draft(addons=["hono"], **ALL))

    assert {"src/app.ts", "src/server.ts", "tests/app.test.ts"} <= files_of(root)
    package = json.loads((root / "package.json").read_text())
    assert set(package["dependencies"]) == {"hono", "@hono/node-server"}
    assert package["scripts"]["api"] == "node src/server.ts"
    docker = (root / "Dockerfile").read_text()
    assert "EXPOSE 8000" in docker and 'CMD ["node", "src/server.ts"]' in docker


def test_with_a_frontend_the_frontend_has_its_own_folder(tmp_path):
    checked = draft(("node", "frontend"), addons=["hono"], **ALL)
    root = render(tmp_path, checked)
    files = files_of(root)

    assert frontend_dir_of(checked["ecosystems"]) == "frontend"
    assert {"package.json", "frontend/package.json", "frontend/Dockerfile"} <= files
    assert "!!frontend" in (root / "biome.json").read_text()
    proxy = (root / "frontend/vite.config.ts").read_text()
    assert "/api" in proxy and "npm run api" in proxy and "uv " not in proxy
    assert [folder for _, folder, _ in docker_images(checked, derive_names("X y"))] == [
        ".",
        "frontend",
    ]


def test_a_python_project_keeps_the_old_proxy_text(tmp_path):
    root = render(tmp_path, draft(("python", "frontend"), addons=["api"]))
    assert "uv run <name>-api" in (root / "frontend/vite.config.ts").read_text()


def test_the_steps_and_the_manifest_version():
    checked = draft()
    checked.setdefault("docker_push", [])
    checked["github"] = {"create": False, "push": False}
    steps = planned_steps(checked, [])

    assert {"install_packages", "verify_project"} <= set(steps)
    assert "install_frontend" not in steps
    assert schema_version_for(["node"]) == 2
    assert schema_version_for(["python", "frontend"]) == 1
    assert schema_version_for(["frontend"]) == 1


def package_text(**sections):
    return json.dumps({"name": "x", **sections}, indent=2) + "\n"


def test_adding_to_package_json_keeps_what_the_user_added():
    old = package_text(scripts={"start": "node a.ts"})
    new = package_text(
        scripts={"start": "node a.ts", "api": "node b.ts"}, dependencies={"hono": "^5"}
    )
    mine = package_text(
        scripts={"start": "node a.ts", "seed": "node s.ts"}, dependencies={"zod": "^4"}
    )

    merged = json.loads(_with_package_entries(mine, old, new))

    assert merged["scripts"] == {
        "start": "node a.ts",
        "seed": "node s.ts",
        "api": "node b.ts",
    }
    assert list(merged["dependencies"]) == ["hono", "zod"]


@pytest.mark.parametrize(
    "mine",
    [
        "not json",
        "[]",
        package_text(scripts={"api": "something else"}),
        package_text(scripts="text"),
    ],
)
def test_adding_to_package_json_stops_where_it_could_overwrite(mine):
    old = package_text(scripts={})
    new = package_text(scripts={"api": "node b.ts"})
    assert _with_package_entries(mine, old, new) is None
