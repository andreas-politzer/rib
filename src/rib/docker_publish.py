"""Build and push the Docker images of a listed project to Docker Hub
(docs/contract.md, section 5.15).

Rib only proposes. The preview writes nothing; the action builds the images of the
project as they are on disk, tags them and pushes them to Docker Hub, all after one
confirmation. Rib never handles Docker credentials: the push uses the user's own
`docker login`, and Rib reads only server and user names (never secrets) to suggest
the Docker Hub name.
"""

from __future__ import annotations

import json
import re
from collections.abc import Mapping
from pathlib import Path
from typing import Any

from .check import Environment
from .draft import hub_user_name
from .errors import RibError
from .messages import text
from .names import Names, derive_slug, hub_reference
from .publish import Emit, _blocked, _invalid, _step_failed, _Stream
from .runner import _is_auth_failure, docker_images
from .tools import Tools

DOCKER_STEPS = ("check_state", "build_docker_image", "push_docker_image")

MAX_PUSH_LINES = 2000
_LAYER_LINE = re.compile(r"^(?P<layer>[0-9a-f]{6,}): (?P<status>.+)$")


_HUB_REFERENCE = re.compile(
    r"^(?P<user>[a-z0-9][a-z0-9_.-]*)/(?P<image>[a-z0-9][a-z0-9_.-]*)(?::[A-Za-z0-9_.-]+)?$"
)


def hub_page_urls(references: Any) -> list[str]:
    """Public Docker Hub pages for the references a push made. Only plain
    `user/image[:tag]` references count; `ghcr.io/...` and anything else is skipped."""
    if not isinstance(references, list):
        return []
    urls: list[str] = []
    for reference in references:
        match = _HUB_REFERENCE.match(reference) if isinstance(reference, str) else None
        if match is None:
            continue
        url = f"https://hub.docker.com/r/{match['user']}/{match['image']}"
        if url not in urls:
            urls.append(url)
    return urls


def push_unchanged(lines: list[str]) -> bool:
    """True if `docker push` found every layer already on the registry.

    Docker prints one status per layer and ends with the last one. The registry has the
    exact state already if each layer ends as "Layer already exists". Anything else
    (pushed, mounted from another repository) or no layer line at all is not claimed.
    """
    last: dict[str, str] = {}
    for line in lines:
        found = _LAYER_LINE.match(line.strip())
        if found:
            last[found["layer"]] = found["status"].strip()
    return bool(last) and all(
        status == "Layer already exists" for status in last.values()
    )


INSPECT_TIMEOUT = 60
# The settings that make a container behave differently. Layers alone miss a changed
# command or environment, because those create no layer.
_CONFIG_KEYS = (
    "User",
    "Env",
    "Cmd",
    "Entrypoint",
    "WorkingDir",
    "ExposedPorts",
    "Volumes",
    "Labels",
    "Healthcheck",
    "StopSignal",
)


def _content(
    layers: Any, config: Any, architecture: Any, system: Any
) -> tuple[Any, Any, Any, Any] | None:
    """Layers, settings and platform of an image in one comparable form, or None."""
    if not isinstance(layers, list) or not isinstance(config, Mapping):
        return None
    if not isinstance(architecture, str) or not isinstance(system, str):
        return None
    settings = {key: config.get(key) or None for key in _CONFIG_KEYS}
    return layers, settings, architecture, system


def registry_is_current(tools: Tools, folder: Path, image: str, reference: str) -> bool:
    """True if Docker Hub already holds this image's exact content.

    Not the image digest: that changes with every build, even if nothing in the project
    changed. The layers (their content hashes), the container settings and the platform stay the same
    for the same files, so those are compared with what Docker Hub has under the
    reference. Any doubt (a command fails, another format, no such image there) means
    False, and the push simply runs as before.
    """
    local = tools.capture(
        [
            "docker",
            "image",
            "inspect",
            "--format",
            (
                '{"layers": {{json .RootFS.Layers}}, "config": {{json .Config}}, '
                '"architecture": {{json .Architecture}}, "os": {{json .Os}}}'
            ),
            image,
        ],
        cwd=folder,
        timeout=INSPECT_TIMEOUT,
    )
    remote = tools.capture(
        [
            "docker",
            "buildx",
            "imagetools",
            "inspect",
            reference,
            "--format",
            "{{json .Image}}",
        ],
        cwd=folder,
        timeout=INSPECT_TIMEOUT,
    )
    if not (local.ok and remote.ok):
        return False
    try:
        mine = json.loads(local.stdout)
        theirs = json.loads(remote.stdout)
    except ValueError:
        return False
    if not isinstance(mine, Mapping) or not isinstance(theirs, Mapping):
        return False
    rootfs = theirs.get("rootfs")
    theirs_layers = rootfs.get("diff_ids") if isinstance(rootfs, Mapping) else None
    own = _content(
        mine.get("layers"), mine.get("config"), mine.get("architecture"), mine.get("os")
    )
    other = _content(
        theirs_layers,
        theirs.get("config"),
        theirs.get("architecture"),
        theirs.get("os"),
    )
    return own is not None and own == other and bool(own[0])


BUILD_TIMEOUT = 1800
TAG_TIMEOUT = 60
PUSH_TIMEOUT = 1800


