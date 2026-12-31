"""Real runs of the add-on combinations: uv, git and the network are needed.

Off by default. Set RIB_PROBE=1 to run them; the "Probe add-ons" workflow does that on
Linux, macOS and Windows. The runs are: plain Python, each add-on alone, and all
add-ons together. That is N + 2 runs and grows with the add-ons, not with every
combination. More runs cover the frontend part (it needs Node and npm): the
frontend alone, each frontend add-on alone, both together, and Python with the API
next to the frontend. A project that does not start or fails its own checks fails
here.
"""

import io
import json
import os
import shutil
import subprocess
import sys

import pytest

from rib import catalog, manifest
from rib.backends import NODE, PYTHON
from rib.draft import FRONTEND_ADDONS, FRONTEND_FRAMEWORKS
from rib.engine import Engine
from rib.newcmd import run_new
from rib.recipes import RecipeBook
from rib.store import DraftStore

pytestmark = pytest.mark.skipif(
    os.environ.get("RIB_PROBE") != "1", reason="set RIB_PROBE=1 for real runs"
)


RUNS = [[], *([addon] for addon in PYTHON.addons), list(PYTHON.addons)]
NODE_RUNS = {
    "plain": (["node"], []),
    "hono": (["node"], list(NODE.addons)),
    "hono+frontend": (["node", "frontend"], list(NODE.addons)),
}


def _run(tmp_path, draft):
    root = tmp_path / "Developer"
    root.mkdir()
    data = tmp_path / "data"
    data.mkdir()
    settings = data / "local.yaml"
    settings.write_text(f"project_root: {json.dumps(str(root))}\n", encoding="utf-8")
    recipes = RecipeBook(data / "recipes")
    engine = Engine(
        settings_path=settings,
        recipes=recipes,
        store=DraftStore(
            data / "drafts",
            catalog_ids=set(catalog.catalog_kinds()),
            preset_ids=recipes.ids,
        ),
    )
    path = tmp_path / "draft.json"
    path.write_text(json.dumps(draft), encoding="utf-8")
    out = io.StringIO()
    code = run_new(engine, str(path), None, assume_yes=True, out=out, ask=lambda _: "y")
    assert code == 0, out.getvalue()
    assert "Final state: COMPLETED" in out.getvalue(), out.getvalue()
    project = next(root.iterdir())
    _check_manifest(project, out.getvalue())
    return project, out.getvalue()


