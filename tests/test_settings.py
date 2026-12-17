import pytest
import yaml

from rib.errors import RibError
from rib.settings import (
    default_settings,
    load_settings,
    save_settings,
    validate_settings,
)


def code_of(call, *args):
    with pytest.raises(RibError) as error:
        call(*args)
    return error.value.code


def test_missing_file_gives_defaults(tmp_path):
    assert load_settings(tmp_path / "local.yaml") == default_settings()
    assert default_settings()["language"] == "en"


def test_save_creates_folders_and_round_trips(tmp_path):
    path = tmp_path / "a" / "b" / "local.yaml"
    saved = save_settings({"language": "de", "editor": "code"}, path)
    assert saved["language"] == "de" and saved["editor"] == "code"
    assert load_settings(path) == saved
    assert saved["project_root"] == "~/Developer"


def test_save_merges_with_stored_values(tmp_path):
    path = tmp_path / "local.yaml"
    save_settings({"language": "de"}, path)
    save_settings({"editor": "cursor"}, path)
    stored = load_settings(path)
    assert stored["language"] == "de" and stored["editor"] == "cursor"


def test_invalid_values_are_rejected_and_nothing_is_written(tmp_path):
    path = tmp_path / "local.yaml"
    assert code_of(save_settings, {"language": "fr"}, path) == "invalid_settings"
    assert code_of(save_settings, {"editor": "notepad"}, path) == "invalid_settings"
    assert not path.exists()


@pytest.mark.parametrize(
    "bad",
    [
        {"language": "fr"},
        {"editor": "vim"},
        {"default_apps": ["rm"]},
        {"default_apps": ["warp", "warp"]},
        {"python_versions": []},
        {"python_versions": ["latest"]},
        {"project_root": ""},
        {"project_root": "relative/path"},
        {"project_root": 5},
        {"unknown": 1},
    ],
)
def test_validation_rules(bad):
    assert code_of(validate_settings, bad) == "invalid_settings"


def test_not_an_object():
    assert code_of(validate_settings, ["x"]) == "invalid_settings"


def test_broken_yaml_is_a_clean_error(tmp_path):
    path = tmp_path / "local.yaml"
    path.write_text("language: [unclosed\n", encoding="utf-8")
    assert code_of(load_settings, path) == "invalid_settings"


def test_yaml_cannot_run_code(tmp_path):
    path = tmp_path / "local.yaml"
    path.write_text(
        "language: !!python/object/apply:os.system ['echo hi']\n", encoding="utf-8"
    )
    assert code_of(load_settings, path) == "invalid_settings"


def test_no_temp_files_are_left_behind(tmp_path):
    path = tmp_path / "local.yaml"
    save_settings({"language": "de"}, path)
    assert [item.name for item in tmp_path.iterdir()] == ["local.yaml"]
    assert yaml.safe_load(path.read_text(encoding="utf-8"))["language"] == "de"
