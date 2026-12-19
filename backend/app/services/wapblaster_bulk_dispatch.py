"""WapBlaster template bulk send (admin API)."""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from fastapi import HTTPException
from pydantic import BaseModel, field_validator, model_validator
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import Admin, Audit
from app.services.wapblaster import (
    delay_between_sends,
    normalize_wapblaster_phone,
    send_template_message,
    wapblaster_configured,
)
from app.services.uploads import validate_public_https_media_url
from app.services.wapblaster_contacts import upsert_wapblaster_contact_cache


class WapBlasterRecipient(BaseModel):
    user_id: int | None = None
    phone: str
    name: str | None = None
    first_name: str | None = None
    email: str | None = None

    @field_validator("phone")
    @classmethod
    def validate_phone(cls, v: str) -> str:
        return normalize_wapblaster_phone(v)


class WapBlasterBulkSendPayload(BaseModel):
    template_name: str
    template_language: str = "en_US"
    header_image: str | None = None
    button_0: str | None = None
    field_2: str | None = None
    field_3: str | None = None
    field_4: str | None = None
    field_5: str | None = None
    field_6: str | None = None
    field_7: str | None = None
    field_8: str | None = None
    field_1_default: str | None = None
    recipients: list[WapBlasterRecipient]
    dedupe: bool = True
    max_recipients: int = 300

    @field_validator("template_name")
    @classmethod
    def validate_template_name(cls, v: str) -> str:
        val = (v or "").strip()
        if not val:
            raise ValueError("template_name is required")
        if not re.match(r"^[a-z0-9_]+$", val):
            raise ValueError("template_name must use lowercase letters, numbers, and underscores")
        return val

    @field_validator("template_language")
    @classmethod
    def validate_template_language(cls, v: str) -> str:
        val = (v or "en").strip()
        if not val:
            raise ValueError("template_language is required")
        return val

    @model_validator(mode="after")
    def validate_payload(self) -> "WapBlasterBulkSendPayload":
        if not self.recipients:
            raise ValueError("At least one recipient is required")
        if len(self.recipients) > self.max_recipients:
            raise ValueError(f"Recipient limit exceeded (max {self.max_recipients})")
        return self

    def global_fields(self) -> dict[int, str]:
        out: dict[int, str] = {}
        for idx, attr in enumerate(
            ("field_2", "field_3", "field_4", "field_5", "field_6", "field_7", "field_8"),
            start=2,
        ):
            val = (getattr(self, attr) or "").strip()
            if val:
                out[idx] = val
        return out


def _recipient_field_1(rec: WapBlasterRecipient, default: str | None) -> str:
    if (rec.first_name or "").strip():
        return rec.first_name.strip()[:150]
    name = (rec.name or "").strip()
    if name:
        return name.split()[0][:150] if name else name[:150]
    if (default or "").strip():
        return default.strip()[:150]
    return "there"


