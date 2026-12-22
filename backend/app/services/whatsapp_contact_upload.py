from __future__ import annotations

import csv
import io
import re
from dataclasses import dataclass
from datetime import datetime
from typing import Any, BinaryIO

from fastapi import HTTPException, UploadFile
from openpyxl import load_workbook
from sqlalchemy import func
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.models import Admin, WhatsAppContactList, WhatsAppContactListEntry
from app.services.wapblaster import normalize_wapblaster_phone

_PHONE_HEADER = re.compile(r"phone|mobile|contact|whatsapp|number", re.I)
_NAME_HEADER = re.compile(r"^name$|full.?name|contact.?name", re.I)
_FIRST_HEADER = re.compile(r"first.?name|fname", re.I)
_LAST_HEADER = re.compile(r"last.?name|lname", re.I)
_EMAIL_HEADER = re.compile(r"email|e-mail", re.I)
_OPTIN_HEADER = re.compile(r"opt.?in|marketing|consent|subscribed", re.I)


@dataclass
class ParsedUploadRow:
    phone: str
    name: str | None = None
    first_name: str | None = None
    last_name: str | None = None
    email: str | None = None


def _norm_header(cell: str | None) -> str:
    return re.sub(r"[^a-z0-9]+", " ", (cell or "").strip().lower()).strip()


def _classify_header(header: str) -> str | None:
    h = _norm_header(header)
    if not h:
        return None
    compact = h.replace(" ", "")
    if _PHONE_HEADER.search(compact) or h in {"phone", "mobile", "contact number", "whatsapp"}:
        return "phone"
    if _EMAIL_HEADER.search(h):
        return "email"
    if _FIRST_HEADER.search(h):
        return "first_name"
    if _LAST_HEADER.search(h):
        return "last_name"
    if _NAME_HEADER.search(h) or h == "name":
        return "name"
    if h in {"phone number", "whatsapp number", "wa id", "wa_id"}:
        return "phone"
    if _OPTIN_HEADER.search(h):
        return "opt_in"
    return None


def _row_dict_from_cells(headers: list[str], values: list[Any]) -> dict[str, str]:
    out: dict[str, str] = {}
    for i, raw_h in enumerate(headers):
        kind = _classify_header(str(raw_h or ""))
        if not kind:
            continue
        val = values[i] if i < len(values) else ""
        if val is None:
            val = ""
        text = str(val).strip()
        if text:
            out[kind] = text
    return out


def _parse_row_dict(data: dict[str, str]) -> ParsedUploadRow | None:
    opt = (data.get("opt_in") or "").strip().lower()
    if opt in {"no", "0", "false", "n"}:
        return None
    phone_raw = data.get("phone", "")
    if not phone_raw:
        return None
    try:
        phone = normalize_wapblaster_phone(phone_raw)
    except ValueError:
        return None
    name = data.get("name")
    first = data.get("first_name")
    last = data.get("last_name")
    if name and not first:
        parts = name.split(None, 1)
        first = parts[0]
        last = parts[1] if len(parts) > 1 else last
    display = name or " ".join(p for p in [first, last] if p) or None
    return ParsedUploadRow(
        phone=phone,
        name=display,
        first_name=first,
        last_name=last,
        email=data.get("email"),
    )


def _parse_csv_stream(stream: BinaryIO) -> list[ParsedUploadRow]:
    text = io.TextIOWrapper(stream, encoding="utf-8-sig", errors="replace")
    reader = csv.reader(text)
    rows = list(reader)
    if not rows:
        return []
    headers = [str(c) for c in rows[0]]
    header_kinds = {_classify_header(h) for h in headers}
    start = 0
    if "phone" not in header_kinds:
        # No header row — first column phone, optional second name
        parsed: list[ParsedUploadRow] = []
        for row in rows:
            if not row:
                continue
            pr = _parse_row_dict({"phone": str(row[0]), "name": str(row[1]) if len(row) > 1 else ""})
            if pr:
                parsed.append(pr)
        return parsed
    start = 1
    parsed = []
    for row in rows[start:]:
        if not any(str(c).strip() for c in row):
            continue
        data = _row_dict_from_cells(headers, row)
        pr = _parse_row_dict(data)
        if pr:
            parsed.append(pr)
    return parsed


