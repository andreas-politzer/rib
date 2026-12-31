import json
import subprocess

import pytest
from helpers import bare

from rib.system import SystemEnvironment, parse_gh_user, registry_logins, registry_name


class FakeRun:
    def __init__(self, results):
        self.results = results
        self.calls = []

    def __call__(self, argv, **kwargs):
        self.calls.append((argv, kwargs))
        outcome = self.results.get(tuple(bare(argv)))
        if isinstance(outcome, Exception):
            raise outcome
        code, out, *err = outcome if outcome is not None else (1, "")
        return subprocess.CompletedProcess(
            argv, code, stdout=out, stderr=err[0] if err else ""
        )


def make(tmp_path, results=None, **kwargs):
    run = FakeRun(results or {})
    kwargs.setdefault("os_name", "macos")
    env = SystemEnvironment(
        tmp_path / "Developer",
        {},
        run=run,
        application_dirs=[tmp_path / "Applications"],
        **kwargs,
    )
    return env, run


def test_git_identity_needs_both_values(tmp_path):
    name = ("git", "config", "--get", "user.name")
    email = ("git", "config", "--get", "user.email")
    env, _ = make(tmp_path, {name: (0, "A\n"), email: (0, "a@b.c\n")})
    assert env.git_identity_ok() is True
    env, _ = make(tmp_path, {name: (0, "A\n"), email: (1, "")})
    assert env.git_identity_ok() is False
    env, _ = make(tmp_path, {name: (0, "\n"), email: (0, "a@b.c\n")})
    assert env.git_identity_ok() is False


def test_gh_status_by_exit_code(tmp_path):
    key = ("gh", "auth", "status")
    assert make(tmp_path, {key: (0, "")})[0].gh_authenticated() is True
    assert make(tmp_path, {key: (1, "")})[0].gh_authenticated() is False


def test_docker_needs_a_running_daemon(tmp_path):
    key = ("docker", "info", "--format", "{{.ServerVersion}}")
    assert make(tmp_path, {key: (0, "27.0\n")})[0].docker_running() is True
    assert make(tmp_path, {key: (1, "")})[0].docker_running() is False
    assert make(tmp_path, {key: FileNotFoundError()})[0].docker_running() is False


def test_missing_program_or_timeout_means_no(tmp_path):
    key = ("gh", "auth", "status")
    assert make(tmp_path, {key: FileNotFoundError()})[0].gh_authenticated() is False
    assert (
        make(tmp_path, {key: subprocess.TimeoutExpired("gh", 10)})[0].gh_authenticated()
        is False
    )


def test_commands_never_use_a_shell_and_have_a_timeout(tmp_path):
    env, run = make(tmp_path)
    env.gh_authenticated()
    env.git_identity_ok()
    for argv, kwargs in run.calls:
        assert isinstance(argv, list)
        assert kwargs["shell"] is False
        assert kwargs["timeout"] > 0


def test_apps_are_found_by_bundle(tmp_path):
    env, _ = make(tmp_path, editor="codium", terminal="warp")
    assert env.app_available("finder") is True
    assert env.app_available("warp") is False
    (tmp_path / "Applications").mkdir()
    (tmp_path / "Applications" / "Warp.app").mkdir()
    (tmp_path / "Applications" / "VSCodium.app").mkdir()
    assert env.app_available("warp") is True
    assert env.app_available("editor") is True
    assert env.app_available("docker") is False


def test_auto_takes_the_first_installed_terminal_and_editor_on_a_mac(tmp_path):
    env, _ = make(tmp_path)  # terminal and editor are "auto"
    assert env.resolve("warp") == "apple-terminal"  # always there
    assert env.resolve("editor") is None
    (tmp_path / "Applications").mkdir()
    (tmp_path / "Applications" / "iTerm.app").mkdir()
    (tmp_path / "Applications" / "Cursor.app").mkdir()
    assert env.resolve("warp") == "iterm2"
    assert env.resolve("editor") == "cursor"
    (tmp_path / "Applications" / "Warp.app").mkdir()
    assert env.resolve("warp") == "warp"  # Warp comes first
    assert env.resolve("finder") is None


def test_a_chosen_terminal_that_is_missing_is_not_replaced(tmp_path):
    env, _ = make(tmp_path, terminal="iterm2")
    assert env.resolve("warp") is None
    assert env.app_available("warp") is False


def test_revisions_and_preview(tmp_path):
    env, _ = make(tmp_path, template_revision="abc1234", preset_revisions={"p": "old"})
    assert env.template_revision() == "abc1234"
    assert env.preset_revision("p") == "old"
    assert env.preset_revision("nope") is None
    assert env.preview_tree({}, None) is None  # A broken draft gives no preview.


def test_template_revision_depends_on_the_files_only(tmp_path):
    from rib.system import template_revision

    template = tmp_path / "template"
    assert template_revision(template) == "none"  # no folder
    template.mkdir()
    assert template_revision(template) == "none"  # no files
    (template / "copier.yml").write_text("x: 1\n")
    first = template_revision(template)
    assert len(first) == 7 and first != "none"
    assert template_revision(template) == first
    (template / "copier.yml").write_text("x: 2\n")
    assert template_revision(template) != first


