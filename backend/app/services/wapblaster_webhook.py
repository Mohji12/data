from __future__ import annotations

import hashlib
import hmac
import json
import logging
from datetime import datetime
from typing import Any

from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import WhatsAppWebhookEvent
from app.services.wapblaster import normalize_wapblaster_phone
from app.services.wapblaster_contacts import upsert_wapblaster_contact_cache
from app.services.whatsapp_webhook import _find_user_id_by_phone

logger = logging.getLogger(__name__)


def verify_wapblaster_signature(body: bytes, signature_header: str) -> bool:
    settings = get_settings()
    secret = (settings.wapblaster_access_token or "").strip()
    if not secret:
        logger.warning("WAPBLASTER_ACCESS_TOKEN not set — skipping webhook signature verification")
        return True
    raw = (signature_header or "").strip()
    if not raw.startswith("sha256="):
        return False
    expected = raw[7:]
    digest = hmac.new(secret.encode("utf-8"), body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(digest, expected)


def process_wapblaster_webhook(db: Session, payload: dict[str, Any]) -> dict[str, Any]:
    contact = payload.get("contact") if isinstance(payload.get("contact"), dict) else {}
    message = payload.get("message") if isinstance(payload.get("message"), dict) else {}
    phone_raw = str(contact.get("phone_number") or "").strip()
    phone_norm: str | None = None
    if phone_raw:
        try:
            phone_norm = normalize_wapblaster_phone(phone_raw)
        except ValueError:
            phone_norm = "".join(c for c in phone_raw if c.isdigit()) or None

    if phone_norm:
        upsert_wapblaster_contact_cache(
            db,
            phone=phone_norm,
            first_name=str(contact.get("first_name") or "") or None,
            last_name=str(contact.get("last_name") or "") or None,
            email=str(contact.get("email") or "") or None,
            contact_uid=str(contact.get("uid") or "") or None,
            source="webhook",
        )

    user_id = _find_user_id_by_phone(db, phone_norm) if phone_norm else None
    event_kind = "wapblaster_message"
    if message.get("status"):
        event_kind = "wapblaster_status"
    elif message.get("is_new_message") is False:
        event_kind = "wapblaster_update"

    db.add(
        WhatsAppWebhookEvent(
            event_kind=event_kind,
            field="wapblaster",
            phone=phone_norm or phone_raw or None,
            wa_message_id=str(message.get("whatsapp_message_id") or "")[:128] or None,
            event_status=str(message.get("status") or "")[:64] or None,
            user_id=user_id,
            payload=json.dumps(payload, ensure_ascii=False)[:65000],
            created_at=datetime.utcnow(),
        )
    )
    db.commit()
    return {"status": "ok"}