"""My projects (docs/contract.md, section 5.6)."""

import json
import sys
from pathlib import Path
from unittest.mock import ANY

import pytest
import yaml
from helpers import FakeTools, open_draft, result_of, run

from rib import cheatsheet, projects
from rib.tools import CommandResult


def call(engine, kind, **fields):
    replies = engine.handle({"v": 1, "id": "r1", "type": kind, **fields})
    assert len(replies) == 1
    return replies[0]


def make_project(folder, name="Alpha", *, ecosystems=("python",), schema=1, **template):
    """A folder with a manifest like Rib 0.9.0 writes it (only what the list reads)."""
    manifest = {
        "schema_version": schema,
        "rib_version": "0.9.0",
        "template_revision": "rev",
        "render": {},
        "options": {
            "ecosystems": list(ecosystems),
            "project_name": name,
            "template_options": template,
            "catalog_packages": [],
            "extra_packages": [],
            "folders": [],
        },
        "files": {},
    }
    (folder / ".rib").mkdir(parents=True)
    (folder / ".rib" / "manifest.json").write_text(json.dumps(manifest), "utf-8")
    return folder


def listed(engine):
    reply = call(engine, "list_projects")
    assert reply["ok"] is True, reply
    return reply["projects"]


def state_of(engine):
    return yaml.safe_load(engine.state_path.read_text(encoding="utf-8"))


# --- finding projects ----------------------------------------------------------------


def test_the_search_reads_direct_folders_and_one_level_below_a_folder_without_manifest(
    engine, root
):
    make_project(root / "alpha", "Alpha")
    make_project(root / "rib-tests" / "beta", "Beta")
    make_project(root / "a" / "b" / "too-deep", "Deep")
    (root / "plain").mkdir()
    make_project(root / ".hidden" / "x", "Hidden")
    make_project(root / "node_modules" / "x", "Modules")
    assert [p["name"] for p in listed(engine)] == ["alpha", "beta"]


def test_a_project_folder_is_not_searched_for_more_projects(engine, root):
    make_project(root / "alpha", "Alpha")
    make_project(root / "alpha" / "inner", "Inner")
    assert [p["name"] for p in listed(engine)] == ["alpha"]


def test_the_list_is_sorted_by_folder_name_ignoring_case_then_path(engine, root):
    make_project(root / "z-group" / "alpha", "alpha")
    make_project(root / "b-group" / "Beta", "Beta")
    make_project(root / "a-group" / "Alpha", "Alpha")
    entries = listed(engine)
    assert [(p["name"], Path(p["path"]).parent.name) for p in entries] == [
        ("Alpha", "a-group"),
        ("alpha", "z-group"),
        ("Beta", "b-group"),
    ]


def test_a_copied_folder_shows_its_folder_name_not_the_name_in_the_manifest(
    engine, root
):
    make_project(root / "fe-probe", "fe-probe")
    make_project(root / "fe-copy", "fe-probe")
    assert [p["name"] for p in listed(engine)] == ["fe-copy", "fe-probe"]


def test_an_entry_has_the_fields_of_the_contract(engine, root):
    make_project(
        root / "shop",
        "Shop",
        ecosystems=("python", "frontend"),
        addons=["api"],
        frontend_addons=["tailwind"],
        frontend_framework="react",
    )
    (entry,) = listed(engine)
    assert entry == {
        "path": str((root / "shop").resolve()),
        "display_path": projects.display_path((root / "shop").resolve()),
        "name": "shop",
        "ecosystems": ["python", "frontend"],
        "frontend_framework": "react",
        "addons": ["api"],
        "frontend_addons": ["tailwind"],
        "extras": [],
        "rib_version": "0.9.0",
        "description": "",
        "manifest_state": "ok",
        "source": "scan",
        "hidden": False,
        "removable": False,
        "docker_hub_urls": [],
        "created_at": ANY,
        "template_changed": True,
        "commands": cheatsheet.commands(
            (root / "shop").resolve(),
            "Shop",
            ["python", "frontend"],
            ["api"],
            [],
        ),
    }


def _set_description(folder, value):
    path = folder / ".rib" / "manifest.json"
    manifest = json.loads(path.read_text("utf-8"))
    manifest["options"]["description"] = value
    path.write_text(json.dumps(manifest), "utf-8")


def test_the_list_shows_the_short_description_of_the_manifest(engine, root):
    make_project(root / "shop", "Shop")
    _set_description(root / "shop", "A small shop")
    assert listed(engine)[0]["description"] == "A small shop"


def test_the_description_is_one_clean_line_of_limited_length(engine, root):
    make_project(root / "shop", "Shop")
    _set_description(
        root / "shop", "Line one\n\tline\u2028x\u2029y\u202etwo\x00 " + "x" * 600
    )
    shown = listed(engine)[0]["description"]
    assert "\n" not in shown and "\t" not in shown
    assert "\u202e" not in shown and "\x00" not in shown
    assert shown.startswith("Line one line x ytwo ")
    assert len(shown) == 350


@pytest.mark.parametrize("value", [None, 7, ["a"], {"a": 1}, True])
def test_a_description_that_is_no_text_is_empty(engine, root, value):
    make_project(root / "shop", "Shop")
    _set_description(root / "shop", value)
    (entry,) = listed(engine)
    assert entry["manifest_state"] == "ok" and entry["description"] == ""


def test_the_framework_is_only_given_with_a_frontend(engine, root):
    make_project(root / "py", "Py", frontend_framework="vue")
    assert listed(engine)[0]["frontend_framework"] is None


