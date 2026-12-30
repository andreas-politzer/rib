from pathlib import Path

import pytest
from helpers import REPO_URL, open_draft, result_of, run

from rib import hooks
from rib.runner import (
    STEPS,
    image_reference,
    planned_steps,
    uv_build_range,
)


def test_helpers():
    assert uv_build_range("uv 0.13.9 (abc 2026-01-01)") == ">=0.13.9,<0.14.0"
    assert uv_build_range("uv 1.2.3") is None
    assert uv_build_range("garbage") is None
    assert image_reference(REPO_URL, "x") == "ghcr.io/some-owner/mein-tool:latest"
    assert image_reference("http://example.com/a/b", "x") is None
    draft = {"github": {"create": False, "push": True}, "docker_push": False}
    assert planned_steps({**draft, "apps_to_open": []}, ["finder"]) == [
        "validate",
        "create_project",
        "install_packages",
        "verify_project",
        "init_git",
    ]


def test_full_run(engine, tools, root):
    draft_id = open_draft(engine)
    replies = run(engine, "generate", draft_id, root)
    result = result_of(replies)
    assert result["id"] == "g1" and result["ok"] is True
    assert result["final_state"] == "COMPLETED"
    assert result["repo_url"] == REPO_URL
    assert result["failed_step"] is None and result["can_resume"] is False
    assert result["project_path"].endswith("Developer/mein-tool")
    target = root / "mein-tool"
    assert (target / "pyproject.toml").exists()
    assert (target / ".github/workflows/ci.yml").exists()

    assert tools.commands == [
        ("uv", "add", "--dev", "pytest", "ruff", "ty", "ipykernel"),
        ("uv", "add", "pandas"),
        ("uv", "sync"),
        ("uv", "run", "pytest", "-q"),
        ("uv", "run", "ruff", "check", "."),
        ("uv", "run", "ty", "check"),
        ("git", "init", "-b", "main"),
        ("git", "add", "-A"),
        ("git", "commit", "-m", "Initial commit"),
        (
            "gh",
            "repo",
            "create",
            "mein-tool",
            "--private",
            "--source",
            ".",
            "--remote",
            "origin",
            "--description",
            "A tool",
        ),
        ("git", "push", "-u", "origin", "main"),
        ("open", str(target)),
    ]
    assert engine.store.get(draft_id)["status"] == "completed"


def test_events_come_in_order_with_the_request_id(engine, root):
    draft_id = open_draft(engine, github={"create": False})
    replies = run(engine, "generate", draft_id, root)
    assert all(r["id"] == "g1" and r["v"] == 1 for r in replies)
    first = replies[0]
    assert first["type"] == "progress"
    assert [s["step"] for s in first["steps"]] == list(STEPS)
    statuses = {s["step"]: s["status"] for s in first["steps"]}
    assert statuses["create_github_repo"] == "skipped"
    assert statuses["push_docker_image"] == "skipped"
    assert statuses["install_packages"] == "pending"
    steps = [
        (r["step"], r["status"])
        for r in replies
        if r["type"] == "progress" and "step" in r
    ]
    assert steps[:4] == [
        ("validate", "started"),
        ("validate", "done"),
        ("create_project", "started"),
        ("create_project", "done"),
    ]
    states = {r["step"]: r["state"] for r in replies if r.get("status") == "done"}
    assert states["verify_project"] == "VERIFIED"
    assert states["open_apps"] is None
    outputs = [r for r in replies if r["type"] == "output"]
    assert outputs and {r["stream"] for r in outputs} == {"stdout"}


def test_events_are_passed_on_while_running(engine, root):
    draft_id = open_draft(engine, github={"create": False})
    seen = []
    replies = engine.handle(
        {
            "v": 1,
            "id": "g2",
            "type": "generate",
            "draft_id": draft_id,
            "target_dir": str(root / "mein-tool"),
        },
        emit=seen.append,
    )
    assert len(replies) == 1 and replies[0]["type"] == "result"
    assert seen and all(r["type"] in {"progress", "output"} for r in seen)


def test_validation_failure_changes_nothing(engine, tools, root):
    (root / "mein-tool").mkdir()
    draft_id = open_draft(engine)
    replies = run(engine, "generate", draft_id, root)
    error = replies[-1]
    assert error["type"] == "error" and error["code"] == "target_exists"
    assert ("validate", "failed") in [
        (r["step"], r["status"])
        for r in replies
        if r["type"] == "progress" and "step" in r
    ]
    assert tools.commands == []
    assert engine.store.get(draft_id)["status"] == "open"


def test_missing_git_identity_blocks(engine, env, tools, root):
    env.identity = False
    draft_id = open_draft(engine)
    assert run(engine, "generate", draft_id, root)[-1]["code"] == "git_identity_missing"
    assert tools.commands == []


