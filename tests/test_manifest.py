"""The project manifest `.rib/manifest.json` (docs/contract.md, section 1.7)."""

import json

from helpers import open_draft, run

from rib import draft, manifest
from rib.render import (
    DEFAULT_TEMPLATE_DIR,
    copier_answers,
    derive_names,
    render_project,
)


def rendered(tmp_path, ecosystems=("python", "frontend"), **options):
    validated = draft.validate_draft(
        {
            "project_name": "Manifest Probe",
            "ecosystems": list(ecosystems),
            "template_options": {
                **({"frontend_framework": "vue"} if "frontend" in ecosystems else {}),
                **options,
            },
            "github": {"create": True, "description": "A short text"},
            "docker_hub_user": "someone",
        }
    )
    root = tmp_path / "out"
    render_project(
        DEFAULT_TEMPLATE_DIR,
        root,
        copier_answers(validated, derive_names("Manifest Probe")),
    )
    return root, validated


def test_the_digest_ignores_windows_line_endings(tmp_path):
    unix = tmp_path / "unix.txt"
    windows = tmp_path / "windows.txt"
    unix.write_bytes(b"one\ntwo\n")
    windows.write_bytes(b"one\r\ntwo\r\n")
    assert manifest.file_digest(unix) == manifest.file_digest(windows)
    unix.write_bytes(b"one\nthree\n")
    assert manifest.file_digest(unix) != manifest.file_digest(windows)


def test_the_manifest_lists_the_rendered_files_with_relative_paths(tmp_path):
    root, validated = rendered(tmp_path)
    (root / "node_modules").mkdir()
    (root / "node_modules" / "left.js").write_text("x", encoding="utf-8")
    data = manifest.build_manifest(
        root, validated, template_revision="abc", render={"year": "2026"}
    )
    files = data["files"]
    assert "pyproject.toml" in files
    assert "frontend/package.json" in files
    assert not any(name.startswith(("node_modules", ".rib", ".git/")) for name in files)
    assert all("\\" not in name and not name.startswith("/") for name in files)
    assert files["pyproject.toml"] == manifest.file_digest(root / "pyproject.toml")
    assert data["schema_version"] == 1 and data["template_revision"] == "abc"


def test_the_manifest_holds_the_project_but_nothing_of_one_machine(tmp_path):
    root, validated = rendered(tmp_path, dockerfile=True)
    data = manifest.build_manifest(
        root, validated, template_revision="abc", render={"year": "2026"}
    )
    options = data["options"]
    assert options["template_options"]["frontend_framework"] == "vue"
    assert options["template_options"]["dockerfile"] is True
    assert options["project_name"] == "Manifest Probe"
    manifest.write_manifest(root, data)
    text = (root / ".rib" / "manifest.json").read_text(encoding="utf-8")
    for forbidden in ("github", "docker_hub", "someone", str(tmp_path)):
        assert forbidden not in text
    assert "\r" not in text and text.endswith("}\n")


def test_the_manifest_keeps_the_description_and_the_license_but_no_name(tmp_path):
    root, validated = rendered(tmp_path, ecosystems=("python",))
    options = manifest.build_manifest(
        root, validated, template_revision="abc", render={}
    )["options"]
    assert options["description"] == "A short text"
    assert options["license"] is None
    licensed = {**validated, "github": {**validated["github"], "license": "mit"}}
    options = manifest.build_manifest(
        root, licensed, template_revision="abc", render={}
    )["options"]
    assert options["license"] == "mit"
    assert set(options) >= {"description", "license"}
    assert "holder" not in json.dumps(options)


def test_a_draft_without_github_gives_an_empty_description(tmp_path):
    root, validated = rendered(tmp_path, ecosystems=("python",))
    bare = {k: v for k, v in validated.items() if k != "github"}
    options = manifest.build_manifest(root, bare, template_revision="abc", render={})[
        "options"
    ]
    assert options["description"] == ""
    assert options["license"] is None


def test_refreshing_takes_over_changes_but_adds_no_files(tmp_path):
    root, validated = rendered(tmp_path, ecosystems=("python",))
    manifest.write_manifest(
        root,
        manifest.build_manifest(
            root, validated, template_revision="abc", render={"year": "2026"}
        ),
    )
    before = manifest.read_manifest(root)["files"]
    with (root / "pyproject.toml").open("a", encoding="utf-8") as handle:
        handle.write("\n# added by uv\n")
    (root / "uv.lock").write_text("lock", encoding="utf-8")
    assert manifest.refresh_digests(root) is True
    after = manifest.read_manifest(root)["files"]
    assert set(after) == set(before)
    assert after["pyproject.toml"] != before["pyproject.toml"]
    assert after["pyproject.toml"] == manifest.file_digest(root / "pyproject.toml")


def test_a_folder_without_a_manifest_is_not_a_rib_project(tmp_path):
    assert manifest.read_manifest(tmp_path) is None
    assert manifest.refresh_digests(tmp_path) is False
    (tmp_path / ".rib").mkdir()
    (tmp_path / ".rib" / "manifest.json").write_text("{broken", encoding="utf-8")
    assert manifest.read_manifest(tmp_path) is None


def test_a_real_run_writes_the_manifest_and_commits_it(engine, tools, root):
    draft_id = open_draft(engine)
    run(engine, "generate", draft_id, root)
    target = root / "mein-tool"
    data = json.loads((target / ".rib" / "manifest.json").read_text(encoding="utf-8"))
    assert data["options"]["project_name"]
    assert "pyproject.toml" in data["files"]
    assert ".rib/manifest.json" not in data["files"]
    assert data["files"]["pyproject.toml"] == manifest.file_digest(
        target / "pyproject.toml"
    )