@pytest.mark.parametrize(
    "text",
    [
        "{not json",
        "[]",
        json.dumps({"schema_version": "1", "options": {}, "files": {}}),
        json.dumps(
            {
                "schema_version": 1,
                "options": {"project_name": "X", "ecosystems": "python"},
                "files": {},
            }
        ),
        json.dumps({"schema_version": 1, "options": {"project_name": "X"}}),
        json.dumps({"schema_version": 1, "options": {"project_name": 7}, "files": {}}),
        " " * (projects.MAX_MANIFEST_BYTES + 1),
    ],
)
def test_a_manifest_that_cannot_be_used_keeps_the_entry_with_fixed_values(
    engine, root, text
):
    make_project(root / "ok-one", "Fine")
    (root / "broken" / ".rib").mkdir(parents=True)
    (root / "broken" / ".rib" / "manifest.json").write_text(text, "utf-8")
    by_name = {p["name"]: p for p in listed(engine)}
    assert set(by_name) == {"ok-one", "broken"}
    assert by_name["broken"] == {
        "path": str((root / "broken").resolve()),
        "display_path": projects.display_path((root / "broken").resolve()),
        "name": "broken",
        "ecosystems": [],
        "frontend_framework": None,
        "addons": [],
        "frontend_addons": [],
        "extras": [],
        "rib_version": None,
        "description": "",
        "manifest_state": "unreadable",
        "source": "scan",
        "hidden": False,
        "removable": False,
        "docker_hub_urls": [],
        "created_at": ANY,
        "template_changed": None,
        "commands": [],
    }


def test_a_newer_schema_is_shown_but_not_read(engine, root):
    make_project(root / "future", "Future", schema=4)
    (entry,) = listed(engine)
    assert entry["manifest_state"] == "newer_schema"
    assert entry["name"] == "future" and entry["ecosystems"] == []


@pytest.mark.skipif(sys.platform == "win32", reason="symlinks need rights on Windows")
def test_a_link_to_a_folder_outside_the_root_is_skipped(engine, root, tmp_path):
    outside = make_project(tmp_path / "elsewhere" / "far", "Far")
    make_project(root / "near", "Near")
    (root / "link").symlink_to(outside, target_is_directory=True)
    assert [p["name"] for p in listed(engine)] == ["near"]


def test_the_list_needs_no_git_and_changes_nothing_in_a_project(engine, root, tools):
    project = make_project(root / "alpha", "Alpha")
    (project / ".git").mkdir()
    before = sorted(str(p) for p in project.rglob("*"))

    def refuse(*args, **kwargs):
        raise AssertionError("list_projects must not run a program")

    tools.capture = refuse
    listed(engine)
    assert tools.commands == [] and tools.started == []
    assert sorted(str(p) for p in project.rglob("*")) == before


# --- remembered and added projects ---------------------------------------------------


def test_a_generated_project_stays_listed_after_the_project_root_changes(
    engine, root, tmp_path
):
    draft_id = open_draft(engine)
    reply = run(engine, "generate", draft_id, root)
    assert result_of(reply)["ok"] is True
    other_root = tmp_path / "other-root"
    other_root.mkdir()
    saved = call(engine, "save_settings", project_root=str(other_root))
    assert saved["ok"] is True, saved
    (entry,) = listed(engine)
    assert entry["name"] == "mein-tool"
    assert entry["source"] == "remembered"
    assert entry["manifest_state"] == "ok"
    assert state_of(engine)["known_projects"] == [str((root / "mein-tool").resolve())]


def test_generating_again_keeps_the_lists_and_the_last_parent(engine, root, tmp_path):
    make_project(root / "alpha", "Alpha")
    entry = listed(engine)[0]
    call(engine, "hide_project", path=entry["path"], hidden=True)
    draft_id = open_draft(engine)
    run(engine, "generate", draft_id, root)
    saved = state_of(engine)
    assert saved["hidden_projects"] == [entry["path"]]
    assert saved["last_parent"] == str(root.resolve())
    assert len(saved["known_projects"]) == 1


def test_a_failed_run_does_not_remember_a_project(engine, root, tools):
    tools.fail[("git", "init")] = (1, ["boom"])
    draft_id = open_draft(engine)
    run(engine, "generate", draft_id, root)
    assert not engine.state_path.exists() or "known_projects" not in state_of(engine)


def test_a_remembered_folder_that_is_gone_is_skipped_but_not_forgotten(
    engine, root, tmp_path
):
    gone = str(tmp_path / "unplugged" / "proj")
    engine.state_path.write_text(
        yaml.safe_dump({"known_projects": [gone]}), encoding="utf-8"
    )
    assert listed(engine) == []
    assert state_of(engine)["known_projects"] == [gone]
    make_project(Path(gone), "Back")
    assert [p["name"] for p in listed(engine)] == ["proj"]


def test_one_project_from_three_sources_is_listed_once_with_the_first_source(
    engine, root
):
    project = make_project(root / "alpha", "Alpha")
    path = str(project.resolve())
    engine.state_path.write_text(
        yaml.safe_dump({"known_projects": [path], "added_projects": [path]}),
        encoding="utf-8",
    )
    (entry,) = listed(engine)
    assert entry["source"] == "added"
    engine.state_path.write_text(
        yaml.safe_dump({"known_projects": [path]}), encoding="utf-8"
    )
    assert listed(engine)[0]["source"] == "remembered"


def test_relative_paths_in_the_state_file_are_ignored(engine, root, monkeypatch):
    make_project(root / "alpha", "Alpha")
    monkeypatch.chdir(root)
    engine.state_path.write_text(
        yaml.safe_dump({"known_projects": ["alpha"], "added_projects": ["./alpha"]}),
        encoding="utf-8",
    )
    assert listed(engine)[0]["source"] == "scan"


