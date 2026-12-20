"""The Vue framework of the frontend part (docs/contract.md, section 1.5)."""

import json

import pytest

from rib import catalog, draft
from rib.errors import RibError
from rib.render import (
    DEFAULT_TEMPLATE_DIR,
    copier_answers,
    derive_names,
    frontend_template_dir,
    render_project,
)


def vue_draft(addons=None, ecosystems=("frontend",)):
    options = {"frontend_framework": "vue"}
    if addons is not None:
        options["frontend_addons"] = addons
    return {
        "project_name": "Vue Probe",
        "ecosystems": list(ecosystems),
        "template_options": options,
    }


def render(tmp_path, addons, ecosystems=("frontend",)):
    validated = draft.validate_draft(vue_draft(addons, ecosystems))
    answers = copier_answers(validated, derive_names("Vue Probe"))
    root = tmp_path / "out"
    render_project(DEFAULT_TEMPLATE_DIR, root, answers)
    return root


def read(root, name):
    return (root / name).read_text(encoding="utf-8")


def test_every_framework_has_its_own_template_folder():
    for framework in draft.FRONTEND_FRAMEWORKS:
        folder = frontend_template_dir(DEFAULT_TEMPLATE_DIR, framework)
        assert (folder / "copier.yml").is_file()
        assert (folder / "project" / "package.json.jinja").is_file()
    assert [entry["id"] for entry in catalog._data()["frontend_frameworks"]] == list(
        draft.FRONTEND_FRAMEWORKS
    )


def test_vue_is_a_valid_framework_with_a_node_minimum():
    result = draft.validate_draft(vue_draft())
    assert result["template_options"]["frontend_framework"] == "vue"
    assert catalog.node_min("vue") == "22.22.2"


def test_the_addons_must_fit_the_framework():
    assert draft.validate_draft(vue_draft(["vue_router", "tailwind"]))
    with pytest.raises(RibError) as error:
        draft.validate_draft(vue_draft(["react_router"]))
    assert error.value.details["field"] == "template_options.frontend_addons"
    react = vue_draft(["vue_router"])
    react["template_options"]["frontend_framework"] = "react"
    with pytest.raises(RibError):
        draft.validate_draft(react)


def test_plain_vue_renders_the_example_and_its_checks_files(tmp_path):
    root = render(tmp_path, [])
    package = json.loads(read(root, "package.json"))
    assert package["dependencies"] == {"vue": package["dependencies"]["vue"]}
    assert package["scripts"]["build"] == "vue-tsc -b && vite build"
    assert package["devDependencies"]["typescript"].startswith("~6")
    assert package["engines"]["node"] == ">=22.22.2"
    assert "@click" in read(root, "src/App.vue")
    assert "@vitejs/plugin-vue" in package["devDependencies"]
    assert "vue()" in read(root, "vite.config.ts")
    assert '"experimentalFullSupportEnabled": true' in read(root, "biome.json")
    assert (root / "src" / "main.ts").is_file()
    assert not (root / "src" / "router.ts").exists()
    assert not (root / "src" / "views").exists()
    assert "tailwind" not in read(root, "src/style.css")
    assert not (root / "src" / "App.tsx").exists()


def test_vue_router_adds_pages_links_and_a_test(tmp_path):
    root = render(tmp_path, ["vue_router"])
    package = json.loads(read(root, "package.json"))
    assert "vue-router" in package["dependencies"]
    assert "RouterLink" in read(root, "src/App.vue")
    assert 'path: "/about"' in read(root, "src/router.ts")
    assert (root / "src" / "views" / "HomeView.vue").is_file()
    assert (root / "src" / "views" / "AboutView.vue").is_file()
    assert ".use(router)" in read(root, "src/main.ts")
    assert "second page" in read(root, "src/App.test.ts")


def test_tailwind_works_with_vue(tmp_path):
    root = render(tmp_path, ["tailwind"])
    package = json.loads(read(root, "package.json"))
    assert {"tailwindcss", "@tailwindcss/vite"} <= set(package["devDependencies"])
    assert "tailwindcss()" in read(root, "vite.config.ts")
    assert read(root, "src/style.css") == '@import "tailwindcss";\n'
    assert 'class="p-8"' in read(root, "src/App.vue")


def test_vue_with_python_goes_into_the_frontend_folder(tmp_path):
    root = render(tmp_path, ["vue_router"], ecosystems=("python", "frontend"))
    assert (root / "frontend" / "src" / "App.vue").is_file()
    assert (root / "pyproject.toml").is_file()
    assert "Vue frontend" in read(root, "README.md")


def test_the_agents_file_names_the_vue_conventions(tmp_path):
    validated = draft.validate_draft(
        {
            **vue_draft(["vue_router"]),
            "template_options": {
                "frontend_framework": "vue",
                "frontend_addons": ["vue_router"],
                "agents_md": True,
            },
        }
    )
    answers = copier_answers(validated, derive_names("Vue Probe"))
    root = tmp_path / "agents"
    render_project(DEFAULT_TEMPLATE_DIR, root, answers)
    text = read(root, "AGENTS.md")
    assert "src/router.ts" in text
    assert "*.test.ts" in text
    assert "React" not in text


def test_the_fingerprint_depends_on_the_framework():
    from rib.render import render_fingerprint

    react = draft.validate_draft(
        {**vue_draft(), "template_options": {"frontend_framework": "react"}}
    )
    vue = draft.validate_draft(vue_draft())
    assert render_fingerprint(react) != render_fingerprint(vue)
