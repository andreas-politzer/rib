from pathlib import Path

import pytest

from rib.check import check_draft, check_target
from rib.errors import RibError


class FakeEnv:
    os_name = "macos"

    def __init__(self, root: Path, **overrides):
        self.project_root = root
        self.default_apps = ["warp", "editor", "finder"]
        self.catalog = {"pandas": "runtime", "duckdb": "runtime", "ipykernel": "dev"}
        self.preset_ids = {"data-analysis"}
        self.revision = "rev-new"
        self.preset_revisions = {"data-analysis": "rev-new"}
        self.git_ok = True
        self.gh_ok = True
        self.docker_ok = True
        self.missing_apps: set[str] = set()
        self.bad_requirements: set[str] = set()
        self.tree = {
            "name": "mein-tool",
            "type": "dir",
            "children": [{"name": "README.md", "type": "file"}],
        }
        self.__dict__.update(overrides)

    def template_revision(self):
        return self.revision

    def preset_revision(self, preset_id):
        return self.preset_revisions.get(preset_id)

    def git_identity_ok(self):
        return self.git_ok

    def gh_authenticated(self):
        return self.gh_ok

    def pinned_maven(self, requirement):
        return requirement if requirement.count(":") == 2 else f"{requirement}:9.9"

    def peer_frameworks(self, requirement):
        return getattr(self, "peers", {}).get(requirement, ())

    def missing_package(self, language, requirements):
        return next((r for r in requirements if r in self.bad_requirements), None)

    def unresolvable_requirements(self, requirements, python_version):
        for item in requirements:
            if item in self.bad_requirements:
                return f"{item} was not found in the package registry"
        return None

    scopes = None
    existing_repos = ()
    logins = None

    def gh_token_scopes(self):
        return self.scopes

    def github_repo_exists(self, name):
        return name in self.existing_repos

    def docker_logins(self):
        return self.logins

    def docker_running(self):
        return self.docker_ok

    node = "v22.24.0"
    npm = "10.9.2"

    def node_version(self):
        return self.node

    def npm_version(self):
        return self.npm

    cargo = "cargo 1.92.0 (abc 2026-01-01)"
    rustc = "rustc 1.92.0 (abc 2026-01-01)"
    desktop_missing = ()

    javac = "javac 25.0.1"

    def javac_version(self):
        return self.javac

    def go_version(self):
        return "go version go1.26.0 darwin/arm64"

    def clippy_version(self):
        return "clippy 0.1.90"

    def rustfmt_version(self):
        return "rustfmt 1.8.0"

    def cargo_version(self):
        return self.cargo

    def rustc_version(self):
        return self.rustc

    def desktop_system_missing(self):
        return None if self.desktop_missing is None else list(self.desktop_missing)

    terminal_id = "warp"
    editor_id = "codium"

    def resolve(self, app):
        ids = {"warp": self.terminal_id, "editor": self.editor_id}
        return ids.get(app) if self.app_available(app) else None

    def app_available(self, app):
        return app not in self.missing_apps

    def preview_tree(self, draft, names):
        return self.tree


@pytest.fixture
def root(tmp_path):
    return tmp_path / "Developer"


@pytest.fixture
def env(root):
    root.mkdir()
    return FakeEnv(root)


def items_by_id(result):
    return {item["id"]: item for item in result["items"]}


def test_check_target_states(root):
    root.mkdir()
    assert check_target(str(root / "neu"), root).state == "free"
    (root / "da").mkdir()
    assert check_target(str(root / "da"), root).state == "exists"
    assert check_target(str(root), root).state == "outside_root"
    assert check_target(str(root.parent / "woanders"), root).state == "outside_root"
    assert check_target(str(root / ".." / "x"), root).state == "outside_root"


def test_check_target_never_writes(root):
    root.mkdir()
    check_target(str(root / "neu"), root)
    assert list(root.iterdir()) == []


def test_symlink_pointing_outside_root_is_outside(root, tmp_path):
    root.mkdir()
    (root / "link").symlink_to(tmp_path)
    assert check_target(str(root / "link"), root).state == "outside_root"


def test_dangling_symlink_inside_root_is_not_free(root):
    root.mkdir()
    (root / "link").symlink_to(root / "gibt-es-nicht")
    assert check_target(str(root / "link"), root).state == "exists"


