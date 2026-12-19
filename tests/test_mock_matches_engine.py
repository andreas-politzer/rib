"""The mock data for the frontend must not drift away from the engine's real texts."""

import json
import re
from pathlib import Path

from rib.messages import catalog

MOCK = json.loads(
    (Path(__file__).parent.parent / "docs" / "mock_responses.json").read_text(
        encoding="utf-8"
    )
)
PLACEHOLDER = re.compile(r"\{(\w+)\}")


def test_review_items_use_known_keys_and_params():
    en = catalog()["en"]
    for name in (
        "check_draft_ok",
        "check_draft_addons",
        "check_draft_warning",
        "check_draft_error",
        "check_draft_docker_hub",
        "check_draft_docker_not_running",
    ):
        page = MOCK["app"][name]
        assert "blocking_item" in page
        for item in page["items"]:
            assert item["key"] in en, item["key"]
            assert set(item["params"]) == set(PLACEHOLDER.findall(en[item["key"]])), (
                item["key"]
            )
            assert item["label"] == en[f"label.{item['id']}"]


def test_blocking_item_points_to_a_red_item():
    for name in (
        "check_draft_ok",
        "check_draft_addons",
        "check_draft_warning",
        "check_draft_error",
        "check_draft_docker_hub",
        "check_draft_docker_not_running",
    ):
        page = MOCK["app"][name]
        red = [item["id"] for item in page["items"] if item["status"] == "error"]
        assert page["blocking_item"] == (red[0] if red else None)
        assert page["can_generate"] is (not red)


def test_catalog_texts_are_bilingual_in_the_app_and_english_in_the_mcp():
    for entry in MOCK["app"]["get_options"]["catalog"]:
        assert set(entry["reason"]) == {"en", "de"}
        assert set(entry["area"]) == {"en", "de"}
    for entry in MOCK["mcp"]["get_template_options"]["catalog"]:
        assert isinstance(entry["reason"], str)


def test_settings_have_a_language_with_english_default():
    assert MOCK["app"]["get_settings"]["language"] == "en"
    assert MOCK["app"]["get_options"]["default_language"] == "en"


def test_the_frontend_pages_use_known_keys_and_params():
    en = catalog()["en"]
    names = [name for name in MOCK["app"] if name.startswith("check_draft_frontend")]
    assert "check_draft_frontend_addons" in names
    for name in names:
        for item in MOCK["app"][name]["items"]:
            assert item["key"] in en, item["key"]
            assert set(item["params"]) == set(PLACEHOLDER.findall(en[item["key"]])), (
                item["key"]
            )
            assert item["label"] == en[f"label.{item['id']}"]


def test_the_mock_frontend_addons_are_the_real_ones():
    from rib import catalog as real

    real_addons = real._data()["frontend_addons"]
    assert MOCK["app"]["get_options"]["frontend_addons"] == real_addons
    assert MOCK["app"]["get_options"]["defaults"]["frontend_addons"] == []
    chat = MOCK["mcp"]["get_template_options"]["frontend_addons"]
    assert [entry["id"] for entry in chat] == [entry["id"] for entry in real_addons]
    assert all(isinstance(entry["label"], str) for entry in chat)
