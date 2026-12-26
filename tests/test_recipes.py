import json

import pytest
from helpers import open_draft, result_of, run

from rib.check import check_draft
from rib.recipes import RecipeBook


def call(engine, kind, **fields):
    return engine.handle({"v": 1, "id": "r", "type": kind, **fields})[-1]


def save(engine, draft_id, name="Mein Standard", description="Meine Kombination."):
    return call(
        engine, "save_recipe", draft_id=draft_id, name=name, description=description
    )


def test_listing_has_built_in_recipes_first(engine):
    reply = call(engine, "list_recipes")
    assert reply["ok"] is True
    assert [r["built_in"] for r in reply["recipes"]] == [True]
    assert {r["id"] for r in reply["recipes"]} == {"data-analysis"}
    assert all(r["revision"] == "rev-1" for r in reply["recipes"])
    assert set(reply["recipes"][0]["name"]) == {"en", "de"}


def test_save_keeps_only_the_shared_settings(engine, tmp_path):
    draft_id = open_draft(
        engine,
        project_name="Geheimes Projekt",
        readme_intro="Nur für mich.",
        folders=["data"],
        github={"create": True, "repo_name": "geheim", "description": "Privat"},
    )
    reply = save(engine, draft_id)
    assert reply["ok"] is True and reply["recipe_id"] == "mein-standard"
    assert reply["revision"] == "rev-1"
    stored = json.loads(
        (tmp_path / "data" / "recipes" / "mein-standard.json").read_text()
    )
    assert set(stored["settings"]) == {
        "template_options",
        "catalog_packages",
        "folders",
        "ecosystems",
    }
    assert stored["settings"]["ecosystems"] == ["python"]
    assert stored["settings"]["catalog_packages"] == ["pandas", "ipykernel"]
    assert stored["settings"]["folders"] == ["data"]
    text = json.dumps(stored)
    assert "Geheim" not in text and "geheim" not in text and "Nur für mich" not in text


def test_a_saved_recipe_appears_in_the_list_and_in_options(engine):
    save(engine, open_draft(engine))
    recipes = call(engine, "list_recipes")["recipes"]
    assert [r["id"] for r in recipes][-1] == "mein-standard"
    assert recipes[-1]["name"] == "Mein Standard" and recipes[-1]["built_in"] is False
    presets = call(engine, "get_options")["presets"]
    own = presets[-1]
    assert own["id"] == "mein-standard" and own["built_in"] is False
    assert set(own["settings"]) == {
        "template_options",
        "catalog_packages",
        "folders",
        "ecosystems",
    }
    assert [p["built_in"] for p in presets[:1]] == [True]


def test_a_draft_can_be_based_on_a_saved_recipe(engine):
    save(engine, open_draft(engine))
    later = open_draft(engine, based_on_preset="mein-standard", project_name="Neu")
    assert engine.store.get(later)["draft"]["based_on_preset"] == "mein-standard"


def test_unknown_recipe_is_still_refused(engine):
    with pytest.raises(Exception) as info:
        open_draft(engine, based_on_preset="gibt-es-nicht")
    assert getattr(info.value, "code", None) == "unknown_preset"


def test_names_must_be_new_and_valid(engine):
    draft_id = open_draft(engine)
    assert save(engine, draft_id)["ok"] is True
    assert save(engine, draft_id)["code"] == "recipe_exists"
    assert save(engine, draft_id, name="Data analysis")["code"] == "recipe_exists"
    assert save(engine, draft_id, name="Datenanalyse")["code"] == "recipe_same_settings"
    clash = call(engine, "save_recipe", draft_id=draft_id, name="data-analysis")
    assert clash["code"] == "recipe_exists"
    assert save(engine, draft_id, name="x")["code"] == "invalid_name"
    assert save(engine, draft_id, name="a" * 51)["code"] == "invalid_text"
    token = "ghp_" + "a" * 20
    assert save(engine, draft_id, name="Okay", description=token)["code"] == (
        "invalid_text"
    )
    assert save(engine, "gibtsnicht1")["code"] == "draft_not_found"


