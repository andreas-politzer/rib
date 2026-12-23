"""Moving a listed project to the trash (docs/contract.md, section 5.16)."""

import unicodedata
from pathlib import Path

import pytest
from test_projects import call, make_project

from rib import trash
from rib.state import (
    ADDED_PROJECTS,
    HIDDEN_PROJECTS,
    KNOWN_PROJECTS,
    load_paths,
    remember_path,
)


def project(root, name="Alpha"):
    return make_project(root / name, name)


def delete(engine, folder, name=None):
    return call(
        engine,
        "delete_project",
        path=str(folder),
        confirm_name=folder.name if name is None else name,
    )


def preview(engine, folder):
    return call(engine, "project_delete_preview", path=str(folder))


def listed(engine):
    return [item["path"] for item in call(engine, "list_projects")["projects"]]


def add(engine, folder):
    reply = call(engine, "add_project", path=str(folder))
    assert reply["ok"] is True
    return reply


# --- the normal way ----------------------------------------------------------------


def test_the_folder_moves_to_the_trash_and_leaves_the_list(engine, root, tmp_path):
    folder = project(root)
    (folder / "work.txt").write_text("keep me", "utf-8")
    reply = delete(engine, folder)
    assert reply["ok"] is True and reply["trashed"] is True and reply["name"] == "Alpha"
    assert not folder.exists()
    assert (tmp_path / "bin" / "Alpha" / "work.txt").read_text("utf-8") == "keep me"
    assert listed(engine) == []


def test_the_project_leaves_all_stored_lists(engine, root, tmp_path):
    folder = tmp_path / "elsewhere" / "Beta"
    make_project(folder, "Beta")
    add(engine, folder)
    for key in (KNOWN_PROJECTS, HIDDEN_PROJECTS):
        remember_path(engine.state_path, key, str(folder.resolve()))
    assert delete(engine, folder)["trashed"] is True
    for key in (ADDED_PROJECTS, KNOWN_PROJECTS, HIDDEN_PROJECTS):
        assert load_paths(engine.state_path, key) == []


def test_the_preview_writes_nothing_and_reports_the_git_state(engine, root):
    folder = project(root)
    reply = preview(engine, folder)
    assert reply["ok"] is True and reply["name"] == "Alpha" and reply["blocked"] is None
    assert reply["path"] == str(folder.resolve())
    assert folder.exists() and listed(engine) == [str(folder.resolve())]
    # Git did not answer in this test: unknown, never "clean"
    assert reply["git"]["dirty"] is None and reply["git"]["ahead"] is None


def test_a_second_delete_finds_nothing(engine, root):
    folder = project(root)
    assert delete(engine, folder)["trashed"] is True
    assert delete(engine, folder)["code"] == "project_not_found"


# --- the typed name ----------------------------------------------------------------


@pytest.mark.parametrize("typed", ["alpha", "Alph", "Alpha ", "", None, 7])
def test_a_wrong_name_moves_nothing(engine, root, typed):
    folder = project(root)
    reply = call(engine, "delete_project", path=str(folder), confirm_name=typed)
    assert reply["code"] == "name_mismatch"
    assert folder.exists() and listed(engine) == [str(folder.resolve())]


def test_the_name_must_be_sent_at_all(engine, root):
    folder = project(root)
    reply = call(engine, "delete_project", path=str(folder))
    assert reply["code"] == "name_mismatch" and folder.exists()


def test_the_same_text_in_another_unicode_form_counts(engine, root):
    name = "Caf\u00e9"
    folder = make_project(root / unicodedata.normalize("NFD", name), name)
    assert delete(engine, folder, unicodedata.normalize("NFC", name))["trashed"]


# --- only listed projects ----------------------------------------------------------


@pytest.mark.parametrize("path", ["relative/Alpha", "", "/does/not/exist", "\0"])
def test_a_path_that_is_not_in_the_list_is_not_found(engine, root, path):
    project(root)
    reply = call(engine, "delete_project", path=path, confirm_name="Alpha")
    assert reply["code"] in {"project_not_found", "invalid_request"}


def test_a_folder_that_only_looks_like_a_listed_one_is_not_found(engine, root):
    project(root)
    other = root / "Gamma"
    other.mkdir()  # no manifest, no git: not a project
    assert delete(engine, other)["code"] == "project_not_found"
    assert other.exists()


