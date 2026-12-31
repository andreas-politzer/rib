import copy

import pytest

from rib.draft import validate_draft
from rib.errors import RibError
from rib.messages import catalog


def check(draft, **kwargs):
    return validate_draft(draft, **kwargs)


def code_of(draft, **kwargs):
    with pytest.raises(RibError) as error:
        validate_draft(draft, **kwargs)
    return error.value.code


def test_minimal_draft_gets_all_defaults():
    result = check({"project_name": "Mein Tool"})
    assert result == {
        "ecosystems": ["python"],
        "based_on_preset": None,
        "project_name": "Mein Tool",
        "readme_intro": "",
        "template_options": {
            "python_version": None,
            "addons": [],
            "frontend_addons": [],
            "ci": False,
            "dockerfile": False,
            "agents_md": False,
            "precommit": False,
            "dependabot": False,
            "postgres": False,
            "sqlite": False,
            "frontend_framework": None,
            "desktop_identifier": None,
        },
        "catalog_packages": [],
        "suggested_extra_packages": [],
        "extra_packages": [],
        "frontend_catalog_packages": [],
        "frontend_extra_packages": [],
        "folders": [],
        "github": {"create": False},
        "docker_build": False,
        "docker_push": [],
        "docker_hub_user": "",
        "apps_to_open": None,
    }


def test_input_is_not_modified():
    draft = {
        "project_name": "Mein Tool",
        "github": {"create": True},
        "folders": ["docs"],
    }
    before = copy.deepcopy(draft)
    check(draft)
    assert draft == before


def test_not_an_object():
    assert code_of([]) == "invalid_draft"
    assert code_of(None) == "invalid_draft"


def test_unknown_fields_are_rejected():
    assert (
        code_of({"project_name": "Mein Tool", "target_dir": "/tmp"}) == "invalid_draft"
    )
    assert (
        code_of({"project_name": "Mein Tool", "github": {"create": True, "token": "x"}})
        == "invalid_draft"
    )
    assert (
        code_of({"project_name": "Mein Tool", "template_options": {"magic": True}})
        == "invalid_draft"
    )


def test_project_name_is_required_and_checked():
    assert code_of({}) == "invalid_draft"
    assert code_of({"project_name": "x"}) == "invalid_name"
    assert code_of({"project_name": "test"}) == "reserved_name"


def test_the_old_single_ecosystem_is_still_read():
    assert check({"project_name": "Mein Tool", "ecosystem": "python"})[
        "ecosystems"
    ] == ["python"]
    assert (
        code_of({"project_name": "Mein Tool", "ecosystem": "node"}) == "invalid_draft"
    )


def test_ecosystems_are_ordered_and_checked():
    both = check({"project_name": "Mein Tool", "ecosystems": ["frontend", "python"]})
    assert both["ecosystems"] == ["python", "frontend"]
    assert both["template_options"]["frontend_framework"] == "react"
    for bad in ([], ["ruby"], ["python", "python"], "python"):
        assert code_of({"project_name": "Mein Tool", "ecosystems": bad}) == (
            "invalid_draft"
        )


def error_of(draft, **kwargs):
    with pytest.raises(RibError) as error:
        validate_draft(draft, **kwargs)
    return error.value.details


def test_frontend_only_has_no_python_options():
    only = {"project_name": "Mein Tool", "ecosystems": ["frontend"]}
    result = check({**only, "template_options": {"ci": True, "agents_md": True}})
    assert result["ecosystems"] == ["frontend"]
    assert result["template_options"]["frontend_framework"] == "react"
    for options, field in (
        ({"addons": ["api"]}, "template_options.addons"),
        ({"python_version": "3.12"}, "template_options.python_version"),
    ):
        details = error_of({**only, "template_options": options})
        assert details["field"] == field
        assert details["reason_key"] == "draft.option_needs_python"
    for extra, field in (
        ({"catalog_packages": ["pandas"]}, "catalog_packages"),
        ({"extra_packages": ["rich"]}, "extra_packages"),
        ({"suggested_extra_packages": ["rich"]}, "suggested_extra_packages"),
    ):
        details = error_of({**only, **extra}, catalog_ids={"pandas"})
        assert details["field"] == field
        assert details["reason_key"] == "draft.option_needs_backend"


