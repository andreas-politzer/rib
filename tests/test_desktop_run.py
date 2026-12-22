"""The desktop part on the review page, in the step list and in a run."""

from pathlib import Path

import pytest
from helpers import open_draft, result_of, run
from test_check import FakeEnv, items_by_id

from rib.check import check_draft
from rib.draft import validate_draft
from rib.runner import STEPS, planned_steps
from rib.store import REOPENABLE_STEPS
from rib.system import LINUX_DESKTOP_MODULES
from tests.test_system import make

DESKTOP = {"project_name": "Mein Tool", "ecosystems": ["frontend", "desktop"]}


def report(env, target):
    draft = validate_draft(DESKTOP)
    return check_draft(draft, str(target), env)


@pytest.fixture
def fake(tmp_path):
    root = tmp_path / "Developer"
    root.mkdir()
    return FakeEnv(root), root / "mein-tool"


def desktop_item(env, target):
    return items_by_id(report(env, target))["desktop"]


# --- the review page --------------------------------------------------------------


def test_everything_in_place_is_ok(fake):
    item = desktop_item(*fake)
    assert item["status"] == "ok"
    assert item["key"] == "desktop.ok"
    assert item["params"] == {"rust": "1.92.0"}


def test_the_item_follows_the_frontend_item_and_exists_only_with_the_part(fake):
    env, target = fake
    ids = [item["id"] for item in report(env, target)["items"]]
    assert ids.index("desktop") == ids.index("frontend") + 1
    plain = check_draft(
        validate_draft({"project_name": "Mein Tool", "ecosystems": ["frontend"]}),
        str(target),
        env,
    )
    assert "desktop" not in items_by_id(plain)


@pytest.mark.parametrize("missing", ["cargo", "rustc"])
def test_a_missing_rust_tool_blocks(fake, missing):
    env, target = fake
    setattr(env, missing, None)
    result = report(env, target)
    assert result["can_generate"] is False
    assert result["blocking_item"] == "desktop"
    item = items_by_id(result)["desktop"]
    assert item["key"] == "desktop.rust_missing"
    assert item["params"] == {"required": "1.90.0"}


def test_an_old_rust_blocks_and_the_minimum_itself_is_enough(fake):
    env, target = fake
    env.rustc = "rustc 1.89.2 (abc 2026-01-01)"
    item = desktop_item(env, target)
    assert item["key"] == "desktop.rust_too_old"
    assert item["params"] == {"found": "1.89.2", "required": "1.90.0"}
    env.rustc = "rustc 1.90.0 (abc 2026-01-01)"
    assert desktop_item(env, target)["status"] == "ok"


def test_an_unreadable_rust_version_never_blocks(fake):
    env, target = fake
    env.rustc = "rustc (something strange)"
    assert desktop_item(env, target)["status"] == "ok"


def test_missing_xcode_tools_block_with_their_own_text(fake):
    env, target = fake
    env.desktop_missing = ["xcode-select"]
    item = desktop_item(env, target)
    assert item["status"] == "error"
    assert item["key"] == "desktop.xcode_missing"
    assert "xcode-select --install" in item["detail"]


def test_missing_linux_libraries_are_named(fake):
    env, target = fake
    env.desktop_missing = ["gtk+-3.0", "openssl"]
    item = desktop_item(env, target)
    assert item["key"] == "desktop.system_missing"
    assert item["params"] == {"missing": "gtk+-3.0, openssl"}
    assert "gtk+-3.0, openssl" in item["detail"]


def test_where_the_system_cannot_be_checked_it_warns_and_does_not_block(fake):
    env, target = fake
    env.desktop_missing = None
    result = report(env, target)
    assert items_by_id(result)["desktop"]["status"] == "warning"
    assert result["can_generate"] is True


# --- what this machine says -----------------------------------------------------------


def test_rust_versions_come_from_cargo_and_rustc(tmp_path):
    env, _ = make(
        tmp_path,
        {
            ("cargo", "--version"): (0, "cargo 1.92.0 (abc 2026-01-01)\n"),
            ("rustc", "--version"): (0, "rustc 1.92.0 (abc 2026-01-01)\n"),
        },
    )
    assert env.cargo_version().startswith("cargo 1.92.0")
    assert env.rustc_version().startswith("rustc 1.92.0")
    gone, _ = make(tmp_path, {})
    assert gone.cargo_version() is None


def linux_env(tmp_path, monkeypatch, present, pkg_config=True):
    monkeypatch.setattr("rib.system.sys.platform", "linux")
    results = {("pkg-config", "--version"): (0 if pkg_config else 1, "0.29\n")}
    for module in LINUX_DESKTOP_MODULES:
        results[("pkg-config", "--exists", module)] = (
            0 if module in present else 1,
            "",
        )
    return make(tmp_path, results)


def test_linux_asks_pkg_config_for_every_library(tmp_path, monkeypatch):
    env, _ = linux_env(tmp_path, monkeypatch, set(LINUX_DESKTOP_MODULES))
    assert env.desktop_system_missing() == []
    present = set(LINUX_DESKTOP_MODULES) - {"webkit2gtk-4.1", "gtk+-3.0"}
    env, _ = linux_env(tmp_path, monkeypatch, present)
    assert env.desktop_system_missing() == ["webkit2gtk-4.1", "gtk+-3.0"]


