"""User-facing texts in English and German.

The engine sends a message key plus parameters and an English fallback text. The app
translates by key. The texts live in `messages.json`, which the app may copy.
Default language is English (docs/contract.md, section 10).
"""

from __future__ import annotations

import json
from functools import cache
from pathlib import Path
from typing import Any

LANGUAGES = ("en", "de")
DEFAULT_LANGUAGE = "en"


@cache
def catalog() -> dict[str, dict[str, str]]:
    path = Path(__file__).with_name("messages.json")
    return json.loads(path.read_text(encoding="utf-8"))


def text(key: str, lang: str = DEFAULT_LANGUAGE, **params: Any) -> str:
    """Return the text for a key, filled with the parameters. Unknown keys raise KeyError."""
    return catalog()[lang][key].format(**params)