# --- add_project ---------------------------------------------------------------------


def test_add_project_stores_the_absolute_path_and_lists_it(engine, root, tmp_path):
    outside = make_project(tmp_path / "other" / "proj", "Outside")
    reply = call(engine, "add_project", path=str(outside))
    assert reply["ok"] is True
    assert reply["name"] == "proj" and reply["source"] == "added"
    assert reply["path"] == str(outside.resolve())
    assert state_of(engine)["added_projects"] == [str(outside.resolve())]
    assert [p["name"] for p in listed(engine)] == ["proj"]


def test_add_project_resolves_a_leading_tilde(engine, tmp_path, monkeypatch):
    monkeypatch.setenv("HOME", str(tmp_path))
    monkeypatch.setenv("USERPROFILE", str(tmp_path))
    make_project(tmp_path / "stuff" / "proj", "Tilde")
    reply = call(engine, "add_project", path="~/stuff/proj")
    assert reply["ok"] is True, reply
    assert reply["path"] == str((tmp_path / "stuff" / "proj").resolve())
    assert "~" not in state_of(engine)["added_projects"][0]


def test_add_project_accepts_a_newer_schema(engine, tmp_path):
    folder = make_project(tmp_path / "x" / "p", "Future", schema=4)
    reply = call(engine, "add_project", path=str(folder))
    assert reply["ok"] is True and reply["manifest_state"] == "newer_schema"


def test_add_project_refuses_what_is_not_a_project(engine, tmp_path):
    (tmp_path / "empty").mkdir()
    broken = tmp_path / "broken"
    (broken / ".rib").mkdir(parents=True)
    (broken / ".rib" / "manifest.json").write_text("{nope", "utf-8")
    (tmp_path / "file.txt").write_text("x", "utf-8")
    for path, reason in (
        (str(tmp_path / "empty"), "no_manifest"),
        (str(broken), "manifest_unreadable"),
        (str(tmp_path / "file.txt"), "not_a_folder"),
        (str(tmp_path / "missing"), "not_a_folder"),
        ("relative/path", "not_absolute"),
        ("", "path"),
    ):
        reply = call(engine, "add_project", path=path)
        assert reply["type"] == "error", path
        assert reply["code"] == "not_a_rib_project", path
        assert reply["details"]["reason"] == reason, path
    assert not engine.state_path.exists()


def test_add_project_refuses_a_project_already_in_the_list(engine, root, tmp_path):
    project = make_project(root / "alpha", "Alpha")
    reply = call(engine, "add_project", path=str(project))
    assert reply["code"] == "project_already_listed"
    outside = make_project(tmp_path / "o" / "p", "Outside")
    assert call(engine, "add_project", path=str(outside))["ok"] is True
    assert call(engine, "add_project", path=str(outside))["code"] == (
        "project_already_listed"
    )


def test_add_project_needs_a_text_path(engine):
    assert call(engine, "add_project")["code"] == "invalid_request"
    assert call(engine, "add_project", path=3)["code"] == "invalid_request"


# --- hide_project --------------------------------------------------------------------


def test_hide_and_show_again(engine, root):
    make_project(root / "alpha", "Alpha")
    make_project(root / "beta", "Beta")
    alpha = listed(engine)[0]["path"]
    hidden = call(engine, "hide_project", path=alpha, hidden=True)
    assert hidden["ok"] is True and hidden["hidden"] is True
    assert [(p["name"], p["hidden"]) for p in listed(engine)] == [
        ("alpha", True),
        ("beta", False),
    ]
    assert state_of(engine)["hidden_projects"] == [alpha]
    shown = call(engine, "hide_project", path=alpha, hidden=False)
    assert shown["hidden"] is False
    assert state_of(engine)["hidden_projects"] == []


def test_hiding_twice_stores_one_entry(engine, root):
    make_project(root / "alpha", "Alpha")
    alpha = listed(engine)[0]["path"]
    call(engine, "hide_project", path=alpha, hidden=True)
    call(engine, "hide_project", path=alpha, hidden=True)
    assert state_of(engine)["hidden_projects"] == [alpha]


def test_hiding_changes_nothing_in_the_project(engine, root):
    project = make_project(root / "alpha", "Alpha")
    before = {p: p.read_bytes() for p in project.rglob("*") if p.is_file()}
    call(engine, "hide_project", path=listed(engine)[0]["path"], hidden=True)
    assert {p: p.read_bytes() for p in project.rglob("*") if p.is_file()} == before


def test_hide_needs_a_flag(engine, root):
    make_project(root / "alpha", "Alpha")
    path = listed(engine)[0]["path"]
    assert call(engine, "hide_project", path=path)["code"] == "invalid_request"
    assert call(engine, "hide_project", path=path, hidden="yes")["code"] == (
        "invalid_request"
    )


# --- which paths the engine accepts ---------------------------------------------------


@pytest.mark.parametrize(
    "kind", ["get_project_status", "open_project", "project_as_draft"]
)
def test_only_paths_from_the_list_are_accepted(engine, root, tmp_path, kind):
    project = make_project(root / "alpha", "Alpha")
    (project / "src").mkdir()
    (tmp_path / "other").mkdir()
    for path in (
        str(project / "src"),
        str(tmp_path / "other"),
        str(root / "missing"),
        "alpha",
        "../Developer/alpha/src",
        "",
        "/",
        str(project) + "\0",
    ):
        reply = call(engine, kind, path=path)
        assert reply["code"] == "project_not_found", (kind, path)
    assert call(engine, kind)["code"] == "invalid_request"


