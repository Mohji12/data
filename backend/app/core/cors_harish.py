"""Browser origins for Harish sites (admin on apex/www, API on new/api)."""

from __future__ import annotations

import re

HARISH_ORIGIN_RE = re.compile(
    r"^https://([\w-]+\.)*harishcriticalcareclasses\.com$",
    re.IGNORECASE,
)

HARISH_REQUIRED_ORIGINS = (
    "https://harishcriticalcareclasses.com",
    "https://www.harishcriticalcareclasses.com",
    "https://new.harishcriticalcareclasses.com",
    "https://api.harishcriticalcareclasses.com",
)


def merge_harish_cors_origins(origins: list[str]) -> list[str]:
    """Ensure apex/www/new/api are always allowed even if CORS_ORIGINS env omits them."""
    merged = list(origins)
    for origin in HARISH_REQUIRED_ORIGINS:
        if origin not in merged:
            merged.append(origin)
    return merged


def is_allowed_browser_origin(origin: str | None, *, extra_origins: list[str] | None = None) -> bool:
    if not origin:
        return False
    origin = origin.rstrip("/")
    if HARISH_ORIGIN_RE.match(origin):
        return True
    if extra_origins and origin in extra_origins:
        return True
    return False


def cors_response_headers(origin: str | None, *, extra_origins: list[str] | None = None) -> dict[str, str]:
    if not is_allowed_browser_origin(origin, extra_origins=extra_origins):
        return {}
    return {
        "Access-Control-Allow-Origin": origin or "",
        "Access-Control-Allow-Credentials": "true",
        "Access-Control-Allow-Methods": "DELETE, GET, HEAD, OPTIONS, PATCH, POST, PUT",
        "Access-Control-Allow-Headers": "Authorization, Content-Type, Accept, Origin, X-Requested-With",
        "Access-Control-Max-Age": "86400",
        "Vary": "Origin",
    }