from __future__ import annotations

import json
import re
import time
from dataclasses import dataclass
from typing import Any
from urllib import error, request

from app.core.config import get_settings

_DIGITS_RE = re.compile(r"^\d{9,15}$")


def wapblaster_configured() -> bool:
    settings = get_settings()
    return bool(settings.wapblaster_access_token and settings.wapblaster_vendor_uid)


def normalize_wapblaster_phone(phone: str) -> str:
    """Digits only with country code (WapBlaster API format)."""
    digits = re.sub(r"\D", "", (phone or "").strip())
    if digits.startswith("00"):
        digits = digits[2:]
    while digits.startswith("0") and len(digits) > 10:
        digits = digits[1:]
    if len(digits) == 10:
        digits = f"91{digits}"
    if not _DIGITS_RE.match(digits):
        raise ValueError("Invalid phone number format")
    return digits


def _api_url(path: str) -> str:
    settings = get_settings()
    if not settings.wapblaster_vendor_uid:
        raise ValueError("WapBlaster vendor UID is not configured")
    base = (settings.wapblaster_api_base or "").rstrip("/")
    segment = path.lstrip("/")
    return f"{base}/{settings.wapblaster_vendor_uid}/{segment}"


def _headers() -> dict[str, str]:
    settings = get_settings()
    token = (settings.wapblaster_access_token or "").strip()
    if not token:
        raise ValueError("WapBlaster access token is not configured")
    return {
        "Authorization": f"Bearer {token}",
        "Accept": "application/json",
        "Content-Type": "application/json",
    }


@dataclass
class WapBlasterApiResult:
    ok: bool
    message: str
    data: Any = None
    status_code: int | None = None


def _parse_response(body: str, status_code: int) -> WapBlasterApiResult:
    try:
        payload = json.loads(body) if body else {}
    except json.JSONDecodeError:
        return WapBlasterApiResult(
            ok=False,
            message=f"Invalid JSON response (HTTP {status_code})",
            status_code=status_code,
        )
    if not isinstance(payload, dict):
        return WapBlasterApiResult(
            ok=False,
            message=f"Unexpected response shape (HTTP {status_code})",
            data=payload,
            status_code=status_code,
        )
    result = (payload.get("result") or "").strip().lower()
    message = str(payload.get("message") or "")
    data = payload.get("data")
    ok = result == "success" and 200 <= status_code < 300
    if not ok and not message:
        message = f"Request failed (HTTP {status_code})"
    return WapBlasterApiResult(ok=ok, message=message, data=data, status_code=status_code)


def _request(method: str, path: str, body: dict[str, Any] | None = None) -> WapBlasterApiResult:
    settings = get_settings()
    url = _api_url(path)
    data_bytes = None
    if body is not None:
        data_bytes = json.dumps(body).encode("utf-8")
    req = request.Request(url, data=data_bytes, headers=_headers(), method=method.upper())
    timeout = max(1, int(settings.whatsapp_send_timeout_sec or 15))
    try:
        with request.urlopen(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
            return _parse_response(raw, int(resp.status or 200))
    except error.HTTPError as exc:
        raw = exc.read().decode("utf-8", errors="replace") if exc.fp else ""
        return _parse_response(raw or str(exc.reason), int(exc.code or 500))
    except error.URLError as exc:
        return WapBlasterApiResult(ok=False, message=str(exc.reason or exc), status_code=None)


def get_account() -> WapBlasterApiResult:
    return _request("GET", "account")


def create_contact(
    *,
    phone_number: str,
    first_name: str | None = None,
    last_name: str | None = None,
    email: str | None = None,
    country: str | None = None,
    language_code: str | None = None,
    groups: str | None = None,
) -> WapBlasterApiResult:
    body: dict[str, Any] = {"phone_number": normalize_wapblaster_phone(phone_number)}
    if first_name:
        body["first_name"] = first_name[:150]
    if last_name:
        body["last_name"] = last_name[:150]
    if email:
        body["email"] = email
    if country:
        body["country"] = country
    if language_code:
        body["language_code"] = language_code
    if groups:
        body["groups"] = groups
    return _request("POST", "contact/create", body)


def send_template_message(
    *,
    phone_number: str,
    template_name: str,
    template_language: str,
    field_values: dict[int, str] | None = None,
    header_image: str | None = None,
    button_0: str | None = None,
    contact_first_name: str | None = None,
    contact_last_name: str | None = None,
    contact_email: str | None = None,
) -> WapBlasterApiResult:
    body: dict[str, Any] = {
        "phone_number": normalize_wapblaster_phone(phone_number),
        "template_name": (template_name or "").strip(),
        "template_language": (template_language or "en").strip() or "en",
    }
    for idx, val in sorted((field_values or {}).items()):
        if idx < 1:
            continue
        text = (val or "").strip()
        if text:
            body[f"field_{idx}"] = text
    if header_image:
        body["header_image"] = header_image.strip()
    if button_0:
        body["button_0"] = button_0.strip()
    if contact_first_name or contact_last_name or contact_email:
        contact: dict[str, str] = {}
        if contact_first_name:
            contact["first_name"] = contact_first_name[:150]
        if contact_last_name:
            contact["last_name"] = contact_last_name[:150]
        if contact_email:
            contact["email"] = contact_email
        if contact:
            body["contact"] = contact
    return _request("POST", "contact/send-template-message", body)


def delay_between_sends() -> None:
    settings = get_settings()
    ms = max(0, int(settings.whatsapp_send_delay_ms or 0))
    if ms > 0:
        time.sleep(ms / 1000.0)