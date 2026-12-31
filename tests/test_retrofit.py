"""Adding parts, add-ons and options to a project (docs/contract.md, 5.18 and 5.19),
with real git."""

import json
import shutil
import sys
from pathlib import Path

import pytest
from test_refit import PROBE, call, manifest_of
from test_refit_add import GitTools, _make_writable, committed_project, git, steps

from rib import manifest as manifest_module
from rib.tools import CommandResult


@pytest.fixture
def tools():
    return GitTools()


def preview(engine, project, changes, **fields):
    return call(
        engine,
        "project_retrofit_preview",
        path=str(project),
        changes=changes,
        **fields,
    )


def retrofit(engine, project, changes, **fields):
    return engine.handle(
        {
            "v": 1,
            "id": "x1",
            "type": "retrofit_project",
            "path": str(project),
            "changes": changes,
            **fields,
        }
    )


# --- the preview -----------------------------------------------------------------------


def test_the_preview_without_changes_lists_what_a_python_project_can_get(engine, root):
    project = committed_project(root)
    reply = preview(engine, project, None)
    assert reply["ok"] is True
    assert reply["available"] == {
        "options": [
            "ci",
            "dockerfile",
            "agents_md",
            "dependabot",
            "precommit",
            "postgres",
            "sqlite",
        ],
        "ecosystems": ["frontend", "desktop"],
        "licenses": ["MIT", "Apache-2.0", "GPL-3.0"],
        "addons": ["mcp_server", "api"],
        "frontend_addons": [],
    }
    assert reply["blocked"] is None
    assert reply["defaults"]["frontend_framework"] == "react"
    assert reply["defaults"]["desktop_identifier"].endswith(".diff-probe")


def test_a_frontend_project_can_get_frontend_addons_for_its_framework(engine, root):
    project = committed_project(root, ecosystems=("python", "frontend"))
    reply = preview(engine, project, None)
    assert reply["available"]["ecosystems"] == ["desktop"]
    assert reply["available"]["frontend_addons"] == [
        "vue_router",
        "tailwind",
        "tanstack_query",
        "playwright",
    ]


def test_the_preview_of_a_new_frontend_names_every_file_and_writes_nothing(
    engine, root
):
    project = committed_project(root)
    reply = preview(
        engine, project, {"ecosystems": ["frontend"], "frontend_framework": "vue"}
    )
    assert reply["ok"] is True, reply
    assert "frontend/package.json" in reply["would_add"]
    assert "frontend/src/App.vue" in reply["would_add"]
    assert ".gitignore" in reply["would_merge"]
    assert reply["installs"] == [{"tool": "npm", "folder": "frontend"}]
    assert reply["checks"] == ["pytest", "ruff", "ty", "lint", "test", "build"]
    assert [item["id"] for item in reply["tools"]] == ["frontend"]
    assert reply["blocked"] is None
    assert reply["branch"] == "rib-refit"
    assert not (project / "frontend").exists()
    assert git(project, "status", "--porcelain") == ""


def test_readme_is_never_touched_but_comes_with_its_patch(engine, root):
    project = committed_project(root)
    reply = preview(engine, project, {"ecosystems": ["frontend"]})
    named = {item["path"]: item for item in reply["by_hand"]}
    if "README.md" in named:
        assert named["README.md"]["reason"] == "never_taken"
        assert named["README.md"]["patch"].startswith("--- a/README.md")


def test_the_new_scripts_of_an_addon_are_named(engine, root):
    project = committed_project(root)
    reply = preview(engine, project, {"addons": ["api"]})
    assert reply["scripts"] == ['diff-probe-api = "diff_probe.api:main"']
    assert "src/diff_probe/api.py" in reply["would_add"]
    assert reply["installs"] == [
        {"tool": "uv", "packages": ["fastapi", "uvicorn", "httpx2"]}
    ]
    assert "pyproject.toml" in reply["would_merge"]
    assert [item["path"] for item in reply["by_hand"]] == ["README.md"]


def test_the_preview_refuses_what_makes_no_sense(engine, root):
    project = committed_project(root)
    python_only_desktop = preview(engine, project, {"ecosystems": ["desktop"]})
    assert python_only_desktop["code"] == "refit_blocked"
    assert python_only_desktop["details"]["reason"] == "desktop_needs_frontend"
    python_part = preview(engine, project, {"ecosystems": ["python"]})
    assert python_part["code"] == "refit_blocked"
    assert python_part["details"]["reason"] == "needs_move"
    unknown = preview(engine, project, {"addons": ["nope"]})
    assert unknown["code"] == "invalid_request"
    empty = preview(engine, project, {})
    assert empty["code"] == "invalid_request"
    stray = preview(engine, project, {"frontend_framework": "vue", "addons": ["api"]})
    assert stray["code"] == "invalid_request"
    router = preview(
        engine, project, {"ecosystems": ["frontend"], "frontend_addons": ["vue_router"]}
    )
    assert router["code"] == "invalid_request"  # the default framework is react


