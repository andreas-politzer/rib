"""Build and push the Docker images of a listed project (docs/contract.md, 5.15)."""

import json

import pytest
from test_mock_matches_engine import MOCK
from test_publish import shape
from test_refit import call, make_project

from rib.messages import text

HUB = "testuser"


def project(root, name="Shop", ecosystems=("python",), dockerfile=True):
    options = {"dockerfile": True} if dockerfile else {}
    return make_project(
        root / name.lower(), name=name, ecosystems=ecosystems, options=options
    )


def push(engine, folder, user=HUB):
    return engine.handle(
        {
            "v": 1,
            "id": "d1",
            "type": "push_docker_project",
            "path": str(folder),
            "docker_hub_user": user,
        }
    )


def docker_commands(tools):
    return [c for c in tools.commands if c[0] == "docker"]


def test_the_preview_lists_the_image_and_changes_nothing(engine, root, env, tools):
    folder = project(root)
    env.logins = {"hub": HUB}
    before = sorted(p.as_posix() for p in folder.rglob("*"))
    reply = call(engine, "project_docker_preview", path=str(folder))
    assert reply["ok"] is True and reply["blocked"] is None
    assert reply["images"] == [
        {
            "image": "shop",
            "folder": ".",
            "dockerfile": "Dockerfile",
            "dockerfile_found": True,
        }
    ]
    assert reply["missing"] == []
    assert reply["docker_running"] is True
    assert reply["hub_signed_in"] is True and reply["hub_user"] == HUB
    assert tools.commands == []
    assert before == sorted(p.as_posix() for p in folder.rglob("*"))


def test_the_sign_in_is_unknown_when_docker_cannot_be_read(engine, root, env):
    folder = project(root)
    env.logins = None
    reply = call(engine, "project_docker_preview", path=str(folder))
    assert reply["hub_signed_in"] is None and reply["hub_user"] is None
    env.logins = {"ghcr.io": "someone"}
    reply = call(engine, "project_docker_preview", path=str(folder))
    assert reply["hub_signed_in"] is False and reply["hub_user"] is None


def test_without_a_dockerfile_on_disk_the_preview_is_blocked(engine, root):
    folder = project(root, dockerfile=False)
    reply = call(engine, "project_docker_preview", path=str(folder))
    assert reply["blocked"] == "no_dockerfile" and reply["missing"] == ["Dockerfile"]


def test_the_disk_decides_not_the_manifest(engine, root):
    folder = project(root)
    (folder / "Dockerfile").unlink()
    reply = call(engine, "project_docker_preview", path=str(folder))
    assert reply["blocked"] == "no_dockerfile"


def test_a_linked_dockerfile_does_not_count(engine, root, tmp_path):
    folder = project(root)
    (folder / "Dockerfile").unlink()
    elsewhere = tmp_path / "Dockerfile"
    elsewhere.write_text("FROM scratch\n", "utf-8")
    (folder / "Dockerfile").symlink_to(elsewhere)
    reply = call(engine, "project_docker_preview", path=str(folder))
    assert reply["blocked"] == "no_dockerfile"


def test_a_project_with_both_parts_has_two_images(engine, root):
    folder = project(root, ecosystems=("python", "frontend"))
    reply = call(engine, "project_docker_preview", path=str(folder))
    assert [(i["image"], i["folder"], i["dockerfile"]) for i in reply["images"]] == [
        ("shop", ".", "Dockerfile"),
        ("shop-frontend", "frontend", "frontend/Dockerfile"),
    ]
    assert reply["blocked"] is None
    (folder / "frontend" / "Dockerfile").unlink()
    reply = call(engine, "project_docker_preview", path=str(folder))
    assert reply["blocked"] == "no_dockerfile"
    assert reply["missing"] == ["frontend/Dockerfile"]


def test_docker_that_is_not_running_blocks(engine, root, env):
    folder = project(root)
    env.docker = False
    reply = call(engine, "project_docker_preview", path=str(folder))
    assert reply["blocked"] == "docker_not_running"
    assert reply["docker_running"] is False


def test_a_folder_without_manifest_is_not_a_project(engine, root):
    other = root / "plain"
    other.mkdir()
    for kind in ("project_docker_preview", "push_docker_project"):
        reply = call(engine, kind, path=str(other))
        assert reply["type"] == "error" and reply["code"] in (
            "project_not_found",
            "not_a_rib_project",
        )
    assert call(engine, "project_docker_preview")["code"] == "invalid_request"


def test_the_push_builds_tags_and_pushes_in_this_order(engine, root, tools):
    folder = project(root)
    replies = push(engine, folder)
    done = replies[-1]
    assert done["ok"] is True
    assert done["image_refs"] == [f"{HUB}/shop:latest"] and done["hub_user"] == HUB
    assert docker_commands(tools) == [
        ("docker", "build", "-t", "shop", "."),
        ("docker", "tag", "shop", f"{HUB}/shop:latest"),
        ("docker", "push", f"{HUB}/shop:latest"),
    ]
    steps = [r["step"] for r in replies if r.get("type") == "progress" and "step" in r]
    assert steps[0] == "check_state" and "push_docker_image" in steps


