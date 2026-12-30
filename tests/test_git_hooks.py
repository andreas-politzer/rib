"""Git hooks for projects without Python, and the frontend in the pre-commit file."""

import subprocess
import sys

import pytest

from rib.cheatsheet import commands
from rib.draft import validate_draft
from rib.names import derive_names
from rib.render import DEFAULT_TEMPLATE_DIR, copier_answers, render_project


def render(tmp_path, ecosystems, **options):
    draft = validate_draft(
        {
            "project_name": "Mein Tool",
            "ecosystems": ecosystems,
            "template_options": {"precommit": True, **options},
        }
    )
    target = tmp_path / "project"
    answers = copier_answers(draft, derive_names("Mein Tool"))
    render_project(DEFAULT_TEMPLATE_DIR, target, answers)
    return target


def script(root, name):
    return (root / ".githooks" / name).read_text(encoding="utf-8")


@pytest.mark.parametrize(
    ("backend", "on_commit", "on_push"),
    [
        ("node", ["npm run lint"], ["npm run typecheck", "npm test"]),
        ("rust", ["cargo fmt --check"], ["cargo clippy", "cargo test"]),
        ("go", ["gofmt -l", "go vet ./..."], ["go test ./..."]),
        ("java", ["gradlew spotlessCheck"], ["gradlew check"]),
        ("kotlin", ["gradlew spotlessCheck"], ["gradlew check"]),
    ],
)
def test_each_language_has_its_checks(tmp_path, backend, on_commit, on_push):
    root = render(tmp_path, [backend, "frontend"])
    before, push = script(root, "pre-commit"), script(root, "pre-push")
    for command in [*on_commit, "(cd frontend && npm run lint)"]:
        assert command in before
    for command in [*on_push, "(cd frontend && npx --no-install tsc -b && npm test)"]:
        assert command in push
    assert "gradlew check" not in before
    assert not (root / ".pre-commit-config.yaml").exists()
    if sys.platform != "win32":
        for name in ("pre-commit", "pre-push"):
            path = root / ".githooks" / name
            subprocess.run(["sh", "-n", str(path)], check=True)


def test_a_frontend_alone_is_checked_in_the_root(tmp_path):
    root = render(tmp_path, ["frontend"])
    assert script(root, "pre-commit").endswith("\nnpm run lint\n")
    assert script(root, "pre-push").endswith("\nnpx --no-install tsc -b\nnpm test\n")


def test_python_with_a_frontend_uses_pre_commit_for_both(tmp_path):
    root = render(tmp_path, ["python", "frontend"])
    config = (root / ".pre-commit-config.yaml").read_text(encoding="utf-8")
    assert "uv run ruff check" in config
    assert "npm --prefix frontend run lint" in config
    assert "npm --prefix frontend exec --no -- tsc -b frontend" in config
    assert not (root / ".githooks").exists()


def test_without_the_option_there_are_no_hooks(tmp_path):
    root = render(tmp_path, ["go"], precommit=False)
    assert not (root / ".githooks").exists()


@pytest.mark.parametrize(
    ("language", "expected"),
    [("go", "git config core.hooksPath .githooks"), ("python", "uv run pre-commit")],
)
def test_the_commands_name_how_to_turn_the_hooks_on(tmp_path, language, expected):
    found = commands(tmp_path, "Mein Tool", [language], [], ["precommit"])
    hook = next(item["command"] for item in found if item["id"] == "hooks")
    assert hook.startswith(expected)
