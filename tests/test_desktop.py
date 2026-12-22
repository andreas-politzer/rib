"""The desktop part (Tauri): rules of the draft, names, messages."""

import pytest

from rib.draft import validate_draft
from rib.errors import RibError
from rib.messages import catalog
from rib.names import crate_name, default_desktop_identifier


def draft(**changes):
    base = {"project_name": "Mein Tool", "ecosystems": ["frontend", "desktop"]}
    return {**base, **changes}


def failure(value):
    with pytest.raises(RibError) as error:
        validate_draft(value)
    return error.value


def test_the_desktop_part_needs_the_frontend():
    for parts in (["desktop"], ["python", "desktop"]):
        error = failure(draft(ecosystems=parts))
        assert error.code == "invalid_draft"
        assert error.details["reason_key"] == "draft.desktop_needs_frontend"


def test_the_desktop_part_comes_after_python_and_frontend():
    result = validate_draft(draft(ecosystems=["desktop", "frontend", "python"]))
    assert result["ecosystems"] == ["python", "frontend", "desktop"]


def test_the_identifier_is_derived_from_the_name():
    result = validate_draft(draft())
    assert result["template_options"]["desktop_identifier"] == "com.example.mein-tool"
    assert default_desktop_identifier("mein-tool") == "com.example.mein-tool"


def test_an_empty_identifier_means_the_derived_one():
    options = {"desktop_identifier": ""}
    result = validate_draft(draft(template_options=options))
    assert result["template_options"]["desktop_identifier"] == "com.example.mein-tool"


def test_a_given_identifier_is_kept():
    options = {"desktop_identifier": "org.meine-firma.tool"}
    result = validate_draft(draft(template_options=options))
    assert result["template_options"]["desktop_identifier"] == "org.meine-firma.tool"


@pytest.mark.parametrize(
    "bad",
    [
        "com.tauri.dev",  # the default that `tauri build` refuses
        "tool",  # one part only
        "Com.Example.Tool",  # upper case
        "com..tool",
        ".com.tool",
        "com.tool.",
        "com.1firma.tool",  # a part starting with a digit
        "com.-firma.tool",
        "com.firma-.tool",
        "com.meine firma.tool",
        "com.firma_x.tool",  # underscore is not allowed
        "com.fírma.tool",
    ],
)
def test_a_bad_identifier_is_refused(bad):
    error = failure(draft(template_options={"desktop_identifier": bad}))
    assert error.details["reason_key"] == "draft.desktop_identifier_invalid"


def test_too_long_an_identifier_is_refused():
    long = "com." + "a" * 100
    assert failure(draft(template_options={"desktop_identifier": long})).code


def test_an_identifier_without_the_desktop_part_is_refused():
    value = {
        "project_name": "Mein Tool",
        "ecosystems": ["frontend"],
        "template_options": {"desktop_identifier": "com.example.x"},
    }
    assert failure(value).details["reason_key"] == "draft.option_needs_desktop"


def test_without_the_desktop_part_there_is_no_identifier():
    result = validate_draft({"project_name": "Mein Tool", "ecosystems": ["frontend"]})
    assert result["template_options"]["desktop_identifier"] is None


def test_the_folder_src_tauri_is_reserved_when_it_would_sit_in_the_root():
    assert failure(draft(folders=["src-tauri"])).details["field"] == "folders"
    with_python = draft(
        ecosystems=["python", "frontend", "desktop"], folders=["src-tauri"]
    )
    assert validate_draft(with_python)["folders"] == ["src-tauri"]


@pytest.mark.parametrize(
    ("slug", "crate"),
    [
        ("mein-tool", "mein_tool"),
        ("tool", "tool"),
        ("type", "app_type"),  # a Rust keyword
        ("loop", "app_loop"),
        ("core", "app_core"),  # taken by the standard library
        ("test", "app_test"),
        ("build", "app_build"),  # a folder name of Cargo
        ("my-type", "my_type"),
    ],
)
def test_the_crate_name_is_a_valid_rust_name(slug, crate):
    assert crate_name(slug) == crate
    assert crate.isidentifier()


def test_every_message_of_the_desktop_part_exists_in_both_languages():
    for key in (
        "draft.desktop_needs_frontend",
        "draft.option_needs_desktop",
        "draft.desktop_identifier_invalid",
    ):
        assert catalog()["en"][key] and catalog()["de"][key]
