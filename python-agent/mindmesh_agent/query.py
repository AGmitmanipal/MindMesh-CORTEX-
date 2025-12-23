from __future__ import annotations

import re


_STOP_PHRASES: list[str] = [
    "search for",
    "find",
    "book",
    "look for",
    "get me",
    "browse",
    "show me",
    "i want",
    "can you",
    "please",
]

_SITE_HINTS: list[str] = [
    "on youtube",
    "on wikipedia",
    "on github",
    "on reddit",
    "on amazon",
    "on ebay",
    "on booking",
    "on linkedin",
    "on stackoverflow",
    "on stack overflow",
    "on duckduckgo",
    "on bing",
]


def extract_search_query(task: str) -> str:
    """
    Mirrors the TS agent: remove common phrases, normalize whitespace.
    Example: "book movie tickets for Inception" -> "movie tickets for inception"
    """
    query = task.lower()
    for phrase in _STOP_PHRASES:
        # Use word boundaries at ends; works for multi-word phrases too.
        pattern = re.compile(rf"\b{re.escape(phrase)}\b", flags=re.IGNORECASE)
        query = pattern.sub(" ", query)

    # Remove common “search on <site>” hints so the query is just the subject.
    for hint in _SITE_HINTS:
        pattern = re.compile(rf"\b{re.escape(hint)}\b", flags=re.IGNORECASE)
        query = pattern.sub(" ", query)

    query = re.sub(r"\s+", " ", query).strip()
    return query