def test_rename_changes_texts_but_not_the_id(engine):
    save(engine, open_draft(engine))
    reply = call(
        engine,
        "rename_recipe",
        recipe_id="mein-standard",
        name="Ganz anders",
        description="Neu.",
    )
    assert reply["ok"] is True and reply["recipe_id"] == "mein-standard"
    own = call(engine, "list_recipes")["recipes"][-1]
    assert own["id"] == "mein-standard" and own["name"] == "Ganz anders"
    assert own["description"] == "Neu."


def test_delete_removes_only_the_recipe_file(engine, tmp_path):
    save(engine, open_draft(engine))
    folder = tmp_path / "data" / "recipes"
    other = folder / "notes.txt"
    other.write_text("keep me")
    assert call(engine, "delete_recipe", recipe_id="mein-standard")["ok"] is True
    assert not (folder / "mein-standard.json").exists() and other.exists()
    assert len(call(engine, "list_recipes")["recipes"]) == 1


def test_built_in_and_unknown_recipes_cannot_be_changed(engine):
    for kind, extra in (("delete_recipe", {}), ("rename_recipe", {"name": "Neu"})):
        built_in = call(engine, kind, recipe_id="data-analysis", **extra)
        assert built_in["code"] == "recipe_built_in"
        missing = call(engine, kind, recipe_id="gibt-es-nicht", **extra)
        assert missing["code"] == "recipe_not_found"
        sneaky = call(engine, kind, recipe_id="../local", **extra)
        assert sneaky["code"] == "recipe_not_found"


def test_broken_files_are_skipped(tmp_path):
    book = RecipeBook(tmp_path)
    (tmp_path / "kaputt.json").write_text("{not json")
    (tmp_path / "falsch.json").write_text(json.dumps({"id": "anders"}))
    assert book.user_recipes() == []
    assert "kaputt" not in book.ids


def test_old_recipe_revision_warns_a_current_one_does_not(engine, env):
    save(engine, open_draft(engine))
    env.revision = "rev-1"
    draft = {"project_name": "Neu", "based_on_preset": "mein-standard"}
    env.preset_ids = {"mein-standard"}
    env.preset_revision = lambda preset_id: engine.recipes.revisions("rev-1")[preset_id]
    current = check_draft(draft, str(env.project_root / "neu"), env)
    assert {i["id"]: i["status"] for i in current["items"]}["template"] == "ok"
    env.template_revision = lambda: "rev-2"
    old = check_draft(draft, str(env.project_root / "neu"), env)
    assert {i["id"]: i["status"] for i in old["items"]}["template"] == "warning"


def test_run_finishes_with_a_recipe_based_draft(engine, env, root):
    env.preset_ids = engine.recipes.ids
    save(engine, open_draft(engine))
    draft_id = open_draft(engine, based_on_preset="mein-standard", project_name="Neu")
    assert result_of(run(engine, "generate", draft_id, root))["final_state"] == (
        "COMPLETED"
    )


def test_the_real_environment_knows_the_revision_of_every_recipe(tmp_path):
    from rib.engine import system_environment

    book = RecipeBook(tmp_path / "recipes")
    env = system_environment(
        {"project_root": "~/x", "default_apps": [], "editor": "codium"}, book
    )
    # A built-in recipe is as current as the template; without this every draft
    # based on one would show a false "old recipe" warning.
    assert env.preset_revision("data-analysis") == env.template_revision()
    assert set(env.preset_ids) == {"data-analysis"}


