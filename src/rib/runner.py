"""The run of a project: the steps of docs/contract.md, sections 2.3 and 6.

`Runner.generate` and `Runner.resume` are the only code that changes anything on
disk or on GitHub. Each step is one method that runs fixed command lists; nothing
in a draft ever becomes a command. After every step the progress is saved, so a
failed run can continue where it stopped and never creates a second repository or
a second commit.
"""

from __future__ import annotations

import re
from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from .check import Environment, check_draft, check_target, display_path
from .errors import RibError
from .messages import text
from .names import Names, derive_names
from .render import (
    DEFAULT_TEMPLATE_DIR,
    TEMPLATE_LICENSES,
    copier_answers,
    create_project_dir,
)
from .store import COMPLETED, FAILED_RESUMABLE, OPEN, DraftStore
from .tools import CommandResult, Tools

Emit = Callable[[dict[str, Any]], None]

STEPS = (
    "validate",
    "create_project",
    "install_packages",
    "verify_project",
    "init_git",
    "create_github_repo",
    "push_initial_commit",
    "push_docker_image",
    "open_apps",
)
STEP_STATES = {
    "validate": "VALIDATED",
    "create_project": "LOCAL_CREATED",
    "install_packages": "PACKAGES_INSTALLED",
    "verify_project": "VERIFIED",
    "init_git": "GIT_COMMITTED",
    "create_github_repo": "GITHUB_CREATED",
    "push_initial_commit": "GIT_PUSHED",
    "push_docker_image": "IMAGE_PUSHED",
    "open_apps": None,
}
GITHUB_STEPS = frozenset({"create_github_repo", "push_initial_commit"})
ALWAYS_DEV = ("pytest", "ruff", "ty")
GITHUB_LICENSE_KEYS = {"Apache-2.0": "apache-2.0", "GPL-3.0": "gpl-3.0"}
OPEN_ORDER = ["docker", "finder", "editor", "warp"]
# The editor's own command line program. `open -a` wakes an editor that runs without
# windows and makes it open an extra Welcome window next to the project, the same
# way `code .` does not.
EDITOR_CLI = {
    "codium": ("VSCodium.app", "codium"),
    "code": ("Visual Studio Code.app", "code"),
    "cursor": ("Cursor.app", "cursor"),
}
EDITOR_APP_NAMES = {
    "codium": "VSCodium",
    "code": "Visual Studio Code",
    "cursor": "Cursor",
}
_BLOCKING_CODES = {
    "target.exists": "target_exists",
    "target.outside_root": "target_outside_root",
    "git.identity_missing": "git_identity_missing",
    "github.license_required": "license_required",
    "github.not_authenticated": "gh_not_authenticated",
    "docker_image.not_running": "docker_not_running",
}
_REPO_URL = re.compile(r"^https://github\.com/([^/\s]+)/([^/\s]+?)(?:\.git)?/?$")
_UV_VERSION = re.compile(r"uv (\d+)\.(\d+)\.(\d+)")


def uv_build_range(version_output: str) -> str | None:
    """`uv 0.13.9 (...)` becomes `>=0.13.9,<0.14.0`, the range `uv init` would write."""
    match = _UV_VERSION.search(version_output)
    if match is None:
        return None
    major, minor, patch = (int(part) for part in match.groups())
    if major != 0:
        return None
    return f">={major}.{minor}.{patch},<{major}.{minor + 1}.0"


def planned_steps(draft: Mapping[str, Any], default_apps: list[str]) -> list[str]:
    """The steps that really run for this draft (the others are `skipped`)."""
    github = draft["github"]
    apps = draft.get("apps_to_open")
    wanted = {
        "create_github_repo": bool(github["create"]),
        "push_initial_commit": bool(github["create"] and github["push"]),
        "push_docker_image": bool(draft["docker_push"]),
        "open_apps": bool(default_apps if apps is None else apps),
    }
    return [step for step in STEPS if wanted.get(step, True)]


