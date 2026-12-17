import subprocess

from rib.system import SystemEnvironment


class FakeRun:
    def __init__(self, results):
        self.results = results
        self.calls = []

    def __call__(self, argv, **kwargs):
        self.calls.append((argv, kwargs))
        outcome = self.results.get(tuple(argv))
        if isinstance(outcome, Exception):
            raise outcome
        code, out = outcome if outcome is not None else (1, "")
        return subprocess.CompletedProcess(argv, code, stdout=out, stderr="")


def make(tmp_path, results=None, **kwargs):
    run = FakeRun(results or {})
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
    env, _ = make(tmp_path, editor="codium")
    assert env.app_available("finder") is True
    assert env.app_available("warp") is False
    (tmp_path / "Applications").mkdir()
    (tmp_path / "Applications" / "Warp.app").mkdir()
    (tmp_path / "Applications" / "VSCodium.app").mkdir()
    assert env.app_available("warp") is True
    assert env.app_available("editor") is True
    assert env.app_available("docker") is False


def test_revisions_and_preview(tmp_path):
    env, _ = make(tmp_path, template_revision="abc1234", preset_revisions={"p": "old"})
    assert env.template_revision() == "abc1234"
    assert env.preset_revision("p") == "old"
    assert env.preset_revision("nope") is None
    assert env.preview_tree({}, None) is None  # A broken draft gives no preview.


def test_template_revision_from_git(tmp_path):
    import subprocess

    from rib.system import git_template_revision

    template = tmp_path / "template"
    template.mkdir()
    assert git_template_revision(template) == "none"  # not a git repository
    (template / "copier.yml").write_text("x: 1\n")
    git = ["git", "-C", str(tmp_path), "-c", "user.name=t", "-c", "user.email=t@t"]
    subprocess.run([*git, "init", "-q"], check=True)
    subprocess.run([*git, "add", "-A"], check=True)
    subprocess.run([*git, "commit", "-q", "-m", "x"], check=True)
    revision = git_template_revision(template)
    assert 4 <= len(revision) <= 12 and revision != "none"
