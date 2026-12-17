import pytest

from rib.errors import RibError
from rib.names import derive_names, derive_slug


def test_basic_names():
    names = derive_names("Mein Tool")
    assert names.slug == "mein-tool"
    assert names.folder == "mein-tool"
    assert names.package == "mein_tool"
    assert names.repo == "mein-tool"


def test_umlauts_and_sharp_s():
    assert derive_slug("Größe & Übung") == "groesse-uebung"
    assert derive_slug("ÄÖÜ Test") == "aeoeue-test"
    assert derive_slug("Straße") == "strasse"


def test_separators_collapse_and_trim():
    assert derive_slug("  a___b!!c  ") == "a-b-c"
    assert derive_slug("--x--y--") == "x-y"


def test_other_accents_become_separators():
    # The contract only rewrites ä, ö, ü and ß. Everything else outside a-z0-9 is a separator.
    assert derive_slug("Café Bar") == "caf-bar"


@pytest.mark.parametrize("name", ["x", "1abc", "!!!", "", "a" * 51, "   "])
def test_invalid_names(name):
    with pytest.raises(RibError) as error:
        derive_slug(name)
    assert error.value.code == "invalid_name"


def test_length_limits_are_inclusive():
    assert derive_slug("ab") == "ab"
    assert derive_slug("a" * 50) == "a" * 50


def test_non_text_is_invalid_name():
    with pytest.raises(RibError) as error:
        derive_slug(123)  # ty: ignore[invalid-argument-type]
    assert error.value.code == "invalid_name"


@pytest.mark.parametrize("name", ["test", "Src", "json", "os", "class", "pip"])
def test_reserved_package_names(name):
    with pytest.raises(RibError) as error:
        derive_names(name)
    assert error.value.code == "reserved_name"


def test_rib_itself_is_fine():
    assert derive_names("Rib").package == "rib"


def test_to_dict():
    assert derive_names("Mein Tool").to_dict() == {
        "slug": "mein-tool",
        "folder": "mein-tool",
        "package": "mein_tool",
        "repo": "mein-tool",
    }