def test_apps_on_linux_are_found_by_program(tmp_path):
    found = {"xdg-open": "/usr/bin/xdg-open", "kitty": "/usr/bin/kitty"}
    env, _ = make(tmp_path, os_name="linux", which=found.get, editor="codium")
    assert env.app_available("finder") is True
    assert env.app_available("warp") is True  # any known terminal counts
    assert env.resolve("warp") == "kitty"
    assert env.app_available("editor") is False  # no codium on this PATH
    assert env.app_available("docker") is False  # no desktop app on Linux
    found["codium"] = "/usr/bin/codium"
    assert env.app_available("editor") is True


def test_apps_on_windows_are_found_by_program(tmp_path):
    found = {"explorer": "C:/explorer.exe", "powershell": "C:/ps.exe", "wt": None}
    env, _ = make(tmp_path, os_name="windows", which=found.get, editor="codium")
    assert env.app_available("finder") is True
    assert env.resolve("warp") == "powershell"  # Windows Terminal is not installed
    found["wt"] = "C:/wt.exe"
    assert env.resolve("warp") == "windows-terminal"
    assert env.app_available("editor") is False


def _env_answering(tmp_path, stderr, code, calls):
    def run(argv, **kwargs):
        calls.append((argv, kwargs))
        return subprocess.CompletedProcess(argv, code, stdout="", stderr=stderr)

    return SystemEnvironment(
        tmp_path / "Developer",
        {},
        run=run,
        application_dirs=[tmp_path / "Applications"],
        os_name="macos",
    )


def test_unresolvable_requirements_report_only_clear_reasons(tmp_path):
    cases = {
        "error: No solution found\n  cause: Because kuchen was not found in the package registry and you require kuchen, we can conclude": "kuchen was not found in the package registry",
        "  cause: Because only rich<=15.0.0 is available and you require rich>=999, we can conclude": "only rich<=15.0.0 is available and you require rich>=999",
        "error: Failed to fetch: https://pypi.org/simple/rich/": None,
        "error: Failed to build `pandas==0.13.1`": None,
    }
    for stderr, expected in cases.items():
        calls = []
        env = _env_answering(tmp_path, stderr, 1, calls)
        assert env.unresolvable_requirements(["kuchen"], "3.12") == expected
        argv, kwargs = calls[0]
        assert argv[:3] == ["uv", "pip", "compile"] and "--no-build" in argv
        assert kwargs["input"] == "kuchen" and kwargs["shell"] is False
        assert kwargs["timeout"] == 30
    env = _env_answering(tmp_path, "", 0, [])
    assert env.unresolvable_requirements(["rich"], "3.12") is None


GH_USER = (
    "HTTP/2.0 200 OK\r\n"
    "Content-Type: application/json\r\n"
    "X-Oauth-Scopes: gist, read:org, repo, workflow\r\n"
    "\r\n" + json.dumps({"login": "someone", "id": 1})
)


def test_gh_user_answer_gives_scopes_and_account():
    scopes, login = parse_gh_user(GH_USER)
    assert scopes == {"gist", "read:org", "repo", "workflow"}
    assert login == "someone"


def test_a_token_without_a_scopes_header_has_unknown_scopes():
    text = "HTTP/2.0 200 OK\r\nContent-Type: application/json\r\n\r\n{}"
    assert parse_gh_user(text) == (None, None)
    assert parse_gh_user("garbage") == (None, None)
    empty = "HTTP/2.0 200 OK\r\nX-Oauth-Scopes: \r\n\r\n{}"
    assert parse_gh_user(empty)[0] == set()


def test_token_scopes_and_repo_names_come_from_gh(tmp_path):
    user = ("gh", "api", "-i", "user")
    repo = ("gh", "api", "repos/someone/mein-tool", "--silent")
    env, _run = make(tmp_path, {user: (0, GH_USER), repo: (0, "")})
    assert env.gh_token_scopes() == {"gist", "read:org", "repo", "workflow"}
    assert env.github_repo_exists("mein-tool") is True
    missing = {user: (0, GH_USER), repo: (1, "", "gh: Not Found (HTTP 404)")}
    assert make(tmp_path, missing)[0].github_repo_exists("mein-tool") is False
    unclear = {user: (0, GH_USER), repo: (1, "", "gh: connection refused")}
    assert make(tmp_path, unclear)[0].github_repo_exists("mein-tool") is None
    assert make(tmp_path, {user: (1, "")})[0].gh_token_scopes() is None
    assert make(tmp_path, {user: (1, "")})[0].github_repo_exists("x") is None


def test_the_answers_about_sign_ins_are_kept_for_a_moment(tmp_path):
    user = ("gh", "api", "-i", "user")
    env, run = make(tmp_path, {user: (0, GH_USER)})
    env.gh_token_scopes()
    env.gh_token_scopes()
    assert [call[0] for call in run.calls].count(list(user)) == 1


def test_registry_names():
    assert registry_name("https://index.docker.io/v1/") == "hub"
    assert registry_name("docker.io") == "hub"
    assert registry_name("ghcr.io") == "ghcr.io"
    assert registry_name("https://GHCR.io/") == "ghcr.io"