def test_the_framework_belongs_to_the_frontend_part():
    details = error_of(
        {
            "project_name": "Mein Tool",
            "template_options": {"frontend_framework": "react"},
        }
    )
    assert details["reason_key"] == "draft.option_needs_frontend"
    both = {"project_name": "Mein Tool", "ecosystems": ["python", "frontend"]}
    assert (
        code_of({**both, "template_options": {"frontend_framework": "angular"}})
        == "invalid_draft"
    )


def test_python_and_frontend_together_reserve_the_frontend_folder():
    both = {"project_name": "Mein Tool", "ecosystems": ["python", "frontend"]}
    assert code_of({**both, "folders": ["frontend/extra"]}) == "invalid_draft"
    assert check({**both, "folders": ["data"]})["folders"] == ["data"]
    python_only = {"project_name": "Mein Tool", "folders": ["frontend"]}
    assert check(python_only)["folders"] == ["frontend"]


def test_credentials_are_rejected_everywhere():
    token = "ghp_" + "a" * 30
    assert (
        code_of({"project_name": "Mein Tool", "readme_intro": f"key {token}"})
        == "invalid_text"
    )
    assert (
        code_of(
            {
                "project_name": "Mein Tool",
                "github": {"create": True, "description": token},
            }
        )
        == "invalid_text"
    )
    assert (
        code_of({"project_name": "Mein Tool", "readme_intro": "github_pat_" + "B" * 30})
        == "invalid_text"
    )
    assert (
        code_of({"project_name": "Mein Tool", "readme_intro": "sk-" + "c" * 30})
        == "invalid_text"
    )


def test_harmless_text_with_similar_letters_passes():
    assert check(
        {"project_name": "Mein Tool", "readme_intro": "a task-runner for ghp_ prefixes"}
    )


def test_text_length_limits():
    assert check({"project_name": "Mein Tool", "readme_intro": "a" * 2000})
    assert (
        code_of({"project_name": "Mein Tool", "readme_intro": "a" * 2001})
        == "invalid_text"
    )
    assert (
        code_of({"project_name": "Mein Tool", "readme_intro": "a\x00b"})
        == "invalid_text"
    )
    assert code_of({"project_name": "Mein Tool", "readme_intro": 5}) == "invalid_draft"


def test_presets():
    assert check(
        {"project_name": "Mein Tool", "based_on_preset": "web-api"},
        preset_ids={"web-api"},
    )
    assert (
        code_of(
            {"project_name": "Mein Tool", "based_on_preset": "nope"},
            preset_ids={"web-api"},
        )
        == "unknown_preset"
    )
    assert (
        check({"project_name": "Mein Tool", "based_on_preset": "anything"})[
            "based_on_preset"
        ]
        == "anything"
    )


def test_catalog_packages():
    catalog = {"pandas", "fastapi"}
    assert check(
        {"project_name": "Mein Tool", "catalog_packages": ["pandas"]},
        catalog_ids=catalog,
    )
    assert (
        code_of(
            {"project_name": "Mein Tool", "catalog_packages": ["evil"]},
            catalog_ids=catalog,
        )
        == "unknown_package"
    )
    assert (
        code_of(
            {"project_name": "Mein Tool", "catalog_packages": ["pandas", "pandas"]},
            catalog_ids=catalog,
        )
        == "invalid_draft"
    )
    too_many = [f"p{i}" for i in range(51)]
    assert (
        code_of({"project_name": "Mein Tool", "catalog_packages": too_many})
        == "invalid_draft"
    )