def test_a_saved_recipe_with_the_old_kind_comes_back_with_addons(tmp_path):
    book = RecipeBook(tmp_path / "recipes")
    book.root.mkdir(parents=True)
    old = {
        "id": "alt",
        "name": "Alt",
        "description": "",
        "revision": "rev-0",
        "settings": {
            "template_options": {"python_version": None, "kind": "api", "ci": True},
            "catalog_packages": ["httpx"],
            "folders": [],
        },
    }
    (book.root / "alt.json").write_text(json.dumps(old), encoding="utf-8")
    options = book.presets()[0]["settings"]["template_options"]
    assert options["addons"] == ["api"] and "kind" not in options
    assert options["ci"] is True


def test_an_old_recipe_without_ecosystems_counts_as_python(engine, tmp_path):
    recipes = tmp_path / "data" / "recipes"
    recipes.mkdir(parents=True, exist_ok=True)
    (recipes / "alt.json").write_text(
        json.dumps(
            {
                "id": "alt",
                "name": "Alt",
                "description": "",
                "revision": "rev-0",
                "settings": {
                    "template_options": {"ci": True},
                    "catalog_packages": [],
                    "folders": [],
                },
            }
        ),
        encoding="utf-8",
    )
    presets = call(engine, "get_options")["presets"]
    old = next(preset for preset in presets if preset["id"] == "alt")
    assert old["settings"]["ecosystems"] == ["python"]


def test_a_project_becomes_a_setup_without_changing_anything(engine, root):
    from test_refit import make_project

    project = make_project(
        root / "alpha", options={"ci": True}, folders=("data",), description="Mine"
    )
    before = sorted(p.name for p in project.rglob("*") if p.is_file())
    reply = call(
        engine,
        "save_project_as_recipe",
        path=str(project),
        name="Wie Alpha",
        description="Aus Alpha",
    )
    assert reply["ok"] is True and reply["recipe_id"] == "wie-alpha"
    stored = json.loads(
        (engine.recipes.root / "wie-alpha.json").read_text(encoding="utf-8")
    )
    assert stored["settings"]["template_options"]["ci"] is True
    assert stored["settings"]["folders"] == ["data"]
    assert stored["settings"]["ecosystems"] == ["python"]
    settings = json.dumps(stored["settings"])
    assert "Mine" not in settings and "alpha" not in settings
    assert sorted(p.name for p in project.rglob("*") if p.is_file()) == before
    again = call(engine, "save_project_as_recipe", path=str(project), name="Wie Alpha")
    assert again["code"] == "recipe_exists"
    options = call(engine, "get_options")
    assert "wie-alpha" in {p["id"] for p in options["presets"]}


def test_a_folder_that_is_not_listed_cannot_become_a_setup(engine, root):
    plain = root / "plain"
    plain.mkdir()
    reply = call(engine, "save_project_as_recipe", path=str(plain), name="X")
    assert reply["type"] == "error" and reply["code"] == "project_not_found"


def test_the_same_equipment_cannot_be_saved_twice(engine, root):
    from test_refit import make_project

    project = make_project(root / "beta", options={"ci": True}, folders=("data",))
    first = call(engine, "save_project_as_recipe", path=str(project), name="Eins")
    assert first["ok"] is True
    twin = call(engine, "save_project_as_recipe", path=str(project), name="Zwei")
    assert twin["code"] == "recipe_same_settings"
    assert twin["details"]["recipe_id"] == "eins" and twin["details"]["name"] == "Eins"
    assert not (engine.recipes.root / "zwei.json").exists()
    other = make_project(root / "gamma", options={"ci": False}, folders=("data",))
    assert call(engine, "save_project_as_recipe", path=str(other), name="Drei")["ok"]


def test_a_deleted_setup_can_be_saved_again(engine, root):
    from test_refit import make_project

    project = make_project(root / "delta", options={"ci": True})
    assert call(engine, "save_project_as_recipe", path=str(project), name="Alpha eins")[
        "ok"
    ]
    assert call(engine, "delete_recipe", recipe_id="alpha-eins")["ok"]
    assert call(engine, "save_project_as_recipe", path=str(project), name="Alpha zwei")[
        "ok"
    ]