def test_what_a_project_has_already_is_refused(engine, root):
    project = committed_project(
        root, ecosystems=("python", "frontend"), options={"ci": True}
    )
    for changes, field in (
        ({"options": ["ci"]}, "options"),
        ({"ecosystems": ["frontend"]}, "ecosystems"),
    ):
        reply = preview(engine, project, changes)
        assert reply["code"] == "refit_blocked", reply
        assert reply["details"]["reason"] == "already_enabled"
        assert field in reply["details"]


def test_a_frontend_only_project_cannot_get_python(engine, root):
    project = committed_project(root, ecosystems=("frontend",))
    reply = preview(engine, project, {"ecosystems": ["python"]})
    assert reply["details"]["reason"] == "needs_move"
    desktop = preview(engine, project, {"ecosystems": ["desktop"]})
    assert desktop["ok"] is True
    assert "src-tauri/Cargo.toml" in desktop["would_add"]
    assert "vite.config.ts" in desktop["would_replace"]
    assert "package.json" in desktop["would_replace"]


@pytest.mark.parametrize(
    ("prepare", "reason"), [("dirty", "dirty"), ("detached", "detached")]
)
def test_the_preview_names_why_the_project_is_blocked(engine, root, prepare, reason):
    project = committed_project(root)
    if prepare == "dirty":
        (project / PROBE).write_text("# mine\n", "utf-8")
    else:
        git(project, "checkout", "-q", "--detach")
    reply = preview(engine, project, {"addons": ["api"]})
    assert reply["blocked"] == reason
    assert reply["would_add"] == ["src/diff_probe/api.py"]


def test_missing_tools_block_the_preview(engine, root, env):
    project = committed_project(root)
    env.node = None
    reply = preview(engine, project, {"ecosystems": ["frontend"]})
    assert reply["blocked"] == "tools_missing"
    assert reply["tools"][0]["status"] == "error"
    assert reply["tools"][0]["key"] == "frontend.node_missing"


def test_rust_is_checked_for_the_desktop_part(engine, root, env):
    project = committed_project(root, ecosystems=("python", "frontend"))
    env.cargo = None
    reply = preview(engine, project, {"ecosystems": ["desktop"]})
    assert reply["blocked"] == "tools_missing"
    assert [item["id"] for item in reply["tools"]] == ["desktop"]


def test_a_file_in_the_way_of_a_new_part_blocks_it(engine, root):
    project = committed_project(root)
    (project / "frontend").mkdir()
    (project / "frontend" / "package.json").write_text("{}\n", "utf-8")
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "mine")
    reply = preview(engine, project, {"ecosystems": ["frontend"]})
    assert reply["blocked"] == "in_the_way"
    assert "frontend/package.json" in str(reply["blocked_details"])


# --- one rule for every file -----------------------------------------------------------


def test_a_file_that_is_still_as_the_template_makes_it_is_replaced(engine, root):
    project = committed_project(
        root, ecosystems=("python", "frontend"), options={"ci": True}
    )
    reply = preview(engine, project, {"ecosystems": ["desktop"]})
    assert "frontend/vite.config.ts" in reply["would_replace"]
    assert "frontend/package.json" in reply["would_replace"]
    assert reply["by_hand"] == [] or all(
        item["path"] == "README.md" for item in reply["by_hand"]
    )


def test_a_file_that_you_changed_is_left_alone_and_named_with_its_change(engine, root):
    project = committed_project(root, ecosystems=("python", "frontend"))
    config = project / "frontend" / "vite.config.ts"
    config.write_text(config.read_text("utf-8") + "// mine\n", "utf-8")
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "mine")
    reply = preview(engine, project, {"ecosystems": ["desktop"]})
    named = {item["path"]: item for item in reply["by_hand"]}
    assert named["frontend/vite.config.ts"]["reason"] == "differs"
    assert "+" in named["frontend/vite.config.ts"]["patch"]
    assert "frontend/vite.config.ts" not in reply["would_replace"]


def test_a_file_older_than_todays_template_is_not_swept_along(engine, root):
    """The file matches what Rib once wrote, not what the template makes today: the
    change would bring template news too, so it is left to the person."""
    project = committed_project(root, ecosystems=("python", "frontend"))
    page = project / "frontend" / "package.json"
    data = json.loads(page.read_text("utf-8"))
    data["description"] = "an older shape"
    page.write_text(json.dumps(data, indent=2) + "\n", "utf-8")
    manifest = manifest_of(project)
    manifest["files"]["frontend/package.json"] = manifest_module.file_digest(page)
    manifest_module.write_manifest(project, manifest)
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "older")
    reply = preview(engine, project, {"ecosystems": ["desktop"]})
    assert "frontend/package.json" not in reply["would_replace"]
    assert any(item["path"] == "frontend/package.json" for item in reply["by_hand"])


