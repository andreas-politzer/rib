"""The files of the desktop part (Tauri), rendered for every framework."""

import json
import re
from pathlib import Path

import pytest

from rib.draft import validate_draft
from rib.render import (
    DEFAULT_TEMPLATE_DIR,
    copier_answers,
    derive_names,
    render_project,
)

TAURI_FILES = {
    "Cargo.toml",
    "build.rs",
    "tauri.conf.json",
    "capabilities/default.json",
    "src/main.rs",
    "src/lib.rs",
    "icons/32x32.png",
    "icons/128x128.png",
    "icons/128x128@2x.png",
    "icons/icon.png",
    "icons/icon.icns",
    "icons/icon.ico",
}


def render(tmp_path, name="Fenster", parts=("frontend", "desktop"), **options):
    draft = validate_draft(
        {
            "project_name": name,
            "ecosystems": list(parts),
            "template_options": options,
        }
    )
    root = tmp_path / "project"
    render_project(
        DEFAULT_TEMPLATE_DIR, root, copier_answers(draft, derive_names(name))
    )
    return root


def tauri_files(folder):
    base = folder / "src-tauri"
    return {p.relative_to(base).as_posix() for p in base.rglob("*") if p.is_file()}


@pytest.mark.parametrize("framework", ["react", "vue", "svelte"])
def test_every_framework_gets_the_same_tauri_files(tmp_path, framework):
    root = render(tmp_path, frontend_framework=framework)
    assert tauri_files(root) == TAURI_FILES


def test_with_python_the_tauri_files_sit_next_to_the_frontend(tmp_path):
    root = render(tmp_path, parts=("python", "frontend", "desktop"))
    assert tauri_files(root / "frontend") == TAURI_FILES
    assert not (root / "src-tauri").exists()


def test_without_the_desktop_part_nothing_of_it_is_left(tmp_path):
    root = render(tmp_path, parts=("frontend",), dockerfile=True)
    assert not (root / "src-tauri").exists()
    package = json.loads((root / "package.json").read_text())
    assert "tauri" not in package["scripts"]
    assert "@tauri-apps/cli" not in package["devDependencies"]
    assert "strictPort" not in (root / "vite.config.ts").read_text()
    assert "src-tauri" not in (root / "biome.json").read_text()
    assert "src-tauri" not in (root / ".dockerignore").read_text()
    assert "src-tauri" not in (root / ".gitignore").read_text()
    assert "tauri" not in (root / "README.md").read_text().lower()


@pytest.mark.parametrize("framework", ["react", "vue", "svelte"])
def test_the_frontend_files_are_adapted_for_tauri(tmp_path, framework):
    root = render(tmp_path, frontend_framework=framework, dockerfile=True)
    package = json.loads((root / "package.json").read_text())
    assert package["scripts"]["tauri"] == "tauri"
    assert package["devDependencies"]["@tauri-apps/cli"].startswith("^2")
    vite = (root / "vite.config.ts").read_text()
    assert "strictPort: true" in vite
    assert "port: 1420" in vite
    assert '"**/src-tauri/**"' in vite
    assert "clearScreen: false" in vite
    assert (
        "src-tauri"
        in json.loads((root / "biome.json").read_text())["files"]["includes"][-1]
    )
    assert "src-tauri" in (root / ".dockerignore").read_text().splitlines()


def test_the_biome_list_also_excludes_the_rust_folder_with_playwright(tmp_path):
    root = render(tmp_path, frontend_addons=["playwright"])
    includes = json.loads((root / "biome.json").read_text())["files"]["includes"]
    assert "!src-tauri" in includes
    assert "!test-results" in includes


def test_the_api_proxy_stays_next_to_the_port_settings(tmp_path):
    root = render(tmp_path, parts=("python", "frontend", "desktop"), addons=["api"])
    vite = (root / "frontend" / "vite.config.ts").read_text()
    assert "strictPort: true" in vite
    assert '"/api"' in vite


