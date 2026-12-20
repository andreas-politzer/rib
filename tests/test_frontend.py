from rib import catalog
from rib.frontend import at_least, parse_version


def test_versions_are_read_from_the_usual_outputs():
    assert parse_version("v22.12.0\n") == (22, 12, 0)
    assert parse_version("10.9.2") == (10, 9, 2)
    assert parse_version("v22.12") == (22, 12, 0)
    assert parse_version("not a version") is None


def test_comparing_versions():
    assert at_least("v22.12.0", "22.12.0") is True
    assert at_least("v22.11.9", "22.12.0") is False
    assert at_least("v24.0.0", "22.12.0") is True
    assert at_least("v20.19.0", "22.12.0") is False
    assert at_least("garbage", "22.12.0") is None


def test_the_minimum_node_comes_from_the_catalog():
    assert catalog.node_min("react") == "22.22.2"


def test_a_template_checked_out_with_crlf_still_renders_with_lf(tmp_path):
    # Windows checkouts turn template files into CRLF; Biome needs LF (probe run).
    import shutil

    from rib.draft import validate_draft
    from rib.render import (
        DEFAULT_TEMPLATE_DIR,
        copier_answers,
        derive_names,
        frontend_templates_root,
        render_project,
    )

    template = tmp_path / "template"
    shutil.copytree(DEFAULT_TEMPLATE_DIR, template)
    shutil.copytree(
        frontend_templates_root(DEFAULT_TEMPLATE_DIR), tmp_path / "template_frontend"
    )
    for path in tmp_path.rglob("*"):
        if path.is_file():
            path.write_bytes(
                path.read_bytes().replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
            )
    draft = validate_draft(
        {"project_name": "Crlf Probe", "ecosystems": ["python", "frontend"]}
    )
    answers = copier_answers(draft, derive_names("Crlf Probe"))
    target = tmp_path / "out"
    render_project(template, target, answers)
    files = [path for path in target.rglob("*") if path.is_file()]
    assert files
    assert all(b"\r" not in path.read_bytes() for path in files)
