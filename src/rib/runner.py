"""The run of a project: the steps of docs/contract.md, sections 2.3 and 6.

`Runner.generate` and `Runner.resume` are the only code that changes anything on
disk or on GitHub. Each step is one method that runs fixed command lists; nothing
in a draft ever becomes a command. After every step the progress is saved, so a
failed run can continue where it stopped and never creates a second repository or
a second commit.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import tempfile
from collections.abc import Callable, Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from . import hooks, manifest, osenv
from .backends import (
    GO_POSTGRES,
    GO_SQLITE,
    JVM,
    PYTHON_POSTGRES,
    backend_of,
    expand_check,
)
from .catalog import catalog_entries
from .check import Environment, check_draft, check_target, display_path
from .draft import docker_targets, hub_user_name
from .errors import RibError
from .messages import text
from .names import Names, derive_names, hub_reference
from .packages import base_name, types_package
from .render import (
    BUNDLED_LICENSES,
    DEFAULT_TEMPLATE_DIR,
    FRONTEND_DIR,
    LICENSE_DIR,
    TEMPLATE_LICENSES,
    copier_answers,
    create_project_dir,
    frontend_dir_of,
    render_fingerprint,
)
from .store import COMPLETED, FAILED_RESUMABLE, OPEN, DraftStore
from .system import template_revision
from .tools import CommandResult, Tools, program
from .tools import which as find_program

Emit = Callable[[dict[str, Any]], None]

STEPS = (
    "validate",
    "create_project",
    "install_packages",
    "install_frontend",
    "verify_project",
    "verify_frontend",
    "verify_desktop",
    "init_git",
    "create_github_repo",
    "push_initial_commit",
    "build_docker_image",
    "push_docker_image",
    "open_apps",
)
STEP_STATES = {
    "validate": "VALIDATED",
    "create_project": "LOCAL_CREATED",
    "install_packages": "PACKAGES_INSTALLED",
    "install_frontend": "PACKAGES_INSTALLED",
    "verify_project": "VERIFIED",
    "verify_frontend": "VERIFIED",
    "verify_desktop": "VERIFIED",
    "init_git": "GIT_COMMITTED",
    "create_github_repo": "GITHUB_CREATED",
    "push_initial_commit": "GIT_PUSHED",
    "build_docker_image": "IMAGE_BUILT",
    "push_docker_image": "IMAGE_PUSHED",
    "open_apps": None,
}
GITHUB_STEPS = frozenset({"create_github_repo", "push_initial_commit"})
ALWAYS_DEV = ("pytest", "ruff", "ty")
OPEN_ORDER = ["docker", "finder", "editor", "warp"]
_BLOCKING_CODES = {
    "target.exists": "target_exists",
    "target.outside_root": "target_outside_root",
    "target.parent_is_file": "target_unusable",
    "target.name_too_long": "target_unusable",
    "git.identity_missing": "git_identity_missing",
    "github.license_required": "license_required",
    "github.not_authenticated": "gh_not_authenticated",
    "docker_image.not_running": "docker_not_running",
    "frontend.node_missing": "node_unavailable",
    "frontend.node_too_old": "node_unavailable",
    "frontend.npm_missing": "node_unavailable",
    "desktop.rust_missing": "desktop_unavailable",
    "desktop.rust_too_old": "desktop_unavailable",
    "desktop.xcode_missing": "desktop_unavailable",
    "desktop.system_missing": "desktop_unavailable",
}
CARGO_TIMEOUT = 2400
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
    ecosystems = draft.get("ecosystems") or ["python"]
    wanted = {
        "install_packages": backend_of(ecosystems) is not None,
        "verify_project": backend_of(ecosystems) is not None,
        "install_frontend": "frontend" in ecosystems,
        "verify_frontend": "frontend" in ecosystems,
        "verify_desktop": "desktop" in ecosystems,
        "create_github_repo": bool(github["create"]),
        "push_initial_commit": bool(github["create"] and github["push"]),
        "build_docker_image": bool(draft.get("docker_build") or draft["docker_push"]),
        "push_docker_image": bool(draft["docker_push"]),
        "open_apps": bool(default_apps if apps is None else apps),
    }
    return [step for step in STEPS if wanted.get(step, True)]


def image_reference(repo_url: str, slug: str, suffix: str = "") -> str | None:
    """`https://github.com/Owner/Repo` becomes `ghcr.io/owner/repo:latest`; the
    frontend image of a project with both parts adds `-frontend`."""
    match = _REPO_URL.match(repo_url)
    if match is None:
        return None
    owner, repo = match.groups()
    return f"ghcr.io/{owner.lower()}/{repo.lower() or slug}{suffix}:latest"


def docker_images(draft: Mapping[str, Any], names: Names) -> list[tuple[str, str, str]]:
    """The images of a project as (image name, build folder, name suffix). One image
    for one part; with both parts the backend image comes first, then `<slug>-frontend`
    built from `frontend/`."""
    ecosystems = draft.get("ecosystems") or ["python"]
    if backend_of(ecosystems) is not None and "frontend" in ecosystems:
        return [
            (names.slug, ".", ""),
            (f"{names.slug}-frontend", FRONTEND_DIR, "-frontend"),
        ]
    return [(names.slug, ".", "")]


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
        os_name: str | None = None,
        which: osenv.Which | None = None,
    ) -> None:
        self.os_name = os_name or getattr(env, "os_name", None) or osenv.detect()
        self._which = which or find_program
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
        continuation = self.store.get_continuation(draft_id)
        # The folder of a failed package install is used again, without being rendered
        # again, only if it is that folder and the files would be the same.
        reuse = (
            continuation is not None
            and check_target(target_dir, self.env.project_root).path
            == check_target(continuation["target_dir"], self.env.project_root).path
            and continuation["fingerprint"] == render_fingerprint(draft)
        )
        self._announce(plan, done=["validate", "create_project"] if reuse else [])
        self._progress("validate", "started")
        try:
            target = self._validate(draft, target_dir, continuation)
        except RibError:
            self._progress("validate", "failed")
            raise
        run_record = self.store.start_run(draft_id, str(target))
        run = run_record["run"]
        run["done"].append("validate")
        if reuse:
            run["done"].append("create_project")
        run["state"] = STEP_STATES["create_project" if reuse else "validate"]
        self.store.save_run(draft_id, run)
        self._progress("validate", "done")
        return self._execute(draft_id, draft, run, plan)

    def resume(
        self,
        draft_id: str,
        *,
        docker_hub_user: str | None = None,
        docker_push: list[str] | None = None,
    ) -> dict[str, Any]:
        """Continue after the last finished step. After a stopped Docker push the Docker
        Hub name and the targets may be corrected on the way (a typo is the usual cause)."""
        if docker_hub_user is not None or docker_push is not None:
            self.store.correct_image_push(
                draft_id,
                targets=None if docker_push is None else docker_targets(docker_push),
                hub_user=None
                if docker_hub_user is None
                else hub_user_name(docker_hub_user),
            )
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
            "image_refs": list(run.get("image_refs", [])),
            "local_image": run.get("local_image"),
            "local_images": list(run.get("local_images", [])),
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

    def _validate(
        self,
        draft: dict[str, Any],
        target_dir: str,
        continuation: dict[str, str] | None = None,
    ) -> Path:
        report = check_draft(draft, target_dir, self.env, continuation)
        if not report["can_generate"]:
            blocking = next(
                item
                for item in report["items"]
                if item["id"] == report["blocking_item"]
            )
            code = _BLOCKING_CODES.get(blocking["key"], "invalid_draft")
            raise RibError(code, blocking["detail"], {"item": blocking["id"]})
        if (
            "python" in draft["ecosystems"]
            and not self.tools.capture(["uv", "--version"]).ok
        ):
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
        if license_key in BUNDLED_LICENSES:
            self._write_license(target, license_key)
        elif license_key in TEMPLATE_LICENSES and not holder:
            self.warnings.append(
                "Git knows no user name, so the copyright line in LICENSE has no "
                "holder. Add your name by hand."
            )
        manifest.write_manifest(
            target,
            manifest.build_manifest(
                target,
                draft,
                template_revision=template_revision(self.template_dir),
                render={"year": answers.get("year"), "uv_build_range": uv_range},
            ),
        )
        self._note("create_project", "Wrote .rib/manifest.json")

    def _write_license(self, target: Path, license_id: str) -> None:
        text_of_license = (LICENSE_DIR / f"{license_id}.txt").read_text("utf-8")
        with (target / "LICENSE").open("w", encoding="utf-8", newline="\n") as handle:
            handle.write(text_of_license)
        self._note("create_project", "Wrote LICENSE")

    def _step_install_packages(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        if "node" in draft["ecosystems"]:
            self._must(
                "install_packages", [program("npm"), "install"], target, timeout=900
            )
            self._add_npm_packages(
                draft["catalog_packages"], draft["extra_packages"], target
            )
            return
        if "rust" in draft["ecosystems"]:
            cargo = program("cargo")
            for entry in catalog_entries(draft["catalog_packages"]):
                argv = [cargo, "add", entry["package"]]
                if entry.get("features"):
                    argv += ["--features", ",".join(entry["features"])]
                self._must("install_packages", argv, target, timeout=900)
            if draft["extra_packages"]:
                self._must(
                    "install_packages",
                    [cargo, "add", *draft["extra_packages"]],
                    target,
                    timeout=900,
                )
            self._must(
                "install_packages", [program("cargo"), "fetch"], target, timeout=900
            )
            return
        if "go" in draft["ecosystems"]:
            self._install_go_packages(draft, target)
            return
        if any(name in draft["ecosystems"] for name in JVM):
            # Gradle fetches itself and the libraries on the first build.
            self._add_maven_packages(draft, target)
            gradle = ["gradlew", "classes", "testClasses", "--console=plain"]
            argv = expand_check(gradle, target)
            self._must("install_packages", argv, target, timeout=900)
            return
        kinds = self.env.catalog
        chosen = draft["catalog_packages"]
        always = (
            (*ALWAYS_DEV, "pre-commit")
            if draft["template_options"].get("precommit")
            else ALWAYS_DEV
        )
        dev = list(dict.fromkeys([*always, *(p for p in chosen if kinds[p] == "dev")]))
        runtime = [p for p in chosen if kinds[p] == "runtime"]
        runtime += draft["extra_packages"]
        if draft["template_options"].get("postgres"):
            runtime.append(PYTHON_POSTGRES)
        self._must("install_packages", ["uv", "add", "--dev", *dev], target)
        if runtime:
            self._must("install_packages", ["uv", "add", *runtime], target)
        self._must("install_packages", ["uv", "sync"], target)

    def _add_maven_packages(self, draft: dict[str, Any], target: Path) -> None:
        """Writes the chosen packages into `build.gradle.kts`; the build that follows
        fetches them."""
        entries = catalog_entries(draft["catalog_packages"])
        lines = [(e["package"], e["kind"]) for e in entries]
        for requirement in draft["extra_packages"]:
            pinned = self.env.pinned_maven(requirement)
            if pinned is None:
                raise RibError(
                    "step_failed",
                    f"The newest version of {requirement} could not be looked up. "
                    "Check the connection, or give a version: group:artifact:version.",
                    {"step": "install_packages"},
                )
            lines.append((pinned, "runtime"))
        if not lines:
            return
        added = "".join(
            f"    {'testImplementation' if kind == 'dev' else 'implementation'}"
            f'("{coordinate}")\n'
            for coordinate, kind in lines
        )
        build = target / "build.gradle.kts"
        text_before = build.read_text(encoding="utf-8")
        start = text_before.index("dependencies {")
        end = text_before.index("\n}", start) + 1
        build.write_text(
            text_before[:end] + added + text_before[end:], encoding="utf-8"
        )
        self._note("install_packages", "Added the packages to build.gradle.kts")

    def _add_npm_packages(
        self,
        ids: list[str],
        extras: list[str],
        target: Path,
        step: str = "install_packages",
    ) -> None:
        npm = program("npm")
        entries = catalog_entries(ids)
        runtime = [e["package"] for e in entries if e["kind"] == "runtime"]
        runtime += extras
        dev = [e["package"] for e in entries if e["kind"] == "dev"]
        for names, flags in ((runtime, []), (dev, ["--save-dev"])):
            if names:
                argv = [npm, "install", *flags, *names]
                self._must(step, argv, target, timeout=900)
        types = []
        for requirement in extras:
            name = base_name("node", requirement)
            wanted = types_package(name)
            if name.startswith("@types/") or _ships_types(target, name):
                continue
            found = self.tools.capture([npm, "view", wanted, "name"], cwd=target)
            if found.ok and found.stdout.strip() == wanted:
                types.append(wanted)
        if types:
            argv = [npm, "install", "--save-dev", *types]
            self._must(step, argv, target, timeout=900)

    def _install_go_packages(self, draft: dict[str, Any], target: Path) -> None:
        go = program("go")
        step = "install_packages"
        options = draft["template_options"]
        drivers = [
            driver
            for name, driver in (("postgres", GO_POSTGRES), ("sqlite", GO_SQLITE))
            if options.get(name)
        ]
        if drivers:
            for driver in drivers:
                self._must(step, [go, "get", driver], target, timeout=900)
            # Tidy lists the drivers as direct dependencies. It runs before the chosen
            # packages are added: nothing imports those yet, so tidy would remove them.
            self._must(step, [go, "mod", "tidy"], target, timeout=900)
        chosen = [e["package"] for e in catalog_entries(draft["catalog_packages"])]
        chosen += draft["extra_packages"]
        if chosen:
            self._must(step, [go, "get", *chosen], target, timeout=900)
        if chosen or not drivers:
            self._must(step, [go, "mod", "download"], target, timeout=900)

    def _step_verify_project(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        backend = backend_of(draft["ecosystems"])
        assert backend is not None  # the step is only planned with a backend
        for _name, command in backend.checks:
            name = command[0]
            argv = [program(name) if name != "uv" else name, *command[1:]]
            argv = expand_check(argv, target)
            self._must("verify_project", argv, target, timeout=CARGO_TIMEOUT)

    def _frontend_folder(self, draft: dict[str, Any], target: Path) -> Path:
        return target / frontend_dir_of(draft["ecosystems"])

    def _step_install_frontend(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        folder = self._frontend_folder(draft, target)
        self._must("install_frontend", [program("npm"), "install"], folder, timeout=900)
        self._add_npm_packages(
            draft["frontend_catalog_packages"],
            draft["frontend_extra_packages"],
            folder,
            step="install_frontend",
        )

    def _step_verify_frontend(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        folder = self._frontend_folder(draft, target)
        npm = program("npm")
        for argv in (
            [npm, "run", "lint"],
            [npm, "test"],
            [npm, "run", "build"],
        ):
            self._must("verify_frontend", argv, folder, timeout=900)

    def _step_verify_desktop(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        """`cargo check` of the Tauri part. It writes `Cargo.lock` into the project and
        its build files into a temporary folder that Rib removes again, so the project
        stays small (the first `npm run tauri dev` then compiles once more)."""
        folder = self._frontend_folder(draft, target) / "src-tauri"
        scratch = Path(tempfile.mkdtemp(prefix="rib-cargo-"))
        try:
            self._must(
                "verify_desktop",
                [program("cargo"), "check", "--target-dir", str(scratch)],
                folder,
                timeout=CARGO_TIMEOUT,
            )
        finally:
            shutil.rmtree(scratch, ignore_errors=True)

    def _step_init_git(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        manifest.refresh_digests(target, keep=_files_with_chosen_packages(draft))
        hooks.make_executable(target)
        commands = [["git", "init", "-b", "main"], ["git", "add", "-A"]]
        if scripts := hooks.present(target):
            # Git on Windows does not see the executable bit of the file system.
            commands.append(["git", "update-index", "--chmod=+x", *scripts])
        commands.append(["git", "commit", "-m", "Initial commit"])
        for argv in commands:
            self._must("init_git", argv, target, timeout=120)
        if not draft["template_options"].get("precommit"):
            return
        if "python" not in draft["ecosystems"]:
            self._turn_on_git_hooks(target)
        else:
            installed = self._run(
                "init_git", list(hooks.PYTHON_ENABLE), target, timeout=120
            )
            if installed.ok:
                self._note("init_git", "Installed the pre-commit hooks")
            else:
                self.warnings.append(
                    "The pre-commit hooks could not be installed. Run "
                    f"`{hooks.PYTHON_ENABLE_COMMAND}` in the project folder."
                )

    def _turn_on_git_hooks(self, target: Path) -> None:
        if hooks.other_hooks(self.tools, target):
            self.warnings.append(
                "Git on this computer already runs hooks of its own, so the hooks in "
                f"`{hooks.FOLDER}` were not turned on. `{hooks.ENABLE_COMMAND}` in the "
                "project folder replaces yours for this project."
            )
            return
        enabled = self._run("init_git", list(hooks.ENABLE), target, timeout=60)
        if enabled.ok:
            self._note("init_git", "Turned on the Git hooks")
        else:
            self.warnings.append(
                "The Git hooks could not be turned on. Run "
                f"`{hooks.ENABLE_COMMAND}` in the project folder."
            )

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

    def _step_build_docker_image(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        images = docker_images(draft, names)
        for image, folder, _suffix in images:
            self._must(
                "build_docker_image",
                ["docker", "build", "-t", image, folder],
                target,
                timeout=1800,
            )
        run["local_images"] = [f"{image}:latest" for image, _folder, _s in images]
        run["local_image"] = run["local_images"][0]

    def _step_push_docker_image(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        step = "push_docker_image"
        references: list[str] = []
        sources: list[str] = []
        for image, _folder, suffix in docker_images(draft, names):
            for registry in draft["docker_push"]:
                if registry == "ghcr":
                    reference = image_reference(
                        run["repo_url"] or "", names.slug, suffix
                    )
                    if reference is None:
                        raise RibError(
                            "step_failed",
                            text("error.step_failed"),
                            {"step": step, "reason": "no repository address"},
                        )
                else:
                    reference = hub_reference(draft["docker_hub_user"], image)
                references.append(reference)
                sources.append(image)
        for source, reference in zip(sources, references, strict=True):
            self._must(step, ["docker", "tag", source, reference], target, timeout=60)
            pushed = self._run(
                step, ["docker", "push", reference], target, timeout=1800
            )
            if not pushed.ok:
                failure = _step_failed(step, pushed)
                if _is_auth_failure(pushed.tail):
                    raise RibError(
                        "docker_push_denied",
                        text("error.docker_push_denied"),
                        failure.details,
                    )
                raise failure
        run["image_refs"] = references
        run["image_ref"] = references[0]

    def _step_open_apps(
        self, draft: dict[str, Any], names: Names, target: Path, run: dict[str, Any]
    ) -> None:
        apps = draft.get("apps_to_open")
        if apps is None:
            apps = list(self.settings["default_apps"])
        # Fixed order, whatever the draft lists: the terminal opens last, so it ends
        # up in front. Finder and the editor stay behind it, not the other way round.
        for app in sorted(apps, key=OPEN_ORDER.index):
            if not osenv.has_desktop_app(self.os_name, app):
                continue  # Docker on Linux runs without a desktop app
            if not self.env.app_available(app):
                self.warnings.append(f"The app '{app}' was not found and stays closed.")
                continue
            plan = osenv.launch_plan(
                self.os_name, app, self.env.resolve(app), target, self._which
            )
            if plan is None:
                self.warnings.append(f"The app '{app}' could not be opened.")
            elif plan.detached:
                if not self.tools.start(plan.argv, cwd=target, console=plan.console):
                    self.warnings.append(f"The app '{app}' could not be opened.")
            elif not self._run("open_apps", plan.argv, target, timeout=30).ok:
                self.warnings.append(f"The app '{app}' could not be opened.")


_AUTH_WORDS = (
    "denied",
    "unauthorized",
    "insufficient_scope",
    "authentication required",
)


def _is_auth_failure(output: list[str]) -> bool:
    """Did the registry refuse the upload because of the sign-in or the account name?"""
    return any(word in line.lower() for line in output for word in _AUTH_WORDS)


def _step_failed(step: str, result: CommandResult) -> RibError:
    return RibError(
        "step_failed",
        text("error.step_failed"),
        {"step": step, "exit_code": result.returncode, "output": result.tail},
    )


def _files_with_chosen_packages(draft: dict[str, Any]) -> set[str]:
    """The template files that the chosen packages were added to (contract 1.11, 1.12).
    `go.mod` needs no entry: an update never replaces it."""
    found: set[str] = set()
    if draft["catalog_packages"] or draft["extra_packages"]:
        if "node" in draft["ecosystems"]:
            found.add("package.json")
        elif "rust" in draft["ecosystems"]:
            found.add("Cargo.toml")
        elif any(name in draft["ecosystems"] for name in JVM):
            found.add("build.gradle.kts")
    if draft["frontend_catalog_packages"] or draft["frontend_extra_packages"]:
        folder = frontend_dir_of(draft["ecosystems"])
        found.add(f"{folder}/package.json".lstrip("/"))
    return found


def _ships_types(root: Path, name: str) -> bool:
    """Does the installed npm package bring its own type declarations?"""
    folder = root / "node_modules" / name
    try:
        data = json.loads((folder / "package.json").read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return True  # unknown: add nothing
    if data.get("types") or data.get("typings") or "index.d.ts" in os.listdir(folder):
        return True
    return ".d." in json.dumps(data.get("exports", "")) or '"types"' in json.dumps(
        data.get("exports", "")
    )