def test_everything_ok(env, root):
    draft = {
        "project_name": "Mein Tool",
        "catalog_packages": ["pandas", "ipykernel"],
        "folders": ["data"],
        "suggested_extra_packages": ["rich"],
    }
    result = check_draft(draft, str(root / "mein-tool"), env)
    assert result["can_generate"] is True
    assert result["blocking_message"] is None
    assert [item["id"] for item in result["items"]] == [
        "target",
        "template",
        "filetree",
        "packages",
        "folders",
        "git",
        "github",
        "apps",
    ]
    assert all(item["status"] == "ok" for item in result["items"])
    packages = items_by_id(result)["packages"]
    assert packages["runtime"] == ["pandas"]
    assert packages["dev"] == ["ipykernel"]
    assert packages["inactive_suggestions"] == ["rich"]
    assert items_by_id(result)["filetree"]["detail"] == "1 files, 0 folders"


def test_a_package_that_cannot_be_installed_blocks(env, root):
    env.bad_requirements = {"kuchen"}
    draft = {"project_name": "Mein Tool", "extra_packages": ["rich>=13", "kuchen"]}
    result = check_draft(draft, str(root / "mein-tool"), env)
    assert result["can_generate"] is False
    assert result["blocking_item"] == "packages"
    item = items_by_id(result)["packages"]
    assert item["key"] == "packages.unresolvable"
    assert item["params"]["reason"] == "kuchen was not found in the package registry"
    assert "kuchen" in result["blocking_message"]


def test_packages_are_only_checked_when_there_are_extras(env, root):
    env.bad_requirements = {"pandas"}
    draft = {"project_name": "Mein Tool", "catalog_packages": ["pandas"]}
    assert check_draft(draft, str(root / "mein-tool"), env)["can_generate"] is True


def test_existing_target_blocks(env, root):
    (root / "mein-tool").mkdir()
    result = check_draft({"project_name": "Mein Tool"}, str(root / "mein-tool"), env)
    assert result["can_generate"] is False
    assert "already exists" in result["blocking_message"]
    assert items_by_id(result)["target"]["status"] == "error"


def test_target_outside_root_blocks(env, root):
    result = check_draft({"project_name": "Mein Tool"}, str(root.parent / "x"), env)
    assert result["can_generate"] is False
    assert "outside" in result["blocking_message"]


def test_missing_git_identity_blocks(env, root):
    env.git_ok = False
    result = check_draft({"project_name": "Mein Tool"}, str(root / "a-b"), env)
    assert result["can_generate"] is False
    assert items_by_id(result)["git"]["status"] == "error"


def test_github_not_logged_in_blocks_only_when_creating(env, root):
    env.gh_ok = False
    local = check_draft({"project_name": "Mein Tool"}, str(root / "mein-tool"), env)
    assert local["can_generate"] is True
    remote = check_draft(
        {"project_name": "Mein Tool", "github": {"create": True}},
        str(root / "mein-tool"),
        env,
    )
    assert remote["can_generate"] is False
    assert items_by_id(remote)["github"]["status"] == "error"


def test_public_repo_is_highlighted(env, root):
    draft = {
        "project_name": "Mein Tool",
        "github": {"create": True, "visibility": "public", "license": "MIT"},
    }
    github = items_by_id(check_draft(draft, str(root / "mein-tool"), env))["github"]
    assert github["highlight"] is True
    assert "PUBLIC" in github["detail"]


def test_public_without_license_is_a_red_item_not_a_crash(env, root):
    draft = {
        "project_name": "Mein Tool",
        "github": {"create": True, "visibility": "public"},
    }
    result = check_draft(draft, str(root / "mein-tool"), env)
    assert result["can_generate"] is False
    github = items_by_id(result)["github"]
    assert github["status"] == "error"
    assert github["key"] == "github.license_required"
    assert result["blocking_message"] == github["detail"]
    assert result["blocking_item"] == "github"


def test_items_carry_key_params_and_english_fallback(env, root):
    result = check_draft({"project_name": "Mein Tool"}, str(root / "mein-tool"), env)
    target = items_by_id(result)["target"]
    assert target["key"] == "target.free"
    assert set(target["params"]) == {"path"}
    assert target["label"] == "Target folder"
    assert target["detail"].endswith("(free)")


def test_docker_item_only_with_docker_push(env, root):
    plain = check_draft({"project_name": "Mein Tool"}, str(root / "mein-tool"), env)
    assert "docker_image" not in items_by_id(plain)
    draft = {
        "project_name": "Mein Tool",
        "docker_push": True,
        "template_options": {"dockerfile": True},
        "github": {"create": True},
    }
    pushed = check_draft(draft, str(root / "mein-tool"), env)
    assert items_by_id(pushed)["docker_image"]["status"] == "ok"
    assert items_by_id(pushed)["docker_image"]["key"] == "docker_image.ghcr"


