import json
from datetime import UTC, datetime, timedelta

import pytest

from rib.errors import RibError
from rib.store import DraftStore


class Clock:
    def __init__(self):
        self.moment = datetime(2026, 12, 17, 12, 0, 0, tzinfo=UTC)

    def __call__(self):
        return self.moment

    def advance(self, **kwargs):
        self.moment += timedelta(**kwargs)


@pytest.fixture
def clock():
    return Clock()


@pytest.fixture
def store(tmp_path, clock):
    return DraftStore(
        tmp_path / "drafts", catalog_ids={"pandas"}, preset_ids=set(), now=clock
    )


def draft(**overrides):
    return {"project_name": "Mein Tool", **overrides}


def code_of(call, *args, **kwargs):
    with pytest.raises(RibError) as error:
        call(*args, **kwargs)
    return error.value


def test_new_draft_starts_at_revision_one(store):
    result = store.open_draft(draft(suggested_extra_packages=["rich"]))
    assert (
        result["ok"] is True and result["revision"] == 1 and result["status"] == "open"
    )
    assert result["warnings"] == [
        "Package 'rich' is not in the catalog and stays inactive."
    ]
    assert len(result["draft_id"]) >= 8


def test_invalid_draft_is_not_stored(store, tmp_path):
    assert code_of(store.open_draft, {"project_name": "x"}).code == "invalid_name"
    assert store.list_inbox() == []


def test_get_returns_the_normalised_draft(store):
    draft_id = store.open_draft(draft())["draft_id"]
    view = store.get(draft_id)
    assert view["draft"]["github"] == {"create": False}
    assert view["source"] == "chat" and view["changed_fields"] == []


def test_update_replaces_the_whole_draft_and_marks_changes(store, clock):
    first = store.open_draft(draft(readme_intro="alt"))
    clock.advance(minutes=5)
    result = store.open_draft(
        draft(readme_intro="neu"), draft_id=first["draft_id"], base_revision=1
    )
    assert result["revision"] == 2
    view = store.get(first["draft_id"])
    assert view["changed_fields"] == ["readme_intro"]
    assert view["draft"]["readme_intro"] == "neu"


def test_update_needs_the_current_revision(store):
    first = store.open_draft(draft())
    store.update_from_app(first["draft_id"], 1, draft(readme_intro="aus der App"))
    error = code_of(
        store.open_draft,
        draft(readme_intro="aus dem Chat"),
        draft_id=first["draft_id"],
        base_revision=1,
    )
    assert error.code == "revision_conflict"
    assert error.details == {"current_revision": 2}
    assert error.to_dict()["current_draft"]["readme_intro"] == "aus der App"
    assert store.get(first["draft_id"])["draft"]["readme_intro"] == "aus der App"


def test_update_without_base_revision_is_rejected(store):
    first = store.open_draft(draft())
    assert (
        code_of(store.open_draft, draft(), draft_id=first["draft_id"]).code
        == "invalid_draft"
    )
    assert code_of(store.open_draft, draft(), base_revision=1).code == "invalid_draft"
    assert (
        code_of(
            store.open_draft, draft(), draft_id=first["draft_id"], base_revision=True
        ).code
        == "invalid_draft"
    )


def test_unknown_or_malicious_ids(store):
    assert code_of(store.get, "doesnotexist1").code == "draft_not_found"
    for bad in ("../x", "a/b", "", "short", None, 5, "a" * 41):
        assert code_of(store.get, bad).code == "draft_not_found"
    assert (
        code_of(
            store.open_draft, draft(), draft_id="doesnotexist1", base_revision=1
        ).code
        == "draft_not_found"
    )


def test_app_update_result_shape(store):
    first = store.open_draft(draft())
    result = store.update_from_app(first["draft_id"], 1, draft(readme_intro="x"))
    assert set(result) == {"ok", "draft_id", "revision", "status"}
    assert store.get(first["draft_id"])["source"] == "app"


def test_inbox_lists_only_open_drafts_newest_first(store, clock):
    older = store.open_draft(draft())["draft_id"]
    clock.advance(minutes=1)
    newer = store.open_draft(draft(project_name="Daten Labor"))["draft_id"]
    clock.advance(minutes=1)
    gone = store.open_draft(draft(project_name="Weg damit"))["draft_id"]
    store.discard(gone)
    inbox = store.list_inbox()
    assert [entry["draft_id"] for entry in inbox] == [newer, older]
    assert inbox[0]["project_name"] == "Daten Labor"
    assert set(inbox[0]) == {
        "draft_id",
        "project_name",
        "revision",
        "status",
        "source",
        "updated_at",
        "changed_fields",
    }


def test_discard_and_locked_states(store):
    draft_id = store.open_draft(draft())["draft_id"]
    assert store.discard(draft_id) == {
        "ok": True,
        "draft_id": draft_id,
        "status": "discarded",
    }
    error = code_of(store.open_draft, draft(), draft_id=draft_id, base_revision=1)
    assert error.code == "draft_locked" and error.details == {"status": "discarded"}
    assert code_of(store.discard, draft_id).code == "draft_locked"


def test_life_cycle_blocks_changes_while_running(store):
    draft_id = store.open_draft(draft())["draft_id"]
    store.set_status(draft_id, "running")
    assert (
        code_of(store.open_draft, draft(), draft_id=draft_id, base_revision=1).code
        == "draft_locked"
    )
    assert code_of(store.discard, draft_id).code == "draft_locked"
    store.set_status(draft_id, "failed_resumable")
    store.set_status(draft_id, "running")
    store.set_status(draft_id, "completed")
    assert code_of(store.set_status, draft_id, "running").code == "draft_locked"


def test_open_drafts_expire(store, clock):
    draft_id = store.open_draft(draft())["draft_id"]
    clock.advance(days=8)
    assert store.list_inbox() == []
    assert store.get(draft_id)["status"] == "expired"
    assert (
        code_of(store.open_draft, draft(), draft_id=draft_id, base_revision=1).code
        == "draft_locked"
    )


def test_corrupt_file_is_treated_as_unknown(store, tmp_path):
    draft_id = store.open_draft(draft())["draft_id"]
    (tmp_path / "drafts" / f"{draft_id}.json").write_text("{not json", encoding="utf-8")
    assert code_of(store.get, draft_id).code == "draft_not_found"


def test_files_hold_plain_json_and_leave_no_temp_files(store, tmp_path):
    draft_id = store.open_draft(draft())["draft_id"]
    names = {path.name for path in (tmp_path / "drafts").iterdir()}
    assert names == {".lock", f"{draft_id}.json"}  # no ordering: ids may start with "-"
    assert (
        json.loads(
            (tmp_path / "drafts" / f"{draft_id}.json").read_text(encoding="utf-8")
        )["revision"]
        == 1
    )


def test_suggested_package_that_is_in_the_catalog_is_removed_with_a_hint(store):
    result = store.open_draft(draft(suggested_extra_packages=["Pandas>=2", "rich"]))
    assert result["warnings"] == [
        (
            "Package 'Pandas>=2' is in the catalog. Put 'pandas' into "
            "catalog_packages instead; it was removed from the suggestions."
        ),
        "Package 'rich' is not in the catalog and stays inactive.",
    ]
    stored = store.get(result["draft_id"])
    assert stored["draft"]["suggested_extra_packages"] == ["rich"]