def test_a_path_that_leads_back_to_the_project_is_the_project(engine, root):
    project = make_project(root / "alpha", "Alpha")
    roundabout = str(project / ".." / "alpha")
    assert call(engine, "hide_project", path=roundabout, hidden=False)["ok"] is True


def test_a_project_that_was_deleted_is_not_found(engine, root):
    project = make_project(root / "alpha", "Alpha")
    path = listed(engine)[0]["path"]
    for file in sorted(project.rglob("*"), reverse=True):
        file.unlink() if file.is_file() else file.rmdir()
    project.rmdir()
    assert call(engine, "get_project_status", path=path)["code"] == "project_not_found"


# --- get_project_status --------------------------------------------------------------

GIT = ("git", "--no-optional-locks")


def git_project(engine, root):
    project = make_project(root / "alpha", "Alpha")
    (project / ".git").mkdir()
    return str(project.resolve())


def test_status_of_a_clean_repository(engine, root, tools):
    path = git_project(engine, root)
    tools.captures[(*GIT, "symbolic-ref")] = "main\n"
    tools.captures[(*GIT, "remote")] = "git@github.com:Some-Owner/alpha.git\n"
    tools.captures[(*GIT, "-c", "core.fsmonitor=false", "status")] = ""
    reply = call(engine, "get_project_status", path=path)
    assert reply["git"] == {
        "is_repo": True,
        "branch": "main",
        "detached": False,
        "dirty": False,
        "github_url": "https://github.com/Some-Owner/alpha",
        "has_remote": True,
        "ahead": None,
        "is_default_branch": True,
    }


@pytest.mark.parametrize(
    ("branch", "origin_head", "expected"),
    [
        ("feature", "origin/main\n", False),
        ("develop", "origin/develop\n", True),
        ("main", None, True),
        ("feature", None, False),
    ],
)
def test_status_says_whether_this_is_the_default_branch(
    engine, root, tools, branch, origin_head, expected
):
    path = git_project(engine, root)
    head = (*GIT, "symbolic-ref", "-q", "--short")
    tools.captures[(*head, "HEAD")] = f"{branch}\n"
    if origin_head is not None:  # without it, git answers with exit code 1
        tools.captures[(*head, "refs/remotes/origin/HEAD")] = origin_head
    tools.captures[(*GIT, "remote")] = "git@github.com:Some-Owner/alpha.git\n"
    git = call(engine, "get_project_status", path=path)["git"]
    assert git["is_default_branch"] is expected


def test_untracked_files_count_as_dirty(engine, root, tools):
    path = git_project(engine, root)
    tools.captures[(*GIT, "symbolic-ref")] = "main\n"
    tools.captures[(*GIT, "-c", "core.fsmonitor=false", "status")] = "?? new.txt\n"
    assert call(engine, "get_project_status", path=path)["git"]["dirty"] is True


def test_a_detached_head_has_no_branch(engine, root, tools):
    path = git_project(engine, root)  # symbolic-ref has no answer: exit code 1
    git = call(engine, "get_project_status", path=path)["git"]
    assert git["branch"] is None and git["detached"] is True


def test_a_folder_without_git_is_not_a_repository_and_runs_nothing(engine, root, tools):
    project = make_project(root / "alpha", "Alpha")

    def refuse(*args, **kwargs):
        raise AssertionError("no git call without a .git folder")

    tools.capture = refuse
    git = call(engine, "get_project_status", path=str(project.resolve()))["git"]
    assert git == {
        "is_repo": False,
        "branch": None,
        "detached": None,
        "dirty": None,
        "github_url": None,
        "has_remote": None,
        "ahead": None,
        "is_default_branch": None,
    }


def test_a_remote_that_is_not_github_gives_no_url(engine, root, tools):
    path = git_project(engine, root)
    tools.captures[(*GIT, "remote")] = "https://example.com/a/b.git\n"
    assert call(engine, "get_project_status", path=path)["git"]["github_url"] is None


def test_the_status_runs_at_most_three_git_calls(engine, root, tools):
    path = git_project(engine, root)
    seen = []
    original = tools.capture

    def record(argv, **kwargs):
        seen.append(list(argv))
        return original(argv, **kwargs)

    tools.capture = record
    call(engine, "get_project_status", path=path)
    assert len(seen) == 3
    assert all(argv[:2] == ["git", "--no-optional-locks"] for argv in seen)


class SlowTools:
    """Every call takes `step` seconds on a clock that only moves when asked."""

    def __init__(self, step):
        self.now = 0.0
        self.step = step
        self.timeouts = []

    def clock(self):
        return self.now

    def capture(self, argv, *, cwd=None, timeout=30):
        self.timeouts.append(timeout)
        self.now += self.step
        return CommandResult(0, stdout="main\n")


def test_the_time_budget_leaves_missing_fields_null_and_is_no_error(tmp_path):
    (tmp_path / ".git").mkdir()
    tools = SlowTools(step=3.0)
    status = projects.project_status(tools, tmp_path, budget=5.0, clock=tools.clock)
    git = status["git"]
    assert git["branch"] == "main" and git["detached"] is False
    assert git["github_url"] == projects.github_url("main") is None
    assert git["dirty"] is None  # no time left for the third call
    assert len(tools.timeouts) == 2
    assert tools.timeouts[1] == pytest.approx(2.0)


def test_a_failing_git_leaves_fields_null(tmp_path):
    (tmp_path / ".git").mkdir()

    class Broken:
        def capture(self, argv, *, cwd=None, timeout=30):
            return CommandResult(128)

    git = projects.project_status(Broken(), tmp_path)["git"]
    assert git["is_repo"] is True
    assert (git["branch"], git["detached"], git["dirty"], git["github_url"]) == (
        None,
        None,
        None,
        None,
    )