@pytest.mark.parametrize(
    "bad",
    [
        "https://evil.example/x.whl",
        "git+https://x/y",
        "--index-url",
        "-e",
        "a b",
        "pkg--x",
    ],
)
def test_bad_extra_packages(bad):
    assert (
        code_of({"project_name": "Mein Tool", "suggested_extra_packages": [bad]})
        == "invalid_draft"
    )


def test_good_extra_packages_and_limit():
    result = check(
        {
            "project_name": "Mein Tool",
            "suggested_extra_packages": ["requests>=2.31", "uvicorn[standard]"],
        }
    )
    assert result["suggested_extra_packages"] == ["requests>=2.31", "uvicorn[standard]"]
    too_many = [f"pkg{i}" for i in range(11)]
    assert (
        code_of({"project_name": "Mein Tool", "suggested_extra_packages": too_many})
        == "invalid_draft"
    )


def test_good_folders():
    folders = ["docs", "data/raw", "notebooks", "a_b-c/d/e"]
    assert (
        check({"project_name": "Mein Tool", "folders": folders})["folders"] == folders
    )


@pytest.mark.parametrize(
    "bad",
    [
        "/abs",
        "a/../b",
        "Docs",
        "a/b/c/d",
        "src",
        "src/x",
        "tests",
        ".git",
        ".github/x",
        "a//b",
        "a/",
        "",
        "a b",
        ".venv",
    ],
)
def test_bad_folders(bad):
    assert code_of({"project_name": "Mein Tool", "folders": [bad]}) == "invalid_draft"


def test_folder_duplicates_and_limit():
    assert (
        code_of({"project_name": "Mein Tool", "folders": ["a", "a"]}) == "invalid_draft"
    )
    assert check({"project_name": "Mein Tool", "folders": [f"d{i}" for i in range(20)]})
    assert (
        code_of({"project_name": "Mein Tool", "folders": [f"d{i}" for i in range(21)]})
        == "invalid_draft"
    )


def test_github_defaults_private():
    result = check({"project_name": "Mein Tool", "github": {"create": True}})
    assert result["github"] == {
        "create": True,
        "repo_name": "mein-tool",
        "visibility": "private",
        "license": None,
        "description": "",
        "push": True,
    }


def test_github_public_needs_license():
    base = {"create": True, "visibility": "public"}
    assert code_of({"project_name": "Mein Tool", "github": base}) == "license_required"
    result = check({"project_name": "Mein Tool", "github": {**base, "license": "MIT"}})
    assert result["github"]["push"] is False
    assert check({"project_name": "Mein Tool", "github": {**base, "license": "none"}})


def test_github_other_rules():
    assert (
        code_of(
            {
                "project_name": "Mein Tool",
                "github": {"create": True, "description": "a" * 201},
            }
        )
        == "invalid_text"
    )
    assert (
        code_of(
            {
                "project_name": "Mein Tool",
                "github": {"create": True, "repo_name": "a b"},
            }
        )
        == "invalid_draft"
    )
    assert (
        code_of(
            {
                "project_name": "Mein Tool",
                "github": {"create": True, "visibility": "secret"},
            }
        )
        == "invalid_draft"
    )
    assert (
        code_of(
            {
                "project_name": "Mein Tool",
                "github": {"create": True, "license": "WTFPL"},
            }
        )
        == "invalid_draft"
    )
    custom = check(
        {
            "project_name": "Mein Tool",
            "github": {"create": True, "repo_name": "my.repo", "push": False},
        }
    )
    assert custom["github"]["repo_name"] == "my.repo"
    assert custom["github"]["push"] is False


def test_github_off_drops_other_fields():
    result = check(
        {
            "project_name": "Mein Tool",
            "github": {"create": False, "visibility": "public"},
        }
    )
    assert result["github"] == {"create": False}