def test_the_dev_port_in_vite_and_in_the_tauri_config_agree(tmp_path):
    root = render(tmp_path)
    config = json.loads((root / "src-tauri/tauri.conf.json").read_text())
    port = re.search(r"port: (\d+)", (root / "vite.config.ts").read_text())
    assert config["build"]["devUrl"] == f"http://localhost:{port.group(1)}"
    assert config["build"]["frontendDist"] == "../dist"


def test_the_config_carries_the_name_and_the_identifier(tmp_path):
    root = render(
        tmp_path,
        name='Mit "Quote" Tool',
        desktop_identifier="org.meine-firma.tool",
    )
    config = json.loads((root / "src-tauri/tauri.conf.json").read_text())
    assert config["productName"] == 'Mit "Quote" Tool'
    assert config["app"]["windows"][0]["title"] == 'Mit "Quote" Tool'
    assert config["identifier"] == "org.meine-firma.tool"


def test_the_identifier_is_derived_when_none_is_given(tmp_path):
    root = render(tmp_path, name="Mein Tool")
    config = json.loads((root / "src-tauri/tauri.conf.json").read_text())
    assert config["identifier"] == "com.example.mein-tool"


def test_every_icon_of_the_config_exists_and_is_a_real_image(tmp_path):
    root = render(tmp_path)
    config = json.loads((root / "src-tauri/tauri.conf.json").read_text())
    magic = {".png": b"\x89PNG", ".ico": b"\x00\x00\x01\x00", ".icns": b"icns"}
    for icon in config["bundle"]["icon"]:
        path = root / "src-tauri" / icon
        assert path.read_bytes().startswith(magic[path.suffix]), icon


@pytest.mark.parametrize(
    ("name", "crate"),
    [("Mein Tool", "mein_tool"), ("Type", "app_type"), ("Build", "app_build")],
)
def test_the_rust_names_belong_together(tmp_path, name, crate):
    root = render(tmp_path, name=name)
    cargo = (root / "src-tauri/Cargo.toml").read_text()
    assert f'name = "{crate}"\n' in cargo
    assert f'name = "{crate}_lib"' in cargo
    assert f"{crate}_lib::run()" in (root / "src-tauri/src/main.rs").read_text()
    assert "pub fn run()" in (root / "src-tauri/src/lib.rs").read_text()


def test_the_rust_folder_and_its_output_stay_out_of_git(tmp_path):
    for parts in (("frontend", "desktop"), ("python", "frontend", "desktop")):
        ignore = (
            render(tmp_path / "_".join(parts), parts=parts) / ".gitignore"
        ).read_text()
        lines = ignore.splitlines()
        assert "**/src-tauri/target/" in lines
        assert "**/src-tauri/gen/" in lines


def test_the_readme_tells_about_the_first_start(tmp_path):
    readme = (render(tmp_path) / "README.md").read_text()
    assert "npm run tauri dev" in readme
    assert "CI does not check the Rust part" in readme
    assert "port 1420" in readme
    assert "devUrl" in readme
    with_api = render(
        tmp_path / "api", parts=("python", "frontend", "desktop"), addons=["api"]
    )
    assert "only the frontend" in (with_api / "README.md").read_text()


def test_the_agents_file_knows_the_desktop_commands(tmp_path):
    root = render(tmp_path, agents_md=True)
    assert "npm run tauri dev" in (root / "AGENTS.md").read_text()


def test_git_never_rewrites_the_icons_of_the_template():
    """`text eol=lf` for the template folders would turn the CR LF in a PNG header into LF
    when the file is committed; the probe on GitHub found this ("Invalid PNG signature")."""
    import subprocess

    root = Path(__file__).parent.parent
    icons = root / "src/rib/template_frontend/_desktop/project/src-tauri/icons"
    for icon in sorted(icons.iterdir()):
        relative = icon.relative_to(root).as_posix()
        result = subprocess.run(
            ["git", "check-attr", "text", "--", relative],
            cwd=root,
            capture_output=True,
            text=True,
            check=True,
        )
        assert result.stdout.strip().endswith("unset"), result.stdout