def test_second_generate_is_locked(engine, root):
    draft_id = open_draft(engine, github={"create": False})
    assert result_of(run(engine, "generate", draft_id, root))["ok"] is True
    again = run(engine, "generate", draft_id, root, request_id="g3")
    assert again[-1]["code"] == "draft_locked"


def test_repo_name_taken_then_resume(engine, tools, root):
    tools.fail[("gh", "repo", "create")] = (
        1,
        ["GraphQL: Name already exists on this account (createRepository)"],
    )
    draft_id = open_draft(engine)
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["ok"] is False
    assert result["final_state"] == "github_pending"
    assert result["failed_step"] == "create_github_repo"
    assert result["can_resume"] is True
    assert result["error"]["code"] == "repo_name_taken"
    assert "type" not in result["error"]
    assert engine.store.get(draft_id)["status"] == "failed_resumable"
    assert len(tools.ran("git", "commit")) == 1

    tools.fail.clear()
    done = result_of(run(engine, "resume", draft_id, root, request_id="r2"))
    assert done["ok"] is True and done["final_state"] == "COMPLETED"
    assert done["repo_url"] == REPO_URL
    assert len(tools.ran("git", "commit")) == 1  # no second commit
    assert len(tools.ran("uv", "add")) == 2  # nothing reinstalled
    assert len(tools.ran("gh", "repo", "create")) == 2  # the retry only
    assert engine.store.get(draft_id)["status"] == "completed"


def test_resume_announces_finished_steps_as_done(engine, tools, root):
    tools.fail[("git", "push")] = (1, ["rejected"])
    draft_id = open_draft(engine)
    result_of(run(engine, "generate", draft_id, root))
    tools.fail.clear()
    replies = run(engine, "resume", draft_id, root, request_id="r2")
    statuses = {s["step"]: s["status"] for s in replies[0]["steps"]}
    assert statuses["create_project"] == "done"
    assert statuses["push_initial_commit"] == "pending"
    started = [r["step"] for r in replies if r.get("status") == "started"]
    assert started == ["push_initial_commit", "open_apps"]


def test_failed_install_keeps_the_project_and_can_resume(engine, tools, root):
    tools.fail[("uv", "add", "--dev")] = (2, ["error: no solution found"])
    draft_id = open_draft(engine, github={"create": False})
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["final_state"] == "failed"
    assert result["failed_step"] == "install_packages"
    assert result["error"]["code"] == "step_failed"
    assert result["error"]["details"]["step"] == "install_packages"
    assert result["error"]["details"]["output"] == ["error: no solution found"]
    assert (root / "mein-tool" / "pyproject.toml").exists()

    tools.fail.clear()
    done = result_of(run(engine, "resume", draft_id, root, request_id="r2"))
    assert done["final_state"] == "COMPLETED"


def test_resume_needs_a_failed_run(engine, root):
    draft_id = open_draft(engine)
    assert run(engine, "resume", draft_id, root)[-1]["code"] == "resume_not_possible"
    unknown = run(engine, "resume", "no-such-id-1", root)
    assert unknown[-1]["code"] == "draft_not_found"


def test_a_run_whose_engine_died_can_be_resumed(engine, root):
    draft_id = open_draft(engine)
    record = engine.store.start_run(draft_id, str(root / "mein-tool"))
    run_state = record["run"]
    assert engine.store.get(draft_id)["status"] == "running"
    # Our own process is alive, so this run cannot be taken over.
    assert run(engine, "resume", draft_id, root)[-1]["code"] == "resume_not_possible"
    run_state["pid"] = 2**22 + 12345  # no such process
    engine.store.save_run(draft_id, run_state)
    assert engine.store.resume_run(draft_id)["status"] == "running"


def test_docker_image_push(engine, tools, root):
    draft_id = open_draft(
        engine,
        template_options={"dockerfile": True},
        docker_push=True,
    )
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["image_ref"] == "ghcr.io/some-owner/mein-tool:latest"
    assert result["image_refs"] == ["ghcr.io/some-owner/mein-tool:latest"]
    assert result["local_image"] == "mein-tool:latest"
    assert tools.ran("docker") == [
        ("docker", "build", "-t", "mein-tool", "."),
        ("docker", "tag", "mein-tool", "ghcr.io/some-owner/mein-tool:latest"),
        ("docker", "push", "ghcr.io/some-owner/mein-tool:latest"),
    ]


def test_docker_build_only_stays_local(engine, tools, root):
    draft_id = open_draft(
        engine, template_options={"dockerfile": True}, docker_build=True
    )
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["final_state"] == "COMPLETED"
    assert result["local_image"] == "mein-tool:latest"
    assert result["image_ref"] is None and result["image_refs"] == []
    assert tools.ran("docker") == [("docker", "build", "-t", "mein-tool", ".")]