def test_docker_item_names_the_targets(env, root):
    base = {"project_name": "Mein Tool", "template_options": {"dockerfile": True}}
    wanted = {
        "docker_image.local": {"docker_build": True},
        "docker_image.dockerhub": {
            "docker_push": ["dockerhub"],
            "docker_hub_user": "hub4name",
        },
        "docker_image.both": {
            "docker_push": ["ghcr", "dockerhub"],
            "docker_hub_user": "hub4name",
            "github": {"create": True},
        },
    }
    for key, extra in wanted.items():
        result = check_draft({**base, **extra}, str(root / "mein-tool"), env)
        item = items_by_id(result)["docker_image"]
        hub_target = "hub" in key or key == "docker_image.both"
        assert item["status"] == ("warning" if hub_target else "ok"), key
        assert item["key"] == key, key
        if hub_target:
            assert item["params"] == {"hub_image": "hub4name/mein-tool:latest"}
            assert "hub4name/mein-tool:latest" in item["detail"]
        else:
            assert item["params"] == {}


def test_docker_not_running_is_a_red_item_only_when_an_image_is_wanted(env, root):
    env.docker_ok = False
    plain = check_draft({"project_name": "Mein Tool"}, str(root / "mein-tool"), env)
    assert plain["can_generate"] is True
    assert "docker_image" not in items_by_id(plain)
    draft = {
        "project_name": "Mein Tool",
        "docker_push": True,
        "template_options": {"dockerfile": True},
        "github": {"create": True},
    }
    item = items_by_id(check_draft(draft, str(root / "mein-tool"), env))["docker_image"]
    assert item["status"] == "error" and item["key"] == "docker_image.not_running"


def test_old_recipe_revision_warns_but_does_not_block(env, root):
    env.preset_revisions["data-analysis"] = "rev-old"
    result = check_draft(
        {"project_name": "Mein Tool", "based_on_preset": "data-analysis"},
        str(root / "mein-tool"),
        env,
    )
    assert result["can_generate"] is True
    assert items_by_id(result)["template"]["status"] == "warning"


def test_missing_app_warns_but_does_not_block(env, root):
    env.missing_apps = {"warp"}
    result = check_draft({"project_name": "Mein Tool"}, str(root / "mein-tool"), env)
    assert result["can_generate"] is True
    apps = items_by_id(result)["apps"]
    assert apps["status"] == "warning"
    assert "Terminal" in apps["detail"]  # no terminal found: the generic name


def test_draft_apps_override_defaults(env, root):
    result = check_draft(
        {"project_name": "Mein Tool", "apps_to_open": ["finder"]},
        str(root / "mein-tool"),
        env,
    )
    assert items_by_id(result)["apps"]["detail"] == "Finder"


def test_missing_preview_is_a_warning(env, root):
    env.tree = None
    result = check_draft({"project_name": "Mein Tool"}, str(root / "mein-tool"), env)
    assert result["can_generate"] is True
    assert items_by_id(result)["filetree"]["status"] == "warning"


def test_unknown_catalog_package_is_rejected(env, root):
    with pytest.raises(RibError) as error:
        check_draft(
            {"project_name": "Mein Tool", "catalog_packages": ["evil"]},
            str(root / "mein-tool"),
            env,
        )
    assert error.value.code == "unknown_package"


def test_unknown_preset_is_rejected(env, root):
    with pytest.raises(RibError) as error:
        check_draft(
            {"project_name": "Mein Tool", "based_on_preset": "nope"},
            str(root / "mein-tool"),
            env,
        )
    assert error.value.code == "unknown_preset"


def test_the_apps_item_names_the_terminal_that_will_open(env, root):
    env.terminal_id = "iterm2"
    result = check_draft({"project_name": "Mein Tool"}, str(root / "mein-tool"), env)
    assert "iTerm2" in items_by_id(result)["apps"]["detail"]


def test_a_missing_parent_folder_is_reported_but_not_created(root):
    result = check_target(str(root / "neuer-ordner" / "projekt"), root)
    assert result.state == "free"
    assert result.creates_parent is True
    assert not (root / "neuer-ordner").exists()
    root.mkdir(exist_ok=True)
    assert check_target(str(root / "projekt"), root).creates_parent is False


def test_a_path_through_a_file_is_blocked(root):
    root.mkdir(exist_ok=True)
    (root / "datei.txt").write_text("x", encoding="utf-8")
    result = check_target(str(root / "datei.txt" / "projekt"), root)
    assert result.state == "blocked"
    assert result.reason == "parent_is_file"


