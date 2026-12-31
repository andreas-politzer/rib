import io
import json
from collections import Counter

import pytest

from rib.cli import main
from rib.engine import MAX_LINE_BYTES, Engine, serve
from rib.recipes import RecipeBook
from rib.store import DraftStore


class FakeEnv:
    os_name = "macos"

    def __init__(self, root):
        self.project_root = root
        self.default_apps = ["finder"]
        self.catalog = {"pandas": "runtime"}
        self.preset_ids = {"data-analysis"}

    def template_revision(self):
        return "rev-1"

    def preset_revision(self, preset_id):
        return "rev-1"

    def git_identity_ok(self):
        return True

    def gh_authenticated(self):
        return True

    def peer_frameworks(self, requirement):
        return getattr(self, "peers", {}).get(requirement, ())

    def missing_package(self, language, requirements):
        return None

    def unresolvable_requirements(self, requirements, python_version):
        return None

    scopes = None
    existing_repos = ()
    logins = None

    def gh_token_scopes(self):
        return self.scopes

    def github_repo_exists(self, name):
        return name in self.existing_repos

    def docker_logins(self):
        return self.logins

    def docker_running(self):
        return True

    node = "v22.24.0"
    npm = "10.9.2"

    def node_version(self):
        return self.node

    def npm_version(self):
        return self.npm

    cargo = "cargo 1.92.0 (abc 2026-01-01)"
    rustc = "rustc 1.92.0 (abc 2026-01-01)"
    desktop_missing = ()

    def cargo_version(self):
        return self.cargo

    def rustc_version(self):
        return self.rustc

    def desktop_system_missing(self):
        return None if self.desktop_missing is None else list(self.desktop_missing)

    terminal_id = "warp"
    editor_id = "codium"

    def resolve(self, app):
        ids = {"warp": self.terminal_id, "editor": self.editor_id}
        return ids.get(app) if self.app_available(app) else None

    def app_available(self, app):
        return True

    def preview_tree(self, draft, names):
        return None


@pytest.fixture
def root(tmp_path):
    path = tmp_path / "Developer"
    path.mkdir()
    return path


@pytest.fixture
def engine(tmp_path, root):
    engine = Engine(
        settings_path=tmp_path / "data" / "local.yaml",
        store=DraftStore(
            tmp_path / "data" / "drafts",
            catalog_ids={"pandas"},
            preset_ids={"data-analysis"},
        ),
        env_factory=lambda settings: FakeEnv(root),
        recipes=RecipeBook(tmp_path / "data" / "recipes"),
    )
    engine.handle(
        {"v": 1, "id": "setup", "type": "save_settings", "project_root": str(root)}
    )
    return engine


def call(engine, message_type, **fields):
    replies = engine.handle({"v": 1, "id": "r1", "type": message_type, **fields})
    assert len(replies) == 1
    return replies[0]


def test_result_envelope_echoes_the_id(engine):
    reply = call(engine, "derive_names", project_name="Mein Tool")
    assert reply == {
        "v": 1,
        "id": "r1",
        "type": "result",
        "ok": True,
        "project_name": "Mein Tool",
        "folder_name": "mein-tool",
        "package_name": "mein_tool",
        "repo_name": "mein-tool",
    }


def test_numeric_ids_work(engine):
    reply = engine.handle({"v": 1, "id": 7, "type": "get_settings"})[0]
    assert reply["id"] == 7 and reply["ok"] is True


def test_derive_names_errors_are_error_messages(engine):
    reply = call(engine, "derive_names", project_name="x")
    assert (
        reply["type"] == "error"
        and reply["code"] == "invalid_name"
        and reply["id"] == "r1"
    )
    assert call(engine, "derive_names", project_name="test")["code"] == "reserved_name"


@pytest.mark.parametrize(
    "message",
    [
        {"id": "a", "type": "get_settings"},
        {"v": 2, "id": "a", "type": "get_settings"},
        {"v": 1, "type": "get_settings"},
        {"v": 1, "id": None, "type": "get_settings"},
        {"v": 1, "id": True, "type": "get_settings"},
        {"v": 1, "id": "a"},
        {"v": 1, "id": "a", "type": 5},
        {"v": 1, "id": "a", "type": "drop_everything"},
        ["not", "an", "object"],
    ],
)
def test_malformed_requests(engine, message):
    reply = engine.handle(message)[0]
    assert reply["type"] == "error" and reply["code"] == "invalid_request"


def test_bad_json_line(engine):
    reply = engine.handle_line("{nope")[0]
    assert reply["code"] == "invalid_request" and reply["id"] is None


