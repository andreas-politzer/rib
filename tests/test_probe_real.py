"""Real runs of the add-on combinations: uv, git and the network are needed.

Off by default. Set RIB_PROBE=1 to run them; the "Probe add-ons" workflow does that on
Linux, macOS and Windows. The runs are: plain Python, each add-on alone, and all
add-ons together. That is N + 2 runs and grows with the add-ons, not with every
combination. Two more runs cover the frontend part (it needs Node and npm): the
frontend alone, and Python with the API next to the frontend. A project that does not
start or fails its own checks fails here.
"""

import io
import json
import os

import pytest

from rib import catalog
from rib.draft import ADDONS
from rib.engine import Engine
from rib.newcmd import run_new
from rib.recipes import RecipeBook
from rib.store import DraftStore

pytestmark = pytest.mark.skipif(
    os.environ.get("RIB_PROBE") != "1", reason="set RIB_PROBE=1 for real runs"
)


RUNS = [[], *([addon] for addon in ADDONS), list(ADDONS)]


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
    return next(root.iterdir()), out.getvalue()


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
