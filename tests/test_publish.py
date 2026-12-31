"""Commit, push and a new GitHub repository (docs/contract.md, sections 5.11 to 5.13),
with real git and a bare repository on disk as the remote."""

import os
import stat
import subprocess
from pathlib import Path

import pytest
from test_mock_matches_engine import MOCK
from test_refit import call, make_project

from rib import publish
from rib.errors import RibError
from rib.messages import catalog, text
from rib.projects import project_status
from rib.publish import (
    commit_preview,
    commit_project,
    create_github_repo,
    github_preview,
    is_suspicious,
    parse_status,
    push_preview,
    push_project,
    unlink_remote,
)
from rib.tools import NOT_FOUND, TIMED_OUT, CommandResult

FORBIDDEN = {
    "--no-verify",
    "-n",
    "--amend",
    "--force",
    "-f",
    "--force-with-lease",
    "-A",
}


class RealTools:
    """Git is real (with a global configuration of its own), `gh` is only scripted."""

    def __init__(self, env, bare: Path | None = None):
        self.env = env
        self.bare = bare
        self.commands: list[tuple[str, ...]] = []
        self.gh: dict[tuple[str, ...], tuple[int, str]] = {}

    def _go(self, argv, cwd, timeout):
        self.commands.append(tuple(argv))
        if argv[0] == "git":
            try:
                done = subprocess.run(
                    argv,
                    cwd=cwd,
                    env=self.env,
                    capture_output=True,
                    text=True,
                    encoding="utf-8",  # as rib.tools does; Windows would guess cp1252
                    timeout=timeout,
                    check=False,
                )
            except subprocess.TimeoutExpired:
                return TIMED_OUT, "", "timed out"
            return done.returncode, done.stdout, done.stderr
        key = tuple(argv[1:3])
        code, out = self.gh.get(key, (0, ""))
        if key == ("repo", "create") and code == 0 and self.bare is not None:
            subprocess.run(
                ["git", "remote", "add", "origin", str(self.bare)],
                cwd=cwd,
                env=self.env,
                check=True,
            )
        return code, out, ""

    def capture(self, argv, *, cwd=None, timeout=30):
        code, out, err = self._go(argv, cwd, timeout)
        return CommandResult(code, stdout=out, tail=err.splitlines()[-30:])

    def run(self, argv, *, cwd, on_line, timeout=600):
        code, out, err = self._go(argv, cwd, timeout)
        lines = (out + err).splitlines()
        for line in lines:
            on_line("stdout", line)
        return CommandResult(code, tail=lines[-30:])

    def start(self, argv, *, cwd, console=False):
        return True


def make_env(tmp_path: Path, *, identity: bool = True) -> dict[str, str]:
    config = tmp_path / "gitconfig"
    config.write_text(
        "[user]\n\tname = Test\n\temail = test@example.invalid\n" if identity else "",
        "utf-8",
    )
    env = dict(os.environ)
    env.update(
        HOME=str(tmp_path),
        GIT_CONFIG_GLOBAL=str(config),
        GIT_CONFIG_NOSYSTEM="1",
        GIT_TERMINAL_PROMPT="0",
    )
    for key in ("GIT_DIR", "GIT_WORK_TREE", "GIT_INDEX_FILE"):
        env.pop(key, None)
    return env


@pytest.fixture
def git_env(tmp_path):
    return make_env(tmp_path)


@pytest.fixture
def bare(tmp_path):
    return tmp_path / "remote.git"


@pytest.fixture
def tools(git_env, bare):
    return RealTools(git_env, bare)


def sh(tools, folder: Path, *args: str) -> str:
    done = subprocess.run(
        ["git", *args],
        cwd=folder,
        env=tools.env,
        capture_output=True,
        text=True,
        encoding="utf-8",
        check=False,
    )
    assert done.returncode == 0, done.stderr
    return done.stdout.strip()


def new_repo(tools, tmp_path, *, remote=True, name="work") -> Path:
    """A repository with one commit on `main`; the remote is a bare repository."""
    folder = tmp_path / name
    folder.mkdir()
    sh(tools, folder, "init", "-q", "-b", "main")
    (folder / "README.md").write_text("start\n", "utf-8")
    sh(tools, folder, "add", "-A")
    sh(tools, folder, "commit", "-q", "-m", "start")
    if remote:
        subprocess.run(
            ["git", "init", "-q", "--bare", "-b", "main", str(tools.bare)],
            env=tools.env,
            check=True,
        )
        sh(tools, folder, "remote", "add", "origin", str(tools.bare))
        sh(tools, folder, "push", "-q", "-u", "origin", "main")
    return folder


def committed_files(tools, folder: Path, revision="HEAD") -> list[str]:
    return sh(
        tools, folder, "show", "--name-only", "--pretty=format:", revision
    ).split()