def _plan(manifest: Mapping[str, Any]) -> tuple[list[tuple[str, str, str]], str | None]:
    """The images of the project as (image, build folder, suffix), or the reason why
    they cannot be named."""
    options = manifest.get("options") or {}
    try:
        slug = derive_slug(options.get("project_name", ""))
    except RibError:
        return [], "invalid_name"
    ecosystems = options.get("ecosystems") or ["python"]
    names = Names(slug=slug, folder=slug, package=slug.replace("-", "_"), repo=slug)
    return docker_images({"ecosystems": ecosystems}, names), None


def _dockerfile_path(folder: Path, build_folder: str) -> str:
    return "Dockerfile" if build_folder == "." else f"{build_folder}/Dockerfile"


def _has_dockerfile(folder: Path, build_folder: str) -> bool:
    """A real file, in a real folder of the project: a link is never followed."""
    context = folder if build_folder == "." else folder / build_folder
    dockerfile = context / "Dockerfile"
    if context.is_symlink() or dockerfile.is_symlink():
        return False
    return dockerfile.is_file()


def docker_preview(
    folder: Path, manifest: Mapping[str, Any], env: Environment
) -> dict[str, Any]:
    """The answer to `project_docker_preview`. Nothing is written or started."""
    images, problem = _plan(manifest)
    result: dict[str, Any] = {
        "images": [],
        "missing": [],
        "docker_running": None,
        "hub_signed_in": None,
        "hub_user": None,
        "blocked": None,
    }
    if problem is not None:
        result["blocked"] = problem
        return result
    for image, build_folder, _suffix in images:
        present = _has_dockerfile(folder, build_folder)
        result["images"].append(
            {
                "image": image,
                "folder": build_folder,
                "dockerfile": _dockerfile_path(folder, build_folder),
                "dockerfile_found": present,
            }
        )
        if not present:
            result["missing"].append(_dockerfile_path(folder, build_folder))
    running = env.docker_running()
    result["docker_running"] = running
    logins = env.docker_logins()
    if logins is not None:
        result["hub_signed_in"] = "hub" in logins
        result["hub_user"] = logins.get("hub") or None
    if result["missing"]:
        result["blocked"] = "no_dockerfile"
    elif not running:
        result["blocked"] = "docker_not_running"
    return result


def push_docker_project(
    tools: Tools,
    folder: Path,
    manifest: Mapping[str, Any],
    env: Environment,
    hub_user: Any,
    *,
    emit: Emit,
    request_id: Any,
) -> dict[str, Any]:
    """The answer to `push_docker_project`: build, tag and push every image of the
    project to Docker Hub. The images are built from the folder as it is on disk."""
    if not isinstance(hub_user, str):
        raise _invalid("must be text", "docker_hub_user")
    try:
        user = hub_user_name(hub_user)
    except RibError as error:
        raise _invalid("not a Docker Hub name", "docker_hub_user") from error
    if not user:
        raise _invalid("is required", "docker_hub_user")

    stream = _Stream(emit, request_id, None)
    stream.steps(DOCKER_STEPS)
    stream.progress(step="check_state", status="started")
    preview = docker_preview(folder, manifest, env)
    if preview["blocked"] is not None:
        stream.progress(step="check_state", status="failed")
        if preview["blocked"] == "docker_not_running":
            raise RibError("docker_not_running", text("error.docker_not_running"))
        raise _blocked(preview["blocked"], missing=preview["missing"])
    stream.progress(step="check_state", status="done")

    images, _problem = _plan(manifest)
    step = "build_docker_image"
    stream.progress(step=step, status="started")
    for image, build_folder, _suffix in images:
        argv = ["docker", "build", "-t", image, build_folder]
        stream.line(step)("stdout", "$ " + " ".join(argv))
        built = tools.run(
            argv, cwd=folder, on_line=stream.line(step), timeout=BUILD_TIMEOUT
        )
        if not built.ok:
            stream.progress(step=step, status="failed")
            raise _step_failed(step, built)
    stream.progress(step=step, status="done")

    step = "push_docker_image"
    stream.progress(step=step, status="started")
    references: list[str] = []
    unchanged: list[bool] = []
    for image, _build_folder, _suffix in images:
        reference = hub_reference(user, image)
        if registry_is_current(tools, folder, image, reference):
            stream.line(step)(
                "stdout", f"# {reference} is already on Docker Hub, nothing to push"
            )
            references.append(reference)
            unchanged.append(True)
            continue
        tag = ["docker", "tag", image, reference]
        stream.line(step)("stdout", "$ " + " ".join(tag))
        tagged = tools.run(
            tag, cwd=folder, on_line=stream.line(step), timeout=TAG_TIMEOUT
        )
        if not tagged.ok:
            stream.progress(step=step, status="failed")
            raise _step_failed(step, tagged)
        push = ["docker", "push", reference]
        send = stream.line(step)
        send("stdout", "$ " + " ".join(push))
        push_lines: list[str] = []

        def collect(kind: str, content: str, _send=send, _lines=push_lines) -> None:
            if len(_lines) < MAX_PUSH_LINES:
                _lines.append(content)
            _send(kind, content)

        pushed = tools.run(push, cwd=folder, on_line=collect, timeout=PUSH_TIMEOUT)
        if not pushed.ok:
            stream.progress(step=step, status="failed")
            failure = _step_failed(step, pushed)
            if _is_auth_failure(pushed.tail):
                raise RibError(
                    "docker_push_denied",
                    text("error.docker_push_denied"),
                    failure.details,
                )
            raise failure
        references.append(reference)
        unchanged.append(push_unchanged(push_lines))
    stream.progress(step=step, status="done")
    return {
        "image_refs": references,
        "hub_user": user,
        "unchanged": bool(unchanged) and all(unchanged),
    }