def test_docker_hub_push_needs_no_github(engine, tools, root):
    draft_id = open_draft(
        engine,
        template_options={"dockerfile": True},
        github={"create": False},
        docker_push=["dockerhub"],
        docker_hub_user="hub4name",
    )
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["final_state"] == "COMPLETED"
    assert result["image_ref"] == "hub4name/mein-tool:latest"
    assert result["image_refs"] == ["hub4name/mein-tool:latest"]
    assert tools.ran("docker") == [
        ("docker", "build", "-t", "mein-tool", "."),
        ("docker", "tag", "mein-tool", "hub4name/mein-tool:latest"),
        ("docker", "push", "hub4name/mein-tool:latest"),
    ]


def test_docker_push_to_both_registries(engine, tools, root):
    draft_id = open_draft(
        engine,
        template_options={"dockerfile": True},
        docker_push=["dockerhub", "ghcr"],
        docker_hub_user="hub4name",
    )
    result = result_of(run(engine, "generate", draft_id, root))
    refs = ["ghcr.io/some-owner/mein-tool:latest", "hub4name/mein-tool:latest"]
    assert result["image_refs"] == refs
    assert result["image_ref"] == refs[0]
    assert [c[1] for c in tools.ran("docker")] == [
        "build",
        "tag",
        "push",
        "tag",
        "push",
    ]


def test_a_refused_push_gets_its_own_error_code(engine, tools, root):
    tools.fail[("docker", "push")] = (
        1,
        ["push access denied, repository does not exist: insufficient_scope"],
    )
    draft_id = open_draft(
        engine,
        template_options={"dockerfile": True},
        github={"create": False},
        docker_push=["dockerhub"],
        docker_hub_user="hub4name",
    )
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["final_state"] == "image_push_pending"
    assert result["failed_step"] == "push_docker_image"
    assert result["error"]["code"] == "docker_push_denied"
    assert result["error"]["details"]["exit_code"] == 1
    assert "Docker Desktop" in result["error"]["message"]


def test_docker_failure_leaves_an_image_push_pending(engine, tools, root):
    tools.fail[("docker", "push")] = (1, ["denied: permission_denied"])
    draft_id = open_draft(
        engine, template_options={"dockerfile": True}, docker_push=True
    )
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["final_state"] == "image_push_pending"
    assert result["failed_step"] == "push_docker_image"
    assert result["repo_url"] == REPO_URL  # the repository stands
    tools.fail.clear()
    done = result_of(run(engine, "resume", draft_id, root, request_id="r2"))
    assert done["final_state"] == "COMPLETED"
    assert len(tools.ran("docker", "build")) == 1  # the build step is already done


@pytest.mark.parametrize(
    "license_id, first_words",
    [("Apache-2.0", "Apache License"), ("GPL-3.0", "GNU GENERAL PUBLIC LICENSE")],
)
def test_the_license_text_ships_with_rib(engine, tools, root, license_id, first_words):
    draft_id = open_draft(engine, github={"create": False, "license": license_id})
    result = result_of(run(engine, "generate", draft_id, root))
    assert first_words in (root / "mein-tool" / "LICENSE").read_text()[:200]
    assert result["warnings"] == []
    assert not tools.ran("gh", "api")


def test_a_local_mit_license_names_the_git_user(engine, root):
    draft_id = open_draft(engine, github={"create": False, "license": "MIT"})
    result = result_of(run(engine, "generate", draft_id, root))
    assert "Max Muster" in (root / "mein-tool" / "LICENSE").read_text()
    assert result["warnings"] == []


def test_a_mit_license_without_a_git_name_is_a_warning(engine, tools, root):
    tools.captures.pop(("git", "config", "user.name"))
    draft_id = open_draft(engine, github={"create": False, "license": "MIT"})
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["ok"] is True
    assert "no holder" in result["warnings"][0]


def test_apps_open_and_missing_ones_warn(engine, env, tools, root):
    env.apps = {"warp", "finder"}
    draft_id = open_draft(
        engine, github={"create": False}, apps_to_open=["warp", "editor", "finder"]
    )
    result = result_of(run(engine, "generate", draft_id, root))
    target = str(root / "mein-tool")
    assert tools.ran("open") == [("open", target), ("open", "-a", "Warp", target)]
    assert result["ok"] is True
    assert result["warnings"] == ["The app 'editor' was not found and stays closed."]


