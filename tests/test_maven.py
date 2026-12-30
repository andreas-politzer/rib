"""Java and Kotlin packages from Maven Central (contract 1.13)."""

import urllib.error

import pytest

from rib import catalog, maven, packages, suggest

LIST = b"""<metadata><versioning><release>2.0.0-M1</release><versions>
<version>1.9.0</version><version>1.10.0</version><version>2.0.0-M1</version>
</versions></versioning></metadata>"""


def answer(url):
    assert url == maven.REPOSITORY + "com/example/lib/maven-metadata.xml"
    return LIST


def not_there(url):
    raise urllib.error.HTTPError(url, 404, "Not Found", None, None)


def offline(url):
    raise OSError("no network")


def test_the_newest_finished_release_is_chosen():
    assert maven.pinned("com.example:lib", answer) == "com.example:lib:1.10.0"
    assert maven.pinned("com.example:lib:1.9.0", offline) == "com.example:lib:1.9.0"


def test_missing_only_when_certain():
    assert maven.missing("com.example:lib", not_there)
    assert maven.missing("com.example:lib:7.0", answer)
    assert not maven.missing("com.example:lib:1.9.0", answer)
    assert not maven.missing("com.example:lib", offline)
    assert maven.pinned("com.example:lib", offline) is None


@pytest.mark.parametrize(
    "requirement",
    ["guava", 'a.b:c:1.0")', "a.b:c:${x}", "-a:b", "a:b:c:d", "https://x.y:z"],
)
def test_only_plain_coordinates_are_accepted(requirement):
    assert not packages.valid_extra("java", requirement)


def test_names_compare_without_the_version():
    assert packages.valid_extra("kotlin", "io.mockk:mockk:1.14.13")
    assert packages.base_name("java", "a.b:Lib:1.0") == "a.b:Lib"


@pytest.mark.parametrize("language", ["java", "kotlin"])
def test_the_catalog_and_the_name_hints(language):
    ids = catalog.catalog_names(language)
    assert len(ids) == 11
    assert all(packages.belongs(item, language) for item in ids.values())
    assert suggest.complete("picocl", language=language) == ["info.picocli:picocli"]