def execute_wapblaster_bulk_send(
    db: Session,
    current_admin: Admin,
    payload: WapBlasterBulkSendPayload,
) -> dict[str, Any]:
    if not wapblaster_configured():
        raise HTTPException(status_code=503, detail="WapBlaster API is not configured")

    recipients = list(payload.recipients)
    if payload.dedupe:
        seen: set[str] = set()
        unique: list[WapBlasterRecipient] = []
        for rec in recipients:
            if rec.phone in seen:
                continue
            seen.add(rec.phone)
            unique.append(rec)
        recipients = unique

    global_fields = payload.global_fields()
    template_name = payload.template_name
    settings = get_settings()
    template_language = (payload.template_language or "").strip()
    if not template_language or template_language.lower() in {"en", "en-us"}:
        template_language = (settings.wapblaster_default_template_language or "en_US").strip() or "en_US"
    header_image = (payload.header_image or "").strip() or None
    if not header_image and (template_name or "").strip().lower() == "newone":
        raise HTTPException(
            status_code=422,
            detail="Template newone requires a public header_image URL. Upload an image in admin WhatsApp first.",
        )
    if header_image:
        validate_public_https_media_url(header_image)
    button_0 = (payload.button_0 or "").strip() or None

    if (template_name or "").strip().lower() == "newone":
        missing = [k for k in ("field_2", "field_3", "field_4", "field_5", "field_6", "field_7", "field_8") if not (getattr(payload, k) or "").strip()]
        if len(missing) >= 6:
            raise HTTPException(
                status_code=422,
                detail=(
                    "Template newone needs meaningful text in {{2}}–{{8}}, not repeated placeholders. "
                    "Match the approved Meta layout: enquiry details, course/batch info, and closing line."
                ),
            )

    results: list[dict[str, Any]] = []
    sent = 0
    failed = 0

    for rec in recipients:
        field_values = dict(global_fields)
        field_values[1] = _recipient_field_1(rec, payload.field_1_default)
        name_parts = (rec.name or "").strip().split(None, 1)
        contact_first = (rec.first_name or name_parts[0] if name_parts else "") or None
        contact_last = name_parts[1][:150] if len(name_parts) > 1 else None

        api_result = send_template_message(
            phone_number=rec.phone,
            template_name=template_name,
            template_language=template_language,
            field_values=field_values,
            header_image=header_image,
            button_0=button_0,
            contact_first_name=contact_first,
            contact_last_name=contact_last,
            contact_email=(rec.email or "").strip() or None,
        )
        if not api_result.ok and "template for the selected language" in (api_result.message or "").lower():
            fallback_lang = (settings.wapblaster_default_template_language or "en_US").strip() or "en_US"
            if template_language != fallback_lang:
                api_result = send_template_message(
                    phone_number=rec.phone,
                    template_name=template_name,
                    template_language=fallback_lang,
                    field_values=field_values,
                    header_image=header_image,
                    button_0=button_0,
                    contact_first_name=contact_first,
                    contact_last_name=contact_last,
                    contact_email=(rec.email or "").strip() or None,
                )
        delay_between_sends()

        if api_result.ok:
            sent += 1
            uid = None
            wamid = None
            provider_status = None
            if isinstance(api_result.data, dict):
                uid = api_result.data.get("contact_uid") or api_result.data.get("uid")
                wamid = api_result.data.get("wamid") or api_result.data.get("whatsapp_message_id")
                provider_status = api_result.data.get("status")
            upsert_wapblaster_contact_cache(
                db,
                phone=rec.phone,
                first_name=contact_first,
                last_name=contact_last,
                email=rec.email,
                contact_uid=str(uid) if uid else None,
                source="send",
            )
            results.append(
                {
                    "phone": rec.phone,
                    "success": True,
                    "provider_message_id": wamid,
                    "provider_status": provider_status,
                    "provider_note": api_result.message,
                    "error": None,
                    "status_code": api_result.status_code,
                }
            )
        else:
            failed += 1
            results.append(
                {
                    "phone": rec.phone,
                    "success": False,
                    "provider_message_id": None,
                    "error": api_result.message,
                    "status_code": api_result.status_code,
                }
            )

    audit_time = datetime.utcnow()
    dispatch_label = f"wapblaster template={template_name}"
    for rec, res in zip(recipients, results):
        status_label = "success" if res.get("success") else "failed"
        err = (res.get("error") or "")[:250]
        wamid = (res.get("provider_message_id") or "")[:120]
        pst = (res.get("provider_status") or "")[:32]
        details = (
            f"WapBlaster bulk {status_label}; {dispatch_label}; phone={rec.phone}; "
            f"wamid={wamid or 'na'}; provider_status={pst or 'na'}; error={err or 'na'}"
        )
        db.add(
            Audit(
                user_id=current_admin.id,
                file_id=rec.user_id,
                file_type="user" if rec.user_id else "external",
                activity="wapblaster_bulk_send",
                activity_details=details,
                activity_datetime=audit_time,
            )
        )
    db.commit()

    failures = [r for r in results if not r.get("success")]
    return {
        "total": len(recipients),
        "sent": sent,
        "failed": failed,
        "successes": [
            {
                "phone": item.get("phone"),
                "provider_message_id": item.get("provider_message_id"),
                "provider_status": item.get("provider_status"),
                "provider_note": item.get("provider_note"),
            }
            for item in results
            if item.get("success")
        ][:30],
        "failures": [
            {
                "phone": item.get("phone"),
                "error": item.get("error"),
                "status_code": item.get("status_code"),
            }
            for item in failures[:30]
        ],
    }


def default_wapblaster_templates() -> list[dict[str, Any]]:
    settings = get_settings()
    return [
        {
            "name": settings.wapblaster_default_template_name or "newone",
            "language": settings.wapblaster_default_template_language or "en_US",
            "body_variable_count": 8,
            "has_header_image": True,
            "has_website_button": True,
            "description": "Enquiry follow-up (Harish Critical Care Classes)",
            "field_hints": [
                {"index": 1, "label": "Recipient first name", "auto": True},
                {"index": 2, "label": "Detail line 1 (after “We appreciate your enquiry”)"},
                {"index": 3, "label": "Detail line 2"},
                {"index": 4, "label": "Detail line 3"},
                {"index": 5, "label": "Detail line 4"},
                {"index": 6, "label": "Detail line 5"},
                {"index": 7, "label": "Detail line 6"},
                {"index": 8, "label": "Line before sign-off (after “Thank you for the enquiry”)"},
            ],
            "fixed_lines": [
                "Hello {{1}}",
                "We appreciate your enquiry with us!",
                "(variables {{2}}–{{3}}, block, {{4}}–{{6}}, {{7}}, then closing)",
                "Thank you for the enquiry with us.",
                "{{8}}",
                "🙂 Thanks for taking a moment to read this message.",
                "Dr. Harish Mallapura Maheshwarappa",
            ],
        }
    ]