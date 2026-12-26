"""A pull request for a pushed branch (docs/contract.md, 5.21), with scripted git and gh."""

import pytest
from test_refit import call, make_project

from rib.errors import RibError
from rib.pullrequest import create_pull_request, pr_preview
from rib.tools import NOT_FOUND, CommandResult

PR_URL = "https://github.com/someone/some-repo/pull/7"


class ScriptTools:
    """Answers the read-only git questions of a pushed feature branch; records `gh`."""

    def __init__(self):
        self.git = {
            ("symbolic-ref", "-q", "--short", "HEAD"): "rib-refit\n",
            (
                "remote",
                "get-url",
                "origin",
            ): "https://github.com/someone/some-repo.git\n",
            ("rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"): (
                "origin/rib-refit\n"
            ),
            ("rev-list", "--count", "HEAD", "--not", "--remotes=origin"): "0\n",
            (
                "-c",
                "core.fsmonitor=false",
                "status",
                "--porcelain",
            ): "",
            ("symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD"): (
                "origin/main\n"
            ),
            ("rev-list", "--count", "origin/main..HEAD"): "2\n",
            ("log", "-1", "--format=%s"): "Add CI and Dockerfile\n",
        }
        self.gh_auth = 0
        self.gh_result = CommandResult(0, tail=["Creating pull request", PR_URL])
        self.commands = []

    def capture(self, argv, *, cwd=None, timeout=30):
        if argv[0] == "gh":
            return CommandResult(self.gh_auth)
        args = tuple(argv[4:]) if argv[:2] == ["git", "--no-optional-locks"] else None
        if args in self.git:
            return CommandResult(0, stdout=self.git[args])
        return CommandResult(1)

    def run(self, argv, *, cwd, on_line, timeout=600):
        self.commands.append(tuple(argv))
        for line in self.gh_result.tail:
            on_line("stdout", line)
        return self.gh_result


@pytest.fixture
def folder(tmp_path):
    (tmp_path / ".git").mkdir()
    return tmp_path


def create(tools, folder, **fields):
    events = []
    message = {"title": "Add CI and Dockerfile", **fields}
    result = create_pull_request(
        tools, folder, message, emit=events.append, request_id="r"
    )
    return result, events


def test_the_preview_of_a_pushed_feature_branch_proposes_the_last_commit(folder):
    tools = ScriptTools()
    assert pr_preview(tools, folder) == {
        "branch": "rib-refit",
        "base": "main",
        "title": "Add CI and Dockerfile",
        "blocked": None,
    }


@pytest.mark.parametrize(
    ("change", "reason"),
    [
        ({("symbolic-ref", "-q", "--short", "HEAD"): "main\n"}, "default_branch"),
        (
            {("rev-list", "--count", "HEAD", "--not", "--remotes=origin"): "1\n"},
            "not_pushed",
        ),
        (
            {("rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"): ""},
            "not_pushed",
        ),
        ({("rev-list", "--count", "origin/main..HEAD"): "0\n"}, "nothing_to_compare"),
        ({("remote", "get-url", "origin"): "/some/bare/repo\n"}, "not_github"),
    ],
)
def test_the_preview_names_what_stands_in_the_way(folder, change, reason):
    tools = ScriptTools()
    tools.git.update(change)
    assert pr_preview(tools, folder)["blocked"] == reason


def test_without_a_remote_nothing_can_be_proposed(folder):
    tools = ScriptTools()
    del tools.git[("remote", "get-url", "origin")]
    assert pr_preview(tools, folder)["blocked"] == "no_remote"


def test_a_missing_or_logged_out_gh_blocks(folder):
    tools = ScriptTools()
    tools.gh_auth = NOT_FOUND
    assert pr_preview(tools, folder)["blocked"] == "gh_missing"
    tools.gh_auth = 1
    assert pr_preview(tools, folder)["blocked"] == "gh_not_logged_in"


def test_a_folder_without_git_is_blocked(tmp_path):
    assert pr_preview(ScriptTools(), tmp_path)["blocked"] == "not_a_repo"


def test_the_pull_request_is_created_against_the_default_branch(folder):
    tools = ScriptTools()
    result, events = create(tools, folder, body="Why\n\nBecause.")
    assert result == {"url": PR_URL, "branch": "rib-refit", "base": "main"}
    assert tools.commands == [
        (
            "gh", "pr", "create", "--head", "rib-refit", "--title",
            "Add CI and Dockerfile", "--body", "Why\n\nBecause.", "--base", "main",
        )
    ]  # fmt: skip
    steps = [(e["step"], e["status"]) for e in events if e.get("status")]
    assert steps == [
        ("check_state", "started"),
        ("check_state", "done"),
        ("create_pr", "started"),
        ("create_pr", "done"),
    ]


def test_a_draft_is_asked_for_explicitly(folder):
    tools = ScriptTools()
    create(tools, folder, draft=True)
    assert "--draft" in tools.commands[0]
    with pytest.raises(RibError) as caught:
        create(ScriptTools(), folder, draft="yes")
    assert caught.value.code == "invalid_request"


def test_nothing_is_created_on_the_default_branch(folder):
    tools = ScriptTools()
    tools.git[("symbolic-ref", "-q", "--short", "HEAD")] = "main\n"
    with pytest.raises(RibError) as caught:
        create(tools, folder)
    assert caught.value.code == "publish_blocked"
    assert caught.value.details["reason"] == "default_branch"
    assert tools.commands == []


@pytest.mark.parametrize("title", [None, "", "  ", "two\nlines", "x" * 257, 5])
def test_a_bad_title_is_refused_before_anything_runs(folder, title):
    tools = ScriptTools()
    with pytest.raises(RibError) as caught:
        create(tools, folder, title=title)
    assert caught.value.code == "invalid_request"
    assert caught.value.details["field"] == "title"
    assert tools.commands == []


def test_an_existing_pull_request_has_its_own_error(folder):
    tools = ScriptTools()
    tools.gh_result = CommandResult(
        1, tail=["a pull request for branch already exists"]
    )
    with pytest.raises(RibError) as caught:
        create(tools, folder)
    assert caught.value.code == "pr_exists"


def test_any_other_gh_failure_is_a_failed_step(folder):
    tools = ScriptTools()
    tools.gh_result = CommandResult(1, tail=["boom"])
    with pytest.raises(RibError) as caught:
        create(tools, folder)
    assert caught.value.code == "step_failed"
    assert caught.value.details["step"] == "create_pr"


def test_an_answer_without_a_clean_link_has_no_url(folder):
    tools = ScriptTools()
    tools.gh_result = CommandResult(0, tail=["done, see https://evil.example/x"])
    assert create(tools, folder)[0]["url"] is None


def test_the_engine_knows_both_requests(engine, root, tools):
    project = make_project(root / "alpha")
    reply = call(engine, "project_pr_preview", path=str(project))
    assert reply["ok"] is True and reply["blocked"] == "not_a_repo"


def test_a_repository_without_origin_head_still_names_its_main_branch(folder):
    tools = ScriptTools()
    del tools.git[("symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD")]
    tools.git[("show-ref", "--verify", "--quiet", "refs/remotes/origin/main")] = ""
    assert pr_preview(tools, folder)["base"] == "main"
    tools = ScriptTools()
    del tools.git[("symbolic-ref", "-q", "--short", "refs/remotes/origin/HEAD")]
    assert pr_preview(tools, folder)["base"] is None
