"""The mock data for the frontend must not drift away from the engine's real texts."""

import json
import re
from pathlib import Path

from rib.messages import catalog

MOCK = json.loads(
    (Path(__file__).parent.parent / "docs" / "mock_responses.json").read_text(
        encoding="utf-8"
    )
)
PLACEHOLDER = re.compile(r"\{(\w+)\}")


def test_review_items_use_known_keys_and_params():
    en = catalog()["en"]
    for name in (
        "check_draft_ok",
        "check_draft_addons",
        "check_draft_warning",
        "check_draft_error",
        "check_draft_docker_hub",
        "check_draft_docker_not_running",
    ):
        page = MOCK["app"][name]
        assert "blocking_item" in page
        for item in page["items"]:
            assert item["key"] in en, item["key"]
            assert set(item["params"]) == set(PLACEHOLDER.findall(en[item["key"]])), (
                item["key"]
            )
            assert item["label"] == en[f"label.{item['id']}"]


def test_blocking_item_points_to_a_red_item():
    for name in (
        "check_draft_ok",
        "check_draft_addons",
        "check_draft_warning",
        "check_draft_error",
        "check_draft_docker_hub",
        "check_draft_docker_not_running",
    ):
        page = MOCK["app"][name]
        red = [item["id"] for item in page["items"] if item["status"] == "error"]
        assert page["blocking_item"] == (red[0] if red else None)
        assert page["can_generate"] is (not red)


def test_catalog_texts_are_bilingual_in_the_app_and_english_in_the_mcp():
    for entry in MOCK["app"]["get_options"]["catalog"]:
        assert set(entry["reason"]) == {"en", "de"}
        assert set(entry["area"]) == {"en", "de"}
    for entry in MOCK["mcp"]["get_template_options"]["catalog"]:
        assert isinstance(entry["reason"], str)


def test_settings_have_a_language_with_english_default():
    assert MOCK["app"]["get_settings"]["language"] == "en"
    assert MOCK["app"]["get_options"]["default_language"] == "en"


def test_the_frontend_pages_use_known_keys_and_params():
    en = catalog()["en"]
    names = [name for name in MOCK["app"] if name.startswith("check_draft_frontend")]
    assert "check_draft_frontend_addons" in names
    for name in names:
        for item in MOCK["app"][name]["items"]:
            assert item["key"] in en, item["key"]
            assert set(item["params"]) == set(PLACEHOLDER.findall(en[item["key"]])), (
                item["key"]
            )
            assert item["label"] == en[f"label.{item['id']}"]


def test_the_mock_frontend_addons_are_the_real_ones():
    from rib import catalog as real

    real_addons = real._data()["frontend_addons"]
    assert MOCK["app"]["get_options"]["frontend_addons"] == real_addons
    assert MOCK["app"]["get_options"]["defaults"]["frontend_addons"] == []
    chat = MOCK["mcp"]["get_template_options"]["frontend_addons"]
    assert [entry["id"] for entry in chat] == [entry["id"] for entry in real_addons]
    assert all(isinstance(entry["label"], str) for entry in chat)


def test_the_mock_projects_have_the_fields_of_the_engine(engine, root):
    from test_projects import make_project

    make_project(root / "alpha", "Alpha")
    real = engine.handle({"v": 1, "id": "p", "type": "list_projects"})[0]["projects"][0]
    for name in ("list_projects", "add_project", "hide_project"):
        assert MOCK["app"][name]["ok"] is True
    assert MOCK["app"]["remove_project"] == {"_mock": True, "ok": True, "removed": True}
    for entry in MOCK["app"]["list_projects"]["projects"]:
        assert entry["removable"] is (entry["source"] != "scan")
        assert entry["template_changed"] in (True, False, None)
        assert (entry["template_changed"] is None) == (entry["manifest_state"] != "ok")
    for entry in MOCK["app"]["list_projects"]["projects"]:
        assert set(entry) == set(real)
    for name in ("add_project", "hide_project"):
        assert set(MOCK["app"][name]) - {"_mock", "ok"} == set(real)
    states = {
        entry["manifest_state"] for entry in MOCK["app"]["list_projects"]["projects"]
    }
    assert states <= {"ok", "unreadable", "newer_schema"}
    names = [
        entry["name"].casefold() for entry in MOCK["app"]["list_projects"]["projects"]
    ]
    assert names == sorted(names)
    assert MOCK["app"]["list_projects_empty"]["projects"] == []


def test_the_mock_project_status_has_the_git_fields_of_the_engine(tmp_path):
    from rib.projects import project_status

    real = set(project_status(object(), tmp_path)["git"])
    names = [name for name in MOCK["app"] if name.startswith("get_project_status")]
    assert len(names) >= 4
    for name in names:
        assert set(MOCK["app"][name]["git"]) == real


