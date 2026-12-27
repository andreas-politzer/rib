"""The hint for a newer Rib (docs/contract.md, section 5.17)."""

import json
import ssl
import urllib.request
from pathlib import Path

import pytest
from test_projects import call

from rib import update
from rib.state import load_dismissed_update


def answering(tag="v0.16.0", **extra):
    seen = []

    def fetcher(url, user_agent):
        seen.append((url, user_agent))
        return json.dumps({"tag_name": tag, **extra}).encode()

    fetcher.seen = seen
    return fetcher


def check(engine, fetcher, **fields):
    engine.update_fetcher = fetcher
    return call(engine, "check_update", **fields)


def test_a_newer_release_is_reported_with_its_own_page(engine):
    reply = check(engine, answering("v0.16.0"))
    assert reply["checked"] is True and reply["newer"] is True
    assert reply["current"] == "0.15.0" and reply["latest"] == "0.16.0"
    assert reply["url"] == f"https://github.com/{update.SOURCE}/releases/tag/v0.16.0"
    assert reply["dismissed"] is False


@pytest.mark.parametrize("tag", ["v0.15.0", "0.15.0", "v0.14.9", "v0.9.0"])
def test_the_same_or_an_older_release_is_not_newer(engine, tag):
    reply = check(engine, answering(tag))
    assert reply["checked"] is True and reply["newer"] is False
    assert reply["url"] is None and reply["dismissed"] is False


def test_versions_compare_as_numbers_not_as_text(engine):
    assert check(engine, answering("v0.100.0"))["newer"] is True
    engine.version = lambda: "0.100.0"
    assert check(engine, answering("v0.20.0"))["newer"] is False


def test_the_request_is_one_fixed_address_with_a_neutral_user_agent(engine):
    fetcher = answering()
    check(engine, fetcher)
    assert fetcher.seen == [(update.RELEASES_URL, "Rib/0.15.0")]
    assert update.RELEASES_URL.startswith("https://api.github.com/repos/")


def test_the_link_comes_from_the_tag_never_from_the_answer(engine):
    fetcher = answering("v0.16.0", html_url="https://evil.example/download")
    assert check(engine, fetcher)["url"].startswith("https://github.com/")


@pytest.mark.parametrize(
    "fetcher",
    [
        lambda url, agent: (_ for _ in ()).throw(OSError("offline")),
        lambda url, agent: (_ for _ in ()).throw(TimeoutError()),
        lambda url, agent: b"not json",
        lambda url, agent: b"[1, 2]",
        lambda url, agent: b'{"tag_name": 7}',
        lambda url, agent: b'{"tag_name": "nightly"}',
        lambda url, agent: b'{"tag_name": "v1.0.0-rc1"}',
        lambda url, agent: b'{"tag_name": "v9.0.0", "prerelease": true}',
        lambda url, agent: b'{"tag_name": "v9.0.0", "draft": true}',
    ],
)
def test_every_doubt_means_not_checked_and_never_an_error(engine, fetcher):
    reply = check(engine, fetcher)
    assert reply["type"] == "result" and reply["ok"] is True
    assert reply["checked"] is False and reply["newer"] is False
    assert reply["latest"] is None and reply["url"] is None


@pytest.mark.parametrize("version", [None, "dev", "0.15", "0.15.0.dev1"])
def test_an_installed_version_that_cannot_be_compared_means_not_checked(
    engine, version
):
    engine.version = lambda: version
    fetcher = answering("v9.0.0")
    reply = check(engine, fetcher)
    assert reply["checked"] is False and reply["newer"] is False
    assert fetcher.seen == []


def test_the_switch_off_means_no_request_at_all(engine):
    call(engine, "save_settings", check_updates=False)
    fetcher = answering()
    reply = check(engine, fetcher)
    assert reply["checked"] is False and fetcher.seen == []


def test_a_manual_check_ignores_the_switch(engine):
    call(engine, "save_settings", check_updates=False)
    reply = check(engine, answering("v0.16.0"), manual=True)
    assert reply["checked"] is True and reply["newer"] is True


def test_manual_must_be_true_or_false(engine):
    reply = check(engine, answering(), manual="yes")
    assert reply["code"] == "invalid_request"


def test_the_switch_is_on_by_default_and_must_be_a_boolean(engine):
    assert call(engine, "get_settings")["check_updates"] is True
    reply = call(engine, "save_settings", check_updates="no")
    assert reply["code"] == "invalid_settings"
    assert reply["details"]["field"] == "check_updates"


