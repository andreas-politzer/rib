"""The Playwright add-on of the frontend part (docs/contract.md, section 1.5)."""

import json

import pytest

from rib import catalog, draft
from rib.render import (
    DEFAULT_TEMPLATE_DIR,
    copier_answers,
    derive_names,
    render_project,
)


def render(tmp_path, framework, addons, *, agents_md=False, python=False, docker=False):
    options = {
        "frontend_framework": framework,
        "frontend_addons": addons,
        "agents_md": agents_md,
    }
    if docker:
        options["dockerfile"] = True
    validated = draft.validate_draft(
        {
            "project_name": "E2E Probe",
            "ecosystems": ["python", "frontend"] if python else ["frontend"],
            "template_options": options,
        }
    )
    root = tmp_path / "out"
    render_project(
        DEFAULT_TEMPLATE_DIR, root, copier_answers(validated, derive_names("E2E Probe"))
    )
    return root


def read(root, name):
    return (root / name).read_text(encoding="utf-8")


def test_the_addon_is_offered_for_every_framework_and_needs_no_newer_node():
    entry = next(
        e for e in catalog._data()["frontend_addons"] if e["id"] == "playwright"
    )
    assert entry["frameworks"] == list(draft.FRONTEND_FRAMEWORKS)
    assert entry["node_min"] is None
    assert "npx playwright install chromium" in entry["adds"]["en"]
    assert "not part of the generated CI" in entry["adds"]["en"]


@pytest.mark.parametrize("framework", draft.FRONTEND_FRAMEWORKS)
def test_the_addon_adds_the_package_the_config_the_test_and_the_script(
    tmp_path, framework
):
    root = render(tmp_path, framework, ["playwright"])
    package = json.loads(read(root, "package.json"))
    assert "@playwright/test" in package["devDependencies"]
    assert package["scripts"]["test:e2e"] == "playwright test"
    config = read(root, "playwright.config.ts")
    assert "--port 4173 --strictPort" in config
    assert "npm run build &&" in config
    assert "reuseExistingServer: false" in config
    assert "Clicked 1 times" in read(root, "e2e/app.spec.ts")


@pytest.mark.parametrize("framework", draft.FRONTEND_FRAMEWORKS)
def test_vitest_the_type_check_and_biome_know_about_the_e2e_folder(tmp_path, framework):
    root = render(tmp_path, framework, ["playwright"])
    assert "...configDefaults.exclude" in read(root, "vite.config.ts")
    assert '"e2e/**"' in read(root, "vite.config.ts")
    node = read(root, "tsconfig.node.json")
    assert '"playwright.config.ts", "e2e"' in node
    biome = json.loads(read(root, "biome.json"))
    assert "!.rib" in biome["files"]["includes"]
    assert "!playwright-report" in biome["files"]["includes"]
    assert "!test-results" in biome["files"]["includes"]


def test_svelte_checks_the_e2e_files_in_its_build_script(tmp_path):
    root = render(tmp_path, "svelte", ["playwright"])
    build = json.loads(read(root, "package.json"))["scripts"]["build"]
    assert "tsc -p tsconfig.node.json" in build
    plain = render(tmp_path / "plain", "svelte", [])
    assert "tsc -p" not in json.loads(read(plain, "package.json"))["scripts"]["build"]


@pytest.mark.parametrize("framework", draft.FRONTEND_FRAMEWORKS)
def test_without_the_addon_nothing_of_it_is_written(tmp_path, framework):
    root = render(tmp_path, framework, [], agents_md=True)
    assert not (root / "playwright.config.ts").exists()
    assert not (root / "e2e").exists()
    package = json.loads(read(root, "package.json"))
    assert "@playwright/test" not in package["devDependencies"]
    assert "test:e2e" not in package["scripts"]
    assert "configDefaults" not in read(root, "vite.config.ts")
    assert "e2e" not in read(root, "tsconfig.node.json")
    assert "playwright" not in read(root, "biome.json")
    assert "playwright" not in read(root, ".gitignore")
    assert "playwright" not in read(root, "README.md").lower()
    assert "playwright" not in read(root, "AGENTS.md").lower()


@pytest.mark.parametrize("framework", draft.FRONTEND_FRAMEWORKS)
def test_the_docs_name_the_browser_download_and_the_missing_ci(tmp_path, framework):
    root = render(tmp_path, framework, ["playwright"], agents_md=True)
    for name in ("README.md", "AGENTS.md"):
        text = read(root, name)
        assert "npx playwright install chromium" in text
        assert "npm run test:e2e" in text
    assert "not part of the CI" in read(root, "README.md")
    assert "does not run them" in read(root, "AGENTS.md")
    assert "playwright-report/" in read(root, ".gitignore")
    assert "test-results/" in read(root, ".gitignore")


def test_the_generated_ci_does_not_run_the_e2e_tests(tmp_path):
    validated = draft.validate_draft(
        {
            "project_name": "E2E Probe",
            "ecosystems": ["frontend"],
            "template_options": {
                "frontend_addons": ["playwright"],
                "ci": True,
            },
        }
    )
    root = tmp_path / "ci"
    render_project(
        DEFAULT_TEMPLATE_DIR, root, copier_answers(validated, derive_names("E2E Probe"))
    )
    ci = read(root, ".github/workflows/ci.yml")
    assert "playwright" not in ci.lower() and "test:e2e" not in ci


def test_with_python_the_files_go_into_the_frontend_folder(tmp_path):
    root = render(tmp_path, "vue", ["playwright"], python=True)
    assert (root / "frontend" / "playwright.config.ts").is_file()
    assert (root / "frontend" / "e2e" / "app.spec.ts").is_file()
    assert not (root / "e2e").exists()
    assert "playwright-report/" in read(root, ".gitignore")


def test_the_docker_context_leaves_the_e2e_files_out(tmp_path):
    root = render(tmp_path, "react", ["playwright"], docker=True)
    ignore = read(root, ".dockerignore")
    for name in ("e2e", "playwright.config.ts", "playwright-report", "test-results"):
        assert name in ignore.splitlines()
    plain = render(tmp_path / "plain", "react", [], docker=True)
    assert "e2e" not in read(plain, ".dockerignore")
