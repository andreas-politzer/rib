import pytest
from helpers import open_draft, result_of, run

from rib.check import check_draft
from rib.draft import MAX_ACTIVE_EXTRA, validate_draft
from rib.errors import RibError

BASE = {"project_name": "Mein Tool"}


def code_of(**fields):
    with pytest.raises(RibError) as error:
        validate_draft({**BASE, **fields})
    return error.value.code


def test_any_plain_package_name_is_accepted():
    names = ["rich>=13", "uvicorn[standard]", "Some_Package.v2", "pkg==1.0", "plain"]
    assert validate_draft({**BASE, "extra_packages": names})["extra_packages"] == names


@pytest.mark.parametrize(
    "bad",
    [
        "git+https://example.com/x.git",
        "https://example.com/x.whl",
        "pkg @ https://example.com/x.whl",
        "--index-url",
        "-e .",
        "../local",
        "a b",
        "",
    ],
)
def test_urls_flags_and_paths_are_refused(bad):
    assert code_of(extra_packages=[bad]) in {"invalid_draft", "invalid_text"}


def test_limits_and_duplicates():
    many = [f"pkg{i}" for i in range(MAX_ACTIVE_EXTRA + 1)]
    assert code_of(extra_packages=many) == "invalid_draft"
    assert code_of(extra_packages=["Rich", "rich>=13"]) == "invalid_draft"
    assert code_of(extra_packages=["my_pkg", "my-pkg"]) == "invalid_draft"
    assert code_of(extra_packages="rich") == "invalid_draft"


def test_a_chat_cannot_activate_packages(engine):
    with pytest.raises(RibError) as error:
        engine.store.open_draft({**BASE, "extra_packages": ["rich"]}, source="chat")
    assert error.value.code == "invalid_draft"
    assert error.value.details["field"] == "extra_packages"
    assert engine.store.list_inbox() == []


def test_the_app_can_set_them_and_a_chat_update_keeps_them(engine):
    first = engine.store.open_draft(BASE, source="chat")
    draft_id = first["draft_id"]
    engine.store.update_from_app(
        draft_id, 1, {**BASE, "extra_packages": ["rich>=13"], "folders": ["data"]}
    )
    # The chat sends its idea of the whole draft: no extras, other folders.
    engine.store.open_draft(
        {**BASE, "folders": ["docs"]},
        draft_id=draft_id,
        base_revision=2,
        source="chat",
    )
    stored = engine.store.get(draft_id)["draft"]
    assert stored["extra_packages"] == ["rich>=13"] and stored["folders"] == ["docs"]


def test_the_review_page_marks_packages_from_outside_the_catalog(env, root):
    draft = {**BASE, "catalog_packages": ["pandas"], "extra_packages": ["rich>=13"]}
    items = {
        i["id"]: i for i in check_draft(draft, str(root / "mein-tool"), env)["items"]
    }
    packages = items["packages"]
    assert packages["status"] == "warning" and packages["key"] == "packages.count_extra"
    assert packages["params"] == {"count": 2, "outside": 1}
    assert packages["extra"] == ["rich>=13"]
    plain = check_draft(BASE, str(root / "mein-tool"), env)
    assert {i["id"]: i["status"] for i in plain["items"]}["packages"] == "ok"


def test_the_run_installs_them_with_the_runtime_packages(engine, tools, root):
    draft_id = open_draft(
        engine,
        catalog_packages=["pandas"],
        extra_packages=["rich>=13", "uvicorn[standard]"],
    )
    assert result_of(run(engine, "generate", draft_id, root))["final_state"] == (
        "COMPLETED"
    )
    adds = [call for call in tools.ran("uv", "add") if "--dev" not in call]
    assert adds == [("uv", "add", "pandas", "rich>=13", "uvicorn[standard]")]


def test_extras_alone_are_installed_too(engine, tools, root):
    draft_id = open_draft(engine, catalog_packages=[], extra_packages=["rich"])
    run(engine, "generate", draft_id, root)
    assert ("uv", "add", "rich") in tools.ran("uv", "add")