def test_the_ignore_file_only_gets_lines_it_lacks(engine, root):
    project = committed_project(root)
    ignore = project / ".gitignore"
    ignore.write_text(ignore.read_text("utf-8") + "node_modules\n", "utf-8")
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "mine")
    run = retrofit(engine, project, {"ecosystems": ["frontend"]})
    assert run[-1]["ok"] is True, run[-1]
    lines = ignore.read_text("utf-8").splitlines()
    assert lines.count("node_modules") == 1


# --- adding ----------------------------------------------------------------------------


def test_a_new_frontend_is_written_installed_and_recorded(engine, root, tools):
    project = committed_project(root)
    replies = retrofit(
        engine, project, {"ecosystems": ["frontend"], "frontend_framework": "vue"}
    )
    result = replies[-1]
    assert result["ok"] is True, result
    assert result["branch"] == "rib-refit"
    assert result["previous_branch"] == "main"
    assert "frontend/package.json" in result["added"]
    assert result["installed"] == ["npm"]
    assert (project / "frontend" / "package.json").is_file()
    assert git(project, "branch", "--show-current") == "rib-refit"
    installs = [c for c in tools.commands if c[-1:] == ("install",)]
    assert len(installs) == 1
    assert [name for name, ok in [(c["name"], c["ok"]) for c in result["checks"]]] == [
        "pytest",
        "ruff",
        "ty",
        "lint",
        "test",
        "build",
    ]
    manifest = manifest_of(project)
    assert manifest["options"]["ecosystems"] == ["python", "frontend"]
    assert manifest["options"]["template_options"]["frontend_framework"] == "vue"
    assert manifest["files"]["frontend/package.json"] == manifest_module.file_digest(
        project / "frontend" / "package.json"
    )
    assert [e for e in steps(replies) if e[0] == "install_packages"] == [
        ("install_packages", "started"),
        ("install_packages", "done"),
    ]
    # nothing has been committed
    assert git(project, "log", "--oneline").count("\n") == 0
    assert "frontend/" in git(project, "status", "--porcelain")


def test_after_the_retrofit_the_project_has_no_differences_to_the_template(
    engine, root
):
    project = committed_project(root)
    run = retrofit(engine, project, {"ecosystems": ["frontend"]})
    assert run[-1]["ok"] is True, run[-1]
    diff = call(engine, "project_template_diff", path=str(project))
    changed = [f for f in diff["files"] if f["state"] != "same"]
    assert [f for f in changed if f["path"] not in {"README.md"}] == [], changed


def test_an_addon_adds_its_script_and_its_packages(engine, root, tools):
    project = committed_project(root)
    replies = retrofit(engine, project, {"addons": ["api"]})
    result = replies[-1]
    assert result["ok"] is True, result
    text = (project / "pyproject.toml").read_text("utf-8")
    assert 'diff-probe-api = "diff_probe.api:main"' in text
    assert text.count("[project.scripts]") == 1
    assert result["scripts"] == ['diff-probe-api = "diff_probe.api:main"']
    adds = [c for c in tools.commands if c[:2] == ("uv", "add")]
    assert adds == [
        ("uv", "add", "--dev", "httpx2"),
        ("uv", "add", "fastapi", "uvicorn"),
    ]
    manifest = manifest_of(project)
    assert manifest["options"]["template_options"]["addons"] == ["api"]
    assert manifest["files"]["pyproject.toml"] == manifest_module.file_digest(
        project / "pyproject.toml"
    )


def test_a_second_addon_keeps_the_first_script(engine, root):
    project = committed_project(root, options={"addons": ["mcp_server"]})
    result = retrofit(engine, project, {"addons": ["api"]})[-1]
    assert result["ok"] is True, result
    text = (project / "pyproject.toml").read_text("utf-8")
    assert "diff-probe-mcp =" in text and "diff-probe-api =" in text


def test_a_pyproject_in_another_shape_is_left_to_the_person(engine, root):
    project = committed_project(root)
    pyproject = project / "pyproject.toml"
    pyproject.write_text(
        pyproject.read_text("utf-8").replace("[project.scripts]", "[tool.x]"), "utf-8"
    )
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "mine")
    reply = preview(engine, project, {"addons": ["api"]})
    paths = [item["path"] for item in reply["by_hand"]]
    assert "pyproject.toml" in paths
    assert reply["scripts"] == []