@pytest.mark.skipif(sys.platform == "win32", reason="uses a shell-less fake only")
def test_with_real_git_the_state_of_a_new_and_a_changed_repository(tmp_path):
    from rib.tools import SubprocessTools

    real = SubprocessTools()
    folder = tmp_path / "repo"
    folder.mkdir()
    ident = ["-c", "user.name=T", "-c", "user.email=t@example.com"]
    assert real.capture(["git", "init", "-q", "-b", "main"], cwd=folder).returncode == 0
    git = projects.project_status(real, folder)["git"]
    assert (git["branch"], git["dirty"], git["github_url"]) == ("main", False, None)
    (folder / "a.txt").write_text("x", "utf-8")
    assert projects.project_status(real, folder)["git"]["dirty"] is True
    real.capture(["git", "add", "."], cwd=folder)
    real.capture(["git", *ident, "commit", "-q", "-m", "x"], cwd=folder)
    real.capture(
        ["git", "remote", "add", "origin", "https://u:p@github.com/O/r.git"], cwd=folder
    )
    git = projects.project_status(real, folder)["git"]
    assert git["dirty"] is False and git["github_url"] == "https://github.com/O/r"
    real.capture(["git", "checkout", "-q", "--detach"], cwd=folder)
    git = projects.project_status(real, folder)["git"]
    assert git["branch"] is None and git["detached"] is True


# --- the GitHub address --------------------------------------------------------------


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ("https://github.com/Owner/repo", "https://github.com/Owner/repo"),
        ("https://github.com/Owner/repo.git", "https://github.com/Owner/repo"),
        ("https://github.com/Owner/repo/", "https://github.com/Owner/repo"),
        (
            "https://user:secret@github.com/Owner/repo.git",
            "https://github.com/Owner/repo",
        ),
        ("https://x-access-token:abc@github.com/o/r", "https://github.com/o/r"),
        (
            "https://github.com/Owner/repo.git?tab=x#top",
            "https://github.com/Owner/repo",
        ),
        ("HTTPS://GitHub.com/Owner/repo", "https://github.com/Owner/repo"),
        ("ssh://git@github.com/Owner/repo.git", "https://github.com/Owner/repo"),
        ("git@github.com:Owner/repo.git", "https://github.com/Owner/repo"),
        ("git@github.com:Owner/repo", "https://github.com/Owner/repo"),
        ("https://github.com/o/my.repo-1_x", "https://github.com/o/my.repo-1_x"),
    ],
)
def test_github_urls_are_rebuilt_from_owner_and_repo(raw, expected):
    assert projects.github_url(raw) == expected


@pytest.mark.parametrize(
    "raw",
    [
        "",
        "   ",
        "https://github.com.evil.com/o/r",
        "https://evilgithub.com/o/r",
        "https://notgithub.com/o/r",
        "https://github.com@evil.com/o/r",
        "https://evil.com/github.com/o/r",
        "https://gist.github.com/o/r",
        "http://github.com/o/r",
        "git://github.com/o/r",
        "ftp://github.com/o/r",
        "file:///github.com/o/r",
        "ssh://other@github.com/o/r",
        "ssh://git@github.com:2222/o/r",
        "https://github.com:8443/o/r",
        "https://github.com/o",
        "https://github.com/o/r/extra",
        "https://github.com/",
        "https://github.com//r",
        "https://github.com/o/..",
        "https://github.com/o/.git",
        "https://github.com/-o/r",
        "https://github.com/o/r r",
        "https://github.com/o/r\nx",
        "git@gitlab.com:o/r.git",
        "git@github.com:o/r/extra.git",
        "git@github.com:o",
        "other@github.com:o/r",
        "/local/path/to/repo",
        "../repo",
        "github.com/o/r",
    ],
)
def test_other_addresses_give_null(raw):
    assert projects.github_url(raw) is None


# --- open_project --------------------------------------------------------------------


def test_open_project_starts_the_default_programs(engine, root, tools):
    project = make_project(root / "alpha", "Alpha")
    reply = call(engine, "open_project", path=str(project.resolve()))
    assert reply["ok"] is True
    assert reply["opened"] == ["finder"] and reply["failed"] == []
    assert tools.ran("open", str(project.resolve()))


def test_open_project_takes_a_list_of_programs_in_the_fixed_order(engine, root, tools):
    project = make_project(root / "alpha", "Alpha")
    reply = call(
        engine,
        "open_project",
        path=str(project.resolve()),
        apps=["warp", "finder", "editor", "finder"],
    )
    assert reply["opened"] == ["finder", "editor", "warp"]
    assert [c[1] for c in tools.commands if c[0] == "open" and len(c) == 4] == [
        "-a",
        "-a",
    ]


def test_open_project_names_the_reason_when_a_program_does_not_start(
    engine, root, tools, env
):
    project = make_project(root / "alpha", "Alpha")
    env.apps = {"finder", "editor"}
    tools.fail[("open", "-a")] = (1, ["no"])
    reply = call(
        engine,
        "open_project",
        path=str(project.resolve()),
        apps=["finder", "editor", "warp"],
    )
    assert reply["opened"] == ["finder"]
    assert reply["failed"] == [
        {"id": "editor", "reason": "start_failed"},
        {"id": "warp", "reason": "not_installed"},
    ]


def test_docker_has_no_desktop_app_on_linux(engine, root, tools, env):
    project = make_project(root / "alpha", "Alpha")
    env.os_name = "linux"
    reply = call(engine, "open_project", path=str(project.resolve()), apps=["docker"])
    assert reply["opened"] == []
    assert reply["failed"] == [{"id": "docker", "reason": "not_supported"}]