def test_skipping_a_version_hides_exactly_that_one(engine):
    reply = call(engine, "dismiss_update", version="v0.16.0")
    assert reply["dismissed"] is True and reply["version"] == "0.16.0"
    assert load_dismissed_update(engine.state_path) == "0.16.0"
    assert check(engine, answering("v0.16.0"))["dismissed"] is True
    again = check(engine, answering("v0.17.0"))
    assert again["newer"] is True and again["dismissed"] is False


@pytest.mark.parametrize("version", ["", "latest", "1.2", None, 7])
def test_skipping_needs_a_release_number(engine, version):
    fields = {} if version is None else {"version": version}
    reply = call(engine, "dismiss_update", **fields)
    assert reply["code"] == "invalid_request"
    assert load_dismissed_update(engine.state_path) is None


def test_the_real_request_refuses_any_other_address(monkeypatch):
    def boom(*args, **kwargs):
        raise AssertionError("must not be reached")

    monkeypatch.setattr(urllib.request, "urlopen", boom)
    with pytest.raises(ValueError):
        update.fetch_release("https://evil.example/x", "Rib/1")
    with pytest.raises(ValueError):
        update.fetch_release("http://api.github.com/x", "Rib/1")


def test_the_real_request_sends_only_the_agent_and_reads_a_limited_answer(
    monkeypatch,
):
    seen = {}

    class Answer:
        def __enter__(self):
            return self

        def __exit__(self, *args):
            return False

        def read(self, limit):
            seen["limit"] = limit
            return b"{}"

    def fake(request, timeout, context):
        seen["headers"] = dict(request.header_items())
        seen["timeout"] = timeout
        seen["context"] = context
        return Answer()

    monkeypatch.setattr(urllib.request, "urlopen", fake)
    assert update.fetch_release(update.RELEASES_URL, "Rib/0.15.0") == b"{}"
    assert seen["timeout"] == update.TIMEOUT_SECONDS
    assert seen["limit"] == update.MAX_BYTES
    assert seen["context"].verify_mode == ssl.CERT_REQUIRED
    assert seen["context"].check_hostname
    assert set(seen["headers"]) == {"User-agent", "Accept"}
    assert seen["headers"]["User-agent"] == "Rib/0.15.0"


@pytest.mark.skipif(
    not any(Path(path).is_file() for path in update.CA_FILES),
    reason="this system keeps no certificate file",
)
def test_certificates_are_found_even_where_openssl_looks_nowhere(monkeypatch):
    monkeypatch.setenv("SSL_CERT_FILE", "/nowhere/cert.pem")
    monkeypatch.setenv("SSL_CERT_DIR", "/nowhere")

    assert update.tls_context().get_ca_certs()


def test_the_fixture_never_reaches_the_network(engine):
    with pytest.raises(OSError):
        engine.update_fetcher("https://api.github.com/x", "Rib/1")


def test_a_plain_engine_uses_the_real_request_and_the_installed_version(tmp_path):
    from rib.engine import Engine
    from rib.manifest import rib_version

    plain = Engine(settings_path=tmp_path / "local.yaml")
    assert plain.update_fetcher is update.fetch_release
    assert plain.version is rib_version


def test_the_mock_answers_have_the_fields_of_the_engine(engine):
    mock = json.loads(
        (Path(__file__).parent.parent / "docs" / "mock_responses.json").read_text(
            "utf-8"
        )
    )["app"]

    def fields(answer):
        return set(answer) - {"_mock", "v", "id", "type", "ok"}

    newer = check(engine, answering("v0.16.0"))
    current = check(engine, answering("v0.15.0"))
    unchecked = check(engine, answering("nightly"))
    skipped = call(engine, "dismiss_update", version="0.16.0")
    for name, real in (
        ("check_update_newer", newer),
        ("check_update_current", current),
        ("check_update_unchecked", unchecked),
        ("dismiss_update_result", skipped),
    ):
        assert fields(mock[name]) == fields(real), name
    assert mock["check_update_newer"]["newer"] is True
    assert mock["check_update_current"]["newer"] is False
    assert mock["check_update_unchecked"]["checked"] is False
    assert set(mock["get_settings"]) - {"_mock"} == set(
        call(engine, "get_settings")
    ) - {
        "v",
        "id",
        "type",
        "ok",
    }
