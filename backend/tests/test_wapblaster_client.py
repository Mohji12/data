from __future__ import annotations

import json
from unittest.mock import MagicMock, patch

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.models import User, WapBlasterContactCache, WhatsAppWebhookEvent
from app.services.wapblaster import (
    _parse_response,
    normalize_wapblaster_phone,
    send_template_message,
    wapblaster_configured,
)
from app.services.wapblaster_contacts import list_whatsapp_admin_contacts, upsert_wapblaster_contact_cache


def test_normalize_wapblaster_phone_india_ten_digits():
    assert normalize_wapblaster_phone("9876543210") == "919876543210"


def test_normalize_wapblaster_phone_rejects_short():
    with pytest.raises(ValueError):
        normalize_wapblaster_phone("123")


def test_parse_response_success():
    res = _parse_response(
        json.dumps({"result": "success", "message": "ok", "data": {"id": 1}}),
        200,
    )
    assert res.ok is True
    assert res.message == "ok"
    assert res.data == {"id": 1}


def test_parse_response_failure():
    res = _parse_response(
        json.dumps({"result": "failed", "message": "Invalid Token", "data": []}),
        200,
    )
    assert res.ok is False
    assert "Invalid" in res.message


@patch("app.services.wapblaster.get_settings")
def test_wapblaster_configured(mock_settings):
    mock_settings.return_value = MagicMock(wapblaster_access_token="tok", wapblaster_vendor_uid="uid")
    assert wapblaster_configured() is True
    mock_settings.return_value = MagicMock(wapblaster_access_token="", wapblaster_vendor_uid="uid")
    assert wapblaster_configured() is False


@patch("app.services.wapblaster._request")
def test_send_template_message_builds_fields(mock_request):
    mock_request.return_value = MagicMock(ok=True, message="sent", data={}, status_code=200)
    send_template_message(
        phone_number="919876543210",
        template_name="newone",
        template_language="en",
        field_values={1: "Ali", 2: "Line two"},
        header_image="https://example.com/a.jpg",
        button_0="path",
    )
    body = mock_request.call_args[0][2]
    assert body["phone_number"] == "919876543210"
    assert body["template_name"] == "newone"
    assert body["field_1"] == "Ali"
    assert body["field_2"] == "Line two"
    assert body["header_image"] == "https://example.com/a.jpg"
    assert body["button_0"] == "path"


@pytest.fixture()
def contact_db():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    User.__table__.create(bind=engine, checkfirst=True)
    WapBlasterContactCache.__table__.create(bind=engine, checkfirst=True)
    WhatsAppWebhookEvent.__table__.create(bind=engine, checkfirst=True)
    Session = sessionmaker(bind=engine)
    db = Session()
    try:
        db.add(
            User(
                id=1,
                name="Test User",
                email="t@example.com",
                contact_number="9876543210",
                password="x",
            )
        )
        db.add(
            WapBlasterContactCache(
                phone="919911111111",
                first_name="WB",
                last_name="One",
                source="send",
            )
        )
        db.add(
            WhatsAppWebhookEvent(
                event_kind="message",
                phone="919922222222",
                payload="{}",
                user_id=1,
            )
        )
        db.commit()
        yield db
    finally:
        db.close()


def test_list_contacts_students(contact_db):
    out = list_whatsapp_admin_contacts(contact_db, source="students", q=None, offset=0, limit=50)
    assert out["total"] == 1
    assert out["items"][0]["phone"] == "919876543210"


def test_list_contacts_wapblaster_cache(contact_db):
    out = list_whatsapp_admin_contacts(contact_db, source="wapblaster_sync", q=None, offset=0, limit=50)
    assert out["total"] == 1
    assert "WB" in out["items"][0]["name"]


def test_list_contacts_inbound(contact_db):
    out = list_whatsapp_admin_contacts(contact_db, source="inbound_webhook", q=None, offset=0, limit=50)
    assert out["total"] == 1
    assert out["items"][0]["user_id"] == 1


def test_upsert_contact_cache(contact_db):
    upsert_wapblaster_contact_cache(contact_db, phone="919900000000", first_name="New", source="webhook")
    contact_db.commit()
    row = contact_db.query(WapBlasterContactCache).filter_by(phone="919900000000").first()
    assert row is not None
    assert row.first_name == "New"