def test_docker_push_rules():
    options = {"dockerfile": True}
    assert (
        code_of({"project_name": "Mein Tool", "docker_push": True}) == "invalid_draft"
    )
    assert (
        code_of(
            {
                "project_name": "Mein Tool",
                "docker_push": True,
                "template_options": options,
            }
        )
        == "invalid_draft"
    )
    assert (
        code_of(
            {
                "project_name": "Mein Tool",
                "docker_push": True,
                "github": {"create": True},
            }
        )
        == "invalid_draft"
    )
    ok = check(
        {
            "project_name": "Mein Tool",
            "docker_push": True,
            "template_options": options,
            "github": {"create": True},
        }
    )
    assert ok["docker_push"] == ["ghcr"]  # the old `true` still means ghcr.io
    assert ok["docker_build"] is True  # a push always builds


def test_docker_targets_and_hub_name():
    base = {"project_name": "Mein Tool", "template_options": {"dockerfile": True}}
    hub = check({**base, "docker_push": ["dockerhub"], "docker_hub_user": " Hub4Name "})
    assert hub["docker_push"] == ["dockerhub"]  # no GitHub repository needed
    assert hub["docker_hub_user"] == "hub4name"
    both = check(
        {
            **base,
            "docker_push": ["dockerhub", "ghcr"],
            "docker_hub_user": "hub4name",
            "github": {"create": True},
        }
    )
    assert both["docker_push"] == ["ghcr", "dockerhub"]  # fixed order
    local = check({**base, "docker_build": True})
    assert local["docker_build"] is True and local["docker_push"] == []
    for bad in (
        {**base, "docker_push": ["dockerhub"]},  # no Hub name
        {**base, "docker_push": ["ghcr"]},  # no GitHub repository
        {**base, "docker_push": ["quay"], "docker_hub_user": "hub4name"},
        {
            **base,
            "docker_push": ["dockerhub", "dockerhub"],
            "docker_hub_user": "hub4name",
        },
        {**base, "docker_push": ["dockerhub"], "docker_hub_user": "ab"},
        {**base, "docker_push": ["dockerhub"], "docker_hub_user": "Has Space"},
        {"project_name": "Mein Tool", "docker_build": True},  # no Dockerfile
        {**base, "docker_build": "yes"},
        {**base, "docker_push": "ghcr"},
    ):
        assert code_of(bad) == "invalid_draft", bad


def test_docker_errors_carry_a_message_key_for_the_app():
    base = {"project_name": "Mein Tool", "template_options": {"dockerfile": True}}
    wanted = {
        "draft.docker_hub_user_required": {**base, "docker_push": ["dockerhub"]},
        "draft.docker_hub_user_invalid": {
            **base,
            "docker_push": ["dockerhub"],
            "docker_hub_user": "ab",
        },
        "draft.docker_ghcr_needs_github": {**base, "docker_push": ["ghcr"]},
        "draft.docker_needs_dockerfile": {
            "project_name": "Mein Tool",
            "docker_build": True,
        },
        "draft.docker_targets_invalid": {**base, "docker_push": ["quay"]},
    }
    for key, draft in wanted.items():
        with pytest.raises(RibError) as caught:
            check(draft)
        assert caught.value.details["reason_key"] == key, key
        assert key in catalog()["en"] and key in catalog()["de"], key


def test_template_options():
    assert check(
        {
            "project_name": "Mein Tool",
            "template_options": {"python_version": "3.12", "ci": True},
        }
    )
    assert (
        code_of(
            {
                "project_name": "Mein Tool",
                "template_options": {"python_version": "latest"},
            }
        )
        == "invalid_draft"
    )
    assert (
        code_of({"project_name": "Mein Tool", "template_options": {"ci": "yes"}})
        == "invalid_draft"
    )


def test_apps():
    assert check({"project_name": "Mein Tool", "apps_to_open": ["warp", "editor"]})[
        "apps_to_open"
    ] == ["warp", "editor"]
    assert (
        check({"project_name": "Mein Tool", "apps_to_open": []})["apps_to_open"] == []
    )
    assert (
        code_of({"project_name": "Mein Tool", "apps_to_open": ["rm"]})
        == "invalid_draft"
    )
    assert (
        code_of({"project_name": "Mein Tool", "apps_to_open": ["warp", "warp"]})
        == "invalid_draft"
    )


