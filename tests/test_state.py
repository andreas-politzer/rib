"""`state.yaml` keeps several values; one write must never wipe another."""

import yaml

from rib import state


def read(path):
    return yaml.safe_load(path.read_text(encoding="utf-8"))


def test_saving_the_last_parent_keeps_the_project_lists(tmp_path):
    path = tmp_path / "state.yaml"
    state.remember_path(path, state.KNOWN_PROJECTS, "/a/one")
    state.save_paths(path, state.HIDDEN_PROJECTS, ["/a/one"])
    state.save_last_parent(path, tmp_path / "Developer")
    assert read(path) == {
        "known_projects": ["/a/one"],
        "hidden_projects": ["/a/one"],
        "last_parent": str(tmp_path / "Developer"),
    }


def test_remembering_a_project_keeps_the_last_parent(tmp_path):
    path = tmp_path / "state.yaml"
    state.save_last_parent(path, tmp_path)
    state.remember_path(path, state.KNOWN_PROJECTS, "/a/one")
    assert state.load_last_parent(path) == str(tmp_path)
    assert state.load_paths(path, state.KNOWN_PROJECTS) == ["/a/one"]


def test_a_path_is_listed_once(tmp_path):
    path = tmp_path / "state.yaml"
    for _ in range(3):
        state.remember_path(path, state.ADDED_PROJECTS, "/a/one")
    state.remember_path(path, state.ADDED_PROJECTS, "/a/two")
    assert state.load_paths(path, state.ADDED_PROJECTS) == ["/a/one", "/a/two"]


def test_other_keys_in_the_file_survive_a_write(tmp_path):
    path = tmp_path / "state.yaml"
    path.write_text("future_value: 7\nlast_parent: /x\n", encoding="utf-8")
    state.remember_path(path, state.KNOWN_PROJECTS, "/a/one")
    assert read(path)["future_value"] == 7


def test_wrong_types_in_the_file_are_ignored(tmp_path):
    path = tmp_path / "state.yaml"
    path.write_text(
        "known_projects: [/ok, 3, '', null, {a: 1}]\nhidden_projects: nope\n",
        encoding="utf-8",
    )
    assert state.load_paths(path, state.KNOWN_PROJECTS) == ["/ok"]
    assert state.load_paths(path, state.HIDDEN_PROJECTS) == []


def test_a_file_that_cannot_be_read_counts_as_empty_and_is_replaced(tmp_path):
    path = tmp_path / "state.yaml"
    path.write_text("known_projects: [unclosed\n", encoding="utf-8")
    assert state.load_paths(path, state.KNOWN_PROJECTS) == []
    state.remember_path(path, state.KNOWN_PROJECTS, "/a/one")
    assert state.load_paths(path, state.KNOWN_PROJECTS) == ["/a/one"]


def test_a_missing_file_is_fine(tmp_path):
    path = tmp_path / "none" / "state.yaml"
    assert state.load_last_parent(path) is None
    assert state.load_paths(path, state.KNOWN_PROJECTS) == []
