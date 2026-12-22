from __future__ import annotations

from datetime import datetime
from typing import Literal

from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session
from pydantic import BaseModel

from app.admin_security import get_current_admin, require_admin_type
from app.core.config import get_settings
from app.core.job_queue import enqueue_wapblaster_bulk, enqueue_whatsapp_bulk, get_job_status
from app.core.redis_client import redis_enabled
from app.db import get_db
from app.models import Admin, Audit, Option
from app.services.access import get_option_value
from app.services.uploads import resolve_reachable_whatsapp_image_public_url, save_whatsapp_image
from app.services.wapblaster import create_contact, get_account, wapblaster_configured
from app.services.wapblaster_bulk_dispatch import (
    WapBlasterBulkSendPayload,
    default_wapblaster_templates,
    execute_wapblaster_bulk_send,
)
from app.services.wapblaster_contacts import (
    import_students_into_wapblaster_cache,
    list_whatsapp_admin_contacts,
    list_whatsapp_contacts_batch_summary,
    upsert_wapblaster_contact_cache,
)
from app.services.whatsapp_contact_upload import import_contact_upload, serialize_contact_lists
from app.services.whatsapp_bulk_dispatch import (
    BulkRecipient,
    WhatsAppBulkSendPayload,
    execute_whatsapp_bulk_send,
)

__all__ = ["BulkRecipient", "WhatsAppBulkSendPayload"]

router = APIRouter(prefix="/admin/whatsapp", tags=["admin-whatsapp"], dependencies=[Depends(get_current_admin)])


class WhatsAppLogPayload(BaseModel):
    user_id: int
    message: str


@router.post("/log")
def log_whatsapp_message(
    payload: WhatsAppLogPayload,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin),
):
    """Logs that an admin attempted to send a WhatsApp message to a user."""
    audit = Audit(
        user_id=current_admin.id,
        file_id=payload.user_id,
        file_type="user",
        activity="whatsapp_send_attempt",
        activity_details=f"Manual WhatsApp attempt: {payload.message[:200]}...",
        activity_datetime=datetime.utcnow(),
    )
    db.add(audit)
    db.commit()
    return {"status": "ok"}


class WhatsAppTemplatePayload(BaseModel):
    template: str
    auto_reply_on_inbound: bool | None = None


@router.get("/template")
def get_whatsapp_template(db: Session = Depends(get_db)):
    """Fetches the global WhatsApp message template from options."""
    settings = get_settings()
    opt = db.query(Option).filter(Option.option_name == "whatsapp_default_template").first()
    auto_reply = get_option_value(db, "whatsapp_auto_reply_on_inbound")
    auto_reply_enabled = True
    if auto_reply is not None and str(auto_reply).strip() != "":
        auto_reply_enabled = auto_reply in {"1", "true", "yes", "on"}
    return {
        "template": opt.option_value if opt else "Hello! This is from Harish Critical Care Classes.",
        "default_template_name": settings.whatsapp_default_template_name,
        "default_template_language": settings.whatsapp_default_template_language,
        "custom_message_template_name": settings.whatsapp_custom_message_template_name,
        "custom_message_template_language": settings.whatsapp_custom_message_template_language,
        "auto_reply_on_inbound": auto_reply_enabled,
        "wapblaster_configured": wapblaster_configured(),
        "wapblaster_default_template_name": settings.wapblaster_default_template_name,
        "wapblaster_default_template_language": settings.wapblaster_default_template_language,
        "meta_configured": bool(settings.whatsapp_api_key and settings.whatsapp_phone_number_id),
        "api_public_base_url": (
            settings.api_public_base_url
            if (settings.api_public_base_url or "").lower().startswith("https://")
            else None
        ),
    }


@router.post("/template")
def save_whatsapp_template(payload: WhatsAppTemplatePayload, db: Session = Depends(get_db)):
    """Saves the global WhatsApp message template to options."""
    opt = db.query(Option).filter(Option.option_name == "whatsapp_default_template").first()
    if not opt:
        opt = Option(option_name="whatsapp_default_template", option_value=payload.template)
        db.add(opt)
    else:
        opt.option_value = payload.template
    if payload.auto_reply_on_inbound is not None:
        ar_name = "whatsapp_auto_reply_on_inbound"
        ar = db.query(Option).filter(Option.option_name == ar_name).first()
        val = "1" if payload.auto_reply_on_inbound else "0"
        if ar:
            ar.option_value = val
        else:
            db.add(Option(option_name=ar_name, option_value=val))
    db.commit()
    from app.services.cache import invalidate_option_cache

    invalidate_option_cache("whatsapp_default_template")
    invalidate_option_cache("whatsapp_auto_reply_on_inbound")
    return {"status": "ok"}


