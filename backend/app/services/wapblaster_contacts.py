from __future__ import annotations

from datetime import datetime
from typing import Any, Literal

from sqlalchemy import func
from sqlalchemy.orm import Session

from app.models import (
    BatchMaster,
    User,
    WapBlasterContactCache,
    WhatsAppContactList,
    WhatsAppContactListEntry,
    WhatsAppWebhookEvent,
)
from app.services.registration import apply_batch_subscription_filter_to_users
from app.services.wapblaster import normalize_wapblaster_phone

ContactSource = Literal["students", "wapblaster_sync", "inbound_webhook", "upload"]


def upsert_wapblaster_contact_cache(
    db: Session,
    *,
    phone: str,
    first_name: str | None = None,
    last_name: str | None = None,
    email: str | None = None,
    contact_uid: str | None = None,
    source: str = "send",
) -> WapBlasterContactCache:
    try:
        key = normalize_wapblaster_phone(phone)
    except ValueError:
        key = "".join(c for c in phone if c.isdigit())
    now = datetime.utcnow()
    row = db.query(WapBlasterContactCache).filter(WapBlasterContactCache.phone == key).first()
    if not row:
        row = WapBlasterContactCache(phone=key, source=source, last_synced_at=now)
        db.add(row)
    if first_name:
        row.first_name = first_name[:150]
    if last_name:
        row.last_name = last_name[:150]
    if email:
        row.email = email[:255]
    if contact_uid:
        row.contact_uid = contact_uid[:64]
    if source:
        row.source = source[:32]
    row.last_synced_at = now
    return row


def import_students_into_wapblaster_cache(db: Session) -> dict[str, int]:
    """Copy registered students (with phone) into wapblaster_contact_cache for the admin list."""
    rows = db.query(User).filter(func.coalesce(User.contact_number, "") != "").all()
    imported = 0
    skipped = 0
    for user in rows:
        phone_raw = (user.contact_number or "").strip()
        try:
            phone = normalize_wapblaster_phone(phone_raw)
        except ValueError:
            skipped += 1
            continue
        name = (user.name or "").strip()
        parts = name.split(None, 1) if name else []
        first = parts[0] if parts else None
        last = parts[1] if len(parts) > 1 else None
        upsert_wapblaster_contact_cache(
            db,
            phone=phone,
            first_name=first,
            last_name=last,
            email=(user.email or "").strip() or None,
            source="import",
        )
        imported += 1
    db.commit()
    return {"imported": imported, "skipped": skipped}


def _display_name(first: str | None, last: str | None, fallback: str = "") -> str:
    parts = [p for p in [(first or "").strip(), (last or "").strip()] if p]
    if parts:
        return " ".join(parts)
    return fallback or "Contact"


def list_whatsapp_contacts_batch_summary(db: Session) -> list[dict[str, Any]]:
    """Active batches with count of students that have a non-empty phone (WhatsApp-eligible)."""
    rows = (
        db.query(BatchMaster)
        .filter(func.coalesce(BatchMaster.status, "") == "1")
        .order_by(BatchMaster.display_order.asc(), BatchMaster.name.asc())
        .all()
    )
    items: list[dict[str, Any]] = []
    for batch in rows:
        name = (batch.name or "").strip()
        if not name:
            continue
        query = db.query(User).filter(func.coalesce(User.contact_number, "") != "")
        query = apply_batch_subscription_filter_to_users(query, db, [name])
        items.append(
            {
                "batch_id": int(batch.id),
                "batch_name": name,
                "contact_count": int(query.count()),
            }
        )
    return items


