import re

from rib.messages import LANGUAGES, catalog, text

PLACEHOLDER = re.compile(r"\{(\w+)\}")


def test_both_languages_have_the_same_keys():
    en, de = catalog()["en"], catalog()["de"]
    assert set(en) == set(de)
    assert set(catalog()) == set(LANGUAGES)


def test_same_placeholders_in_both_languages():
    en, de = catalog()["en"], catalog()["de"]
    for key in en:
        assert set(PLACEHOLDER.findall(en[key])) == set(PLACEHOLDER.findall(de[key])), (
            key
        )


def test_no_empty_texts():
    for language in LANGUAGES:
        assert all(value.strip() for value in catalog()[language].values())


def test_every_error_code_has_a_text():
    from rib import draft, names  # noqa: F401  (modules that raise errors)

    codes = {
        "invalid_draft",
        "invalid_settings",
        "invalid_request",
        "not_available",
        "invalid_text",
        "invalid_name",
        "reserved_name",
        "unknown_package",
        "unknown_preset",
        "draft_not_found",
        "draft_locked",
        "revision_conflict",
        "target_exists",
        "target_outside_root",
        "target_unusable",
        "git_identity_missing",
        "gh_not_authenticated",
        "docker_not_running",
        "docker_push_denied",
        "recipe_not_found",
        "recipe_exists",
        "recipe_same_settings",
        "recipe_built_in",
        "client_unknown",
        "client_not_found",
        "client_config_invalid",
        "client_write_failed",
        "client_command_failed",
        "repo_name_taken",
        "pr_exists",
        "license_required",
        "step_failed",
        "resume_not_possible",
        "project_not_found",
        "project_reading_disabled",
        "not_a_rib_project",
        "diff_not_possible",
        "refit_blocked",
        "file_changed",
        "not_removable",
        "publish_blocked",
        "commit_failed",
        "remote_unlink_failed",
        "push_rejected",
        "push_auth",
        "push_hook_failed",
        "push_failed",
        "project_already_listed",
        "delete_blocked",
        "name_mismatch",
        "trash_failed",
        "trash_uncertain",
        "internal_error",
    }
    assert {
        key.removeprefix("error.")
        for key in catalog()["en"]
        if key.startswith("error.")
    } == codes


def test_text_fills_parameters_and_defaults_to_english():
    assert text("target.free", path="~/x") == "~/x (free)"
    assert text("target.free", "de", path="~/x") == "~/x (frei)"
