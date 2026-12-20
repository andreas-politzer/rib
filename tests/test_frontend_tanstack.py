"""The TanStack Query add-on of the frontend part (docs/contract.md, section 1.5)."""

import json

import pytest

from rib import catalog, draft
from rib.render import (
    DEFAULT_TEMPLATE_DIR,
    copier_answers,
    derive_names,
    render_project,
)

PACKAGES = {
    "react": "@tanstack/react-query",
    "vue": "@tanstack/vue-query",
    "svelte": "@tanstack/svelte-query",
}
EXAMPLES = {
    "react": "src/Greeting.tsx",
    "vue": "src/GreetingText.vue",
    "svelte": "src/Greeting.svelte",
}
TESTS = {
    "react": "src/App.test.tsx",
    "vue": "src/App.test.ts",
    "svelte": "src/App.test.ts",
}


def render(tmp_path, framework, addons, agents_md=False, python=False):
    validated = draft.validate_draft(
        {
            "project_name": "Query Probe",
            "ecosystems": ["python", "frontend"] if python else ["frontend"],
            "template_options": {
                "frontend_framework": framework,
                "frontend_addons": addons,
                "agents_md": agents_md,
            },
        }
    )
    root = tmp_path / "out"
    render_project(
        DEFAULT_TEMPLATE_DIR,
        root,
        copier_answers(validated, derive_names("Query Probe")),
    )
    return root


def read(root, name):
    return (root / name).read_text(encoding="utf-8")


def test_the_addon_is_offered_for_every_framework_after_tailwind():
    ids = [entry["id"] for entry in catalog._data()["frontend_addons"]]
    assert ids == list(draft.FRONTEND_ADDONS)
    assert ids.index("tailwind") < ids.index("tanstack_query")
    assert draft.FRONTEND_ADDONS["tanstack_query"] == draft.FRONTEND_FRAMEWORKS


@pytest.mark.parametrize("framework", draft.FRONTEND_FRAMEWORKS)
def test_the_addon_adds_the_package_the_client_and_an_example(tmp_path, framework):
    root = render(tmp_path, framework, ["tanstack_query"])
    package = json.loads(read(root, "package.json"))
    assert PACKAGES[framework] in package["dependencies"]
    assert PACKAGES[framework] in read(root, "src/queryClient.ts")
    assert "fetchGreeting" in read(root, "src/api.ts")
    assert (root / EXAMPLES[framework]).is_file()
    tests = read(root, TESTS[framework])
    assert "retry: false" in tests
    assert "Something went wrong." in tests


@pytest.mark.parametrize("framework", draft.FRONTEND_FRAMEWORKS)
def test_without_the_addon_no_query_files_are_written(tmp_path, framework):
    root = render(tmp_path, framework, [])
    assert not (root / "src" / "queryClient.ts").exists()
    assert not (root / "src" / "api.ts").exists()
    assert not (root / EXAMPLES[framework]).exists()
    package = json.loads(read(root, "package.json"))
    assert PACKAGES[framework] not in package["dependencies"]
    assert "tanstack" not in read(root, TESTS[framework])


def test_react_with_router_wraps_the_router_in_the_provider(tmp_path):
    root = render(tmp_path, "react", ["react_router", "tanstack_query", "tailwind"])
    app = read(root, "src/App.tsx")
    assert app.index("<QueryClientProvider") < app.index("<BrowserRouter>")
    assert "<Greeting fetcher={fetcher} />" in app
    assert "react-router" in read(root, "package.json")


def test_vue_with_router_registers_both_plugins(tmp_path):
    root = render(tmp_path, "vue", ["vue_router", "tanstack_query"])
    main = read(root, "src/main.ts")
    assert ".use(router)" in main and ".use(VueQueryPlugin" in main
    assert "<GreetingText />" in read(root, "src/views/HomeView.vue")


def test_the_example_text_is_not_swallowed_by_the_template(tmp_path):
    vue = render(tmp_path / "v", "vue", ["tanstack_query"])
    assert "{{ greeting.data.value }}" in read(vue, "src/GreetingText.vue")
    svelte = render(tmp_path / "s", "svelte", ["tanstack_query"])
    text = read(svelte, "src/Greeting.svelte")
    assert "{#if greeting.isPending}" in text and "{greeting.data}" in text


@pytest.mark.parametrize("framework", draft.FRONTEND_FRAMEWORKS)
def test_the_agents_file_names_the_query_files(tmp_path, framework):
    root = render(tmp_path, framework, ["tanstack_query"], agents_md=True)
    text = read(root, "AGENTS.md")
    assert "TanStack Query" in text
    assert "src/queryClient.ts" in text
    assert EXAMPLES[framework] in text


def test_with_python_the_files_go_into_the_frontend_folder(tmp_path):
    root = render(tmp_path, "svelte", ["tanstack_query"], python=True)
    assert (root / "frontend" / "src" / "queryClient.ts").is_file()
    assert not (root / "src" / "queryClient.ts").exists()
