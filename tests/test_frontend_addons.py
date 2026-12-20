"""Add-ons of the frontend part (docs/contract.md, section 1.5)."""

import json

import pytest

from rib import catalog, draft
from rib.check import check_draft
from rib.errors import RibError
from rib.render import (
    DEFAULT_TEMPLATE_DIR,
    copier_answers,
    derive_names,
    render_project,
)
from tests.test_check import FakeEnv, items_by_id


def frontend_draft(addons=None, **options):
    template_options = {"frontend_framework": "react", **options}
    if addons is not None:
        template_options["frontend_addons"] = addons
    return {
        "project_name": "Addon Probe",
        "ecosystems": ["frontend"],
        "template_options": template_options,
    }


def test_the_frontend_addons_in_the_catalog_match_the_draft_rules():
    texts = catalog._data()["frontend_addons"]
    assert tuple(entry["id"] for entry in texts) == tuple(draft.FRONTEND_ADDONS)
    for entry in texts:
        assert tuple(entry["frameworks"]) == draft.FRONTEND_ADDONS[entry["id"]]
        assert set(entry["frameworks"]) <= set(draft.FRONTEND_FRAMEWORKS)
        assert entry["label"]["en"] and entry["label"]["de"]
        assert entry["detail"]["en"] and entry["detail"]["de"]
        assert entry["adds"]["en"] and entry["adds"]["de"]
        assert entry["node_min"] is None or entry["node_min"].count(".") == 2


def test_the_python_addon_list_stays_python_only():
    assert {entry["id"] for entry in catalog._data()["addons"]} == set(draft.ADDONS)
    assert not set(draft.ADDONS) & set(draft.FRONTEND_ADDONS)


def test_a_frontend_draft_has_no_addons_by_default():
    result = draft.validate_draft(frontend_draft())
    assert result["template_options"]["frontend_addons"] == []


def test_chosen_frontend_addons_are_kept_in_catalog_order():
    result = draft.validate_draft(frontend_draft(["tailwind", "react_router"]))
    assert result["template_options"]["frontend_addons"] == [
        "react_router",
        "tailwind",
    ]


def test_an_unknown_frontend_addon_is_rejected():
    with pytest.raises(RibError) as error:
        draft.validate_draft(frontend_draft(["sass"]))
    assert error.value.code == "invalid_draft"
    assert error.value.details["field"] == "template_options.frontend_addons"


def test_frontend_addons_need_the_frontend_part():
    with pytest.raises(RibError) as error:
        draft.validate_draft(
            {
                "project_name": "Addon Probe",
                "ecosystems": ["python"],
                "template_options": {"frontend_addons": ["tailwind"]},
            }
        )
    assert error.value.code == "invalid_draft"
    assert error.value.details["reason_key"] == "draft.option_needs_frontend"


def test_an_empty_list_without_the_frontend_part_is_fine():
    result = draft.validate_draft(
        {
            "project_name": "Addon Probe",
            "ecosystems": ["python"],
            "template_options": {"frontend_addons": []},
        }
    )
    assert result["template_options"]["frontend_addons"] == []


def test_python_addons_do_not_accept_frontend_ids_and_the_other_way_round():
    with pytest.raises(RibError):
        draft.validate_draft(
            {
                "project_name": "Addon Probe",
                "template_options": {"addons": ["tailwind"]},
            }
        )
    with pytest.raises(RibError):
        draft.validate_draft(frontend_draft(["api"]))


def test_the_node_minimum_is_the_highest_of_framework_and_addons(monkeypatch):
    assert catalog.node_min("react") == "22.22.2"
    # No add-on asks for more than the framework today; the rule is still tested.
    assert catalog.node_min("react", ["tailwind", "react_router"]) == "22.22.2"
    data = json.loads(json.dumps(catalog._data()))
    for entry in data["frontend_addons"]:
        if entry["id"] == "tailwind":
            entry["node_min"] = "24.20.0"
    monkeypatch.setattr(catalog, "_data", lambda: data)
    assert catalog.node_min("react", ["react_router"]) == "22.22.2"
    assert catalog.node_min("react", ["tailwind"]) == "24.20.0"
    assert catalog.node_min("react", ["tailwind", "react_router"]) == "24.20.0"


def test_get_options_lists_the_frontend_addons():
    settings = {
        "project_root": "/x",
        "python_versions": ["3.12"],
    }
    reply = catalog.options_for_app(settings, "rev")
    assert reply["defaults"]["frontend_addons"] == []
    assert [entry["id"] for entry in reply["frontend_addons"]] == [
        "react_router",
        "vue_router",
        "tailwind",
        "tanstack_query",
        "playwright",
    ]
    model = catalog.options_for_model(settings, "rev")
    assert model["frontend_addons"][0]["label"] == "React Router"


def test_the_schema_offers_the_frontend_addons():
    from rib.schema import draft_schema

    schema = draft_schema(["mcp"], [], ["3.12"])
    text = json.dumps(schema)
    assert "react_router" in text and "tailwind" in text