def test_open_project_with_an_empty_list_opens_nothing(engine, root, tools):
    project = make_project(root / "alpha", "Alpha")
    reply = call(engine, "open_project", path=str(project.resolve()), apps=[])
    assert reply["opened"] == [] and reply["failed"] == [] and tools.commands == []


@pytest.mark.parametrize("apps", ["finder", [3], ["finder", "bash"], {"a": 1}])
def test_open_project_refuses_unknown_programs(engine, root, tools, apps):
    project = make_project(root / "alpha", "Alpha")
    reply = call(engine, "open_project", path=str(project.resolve()), apps=apps)
    assert reply["code"] == "invalid_request"
    assert reply["details"]["field"] == "apps"
    assert tools.commands == []


def test_open_project_works_for_a_project_with_an_unreadable_manifest(
    engine, root, tools
):
    folder = root / "broken"
    (folder / ".rib").mkdir(parents=True)
    (folder / ".rib" / "manifest.json").write_text("{", "utf-8")
    assert call(engine, "open_project", path=str(folder.resolve()))["opened"] == [
        "finder"
    ]


# --- project_as_draft ----------------------------------------------------------------


def restart_draft(engine, folder):
    return call(engine, "project_as_draft", path=str(folder.resolve()))


def test_a_generated_project_comes_back_as_its_equipment(engine, root):
    draft_id = open_draft(
        engine,
        template_options={"ci": True, "precommit": True},
        folders=["docs/notes"],
        readme_intro="A text that belongs to one project.",
    )
    run(engine, "generate", draft_id, root)
    # the fake `uv add` writes nothing, so the file gets what it would have got
    pyproject = root / "mein-tool" / "pyproject.toml"
    pyproject.write_text(
        pyproject.read_text("utf-8").replace(
            "dependencies = []", 'dependencies = ["pandas>=2.0"]'
        )
        + '\n[dependency-groups]\ndev = ["ipykernel>=6"]\n',
        "utf-8",
    )
    reply = restart_draft(engine, root / "mein-tool")
    assert reply["ok"] is True, reply
    assert reply["dropped"] == []
    draft = reply["draft"]
    assert set(draft) == {
        "ecosystems",
        "template_options",
        "catalog_packages",
        "extra_packages",
        "frontend_catalog_packages",
        "frontend_extra_packages",
        "folders",
    }
    assert draft["template_options"]["ci"] is True
    assert draft["template_options"]["precommit"] is True
    assert draft["template_options"]["addons"] == []
    assert {"pandas", "ipykernel"} <= set(draft["catalog_packages"])
    assert draft["folders"] == ["docs/notes"]
    text = json.dumps(reply)
    assert "Mein Tool" not in text and "A text that belongs" not in text
    assert str(root) not in text


def test_a_real_project_always_brings_every_template_option(engine, root):
    from rib.draft import TEMPLATE_FIELDS

    run(engine, "generate", open_draft(engine), root)
    draft = restart_draft(engine, root / "mein-tool")["draft"]
    assert set(draft["template_options"]) == TEMPLATE_FIELDS - {"desktop_identifier"}


def test_the_equipment_fits_a_new_draft_with_a_new_name(engine, root):
    draft_id = open_draft(engine, template_options={"ci": True})
    run(engine, "generate", draft_id, root)
    draft = restart_draft(engine, root / "mein-tool")["draft"]
    reply = call(engine, "update_draft", draft={**draft, "project_name": "Zweites"})
    assert reply["ok"] is True, reply
    assert reply["revision"] == 1


def test_a_frontend_project_keeps_framework_and_add_ons(engine, root):
    make_project(
        root / "web",
        "Web",
        ecosystems=("frontend",),
        frontend_framework="vue",
        frontend_addons=["vue_router", "playwright"],
    )
    reply = restart_draft(engine, root / "web")
    assert reply["dropped"] == []
    options = reply["draft"]["template_options"]
    assert options["frontend_framework"] == "vue"
    assert options["frontend_addons"] == ["vue_router", "playwright"]


def test_values_this_version_no_longer_has_are_dropped_and_named(engine, root):
    folder = make_project(
        root / "old",
        "Old",
        ecosystems=("python", "frontend", "cobol"),
        addons=["api", "retired_addon"],
        frontend_framework="angular",
        frontend_addons=["tailwind", "gone_addon", "vue_router"],
        shiny_new_option=True,
        python_version="three",
    )
    manifest_path = folder / ".rib" / "manifest.json"
    data = json.loads(manifest_path.read_text("utf-8"))
    data["options"]["catalog_packages"] = ["pandas", "retired_package"]
    data["options"]["extra_packages"] = ["httpx", "git+https://x/y"]
    data["options"]["folders"] = ["data", "src"]
    manifest_path.write_text(json.dumps(data), "utf-8")
    reply = restart_draft(engine, folder)
    assert reply["ok"] is True, reply
    assert {(d["field"], d["value"]) for d in reply["dropped"]} == {
        ("ecosystems", "cobol"),
        ("template_options.addons", "retired_addon"),
        ("template_options.frontend_framework", "angular"),
        ("template_options.frontend_addons", "gone_addon"),
        ("template_options.frontend_addons", "vue_router"),
        ("template_options.shiny_new_option", True),
        ("template_options.python_version", "three"),
        ("catalog_packages", "retired_package"),
        ("extra_packages", "git+https://x/y"),
        ("folders", "src"),
    }
    draft = reply["draft"]
    assert draft["ecosystems"] == ["python", "frontend"]
    assert draft["catalog_packages"] == ["pandas"]
    assert draft["extra_packages"] == ["httpx"]
    assert draft["folders"] == ["data"]
    assert draft["template_options"]["addons"] == ["api"]
    assert draft["template_options"]["frontend_addons"] == ["tailwind"]
    assert "frontend_framework" not in draft["template_options"]


