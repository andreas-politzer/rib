"""Packages for Node, Rust and Go projects (docs/contract.md, section 1.11)."""

import json

import pytest
from helpers import open_draft, result_of, run
from test_check import FakeEnv as CheckEnv

from rib import catalog, manifest, suggest
from rib.backends import GO_POSTGRES
from rib.check import check_draft
from rib.draft import validate_draft
from rib.errors import RibError
from rib.packages import base_name, types_package, valid_extra
from rib.retrofit import _cargo_additions

CHOSEN = {
    "node": ["npm:zod", "npm:drizzle-kit"],
    "rust": ["crate:serde", "crate:anyhow"],
    "go": ["go:cobra"],
}
EXTRA = {
    "node": "@scope/thing@^2.1",
    "rust": "rand@0.9",
    "go": "example.org/mod@v1.2.3",
}


@pytest.fixture
def full_catalog(env, engine):
    env.catalog = catalog.catalog_kinds()
    engine.store.catalog_ids = set(env.catalog)
    return env


def generate(engine, root, language, **draft):
    draft_id = open_draft(
        engine,
        ecosystems=[language],
        catalog_packages=CHOSEN[language],
        github={"create": False},
        **draft,
    )
    result = result_of(run(engine, "generate", draft_id, root))
    assert result["ok"] is True, result
    return root / "mein-tool"


def ran(tools, program):
    return [c[1:] for c in tools.commands if c[0].split("/")[-1] == program]


@pytest.mark.parametrize("language", EXTRA)
def test_each_language_has_its_own_name_syntax(language):
    assert valid_extra(language, EXTRA[language])
    for bad in ("-rf", "--save", "git+https://x", "a b", "../x", ""):
        assert not valid_extra(language, bad), bad


def test_names_are_compared_without_the_version():
    assert base_name("node", "@scope/thing@^2.1") == "@scope/thing"
    assert base_name("rust", "serde_json@1") == "serde-json"
    assert base_name("go", "example.org/Mod@v1.2.3") == "example.org/Mod"
    assert types_package("@scope/thing") == "@types/scope__thing"


def test_a_package_of_another_language_is_refused():
    draft = {"project_name": "Alone", "ecosystems": ["node"]}
    with pytest.raises(RibError) as error:
        validate_draft({**draft, "catalog_packages": ["crate:serde"]})
    assert error.value.code == "unknown_package"
    with pytest.raises(RibError):
        validate_draft({**draft, "catalog_packages": ["pandas"]})


def test_node_adds_runtime_and_dev_packages(engine, tools, root, full_catalog):
    generate(engine, root, "node", extra_packages=["left-pad"])
    assert ran(tools, "npm")[:3] == [
        ("install",),
        ("install", "zod", "left-pad"),
        ("install", "--save-dev", "drizzle-kit"),
    ]


def test_rust_adds_each_catalog_crate_with_its_features(
    engine, tools, root, full_catalog
):
    generate(engine, root, "rust", extra_packages=["rand@0.9"])
    assert ran(tools, "cargo")[:4] == [
        ("add", "serde", "--features", "derive"),
        ("add", "anyhow"),
        ("add", "rand@0.9"),
        ("fetch",),
    ]


@pytest.mark.parametrize("postgres", [False, True])
def test_go_never_tidies_after_the_chosen_packages(
    engine, tools, root, full_catalog, postgres
):
    generate(engine, root, "go", template_options={"postgres": postgres})
    commands = ran(tools, "go")
    added = commands.index(("get", "github.com/spf13/cobra"))
    assert ("mod", "tidy") not in commands[added:]
    assert commands[added + 1] == ("mod", "download")
    if postgres:
        assert commands.index(("mod", "tidy")) < added
        assert commands[0] == ("get", GO_POSTGRES)


@pytest.mark.parametrize(
    "language,name", [("node", "package.json"), ("rust", "Cargo.toml")]
)
def test_the_file_with_packages_counts_as_changed(
    engine, tools, root, full_catalog, language, name, monkeypatch
):
    # Stand in for the package manager: it writes into the file.
    original = tools.run

    def writing(argv, *, cwd, on_line, timeout=600):
        if argv[1] in ("install", "add"):
            with (cwd / name).open("a") as handle:
                handle.write("\n")
        return original(argv, cwd=cwd, on_line=on_line, timeout=timeout)

    monkeypatch.setattr(tools, "run", writing)
    project = generate(engine, root, language)
    recorded = json.loads((project / manifest.MANIFEST_PATH).read_text("utf-8"))
    assert recorded["files"][name] != manifest.file_digest(project / name)


def test_suggestions_per_language():
    assert "express" in suggest.complete("expr", language="node")
    assert "serde_json" in suggest.complete("serde-j", language="rust")
    assert "github.com/spf13/cobra" in suggest.complete("cobr", language="go")
    assert "github.com/go-chi/chi/v5" in suggest.complete("chi", language="go")
    assert suggest.did_you_mean("expres", language="node")[0] == "express"


def test_the_check_shows_and_verifies_packages(root):
    draft = {
        "project_name": "Mein Tool",
        "ecosystems": ["node"],
        "catalog_packages": ["npm:zod"],
        "extra_packages": ["expres"],
    }
    env = CheckEnv(root)
    env.catalog = catalog.catalog_kinds()
    env.bad_requirements = {"expres"}
    result = check_draft(draft, str(root / "mein-tool"), env)
    item = next(i for i in result["items"] if i["id"] == "packages")
    assert item["key"] == "packages.unresolvable_suggest"
    assert item["did_you_mean"][0] == "express"
    assert item["runtime"] == ["npm:zod"]


def test_retrofit_only_adds_the_features_a_chosen_crate_lacks():
    head = '[package]\nname = "x"\n[dependencies]\n'
    old, new = head, head + 'tokio = { version = "1", features = ["macros", "net"] }\n'
    mine = head + 'tokio = { version = "1.48", features = ["macros"] }\n'
    assert _cargo_additions(mine, old, new) is None
    assert _cargo_additions(mine, old, new, {"tokio"}) == [
        ["tokio", "--features", "net"]
    ]
