"""Is there a newer Rib? One anonymous request to the public release list on GitHub.

Nothing is installed and nothing about the user is sent: the request carries a fixed
URL and the user agent `Rib/<version>`. Every doubt (no network, an unreadable answer,
a version that cannot be compared, a draft or a pre-release) ends in "not checked",
never in an error. The link for the user is built here from the tag, never taken from
the answer (docs/contract.md, section 5.17).
"""

from __future__ import annotations

import json
import re
import ssl
import urllib.request
from collections.abc import Callable
from pathlib import Path
from typing import Any

SOURCE = "andreas-politzer/rib"
RELEASES_URL = f"https://api.github.com/repos/{SOURCE}/releases/latest"
TIMEOUT_SECONDS = 5
MAX_BYTES = 1_000_000
_VERSION = re.compile(r"^v?(\d+)\.(\d+)\.(\d+)$")

# Where systems keep their certificates. A built engine carries the OpenSSL of the
# machine that built it, which may look in a folder the user's computer lacks.
CA_FILES = (
    "/etc/ssl/cert.pem",  # macOS
    "/etc/ssl/certs/ca-certificates.crt",  # Debian, Ubuntu
    "/etc/pki/tls/certs/ca-bundle.crt",  # Fedora
)

Fetcher = Callable[[str, str], bytes]


def tls_context() -> ssl.SSLContext:
    """The default checks, plus the certificates the system itself keeps."""
    context = ssl.create_default_context()
    for path in CA_FILES:
        if Path(path).is_file():
            context.load_verify_locations(cafile=path)
            break
    return context


def parse_version(text: Any) -> tuple[int, int, int] | None:
    """`0.16.0` or `v0.16.0` as numbers; anything else is None."""
    if not isinstance(text, str):
        return None
    match = _VERSION.match(text.strip())
    if match is None:
        return None
    return int(match.group(1)), int(match.group(2)), int(match.group(3))


def normalized(text: Any) -> str | None:
    parts = parse_version(text)
    return None if parts is None else ".".join(str(part) for part in parts)


def fetch_release(url: str, user_agent: str) -> bytes:
    """The real request. Only the fixed https address above is ever passed in."""
    if not url.startswith("https://api.github.com/"):
        raise ValueError("unexpected address")
    request = urllib.request.Request(
        url,
        headers={"User-Agent": user_agent, "Accept": "application/vnd.github+json"},
    )
    with urllib.request.urlopen(
        request, timeout=TIMEOUT_SECONDS, context=tls_context()
    ) as answer:
        return answer.read(MAX_BYTES)


def _unchecked(current: str | None) -> dict[str, Any]:
    return {
        "checked": False,
        "current": current,
        "latest": None,
        "newer": False,
        "url": None,
        "dismissed": False,
    }


def check_update(
    current: str | None, fetcher: Fetcher, dismissed: str | None
) -> dict[str, Any]:
    """Compare the installed version with the newest release."""
    mine = parse_version(current)
    if mine is None:
        return _unchecked(current)
    try:
        payload = json.loads(fetcher(RELEASES_URL, f"Rib/{current}"))
    except Exception:  # noqa: BLE001 - whatever goes wrong means "not checked"
        return _unchecked(current)
    if (
        not isinstance(payload, dict)
        or payload.get("draft")
        or payload.get("prerelease")
    ):
        return _unchecked(current)
    tag = payload.get("tag_name")
    latest = parse_version(tag)
    if latest is None:
        return _unchecked(current)
    latest_text = normalized(tag)
    newer = latest > mine
    return {
        "checked": True,
        "current": current,
        "latest": latest_text,
        "newer": newer,
        "url": f"https://github.com/{SOURCE}/releases/tag/v{latest_text}"
        if newer
        else None,
        "dismissed": newer and dismissed == latest_text,
    }
