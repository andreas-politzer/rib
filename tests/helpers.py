"""Shared fakes and helpers for the runner tests."""

from pathlib import PureWindowsPath

from rib.tools import CommandResult


def bare(argv):
    """`C:\\...\\npm.CMD` -> `npm`: on Windows Rib starts scripts by their full path,
    the fakes answer to the program's name on every system."""
    first = PureWindowsPath(argv[0])
    if first.suffix.lower() in (".cmd", ".exe", ".bat"):
        return [first.stem.lower(), *argv[1:]]
    return list(argv)


REPO_URL = "https://github.com/Some-Owner/mein-tool"


class FakeEnv:
    os_name = "macos"

    def __init__(self, root, *, apps=("warp", "editor", "finder", "docker")):
        self.project_root = root
        self.default_apps = ["finder"]
        self.catalog = {"pandas": "runtime", "ipykernel": "dev", "httpx": "runtime"}
        self.preset_ids = set()
        self.identity = True
        self.gh = True
        self.docker = True
        self.bad_requirements = set()
        self.apps = set(apps)

    def template_revision(self):
        return "rev-1"

    def preset_revision(self, preset_id):
        return "rev-1"

    def git_identity_ok(self):
        return self.identity

    def gh_authenticated(self):
        return self.gh

    def pinned_maven(self, requirement):
        return requirement if requirement.count(":") == 2 else f"{requirement}:9.9"

    def peer_frameworks(self, requirement):
        return getattr(self, "peers", {}).get(requirement, ())

    def missing_package(self, language, requirements):
        return None

    def unresolvable_requirements(self, requirements, python_version):
        for item in requirements:
            if item in self.bad_requirements:
                return f"{item} was not found in the package registry"
        return None

    scopes = None
    existing_repos = ()
    logins = None

    def gh_token_scopes(self):
        return self.scopes

    def github_repo_exists(self, name):
        return name in self.existing_repos

    def docker_logins(self):
        return self.logins

    def docker_running(self):
        return self.docker

    node = "v22.24.0"
    npm = "10.9.2"

    def node_version(self):
        return self.node

    def npm_version(self):
        return self.npm

    cargo = "cargo 1.92.0 (abc 2026-01-01)"
    rustc = "rustc 1.92.0 (abc 2026-01-01)"
    desktop_missing = ()

    javac = "javac 25.0.1"

    def javac_version(self):
        return self.javac

    def go_version(self):
        return "go version go1.26.0 darwin/arm64"

    def clippy_version(self):
        return "clippy 0.1.90"

    def rustfmt_version(self):
        return "rustfmt 1.8.0"

    def cargo_version(self):
        return self.cargo

    def rustc_version(self):
        return self.rustc

    def desktop_system_missing(self):
        return None if self.desktop_missing is None else list(self.desktop_missing)

    terminal_id = "warp"
    editor_id = "codium"

    def resolve(self, app):
        ids = {"warp": self.terminal_id, "editor": self.editor_id}
        return ids.get(app) if self.app_available(app) else None

    def app_available(self, app):
        return app in self.apps

    def preview_tree(self, draft, names):
        return None


class FakeTools:
    """Records every command; `fail` maps a command prefix to (exit code, output lines)."""

    def __init__(self):
        self.commands = []
        self.started = []
        self.started_with_console = []
        self.start_ok = True
        self.fail = {}
        self.output = {}
        self.captures = {
            ("uv", "--version"): "uv 0.13.9 (abc 2026-01-01)\n",
            ("git", "config", "user.name"): "Max Muster\n",
            ("gh", "repo", "view"): REPO_URL + "\n",
            ("gh", "api"): "LICENSE TEXT\n",
        }

    def run(self, argv, *, cwd, on_line, timeout=600):
        argv = bare(argv)
        self.commands.append(tuple(argv))
        for prefix, (code, lines) in self.fail.items():
            if tuple(argv[: len(prefix)]) == prefix:
                for line in lines:
                    on_line("stderr", line)
                return CommandResult(code, tail=list(lines))
        for prefix, lines in self.output.items():
            if tuple(argv[: len(prefix)]) == prefix:
                for line in lines:
                    on_line("stdout", line)
                return CommandResult(0, tail=list(lines))
        on_line("stdout", "fine")
        return CommandResult(0, tail=["fine"])

    def start(self, argv, *, cwd, console=False):
        self.started.append(tuple(argv))
        self.started_with_console.append(console)
        return self.start_ok

    def capture(self, argv, *, cwd=None, timeout=30):
        argv = bare(argv)
        for prefix, output in self.captures.items():
            if tuple(argv[: len(prefix)]) == prefix:
                return CommandResult(0, stdout=output)
        return CommandResult(1)

    def ran(self, *prefix):
        return [c for c in self.commands if c[: len(prefix)] == prefix]


def open_draft(engine, **overrides):
    draft = {
        "ecosystem": "python",
        "project_name": "Mein Tool",
        "catalog_packages": ["pandas", "ipykernel"],
        "template_options": {"ci": True},
        "github": {"create": True, "visibility": "private", "description": "A tool"},
        "apps_to_open": ["finder"],
    }
    draft.update(overrides)
    source = "app" if draft.get("extra_packages") else "chat"
    return engine.store.open_draft(draft, source=source)["draft_id"]


def run(engine, kind, draft_id, root, request_id="g1", **fields):
    if kind == "generate":
        fields.setdefault("target_dir", str(root / "mein-tool"))
    return engine.handle(
        {"v": 1, "id": request_id, "type": kind, "draft_id": draft_id, **fields}
    )


def result_of(replies):
    assert replies[-1]["type"] == "result"
    return replies[-1]