@router.post("/upload-image")
async def upload_whatsapp_image(request: Request, file: UploadFile = File(...)) -> dict:
    """Store an image on the server for WhatsApp campaigns (max 5MB, JPG/PNG/WEBP)."""
    import logging

    log = logging.getLogger(__name__)
    try:
        saved = save_whatsapp_image(file)
    except HTTPException:
        raise
    except Exception as exc:
        log.exception("WhatsApp image upload failed")
        raise HTTPException(status_code=500, detail=f"Image upload failed: {exc}") from exc
    if saved.storage == "cloudinary" and saved.public_url:
        from app.services.uploads import validate_public_https_media_url

        validate_public_https_media_url(saved.public_url)
        return {
            "filename": saved.filename,
            "relative_path": saved.relative_path,
            "public_url": saved.public_url,
            "public_url_reachable": True,
            "public_url_candidates": [saved.public_url],
            "storage": "cloudinary",
        }

    relative_path = saved.relative_path or f"/upload/whatsapp/{saved.filename}"
    public_url, reachable, candidates = resolve_reachable_whatsapp_image_public_url(saved.filename, request)
    out: dict = {
        "filename": saved.filename,
        "relative_path": relative_path,
        "public_url": public_url,
        "public_url_reachable": reachable,
        "public_url_candidates": candidates,
        "storage": "disk",
    }
    if not reachable:
        out["hint"] = (
            "File is on this EC2 server under backend/uploads/whatsapp/, but the public URL returned 404. "
            "Ensure nginx proxies /upload/whatsapp/ to uvicorn on this host, or set "
            "WHATSAPP_MEDIA_PUBLIC_BASE_URL to the HTTPS host you use in the browser (e.g. https://new.harishcriticalcareclasses.com). "
            "Or set WHATSAPP_HEADER_USE_CLOUDINARY=true to host images on Cloudinary."
        )
    return out


@router.post("/bulk-send", dependencies=[Depends(require_admin_type("techadmin"))])
def bulk_send_whatsapp(
    payload: WhatsAppBulkSendPayload,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin),
):
    settings = get_settings()
    if not settings.whatsapp_api_key or not settings.whatsapp_phone_number_id:
        raise HTTPException(status_code=503, detail="WhatsApp API is not configured")

    if redis_enabled():
        job = enqueue_whatsapp_bulk(current_admin.id, payload.model_dump(mode="json"))
        if job is not None:
            return {
                "status": "queued",
                "job_id": job.id,
                "total": len(payload.recipients),
            }

    return execute_whatsapp_bulk_send(db, current_admin, payload)


@router.get("/jobs/{job_id}", dependencies=[Depends(require_admin_type("techadmin"))])
def whatsapp_job_status(job_id: str) -> dict:
    status = get_job_status(job_id)
    if status is None:
        raise HTTPException(status_code=404, detail="Job not found or Redis unavailable")
    return status


@router.get("/wapblaster/status")
def wapblaster_status():
    configured = wapblaster_configured()
    out: dict = {
        "configured": configured,
        "account": None,
        "account_unavailable": False,
        "error": None,
    }
    settings = get_settings()
    out["api_public_base_url"] = (
        settings.api_public_base_url
        if (settings.api_public_base_url or "").lower().startswith("https://")
        else None
    )
    if not configured:
        return out
    # Optional usage/plan endpoint — often missing on WapBlaster (HTML 404); send API still works.
    result = get_account()
    if result.ok:
        out["account"] = result.data
        return out
    if result.status_code == 401 or "invalid token" in (result.message or "").lower():
        out["error"] = "Invalid access token — check WAPBLASTER_ACCESS_TOKEN"
        return out
    out["account_unavailable"] = True
    return out


@router.get("/wapblaster/templates")
def wapblaster_templates():
    return {"items": default_wapblaster_templates()}


@router.get("/contact-lists")
def whatsapp_contact_lists(db: Session = Depends(get_db)):
    """All uploaded contact lists (newest first), each with timestamp title."""
    return {"items": serialize_contact_lists(db)}