def review(tmp_path, **kwargs):
    root = tmp_path / "Developer"
    root.mkdir(parents=True)
    env = FakeEnv(root, **kwargs)
    return check_draft(
        frontend_draft(["react_router", "tailwind"]), str(root / "a"), env
    )


def test_the_review_page_names_the_frontend_addons(tmp_path):
    items = items_by_id(review(tmp_path))
    item = items["frontend_addons"]
    assert item["status"] == "ok"
    assert item["key"] == "frontend_addons.list"
    assert item["params"] == {"addons": ["react_router", "tailwind"]}
    assert "React Router, Tailwind CSS" in item["detail"]
    assert item["label"] == "Frontend add-ons"


def test_no_frontend_addons_means_no_review_entry(tmp_path):
    root = tmp_path / "Developer"
    root.mkdir()
    result = check_draft(frontend_draft(), str(root / "a"), FakeEnv(root))
    assert "frontend_addons" not in items_by_id(result)


def test_an_old_node_blocks_on_the_review_page(tmp_path):
    items = items_by_id(review(tmp_path, node="v22.15.0"))
    assert items["frontend"]["key"] == "frontend.node_too_old"
    assert items["frontend"]["params"]["required"] == "22.22.2"
    items = items_by_id(review(tmp_path / "ok", node="v22.22.2"))
    assert items["frontend"]["status"] == "ok"


def render(tmp_path, addons):
    validated = draft.validate_draft(frontend_draft(addons))
    answers = copier_answers(validated, derive_names("Addon Probe"))
    root = tmp_path / "out"
    render_project(DEFAULT_TEMPLATE_DIR, root, answers)
    return root


def read(root, name):
    return (root / name).read_text(encoding="utf-8")


def test_plain_react_has_no_addon_code(tmp_path):
    root = render(tmp_path, [])
    package = json.loads(read(root, "package.json"))
    assert "react-router" not in package["dependencies"]
    assert "tailwindcss" not in package["devDependencies"]
    assert "tailwind" not in read(root, "vite.config.ts")
    assert "BrowserRouter" not in read(root, "src/App.tsx")
    assert "font-family" in read(root, "src/index.css")
    assert package["engines"]["node"] == ">=22.22.2"


def test_react_router_adds_pages_links_and_a_test(tmp_path):
    root = render(tmp_path, ["react_router"])
    package = json.loads(read(root, "package.json"))
    assert "react-router" in package["dependencies"]
    assert package["engines"]["node"] == ">=22.22.2"
    app = read(root, "src/App.tsx")
    assert "BrowserRouter" in app and 'path="/about"' in app
    assert "className" not in app
    assert "second page" in read(root, "src/App.test.tsx")


def test_tailwind_adds_the_plugin_the_import_and_classes(tmp_path):
    root = render(tmp_path, ["tailwind"])
    package = json.loads(read(root, "package.json"))
    assert {"tailwindcss", "@tailwindcss/vite"} <= set(package["devDependencies"])
    assert "tailwindcss()" in read(root, "vite.config.ts")
    assert read(root, "src/index.css") == '@import "tailwindcss";\n'
    assert "className" in read(root, "src/App.tsx")
    assert package["engines"]["node"] == ">=22.22.2"


def test_both_addons_work_together_and_files_end_in_one_newline(tmp_path):
    root = render(tmp_path, ["react_router", "tailwind"])
    app = read(root, "src/App.tsx")
    assert "BrowserRouter" in app and "className" in app
    for name in ("src/App.tsx", "src/App.test.tsx", "src/index.css", "package.json"):
        text = read(root, name)
        assert text.endswith("\n") and not text.endswith("\n\n"), name
    json.loads(read(root, "package.json"))


def test_the_addons_are_part_of_the_render_fingerprint():
    one = draft.validate_draft(frontend_draft([]))
    two = draft.validate_draft(frontend_draft(["tailwind"]))
    from rib.render import render_fingerprint

    assert render_fingerprint(one) != render_fingerprint(two)


def test_agents_md_tells_a_coding_model_about_the_addons(tmp_path):
    validated = draft.validate_draft(
        frontend_draft(["react_router", "tailwind"], agents_md=True)
    )
    answers = copier_answers(validated, derive_names("Addon Probe"))
    root = tmp_path / "out"
    render_project(DEFAULT_TEMPLATE_DIR, root, answers)
    text = read(root, "AGENTS.md")
    assert "React Router" in text and "Tailwind CSS" in text
    plain = draft.validate_draft(frontend_draft([], agents_md=True))
    root = tmp_path / "plain"
    render_project(
        DEFAULT_TEMPLATE_DIR, root, copier_answers(plain, derive_names("Addon Probe"))
    )
    assert "Tailwind" not in read(root, "AGENTS.md")


def test_a_repeated_frontend_addon_counts_once():
    result = draft.validate_draft(frontend_draft(["tailwind", "tailwind"]))
    assert result["template_options"]["frontend_addons"] == ["tailwind"]