def test_missing_or_wrong_fields(engine):
    assert call(engine, "derive_names")["code"] == "invalid_request"
    assert call(engine, "derive_names", project_name=5)["code"] == "invalid_request"
    assert call(engine, "get_draft")["code"] == "invalid_request"
    assert (
        call(engine, "update_draft", draft_id="abcdefgh1", base_revision="1", draft={})[
            "code"
        ]
        == "invalid_request"
    )


def test_settings_round_trip(engine):
    assert call(engine, "get_settings")["language"] == "en"
    saved = call(engine, "save_settings", language="de")
    assert saved["ok"] is True and saved["language"] == "de"
    assert call(engine, "get_settings")["language"] == "de"
    assert call(engine, "save_settings", language="fr")["code"] == "invalid_settings"
    assert call(engine, "save_settings", surprise=1)["code"] == "invalid_settings"


def test_check_target(engine, root):
    free = call(engine, "check_target", target_dir=str(root / "neu"))
    assert free["status"] == "free"
    (root / "da").mkdir()
    assert (
        call(engine, "check_target", target_dir=str(root / "da"))["status"] == "exists"
    )
    assert call(engine, "check_target", target_dir="/")["status"] == "outside_root"


def test_draft_flow_through_the_app_messages(engine):
    created = engine.store.open_draft({"project_name": "Mein Tool"})
    draft_id = created["draft_id"]
    inbox = call(engine, "list_inbox")
    assert [entry["draft_id"] for entry in inbox["drafts"]] == [draft_id]
    got = call(engine, "get_draft", draft_id=draft_id)
    assert got["revision"] == 1 and got["draft"]["project_name"] == "Mein Tool"
    updated = call(
        engine,
        "update_draft",
        draft_id=draft_id,
        base_revision=1,
        draft={"project_name": "Mein Tool 2"},
    )
    assert updated["revision"] == 2 and updated["status"] == "open"
    stale = call(
        engine,
        "update_draft",
        draft_id=draft_id,
        base_revision=1,
        draft={"project_name": "Mein Tool 3"},
    )
    assert stale["code"] == "revision_conflict"
    assert stale["current_draft"]["project_name"] == "Mein Tool 2"
    assert stale["details"] == {"current_revision": 2}
    assert call(engine, "discard_draft", draft_id=draft_id)["status"] == "discarded"
    assert call(engine, "list_inbox")["drafts"] == []


def test_check_draft(engine, root):
    reply = call(
        engine,
        "check_draft",
        draft={"project_name": "Mein Tool"},
        target_dir=str(root / "mein-tool"),
    )
    assert reply["ok"] is True and reply["can_generate"] is True
    assert reply["items"][0]["key"] == "target.free"
    broken = call(
        engine,
        "check_draft",
        draft={"project_name": "Mein Tool", "x": 1},
        target_dir=str(root / "a"),
    )
    assert broken["code"] == "invalid_draft"


def test_get_options_is_bilingual_and_complete(engine):
    reply = call(engine, "get_options")
    assert reply["default_language"] == "en" and reply["languages"] == ["en", "de"]
    assert reply["template_revision"] == "rev-1"
    by_language = Counter(entry["ecosystem"] for entry in reply["catalog"])
    assert by_language == {
        "python": 20,
        "node": 15,
        "rust": 16,
        "go": 11,
        "frontend": 10,
        "java": 11,
        "kotlin": 11,
    }
    assert len({entry["id"] for entry in reply["catalog"]}) == len(reply["catalog"])
    assert len(reply["always_included"]) == 17
    assert all(item["parts"] for item in reply["always_included"])
    assert set(reply["catalog"][0]["reason"]) == {"en", "de"}
    assert all(preset["revision"] == "rev-1" for preset in reply["presets"])
    assert reply["limits"]["project_name"] == {"min": 2, "max": 50}
    assert reply["defaults"]["python_version"] == "3.12"


def test_unexpected_errors_do_not_leak(engine, capsys):
    def boom(message):
        raise ValueError("secret-token-123")

    engine._handlers["get_settings"] = boom
    reply = call(engine, "get_settings")
    assert reply["code"] == "internal_error"
    assert "secret-token-123" not in json.dumps(reply)
    assert "secret-token-123" not in capsys.readouterr().err


def test_serve_answers_line_by_line_and_skips_blank_lines(engine):
    lines = [
        json.dumps(
            {"v": 1, "id": "a", "type": "derive_names", "project_name": "Größe"}
        ),
        "",
        "{broken",
        json.dumps({"v": 1, "id": "b", "type": "get_settings"}),
    ]
    out = io.StringIO()
    serve(io.StringIO("\n".join(lines) + "\n"), out, engine)
    replies = [json.loads(line) for line in out.getvalue().splitlines()]
    assert [reply["type"] for reply in replies] == ["result", "error", "result"]
    assert replies[0]["folder_name"] == "groesse"
    assert replies[1]["id"] is None
    assert replies[2]["id"] == "b"