def _parse_xlsx_stream(stream: BinaryIO) -> list[ParsedUploadRow]:
    wb = load_workbook(stream, read_only=True, data_only=True)
    sheet = wb.active
    rows_iter = sheet.iter_rows(values_only=True)
    try:
        first = next(rows_iter)
    except StopIteration:
        return []
    headers = [str(c or "") for c in first]
    header_kinds = {_classify_header(h) for h in headers}
    parsed: list[ParsedUploadRow] = []
    if "phone" not in header_kinds:
        all_rows = [first]
        all_rows.extend(rows_iter)
        for row in all_rows:
            if not row:
                continue
            pr = _parse_row_dict(
                {"phone": str(row[0] or ""), "name": str(row[1] or "") if len(row) > 1 else ""}
            )
            if pr:
                parsed.append(pr)
        return parsed
    for row in rows_iter:
        if not row or not any(str(c or "").strip() for c in row):
            continue
        data = _row_dict_from_cells(headers, list(row))
        pr = _parse_row_dict(data)
        if pr:
            parsed.append(pr)
    return parsed


def parse_contact_upload_file(file: UploadFile) -> list[ParsedUploadRow]:
    filename = (file.filename or "").lower()
    raw = file.file.read()
    if not raw:
        raise HTTPException(status_code=400, detail="Empty file")
    if len(raw) > 8 * 1024 * 1024:
        raise HTTPException(status_code=400, detail="File must be 8MB or smaller")
    stream = io.BytesIO(raw)
    if filename.endswith(".xlsx"):
        return _parse_xlsx_stream(stream)
    if filename.endswith(".csv"):
        return _parse_csv_stream(stream)
    # Try CSV first, then XLSX by magic
    if raw[:2] == b"PK":
        stream.seek(0)
        return _parse_xlsx_stream(stream)
    stream.seek(0)
    return _parse_csv_stream(stream)


def list_title_for_upload(db: Session, now: datetime | None = None) -> str:
    """Each file upload becomes its own section: Upload 1, Upload 2, …"""
    _ = now  # reserved for tests / future subtitle
    existing = int(db.query(func.count(WhatsAppContactList.id)).scalar() or 0)
    return f"Upload {existing + 1}"


def import_contact_upload(
    db: Session,
    admin: Admin,
    file: UploadFile,
) -> dict[str, Any]:
    settings = get_settings()
    rows = parse_contact_upload_file(file)
    if not rows:
        raise HTTPException(status_code=400, detail="No valid phone numbers found in file")
    if len(rows) > settings.whatsapp_contact_upload_max_rows:
        raise HTTPException(
            status_code=400,
            detail=f"Too many rows (max {settings.whatsapp_contact_upload_max_rows})",
        )

    seen: set[str] = set()
    unique: list[ParsedUploadRow] = []
    for row in rows:
        if row.phone in seen:
            continue
        seen.add(row.phone)
        unique.append(row)

    now = datetime.utcnow()
    contact_list = WhatsAppContactList(
        title=list_title_for_upload(db, now),
        original_filename=(file.filename or "")[:255] or None,
        admin_id=admin.id,
        contact_count=len(unique),
        created_at=now,
    )
    db.add(contact_list)
    db.flush()

    for row in unique:
        db.add(
            WhatsAppContactListEntry(
                list_id=contact_list.id,
                phone=row.phone,
                name=(row.name or "")[:255] or None,
                first_name=(row.first_name or "")[:150] or None,
                last_name=(row.last_name or "")[:150] or None,
                email=(row.email or "")[:255] or None,
            )
        )
    db.commit()
    db.refresh(contact_list)

    return {
        "id": contact_list.id,
        "title": contact_list.title,
        "original_filename": contact_list.original_filename,
        "contact_count": contact_list.contact_count,
        "created_at": contact_list.created_at.isoformat() if contact_list.created_at else None,
        "skipped_duplicates": len(rows) - len(unique),
    }


def serialize_contact_lists(db: Session) -> list[dict[str, Any]]:
    rows = db.query(WhatsAppContactList).order_by(WhatsAppContactList.created_at.desc()).all()
    ordered_asc = sorted(rows, key=lambda r: (r.created_at or datetime.min, r.id))
    sequence_by_id = {row.id: idx + 1 for idx, row in enumerate(ordered_asc)}
    return [
        {
            "id": row.id,
            "title": row.title,
            "upload_number": sequence_by_id.get(row.id),
            "original_filename": row.original_filename,
            "contact_count": int(row.contact_count or 0),
            "created_at": row.created_at.isoformat() if row.created_at else None,
        }
        for row in rows
    ]