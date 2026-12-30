"""Java and Kotlin packages: `group:artifact` or `group:artifact:version` on Maven
Central (contract 1.13).

One anonymous request for the public version list of a package. Only the fixed https
address below is ever asked, and only the package name is in it. No network or an
unreadable answer is "unknown", never "does not exist".
"""

from __future__ import annotations

import re
import urllib.error
import urllib.request
from collections.abc import Callable
from xml.etree import ElementTree

from .update import tls_context

REPOSITORY = "https://repo1.maven.org/maven2/"
TIMEOUT_SECONDS = 10
MAX_BYTES = 2_000_000
# `1.2.3`, also with the endings that mark a finished release. Everything else
# (alpha, beta, rc, M1, SNAPSHOT) is a preview.
_STABLE = re.compile(r"^\d+(\.\d+)*([.-](RELEASE|Final|GA|jre))?$")

Fetcher = Callable[[str], bytes]


def fetch(url: str) -> bytes:
    if not url.startswith(REPOSITORY):
        raise ValueError("unexpected address")
    request = urllib.request.Request(url, headers={"User-Agent": "Rib"})
    with urllib.request.urlopen(
        request, timeout=TIMEOUT_SECONDS, context=tls_context()
    ) as answer:
        return answer.read(MAX_BYTES)


def versions(requirement: str, fetcher: Fetcher = fetch) -> list[str] | None:
    """All published versions. Empty: there is no such package. None: not known."""
    group, artifact = requirement.split(":")[:2]
    url = f"{REPOSITORY}{group.replace('.', '/')}/{artifact}/maven-metadata.xml"
    try:
        root = ElementTree.fromstring(fetcher(url))
    except urllib.error.HTTPError as error:
        return [] if error.code == 404 else None
    except (OSError, ValueError, ElementTree.ParseError):
        return None
    return [item.text for item in root.iter("version") if item.text] or None


def latest(published: list[str]) -> str:
    """The highest finished release; only previews: the one listed last."""
    stable = [version for version in published if _STABLE.match(version)]
    if not stable:
        return published[-1]
    return max(stable, key=lambda v: [int(n) for n in re.findall(r"\d+", v)])


def missing(requirement: str, fetcher: Fetcher = fetch) -> bool:
    """Is it certain that this package or version does not exist?"""
    published = versions(requirement, fetcher)
    if published is None:
        return False
    parts = requirement.split(":")
    return not published or (len(parts) == 3 and parts[2] not in published)


def pinned(requirement: str, fetcher: Fetcher = fetch) -> str | None:
    """`group:artifact:version`, filling in the newest release. None: not known."""
    if requirement.count(":") == 2:
        return requirement
    published = versions(requirement, fetcher)
    return f"{requirement}:{latest(published)}" if published else None