def test_linux_opens_apps_without_waiting(engine, env, tools, root, monkeypatch):
    found = {
        "xdg-open": "/usr/bin/xdg-open",
        "konsole": "/usr/bin/konsole",
        "codium": "/usr/bin/codium",
    }
    monkeypatch.setattr("rib.runner.find_program", found.get)
    env.os_name = "linux"
    env.terminal_id = "konsole"
    env.apps = {"warp", "editor", "finder"}
    draft_id = open_draft(
        engine,
        github={"create": False},
        apps_to_open=["warp", "editor", "finder", "docker"],
    )
    result = result_of(run(engine, "generate", draft_id, root))
    target = str(root / "mein-tool")
    assert tools.ran("open") == []  # no Mac command on Linux
    assert tools.started == [
        ("/usr/bin/xdg-open", target),
        ("/usr/bin/codium", target),
        ("/usr/bin/konsole",),
    ]
    assert result["ok"] is True
    assert (
        result["warnings"] == []
    )  # Docker has no desktop app on Linux: skipped quietly


def test_windows_opens_a_shell_in_its_own_console(
    engine, env, tools, root, monkeypatch
):
    found = {"explorer": "C:/explorer.exe", "powershell": "C:/ps.exe"}
    monkeypatch.setattr("rib.runner.find_program", found.get)
    env.os_name = "windows"
    env.terminal_id = "powershell"
    env.apps = {"warp", "finder"}
    draft_id = open_draft(
        engine, github={"create": False}, apps_to_open=["warp", "finder"]
    )
    result = result_of(run(engine, "generate", draft_id, root))
    target = str(root / "mein-tool")
    assert tools.started == [("C:/explorer.exe", target), ("C:/ps.exe",)]
    assert tools.started_with_console == [False, True]
    assert result["ok"] is True and result["warnings"] == []


def test_linux_app_that_cannot_start_is_only_a_warning(
    engine, env, tools, root, monkeypatch
):
    monkeypatch.setattr(
        "rib.runner.find_program", {"xdg-open": "/usr/bin/xdg-open"}.get
    )
    env.os_name = "linux"
    env.apps = {"finder"}
    tools.start_ok = False
    draft_id = open_draft(engine, github={"create": False})
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["ok"] is True and result["final_state"] == "COMPLETED"
    assert result["warnings"] == ["The app 'finder' could not be opened."]


def test_an_app_that_will_not_open_is_only_a_warning(engine, tools, root):
    tools.fail[("open",)] = (1, ["not found"])
    draft_id = open_draft(engine, github={"create": False})
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["ok"] is True and result["final_state"] == "COMPLETED"
    assert result["warnings"] == ["The app 'finder' could not be opened."]


def test_gh_not_signed_in_at_the_github_step(engine, env, tools, root):
    draft_id = open_draft(engine)
    env.gh = True
    original = env.gh_authenticated
    calls = []

    def flaky():
        calls.append(1)
        return len(calls) == 1  # fine during validation, gone later

    env.gh_authenticated = flaky
    result = result_of(run(engine, "generate", draft_id, root))
    env.gh_authenticated = original
    assert result["final_state"] == "github_pending"
    assert result["error"]["code"] == "gh_not_authenticated"


def test_docker_not_running_blocks_before_anything_happens(engine, env, root):
    env.docker = False
    draft_id = open_draft(
        engine,
        docker_push=True,
        template_options={"dockerfile": True},
        github={"create": True},
    )
    error = run(engine, "generate", draft_id, root)[-1]
    assert error["code"] == "docker_not_running"
    assert not (root / "mein-tool").exists()
    assert engine.store.get(draft_id)["status"] == "open"


def test_uv_missing_blocks_before_anything_happens(engine, tools, root):
    tools.captures.pop(("uv", "--version"))
    draft_id = open_draft(engine)
    error = run(engine, "generate", draft_id, root)[-1]
    assert error["code"] == "step_failed"
    assert not (root / "mein-tool").exists()


def test_resume_after_a_refused_push_can_correct_the_hub_name(engine, tools, root):
    tools.fail[("docker", "push")] = (1, ["denied: requested access is denied"])
    draft_id = open_draft(
        engine,
        template_options={"dockerfile": True},
        github={"create": False},
        docker_push=["dockerhub"],
        docker_hub_user="hub4name",
    )
    first = result_of(run(engine, "generate", draft_id, root))
    assert first["error"]["code"] == "docker_push_denied"
    tools.fail.clear()
    done = result_of(
        run(
            engine,
            "resume",
            draft_id,
            root,
            request_id="r2",
            docker_hub_user=" Rightname ",
        )
    )
    assert done["final_state"] == "COMPLETED"
    assert done["image_ref"] == "rightname/mein-tool:latest"
    assert any(
        cmd[:2] == ("docker", "push") and "rightname/" in cmd[2]
        for cmd in tools.commands
    )