def test_only_a_readable_manifest_gives_a_draft(engine, root):
    broken = root / "broken"
    (broken / ".rib").mkdir(parents=True)
    (broken / ".rib" / "manifest.json").write_text("{", "utf-8")
    make_project(root / "future", "Future", schema=4)
    for folder in (broken, root / "future"):
        reply = restart_draft(engine, folder)
        assert reply["code"] == "not_a_rib_project"
        assert reply["details"]["reason"].startswith("manifest_")


def test_the_requests_never_change_a_file_in_a_project(engine, root, tools):
    draft_id = open_draft(engine)
    run(engine, "generate", draft_id, root)
    project = root / "mein-tool"

    def snapshot():
        return {
            p: (p.read_bytes(), p.stat().st_mtime_ns)
            for p in project.rglob("*")
            if p.is_file()
        }

    before = snapshot()
    path = str(project.resolve())
    call(engine, "list_projects")
    call(engine, "get_project_status", path=path)
    call(engine, "open_project", path=path)
    call(engine, "project_as_draft", path=path)
    call(engine, "hide_project", path=path, hidden=True)
    call(engine, "hide_project", path=path, hidden=False)
    assert snapshot() == before


def test_the_stub_of_a_fake_tools_still_satisfies_the_tools_protocol():
    assert callable(FakeTools().capture) and callable(FakeTools().start)


# --- a manifest that is a link, names that are not plain text -----------------------


def test_a_manifest_that_is_a_link_is_not_read(engine, root, tmp_path):
    outside = tmp_path / "elsewhere.json"
    outside.write_text(
        (
            make_project(tmp_path / "donor", "Donor") / ".rib" / "manifest.json"
        ).read_text("utf-8"),
        "utf-8",
    )
    linked = root / "linked"
    (linked / ".rib").mkdir(parents=True)
    (linked / ".rib" / "manifest.json").symlink_to(outside)
    linked_dir = root / "linked-dir"
    linked_dir.mkdir()
    (linked_dir / ".rib").symlink_to(tmp_path / "donor" / ".rib")
    assert listed(engine) == []
    for folder in (linked, linked_dir):
        reply = call(engine, "add_project", path=str(folder))
        assert reply["type"] == "error", folder
        assert reply["code"] == "not_a_rib_project", folder
        assert reply["details"]["reason"] == "no_manifest", folder


def test_the_list_shows_a_folder_name_without_control_characters(engine, root):
    make_project(root / "\u202eAl\u200bpha", "Alpha")
    make_project(root / ("x" * 200), "long")
    names = sorted(project["name"] for project in listed(engine))
    assert names == ["Alpha", "x" * 100]


def test_a_name_of_only_control_characters_is_an_unreadable_manifest(engine, root):
    make_project(root / "blank", "\u202e\u200b")
    [entry] = listed(engine)
    assert entry["manifest_state"] == "unreadable"
    assert entry["name"] == "blank"


def test_extras_list_the_options_that_the_manifest_has_switched_on(engine, root):
    project = make_project(root / "extra", "Extra")
    manifest_file = project / ".rib" / "manifest.json"
    manifest = json.loads(manifest_file.read_text("utf-8"))
    template = manifest["options"].setdefault("template_options", {})
    template.update({"dockerfile": True, "agents_md": True, "ci": False, "other": True})
    manifest_file.write_text(json.dumps(manifest), "utf-8")
    assert listed(engine)[0]["extras"] == ["dockerfile", "agents_md"]


def test_a_value_that_is_not_true_does_not_count_as_an_extra(engine, root):
    project = make_project(root / "odd", "Odd")
    manifest_file = project / ".rib" / "manifest.json"
    manifest = json.loads(manifest_file.read_text("utf-8"))
    template = manifest["options"].setdefault("template_options", {})
    template.update({"ci": "yes", "dockerfile": 1, "agents_md": None})
    manifest_file.write_text(json.dumps(manifest), "utf-8")
    assert listed(engine)[0]["extras"] == []


# --- template_changed (docs/contract.md, section 5.10) -------------------------------------


def with_revision(folder, revision):
    path = folder / ".rib" / "manifest.json"
    data = json.loads(path.read_text("utf-8"))
    if revision is None:
        data.pop("template_revision", None)
    else:
        data["template_revision"] = revision
    path.write_text(json.dumps(data), "utf-8")


def test_a_project_made_with_today_s_template_is_not_flagged(engine, root):
    from rib.render import DEFAULT_TEMPLATE_DIR
    from rib.system import template_revision

    project = make_project(root / "fresh", "Fresh")
    with_revision(project, template_revision(DEFAULT_TEMPLATE_DIR))
    assert listed(engine)[0]["template_changed"] is False


def test_a_project_with_another_revision_is_flagged(engine, root):
    with_revision(make_project(root / "old", "Old"), "0123456789abcdef")
    assert listed(engine)[0]["template_changed"] is True


@pytest.mark.parametrize("revision", [None, "", 7])
def test_a_missing_or_odd_revision_is_neither_yes_nor_no(engine, root, revision):
    with_revision(make_project(root / "odd", "Odd"), revision)
    assert listed(engine)[0]["template_changed"] is None


def test_the_answers_for_one_project_carry_the_field_too(engine, tmp_path):
    outside = make_project(tmp_path / "other" / "proj", "Outside")
    added = call(engine, "add_project", path=str(outside))
    assert added["template_changed"] is True
    hidden = call(engine, "hide_project", path=added["path"], hidden=True)
    assert hidden["template_changed"] is True