def test_the_hub_name_is_normalised_like_in_a_draft(engine, root, tools):
    folder = project(root)
    done = push(engine, folder, "  TestUser ")[-1]
    assert done["hub_user"] == HUB and done["image_refs"] == [f"{HUB}/shop:latest"]


def test_both_images_are_built_before_anything_is_pushed(engine, root, tools):
    folder = project(root, ecosystems=("python", "frontend"))
    done = push(engine, folder)[-1]
    assert done["image_refs"] == [f"{HUB}/shop:latest", f"{HUB}/shop-frontend:latest"]
    assert docker_commands(tools) == [
        ("docker", "build", "-t", "shop", "."),
        ("docker", "build", "-t", "shop-frontend", "frontend"),
        ("docker", "tag", "shop", f"{HUB}/shop:latest"),
        ("docker", "push", f"{HUB}/shop:latest"),
        ("docker", "tag", "shop-frontend", f"{HUB}/shop-frontend:latest"),
        ("docker", "push", f"{HUB}/shop-frontend:latest"),
    ]


def test_a_failed_build_pushes_nothing(engine, root, tools):
    folder = project(root)
    tools.fail[("docker", "build")] = (1, ["boom"])
    done = push(engine, folder)[-1]
    assert done["type"] == "error" and done["code"] == "step_failed"
    assert done["details"]["step"] == "build_docker_image"
    assert not [c for c in docker_commands(tools) if c[1] in ("tag", "push")]


def test_a_refused_upload_is_reported_as_denied(engine, root, tools):
    folder = project(root)
    tools.fail[("docker", "push")] = (1, ["denied: requested access"])
    done = push(engine, folder)[-1]
    assert done["type"] == "error" and done["code"] == "docker_push_denied"
    assert done["message"] == text("error.docker_push_denied")


def test_another_push_failure_is_a_step_failure(engine, root, tools):
    folder = project(root)
    tools.fail[("docker", "push")] = (1, ["network down"])
    done = push(engine, folder)[-1]
    assert done["code"] == "step_failed"
    assert done["details"]["step"] == "push_docker_image"


@pytest.mark.parametrize("user", ["", "Test User", "ab", "x" * 31, "a/b", 7, None])
def test_a_bad_hub_name_stops_before_any_docker_command(engine, root, tools, user):
    folder = project(root)
    done = push(engine, folder, user)[-1]
    assert done["type"] == "error" and done["code"] == "invalid_request"
    assert done["details"]["field"] == "docker_hub_user"
    assert tools.commands == []


def test_blocked_pushes_run_no_docker_command(engine, root, env, tools):
    folder = project(root, name="Plain", dockerfile=False)
    done = push(engine, folder)[-1]
    assert done["code"] == "publish_blocked"
    assert done["details"]["reason"] == "no_dockerfile"
    env.docker = False
    folder = project(root)
    done = push(engine, folder)[-1]
    assert done["code"] == "docker_not_running"
    assert tools.commands == []


EXISTS = ["a1b2c3d4e5f6: Layer already exists", "b2c3d4e5f6a1: Layer already exists"]
NEW = ["a1b2c3d4e5f6: Pushed", "b2c3d4e5f6a1: Layer already exists"]


@pytest.mark.parametrize(
    ("lines", "expected"),
    [
        (EXISTS, True),
        (["a1b2c3d4e5f6: Preparing", "a1b2c3d4e5f6: Waiting", *EXISTS[:1]], True),
        (NEW, False),
        (["a1b2c3d4e5f6: Mounted from library/python"], False),
        (["a1b2c3d4e5f6: Preparing", "a1b2c3d4e5f6: Pushed"], False),
        (["fine"], False),
        ([], False),
    ],
)
def test_a_push_is_unchanged_only_if_every_layer_already_existed(lines, expected):
    from rib.docker_publish import push_unchanged

    assert push_unchanged(lines) is expected


def test_the_result_says_when_docker_hub_had_this_state_already(engine, root, tools):
    folder = project(root)
    tools.output[("docker", "push")] = [*EXISTS, "latest: digest: sha256:ab size: 1"]
    done = push(engine, folder)[-1]
    assert done["ok"] is True and done["unchanged"] is True


def test_a_push_with_new_layers_is_not_unchanged(engine, root, tools):
    folder = project(root)
    tools.output[("docker", "push")] = NEW
    assert push(engine, folder)[-1]["unchanged"] is False


def test_without_layer_lines_nothing_is_claimed(engine, root, tools):
    folder = project(root)
    assert push(engine, folder)[-1]["unchanged"] is False


def test_two_images_are_unchanged_only_if_both_are(engine, root, tools):
    folder = project(root, ecosystems=("python", "frontend"))
    tools.output[("docker", "push")] = EXISTS
    assert push(engine, folder)[-1]["unchanged"] is True