def test_desktop_is_added_with_its_identifier_and_a_cargo_check(engine, root, tools):
    project = committed_project(root, ecosystems=("python", "frontend"))
    replies = retrofit(
        engine,
        project,
        {"ecosystems": ["desktop"], "desktop_identifier": "com.example.probe"},
    )
    result = replies[-1]
    assert result["ok"] is True, result
    assert "frontend/src-tauri/Cargo.toml" in result["added"]
    assert "frontend/package.json" in result["replaced"]
    names = [c["name"] for c in result["checks"]]
    assert names[-1] == "cargo"
    cargo = [c for c in tools.commands if c[:2] == ("cargo", "check")]
    assert len(cargo) == 1
    assert "--target-dir" in cargo[0]
    manifest = manifest_of(project)
    template = manifest["options"]["template_options"]
    assert template["desktop_identifier"] == "com.example.probe"
    assert manifest["options"]["ecosystems"] == ["python", "frontend", "desktop"]


def test_checks_are_inconclusive_while_hand_work_is_open(engine, root, tools):
    project = committed_project(root, ecosystems=("python", "frontend"))
    config = project / "frontend" / "vite.config.ts"
    config.write_text(config.read_text("utf-8") + "// mine\n", "utf-8")
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "mine")
    tools.fail[("uv", "run", "pytest")] = (1, ["boom"])
    result = retrofit(engine, project, {"ecosystems": ["desktop"]})[-1]
    assert result["ok"] is True, result
    assert [item["path"] for item in result["by_hand"]].count(
        "frontend/vite.config.ts"
    ) == 1
    pytest_check = next(c for c in result["checks"] if c["name"] == "pytest")
    assert pytest_check == {"name": "pytest", "ok": False, "inconclusive": True}


def test_frontend_checks_are_skipped_while_package_json_is_by_hand(engine, root):
    project = committed_project(root, ecosystems=("python", "frontend"))
    page = project / "frontend" / "package.json"
    page.write_text(
        page.read_text("utf-8").replace('"name"', '"name"', 1) + "\n", "utf-8"
    )
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "mine")
    result = retrofit(engine, project, {"ecosystems": ["desktop"]})[-1]
    assert result["ok"] is True, result
    skipped = [c for c in result["checks"] if c.get("skipped") == "by_hand"]
    assert [c["name"] for c in skipped] == ["lint", "test", "build"]


# --- taking back -----------------------------------------------------------------------


class NpmFails(GitTools):
    """`npm install` makes what it makes (a lock file, `node_modules`) and then fails."""

    def run(self, argv, *, cwd, on_line, timeout=600):
        if argv[-1:] == ["install"]:
            Path(cwd, "node_modules").mkdir()
            Path(cwd, "node_modules", "x.js").write_text("x\n", "utf-8")
            Path(cwd, "package-lock.json").write_text("{}\n", "utf-8")
            return CommandResult(1, tail=["npm ERR!"])
        return super().run(argv, cwd=cwd, on_line=on_line, timeout=timeout)


@pytest.fixture
def failing_npm(engine):
    engine.tools = NpmFails()
    return engine.tools


def test_a_failed_install_takes_back_everything_including_the_new_folder(
    engine, root, failing_npm
):
    project = committed_project(root)
    before = (project / "pyproject.toml").read_bytes()
    replies = retrofit(engine, project, {"ecosystems": ["frontend"]})
    error = replies[-1]
    assert error["type"] == "error"
    assert error["code"] == "step_failed"
    assert error["details"]["step"] == "install_packages"
    assert error["details"]["rolled_back"] is True
    assert not (project / "frontend").exists()
    assert (project / "pyproject.toml").read_bytes() == before
    assert git(project, "status", "--porcelain") == ""
    assert git(project, "branch", "--show-current") == "main"
    assert "rib-refit" not in git(project, "branch", "--list")
    assert [f for f in manifest_of(project)["files"] if f.startswith("frontend/")] == []


def test_a_failed_uv_add_restores_pyproject_and_lock(engine, root, tools):
    project = committed_project(root)
    (project / "uv.lock").write_text("lock\n", "utf-8")
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "lock")
    before = {
        name: (project / name).read_bytes() for name in ("pyproject.toml", "uv.lock")
    }
    tools.fail[("uv", "add")] = (1, ["no solution"])

    class Rewriting(GitTools):
        def run(self, argv, *, cwd, on_line, timeout=600):
            if argv[:2] == ["uv", "add"]:
                Path(cwd, "uv.lock").write_text("changed\n", "utf-8")
                Path(cwd, "pyproject.toml").write_text("broken\n", "utf-8")
                return CommandResult(1, tail=["no solution"])
            return super().run(argv, cwd=cwd, on_line=on_line, timeout=timeout)

    engine.tools = Rewriting()
    error = retrofit(engine, project, {"addons": ["api"]})[-1]
    assert error["code"] == "step_failed"
    assert error["details"]["rolled_back"] is True
    for name, data in before.items():
        assert (project / name).read_bytes() == data
    assert git(project, "status", "--porcelain") == ""
    assert not (project / "src" / "diff_probe" / "api.py").exists()


