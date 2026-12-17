import pytest
from helpers import FakeEnv, FakeTools

from rib.engine import Engine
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


@pytest.fixture
def engine(tmp_path, root, env, tools):
    engine = Engine(
        settings_path=tmp_path / "data" / "local.yaml",
        store=DraftStore(tmp_path / "data" / "drafts", catalog_ids=set(env.catalog)),
        env_factory=lambda settings: env,
        tools=tools,
    )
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
