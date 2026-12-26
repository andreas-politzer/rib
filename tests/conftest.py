import shutil

import pytest
from helpers import FakeEnv, FakeTools

from rib.engine import Engine
from rib.recipes import RecipeBook
from rib.store import DraftStore


@pytest.fixture
def root(tmp_path):
    path = tmp_path / "Developer"
    path.mkdir()
    return path


@pytest.fixture
def env(root):
    return FakeEnv(root)


@pytest.fixture
def tools():
    return FakeTools()


def _no_network(url, user_agent):
    raise OSError("the tests never reach the network")


@pytest.fixture
def engine(tmp_path, root, env, tools):
    recipes = RecipeBook(tmp_path / "data" / "recipes")
    engine = Engine(
        settings_path=tmp_path / "data" / "local.yaml",
        store=DraftStore(
            tmp_path / "data" / "drafts",
            catalog_ids=set(env.catalog),
            preset_ids=recipes.ids,
        ),
        env_factory=lambda settings: env,
        tools=tools,
        recipes=recipes,
        home=tmp_path,
        update_fetcher=_no_network,
        version=lambda: "0.15.0",
        trasher=lambda folder: shutil.move(
            str(folder), str(tmp_path / "bin" / folder.name)
        ),
    )
    (tmp_path / "bin").mkdir()
    engine.handle(
        {
            "v": 1,
            "id": "setup",
            "type": "save_settings",
            "project_root": str(root),
            "default_apps": ["finder"],
        }
    )
    return engine