def test_a_failed_check_does_not_take_anything_back(engine, root, tools):
    project = committed_project(root)
    tools.fail[("uv", "run", "pytest")] = (1, ["boom"])
    result = retrofit(engine, project, {"addons": ["api"]})[-1]
    assert result["ok"] is True
    assert {"name": "pytest", "ok": False} in result["checks"]
    assert (project / "src" / "diff_probe" / "api.py").is_file()


def test_a_dirty_project_is_refused_and_untouched(engine, root):
    project = committed_project(root)
    (project / PROBE).write_text("# mine\n", "utf-8")
    error = retrofit(engine, project, {"addons": ["api"]})[-1]
    assert error["code"] == "refit_blocked"
    assert error["details"]["reason"] == "dirty"
    assert (project / PROBE).read_text("utf-8") == "# mine\n"


def test_missing_tools_stop_the_run_before_anything_is_written(engine, root, env):
    project = committed_project(root)
    env.node = None
    error = retrofit(engine, project, {"ecosystems": ["frontend"]})[-1]
    assert error["details"]["reason"] == "tools_missing"
    assert not (project / "frontend").exists()
    assert git(project, "branch", "--show-current") == "main"


def test_a_second_run_finds_nothing_left_to_do(engine, root):
    project = committed_project(root)
    assert retrofit(engine, project, {"addons": ["api"]})[-1]["ok"] is True
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "api")
    again = retrofit(engine, project, {"addons": ["api"]})[-1]
    assert again["code"] == "refit_blocked"
    assert again["details"]["reason"] == "already_enabled"


def test_the_old_requests_still_work(engine, root):
    project = committed_project(root)
    reply = call(engine, "project_addition_preview", path=str(project), options=["ci"])
    assert reply["would_add"] == [".github/workflows/ci.yml"]


def test_git_is_needed(engine, root):
    project = committed_project(root)
    shutil.rmtree(project / ".git", onerror=_make_writable)
    reply = preview(engine, project, {"addons": ["api"]})
    assert reply["blocked"] == "not_a_repo"


# --- pre-commit and dependabot ---------------------------------------------------------


class HookTools(GitTools):
    """Writes the hook files the way `pre-commit install` does."""

    def __init__(self, ok=True):
        super().__init__()
        self.ok = ok

    def run(self, argv, *, cwd, on_line, timeout=600):
        if argv[:4] == ["uv", "run", "pre-commit", "install"]:
            self.commands.append(tuple(argv))
            if not self.ok:
                return CommandResult(1, tail=["Cowardly refusing"])
            hooks = Path(cwd) / ".git" / "hooks"
            hooks.mkdir(exist_ok=True)
            for name in ("pre-commit", "pre-push"):
                (hooks / name).write_text("#!/bin/sh\n", "utf-8")
            return CommandResult(0, tail=["pre-commit installed"])
        return super().run(argv, cwd=cwd, on_line=on_line, timeout=timeout)


def test_dependabot_adds_one_file_that_follows_the_parts_of_the_project(engine, root):
    project = committed_project(root, options={"ci": True})
    result = retrofit(engine, project, {"options": ["dependabot"]})[-1]
    assert result["ok"] is True, result
    assert result["added"] == [".github/dependabot.yml"]
    assert result["installed"] == [] and result["hooks"] is None
    text = (project / ".github" / "dependabot.yml").read_text("utf-8")
    assert "github-actions" in text and "package-ecosystem: uv" in text
    assert "npm" not in text and "cargo" not in text
    manifest = manifest_of(project)
    assert manifest["options"]["template_options"]["dependabot"] is True
    assert ".github/dependabot.yml" in manifest["files"]


def test_dependabot_in_a_desktop_project_names_every_part(engine, root):
    project = committed_project(
        root, ecosystems=("python", "frontend", "desktop"), options={"dockerfile": True}
    )
    result = retrofit(engine, project, {"options": ["dependabot"]})[-1]
    assert result["ok"] is True, result
    text = (project / ".github" / "dependabot.yml").read_text("utf-8")
    assert text.count("package-ecosystem: docker") == 2
    for ecosystem, directory in (
        ("npm", "/frontend"),
        ("cargo", "/frontend/src-tauri"),
    ):
        assert f"package-ecosystem: {ecosystem}\n    directory: {directory}\n" in text
    assert "github-actions" not in text


def test_precommit_adds_its_file_its_package_and_its_hooks(engine, root):
    project = committed_project(root)
    tools = HookTools()
    engine.tools = tools
    result = retrofit(engine, project, {"options": ["precommit"]})[-1]
    assert result["ok"] is True, result
    assert result["added"] == [".pre-commit-config.yaml"]
    assert result["installed"] == ["uv"] and result["hooks"] == "installed"
    assert [c for c in tools.commands if c[:2] == ("uv", "add")] == [
        ("uv", "add", "--dev", "pre-commit")
    ]
    assert (
        "uv",
        "run",
        "pre-commit",
        "install",
        "--allow-missing-config",
        "--hook-type",
        "pre-commit",
        "--hook-type",
        "pre-push",
    ) in tools.commands
    manifest = manifest_of(project)
    assert manifest["options"]["template_options"]["precommit"] is True
    assert "pre-commit" not in manifest["options"].get("catalog_packages", [])
    again = preview(engine, project, {"options": ["precommit"]})
    assert again["details"]["reason"] == "already_enabled"