def staged(tools, folder: Path) -> str:
    return sh(tools, folder, "diff", "--cached", "--name-only")


def commits(tools, folder: Path) -> int:
    return int(sh(tools, folder, "rev-list", "--count", "HEAD"))


def commit(tools, folder, files, message="msg"):
    events: list[dict] = []
    result = commit_project(
        tools, folder, files, message, emit=events.append, request_id="c1"
    )
    return result, events


def push(tools, folder):
    events: list[dict] = []
    result = push_project(tools, folder, emit=events.append, request_id="p1")
    return result, events


def refused(function, *args, **kwargs) -> RibError:
    with pytest.raises(RibError) as caught:
        function(*args, **kwargs)
    return caught.value


def add_hook(tools, folder: Path, name: str, body: str) -> None:
    path = Path(sh(tools, folder, "rev-parse", "--git-path", f"hooks/{name}"))
    path = path if path.is_absolute() else folder / path
    path.write_text("#!/bin/sh\n" + body + "\n", "utf-8")
    path.chmod(path.stat().st_mode | stat.S_IXUSR)


def no_forbidden_flags(tools) -> None:
    for command in tools.commands:
        assert not FORBIDDEN & set(command), command


# --- the preview of a commit -------------------------------------------------------------


def test_a_clean_repository_has_nothing_to_commit(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    preview = commit_preview(tools, folder)
    assert preview["blocked"] == "nothing_to_commit"
    assert preview["changes"] == []
    assert preview["identity"] == {"name": True, "email": True}
    assert preview["branch"] == "main" and preview["has_remote"] is True
    assert preview["suggested_message"]


def test_every_changed_file_is_listed_one_by_one(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    (folder / "README.md").write_text("changed\n", "utf-8")
    (folder / "neu" / "sub").mkdir(parents=True)
    (folder / "neu" / "sub" / ".env").write_text("X=1\n", "utf-8")
    (folder / "Übersicht.md").write_text("x\n", "utf-8")
    preview = commit_preview(tools, folder)
    assert preview["blocked"] is None
    assert preview["changes"] == [
        {"path": "README.md", "state": "modified", "suspicious": False},
        {"path": "neu/sub/.env", "state": "new", "suspicious": True},
        {"path": "Übersicht.md", "state": "new", "suspicious": False},
    ]


def test_a_deleted_file_is_a_change(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    (folder / "README.md").unlink()
    (item,) = commit_preview(tools, folder)["changes"]
    assert item["state"] == "deleted"


@pytest.mark.parametrize(
    "path",
    [
        ".env",
        ".env.local",
        "app/.env.production",
        "server.pem",
        "deploy/id_rsa",
        "id_ed25519",
        "keys/site.key",
        "store.p12",
        "aws-credentials.json",
        "my_secret.txt",
        ".ssh/config",
        ".netrc",
        ".pypirc",
    ],
)
def test_names_that_look_like_keys_are_marked(path):
    assert is_suspicious(path) is True


@pytest.mark.parametrize(
    "path",
    [".env.example", ".env.sample", "id_rsa.pub", "README.md", "src/keyboard.py"],
)
def test_ordinary_names_are_not_marked(path):
    assert is_suspicious(path) is False


def test_status_lines_are_read_with_renames(tools):
    raw = "R  new.txt\0old.txt\0 M a b.txt\0?? x\0"
    assert parse_status(raw) == [("R ", "new.txt"), (" M", "a b.txt"), ("??", "x")]


def test_files_already_staged_block_the_commit(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    (folder / "a.txt").write_text("a\n", "utf-8")
    sh(tools, folder, "add", "a.txt")
    (folder / "b.txt").write_text("b\n", "utf-8")
    assert commit_preview(tools, folder)["blocked"] == "already_staged"
    error = refused(commit, tools, folder, ["b.txt"])
    assert error.code == "publish_blocked"
    assert error.details["reason"] == "already_staged"
    assert staged(tools, folder) == "a.txt"  # the user's staging is untouched


def test_a_missing_identity_blocks_and_sets_nothing(tmp_path):
    env = make_env(tmp_path, identity=False)
    tools = RealTools(env, tmp_path / "remote.git")
    folder = tmp_path / "work"
    folder.mkdir()
    sh(tools, folder, "init", "-q", "-b", "main")
    (folder / "a.txt").write_text("a\n", "utf-8")
    preview = commit_preview(tools, folder)
    assert preview["blocked"] == "identity_missing"
    assert preview["identity"] == {"name": False, "email": False}
    assert not any(
        command[1:2] == ("config",) and len(command) > 3 for command in tools.commands
    )


def test_a_detached_head_a_missing_repository_and_an_unfinished_merge_block(
    tools, tmp_path
):
    folder = new_repo(tools, tmp_path)
    (folder / "a.txt").write_text("a\n", "utf-8")
    (folder / ".git" / "MERGE_HEAD").write_text("0" * 40 + "\n", "utf-8")
    assert commit_preview(tools, folder)["blocked"] == "operation_in_progress"
    (folder / ".git" / "MERGE_HEAD").unlink()
    sh(tools, folder, "checkout", "-q", "--detach")
    assert commit_preview(tools, folder)["blocked"] == "detached"
    plain = tmp_path / "plain"
    plain.mkdir()
    assert commit_preview(tools, plain)["blocked"] == "not_a_repo"


def test_a_folder_with_a_repository_of_its_own_is_left_out(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    nested = folder / "vendor"
    nested.mkdir()
    sh(tools, nested, "init", "-q", "-b", "main")
    (nested / "x.txt").write_text("x\n", "utf-8")
    sh(tools, nested, "add", "-A")
    sh(tools, nested, "commit", "-q", "-m", "n")
    (folder / "a.txt").write_text("a\n", "utf-8")
    preview = commit_preview(tools, folder)
    assert [item["path"] for item in preview["changes"]] == ["a.txt"]
    assert preview["left_out"] == ["vendor/"]


def test_too_many_changes_block(tools, tmp_path, monkeypatch):
    monkeypatch.setattr(publish, "MAX_CHANGES", 2)
    folder = new_repo(tools, tmp_path)
    for index in range(3):
        (folder / f"f{index}.txt").write_text("x\n", "utf-8")
    assert commit_preview(tools, folder)["blocked"] == "too_many_changes"


# --- committing ----------------------------------------------------------------------------


def test_only_the_chosen_files_are_committed(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    (folder / "one.txt").write_text("1\n", "utf-8")
    (folder / "two.txt").write_text("2\n", "utf-8")
    (folder / "README.md").write_text("changed\n", "utf-8")
    result, events = commit(tools, folder, ["one.txt"], "  Add one  ")
    assert result["committed"] == ["one.txt"]
    assert result["branch"] == "main" and result["has_remote"] is True
    assert result["commit"]
    assert committed_files(tools, folder) == ["one.txt"]
    assert sh(tools, folder, "log", "-1", "--pretty=%s") == "Add one"
    assert staged(tools, folder) == ""
    assert {item["path"] for item in commit_preview(tools, folder)["changes"]} == {
        "two.txt",
        "README.md",
    }
    no_forbidden_flags(tools)
    steps = [e["step"] for e in events if e["type"] == "progress" and "status" in e]
    assert steps == [
        "check_state",
        "check_state",
        "stage_files",
        "stage_files",
        "commit",
        "commit",
    ]


def test_a_deleted_file_can_be_committed(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    (folder / "README.md").unlink()
    commit(tools, folder, ["README.md"])
    assert sh(tools, folder, "ls-files") == ""


def test_a_name_that_looks_like_a_pattern_is_taken_literally(tools, tmp_path):
    # Without literal pathspecs `[ab].txt` would also stage the deletion of a.txt and b.txt.
    folder = new_repo(tools, tmp_path)
    for name in ("a.txt", "b.txt", "[ab].txt"):
        (folder / name).write_text(name, "utf-8")
    sh(tools, folder, "add", "-A")
    sh(tools, folder, "commit", "-q", "-m", "three")
    for name in ("a.txt", "b.txt", "[ab].txt"):
        (folder / name).unlink()
    commit(tools, folder, ["[ab].txt"])
    assert committed_files(tools, folder) == ["[ab].txt"]
    assert {item["path"] for item in commit_preview(tools, folder)["changes"]} == {
        "a.txt",
        "b.txt",
    }


def test_the_first_commit_of_a_new_repository(tools, tmp_path):
    folder = tmp_path / "fresh"
    folder.mkdir()
    sh(tools, folder, "init", "-q", "-b", "main")
    (folder / "a.txt").write_text("a\n", "utf-8")
    result, _ = commit(tools, folder, ["a.txt"])
    assert result["commit"] and commits(tools, folder) == 1


def test_the_files_and_the_message_must_be_valid(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    (folder / "a.txt").write_text("a\n", "utf-8")
    for files in (None, [], "a.txt", ["a.txt", "a.txt"], [1], [""], ["a.txt\0"]):
        assert refused(commit, tools, folder, files).code == "invalid_request"
    for message in (None, "", "   ", 5, "x" * 6000, "a\0b"):
        error = refused(commit, tools, folder, ["a.txt"], message)
        assert error.code == "invalid_request" and error.details["field"] == "message"
    assert commits(tools, folder) == 1 and staged(tools, folder) == ""


def test_a_file_that_is_no_longer_a_change_stops_everything(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    (folder / "a.txt").write_text("a\n", "utf-8")
    error = refused(commit, tools, folder, ["a.txt", "never-there.txt"])
    assert error.code == "file_changed"
    assert error.details["path"] == "never-there.txt"
    assert commits(tools, folder) == 1 and staged(tools, folder) == ""


def test_a_failing_hook_leaves_no_commit_and_nothing_staged(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    add_hook(tools, folder, "pre-commit", "echo 'lint says no'; exit 1")
    (folder / "a.txt").write_text("a\n", "utf-8")
    error = refused(commit, tools, folder, ["a.txt"])
    assert error.code == "commit_failed"
    assert any("lint says no" in line for line in error.details["output"])
    assert error.details["timed_out"] is False
    assert commits(tools, folder) == 1
    assert staged(tools, folder) == ""
    assert (folder / "a.txt").read_text("utf-8") == "a\n"
    no_forbidden_flags(tools)
    assert not any("--no-verify" in " ".join(c) for c in tools.commands)


def test_a_hook_that_fixes_a_file_then_fails_can_be_tried_again(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    add_hook(
        tools,
        folder,
        "pre-commit",
        'if [ -f fixed.marker ]; then exit 0; fi\ntouch fixed.marker\necho "files were modified by this hook"\nexit 1',
    )
    (folder / "a.txt").write_text("a\n", "utf-8")
    assert refused(commit, tools, folder, ["a.txt"]).code == "commit_failed"
    preview = commit_preview(tools, folder)  # the hook's file shows up as a change
    assert {item["path"] for item in preview["changes"]} == {"a.txt", "fixed.marker"}
    commit(tools, folder, ["a.txt"])
    assert committed_files(tools, folder) == ["a.txt"]


def test_a_failing_hook_on_a_branch_without_commits_unstages_too(tools, tmp_path):
    folder = tmp_path / "fresh"
    folder.mkdir()
    sh(tools, folder, "init", "-q", "-b", "main")
    add_hook(tools, folder, "pre-commit", "exit 1")
    (folder / "a.txt").write_text("a\n", "utf-8")
    assert refused(commit, tools, folder, ["a.txt"]).code == "commit_failed"
    assert staged(tools, folder) == ""
    assert [item["path"] for item in commit_preview(tools, folder)["changes"]] == [
        "a.txt"
    ]


def test_a_hung_commit_is_stopped(tools, tmp_path, monkeypatch):
    monkeypatch.setattr(publish, "COMMIT_TIMEOUT", 1)
    folder = new_repo(tools, tmp_path)
    add_hook(tools, folder, "pre-commit", "exec sleep 5")
    (folder / "a.txt").write_text("a\n", "utf-8")
    error = refused(commit, tools, folder, ["a.txt"])
    assert error.code == "commit_failed" and error.details["timed_out"] is True
    assert staged(tools, folder) == "" and commits(tools, folder) == 1


# --- the preview of a push -------------------------------------------------------------------


def test_a_clean_pushed_branch_has_nothing_to_push(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    preview = push_preview(tools, folder)
    assert preview["blocked"] == "nothing_to_push"
    assert preview["ahead"] == 0 and preview["upstream"] is True
    assert preview["is_default_branch"] is True
    assert preview["github_url"] is None  # a local remote is never named


def test_a_new_branch_counts_its_commits_without_an_upstream(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    sh(tools, folder, "switch", "-q", "-c", "rib-refit")
    (folder / "a.txt").write_text("a\n", "utf-8")
    sh(tools, folder, "add", "-A")
    sh(tools, folder, "commit", "-q", "-m", "two")
    (folder / "b.txt").write_text("b\n", "utf-8")  # an open change, not committed
    preview = push_preview(tools, folder)
    assert preview["blocked"] is None
    assert preview["upstream"] is False
    assert preview["ahead"] == 1
    assert preview["dirty"] is True
    assert preview["is_default_branch"] is False


def test_a_push_without_a_remote_a_branch_or_a_repository_is_blocked(tools, tmp_path):
    folder = new_repo(tools, tmp_path, remote=False)
    assert push_preview(tools, folder)["blocked"] == "no_remote"
    sh(tools, folder, "checkout", "-q", "--detach")
    assert push_preview(tools, folder)["blocked"] == "detached"
    plain = tmp_path / "plain"
    plain.mkdir()
    assert push_preview(tools, plain)["blocked"] == "not_a_repo"
    assert refused(push, tools, plain).code == "publish_blocked"


# --- pushing -------------------------------------------------------------------------------


def test_a_new_branch_is_pushed_and_gets_an_upstream(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    sh(tools, folder, "switch", "-q", "-c", "rib-refit")
    (folder / "a.txt").write_text("a\n", "utf-8")
    sh(tools, folder, "add", "-A")
    sh(tools, folder, "commit", "-q", "-m", "two")
    (folder / "b.txt").write_text("b\n", "utf-8")
    result, events = push(tools, folder)
    assert result == {
        "branch": "rib-refit",
        "pushed": 1,
        "upstream_set": True,
        "github_url": None,
        "removed_remote_branches": [],
        "kept_remote_branches": [],
    }
    assert sh(tools, folder, "rev-parse", "--abbrev-ref", "@{u}") == "origin/rib-refit"
    assert "rib-refit" in sh(tools, tools.bare, "branch", "--list")
    assert (folder / "b.txt").exists()  # open changes stay as they were
    assert push_preview(tools, folder)["blocked"] == "nothing_to_push"
    assert ("git", "push", "-u", "origin", "rib-refit") in tools.commands
    no_forbidden_flags(tools)
    seen = " ".join(str(e) for e in events)
    assert str(tools.bare) not in seen


def test_a_branch_with_an_upstream_is_pushed_plainly(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    (folder / "a.txt").write_text("a\n", "utf-8")
    sh(tools, folder, "add", "-A")
    sh(tools, folder, "commit", "-q", "-m", "two")
    result, _ = push(tools, folder)
    assert result["pushed"] == 1 and result["upstream_set"] is False
    assert ("git", "push") in tools.commands
    assert sh(tools, folder, "rev-parse", "HEAD") == sh(
        tools, tools.bare, "rev-parse", "main"
    )


def test_a_rejected_push_says_so_and_changes_nothing(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    other = tmp_path / "other"
    subprocess.run(
        ["git", "clone", "-q", str(tools.bare), str(other)], env=tools.env, check=True
    )
    (other / "x.txt").write_text("x\n", "utf-8")
    sh(tools, other, "add", "-A")
    sh(tools, other, "commit", "-q", "-m", "elsewhere")
    sh(tools, other, "push", "-q")
    remote_head = sh(tools, tools.bare, "rev-parse", "main")
    (folder / "a.txt").write_text("a\n", "utf-8")
    sh(tools, folder, "add", "-A")
    sh(tools, folder, "commit", "-q", "-m", "mine")
    error = refused(push, tools, folder)
    assert error.code == "push_rejected"
    assert sh(tools, tools.bare, "rev-parse", "main") == remote_head
    assert str(tools.bare) not in " ".join(error.details["output"])
    no_forbidden_flags(tools)


def test_a_failing_pre_push_hook_is_named(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    add_hook(tools, folder, "pre-push", "echo 'tests failed'; exit 1")
    (folder / "a.txt").write_text("a\n", "utf-8")
    sh(tools, folder, "add", "-A")
    sh(tools, folder, "commit", "-q", "-m", "two")
    error = refused(push, tools, folder)
    assert error.code == "push_hook_failed"
    assert any("tests failed" in line for line in error.details["output"])


def test_other_push_failures_are_told_apart(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    cases = {
        "push_auth": [
            "fatal: could not read Username for 'origin': terminal prompts disabled"
        ],
        "push_rejected": [" ! [rejected] main -> main (non-fast-forward)"],
        "push_failed": ["fatal: unable to access 'x': Could not resolve host: x"],
    }
    for code, tail in cases.items():
        result = CommandResult(1, tail=tail)
        assert publish._push_failure(tools, folder, result, tail).code == code
    timeout = CommandResult(TIMED_OUT, tail=["timed out after 600 seconds"])
    error = publish._push_failure(tools, folder, timeout, timeout.tail)
    assert error.code == "push_failed" and error.details["timed_out"] is True


def test_a_missing_repository_is_marked_inside_the_auth_failure(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    tail = ["remote: Repository not found.", "fatal: repository 'origin/' not found"]
    error = publish._push_failure(tools, folder, CommandResult(128, tail=tail), tail)
    assert error.code == "push_auth"
    assert error.details["reason"] == "repository_not_found"
    plain = ["fatal: could not read Username for 'origin': terminal prompts disabled"]
    other = publish._push_failure(tools, folder, CommandResult(128, tail=plain), plain)
    assert other.code == "push_auth" and "reason" not in other.details


def test_the_link_to_the_remote_is_taken_out_and_nothing_else(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    (folder / "extra.txt").write_text("x\n", "utf-8")
    sh(tools, folder, "add", "extra.txt")
    sh(tools, folder, "commit", "-q", "-m", "two")
    sh(tools, folder, "remote", "add", "other", str(tools.bare))
    head = sh(tools, folder, "rev-parse", "HEAD")
    assert unlink_remote(tools, folder) == {"unlinked": True}
    assert "origin" not in sh(tools, folder, "remote").split()
    assert "other" in sh(tools, folder, "remote").split()
    assert sh(tools, folder, "rev-parse", "HEAD") == head
    assert (folder / "extra.txt").is_file() and commits(tools, folder) == 2
    assert push_preview(tools, folder)["blocked"] == "no_remote"
    assert github_preview(tools, folder, None)["blocked"] is None
    no_forbidden_flags(tools)


def test_the_link_cannot_be_removed_where_there_is_none(tools, tmp_path):
    folder = new_repo(tools, tmp_path, remote=False)
    error = refused(unlink_remote, tools, folder)
    assert error.code == "publish_blocked" and error.details["reason"] == "no_remote"
    plain = tmp_path / "plain"
    plain.mkdir()
    error = refused(unlink_remote, tools, plain)
    assert error.code == "publish_blocked" and error.details["reason"] == "not_a_repo"


def test_a_failed_unlink_names_the_step_and_hides_the_address(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    real = tools.capture

    def broken(argv, **kwargs):
        if argv[:3] == ["git", "remote", "remove"]:
            return CommandResult(
                1, tail=[f"error: cannot lock config {tools.bare}", "fatal: x"]
            )
        return real(argv, **kwargs)

    tools.capture = broken
    error = refused(unlink_remote, tools, folder)
    assert error.code == "remote_unlink_failed"
    assert error.details["step"] == "unlink" and error.details["exit_code"] == 1
    assert str(tools.bare) not in " ".join(error.details["output"])
    assert "origin" in sh(tools, folder, "remote").split()


def test_a_missing_repository_gets_its_own_sentence(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    tail = ["remote: Repository not found."]
    error = publish._push_failure(tools, folder, CommandResult(128, tail=tail), tail)
    assert error.message == text("project.push_repo_missing")
    assert error.message != text("error.push_auth")


def test_the_address_of_the_remote_never_leaves(tools, tmp_path):
    scrub = publish._scrubber("https://user:secret@example.com/o/r.git")
    assert scrub("To https://user:secret@example.com/o/r.git") is None
    assert scrub(
        "fatal: unable to access 'https://user:secret@example.com/o/r.git/'"
    ) == ("fatal: unable to access 'origin/'")
    assert scrub("see https://tok@host.invalid/x") == "see https://host.invalid/x"
    assert scrub("fine") == "fine"


# --- the git state of a card --------------------------------------------------------------


def test_the_status_of_a_card_counts_the_commits_the_remote_lacks(tools, tmp_path):
    folder = new_repo(tools, tmp_path)
    assert project_status(tools, folder)["git"]["ahead"] == 0
    sh(tools, folder, "switch", "-q", "-c", "rib-refit")
    (folder / "a.txt").write_text("a\n", "utf-8")
    sh(tools, folder, "add", "-A")
    sh(tools, folder, "commit", "-q", "-m", "two")
    git = project_status(tools, folder)["git"]
    assert git["has_remote"] is True and git["ahead"] == 1


def test_the_status_without_a_remote_has_no_count(tools, tmp_path):
    folder = new_repo(tools, tmp_path, remote=False)
    git = project_status(tools, folder)["git"]
    assert git["has_remote"] is False and git["ahead"] is None


# --- a new GitHub repository -----------------------------------------------------------------


def test_the_preview_of_a_new_repository(tools, tmp_path):
    folder = new_repo(tools, tmp_path, remote=False, name="My Project!")
    manifest = {"options": {"description": "A small tool"}}
    preview = github_preview(tools, folder, manifest)
    assert preview == {
        "repo_name": "My-Project",
        "visibility": "private",
        "description": "A small tool",
        "has_commits": True,
        "has_license": False,
        "blocked": None,
    }
    (folder / "LICENSE").write_text("x", encoding="utf-8")
    assert github_preview(tools, folder, None)["has_license"] is True
    assert github_preview(tools, folder, None)["description"] == ""
    two_lines = {"options": {"description": "one\ntwo"}}
    assert github_preview(tools, folder, two_lines)["description"] == ""


def test_the_preview_names_what_blocks(tools, tmp_path):
    plain = tmp_path / "plain"
    plain.mkdir()
    assert github_preview(tools, plain, None)["blocked"] == "not_a_repo"
    with_remote = new_repo(tools, tmp_path)
    assert github_preview(tools, with_remote, None)["blocked"] == "has_remote"
    folder = new_repo(tools, tmp_path, remote=False, name="other")
    tools.gh[("auth", "status")] = (NOT_FOUND, "")
    assert github_preview(tools, folder, None)["blocked"] == "gh_missing"
    tools.gh[("auth", "status")] = (1, "")
    assert github_preview(tools, folder, None)["blocked"] == "gh_not_logged_in"


def create(tools, folder, **fields):
    message = {"repo_name": "shop", "visibility": "private", **fields}
    events: list[dict] = []
    result = create_github_repo(
        tools, folder, None, message, emit=events.append, request_id="g1"
    )
    return result, events


def test_a_private_repository_is_created_and_nothing_is_pushed(tools, tmp_path):
    folder = new_repo(tools, tmp_path, remote=False)
    tools.gh[("repo", "view")] = (0, "https://github.com/Some-Owner/shop\n")
    subprocess.run(
        ["git", "init", "-q", "--bare", "-b", "main", str(tools.bare)],
        env=tools.env,
        check=True,
    )
    result, _ = create(tools, folder, description="A shop")
    assert result == {
        "repo_url": "https://github.com/Some-Owner/shop",
        "visibility": "private",
        "has_commits": True,
    }
    (command,) = [c for c in tools.commands if c[:3] == ("gh", "repo", "create")]
    assert command == (
        "gh",
        "repo",
        "create",
        "shop",
        "--private",
        "--source",
        ".",
        "--remote",
        "origin",
        "--description",
        "A shop",
    )
    assert not any(c[:2] == ("git", "push") for c in tools.commands)


def test_a_public_repository_needs_the_second_confirmation(tools, tmp_path):
    folder = new_repo(tools, tmp_path, remote=False)
    error = refused(create, tools, folder, visibility="public")
    assert (
        error.code == "invalid_request" and error.details["field"] == "confirm_public"
    )
    assert not any(c[:3] == ("gh", "repo", "create") for c in tools.commands)
    create(tools, folder, visibility="public", confirm_public=True)
    assert any("--public" in c for c in tools.commands)


def test_a_bad_name_visibility_or_description_is_refused(tools, tmp_path):
    folder = new_repo(tools, tmp_path, remote=False)
    for fields in (
        {"repo_name": ""},
        {"repo_name": "a b"},
        {"repo_name": ".."},
        {"repo_name": "x" * 101},
        {"repo_name": None},
        {"visibility": "internal"},
        {"visibility": None},
        {"description": "x" * 351},
        {"description": "two\nlines"},
        {"description": "carriage\rreturn"},
        {"description": 5},
    ):
        assert refused(create, tools, folder, **fields).code == "invalid_request", (
            fields
        )
    assert not any(c[:3] == ("gh", "repo", "create") for c in tools.commands)


def test_a_taken_name_and_a_blocked_project(tools, tmp_path):
    folder = new_repo(tools, tmp_path, remote=False)
    tools.gh[("repo", "create")] = (1, "")
    original = tools.run

    def run(argv, *, cwd, on_line, timeout=600):
        done = original(argv, cwd=cwd, on_line=on_line, timeout=timeout)
        if argv[:3] == ["gh", "repo", "create"]:
            return CommandResult(
                1, tail=["GraphQL: Name already exists on this account"]
            )
        return done

    tools.run = run
    assert refused(create, tools, folder).code == "repo_name_taken"
    with_remote = new_repo(tools, tmp_path, name="second")
    error = refused(create, tools, with_remote)
    assert error.code == "publish_blocked" and error.details["reason"] == "has_remote"


# --- through the engine ------------------------------------------------------------------------


def test_the_engine_commits_and_pushes_a_listed_project(engine, root, tools):
    project = make_project(root / "alpha")
    sh(tools, project, "init", "-q", "-b", "main")
    sh(tools, project, "add", "-A")
    sh(tools, project, "commit", "-q", "-m", "start")
    subprocess.run(
        ["git", "init", "-q", "--bare", "-b", "main", str(tools.bare)],
        env=tools.env,
        check=True,
    )
    sh(tools, project, "remote", "add", "origin", str(tools.bare))
    sh(tools, project, "push", "-q", "-u", "origin", "main")
    (project / "notes.txt").write_text("n\n", "utf-8")
    path = str(project)

    preview = call(engine, "project_commit_preview", path=path)
    assert preview["ok"] is True and preview["blocked"] is None
    assert [item["path"] for item in preview["changes"]] == ["notes.txt"]

    replies = engine.handle(
        {
            "v": 1,
            "id": "c9",
            "type": "commit_project",
            "path": path,
            "files": ["notes.txt"],
            "message": "Add notes",
        }
    )
    assert replies[-1]["ok"] is True and replies[-1]["committed"] == ["notes.txt"]
    assert any(r["type"] == "progress" for r in replies)

    ahead = call(engine, "project_push_preview", path=path)
    assert ahead["ahead"] == 1 and ahead["blocked"] is None
    pushed = engine.handle({"v": 1, "id": "p9", "type": "push_project", "path": path})
    assert pushed[-1]["ok"] is True and pushed[-1]["pushed"] == 1
    assert (
        call(engine, "project_push_preview", path=path)["blocked"] == "nothing_to_push"
    )


def test_the_engine_refuses_unknown_projects_and_bad_requests(engine, root, tools):
    for kind in (
        "project_commit_preview",
        "project_push_preview",
        "project_github_preview",
        "commit_project",
        "push_project",
        "create_github_repo",
        "unlink_remote",
    ):
        reply = call(engine, kind, path=str(root / "nowhere"))
        assert reply["code"] == "project_not_found", kind
        assert call(engine, kind)["code"] == "invalid_request", kind
    project = make_project(root / "alpha")
    sh(tools, project, "init", "-q", "-b", "main")
    (bad,) = engine.handle(
        {
            "v": 1,
            "id": "b1",
            "type": "commit_project",
            "path": str(project),
            "files": ["x"],
            "message": 3,
        }
    )
    assert bad["code"] == "invalid_request"
    github = call(engine, "project_github_preview", path=str(project))
    assert github["ok"] is True and github["repo_name"] == "alpha"


def test_the_engine_unlinks_the_remote_of_a_listed_project(engine, root, tools):
    project = make_project(root / "alpha")
    sh(tools, project, "init", "-q", "-b", "main")
    sh(tools, project, "add", "-A")
    sh(tools, project, "commit", "-q", "-m", "start")
    subprocess.run(
        ["git", "init", "-q", "--bare", "-b", "main", str(tools.bare)],
        env=tools.env,
        check=True,
    )
    sh(tools, project, "remote", "add", "origin", str(tools.bare))
    path = str(project)
    assert call(engine, "project_push_preview", path=path)["has_remote"] is True
    reply = call(engine, "unlink_remote", path=path)
    assert reply["ok"] is True and reply["unlinked"] is True
    assert call(engine, "project_push_preview", path=path)["blocked"] == "no_remote"
    assert call(engine, "project_github_preview", path=path)["blocked"] is None
    again = call(engine, "unlink_remote", path=path)
    assert again["code"] == "publish_blocked"
    assert again["details"]["reason"] == "no_remote"


# --- the mock follows the engine --------------------------------------------------------------


def shape(answer: dict) -> set:
    return set(answer) - {"v", "id", "type", "ok", "_mock"}


def test_the_mock_answers_have_the_fields_of_the_engine(engine, root, tools):
    project = make_project(root / "alpha")
    sh(tools, project, "init", "-q", "-b", "main")
    sh(tools, project, "add", "-A")
    sh(tools, project, "commit", "-q", "-m", "start")
    subprocess.run(
        ["git", "init", "-q", "--bare", "-b", "main", str(tools.bare)],
        env=tools.env,
        check=True,
    )
    sh(tools, project, "remote", "add", "origin", str(tools.bare))
    (project / "n.txt").write_text("n\n", "utf-8")
    path = str(project)
    app = MOCK["app"]

    real = call(engine, "project_commit_preview", path=path)
    for name in ("project_commit_preview", "project_commit_preview_blocked"):
        assert shape(app[name]) == shape(real), name
        assert all(
            set(i) == {"path", "state", "suspicious"} for i in app[name]["changes"]
        )
    assert set(real["identity"]) == set(app["project_commit_preview"]["identity"])
    done = engine.handle(
        {
            "v": 1,
            "id": "c",
            "type": "commit_project",
            "path": path,
            "files": ["n.txt"],
            "message": "x",
        }
    )[-1]
    assert shape(app["commit_project_result"]) == shape(done)
    assert set(app["unlink_remote_result"]) - {"_mock", "ok"} == {"unlinked"}

    real = call(engine, "project_push_preview", path=path)
    for name in ("project_push_preview", "project_push_preview_blocked"):
        assert shape(app[name]) == shape(real), name
    sent = engine.handle({"v": 1, "id": "p", "type": "push_project", "path": path})[-1]
    assert shape(app["push_project_result"]) == shape(sent)

    status = call(engine, "get_project_status", path=path)["git"]
    for name in (
        "get_project_status",
        "get_project_status_ahead",
        "get_project_status_no_remote",
    ):
        assert set(app[name]["git"]) == set(status), name

    other = make_project(root / "beta")
    sh(tools, other, "init", "-q", "-b", "main")
    tools.gh[("repo", "view")] = (0, "https://github.com/Some-Owner/beta\n")
    real = call(engine, "project_github_preview", path=str(other))
    for name in ("project_github_preview", "project_github_preview_blocked"):
        assert shape(app[name]) == shape(real), name
    created = engine.handle(
        {
            "v": 1,
            "id": "g",
            "type": "create_github_repo",
            "path": str(other),
            "repo_name": "beta",
            "visibility": "private",
        }
    )[-1]
    assert shape(app["create_github_repo_result"]) == shape(created)


def test_the_mock_errors_of_0_13_carry_the_engine_text():
    en = catalog()["en"]
    codes = (
        "publish_blocked",
        "commit_failed",
        "push_rejected",
        "push_auth",
        "push_hook_failed",
        "push_failed",
        "repo_name_taken",
        "remote_unlink_failed",
    )
    for code in codes:
        (found,) = [e for e in MOCK["app"]["error_examples"] if e["code"] == code]
        assert found["message"] == en[f"error.{code}"]