def _check_manifest(project, text):
    """The manifest is committed and still describes the files as they are now."""
    data = json.loads((project / ".rib" / "manifest.json").read_text(encoding="utf-8"))
    assert data["files"], text
    for name, digest in data["files"].items():
        assert manifest.file_digest(project / name) == digest, f"{name} changed\n{text}"
    tracked = subprocess.run(
        ["git", "ls-files", ".rib/manifest.json"],
        check=False,
        cwd=project,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert tracked.stdout.strip() == ".rib/manifest.json", text


@pytest.mark.parametrize("addons", RUNS, ids=lambda addons: "+".join(addons) or "plain")
def test_a_real_project_is_created_and_passes_its_checks(addons, tmp_path):
    project, text = _run(
        tmp_path,
        {
            "ecosystems": ["python"],
            "project_name": "Probe " + " ".join(addons).replace("_", " "),
            "template_options": {
                "addons": addons,
                "ci": True,
                "agents_md": True,
                "precommit": True,
            },
            "apps_to_open": [],
        },
    )
    hooks = project / ".git" / "hooks"
    assert (hooks / "pre-commit").exists(), text
    assert (hooks / "pre-push").exists(), text
    assert "Warning" not in text or "pre-commit" not in text


@pytest.mark.parametrize("run", NODE_RUNS)
def test_a_real_node_project_passes_its_checks(run, tmp_path):
    ecosystems, addons = NODE_RUNS[run]
    project, text = _run(
        tmp_path,
        {
            "ecosystems": ecosystems,
            "project_name": "Probe node " + run.replace("+", " "),
            "template_options": {"addons": addons, "ci": True, "agents_md": True},
            "apps_to_open": [],
        },
    )
    assert (project / "package-lock.json").exists(), text
    assert not (project / "pyproject.toml").exists()
    assert (project / "frontend" / "package-lock.json").exists() == (
        "frontend" in ecosystems
    )


def test_a_real_frontend_only_project_passes_its_checks(tmp_path):
    project, text = _run(
        tmp_path,
        {
            "ecosystems": ["frontend"],
            "project_name": "Probe frontend",
            "template_options": {"ci": True, "agents_md": True},
            "apps_to_open": [],
        },
    )
    assert (project / "package.json").exists(), text
    assert (project / "package-lock.json").exists(), text
    assert not (project / "pyproject.toml").exists()
    assert not (project / "src" / "probe_frontend").exists()


def _check_e2e(project, text):
    """Playwright: the tests are found everywhere; Linux also runs them in Chromium."""
    npx = shutil.which("npx")
    listing = subprocess.run(
        [npx, "playwright", "test", "--list"],
        check=False,
        cwd=project,
        capture_output=True,
        text=True,
        timeout=300,
    )
    assert listing.returncode == 0 and "app.spec.ts" in listing.stdout, (
        listing.stdout + listing.stderr + text
    )
    if sys.platform != "linux" or os.environ.get("RIB_PROBE_NO_BROWSER") == "1":
        return
    # The browser (and its system libraries on a CI machine) is a download that Rib
    # itself never makes; the probe does it the way a user would.
    install = [npx, "playwright", "install"]
    if os.environ.get("CI"):
        install.append("--with-deps")
    subprocess.run(
        [*install, "chromium"],
        cwd=project,
        check=True,
        capture_output=True,
        text=True,
        timeout=900,
    )
    run = subprocess.run(
        [shutil.which("npm"), "run", "test:e2e"],
        check=False,
        cwd=project,
        capture_output=True,
        text=True,
        timeout=600,
    )
    assert run.returncode == 0, run.stdout + run.stderr


def _supported(framework):
    return [a for a, frameworks in FRONTEND_ADDONS.items() if framework in frameworks]


FRONTEND_RUNS = [
    (framework, addons)
    for framework in FRONTEND_FRAMEWORKS
    for addons in [[a] for a in _supported(framework)] + [_supported(framework)]
]


RUST_RUNS = {
    "plain": (["rust"], []),
    "axum+frontend": (["rust", "frontend"], ["axum"]),
}


GO_RUNS = {
    "plain": (["go"], []),
    "nethttp+frontend": (["go", "frontend"], ["nethttp"]),
}


@pytest.mark.parametrize("run", GO_RUNS)
def test_a_real_go_project_passes_its_checks(run, tmp_path):
    ecosystems, addons = GO_RUNS[run]
    project, text = _run(
        tmp_path,
        {
            "ecosystems": ecosystems,
            "project_name": "Probe go " + run.replace("+", " "),
            "template_options": {"addons": addons, "ci": True, "agents_md": True},
            "apps_to_open": [],
        },
    )
    assert (project / "go.mod").exists(), text
    assert not (project / "pyproject.toml").exists()


@pytest.mark.parametrize("run", RUST_RUNS)
def test_a_real_rust_project_passes_its_checks(run, tmp_path):
    ecosystems, addons = RUST_RUNS[run]
    project, text = _run(
        tmp_path,
        {
            "ecosystems": ecosystems,
            "project_name": "Probe rust " + run.replace("+", " "),
            "template_options": {"addons": addons, "ci": True, "agents_md": True},
            "apps_to_open": [],
        },
    )
    assert (project / "Cargo.lock").exists(), text
    assert not (project / "pyproject.toml").exists()


@pytest.mark.parametrize(
    ("framework", "addons"),
    FRONTEND_RUNS,
    ids=lambda value: value if isinstance(value, str) else "+".join(value),
)
def test_a_real_frontend_project_with_addons_passes_its_checks(
    framework, addons, tmp_path
):
    project, text = _run(
        tmp_path,
        {
            "ecosystems": ["frontend"],
            "project_name": f"Probe {framework} "
            + (addons[0].replace("_", " ") if len(addons) == 1 else "all"),
            "template_options": {
                "frontend_framework": framework,
                "frontend_addons": addons,
                "ci": True,
            },
            "apps_to_open": [],
        },
    )
    assert (project / "package-lock.json").exists(), text
    package = json.loads((project / "package.json").read_text(encoding="utf-8"))
    dependencies = {**package["dependencies"], **package["devDependencies"]}
    assert ("react-router" in dependencies) == ("react_router" in addons), text
    assert ("vue-router" in dependencies) == ("vue_router" in addons), text
    assert ("tailwindcss" in dependencies) == ("tailwind" in addons), text
    assert ("@playwright/test" in dependencies) == ("playwright" in addons), text
    if "playwright" in addons:
        _check_e2e(project, text)
    assert any(name.startswith("@tanstack/") for name in dependencies) == (
        "tanstack_query" in addons
    ), text
    assert ("vue" in dependencies) == (framework == "vue"), text
    assert ("svelte" in dependencies) == (framework == "svelte"), text
    styles = [
        path.read_text(encoding="utf-8") for path in (project / "dist").rglob("*.css")
    ]
    # Tailwind only writes the classes the code uses: the build must contain one.
    assert any("bg-blue-600" in css for css in styles) == ("tailwind" in addons), text


@pytest.mark.parametrize(
    ("framework", "entry"), [("vue", "App.vue"), ("svelte", "App.svelte")]
)
def test_a_real_frontend_framework_alone_passes_its_checks(framework, entry, tmp_path):
    project, text = _run(
        tmp_path,
        {
            "ecosystems": ["frontend"],
            "project_name": f"Probe {framework} plain",
            "template_options": {"frontend_framework": framework, "ci": True},
            "apps_to_open": [],
        },
    )
    assert (project / "src" / entry).exists(), text
    assert (project / "package-lock.json").exists(), text


def test_a_real_project_with_python_and_frontend_passes_its_checks(tmp_path):
    project, text = _run(
        tmp_path,
        {
            "ecosystems": ["python", "frontend"],
            "project_name": "Probe both",
            "template_options": {"addons": ["api"], "ci": True, "agents_md": True},
            "apps_to_open": [],
        },
    )
    assert (project / "pyproject.toml").exists(), text
    assert (project / "frontend" / "package-lock.json").exists(), text
    assert "/api" in (project / "frontend" / "vite.config.ts").read_text()
    assert not (project / "package.json").exists()


JVM_RUNS = {
    "java plain": (["java"], []),
    "java javalin+frontend": (["java", "frontend"], ["javalin"]),
    "kotlin plain": (["kotlin"], []),
    "kotlin ktor+frontend": (["kotlin", "frontend"], ["ktor"]),
}


@pytest.mark.parametrize("run", JVM_RUNS)
def test_a_real_jvm_project_passes_its_checks(run, tmp_path):
    ecosystems, addons = JVM_RUNS[run]
    project, text = _run(
        tmp_path,
        {
            "ecosystems": ecosystems,
            "project_name": "Probe " + run.replace("+", " "),
            "template_options": {"addons": addons, "ci": True, "agents_md": True},
            "apps_to_open": [],
        },
    )
    assert (project / "build.gradle.kts").exists(), text
    assert not (project / "pyproject.toml").exists()


SQLITE_FILES = {
    "python": "tests/test_sqlite.py",
    "node": "tests/sqlite.test.ts",
    "rust": "tests/sqlite.rs",
    "go": "sqlite/sqlite_test.go",
    "java": "src/test/java/app/sqlite/SqliteDatabaseTest.java",
    "kotlin": "src/test/kotlin/app/sqlite/SqliteDatabaseTest.kt",
}


@pytest.mark.parametrize("language", SQLITE_FILES)
@pytest.mark.parametrize("postgres", [False, True], ids=["sqlite", "both"])
def test_a_real_project_with_sqlite_passes_its_checks(language, postgres, tmp_path):
    """The SQLite test runs for real; the Postgres test is skipped without a server."""
    project, text = _run(
        tmp_path,
        {
            "ecosystems": [language],
            "project_name": f"Probe {language} sqlite",
            "template_options": {"sqlite": True, "postgres": postgres, "ci": True},
            "apps_to_open": [],
        },
    )
    assert (project / SQLITE_FILES[language]).is_file(), text
    assert not list(project.rglob("*.sqlite")), text