def test_a_hub_name_is_only_corrected_when_the_push_stopped(engine, tools, root):
    draft_id = open_draft(
        engine, template_options={"dockerfile": True}, github={"create": False}
    )
    result_of(run(engine, "generate", draft_id, root))
    reply = run(
        engine, "resume", draft_id, root, request_id="r2", docker_hub_user="rightname"
    )
    assert reply[-1]["code"] == "resume_not_possible"


def test_a_wrong_hub_name_on_resume_is_refused_and_changes_nothing(engine, tools, root):
    tools.fail[("docker", "push")] = (1, ["denied: requested access is denied"])
    draft_id = open_draft(
        engine,
        template_options={"dockerfile": True},
        github={"create": False},
        docker_push=["dockerhub"],
        docker_hub_user="hub4name",
    )
    result_of(run(engine, "generate", draft_id, root))
    bad = run(engine, "resume", draft_id, root, request_id="r2", docker_hub_user="X!")
    assert bad[-1]["code"] == "invalid_draft"
    tools.fail.clear()
    done = result_of(run(engine, "resume", draft_id, root, request_id="r3"))
    assert "hub4name/" in done["image_ref"]


def test_resume_can_change_where_the_image_goes(engine, tools, root):
    tools.fail[("docker", "push")] = (1, ["denied: requested access is denied"])
    draft_id = open_draft(
        engine,
        template_options={"dockerfile": True},
        github={"create": False},
        docker_push=["dockerhub"],
        docker_hub_user="hub4name",
    )
    result_of(run(engine, "generate", draft_id, root))
    tools.fail.clear()
    done = result_of(
        run(engine, "resume", draft_id, root, request_id="r2", docker_push=[])
    )
    assert done["final_state"] == "COMPLETED"
    assert done["image_ref"] is None


def test_ghcr_needs_a_repository_when_added_on_resume(engine, tools, root):
    tools.fail[("docker", "push")] = (1, ["denied: requested access is denied"])
    draft_id = open_draft(
        engine,
        template_options={"dockerfile": True},
        github={"create": False},
        docker_push=["dockerhub"],
        docker_hub_user="hub4name",
    )
    result_of(run(engine, "generate", draft_id, root))
    bad = run(engine, "resume", draft_id, root, request_id="r2", docker_push=["ghcr"])
    assert bad[-1]["code"] == "invalid_draft"
    assert bad[-1]["details"]["field"] == "docker_push"


def test_an_empty_hub_name_is_fine_when_only_ghcr_is_chosen(engine, tools, root):
    tools.fail[("docker", "push")] = (1, ["denied: requested access is denied"])
    draft_id = open_draft(
        engine,
        template_options={"dockerfile": True},
        docker_push=["dockerhub"],
        docker_hub_user="hub4name",
    )
    result_of(run(engine, "generate", draft_id, root))
    tools.fail.clear()
    done = result_of(
        run(
            engine,
            "resume",
            draft_id,
            root,
            request_id="r2",
            docker_push=["ghcr"],
            docker_hub_user="",
        )
    )
    assert done["final_state"] == "COMPLETED"
    assert done["image_ref"].startswith("ghcr.io/")


def test_an_empty_hub_name_is_refused_when_docker_hub_is_chosen(engine, tools, root):
    tools.fail[("docker", "push")] = (1, ["denied: requested access is denied"])
    draft_id = open_draft(
        engine,
        template_options={"dockerfile": True},
        docker_push=["dockerhub"],
        docker_hub_user="hub4name",
    )
    result_of(run(engine, "generate", draft_id, root))
    bad = run(
        engine,
        "resume",
        draft_id,
        root,
        request_id="r2",
        docker_push=["dockerhub"],
        docker_hub_user="",
    )
    assert bad[-1]["code"] == "invalid_draft"
    assert bad[-1]["details"]["field"] == "docker_hub_user"


def test_a_draft_can_be_reopened_after_a_failure_before_the_folder_existed(
    engine, tools, root, monkeypatch
):
    draft_id = open_draft(engine)

    def broken(*args, **kwargs):
        raise OSError("not a directory")

    monkeypatch.setattr("rib.runner.create_project_dir", broken)
    failed = result_of(run(engine, "generate", draft_id, root))
    assert failed["failed_step"] == "create_project"
    assert not (root / "mein-tool").exists()
    monkeypatch.undo()

    reopened = run(engine, "reopen_draft", draft_id, root, request_id="r2")[-1]
    assert reopened["type"] == "result"
    assert reopened["draft"]["project_name"]

    again = result_of(
        run(
            engine,
            "generate",
            draft_id,
            root,
            request_id="g2",
            target_dir=str(root / "anderer-ordner"),
        )
    )
    assert again["final_state"] == "COMPLETED"