def test_linux_without_pkg_config_names_pkg_config_only(tmp_path, monkeypatch):
    env, _ = linux_env(tmp_path, monkeypatch, set(), pkg_config=False)
    assert env.desktop_system_missing() == ["pkg-config"]


def test_the_linux_list_has_what_the_review_by_hand_asked_for():
    assert {"webkit2gtk-4.1", "gtk+-3.0", "librsvg-2.0", "openssl"} <= set(
        LINUX_DESKTOP_MODULES
    )
    assert "ayatana-appindicator3-0.1" in LINUX_DESKTOP_MODULES


def test_macos_asks_xcode_select(tmp_path, monkeypatch):
    monkeypatch.setattr("rib.system.sys.platform", "darwin")
    env, _ = make(tmp_path, {("xcode-select", "-p"): (0, "/Library/Developer\n")})
    assert env.desktop_system_missing() == []
    env, _ = make(tmp_path, {("xcode-select", "-p"): (2, "")})
    assert env.desktop_system_missing() == ["xcode-select"]


def test_windows_cannot_be_checked(tmp_path, monkeypatch):
    monkeypatch.setattr("rib.system.sys.platform", "win32")
    env, _ = make(tmp_path, {})
    assert env.desktop_system_missing() is None


def test_the_libraries_are_asked_once_in_a_short_while(tmp_path, monkeypatch):
    env, run_ = linux_env(tmp_path, monkeypatch, set(LINUX_DESKTOP_MODULES))
    env.desktop_system_missing()
    calls = len(run_.calls)
    env.desktop_system_missing()
    assert len(run_.calls) == calls


# --- steps and a run ---------------------------------------------------------------------


def test_the_new_step_comes_after_the_frontend_check_and_only_with_the_part():
    base = {
        "github": {"create": False, "push": True},
        "docker_push": [],
        "apps_to_open": [],
    }
    steps = planned_steps({**base, "ecosystems": ["frontend", "desktop"]}, [])
    assert steps == [
        "validate",
        "create_project",
        "install_frontend",
        "verify_frontend",
        "verify_desktop",
        "init_git",
    ]
    assert "verify_desktop" not in planned_steps(
        {**base, "ecosystems": ["frontend"]}, []
    )
    assert STEPS.index("verify_desktop") == STEPS.index("verify_frontend") + 1


def test_a_failed_rust_check_can_be_reopened():
    assert "verify_desktop" in REOPENABLE_STEPS


def desktop_draft(engine, **overrides):
    fields = {
        "ecosystems": ["frontend", "desktop"],
        "catalog_packages": [],
        "github": {"create": False},
        "template_options": {},
    }
    return open_draft(engine, **{**fields, **overrides})


def test_a_run_checks_the_rust_part_in_a_folder_outside_the_project(
    engine, tools, root
):
    replies = run(engine, "generate", desktop_draft(engine), root)
    assert result_of(replies)["final_state"] == "COMPLETED"
    cargo = [c for c in tools.commands if c[0] == "cargo"]
    assert len(cargo) == 1
    assert cargo[0][:2] == ("cargo", "check")
    assert cargo[0][2] == "--target-dir"
    scratch = Path(cargo[0][3])
    assert not scratch.is_relative_to(root)
    assert not scratch.exists()  # Rib removed it again
    order = [c[:3] for c in tools.commands if c[0] in ("npm", "cargo")]
    assert order.index(("npm", "run", "build")) < order.index(
        ("cargo", "check", "--target-dir")
    )
    states = {r["step"]: r["state"] for r in replies if r.get("status") == "done"}
    assert states["verify_desktop"] == "VERIFIED"
    assert (root / "mein-tool/src-tauri/tauri.conf.json").is_file()


def test_with_python_the_check_runs_in_the_frontend_folder(engine, tools, root):
    draft_id = desktop_draft(engine, ecosystems=["python", "frontend", "desktop"])
    assert (
        result_of(run(engine, "generate", draft_id, root))["final_state"] == "COMPLETED"
    )
    assert (root / "mein-tool/frontend/src-tauri/Cargo.toml").is_file()


def test_a_failed_cargo_check_stops_there_and_still_cleans_up(engine, tools, root):
    tools.fail[("cargo", "check")] = (101, ["error: linker `cc` not found"])
    draft_id = desktop_draft(engine)
    failed = result_of(run(engine, "generate", draft_id, root))
    assert failed["failed_step"] == "verify_desktop"
    assert not [c for c in tools.commands if c[0] == "git"]
    scratch = Path(next(c for c in tools.commands if c[0] == "cargo")[3])
    assert not scratch.exists()
    assert run(engine, "reopen_draft", draft_id, root, request_id="r2")[-1]["ok"]


def test_without_rust_nothing_is_created(engine, env, root):
    env.cargo = None
    error = run(engine, "generate", desktop_draft(engine), root)[-1]
    assert error["code"] == "desktop_unavailable"
    assert not (root / "mein-tool").exists()


def test_a_project_without_the_part_never_calls_cargo(engine, tools, root):
    draft_id = desktop_draft(engine, ecosystems=["frontend"])
    assert (
        result_of(run(engine, "generate", draft_id, root))["final_state"] == "COMPLETED"
    )
    assert not [c for c in tools.commands if c[0] == "cargo"]
