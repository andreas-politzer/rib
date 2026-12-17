import io
import json

from rib.newcmd import run_inbox, run_new, run_resume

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
    code = run_new(
        engine, str(path), target, assume_yes=yes, out=out, ask=lambda _: answer
    )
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
    assert code == 2 and "Neither a file nor a draft" in text
    broken = tmp_path / "broken.json"
    broken.write_text("{not json")
    code, text = new(engine, broken)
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


def chat_draft(engine):
    return engine.store.open_draft(DRAFT, source="chat")["draft_id"]


def test_inbox_lists_open_drafts(engine):
    out = io.StringIO()
    assert run_inbox(engine, out=out) == 0 and "empty" in out.getvalue()
    draft_id = chat_draft(engine)
    out = io.StringIO()
    run_inbox(engine, out=out)
    assert draft_id in out.getvalue() and "Mein Tool" in out.getvalue()
    assert "from chat" in out.getvalue()


def test_a_draft_from_the_inbox_can_be_created(engine, root):
    draft_id = chat_draft(engine)
    out = io.StringIO()
    code = run_new(engine, draft_id, None, assume_yes=False, out=out, ask=lambda _: "y")
    assert code == 0 and (root / "mein-tool" / "pyproject.toml").exists()
    assert engine.store.get(draft_id)["status"] == "completed"


def test_saying_no_keeps_a_chat_draft_in_the_inbox(engine, root):
    draft_id = chat_draft(engine)
    out = io.StringIO()
    code = run_new(engine, draft_id, None, assume_yes=False, out=out, ask=lambda _: "n")
    assert code == 1 and not (root / "mein-tool").exists()
    assert [d["draft_id"] for d in engine.store.list_inbox()] == [draft_id]


def test_a_finished_draft_cannot_be_started_again(engine, root):
    draft_id = chat_draft(engine)
    run_new(engine, draft_id, None, assume_yes=True, out=io.StringIO(), ask=input)
    out = io.StringIO()
    code = run_new(engine, draft_id, None, assume_yes=True, out=out, ask=input)
    assert code == 2 and "not open any more" in out.getvalue()