# --- Git projects that Rib did not make ------------------------------------------------


def foreign_project(folder):
    """A Git folder without a Rib manifest."""
    folder.mkdir(parents=True)
    (folder / ".git").mkdir()
    return folder


def test_a_git_folder_without_a_manifest_can_be_added(engine, tmp_path):
    folder = foreign_project(tmp_path / "x" / "mail-assistant")
    reply = call(engine, "add_project", path=str(folder))
    assert reply["ok"] is True, reply
    assert reply["manifest_state"] == "none"
    assert reply["name"] == "mail-assistant"
    assert reply["source"] == "added" and reply["removable"] is True
    assert reply["ecosystems"] == [] and reply["extras"] == []
    assert reply["frontend_framework"] is None and reply["rib_version"] is None
    assert reply["template_changed"] is None
    assert [item["path"] for item in listed(engine)] == [reply["path"]]


def test_an_added_git_folder_is_removed_hidden_and_listed_again_like_any_other(
    engine, tmp_path
):
    folder = foreign_project(tmp_path / "x" / "other")
    path = call(engine, "add_project", path=str(folder))["path"]
    assert call(engine, "hide_project", path=path, hidden=True)["hidden"] is True
    assert listed(engine)[0]["hidden"] is True
    assert call(engine, "remove_project", path=path)["removed"] is True
    assert listed(engine) == []


def test_the_search_never_collects_a_git_folder_without_a_manifest(engine, root):
    foreign_project(root / "gamma")
    foreign_project(root / "group" / "delta")
    make_project(root / "alpha", "Alpha")
    assert [item["name"] for item in listed(engine)] == ["alpha"]


def test_a_folder_that_is_neither_a_project_nor_a_repository_is_refused(
    engine, tmp_path
):
    repo = foreign_project(tmp_path / "repo")
    inside = repo / "sub"
    inside.mkdir()
    for folder in (inside, tmp_path / "plain"):
        folder.mkdir(exist_ok=True)
        reply = call(engine, "add_project", path=str(folder))
        assert reply["code"] == "not_a_rib_project", folder
        assert reply["details"]["reason"] == "no_manifest", folder
        assert "Git repository" in reply["message"]
    assert not engine.state_path.exists()


def test_a_git_link_is_not_a_repository(engine, tmp_path):
    real = tmp_path / "real-git"
    real.mkdir()
    folder = tmp_path / "linked"
    folder.mkdir()
    (folder / ".git").symlink_to(real)
    reply = call(engine, "add_project", path=str(folder))
    assert reply["code"] == "not_a_rib_project"
    assert reply["details"]["reason"] == "no_manifest"


def test_a_git_file_counts_as_a_repository(engine, tmp_path):
    folder = tmp_path / "worktree"
    folder.mkdir()
    (folder / ".git").write_text("gitdir: ../elsewhere\n", "utf-8")
    assert call(engine, "add_project", path=str(folder))["ok"] is True


def test_a_broken_manifest_in_a_git_folder_is_still_refused(engine, tmp_path):
    folder = foreign_project(tmp_path / "broken")
    (folder / ".rib").mkdir()
    (folder / ".rib" / "manifest.json").write_text("{nope", "utf-8")
    reply = call(engine, "add_project", path=str(folder))
    assert reply["details"]["reason"] == "manifest_unreadable"


def test_the_rib_functions_are_refused_for_a_project_without_a_manifest(
    engine, tmp_path
):
    path = call(engine, "add_project", path=str(foreign_project(tmp_path / "p")))[
        "path"
    ]
    for kind in (
        "project_as_draft",
        "project_template_diff",
        "project_addition_preview",
        "project_update_preview",
    ):
        reply = call(engine, kind, path=path)
        assert reply["code"] == "not_a_rib_project", kind
        assert reply["details"]["reason"] == "manifest_none", kind


def test_the_status_and_the_publishing_work_for_a_project_without_a_manifest(
    engine, tmp_path, tools
):
    path = call(engine, "add_project", path=str(foreign_project(tmp_path / "p")))[
        "path"
    ]
    tools.captures[(*GIT, "symbolic-ref")] = "main\n"
    tools.captures[(*GIT, "-c", "core.fsmonitor=false", "status")] = ""
    git = call(engine, "get_project_status", path=path)["git"]
    assert git["is_repo"] is True and git["branch"] == "main"
    reply = call(engine, "project_push_preview", path=path)
    assert reply["type"] != "error" or reply["code"] != "project_not_found"


def test_a_removed_git_folder_disappears_from_the_list(engine, tmp_path):
    folder = foreign_project(tmp_path / "p")
    call(engine, "add_project", path=str(folder))
    (folder / ".git").rmdir()
    assert listed(engine) == []


def test_an_entry_carries_the_commands_of_its_project(engine, root):
    make_project(root / "alpha", "Alpha", ecosystems=("go",), postgres=True)
    make_project(root / "newer", "Newer", schema=99)
    entries = {entry["name"]: entry for entry in listed(engine)}
    ids = [item["id"] for item in entries["alpha"]["commands"]]
    assert "db_start" in ids
    assert entries["newer"]["commands"] == []


def test_created_at_is_the_birth_of_the_folder_or_nothing(tmp_path, monkeypatch):
    from rib import projects

    class Stat:
        st_birthtime = 1_700_000_000.9
        st_ctime = 5.0

    monkeypatch.setattr(projects.Path, "stat", lambda self, **kw: Stat())
    assert projects._created_at(tmp_path) == 1_700_000_000
    del Stat.st_birthtime
    monkeypatch.setattr(projects.os, "name", "posix")
    assert projects._created_at(tmp_path) is None