def test_a_draft_cannot_be_reopened_once_the_project_exists(engine, tools, root):
    tools.fail[("docker", "push")] = (1, ["denied: requested access is denied"])
    draft_id = open_draft(
        engine,
        template_options={"dockerfile": True},
        github={"create": False},
        docker_push=["dockerhub"],
        docker_hub_user="hub4name",
    )
    result_of(run(engine, "generate", draft_id, root))
    reply = run(engine, "reopen_draft", draft_id, root, request_id="r2")[-1]
    assert reply["code"] == "resume_not_possible"


def test_a_draft_can_be_reopened_after_the_packages_failed(engine, tools, root):
    tools.fail[("uv", "add")] = (1, ["No solution found when resolving dependencies"])
    draft_id = open_draft(engine)
    failed = result_of(run(engine, "generate", draft_id, root))
    assert failed["failed_step"] == "install_packages"
    assert (root / "mein-tool").exists()  # the half-made folder stays

    reopened = run(engine, "reopen_draft", draft_id, root, request_id="r2")[-1]
    assert reopened["type"] == "result"

    del tools.fail[("uv", "add")]
    again = result_of(
        run(
            engine,
            "generate",
            draft_id,
            root,
            request_id="g2",
            target_dir=str(root / "mein-tool-2"),
        )
    )
    assert again["final_state"] == "COMPLETED"


def test_a_draft_cannot_be_reopened_once_github_was_touched(engine, tools, root):
    tools.fail[("gh", "repo")] = (1, ["boom"])
    draft_id = open_draft(engine)
    failed = result_of(run(engine, "generate", draft_id, root))
    assert failed["failed_step"] == "create_github_repo"
    reply = run(engine, "reopen_draft", draft_id, root, request_id="r2")[-1]
    assert reply["code"] == "resume_not_possible"


def test_start_folder_is_the_parent_of_the_last_created_project(engine, root):
    def offered():
        reply = engine.handle({"v": 1, "id": "o1", "type": "get_options"})[0]
        return reply["defaults"]["target_parent"]

    assert offered() == str(root)
    draft_id = open_draft(engine)
    sub = root / "clients"
    sub.mkdir()
    run(engine, "generate", draft_id, root, target_dir=str(sub / "mein-tool"))
    assert Path(offered()).expanduser() == sub


def test_start_folder_ignores_a_folder_outside_the_root_or_gone(engine, root, tmp_path):
    engine.state_path.write_text(f"last_parent: {tmp_path}\n", encoding="utf-8")
    reply = engine.handle({"v": 1, "id": "o1", "type": "get_options"})[0]
    assert reply["defaults"]["target_parent"] == str(root)
    engine.state_path.write_text(f"last_parent: {root / 'gone'}\n", encoding="utf-8")
    reply = engine.handle({"v": 1, "id": "o2", "type": "get_options"})[0]
    assert reply["defaults"]["target_parent"] == str(root)


def test_a_failed_run_does_not_change_the_start_folder(engine, root, tools):
    draft_id = open_draft(engine)
    sub = root / "clients"
    sub.mkdir()
    (sub / "mein-tool").mkdir()  # taken, so the run is refused
    run(engine, "generate", draft_id, root, target_dir=str(sub / "mein-tool"))
    reply = engine.handle({"v": 1, "id": "o1", "type": "get_options"})[0]
    assert reply["defaults"]["target_parent"] == str(root)


def test_the_same_folder_can_be_used_again_after_a_failed_package_install(
    engine, tools, root
):
    tools.fail[("uv", "add")] = (1, ["No solution found"])
    draft_id = open_draft(engine, extra_packages=["rich>=999"])
    failed = result_of(run(engine, "generate", draft_id, root))
    assert failed["failed_step"] == "install_packages"
    target = root / "mein-tool"
    marker = target / "pyproject.toml"
    before = marker.read_text(encoding="utf-8")

    run(engine, "reopen_draft", draft_id, root, request_id="r2")
    update = engine.handle(
        {"v": 1, "id": "u1", "type": "get_draft", "draft_id": draft_id}
    )[-1]
    draft = {**update["draft"], "extra_packages": []}
    saved = engine.handle(
        {
            "v": 1,
            "id": "u2",
            "type": "update_draft",
            "draft_id": draft_id,
            "base_revision": update["revision"],
            "draft": draft,
        }
    )[-1]
    assert saved["type"] == "result"

    review = engine.handle(
        {
            "v": 1,
            "id": "c1",
            "type": "check_draft",
            "draft_id": draft_id,
            "draft": draft,
            "target_dir": str(target),
        }
    )[-1]
    assert review["can_generate"] is True
    assert review["items"][0]["key"] == "target.continue"

    del tools.fail[("uv", "add")]
    again = result_of(run(engine, "generate", draft_id, root, request_id="g2"))
    assert again["final_state"] == "COMPLETED"
    assert marker.read_text(encoding="utf-8") == before  # not rendered again