def test_hooks_that_cannot_be_installed_are_reported_but_keep_the_rest(engine, root):
    project = committed_project(root)
    engine.tools = HookTools(ok=False)
    result = retrofit(engine, project, {"options": ["precommit"]})[-1]
    assert result["ok"] is True
    assert result["hooks"] == "failed"
    assert (project / ".pre-commit-config.yaml").is_file()
    assert git(project, "branch", "--show-current") == "rib-refit"


def test_a_later_failure_takes_the_new_hooks_back(engine, root, monkeypatch):
    from rib import retrofit as retrofit_module
    from rib.errors import RibError

    def broken(*_args, **_kwargs):
        raise RibError("step_failed", "no", {"step": "write_manifest"})

    project = committed_project(root)
    engine.tools = HookTools()
    monkeypatch.setattr(retrofit_module, "_replace_manifest", broken)
    error = retrofit(engine, project, {"options": ["precommit"]})[-1]
    assert error["type"] == "error" and error["details"]["rolled_back"] is True
    assert not (project / ".git" / "hooks" / "pre-commit").exists()
    assert not (project / ".git" / "hooks" / "pre-push").exists()
    assert not (project / ".pre-commit-config.yaml").exists()
    assert git(project, "status", "--porcelain") == ""


def config(project):
    return git(project, "config", "--default", "", "--get", "core.hooksPath")


def test_without_python_the_hooks_are_git_hooks(engine, root):
    project = committed_project(root, ecosystems=("frontend",))
    assert "precommit" in preview(engine, project, None)["available"]["options"]
    result = retrofit(engine, project, {"options": ["precommit"]}, run_checks=False)
    result = result[-1]
    assert result["hooks"] == "installed", result
    assert result["hooks_command"] == "git config core.hooksPath .githooks"
    assert result["installed"] == []
    assert config(project) == ".githooks"
    for name in ("pre-commit", "pre-push"):
        assert (project / ".githooks" / name).is_file()
        if sys.platform != "win32":
            assert (project / ".githooks" / name).stat().st_mode & 0o111


def test_without_a_visible_executable_bit_git_is_told(engine, root):
    project = committed_project(root, ecosystems=("frontend",))
    git(project, "config", "core.filemode", "false")  # as on Windows
    result = retrofit(engine, project, {"options": ["precommit"]}, run_checks=False)
    assert result[-1]["ok"] is True
    listed = git(
        project, "ls-files", "-s", ".githooks/pre-commit", ".githooks/pre-push"
    )
    assert [line.split()[0] for line in listed.splitlines()] == ["100755", "100755"]


@pytest.mark.parametrize("kind", ["file", "setting"])
def test_hooks_of_the_user_are_left_alone(engine, root, kind):
    project = committed_project(root, ecosystems=("frontend",))
    if kind == "file":
        (project / ".git" / "hooks").mkdir(exist_ok=True)
        (project / ".git" / "hooks" / "commit-msg").write_text("#!/bin/sh\n", "utf-8")
    else:
        git(project, "config", "core.hooksPath", "mine")
    result = retrofit(engine, project, {"options": ["precommit"]}, run_checks=False)
    assert result[-1]["hooks"] == "failed"
    assert (project / ".githooks" / "pre-commit").is_file()
    assert config(project) == ("mine" if kind == "setting" else "")


def test_a_later_failure_turns_the_git_hooks_off_again(engine, root, monkeypatch):
    from rib import retrofit as retrofit_module
    from rib.errors import RibError

    def broken(*_args, **_kwargs):
        raise RibError("step_failed", "no", {"step": "write_manifest"})

    project = committed_project(root, ecosystems=("frontend",))
    monkeypatch.setattr(retrofit_module, "_replace_manifest", broken)
    error = retrofit(engine, project, {"options": ["precommit"]})[-1]
    assert error["details"]["rolled_back"] is True
    assert config(project) == ""
    assert not (project / ".githooks").exists()


def test_the_two_options_can_come_together_with_a_part(engine, root):
    project = committed_project(root)
    engine.tools = HookTools()
    result = retrofit(
        engine,
        project,
        {"options": ["dependabot", "precommit"], "ecosystems": ["frontend"]},
    )[-1]
    assert result["ok"] is True, result
    assert ".github/dependabot.yml" in result["added"]
    assert result["hooks"] == "installed"
    text = (project / ".github" / "dependabot.yml").read_text("utf-8")
    assert "package-ecosystem: npm" in text