def image_reference(repo_url: str, slug: str) -> str | None:
    """`https://github.com/Owner/Repo` becomes `ghcr.io/owner/repo:latest`."""
    match = _REPO_URL.match(repo_url)
    if match is None:
        return None
    owner, repo = match.groups()
    return f"ghcr.io/{owner.lower()}/{repo.lower() or slug}:latest"


class Runner:
    def __init__(
        self,
        *,
        store: DraftStore,
        tools: Tools,
        env: Environment,
        settings: Mapping[str, Any],
        emit: Emit,
        request_id: Any,
        template_dir: Path = DEFAULT_TEMPLATE_DIR,
    ) -> None:
        self.store = store
        self.tools = tools
        self.env = env
        self.settings = settings
        self._emit = emit
        self.request_id = request_id
        self.template_dir = template_dir
        self.warnings: list[str] = []

    # --- entry points ---------------------------------------------------------------

    def generate(self, draft_id: str, target_dir: str) -> dict[str, Any]:
        record = self.store.get(draft_id)
        if record["status"] != OPEN:
            raise RibError(
                "draft_locked",
                text("error.draft_locked"),
                {"status": record["status"]},
            )
        draft = record["draft"]
        plan = planned_steps(draft, list(self.settings["default_apps"]))
        self._announce(plan, done=[])
        self._progress("validate", "started")
        try:
            target = self._validate(draft, target_dir)
        except RibError:
            self._progress("validate", "failed")
            raise
        run_record = self.store.start_run(draft_id, str(target))
        run = run_record["run"]
        run["done"].append("validate")
        run["state"] = STEP_STATES["validate"]
        self.store.save_run(draft_id, run)
        self._progress("validate", "done")
        return self._execute(draft_id, draft, run, plan)

    def resume(self, draft_id: str) -> dict[str, Any]:
        record = self.store.resume_run(draft_id)
        draft, run = record["draft"], record["run"]
        plan = planned_steps(draft, list(self.settings["default_apps"]))
        self._announce(plan, done=list(run["done"]))
        return self._execute(draft_id, draft, run, plan)

    # --- the loop -------------------------------------------------------------------

    def _execute(
        self, draft_id: str, draft: dict[str, Any], run: dict[str, Any], plan: list[str]
    ) -> dict[str, Any]:
        target = Path(run["target_dir"])
        names = derive_names(draft["project_name"])
        for step in plan:
            if step in run["done"]:
                continue
            self._progress(step, "started")
            try:
                getattr(self, f"_step_{step}")(draft, names, target, run)
            except RibError as error:
                return self._failed(draft_id, step, run, error)
            except Exception as error:  # noqa: BLE001 - never leak details of the unexpected
                failure = RibError(
                    "step_failed",
                    text("error.step_failed"),
                    {"step": step, "reason": type(error).__name__},
                )
                return self._failed(draft_id, step, run, failure)
            run["done"].append(step)
            if STEP_STATES[step]:
                run["state"] = STEP_STATES[step]
            self.store.save_run(draft_id, run)
            self._progress(step, "done")
        run["state"] = "COMPLETED"
        self.store.end_run(draft_id, COMPLETED, run)
        return self._result(run, "COMPLETED", ok=True)

    def _failed(
        self, draft_id: str, step: str, run: dict[str, Any], error: RibError
    ) -> dict[str, Any]:
        run["failed_step"] = step
        self.store.end_run(draft_id, FAILED_RESUMABLE, run)
        self._progress(step, "failed")
        if step in GITHUB_STEPS:
            final = "github_pending"
        elif step == "push_docker_image":
            final = "image_push_pending"
        else:
            final = "failed"
        error_dict = error.to_dict()
        error_dict.pop("type", None)
        return self._result(run, final, ok=False, error=error_dict)

    def _result(
        self,
        run: dict[str, Any],
        final_state: str,
        *,
        ok: bool,
        error: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        result: dict[str, Any] = {
            "ok": ok,
            "final_state": final_state,
            "project_path": display_path(Path(run["target_dir"])),
            "repo_url": run["repo_url"],
            "image_ref": run["image_ref"],
            "failed_step": run["failed_step"],
            "can_resume": not ok,
            "warnings": list(self.warnings),
        }
        if error is not None:
            result["error"] = error
        return result

    # --- events ---------------------------------------------------------------------

    def _announce(self, plan: list[str], done: list[str]) -> None:
        def status(step: str) -> str:
            if step not in plan:
                return "skipped"
            return "done" if step in done else "pending"

        self._emit(
            {
                "v": 1,
                "id": self.request_id,
                "type": "progress",
                "steps": [{"step": step, "status": status(step)} for step in STEPS],
            }
        )

    def _progress(self, step: str, status: str) -> None:
        self._emit(
            {
                "v": 1,
                "id": self.request_id,
                "type": "progress",
                "step": step,
                "state": STEP_STATES[step],
                "status": status,
            }
        )

    def _line(self, step: str) -> Callable[[str, str], None]:
        def emit_line(stream: str, line: str) -> None:
            self._emit(
                {
                    "v": 1,
                    "id": self.request_id,
                    "type": "output",
                    "step": step,
                    "stream": stream,
                    "text": line,
                }
            )

        return emit_line

    def _note(self, step: str, line: str) -> None:
        self._line(step)("stdout", line)

    def _run(
        self,
        step: str,
        argv: list[str],
        cwd: Path,
        *,
        timeout: float = 600,
    ) -> CommandResult:
        self._note(step, "$ " + " ".join(argv))
        return self.tools.run(argv, cwd=cwd, on_line=self._line(step), timeout=timeout)

    def _must(
        self, step: str, argv: list[str], cwd: Path, *, timeout: float = 600
    ) -> CommandResult:
        result = self._run(step, argv, cwd, timeout=timeout)
        if not result.ok:
            raise _step_failed(step, result)
        return result

    # --- steps ----------------------------------------------------------------------

    def _validate(self, draft: dict[str, Any], target_dir: str) -> Path:
        report = check_draft(draft, target_dir, self.env)
        if not report["can_generate"]:
            blocking = next(
                item
                for item in report["items"]
                if item["id"] == report["blocking_item"]
            )
            code = _BLOCKING_CODES.get(blocking["key"], "invalid_draft")
            raise RibError(code, blocking["detail"], {"item": blocking["id"]})
        if not self.tools.capture(["uv", "--version"]).ok:
            raise RibError(
                "step_failed",
                text("error.step_failed"),
                {"step": "validate", "reason": "uv was not found"},
            )
        return check_target(target_dir, self.env.project_root).path

    def _step_create_project(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        uv_range = uv_build_range(self.tools.capture(["uv", "--version"]).stdout)
        holder = self.tools.capture(["git", "config", "user.name"]).stdout.strip()
        answers = copier_answers(
            draft,
            names,
            uv_build_range=uv_range,
            copyright_holder=holder,
            year=datetime.now(UTC).year,
        )
        self._note("create_project", "Rendering the project template")
        create_project_dir(self.template_dir, target, answers, draft["folders"])
        self._note("create_project", f"Created {display_path(target)}")
        license_key = draft["github"].get("license")
        if license_key in GITHUB_LICENSE_KEYS and license_key not in TEMPLATE_LICENSES:
            self._write_license(target, GITHUB_LICENSE_KEYS[license_key])

    def _write_license(self, target: Path, key: str) -> None:
        reply = self.tools.capture(["gh", "api", f"licenses/{key}", "--jq", ".body"])
        if reply.ok and reply.stdout.strip():
            (target / "LICENSE").write_text(reply.stdout, encoding="utf-8")
            self._note("create_project", "Wrote LICENSE")
        else:
            self.warnings.append(
                "The license text could not be fetched. Add a LICENSE file by hand."
            )

    def _step_install_packages(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        kinds = self.env.catalog
        chosen = draft["catalog_packages"]
        dev = list(
            dict.fromkeys([*ALWAYS_DEV, *(p for p in chosen if kinds[p] == "dev")])
        )
        runtime = [p for p in chosen if kinds[p] == "runtime"]
        runtime += draft["extra_packages"]
        self._must("install_packages", ["uv", "add", "--dev", *dev], target)
        if runtime:
            self._must("install_packages", ["uv", "add", *runtime], target)
        self._must("install_packages", ["uv", "sync"], target)

    def _step_verify_project(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        for argv in (
            ["uv", "run", "pytest", "-q"],
            ["uv", "run", "ruff", "check", "."],
            ["uv", "run", "ty", "check"],
        ):
            self._must("verify_project", argv, target)

    def _step_init_git(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        for argv in (
            ["git", "init", "-b", "main"],
            ["git", "add", "-A"],
            ["git", "commit", "-m", "Initial commit"],
        ):
            self._must("init_git", argv, target, timeout=120)

    def _step_create_github_repo(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        if not self.env.gh_authenticated():
            raise RibError("gh_not_authenticated", text("error.gh_not_authenticated"))
        github = draft["github"]
        argv = [
            "gh",
            "repo",
            "create",
            github["repo_name"],
            "--public" if github["visibility"] == "public" else "--private",
            "--source",
            ".",
            "--remote",
            "origin",
        ]
        if github["description"]:
            argv += ["--description", github["description"]]
        result = self._run("create_github_repo", argv, target, timeout=120)
        if not result.ok:
            if any("already exists" in line.lower() for line in result.tail):
                raise RibError(
                    "repo_name_taken",
                    text("error.repo_name_taken"),
                    {"step": "create_github_repo"},
                )
            raise _step_failed("create_github_repo", result)
        view = self.tools.capture(
            ["gh", "repo", "view", "--json", "url", "--jq", ".url"], cwd=target
        )
        url = view.stdout.strip()
        run["repo_url"] = url if _REPO_URL.match(url) else None

    def _step_push_initial_commit(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        self._must(
            "push_initial_commit",
            ["git", "push", "-u", "origin", "main"],
            target,
            timeout=300,
        )

    def _step_push_docker_image(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        reference = image_reference(run["repo_url"] or "", names.slug)
        if reference is None:
            raise RibError(
                "step_failed",
                text("error.step_failed"),
                {"step": "push_docker_image", "reason": "no repository address"},
            )
        step = "push_docker_image"
        self._must(
            step, ["docker", "build", "-t", names.slug, "."], target, timeout=1800
        )
        self._must(step, ["docker", "tag", names.slug, reference], target, timeout=60)
        self._must(step, ["docker", "push", reference], target, timeout=1800)
        run["image_ref"] = reference

    def _step_open_apps(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        apps = draft.get("apps_to_open")
        if apps is None:
            apps = list(self.settings["default_apps"])
        # Fixed order, whatever the draft lists: the terminal opens last, so it ends
        # up in front. Finder and the editor stay behind it, not the other way round.
        for app in sorted(apps, key=OPEN_ORDER.index):
            if not self.env.app_available(app):
                self.warnings.append(f"The app '{app}' was not found and stays closed.")
                continue
            if app == "warp":
                argv = ["open", "-a", "Warp", str(target)]
            elif app == "editor":
                program = editor_cli(self.settings["editor"])
                if program is not None:
                    argv = [str(program), str(target)]
                else:
                    name = EDITOR_APP_NAMES.get(self.settings["editor"], "VSCodium")
                    argv = ["open", "-a", name, str(target)]
            elif app == "finder":
                argv = ["open", str(target)]
            else:
                argv = ["open", "-a", "Docker"]
            if not self._run("open_apps", argv, target, timeout=30).ok:
                self.warnings.append(f"The app '{app}' could not be opened.")


def editor_cli(editor: str, app_dirs: list[Path] | None = None) -> Path | None:
    """The command line program of the editor, if its app is installed."""
    entry = EDITOR_CLI.get(editor)
    if entry is None:
        return None
    folders = app_dirs or [Path("/Applications"), Path.home() / "Applications"]
    for folder in folders:
        program = (
            folder / entry[0] / "Contents" / "Resources" / "app" / "bin" / entry[1]
        )
        if program.exists():
            return program
    return None


def _step_failed(step: str, result: CommandResult) -> RibError:
    return RibError(
        "step_failed",
        text("error.step_failed"),
        {"step": step, "exit_code": result.returncode, "output": result.tail},
    )