def test_a_name_that_starts_like_another_project_does_not_touch_it(engine, root):
    first, second = project(root, "rib"), project(root, "rib-tests")
    assert delete(engine, first)["trashed"] is True
    assert second.exists() and listed(engine) == [str(second.resolve())]


# --- links -------------------------------------------------------------------------


def test_a_project_folder_that_is_a_link_is_refused(engine, root, tmp_path):
    real = make_project(tmp_path / "real" / "Alpha", "Alpha")
    link = tmp_path / "linked"
    link.symlink_to(real, target_is_directory=True)
    remember_path(engine.state_path, ADDED_PROJECTS, str(link))
    reply = delete(engine, real, "Alpha")
    assert reply["code"] == "delete_blocked"
    assert reply["details"]["reason"] == "linked"
    assert real.exists()


def test_a_link_in_a_part_of_the_path_is_refused(engine, root, tmp_path):
    real_parent = tmp_path / "real_parent"
    make_project(real_parent / "Alpha", "Alpha")
    (tmp_path / "via").symlink_to(real_parent, target_is_directory=True)
    remember_path(engine.state_path, ADDED_PROJECTS, str(tmp_path / "via" / "Alpha"))
    reply = delete(engine, real_parent / "Alpha", "Alpha")
    assert reply["code"] == "delete_blocked"
    assert reply["details"]["reason"] == "linked"
    assert (real_parent / "Alpha").exists()


def test_a_link_in_the_search_folder_is_refused(engine, root):
    real = project(root, "zreal")
    (root / "alink").symlink_to(real, target_is_directory=True)
    reply = delete(engine, real, "zreal")
    assert reply["details"]["reason"] == "linked" and real.exists()


def test_a_link_that_leads_out_of_the_search_folder_is_not_listed(
    engine, root, tmp_path
):
    outside = make_project(tmp_path / "outside" / "Alpha", "Alpha")
    (root / "escape").symlink_to(outside, target_is_directory=True)
    assert listed(engine) == []
    reply = call(
        engine, "delete_project", path=str(root / "escape"), confirm_name="escape"
    )
    assert reply["code"] == "project_not_found" and outside.exists()


# --- places that must never go ------------------------------------------------------


def test_the_search_folder_itself_is_protected(engine, root):
    make_project(root, "Root")
    add(engine, root)
    reply = delete(engine, root)
    assert reply["details"]["reason"] == "protected" and root.exists()


def test_the_home_folder_is_protected(engine, tmp_path):
    make_project(tmp_path, "Home")
    add(engine, tmp_path)
    reply = delete(engine, tmp_path)
    assert reply["details"]["reason"] == "protected" and tmp_path.exists()


def test_a_folder_holding_rib_data_is_protected(engine, tmp_path):
    data = tmp_path / "data"
    make_project(data, "Data")
    add(engine, data)
    reply = delete(engine, data)
    assert reply["details"]["reason"] == "protected" and data.exists()


def test_a_folder_that_contains_a_listed_project_is_refused(engine, root):
    outer = project(root, "Outer")
    inner = make_project(outer / "Inner", "Inner")
    add(engine, inner)
    reply = delete(engine, outer)
    assert reply["details"]["reason"] == "contains_projects"
    assert outer.exists() and inner.exists()


def test_a_project_on_another_drive_is_refused(engine, root, monkeypatch, tmp_path):
    folder = project(root)
    home = tmp_path
    monkeypatch.setattr(trash, "_device", lambda path: 1 if path == home else 2)
    reply = delete(engine, folder)
    assert reply["details"]["reason"] == "other_drive" and folder.exists()


def test_an_unreadable_drive_number_counts_as_another_drive(engine, root, monkeypatch):
    folder = project(root)
    monkeypatch.setattr(trash, "_device", lambda path: None)
    assert delete(engine, folder)["details"]["reason"] == "other_drive"


def test_the_preview_says_why_it_is_blocked_and_skips_git(engine, root, tools):
    make_project(root, "Root")
    add(engine, root)
    reply = preview(engine, root)
    assert reply["blocked"] == "protected" and reply["git"] is None
    assert not [c for c in tools.commands if c[0] == "git"]


