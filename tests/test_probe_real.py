"""Real runs of every kind of project: uv, git and the network are needed.

Off by default. Set RIB_PROBE=1 to run them; the "Probe kinds" workflow does that on
Linux, macOS and Windows. A kind that does not start or fails its own checks fails here.
"""

import io
import json
import os

import pytest

from rib import catalog
from rib.draft import KINDS
from rib.engine import Engine
from rib.newcmd import run_new
from rib.recipes import RecipeBook
from rib.store import DraftStore

pytestmark = pytest.mark.skipif(
    os.environ.get("RIB_PROBE") != "1", reason="set RIB_PROBE=1 for real runs"
)


@pytest.mark.parametrize("kind", KINDS)
def test_a_real_project_of_every_kind_is_created_and_passes_its_checks(kind, tmp_path):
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
    draft = tmp_path / "draft.json"
    draft.write_text(
        json.dumps(
            {
                "ecosystem": "python",
                "project_name": f"Probe {kind}",
                "template_options": {"kind": kind, "ci": True, "agents_md": True},
                "apps_to_open": [],
            }
        ),
        encoding="utf-8",
    )
    out = io.StringIO()
    code = run_new(
        engine, str(draft), None, assume_yes=True, out=out, ask=lambda _: "y"
    )
    assert code == 0, out.getvalue()
    assert "Final state: COMPLETED" in out.getvalue(), out.getvalue()