def test_the_mock_equipment_is_a_valid_draft_with_a_name_added():
    from rib.catalog import catalog_kinds
    from rib.draft import TEMPLATE_FIELDS, validate_draft

    for name in ("project_as_draft", "project_as_draft_dropped"):
        reply = MOCK["app"][name]
        assert set(reply["draft"]) == {
            "ecosystems",
            "template_options",
            "catalog_packages",
            "extra_packages",
            "folders",
        }
        assert all(set(item) == {"field", "value"} for item in reply["dropped"])
        assert set(reply["draft"]["template_options"]) == TEMPLATE_FIELDS - {
            "desktop_identifier"
        }
        validate_draft(
            {**reply["draft"], "project_name": "Neu"}, catalog_ids=catalog_kinds()
        )
    assert MOCK["app"]["project_as_draft"]["dropped"] == []
    assert MOCK["app"]["project_as_draft_dropped"]["dropped"]


def test_the_mock_open_project_names_known_programs_and_reasons():
    from rib.draft import APPS

    for name in ("open_project", "open_project_partial"):
        reply = MOCK["app"][name]
        assert set(reply["opened"]) <= set(APPS)
        for failure in reply["failed"]:
            assert failure["id"] in APPS
            assert failure["reason"] in {
                "not_supported",
                "not_installed",
                "start_failed",
            }


def test_the_mock_errors_of_my_projects_carry_the_engine_text():
    en = catalog()["en"]
    found = {
        item["code"]: item
        for item in MOCK["app"]["error_examples"]
        if item["code"].startswith(("project_", "not_a_rib"))
    }
    assert set(found) == {
        "project_not_found",
        "not_a_rib_project",
        "project_already_listed",
    }
    for code, item in found.items():
        key = f"error.{code}"
        if item.get("details", {}).get("reason") == "no_manifest":
            key = (
                "project.not_a_git_folder"  # a folder that is neither project nor repo
            )
        assert item["message"] == en[key]


def test_the_mock_template_diff_has_the_shape_of_the_engine_answer():
    from rib.refit import NOT_COMPARED, STATES

    for name in ("project_template_diff", "project_template_diff_clean"):
        reply = MOCK["app"][name]
        assert set(reply) - {"_mock", "ok"} == {
            "template_revision",
            "files",
            "counts",
            "not_compared",
        }
        assert set(reply["template_revision"]) == {"project", "current"}
        assert set(reply["counts"]) == {"same", *STATES}
        assert set(reply["not_compared"]) <= NOT_COMPARED
        paths = [item["path"] for item in reply["files"]]
        assert paths == sorted(paths)
        assert all(item["state"] in STATES for item in reply["files"])
        for state in STATES:
            listed = sum(1 for item in reply["files"] if item["state"] == state)
            assert reply["counts"][state] == listed
    assert MOCK["app"]["project_template_diff"]["files"]
    assert MOCK["app"]["project_template_diff_clean"]["files"] == []
    assert {
        item["state"] for item in MOCK["app"]["project_template_diff"]["files"]
    } == set(STATES)


def test_the_mock_error_for_a_diff_that_cannot_be_made_carries_the_engine_text():
    en = catalog()["en"]
    found = [
        item
        for item in MOCK["app"]["error_examples"]
        if item["code"] == "diff_not_possible"
    ]
    assert len(found) == 1
    assert found[0]["message"] == en["error.diff_not_possible"]
    assert found[0]["details"]["reason"] in {
        "options_not_supported",
        "render_failed",
        "template_missing",
    }


def test_the_mock_addition_answers_have_the_shape_of_the_engine_answers():
    for name in ("project_addition_preview", "project_addition_preview_blocked"):
        reply = MOCK["app"][name]
        assert set(reply) - {"_mock", "ok"} == {
            "available",
            "options",
            "would_add",
            "would_skip",
            "git",
            "blocked",
            "branch",
            "checks",
        }
        assert set(reply["git"]) == {"is_repo", "branch", "detached", "dirty"}
    assert MOCK["app"]["project_addition_preview"]["blocked"] is None
    assert MOCK["app"]["project_addition_preview_blocked"]["blocked"] == "dirty"
    done = MOCK["app"]["add_to_project_result"]
    assert set(done) - {"_mock", "ok"} == {
        "branch",
        "previous_branch",
        "added",
        "skipped",
        "checks",
    }
    assert all(set(item) == {"name", "ok"} for item in done["checks"])


def test_the_mock_error_for_a_blocked_addition_carries_the_engine_text():
    en = catalog()["en"]
    found = [
        item
        for item in MOCK["app"]["error_examples"]
        if item["code"] == "refit_blocked"
    ]
    assert len(found) == 1
    assert found[0]["message"] == en["error.refit_blocked"]
    assert found[0]["details"]["reason"] in {
        "not_a_repo",
        "dirty",
        "detached",
        "git_unknown",
        "nothing_to_add",
        "branch_taken",
        "already_enabled",
    }


