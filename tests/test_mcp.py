import asyncio
import json
import re

import pytest
from helpers import FakeEnv

from rib import draft as rules
from rib.engine import Engine
from rib.errors import RibError
from rib.mcp_server import CONTRACT_VERSION, MAX_DRAFT_BYTES, build_server
from rib.recipes import RecipeBook
from rib.schema import FOLDER_PATTERN, REPO_PATTERN, draft_schema
from rib.store import DraftStore

CATALOG = {"pandas": "runtime", "ipykernel": "dev"}


class Env(FakeEnv):
    def __init__(self, root):
        super().__init__(root)
        self.catalog = CATALOG
        self.preset_ids = {"data-analysis", "web-api"}

    def template_revision(self):
        return "abc1234"


@pytest.fixture
def engine(tmp_path):
    root = tmp_path / "SecretHome" / "Developer"
    root.mkdir(parents=True)
    engine = Engine(
        settings_path=tmp_path / "local.yaml",
        store=DraftStore(
            tmp_path / "drafts",
            catalog_ids=set(CATALOG),
            preset_ids={"data-analysis", "web-api"},
        ),
        env_factory=lambda settings: Env(root),
        recipes=RecipeBook(tmp_path / "recipes"),
    )
    engine.handle(
        {"v": 1, "id": "s", "type": "save_settings", "project_root": str(root)}
    )
    return engine


@pytest.fixture
def server(engine):
    return build_server(engine)


def call(server, name, **arguments):
    result = asyncio.run(server.call_tool(name, arguments))
    assert not result.is_error
    return result.structured_content


DRAFT = {
    "ecosystem": "python",
    "project_name": "Mein Tool",
    "template_options": {"ci": True},
    "github": {"create": False},
}


def test_exactly_these_tools(server):
    tools = asyncio.run(server.list_tools())
    for_the_model = [
        tool.name
        for tool in tools
        if (tool.meta or {}).get("ui", {}).get("visibility") != ["app"]
    ]
    assert sorted(for_the_model) == [
        "get_project_status",
        "get_template_options",
        "list_projects",
        "open_project_draft",
        "preview_commit",
        "preview_retrofit",
        "propose_commit",
        "propose_docker_push",
        "propose_github_repo",
        "propose_merge",
        "propose_project_check",
        "propose_pull_request",
        "propose_push",
        "propose_retrofit",
    ]


def test_template_options_follow_the_contract(server, engine, tmp_path):
    options = call(server, "get_template_options")
    assert set(options) == {
        "contract_version",
        "template_revision",
        "schema",
        "backends",
        "addons",
        "frontend_addons",
        "frontend_frameworks",
        "desktop",
        "catalog",
        "presets",
        "always_included",
        "limits",
    }
    assert options["contract_version"] == CONTRACT_VERSION
    assert {b["id"] for b in options["backends"]} >= {"python", "java", "kotlin"}
    assert options["template_revision"] == "abc1234"
    # Texts for the model are plain English, never {en, de}.
    assert [addon["id"] for addon in options["addons"]] == [
        "mcp_server",
        "api",
        "hono",
        "axum",
        "nethttp",
        "javalin",
        "ktor",
    ]
    assert all(isinstance(addon["label"], str) for addon in options["addons"])
    for entry in options["catalog"]:
        assert isinstance(entry["reason"], str) and isinstance(entry["area"], str)


def test_nothing_about_this_machine_reaches_the_model(server, tmp_path):
    text = json.dumps(call(server, "get_template_options"))
    assert "SecretHome" not in text and str(tmp_path) not in text
    assert "target_parent" not in text and "project_root" not in text


def test_schema_has_the_same_fields_and_limits_as_the_rules():
    schema = draft_schema(["pandas"], ["data-analysis"], ["3.12", "3.13"])
    props = schema["properties"]
    assert set(props) == rules.TOP_LEVEL_FIELDS - rules.APP_ONLY_FIELDS
    assert set(props["template_options"]["properties"]) == rules.TEMPLATE_FIELDS
    assert set(props["github"]["properties"]) == rules.GITHUB_FIELDS
    assert set(schema["required"]) == {
        "ecosystems",
        "project_name",
        "template_options",
        "github",
    }
    assert props["readme_intro"]["maxLength"] == rules.MAX_TEXT
    assert props["github"]["properties"]["description"]["maxLength"] == (
        rules.MAX_DESCRIPTION
    )
    assert props["catalog_packages"]["maxItems"] == rules.MAX_CATALOG_PACKAGES
    assert props["suggested_extra_packages"]["maxItems"] == rules.MAX_EXTRA_PACKAGES
    assert props["folders"]["maxItems"] == rules.MAX_FOLDERS
    assert props["github"]["properties"]["license"]["enum"][:-1] == list(rules.LICENSES)
    assert props["github"]["properties"]["visibility"]["enum"] == list(
        rules.VISIBILITIES
    )
    assert props["apps_to_open"]["oneOf"][0]["items"]["enum"] == list(rules.APPS)
    assert props["catalog_packages"]["items"]["enum"] == ["pandas"]
    assert props["template_options"]["properties"]["python_version"]["enum"] == [
        "3.12",
        "3.13",
        None,
    ]