# --- the check happens again at the moment of the action ----------------------------


def test_a_project_that_moved_after_the_preview_is_not_found(engine, root, tmp_path):
    folder = project(root)
    assert preview(engine, folder)["blocked"] is None
    folder.rename(tmp_path / "Moved")
    assert delete(engine, folder)["code"] == "project_not_found"
    assert (tmp_path / "Moved").exists()


def test_a_project_that_gets_a_neighbour_inside_after_the_preview_is_refused(
    engine, root
):
    outer = project(root, "Outer")
    assert preview(engine, outer)["blocked"] is None
    add(engine, make_project(outer / "Inner", "Inner"))
    assert delete(engine, outer)["details"]["reason"] == "contains_projects"
    assert outer.exists()


def test_a_folder_replaced_by_a_link_after_the_preview_is_refused(
    engine, root, tmp_path
):
    folder = project(root)
    victim = make_project(tmp_path / "victim", "Victim")
    assert preview(engine, folder)["blocked"] is None
    folder.rename(tmp_path / "parked")
    folder.symlink_to(victim, target_is_directory=True)
    reply = delete(engine, folder)
    assert reply["code"] in {"project_not_found", "delete_blocked"}
    assert victim.exists() and (tmp_path / "parked").exists()


# --- failures ----------------------------------------------------------------------


def test_a_failing_trash_leaves_everything_in_place(engine, root):
    folder = project(root)
    (folder / "work.txt").write_text("keep me", "utf-8")

    def broken(path):
        raise OSError("no trash here")

    engine.trasher = broken
    reply = delete(engine, folder)
    assert reply["code"] == "trash_failed"
    assert reply["details"]["reason"] == "OSError"
    assert (folder / "work.txt").read_text("utf-8") == "keep me"
    assert listed(engine) == [str(folder.resolve())]


def test_a_trash_that_reports_success_but_moved_nothing_is_a_failure(engine, root):
    folder = project(root)
    engine.trasher = lambda path: None
    reply = delete(engine, folder)
    assert reply["code"] == "trash_failed"
    assert reply["details"]["reason"] == "not_moved"
    assert folder.exists() and listed(engine) == [str(folder.resolve())]


def test_an_error_after_the_folder_is_gone_is_uncertain_not_failed(
    engine, root, tmp_path
):
    folder = project(root)

    def half(path):
        path.rename(tmp_path / "somewhere")
        raise OSError("lost the receipt")

    engine.trasher = half
    reply = delete(engine, folder)
    assert reply["code"] == "trash_uncertain"
    assert listed(engine) == [] and (tmp_path / "somewhere").exists()


def test_the_default_trash_is_the_system_trash(monkeypatch, tmp_path):
    import send2trash

    seen = []
    monkeypatch.setattr(send2trash, "send2trash", seen.append)
    trash.system_trash(tmp_path / "Alpha")
    assert seen == [str(tmp_path / "Alpha")]


def test_nothing_in_rib_deletes_for_good():
    source = (Path(trash.__file__)).read_text("utf-8")
    assert "rmtree" not in source and ".unlink(" not in source
    assert "os.remove" not in source and "rmdir" not in source


def test_the_mock_answers_have_the_fields_of_the_engine(engine, root, tmp_path):
    import json

    mock = json.loads(
        (Path(__file__).parent.parent / "docs" / "mock_responses.json").read_text(
            "utf-8"
        )
    )["app"]

    def fields(answer):
        return set(answer) - {"_mock", "v", "id", "type"}

    folder = project(root)
    real = preview(engine, folder)
    make_project(root, "Root")
    add(engine, root)
    blocked = preview(engine, root)
    gone = delete(engine, folder)
    assert fields(mock["project_delete_preview"]) == fields(real)
    assert fields(mock["project_delete_preview_blocked"]) == fields(blocked)
    assert set(mock["project_delete_preview"]["git"]) == set(real["git"])
    assert fields(mock["delete_project_result"]) == fields(gone)
    assert mock["project_delete_preview"]["blocked"] is None
    assert mock["project_delete_preview_blocked"]["blocked"] in trash.BLOCKERS
    assert mock["project_delete_preview_blocked"]["git"] is None
