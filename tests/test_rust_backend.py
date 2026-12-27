"""The Rust backend (docs/contract.md, section 1)."""

import tomllib

import pytest
from test_node_backend import draft, files_of, render

from rib.errors import RibError
from rib.manifest import schema_version_for
from rib.names import crate_name
from rib.retrofit import _cargo_additions


def cargo(root):
    return tomllib.loads((root / "Cargo.toml").read_text(encoding="utf-8"))


def test_a_rust_project_is_one_package_in_the_root(tmp_path):
    root = render(tmp_path, draft(("rust",)))

    assert {"Cargo.toml", "src/lib.rs", "src/main.rs", "tests/greeting.rs"} <= files_of(
        root
    )
    assert not (root / "src" / "bin").exists()
    assert cargo(root)["package"]["name"] == "mein_dienst"
    assert "target/" in (root / ".gitignore").read_text(encoding="utf-8")
    assert schema_version_for(["rust"]) == 2


def test_axum_only_adds_files_and_dependencies(tmp_path):
    plain = render(tmp_path / "a", draft(("rust",)))
    api = render(tmp_path / "b", draft(("rust",), addons=["axum"]))

    assert files_of(api) - files_of(plain) == {
        "src/bin/api/app.rs",
        "src/bin/api/main.rs",
    }
    for name in ("src/lib.rs", "src/main.rs"):
        assert (api / name).read_bytes() == (plain / name).read_bytes()
    assert set(cargo(api)["dependencies"]) == {"axum", "serde_json", "tokio"}


def test_what_the_other_files_say_about_rust(tmp_path):
    root = render(
        tmp_path,
        draft(
            ("rust",),
            addons=["axum"],
            ci=True,
            dockerfile=True,
            agents_md=True,
            dependabot=True,
        ),
    )

    def read(name):
        return (root / name).read_text(encoding="utf-8")

    assert "cargo clippy" in read(".github/workflows/ci.yml")
    assert "package-ecosystem: cargo" in read(".github/dependabot.yml")
    assert "package-ecosystem: docker" in read(".github/dependabot.yml")
    assert "--bin api" in read("Dockerfile")
    assert "cargo run --bin api" in read("README.md")
    assert "cargo add <name>" in read("AGENTS.md")


@pytest.mark.parametrize(
    ("ecosystems", "template"),
    [
        (["python", "rust"], {}),
        (["node", "rust"], {}),
        (["rust"], {"precommit": True}),
        (["rust"], {"addons": ["hono"]}),
        (["python"], {"addons": ["axum"]}),
    ],
)
def test_what_does_not_go_together(ecosystems, template):
    with pytest.raises(RibError):
        draft(ecosystems, **template)


@pytest.mark.parametrize("slug", ["test", "core", "std", "api", "async"])
def test_names_that_cargo_refuses_get_a_prefix(slug):
    assert crate_name(slug) == f"app_{slug}"


def manifest(dependencies="", package='name = "x"'):
    return f"[package]\n{package}\n\n[dependencies]\n{dependencies}"


AXUM = 'axum = "0.8"\ntokio = { version = "1", features = ["net", "signal"] }\n'


def test_adding_to_cargo_toml_keeps_what_the_user_added():
    mine = manifest('serde = "1"\naxum = "0.8"\n')

    assert _cargo_additions(mine, manifest(), manifest(AXUM)) == [
        ["tokio@1", "--features", "net,signal"]
    ]


@pytest.mark.parametrize(
    ("mine", "new"),
    [
        (manifest('axum = "0.7"\n'), manifest(AXUM)),
        (manifest(), manifest(AXUM, package='name = "y"')),
        ("not toml [", manifest(AXUM)),
    ],
)
def test_adding_to_cargo_toml_stops_where_it_could_overwrite(mine, new):
    assert _cargo_additions(mine, manifest(), new) is None