LAYERS = ["sha256:" + "1" * 64, "sha256:" + "2" * 64]
CONFIG = {"User": "app", "Env": ["A=1"], "Cmd": ["shop"], "WorkingDir": "/app"}


def knows(tools, *, local=None, remote=None):
    """What Docker reports about the image just built and about the one on Docker Hub."""
    mine = (
        {"layers": LAYERS, "config": CONFIG, "architecture": "arm64", "os": "linux"}
        if local is None
        else local
    )
    theirs = (
        {
            "rootfs": {"type": "layers", "diff_ids": LAYERS},
            "config": CONFIG,
            "architecture": "arm64",
            "os": "linux",
        }
        if remote is None
        else remote
    )
    if mine is not False:
        tools.captures[("docker", "image", "inspect")] = json.dumps(mine) + "\n"
    if theirs is not False:
        tools.captures[("docker", "buildx", "imagetools", "inspect")] = (
            json.dumps(theirs) + "\n"
        )


def pushed(tools):
    return ("docker", "push", f"{HUB}/shop:latest") in docker_commands(tools)


def test_an_image_the_hub_already_holds_is_not_pushed_at_all(engine, root, tools):
    folder = project(root)
    knows(tools)
    done = push(engine, folder)[-1]
    assert done["ok"] is True and done["unchanged"] is True
    assert done["image_refs"] == [f"{HUB}/shop:latest"]
    assert docker_commands(tools) == [("docker", "build", "-t", "shop", ".")]


def test_settings_that_are_empty_in_one_place_and_missing_in_the_other_match(
    engine, root, tools
):
    folder = project(root)
    knows(
        tools,
        local={
            "layers": LAYERS,
            "config": {**CONFIG, "Entrypoint": None, "Labels": {}},
            "architecture": "arm64",
            "os": "linux",
        },
    )
    assert push(engine, folder)[-1]["unchanged"] is True


def on_hub(*, layers=LAYERS, architecture="arm64", system="linux", **config):
    return {
        "rootfs": {"type": "layers", "diff_ids": layers},
        "config": {**CONFIG, **config},
        "architecture": architecture,
        "os": system,
    }


@pytest.mark.parametrize(
    "remote",
    [
        on_hub(layers=LAYERS[:1]),
        on_hub(layers=[]),
        on_hub(Cmd=["other"]),
        on_hub(Env=["A=2"]),
        on_hub(Healthcheck={"Test": ["CMD", "true"]}),
        on_hub(StopSignal="SIGINT"),
        on_hub(architecture="amd64"),
        on_hub(system="windows"),
        {"config": CONFIG, "architecture": "arm64", "os": "linux"},
    ],
)
def test_other_layers_settings_or_platform_push(engine, root, tools, remote):
    folder = project(root)
    knows(tools, remote=remote)
    done = push(engine, folder)[-1]
    assert done["ok"] is True and done["unchanged"] is False
    assert pushed(tools)


@pytest.mark.parametrize("missing", ["local", "remote"])
def test_a_failing_docker_command_means_push(engine, root, tools, missing):
    folder = project(root)
    knows(
        tools,
        local=False if missing == "local" else None,
        remote=False if missing == "remote" else None,
    )
    assert push(engine, folder)[-1]["unchanged"] is False
    assert pushed(tools)


def test_unreadable_answers_mean_push(engine, root, tools):
    folder = project(root)
    tools.captures[("docker", "image", "inspect")] = "not json\n"
    tools.captures[("docker", "buildx", "imagetools", "inspect")] = "null\n"
    assert push(engine, folder)[-1]["unchanged"] is False
    assert pushed(tools)


def test_only_the_current_image_is_skipped_of_two(engine, root, tools):
    folder = project(root, ecosystems=("python", "frontend"))
    knows(tools)
    done = push(engine, folder)[-1]
    # both images answer with the same canned content, so both are current
    assert done["unchanged"] is True and len(done["image_refs"]) == 2
    assert not [c for c in docker_commands(tools) if c[:2] == ("docker", "push")]


def test_the_mock_answers_have_the_fields_of_the_engine(engine, root, env):
    app = MOCK["app"]
    folder = project(root, ecosystems=("python", "frontend"))
    env.logins = {"hub": HUB}
    ready = call(engine, "project_docker_preview", path=str(folder))
    blocked_folder = project(root, name="Plain", dockerfile=False)
    blocked = call(engine, "project_docker_preview", path=str(blocked_folder))
    for name, real in (
        ("project_docker_preview", ready),
        ("project_docker_preview_blocked", blocked),
    ):
        assert shape(app[name]) == shape(real), name
        for image in app[name]["images"]:
            assert set(image) == set(real["images"][0]), name
    done = push(engine, folder)[-1]
    assert shape(app["push_docker_project_result"]) == shape(done)
    assert app["project_docker_preview"]["blocked"] is None
    assert app["project_docker_preview_blocked"]["blocked"] == "no_dockerfile"