def test_the_same_folder_is_refused_if_the_files_would_differ(engine, tools, root):
    tools.fail[("uv", "add")] = (1, ["No solution found"])
    draft_id = open_draft(engine)
    result_of(run(engine, "generate", draft_id, root))
    run(engine, "reopen_draft", draft_id, root, request_id="r2")
    draft = engine.handle(
        {"v": 1, "id": "u1", "type": "get_draft", "draft_id": draft_id}
    )[-1]
    changed = {**draft["draft"], "folders": ["data"]}
    review = engine.handle(
        {
            "v": 1,
            "id": "c1",
            "type": "check_draft",
            "draft_id": draft_id,
            "draft": changed,
            "target_dir": str(root / "mein-tool"),
        }
    )[-1]
    assert review["can_generate"] is False
    assert review["items"][0]["key"] == "target.exists"


def test_pre_commit_hooks_are_installed_after_the_first_commit(engine, tools, root):
    draft_id = open_draft(engine, template_options={"ci": True, "precommit": True})
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["ok"] is True and result["warnings"] == []
    assert tools.ran("uv", "add", "--dev")[0] == (
        "uv",
        "add",
        "--dev",
        "pytest",
        "ruff",
        "ty",
        "pre-commit",
        "ipykernel",
    )
    hook = (
        "uv",
        "run",
        "pre-commit",
        "install",
        "--allow-missing-config",
        "--hook-type",
        "pre-commit",
        "--hook-type",
        "pre-push",
    )
    assert hook in tools.commands
    assert tools.commands.index(hook) > tools.commands.index(
        ("git", "commit", "-m", "Initial commit")
    )
    assert (root / "mein-tool" / ".pre-commit-config.yaml").exists()


def test_a_failed_hook_install_is_only_a_warning(engine, tools, root):
    tools.fail[("uv", "run", "pre-commit")] = (1, ["no"])
    draft_id = open_draft(engine, template_options={"precommit": True})
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["ok"] is True and result["final_state"] == "COMPLETED"
    assert "pre-commit hooks could not be installed" in result["warnings"][0]


def test_without_the_option_there_are_no_hooks(engine, tools, root):
    draft_id = open_draft(engine)
    result_of(run(engine, "generate", draft_id, root))
    assert not tools.ran("uv", "run", "pre-commit")
    assert "pre-commit" not in tools.ran("uv", "add", "--dev")[0]
    assert not (root / "mein-tool" / ".pre-commit-config.yaml").exists()


@pytest.mark.parametrize("own", [False, True])
def test_git_hooks_without_python(engine, tools, root, monkeypatch, own):
    # What counts as hooks of the user is tested with real Git in test_retrofit.py.
    monkeypatch.setattr(hooks, "other_hooks", lambda _tools, _root: own)
    draft_id = open_draft(
        engine,
        ecosystems=["frontend"],
        catalog_packages=[],
        template_options={"precommit": True},
    )
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["ok"] is True
    executable = (
        "git",
        "update-index",
        "--chmod=+x",
        ".githooks/pre-commit",
        ".githooks/pre-push",
    )
    assert executable in tools.ran("git", "update-index")
    enabled = tools.ran("git", "config", "core.hooksPath")
    assert enabled == (
        [] if own else [("git", "config", "core.hooksPath", ".githooks")]
    )
    assert any(".githooks" in warning for warning in result["warnings"]) is own


FRONTEND_COMMANDS = [
    ("npm", "install"),
    ("npm", "run", "lint"),
    ("npm", "test"),
    ("npm", "run", "build"),
]


def test_steps_follow_the_parts_of_the_project():
    base = {
        "github": {"create": False, "push": True},
        "docker_push": [],
        "apps_to_open": [],
    }
    only_frontend = planned_steps({**base, "ecosystems": ["frontend"]}, [])
    assert only_frontend == [
        "validate",
        "create_project",
        "install_frontend",
        "verify_frontend",
        "init_git",
    ]
    both = planned_steps({**base, "ecosystems": ["python", "frontend"]}, [])
    assert both == [
        "validate",
        "create_project",
        "install_packages",
        "install_frontend",
        "verify_project",
        "verify_frontend",
        "init_git",
    ]
    assert "install_frontend" not in planned_steps(
        {**base, "ecosystems": ["python"]}, []
    )