def test_the_mock_update_answers_have_the_fields_of_the_engine():
    preview = {
        "update",
        "skip",
        "by_hand",
        "git",
        "blocked",
        "branch",
        "checks",
        "needs_install",
    }
    for name in (
        "project_update_preview",
        "project_update_preview_blocked",
        "project_update_preview_needs_install",
    ):
        page = MOCK["app"][name]
        assert set(page) - {"_mock", "ok"} == preview, name
        assert all(set(item) == {"path", "action"} for item in page["update"])
        assert all(item["action"] in {"replace", "create"} for item in page["update"])
        assert all(set(item) == {"path", "state", "reason"} for item in page["skip"])
    assert MOCK["app"]["project_update_preview"]["blocked"] is None
    assert MOCK["app"]["project_update_preview_blocked"]["blocked"] == "dirty"
    assert MOCK["app"]["project_update_preview_needs_install"]["needs_install"] is True
    result = {
        "branch",
        "previous_branch",
        "replaced",
        "created",
        "skipped",
        "checks",
        "needs_install",
        "revision_updated",
    }
    for name in (
        "update_from_template_result",
        "update_from_template_result_needs_install",
    ):
        assert set(MOCK["app"][name]) - {"_mock", "ok"} == result, name
    skipped = MOCK["app"]["update_from_template_result_needs_install"]["checks"]
    assert [c for c in skipped if "skipped" in c] == [
        {"name": name, "skipped": "needs_install"} for name in ("lint", "test", "build")
    ]


def test_the_mock_errors_of_0_12_carry_the_engine_text():
    en = catalog()["en"]
    for code in ("file_changed", "not_removable"):
        (found,) = [e for e in MOCK["app"]["error_examples"] if e["code"] == code]
        assert found["message"] == en[f"error.{code}"]


def test_the_desktop_pages_use_known_keys_and_params():
    en = catalog()["en"]
    names = [name for name in MOCK["app"] if name.startswith("check_draft_desktop")]
    assert len(names) >= 6
    for name in names:
        page = MOCK["app"][name]
        red = [item["id"] for item in page["items"] if item["status"] == "error"]
        assert page["blocking_item"] == (red[0] if red else None)
        assert page["can_generate"] is (not red)
        ids = [item["id"] for item in page["items"]]
        assert ids.index("desktop") == ids.index("frontend") + 1
        for item in page["items"]:
            assert item["key"] in en, item["key"]
            assert set(item["params"]) == set(PLACEHOLDER.findall(en[item["key"]])), (
                item["key"]
            )
            assert item["label"] == en[f"label.{item['id']}"]
            if item["id"] == "desktop":
                assert item["detail"] == en[item["key"]].format(**item["params"])


def test_the_mock_desktop_texts_are_the_real_ones():
    from rib import catalog as real

    desktop = real._data()["desktop"]
    assert MOCK["app"]["get_options"]["desktop"] == desktop
    chat = MOCK["mcp"]["get_template_options"]["desktop"]
    assert chat["label"] == desktop["label"]["en"]
    assert chat["rust_min"] == desktop["rust_min"]
    for schema in (
        MOCK["app"]["get_options"]["schema"],
        MOCK["mcp"]["get_template_options"]["schema"],
    ):
        assert "desktop" in schema["properties"]["ecosystems"]["items"]["enum"]


def test_the_mock_run_lists_every_step_of_the_engine():
    from rib.runner import STEPS

    first = MOCK["app"]["generate_events_success"]["lines"][0]
    assert [item["step"] for item in first["steps"]] == list(STEPS)


def test_the_mock_answers_of_0_17_have_the_fields_of_the_engine(tmp_path):
    from test_pullrequest import ScriptTools

    from rib.pullrequest import pr_preview

    app = MOCK["app"]
    (tmp_path / ".git").mkdir()
    real = pr_preview(ScriptTools(), tmp_path)
    for name in ("project_pr_preview", "project_pr_preview_blocked"):
        assert set(app[name]) - {"_mock", "ok"} == set(real)
    assert app["project_pr_preview"]["blocked"] is None
    assert app["project_pr_preview_blocked"]["blocked"] == "default_branch"
    assert set(app["create_pull_request_result"]) - {"_mock", "ok"} == {
        "url",
        "branch",
        "base",
    }
    assert set(app["check_project_result"]) - {"_mock", "ok"} == {"checks", "all_ok"}
    checks = app["check_project_result"]["checks"]
    assert all(set(item) == {"name", "ok"} for item in checks)
    assert app["check_project_result"]["all_ok"] == all(c["ok"] for c in checks)
    assert set(app["save_project_as_recipe_result"]) - {"_mock", "ok"} == {
        "recipe_id",
        "revision",
    }
    assert "hooks" in app["retrofit_project_result"]
