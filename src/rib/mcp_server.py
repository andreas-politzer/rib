"""The MCP server for chats (docs/contract.md, part A).

Exactly two tools. A model can fill out a form and hand it over; it cannot create
a project, read a folder, run a command or learn anything about this machine. The
user confirms the draft in the Rib app, and only the app starts a run.
"""

from __future__ import annotations

import json
from typing import Any

from mcp.server.mcpserver import MCPServer
from mcp.types import ToolAnnotations

from . import catalog
from .engine import Engine
from .errors import RibError
from .schema import draft_schema
from .settings import load_settings

CONTRACT_VERSION = "0.1"
MAX_DRAFT_BYTES = 100_000

INSTRUCTIONS = """\
Rib prepares new software projects. You fill out a draft (a form); the user checks \
it on a review page in the Rib app and decides. You can never create a project.

1. Call get_template_options first. It lists the allowed values and the JSON schema \
of a draft.
2. Call open_project_draft with the complete draft. If it returns an error, fix the \
named field and send the draft again.
3. To change an open draft, call open_project_draft again with draft_id, the \
revision as base_revision, and the whole new draft (never only the change). On \
revision_conflict, merge your change into current_draft and send it again.

If the user gave no project name, choose a short, fitting one yourself and tell \
them; do not ask first. Set only what the user asked for and leave everything else \
at its default. Put a one-sentence summary of the idea into github.description \
when the user described what the project should do.

Never put passwords, tokens, keys, user names, e-mail addresses or file paths into \
a draft. Packages outside the catalog go into suggested_extra_packages; they stay \
inactive until the user allows them.\
"""


def _error_result(error: RibError) -> dict[str, Any]:
    return {"ok": False, "error": error.to_dict()}


def build_server(engine: Engine | None = None) -> MCPServer:
    engine = engine or Engine()
    server = MCPServer("rib", instructions=INSTRUCTIONS)

    @server.tool(
        title="Get template options",
        annotations=ToolAnnotations(read_only_hint=True, open_world_hint=False),
    )
    def get_template_options() -> dict[str, Any]:
        """Allowed values, limits, packages, recipes and the JSON schema of a draft."""
        settings = load_settings(engine.settings_path)
        revision = engine.env_factory(settings).template_revision()
        options = catalog.options_for_model(
            settings, revision, engine.recipes.presets()
        )
        return {
            "contract_version": CONTRACT_VERSION,
            "template_revision": revision,
            "schema": draft_schema(
                [entry["id"] for entry in options["catalog"]],
                [preset["id"] for preset in options["presets"]],
                options["python_versions"],
            ),
            "addons": options["addons"],
            "frontend_addons": options["frontend_addons"],
            "frontend_frameworks": options["frontend_frameworks"],
            "catalog": options["catalog"],
            "presets": options["presets"],
            "always_included": options["always_included"],
            "limits": options["limits"],
        }

    @server.tool(
        title="Open project draft",
        annotations=ToolAnnotations(
            read_only_hint=False,
            destructive_hint=False,
            idempotent_hint=False,
            open_world_hint=False,
        ),
    )
    def open_project_draft(
        draft: dict[str, Any],
        draft_id: str | None = None,
        base_revision: int | None = None,
    ) -> dict[str, Any]:
        """Hand a complete draft to the user's Rib app for review.

        New draft: send only `draft`. Update of an open draft: also send `draft_id`
        and `base_revision`; the draft is replaced completely.
        """
        try:
            if len(json.dumps(draft, ensure_ascii=False)) > MAX_DRAFT_BYTES:
                raise RibError(
                    "invalid_draft",
                    "draft: too large",
                    {"field": "draft", "reason": "too large"},
                )
            opened = engine.store.open_draft(
                draft, draft_id=draft_id, base_revision=base_revision, source="chat"
            )
        except RibError as error:
            return _error_result(error)
        return opened

    return server


def serve_mcp() -> None:
    """Run the server on stdin and stdout (the chat application starts this)."""
    build_server().run(transport="stdio")