def test_a_frontend_only_run_uses_npm_and_no_uv(engine, tools, root):
    tools.captures.pop(("uv", "--version"))  # uv is not needed here
    draft_id = open_draft(
        engine,
        ecosystems=["frontend"],
        catalog_packages=[],
        github={"create": False},
        template_options={"ci": True},
    )
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["final_state"] == "COMPLETED"
    assert [c for c in tools.commands if c[0] in ("npm", "uv")] == FRONTEND_COMMANDS
    target = root / "mein-tool"
    assert (target / "package.json").exists()
    assert not (target / "pyproject.toml").exists()


def test_a_run_with_both_parts_installs_python_first_and_checks_each(
    engine, tools, root
):
    draft_id = open_draft(
        engine,
        ecosystems=["python", "frontend"],
        catalog_packages=[],
        github={"create": False},
    )
    replies = run(engine, "generate", draft_id, root)
    assert result_of(replies)["final_state"] == "COMPLETED"
    order = [c[:2] for c in tools.commands if c[0] in ("npm", "uv")]
    assert order.index(("uv", "add")) < order.index(("npm", "install"))
    assert order.index(("npm", "install")) < order.index(("uv", "run"))
    assert order[-1] == ("npm", "run")
    target = root / "mein-tool"
    assert (target / "pyproject.toml").exists()
    assert (target / "frontend" / "package.json").exists()
    states = {r["step"]: r["state"] for r in replies if r.get("status") == "done"}
    assert states["install_frontend"] == "PACKAGES_INSTALLED"
    assert states["verify_frontend"] == "VERIFIED"


def test_old_node_blocks_before_anything_happens(engine, env, root):
    env.node = "v20.19.0"
    draft_id = open_draft(
        engine, ecosystems=["frontend"], catalog_packages=[], github={"create": False}
    )
    error = run(engine, "generate", draft_id, root)[-1]
    assert error["code"] == "node_unavailable"
    assert not (root / "mein-tool").exists()


def test_a_failed_npm_install_can_be_reopened_and_uses_the_same_folder(
    engine, tools, root
):
    tools.fail[("npm", "install")] = (1, ["npm error network"])
    draft_id = open_draft(
        engine, ecosystems=["frontend"], catalog_packages=[], github={"create": False}
    )
    failed = result_of(run(engine, "generate", draft_id, root))
    assert failed["failed_step"] == "install_frontend"
    assert (root / "mein-tool").exists()

    assert run(engine, "reopen_draft", draft_id, root, request_id="r2")[-1]["ok"]
    del tools.fail[("npm", "install")]
    again = result_of(run(engine, "generate", draft_id, root, request_id="g2"))
    assert again["final_state"] == "COMPLETED"


def test_docker_image_of_a_frontend_only_project(engine, tools, root):
    draft_id = open_draft(
        engine,
        ecosystem=None,
        ecosystems=["frontend"],
        catalog_packages=[],
        template_options={"dockerfile": True},
        docker_push=True,
    )
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["final_state"] == "COMPLETED", result
    assert result["local_images"] == ["mein-tool:latest"]
    assert result["image_refs"] == ["ghcr.io/some-owner/mein-tool:latest"]
    assert tools.ran("docker") == [
        ("docker", "build", "-t", "mein-tool", "."),
        ("docker", "tag", "mein-tool", "ghcr.io/some-owner/mein-tool:latest"),
        ("docker", "push", "ghcr.io/some-owner/mein-tool:latest"),
    ]
    project = root / "mein-tool"
    assert (project / "Dockerfile").is_file()
    assert (project / "nginx.conf").is_file()
    assert "nginx" in (project / "Dockerfile").read_text()
    assert "node:22-alpine" in (project / "Dockerfile").read_text()


def test_docker_images_of_a_project_with_both_parts(engine, tools, root):
    draft_id = open_draft(
        engine,
        ecosystem=None,
        ecosystems=["python", "frontend"],
        template_options={"dockerfile": True},
        docker_push=["dockerhub", "ghcr"],
        docker_hub_user="hub4name",
    )
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["final_state"] == "COMPLETED", result
    assert result["local_images"] == ["mein-tool:latest", "mein-tool-frontend:latest"]
    assert result["image_refs"] == [
        "ghcr.io/some-owner/mein-tool:latest",
        "hub4name/mein-tool:latest",
        "ghcr.io/some-owner/mein-tool-frontend:latest",
        "hub4name/mein-tool-frontend:latest",
    ]
    assert tools.ran("docker")[:2] == [
        ("docker", "build", "-t", "mein-tool", "."),
        ("docker", "build", "-t", "mein-tool-frontend", "frontend"),
    ]
    project = root / "mein-tool"
    assert "uv" in (project / "Dockerfile").read_text()
    assert "nginx" in (project / "frontend" / "Dockerfile").read_text()
    assert (project / "frontend" / ".dockerignore").is_file()