def test_schema_defaults_match_the_normalised_draft():
    schema = draft_schema(["pandas"], ["data-analysis"], ["3.12"])
    normalised = rules.validate_draft(
        {"ecosystem": "python", "project_name": "Mein Tool"}
    )
    props = schema["properties"]
    for field in (
        "ecosystems",
        "based_on_preset",
        "readme_intro",
        "catalog_packages",
        "suggested_extra_packages",
        "folders",
        "docker_build",
        "docker_push",
        "docker_hub_user",
        "apps_to_open",
    ):
        assert props[field]["default"] == normalised[field], field
    for field, value in normalised["template_options"].items():
        assert props["template_options"]["properties"][field]["default"] == value


@pytest.mark.parametrize(
    "folder",
    ["data", "docs/notes", "a/b/c", "a/b/c/d", "Data", "../x", "/abs", "a//b", "a b"],
)
def test_folder_pattern_agrees_with_the_validator(folder):
    allowed = True
    try:
        rules.validate_draft(
            {"ecosystem": "python", "project_name": "Mein Tool", "folders": [folder]}
        )
    except RibError:
        allowed = False
    assert bool(re.fullmatch(FOLDER_PATTERN, folder)) == allowed


@pytest.mark.parametrize(
    "name", ["mein-tool", "a.b_c", "x" * 100, "x" * 101, "a b", "", ".."]
)
def test_repo_pattern_agrees_with_the_validator(name):
    allowed = True
    try:
        rules.validate_draft(
            {
                "ecosystem": "python",
                "project_name": "Mein Tool",
                "github": {"create": True, "repo_name": name},
            }
        )
    except RibError:
        allowed = False
    pattern_ok = bool(re.fullmatch(REPO_PATTERN, name)) and name not in {".", ".."}
    assert pattern_ok == allowed


def test_a_new_draft_lands_in_the_inbox(server, engine):
    result = call(server, "open_project_draft", draft=DRAFT)
    assert result["ok"] is True and result["revision"] == 1
    assert result["status"] == "open" and result["warnings"] == []
    stored = engine.store.get(result["draft_id"])
    assert stored["source"] == "chat"
    assert [d["draft_id"] for d in engine.store.list_inbox()] == [result["draft_id"]]


def test_an_extra_package_gives_a_warning(server):
    draft = {**DRAFT, "suggested_extra_packages": ["rich"]}
    result = call(server, "open_project_draft", draft=draft)
    assert result["warnings"] == [
        "Package 'rich' is not in the catalog and stays inactive."
    ]


def test_update_replaces_the_draft_and_marks_changes(server, engine):
    first = call(server, "open_project_draft", draft=DRAFT)
    newer = {**DRAFT, "readme_intro": "Hello."}
    second = call(
        server,
        "open_project_draft",
        draft=newer,
        draft_id=first["draft_id"],
        base_revision=1,
    )
    assert second["ok"] is True and second["revision"] == 2
    assert engine.store.get(first["draft_id"])["changed_fields"] == ["readme_intro"]


def test_stale_revision_returns_the_current_draft(server, engine):
    first = call(server, "open_project_draft", draft=DRAFT)
    engine.store.update_from_app(
        first["draft_id"], 1, {**DRAFT, "project_name": "Anders"}
    )
    result = call(
        server,
        "open_project_draft",
        draft=DRAFT,
        draft_id=first["draft_id"],
        base_revision=1,
    )
    assert result["ok"] is False
    error = result["error"]
    assert error["code"] == "revision_conflict"
    assert error["details"] == {"current_revision": 2}
    assert error["current_draft"]["project_name"] == "Anders"


def test_a_running_draft_is_locked(server, engine):
    first = call(server, "open_project_draft", draft=DRAFT)
    engine.store.start_run(first["draft_id"], "/tmp/x")
    result = call(
        server,
        "open_project_draft",
        draft=DRAFT,
        draft_id=first["draft_id"],
        base_revision=1,
    )
    assert result["error"]["code"] == "draft_locked"


def test_unknown_draft_id(server):
    result = call(
        server,
        "open_project_draft",
        draft=DRAFT,
        draft_id="no-such-id-1",
        base_revision=1,
    )
    assert result["error"]["code"] == "draft_not_found"


def test_invalid_drafts_name_the_field(server):
    result = call(server, "open_project_draft", draft={"ecosystem": "python"})
    assert result["ok"] is False
    assert result["error"]["code"] == "invalid_draft"
    assert result["error"]["details"]["field"] == "project_name"


def test_secrets_in_a_draft_are_refused(server, engine):
    draft = {**DRAFT, "readme_intro": "token ghp_abcdefghijklmnop123"}
    result = call(server, "open_project_draft", draft=draft)
    assert result["error"]["code"] == "invalid_text"
    assert engine.store.list_inbox() == []


def test_a_huge_draft_is_refused(server):
    draft = {**DRAFT, "readme_intro": "x" * MAX_DRAFT_BYTES}
    result = call(server, "open_project_draft", draft=draft)
    assert result["error"]["code"] == "invalid_draft"


def test_a_public_repository_without_license_is_refused(server):
    draft = {**DRAFT, "github": {"create": True, "visibility": "public"}}
    assert call(server, "open_project_draft", draft=draft)["error"]["code"] == (
        "license_required"
    )
