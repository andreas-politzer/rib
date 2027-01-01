"""The confirmation card in a chat (MCP Apps; docs/contract.md, section 3.6).

The chat application shows the card and enforces that its tools cannot be called by
the model. Rib adds what it can check itself: the tools need the one-time key that
only the card gets, work once, and refuse a chat application without cards.
"""

from __future__ import annotations

import contextlib
from collections.abc import Callable
from pathlib import Path
from typing import Any

from mcp.server.apps import APP_MIME_TYPE, Apps, client_supports_apps
from mcp.server.mcpserver import Context
from mcp.server.mcpserver.resources import FunctionResource
from mcp.types import CallToolResult, TextContent, ToolAnnotations

from . import chatread
from .engine import Engine
from .errors import RibError

URI = "ui://rib/card.html"
KEY_META = "rib/key"
PROPOSAL_META = "rib/proposal"
_CARD_FILE = Path(__file__).resolve().parent / "card" / "card.html"

Supports = Callable[[Context], bool]


def supports_cards(ctx: Context) -> bool:
    """Did the chat application announce cards? Unknown counts as no."""
    try:
        return client_supports_apps(ctx)
    except ValueError:  # a call without a request
        return False


def card_apps() -> Apps:
    apps = Apps()
    apps.add_resource(
        FunctionResource(
            uri=URI,
            name="rib-card",
            mime_type=APP_MIME_TYPE,
            # For the button that copies the lines of a failed check.
            meta={"ui": {"permissions": {"clipboardWrite": {}}}},
            fn=lambda: _CARD_FILE.read_text(encoding="utf-8"),
        )
    )
    return apps


def add_card_tools(
    apps: Apps,
    engine: Engine,
    spawn: Callable[[Engine, str], None],
    supports: Supports = supports_cards,
) -> None:
    """The three tools behind the card. None of them is offered to the model."""

    def guard(ctx: Context) -> None:
        if not supports(ctx):
            raise RibError("cards_unavailable", "This chat application shows no cards.")
        chatread.require_reading(engine.settings_path)

    def state(proposal_id: str, key: str) -> dict[str, Any]:
        record = engine.proposals.with_key(proposal_id, key)
        return {
            "ok": True,
            "status": record["status"],
            "kind": record.get("kind", "retrofit"),
            "project_name": record["project_name"],
            "changes": record["changes"],
            "preview": record.get("preview") or {},
            "result": record.get("result"),
        }

    def answer(ctx: Context, action: Callable[[], dict[str, Any]]) -> CallToolResult:
        # An exception would reach the card without its text, so refusals are results.
        try:
            guard(ctx)
            data, failed = action(), False
        except RibError as error:
            data, failed = {"ok": False, "error": {"code": error.code}}, True
        except Exception:  # noqa: BLE001 - a system error message may name a path
            data, failed = {"ok": False, "error": {"code": "internal_error"}}, True
        return CallToolResult(
            content=[
                TextContent(type="text", text=str(data.get("status") or "refused"))
            ],
            structured_content=data,
            is_error=failed,
        )

    read_only = ToolAnnotations(read_only_hint=True, open_world_hint=False)
    writes = ToolAnnotations(read_only_hint=False, open_world_hint=False)

    @apps.tool(resource_uri=URI, visibility=["app"], annotations=read_only)
    def card_status(ctx: Context, proposal_id: str, key: str) -> CallToolResult:
        """Only for the card: where the proposal stands."""
        return answer(ctx, lambda: state(proposal_id, key))

    @apps.tool(resource_uri=URI, visibility=["app"], annotations=writes)
    def card_confirm(
        ctx: Context, proposal_id: str, key: str, confirm_public: bool = False
    ) -> CallToolResult:
        """Only for the card: the user's click. Works once."""

        def confirm() -> dict[str, Any]:
            record = engine.proposals.with_key(proposal_id, key)
            if record["changes"].get("visibility") == "public" and not confirm_public:
                raise RibError("confirm_public_needed", "Not ticked on the card.")
            engine.proposals.claim(proposal_id, key)
            spawn(engine, proposal_id)
            return state(proposal_id, key)

        return answer(ctx, confirm)

    @apps.tool(resource_uri=URI, visibility=["app"], annotations=writes)
    def card_discard(ctx: Context, proposal_id: str, key: str) -> CallToolResult:
        """Only for the card: the user does not want this."""

        def discard() -> dict[str, Any]:
            engine.proposals.with_key(proposal_id, key)
            record = engine.proposals.with_key(proposal_id, key)
            engine.proposals.discard(proposal_id)
            if record.get("kind") == "project" and record["status"] == "open":
                # A draft the user does not want leaves the inbox too.
                with contextlib.suppress(RibError):
                    engine.store.discard(record["changes"]["draft_id"])
            return state(proposal_id, key)

        return answer(ctx, discard)