def test_logins_come_from_server_names_and_helper_user_names_only():
    config = {"auths": {"ghcr.io": {"auth": "SECRET"}}}
    assert registry_logins(config, lambda helper: None) == {"ghcr.io": None}
    assert registry_logins({}, lambda helper: None) == {}
    store = {"credsStore": "desktop", "auths": {"ghcr.io": {}}}

    def listed(helper):
        assert helper == "desktop"
        return {"https://index.docker.io/v1/": "hubname"}

    # An empty `auths` entry is only a marker that the credentials are in the store.
    # Without a matching entry in the store's own list it is not a login.
    assert registry_logins(store, listed) == {"hub": "hubname"}
    assert registry_logins(store, lambda helper: None) is None


def test_an_empty_auths_entry_is_no_login_even_without_a_store():
    """Docker Desktop leaves empty entries behind after a sign-out (found by hand)."""
    left_behind = {
        "credsStore": "desktop",
        "auths": {"ghcr.io": {}, "https://index.docker.io/v1/": {}},
    }
    assert registry_logins(left_behind, lambda helper: {"https://ghcr.io": ""}) == {
        "ghcr.io": None
    }
    assert registry_logins({"auths": {"ghcr.io": {}}}, lambda helper: None) == {}
    assert (
        registry_logins({"auths": {"ghcr.io": {"auth": ""}}}, lambda helper: None) == {}
    )
    token = {"auths": {"ghcr.io": {"identitytoken": "SECRET"}}}
    assert registry_logins(token, lambda helper: None) == {"ghcr.io": None}


def test_docker_config_is_read_from_the_config_folder(tmp_path, monkeypatch):
    folder = tmp_path / "dockercfg"
    folder.mkdir()
    (folder / "config.json").write_text(
        json.dumps({"auths": {"https://index.docker.io/v1/": {"auth": "SECRET"}}})
    )
    monkeypatch.setenv("DOCKER_CONFIG", str(folder))
    assert make(tmp_path)[0].docker_logins() == {"hub": None}
    (folder / "config.json").write_text("not json")
    assert make(tmp_path)[0].docker_logins() is None
    (folder / "config.json").unlink()
    assert make(tmp_path)[0].docker_logins() == {}


def test_a_credential_helper_is_asked_only_to_list(tmp_path, monkeypatch):
    folder = tmp_path / "dockercfg"
    folder.mkdir()
    (folder / "config.json").write_text(json.dumps({"credsStore": "desktop"}))
    monkeypatch.setenv("DOCKER_CONFIG", str(folder))
    listing = json.dumps({"https://index.docker.io/v1/": "hubname"})
    env, run = make(tmp_path, {("docker-credential-desktop", "list"): (0, listing)})
    assert env.docker_logins() == {"hub": "hubname"}
    assert [call[0] for call in run.calls] == [["docker-credential-desktop", "list"]]
    (folder / "config.json").write_text(json.dumps({"credsStore": "../evil"}))
    assert make(tmp_path)[0].docker_logins() is None


def test_node_and_npm_versions_are_read_and_cached(tmp_path):
    env, run = make(
        tmp_path,
        {
            ("node", "--version"): (0, "v22.12.0\n"),
            ("npm", "--version"): (0, "10.9.2\n"),
        },
    )
    assert env.node_version() == "v22.12.0"
    assert env.npm_version() == "10.9.2"
    env.node_version()
    assert [bare(call[0]) for call in run.calls].count(["node", "--version"]) == 1


def test_missing_node_is_none(tmp_path):
    env, _run = make(tmp_path, {("node", "--version"): FileNotFoundError("node")})
    assert env.node_version() is None
    assert env.npm_version() is None


@pytest.mark.parametrize(
    "language,argv,name,answer",
    [
        ("node", ("/bin/x", "view", "nope", "name"), "nope", (1, "", "code E404")),
        ("node", ("/bin/x", "view", "ms@^99", "name"), "ms@^99", (0, "")),
        (
            "rust",
            ("/bin/x", "info", "nope"),
            "nope",
            (101, "", "could not find `nope`"),
        ),
        (
            "go",
            ("/bin/x", "list", "-m", "e.org/m@latest"),
            "e.org/m",
            (1, "", "404 Not Found"),
        ),
    ],
)
def test_a_package_the_registry_does_not_know(tmp_path, language, argv, name, answer):
    env, _ = make(tmp_path, {argv: answer}, which=lambda program: "/bin/x")
    assert env.missing_package(language, [name]) == name


def test_no_program_or_no_network_never_blocks(tmp_path):
    env, _ = make(tmp_path, which=lambda program: None)
    assert env.missing_package("rust", ["nope"]) is None
    argv = ("/bin/x", "list", "-m", "e.org/m@latest")
    answer = (1, "", "dial tcp: lookup proxy: unrecognized import path")
    env, _ = make(tmp_path, {argv: answer}, which=lambda program: "/bin/x")
    assert env.missing_package("go", ["e.org/m"]) is None
