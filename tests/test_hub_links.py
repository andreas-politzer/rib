"""The Docker Hub link on a card (docs/contract.md, 5.6 and 5.15): a local note in
`state.yaml`, never in the project and never in Git."""

import pytest
from test_docker_publish import HUB, project, push
from test_projects import call

from rib.docker_publish import hub_page_urls
from rib.state import HUB_LINKS, load_links


def urls_of(engine, folder):
    for entry in call(engine, "list_projects")["projects"]:
        if entry["path"] == str(folder.resolve()):
            return entry["docker_hub_urls"]
    raise AssertionError("project not listed")


def test_a_project_has_no_link_before_an_upload(engine, root):
    folder = project(root)
    assert urls_of(engine, folder) == []


def test_an_upload_remembers_the_public_page_of_each_image(engine, root):
    folder = project(root, ecosystems=("python", "frontend"))
    assert push(engine, folder)[-1]["ok"] is True
    assert urls_of(engine, folder) == [
        f"https://hub.docker.com/r/{HUB}/shop",
        f"https://hub.docker.com/r/{HUB}/shop-frontend",
    ]


def test_the_note_lives_in_the_state_file_and_not_in_the_project(engine, root):
    folder = project(root)
    before = sorted(p.as_posix() for p in folder.rglob("*"))
    manifest = (folder / ".rib" / "manifest.json").read_bytes()
    push(engine, folder)
    assert sorted(p.as_posix() for p in folder.rglob("*")) == before
    assert (folder / ".rib" / "manifest.json").read_bytes() == manifest
    assert load_links(engine.state_path, HUB_LINKS) == {
        str(folder.resolve()): [f"https://hub.docker.com/r/{HUB}/shop"]
    }


def test_a_failed_push_remembers_nothing(engine, root, tools):
    folder = project(root)
    tools.captures[("docker", "push")] = None
    from rib.tools import CommandResult

    original = tools.run

    def failing(argv, **kwargs):
        if tuple(argv[:2]) == ("docker", "push"):
            return CommandResult(1, "denied")
        return original(argv, **kwargs)

    tools.run = failing
    assert push(engine, folder)[-1].get("ok") is not True
    assert urls_of(engine, folder) == []


def test_the_note_belongs_to_one_project(engine, root):
    first, second = project(root, "Shop"), project(root, "Blog")
    push(engine, first)
    assert urls_of(engine, first) != [] and urls_of(engine, second) == []


def test_a_finished_run_remembers_its_hub_images_but_not_ghcr(engine, root):
    folder = project(root)
    engine._remember_project(
        {
            "ok": True,
            "project_path": str(folder),
            "image_refs": ["ghcr.io/owner/repo:latest"],
        }
    )
    assert urls_of(engine, folder) == []
    engine._remember_project(
        {
            "ok": True,
            "project_path": str(folder),
            "image_refs": [f"{HUB}/shop:latest", "ghcr.io/owner/repo:latest"],
        }
    )
    assert urls_of(engine, folder) == [f"https://hub.docker.com/r/{HUB}/shop"]


def test_a_failed_run_remembers_nothing(engine, root):
    folder = project(root)
    engine._remember_project(
        {"ok": False, "project_path": str(folder), "image_refs": [f"{HUB}/shop:latest"]}
    )
    assert urls_of(engine, folder) == []


def test_removing_the_link_keeps_everything_else(engine, root):
    folder = project(root)
    (folder / "work.txt").write_text("keep me", "utf-8")
    push(engine, folder)
    reply = call(engine, "unlink_docker_hub", path=str(folder))
    assert reply["ok"] is True and reply["unlinked"] is True
    assert urls_of(engine, folder) == []
    assert (folder / "work.txt").read_text("utf-8") == "keep me"
    assert call(engine, "unlink_docker_hub", path=str(folder))["unlinked"] is True


def test_removing_the_link_needs_a_listed_project(engine, root, tmp_path):
    other = tmp_path / "nowhere"
    other.mkdir()
    reply = call(engine, "unlink_docker_hub", path=str(other))
    assert reply["code"] == "project_not_found"
    assert call(engine, "unlink_docker_hub")["code"] == "invalid_request"


def test_a_new_upload_replaces_the_note(engine, root):
    folder = project(root)
    push(engine, folder, "testuser")
    push(engine, folder, "otheruser")
    assert urls_of(engine, folder) == ["https://hub.docker.com/r/otheruser/shop"]


def test_a_project_that_is_taken_off_the_list_loses_its_note(engine, root, tmp_path):
    folder = tmp_path / "away" / "Gamma"
    project_folder = project(tmp_path / "away", "Gamma")
    assert project_folder == folder.parent / "gamma" or project_folder.exists()
    call(engine, "add_project", path=str(project_folder))
    push(engine, project_folder)
    assert urls_of(engine, project_folder) != []
    assert call(engine, "remove_project", path=str(project_folder))["removed"] is True
    assert load_links(engine.state_path, HUB_LINKS) == {}


def test_a_project_in_the_trash_loses_its_note(engine, root):
    folder = project(root)
    push(engine, folder)
    call(engine, "delete_project", path=str(folder), confirm_name=folder.name)
    assert load_links(engine.state_path, HUB_LINKS) == {}


@pytest.mark.parametrize(
    ("references", "expected"),
    [
        ([f"{HUB}/shop:latest"], [f"https://hub.docker.com/r/{HUB}/shop"]),
        ([f"{HUB}/shop"], [f"https://hub.docker.com/r/{HUB}/shop"]),
        (
            [f"{HUB}/shop:latest", f"{HUB}/shop:v2"],
            [f"https://hub.docker.com/r/{HUB}/shop"],
        ),
        (["ghcr.io/owner/repo:latest"], []),
        (["evil.example/owner/repo:latest"], []),
        (["evil.example:5000/repo:latest"], []),
        (["a/b/c:latest"], []),
        (["Owner/Repo:latest"], []),
        (["owner/repo:la test"], []),
        (["../x/y"], []),
        ([7, None, ""], []),
        ("owner/repo", []),
        (None, []),
    ],
)
def test_only_plain_hub_references_become_links(references, expected):
    assert hub_page_urls(references) == expected