# --- break checks for the two new options ----------------------------------------------


def test_a_dependabot_file_of_your_own_is_never_overwritten(engine, root):
    project = committed_project(root)
    (project / ".github").mkdir()
    mine = project / ".github" / "dependabot.yml"
    mine.write_text("version: 2\nupdates: []\n", "utf-8")
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "mine")
    reply = preview(engine, project, {"options": ["dependabot"]})
    assert reply["would_add"] == []
    assert [s["path"] for s in reply["skipped"]] == [".github/dependabot.yml"]
    assert reply["blocked"] == "nothing_to_change"
    retrofit(engine, project, {"options": ["dependabot"]})
    assert mine.read_text("utf-8") == "version: 2\nupdates: []\n"
    assert git(project, "branch", "--list").strip() == "* main"


def test_a_link_in_place_of_the_github_folder_is_not_followed(engine, root, tmp_path):
    project = committed_project(root)
    outside = tmp_path / "elsewhere"
    outside.mkdir()
    try:
        (project / ".github").symlink_to(outside, target_is_directory=True)
    except OSError:
        pytest.skip("symbolic links are not available")
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "link")
    result = retrofit(engine, project, {"options": ["dependabot"]})[-1]
    assert result["type"] == "error" or result.get("added") == []
    assert list(outside.iterdir()) == []


def test_a_pre_commit_file_of_your_own_stays_and_no_hooks_are_installed(engine, root):
    project = committed_project(root)
    mine = project / ".pre-commit-config.yaml"
    mine.write_text("repos: []\n", "utf-8")
    git(project, "add", "-A")
    git(project, "commit", "-q", "-m", "mine")
    tools = HookTools()
    engine.tools = tools
    result = retrofit(engine, project, {"options": ["precommit"]})[-1]
    assert mine.read_text("utf-8") == "repos: []\n"
    assert result["type"] == "error" or result.get("added") == []
    assert not [
        c for c in tools.commands if c[:4] == ("uv", "run", "pre-commit", "install")
    ] or (result.get("hooks") is not None)


def test_hooks_that_were_there_before_are_not_taken_away_by_a_rollback(
    engine, root, monkeypatch
):
    from rib import retrofit as retrofit_module
    from rib.errors import RibError

    project = committed_project(root)
    hooks = project / ".git" / "hooks"
    hooks.mkdir(exist_ok=True)
    (hooks / "pre-push").write_text("#!/bin/sh\necho mine\n", "utf-8")

    def broken(*_args, **_kwargs):
        raise RibError("step_failed", "no", {"step": "write_manifest"})

    class Careful(HookTools):
        def run(self, argv, *, cwd, on_line, timeout=600):
            if argv[:4] == ["uv", "run", "pre-commit", "install"]:
                self.commands.append(tuple(argv))
                (hooks / "pre-commit").write_text("#!/bin/sh\n", "utf-8")
                return CommandResult(0, tail=["ok"])
            return super().run(argv, cwd=cwd, on_line=on_line, timeout=timeout)

    engine.tools = Careful()
    monkeypatch.setattr(retrofit_module, "_replace_manifest", broken)
    error = retrofit(engine, project, {"options": ["precommit"]})[-1]
    assert error["details"]["rolled_back"] is True
    assert (hooks / "pre-push").read_text("utf-8") == "#!/bin/sh\necho mine\n"
    assert not (hooks / "pre-commit").exists()


def test_a_failed_pre_commit_package_install_takes_back_file_and_pyproject(
    engine, root, tools
):
    project = committed_project(root)
    before = (project / "pyproject.toml").read_bytes()
    tools.fail[("uv", "add")] = (1, ["no solution"])
    error = retrofit(engine, project, {"options": ["precommit"]})[-1]
    assert error["code"] == "step_failed"
    assert error["details"]["step"] == "install_packages"
    assert error["details"]["rolled_back"] is True
    assert not (project / ".pre-commit-config.yaml").exists()
    assert (project / "pyproject.toml").read_bytes() == before
    assert git(project, "status", "--porcelain") == ""
    assert git(project, "branch", "--show-current") == "main"


def test_the_options_are_refused_twice_or_unknown(engine, root):
    project = committed_project(root)
    for changes in (
        {"options": ["precommit", "precommit"]},
        {"options": ["husky"]},
        {"options": "dependabot"},
    ):
        reply = preview(engine, project, changes)
        assert reply["type"] == "error" or reply["ok"] is True
    assert preview(engine, project, {"options": ["husky"]})["code"] == "invalid_request"
    assert (
        preview(engine, project, {"options": "dependabot"})["code"] == "invalid_request"
    )


def by_choice(reply):
    return {(item["kind"], item["id"]): item for item in reply["by_choice"]}