def list_whatsapp_admin_contacts(
    db: Session,
    *,
    source: ContactSource,
    q: str | None = None,
    offset: int = 0,
    limit: int = 100,
    list_id: int | None = None,
    batch: str | None = None,
    approve: str | None = None,
) -> dict[str, Any]:
    limit = max(1, min(int(limit or 100), 500))
    offset = max(0, int(offset or 0))
    needle = (q or "").strip().lower()

    items: list[dict[str, Any]] = []
    total = 0

    if source == "students":
        query = db.query(User).filter(func.coalesce(User.contact_number, "") != "")
        batch_filter = (batch or "").strip()
        if batch_filter:
            query = apply_batch_subscription_filter_to_users(query, db, [batch_filter])
        if approve is not None and str(approve).strip() != "":
            query = query.filter(User.approve == str(approve).strip())
        if needle:
            like = f"%{needle}%"
            query = query.filter(
                func.lower(func.coalesce(User.name, "")).like(like)
                | func.lower(func.coalesce(User.email, "")).like(like)
                | func.lower(func.coalesce(User.contact_number, "")).like(like)
            )
        total = query.count()
        rows = query.order_by(User.id.desc()).offset(offset).limit(limit).all()
        for u in rows:
            phone_raw = (u.contact_number or "").strip()
            try:
                phone_norm = normalize_wapblaster_phone(phone_raw)
            except ValueError:
                continue
            items.append(
                {
                    "id": str(u.id),
                    "source": "students",
                    "user_id": u.id,
                    "phone": phone_norm,
                    "phone_display": phone_raw,
                    "name": (u.name or "").strip() or f"User #{u.id}",
                    "email": (u.email or "").strip() or None,
                    "subscription": (u.subscription or "").strip() or None,
                }
            )
    elif source == "wapblaster_sync":
        query = db.query(WapBlasterContactCache)
        if needle:
            like = f"%{needle}%"
            query = query.filter(
                func.lower(func.coalesce(WapBlasterContactCache.first_name, "")).like(like)
                | func.lower(func.coalesce(WapBlasterContactCache.last_name, "")).like(like)
                | func.lower(func.coalesce(WapBlasterContactCache.email, "")).like(like)
                | func.lower(WapBlasterContactCache.phone).like(like)
            )
        total = query.count()
        rows = query.order_by(WapBlasterContactCache.last_synced_at.desc()).offset(offset).limit(limit).all()
        for row in rows:
            items.append(
                {
                    "id": f"wb:{row.phone}",
                    "source": "wapblaster_sync",
                    "user_id": None,
                    "phone": row.phone,
                    "phone_display": row.phone,
                    "name": _display_name(row.first_name, row.last_name, row.phone),
                    "email": (row.email or "").strip() or None,
                    "contact_uid": (row.contact_uid or "").strip() or None,
                    "last_synced_at": row.last_synced_at.isoformat() if row.last_synced_at else None,
                }
            )
    elif source == "upload":
        if list_id is None:
            raise ValueError("list_id is required for upload source")
        parent = db.query(WhatsAppContactList).filter(WhatsAppContactList.id == int(list_id)).first()
        if not parent:
            raise ValueError("Contact list not found")
        query = db.query(WhatsAppContactListEntry).filter(WhatsAppContactListEntry.list_id == int(list_id))
        if needle:
            like = f"%{needle}%"
            query = query.filter(
                func.lower(func.coalesce(WhatsAppContactListEntry.name, "")).like(like)
                | func.lower(func.coalesce(WhatsAppContactListEntry.email, "")).like(like)
                | func.lower(WhatsAppContactListEntry.phone).like(like)
            )
        total = query.count()
        rows = query.order_by(WhatsAppContactListEntry.id.asc()).offset(offset).limit(limit).all()
        for row in rows:
            items.append(
                {
                    "id": f"up:{list_id}:{row.id}",
                    "source": "upload",
                    "list_id": int(list_id),
                    "user_id": None,
                    "phone": row.phone,
                    "phone_display": row.phone,
                    "name": (row.name or "").strip()
                    or _display_name(row.first_name, row.last_name, row.phone),
                    "email": (row.email or "").strip() or None,
                    "list_title": parent.title,
                }
            )
    elif source == "inbound_webhook":
        subq = (
            db.query(
                WhatsAppWebhookEvent.phone.label("phone"),
                func.max(WhatsAppWebhookEvent.created_at).label("last_at"),
                func.max(WhatsAppWebhookEvent.user_id).label("user_id"),
            )
            .filter(func.coalesce(WhatsAppWebhookEvent.phone, "") != "")
            .group_by(WhatsAppWebhookEvent.phone)
            .subquery()
        )
        query = db.query(subq.c.phone, subq.c.last_at, subq.c.user_id)
        if needle:
            like = f"%{needle}%"
            query = query.filter(func.lower(subq.c.phone).like(like))
        total = query.count()
        rows = query.order_by(subq.c.last_at.desc()).offset(offset).limit(limit).all()
        user_ids = {int(r.user_id) for r in rows if r.user_id}
        users_by_id: dict[int, User] = {}
        if user_ids:
            for u in db.query(User).filter(User.id.in_(list(user_ids))).all():
                users_by_id[u.id] = u
        for phone_raw, last_at, user_id in rows:
            phone_raw = (phone_raw or "").strip()
            try:
                phone_norm = normalize_wapblaster_phone(phone_raw)
            except ValueError:
                phone_norm = "".join(c for c in phone_raw if c.isdigit())
            name = phone_raw
            email = None
            if user_id and int(user_id) in users_by_id:
                u = users_by_id[int(user_id)]
                name = (u.name or "").strip() or name
                email = (u.email or "").strip() or None
            items.append(
                {
                    "id": f"in:{phone_norm}",
                    "source": "inbound_webhook",
                    "user_id": int(user_id) if user_id else None,
                    "phone": phone_norm,
                    "phone_display": phone_raw,
                    "name": name,
                    "email": email,
                    "last_inbound_at": last_at.isoformat() if last_at else None,
                }
            )
    else:
        raise ValueError(f"Unknown contact source: {source}")

    out: dict[str, Any] = {"total": total, "items": items, "source": source, "offset": offset, "limit": limit}
    if list_id is not None:
        out["list_id"] = int(list_id)
    return out