"""The Svelte framework of the frontend part (docs/contract.md, section 1.5)."""

import json

import pytest

from rib import catalog, draft
from rib.errors import RibError
from rib.render import (
    DEFAULT_TEMPLATE_DIR,
    copier_answers,
    derive_names,
    render_project,
)


def svelte_draft(addons=None, **options):
    template_options = {"frontend_framework": "svelte", **options}
    if addons is not None:
        template_options["frontend_addons"] = addons
    return {
        "project_name": "Svelte Probe",
        "ecosystems": ["frontend"],
        "template_options": template_options,
    }


def render(tmp_path, addons, **options):
    validated = draft.validate_draft(svelte_draft(addons, **options))
    answers = copier_answers(validated, derive_names("Svelte Probe"))
    root = tmp_path / "out"
    render_project(DEFAULT_TEMPLATE_DIR, root, answers)
    return root


def read(root, name):
    return (root / name).read_text(encoding="utf-8")


def test_svelte_is_a_valid_framework_with_a_node_minimum():
    result = draft.validate_draft(svelte_draft())
    assert result["template_options"]["frontend_framework"] == "svelte"
    assert catalog.node_min("svelte") == "22.22.2"


def test_svelte_has_no_router_add_on():
    assert draft.validate_draft(svelte_draft(["tailwind"]))
    for addon in ("react_router", "vue_router"):
        with pytest.raises(RibError):
            draft.validate_draft(svelte_draft([addon]))


def test_plain_svelte_renders_the_example_and_its_checks_files(tmp_path):
    root = render(tmp_path, [])
    package = json.loads(read(root, "package.json"))
    assert set(package["dependencies"]) == {"svelte"}
    assert package["scripts"]["build"].startswith("svelte-check")
    assert package["devDependencies"]["typescript"].startswith("~6")
    assert "svelteTesting()" in read(root, "vite.config.ts")
    assert "onclick" in read(root, "src/App.svelte")
    assert (root / "src" / "App.test.ts").is_file()
    assert '"experimentalFullSupportEnabled": true' in read(root, "biome.json")
    assert "tailwind" not in read(root, "src/app.css")


def test_tailwind_works_with_svelte(tmp_path):
    root = render(tmp_path, ["tailwind"])
    package = json.loads(read(root, "package.json"))
    assert {"tailwindcss", "@tailwindcss/vite"} <= set(package["devDependencies"])
    assert "tailwindcss()" in read(root, "vite.config.ts")
    assert read(root, "src/app.css") == '@import "tailwindcss";\n'
    assert 'class="p-8"' in read(root, "src/App.svelte")


def test_the_agents_file_names_the_svelte_test_files(tmp_path):
    root = render(tmp_path, [], agents_md=True)
    text = read(root, "AGENTS.md")
    assert "*.test.ts" in text
    assert "React" not in text
