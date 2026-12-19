from rib import catalog
from rib.frontend import at_least, parse_version


def test_versions_are_read_from_the_usual_outputs():
    assert parse_version("v22.12.0\n") == (22, 12, 0)
    assert parse_version("10.9.2") == (10, 9, 2)
    assert parse_version("v22.12") == (22, 12, 0)
    assert parse_version("not a version") is None


def test_comparing_versions():
    assert at_least("v22.12.0", "22.12.0") is True
    assert at_least("v22.11.9", "22.12.0") is False
    assert at_least("v24.0.0", "22.12.0") is True
    assert at_least("v20.19.0", "22.12.0") is False
    assert at_least("garbage", "22.12.0") is None


def test_the_minimum_node_comes_from_the_catalog():
    assert catalog.node_min("react") == "22.12.0"