def test_a_too_long_name_is_blocked_not_a_crash(root):
    root.mkdir(exist_ok=True)
    result = check_target(str(root / ("x" * 300) / "projekt"), root)
    assert result.state == "blocked"
    assert result.reason == "name_too_long"


def test_chosen_addons_show_on_the_review_page(env, root):
    plain = check_draft({"project_name": "Mein Tool"}, str(root / "a"), env)
    assert "addons" not in [item["id"] for item in plain["items"]]

    def addons_item(addons, dockerfile, name):
        draft = {
            "project_name": "Mein Tool",
            "template_options": {"addons": addons, "dockerfile": dockerfile},
        }
        result = check_draft(draft, str(root / name), env)
        return result, items_by_id(result)["addons"]

    result, both = addons_item(["mcp_server", "api"], True, "b")
    assert [i["id"] for i in result["items"]][:3] == ["target", "template", "addons"]
    assert both["label"] == "Add-ons"
    assert both["key"] == "addons.list_docker_api_mcp"
    assert both["params"] == {"addons": ["mcp_server", "api"]}
    assert "MCP server, API service" in both["detail"]
    assert "MCP server runs on your computer" in both["detail"]
    _, api_only = addons_item(["api"], True, "c")
    assert api_only["key"] == "addons.list_docker_api"
    assert "MCP" not in api_only["detail"]
    _, mcp_only = addons_item(["mcp_server"], True, "d")
    assert mcp_only["key"] == "addons.list"
    assert mcp_only["detail"] == "On top of plain Python: MCP server"
    _, both_no_docker = addons_item(["mcp_server", "api"], False, "e")
    assert both_no_docker["key"] == "addons.list"


def test_a_misspelled_package_gets_a_suggestion(env, root):
    env.bad_requirements = {"lightgbn"}
    draft = {"project_name": "Mein Tool", "extra_packages": ["lightgbn"]}
    item = items_by_id(check_draft(draft, str(root / "mein-tool"), env))["packages"]
    assert item["key"] == "packages.unresolvable_suggest"
    assert item["params"]["suggestions"] == "lightgbm"
    assert item["did_you_mean"] == ["lightgbm"]
    assert "Did you mean lightgbm?" in item["detail"]


PUSH = {
    "project_name": "Mein Tool",
    "template_options": {"dockerfile": True},
    "github": {"create": True},
}


def docker_item(env, root, **overrides):
    draft = {**PUSH, "docker_push": ["ghcr"], **overrides}
    return items_by_id(check_draft(draft, str(root / "mein-tool"), env))["docker_image"]


def test_a_taken_repository_name_blocks(env, root):
    env.existing_repos = ("mein-tool",)
    result = check_draft(
        {"project_name": "Mein Tool", "github": {"create": True}},
        str(root / "mein-tool"),
        env,
    )
    item = items_by_id(result)["github"]
    assert result["can_generate"] is False
    assert item["status"] == "error" and item["key"] == "github.repo_exists"
    assert item["params"] == {"repo": "mein-tool"}
    local = check_draft({"project_name": "Mein Tool"}, str(root / "mein-tool"), env)
    assert local["can_generate"] is True


def test_ghcr_needs_the_package_scope(env, root):
    env.scopes = {"repo", "workflow"}
    item = docker_item(env, root)
    assert item["status"] == "error"
    assert item["key"] == "docker_image.ghcr_scope_missing"
    env.scopes = {"repo", "write:packages"}
    assert docker_item(env, root)["status"] == "ok"
    env.scopes = None
    assert docker_item(env, root)["status"] == "ok"
    env.scopes = {"repo"}
    assert (
        docker_item(env, root, docker_push=["dockerhub"], docker_hub_user="hubname")[
            "key"
        ]
        == "docker_image.dockerhub"
    )