def test_error_carries_field_details():
    with pytest.raises(RibError) as error:
        validate_draft({"project_name": "Mein Tool", "folders": ["src"]})
    assert error.value.details["field"] == "folders"


def test_addons_default_to_none_and_are_validated():
    assert check({"project_name": "Mein Tool"})["template_options"]["addons"] == []
    result = check(
        {"project_name": "Mein Tool", "template_options": {"addons": ["mcp_server"]}}
    )
    assert result["template_options"]["addons"] == ["mcp_server"]
    with pytest.raises(RibError) as error:
        validate_draft(
            {"project_name": "Mein Tool", "template_options": {"addons": ["rocket"]}}
        )
    assert error.value.code == "invalid_draft"
    assert error.value.details["field"] == "template_options.addons"


def test_addons_lose_duplicates_and_keep_a_fixed_order():
    result = check(
        {
            "project_name": "Mein Tool",
            "template_options": {"addons": ["api", "mcp_server", "api"]},
        }
    )
    assert result["template_options"]["addons"] == ["mcp_server", "api"]


def test_the_old_kind_is_translated_not_rejected():
    def addons_for(kind):
        return check({"project_name": "Mein Tool", "template_options": {"kind": kind}})[
            "template_options"
        ]

    assert addons_for("mcp_server")["addons"] == ["mcp_server"]
    assert addons_for("api")["addons"] == ["api"]
    assert addons_for("app")["addons"] == []
    assert addons_for("data_ml")["addons"] == []
    assert "kind" not in addons_for("api")
    with pytest.raises(RibError) as error:
        validate_draft({"project_name": "Mein Tool", "template_options": {"kind": "x"}})
    assert error.value.details["field"] == "template_options.kind"
    both = check(
        {
            "project_name": "Mein Tool",
            "template_options": {"kind": "api", "addons": ["mcp_server"]},
        }
    )
    assert both["template_options"]["addons"] == ["mcp_server", "api"]


def test_addons_bring_their_packages_first_and_never_twice():
    result = check(
        {
            "project_name": "Mein Tool",
            "template_options": {"addons": ["mcp_server"]},
            "catalog_packages": ["httpx", "mcp"],
        }
    )
    assert result["catalog_packages"] == ["mcp", "httpx"]
    again = check(result)
    assert again["catalog_packages"] == ["mcp", "httpx"]
    plain = check({"project_name": "Mein Tool", "catalog_packages": ["httpx"]})
    assert plain["catalog_packages"] == ["httpx"]


def test_two_addons_share_a_package_once():
    result = check(
        {
            "project_name": "Mein Tool",
            "template_options": {"addons": ["api", "mcp_server"]},
            "catalog_packages": ["httpx2", "pydantic"],
        }
    )
    assert result["catalog_packages"] == [
        "mcp",
        "fastapi",
        "uvicorn",
        "httpx2",
        "pydantic",
    ]


def test_frontend_only_draft_as_the_app_sends_it():
    # contract 2: what the form sends while the python part is switched off
    result = validate_draft(
        {
            "project_name": "Mein Tool",
            "ecosystems": ["frontend"],
            "template_options": {
                "python_version": None,
                "addons": [],
                "precommit": False,
                "dockerfile": False,
                "frontend_framework": "react",
            },
            "catalog_packages": [],
            "suggested_extra_packages": [],
            "extra_packages": [],
            "docker_build": False,
            "docker_push": [],
            "docker_hub_user": "",
        }
    )
    assert result["ecosystems"] == ["frontend"]
    assert result["template_options"]["python_version"] is None


def test_frontend_only_rejects_an_empty_python_version():
    with pytest.raises(RibError) as caught:
        validate_draft(
            {
                "project_name": "Mein Tool",
                "ecosystems": ["frontend"],
                "template_options": {"python_version": ""},
            }
        )
    assert caught.value.code == "invalid_draft"