def test_umlauts_are_written_as_utf8(engine):
    out = io.StringIO()
    request = {"v": 1, "id": "u", "type": "derive_names", "project_name": "Ärger"}
    serve(io.StringIO(json.dumps(request) + "\n"), out, engine)
    assert "Ärger" in out.getvalue()


def test_too_long_line_is_refused_and_the_next_one_still_works(engine):
    huge = "x" * (MAX_LINE_BYTES + 10)
    good = json.dumps({"v": 1, "id": "ok", "type": "get_settings"})
    out = io.StringIO()
    serve(io.StringIO(huge + "\n" + good + "\n"), out, engine)
    replies = [json.loads(line) for line in out.getvalue().splitlines()]
    assert replies[0]["code"] == "invalid_request"
    assert replies[1]["id"] == "ok" and replies[1]["ok"] is True


def test_cli_engine_command(tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    request = json.dumps(
        {"v": 1, "id": "c", "type": "derive_names", "project_name": "Mein Tool"}
    )
    out = io.StringIO()
    monkeypatch.setattr("sys.stdin", io.StringIO(request + "\n"))
    monkeypatch.setattr("sys.stdout", out)
    assert main(["engine"]) == 0
    assert json.loads(out.getvalue())["package_name"] == "mein_tool"


def test_update_draft_without_id_creates_app_draft(engine):
    draft = {"ecosystem": "python", "project_name": "App Made"}
    reply = engine.handle({"v": 1, "id": "c1", "type": "update_draft", "draft": draft})[
        -1
    ]
    assert reply["type"] == "result"
    assert reply["revision"] == 1 and reply["status"] == "open"
    stored = engine.handle(
        {"v": 1, "id": "c2", "type": "get_draft", "draft_id": reply["draft_id"]}
    )[-1]
    assert stored["source"] == "app"
    bad = engine.handle(
        {"v": 1, "id": "c3", "type": "update_draft", "base_revision": 1, "draft": draft}
    )[-1]
    assert bad["code"] == "invalid_request"


def test_get_options_lists_the_addons_with_their_packages(engine):
    reply = call(engine, "get_options")
    assert reply["defaults"]["addons"] == []
    assert "kinds" not in reply and "kind" not in reply["defaults"]
    addons = {addon["id"]: addon for addon in reply["addons"]}
    assert set(addons) == {
        "mcp_server",
        "api",
        "hono",
        "axum",
        "nethttp",
        "javalin",
        "ktor",
    }
    assert addons["mcp_server"]["auto_packages"] == ["mcp"]
    assert addons["api"]["auto_packages"] == ["fastapi", "uvicorn", "httpx2"]
    assert {name: addon["ecosystem"] for name, addon in addons.items()} == {
        "mcp_server": "python",
        "api": "python",
        "hono": "node",
        "axum": "rust",
        "nethttp": "go",
        "javalin": "java",
        "ktor": "kotlin",
    }
    assert [entry["id"] for entry in reply["backends"]] == [
        "python",
        "node",
        "rust",
        "go",
        "java",
        "kotlin",
    ]
    assert set(addons["mcp_server"]["label"]) == {"en", "de"}
    for addon in addons.values():
        assert set(addon["adds"]) == {"en", "de"}
        assert addon["adds"]["en"] and addon["adds"]["de"]
    assert {c["id"] for c in reply["catalog"]} >= {"mcp"}


def test_the_addons_in_the_catalog_match_the_draft_rules():
    from rib import catalog, draft

    texts = catalog._data()["addons"]
    assert tuple(addon["id"] for addon in texts) == draft.ADDONS
    for addon in texts:
        assert tuple(addon["auto_packages"]) == draft.ADDON_AUTO_PACKAGES[addon["id"]]
        assert set(addon["auto_packages"]) <= set(catalog.catalog_kinds())
    assert set(draft.ADDON_AUTO_PACKAGES) == set(draft.ADDONS)


def test_suggest_packages_answers_from_the_offline_list(engine):
    reply = call(engine, "suggest_packages", prefix="xgb")
    assert reply["ok"] is True and reply["suggestions"][0] == "xgboost"
    assert call(engine, "suggest_packages", prefix="xg")["suggestions"] == []
    assert call(engine, "suggest_packages", prefix=5)["code"] == "invalid_request"


def test_app_defaults_have_no_part_preselected(engine):
    reply = call(engine, "get_options")
    assert reply["defaults"]["ecosystems"] == []
    assert reply["defaults"]["frontend_framework"] == "react"