def test_docker_sign_ins_that_look_wrong_only_warn(env, root):
    env.logins = {}
    item = docker_item(env, root)
    assert item["status"] == "warning"
    assert item["key"] == "docker_image.ghcr_not_signed_in"
    hub = docker_item(env, root, docker_push=["dockerhub"], docker_hub_user="hubname")
    assert hub["key"] == "docker_image.hub_not_signed_in"
    env.logins = {"hub": "other", "ghcr.io": None}
    mismatch = docker_item(
        env, root, docker_push=["dockerhub"], docker_hub_user="hubname"
    )
    assert mismatch["status"] == "warning"
    assert mismatch["key"] == "docker_image.hub_user_mismatch"
    assert mismatch["params"] == {"signed_in_as": "other", "typed": "hubname"}
    env.logins = {"hub": "HubName", "ghcr.io": None}
    same = docker_item(env, root, docker_push=["dockerhub"], docker_hub_user="hubname")
    assert same["key"] == "docker_image.dockerhub"
    env.logins = None
    assert docker_item(env, root)["status"] == "ok"
    env.logins = {}
    assert (
        docker_item(env, root, docker_push=[], docker_build=True)["key"]
        == "docker_image.local"
    )


def frontend_item(env, **draft):
    result = check_draft(
        {"project_name": "Mein Tool", "ecosystems": ["frontend"], **draft},
        str(env.project_root / "mein-tool"),
        env,
    )
    return result, next(item for item in result["items"] if item["id"] == "frontend")


def test_frontend_checks_node_and_npm(tmp_path):
    env = FakeEnv(tmp_path)
    result, item = frontend_item(env)
    assert item["status"] == "ok"
    assert item["key"] == "frontend.ok"
    assert item["params"] == {"node": "22.24.0", "npm": "10.9.2"}
    ids = [entry["id"] for entry in result["items"]]
    assert "packages" not in ids and "addons" not in ids


def test_frontend_blocks_without_a_good_node(tmp_path):
    env = FakeEnv(tmp_path)
    env.node = None
    result, item = frontend_item(env)
    assert (item["status"], item["key"]) == ("error", "frontend.node_missing")
    assert item["params"] == {"required": "22.22.2"}
    assert result["can_generate"] is False
    assert result["blocking_item"] == "frontend"

    env.node = "v20.19.0"
    result, item = frontend_item(env)
    assert item["key"] == "frontend.node_too_old"
    assert item["params"] == {"found": "20.19.0", "required": "22.22.2"}

    env.node = "v22.22.2"
    env.npm = None
    assert frontend_item(env)[1]["key"] == "frontend.npm_missing"


def test_an_unreadable_node_version_does_not_block(tmp_path):
    env = FakeEnv(tmp_path)
    env.node = "something odd"
    assert frontend_item(env)[1]["status"] == "ok"


def test_python_only_projects_have_no_frontend_item(tmp_path):
    env = FakeEnv(tmp_path)
    result = check_draft(
        {"project_name": "Mein Tool"}, str(env.project_root / "mein-tool"), env
    )
    assert "frontend" not in [item["id"] for item in result["items"]]


def test_a_missing_node_offers_an_install_command_where_one_exists(tmp_path):
    env = FakeEnv(tmp_path)
    for os_name, missing, too_old in (
        ("macos", "brew install node", "brew upgrade node"),
        (
            "windows",
            "winget install OpenJS.NodeJS.LTS",
            "winget upgrade OpenJS.NodeJS.LTS",
        ),
    ):
        env.os_name = os_name
        env.node = None
        assert frontend_item(env)[1]["install_command"] == missing
        env.node = "v20.19.0"
        assert frontend_item(env)[1]["install_command"] == too_old
        env.node = "v22.24.0"
        assert "install_command" not in frontend_item(env)[1]

    env.os_name = "linux"  # no single command fits every distribution
    env.node = None
    assert "install_command" not in frontend_item(env)[1]


def test_no_install_command_without_the_package_manager(tmp_path):
    env = FakeEnv(tmp_path, os_name="macos")
    env.node = None
    env.has_package_manager = lambda name: False
    assert "install_command" not in frontend_item(env)[1]
    env.has_package_manager = lambda name: name == "brew"
    assert frontend_item(env)[1]["install_command"] == "brew install node"


@pytest.mark.parametrize(
    ("javac", "code"),
    [
        ("javac 25.0.1", "backend.java_ok"),
        ("javac 25", "backend.java_ok"),
        ("javac 26", "backend.java_ok"),
        ("javac 21", "backend.java_too_old"),
        ("javac 21.0.4", "backend.java_too_old"),
        (None, "backend.java_missing"),
    ],
)
@pytest.mark.parametrize("language", ["java", "kotlin"])
def test_java_checks_the_jdk(tmp_path, javac, code, language):
    env = FakeEnv(tmp_path / "Developer", javac=javac)
    env.project_root.mkdir()
    result = check_draft(
        {"project_name": "Mein Tool", "ecosystems": [language]},
        str(env.project_root / "mein-tool"),
        env,
    )
    assert items_by_id(result)["backend"]["key"] == code