_TEMPLATE_CSV = Path(__file__).resolve().parent.parent.parent / "templates" / "whatsapp_contact_upload_template.csv"


@router.get("/contact-lists/template.csv")
def whatsapp_contact_list_template_csv():
    """Meta-aligned CSV template for contact uploads (phone + opt-in columns)."""
    if not _TEMPLATE_CSV.is_file():
        raise HTTPException(status_code=404, detail="Template file not found")
    return FileResponse(
        path=_TEMPLATE_CSV,
        media_type="text/csv",
        filename="whatsapp-contact-upload-template.csv",
    )


@router.post("/contact-lists/upload", dependencies=[Depends(require_admin_type("techadmin"))])
async def whatsapp_contact_list_upload(
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin),
):
    """Import CSV/XLSX; each upload creates a new dated contact list section."""
    return import_contact_upload(db, current_admin, file)


@router.get("/contacts/batches")
def whatsapp_contacts_batches(db: Session = Depends(get_db)):
    """Batch list with student contact counts for WhatsApp admin."""
    return {"items": list_whatsapp_contacts_batch_summary(db)}


@router.get("/contacts")
def whatsapp_admin_contacts(
    source: Literal["students", "wapblaster_sync", "inbound_webhook", "upload"] = Query(...),
    list_id: int | None = Query(None, description="Required when source=upload"),
    batch: str | None = Query(None, description="batch_master.name when source=students"),
    approve: str | None = Query(None, description="User.approve when source=students"),
    q: str | None = Query(None),
    offset: int = Query(0, ge=0),
    limit: int = Query(100, ge=1, le=500),
    db: Session = Depends(get_db),
):
    try:
        return list_whatsapp_admin_contacts(
            db,
            source=source,
            q=q,
            offset=offset,
            limit=limit,
            list_id=list_id,
            batch=batch,
            approve=approve,
        )
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc


class WapBlasterSyncContactPayload(BaseModel):
    user_id: int | None = None
    phone: str
    first_name: str | None = None
    last_name: str | None = None
    email: str | None = None


@router.post("/wapblaster/cache-import-students", dependencies=[Depends(require_admin_type("techadmin"))])
def wapblaster_cache_import_students(db: Session = Depends(get_db)):
    """
    WapBlaster has no public list-contacts API. This copies students with phones into the
    local cache so they appear under WapBlaster contacts for selection and send.
    """
    return import_students_into_wapblaster_cache(db)


@router.post("/wapblaster/sync-contact", dependencies=[Depends(require_admin_type("techadmin"))])
def wapblaster_sync_contact(
    payload: WapBlasterSyncContactPayload,
    db: Session = Depends(get_db),
):
    if not wapblaster_configured():
        raise HTTPException(status_code=503, detail="WapBlaster API is not configured")
    result = create_contact(
        phone_number=payload.phone,
        first_name=payload.first_name,
        last_name=payload.last_name,
        email=payload.email,
        language_code="en",
    )
    if not result.ok:
        raise HTTPException(status_code=502, detail=result.message)
    uid = None
    if isinstance(result.data, dict):
        uid = result.data.get("contact_uid") or result.data.get("uid")
    row = upsert_wapblaster_contact_cache(
        db,
        phone=payload.phone,
        first_name=payload.first_name,
        last_name=payload.last_name,
        email=payload.email,
        contact_uid=str(uid) if uid else None,
        source="create",
    )
    db.commit()
    return {"status": "ok", "phone": row.phone, "contact_uid": row.contact_uid}


@router.post("/wapblaster/bulk-send", dependencies=[Depends(require_admin_type("techadmin"))])
def wapblaster_bulk_send(
    payload: WapBlasterBulkSendPayload,
    db: Session = Depends(get_db),
    current_admin: Admin = Depends(get_current_admin),
):
    if not wapblaster_configured():
        raise HTTPException(status_code=503, detail="WapBlaster API is not configured")

    if redis_enabled():
        job = enqueue_wapblaster_bulk(current_admin.id, payload.model_dump(mode="json"))
        if job is not None:
            return {
                "status": "queued",
                "job_id": job.id,
                "total": len(payload.recipients),
            }

    return execute_wapblaster_bulk_send(db, current_admin, payload)