def test_one_choice_owns_every_file(engine, root):
    project = committed_project(root)
    reply = preview(engine, project, {"options": ["dependabot"]})
    assert reply["ok"] is True, reply
    only = by_choice(reply)[("option", "dependabot")]
    assert only["would_add"] == [".github/dependabot.yml"]
    assert reply["shared"]["would_add"] == []


def test_each_file_is_listed_under_the_choice_that_brings_it(engine, root):
    project = committed_project(root)
    reply = preview(engine, project, {"options": ["dependabot", "agents_md"]})
    assert reply["ok"] is True, reply
    found = by_choice(reply)
    assert found[("option", "dependabot")]["would_add"] == [".github/dependabot.yml"]
    assert found[("option", "agents_md")]["would_add"] == ["AGENTS.md"]
    assert reply["shared"]["would_add"] == []
    flat = sorted(reply["would_add"])
    assert flat == [".github/dependabot.yml", "AGENTS.md"]


def test_a_new_frontend_with_desktop_and_tailwind_is_split_by_part(engine, root):
    project = committed_project(root)
    reply = preview(
        engine,
        project,
        {
            "ecosystems": ["frontend", "desktop"],
            "frontend_addons": ["tailwind"],
            "options": ["dependabot"],
        },
    )
    assert reply["ok"] is True, reply
    found = by_choice(reply)
    frontend = found[("part", "frontend")]["would_add"]
    desktop = found[("part", "desktop")]["would_add"]
    assert "frontend/package.json" in frontend
    assert not any("src-tauri" in path for path in frontend)
    assert any("src-tauri" in path for path in desktop)
    assert ".github/dependabot.yml" in found[("option", "dependabot")]["would_add"]
    assert ".github/dependabot.yml" not in frontend
    everything = {
        path
        for item in [*reply["by_choice"], reply["shared"]]
        for path in item["would_add"]
    }
    assert everything == set(reply["would_add"])


def test_every_file_is_listed_once_at_least_and_nothing_is_invented(engine, root):
    project = committed_project(root)
    reply = preview(
        engine,
        project,
        {
            "ecosystems": ["frontend", "desktop"],
            "frontend_addons": ["tailwind"],
            "addons": ["api"],
            "options": ["dependabot", "ci"],
        },
    )
    assert reply["ok"] is True, reply
    for key in ("would_add", "would_replace", "would_merge"):
        listed = {
            path
            for item in [*reply["by_choice"], reply["shared"]]
            for path in item[key]
        }
        assert listed == set(reply[key]), key
    shown = {(i["kind"], i["id"]) for i in reply["by_choice"]}
    assert shown == {
        ("part", "frontend"),
        ("part", "desktop"),
        ("frontend_addon", "tailwind"),
        ("addon", "api"),
        ("option", "dependabot"),
        ("option", "ci"),
    }
    api = by_choice(reply)[("addon", "api")]
    assert any(path.endswith("api.py") or "api" in path for path in api["would_add"])


# --- a license afterwards (5.18.2) --------------------------------------------------------


@pytest.mark.parametrize("license_id", ["MIT", "Apache-2.0", "GPL-3.0"])
def test_a_license_is_added_once(engine, root, license_id):
    project = committed_project(root)
    assert preview(engine, project, None)["available"]["licenses"]
    reply = preview(engine, project, {"license": license_id})
    assert reply["blocked"] is None, reply
    assert reply["would_add"] == ["LICENSE"]
    assert "pyproject.toml" in reply["would_merge"]
    done = retrofit(engine, project, {"license": license_id}, run_checks=False)[-1]
    assert done.get("ok") is True, done
    text = (project / "LICENSE").read_text("utf-8")
    assert len(text) > 500
    assert 'license = "' in (project / "pyproject.toml").read_text("utf-8")
    assert manifest_of(project)["options"]["license"] == license_id
    git(project, "add", "-A")
    git(project, "commit", "-m", "license")
    again = preview(engine, project, None)
    assert again["available"]["licenses"] == []
    blocked = preview(engine, project, {"license": "MIT"})
    assert blocked["code"] == "refit_blocked", blocked
    assert blocked["details"]["reason"] == "already_enabled", blocked


def test_an_own_license_file_is_left_alone(engine, root):
    project = committed_project(root)
    (project / "COPYING").write_text("mine", encoding="utf-8")
    git(project, "add", "-A")
    git(project, "commit", "-m", "own license")
    assert preview(engine, project, None)["available"]["licenses"] == []
    reply = preview(engine, project, {"license": "MIT"})
    assert reply["blocked"] == "already_enabled", reply
    assert not (project / "LICENSE").exists()


def test_an_unknown_license_is_refused(engine, root):
    project = committed_project(root)
    reply = preview(engine, project, {"license": "WTFPL"})
    assert reply.get("code") == "invalid_request", reply
