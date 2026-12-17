import io
import json

from rib.newcmd import run_new, run_resume

DRAFT = {
    "ecosystem": "python",
    "project_name": "Mein Tool",
    "catalog_packages": ["pandas"],
    "github": {"create": False},
    "apps_to_open": [],
}


def write_draft(tmp_path, draft=DRAFT):
    path = tmp_path / "draft.json"
    path.write_text(json.dumps(draft), encoding="utf-8")
    return path


def new(engine, path, *, yes=False, answer="y", target=None):
    out = io.StringIO()
    code = run_new(engine, path, target, assume_yes=yes, out=out, ask=lambda _: answer)
    return code, out.getvalue()


def test_new_creates_the_project(engine, root, tmp_path):
    code, text = new(engine, write_draft(tmp_path), answer="y")
    assert code == 0
    assert "Review for" in text and "Target folder" in text
    assert "Final state: COMPLETED" in text
    assert (root / "mein-tool" / "pyproject.toml").exists()


def test_new_with_yes_does_not_ask(engine, root, tmp_path):
    code, _ = new(engine, write_draft(tmp_path), yes=True, answer="n")
    assert code == 0 and (root / "mein-tool").exists()


def test_a_no_creates_nothing(engine, root, tmp_path):
    code, text = new(engine, write_draft(tmp_path), answer="n")
    assert code == 1 and "Nothing was created." in text
    assert not (root / "mein-tool").exists()
    assert engine.store.list_inbox() == []


def test_blocked_review_stops(engine, root, tmp_path):
    (root / "mein-tool").mkdir()
    code, text = new(engine, write_draft(tmp_path), yes=True)
    assert code == 1 and "Blocked:" in text


def test_invalid_draft_file(engine, tmp_path):
    code, text = new(engine, write_draft(tmp_path, {"ecosystem": "python"}))
    assert code == 2 and "not valid" in text
    code, text = new(engine, tmp_path / "missing.json")
    assert code == 2 and "Cannot read" in text


def test_failed_run_can_be_resumed(engine, tools, root, tmp_path):
    tools.fail[("uv", "sync")] = (1, ["boom"])
    code, text = new(engine, write_draft(tmp_path), yes=True)
    assert code == 1
    assert "Failed at install_packages" in text
    assert "Continue later with: rib resume " in text
    draft_id = text.split("rib resume ")[1].split()[0]
    tools.fail.clear()
    out = io.StringIO()
    assert run_resume(engine, draft_id, out=out) == 0
    assert "Final state: COMPLETED" in out.getvalue()


def test_the_example_drafts_are_valid():
    from pathlib import Path

    from rib.draft import validate_draft

    for name in ("draft-local.json", "draft-github.json"):
        raw = json.loads((Path("examples") / name).read_text(encoding="utf-8"))
        validate_draft(raw, catalog_ids={"httpx"})
