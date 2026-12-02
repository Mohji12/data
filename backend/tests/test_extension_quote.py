"""Paid per-user extension quotes."""

from __future__ import annotations

from datetime import datetime, timedelta

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.models import (
    Package,
    RegistrationPaymentTxn,
    User,
    UserAccessGrant,
    UserExtensionQuote,
    UserPackagePayment,
    UserSubscription,
)
from app.services.access import get_extension_offer
from app.services.extension_quote import calculate_quote_pricing, create_extension_quote
from app.services.payments import _apply_registration_payment_success, init_extension_payment


def _session():
    engine = create_engine("sqlite+pysqlite:///:memory:", future=True)
    User.__table__.create(bind=engine)
    Package.__table__.create(bind=engine)
    UserSubscription.__table__.create(bind=engine)
    UserAccessGrant.__table__.create(bind=engine)
    UserExtensionQuote.__table__.create(bind=engine)
    RegistrationPaymentTxn.__table__.create(bind=engine)
    UserPackagePayment.__table__.create(bind=engine)
    return sessionmaker(bind=engine, autocommit=False, autoflush=False)()


def test_pro_rata_pricing():
    db = _session()
    pkg = Package(name="Batch 15", total_amount=18000, gross_amount=15254, gst_percentage=18, duration_months=6)
    db.add(pkg)
    db.commit()
    user = User(
        email="u@ex.com",
        password="x",
        name="U",
        subscription="Batch 15",
        package_id=pkg.id,
        payment_status="Credit",
        approve="1",
        total_amount=18000,
        gross_amount=15254,
        gst_percentage=18,
    )
    db.add(user)
    db.commit()
    p = calculate_quote_pricing(db, user, 15)
    assert p["extension_days"] == 15
    assert p["amount_inr"] > 0
    assert p["amount_inr"] < 18000
    db.close()


def test_pending_quote_shows_in_extension_offer(monkeypatch):
    db = _session()
    pkg = Package(name="P", total_amount=10000, duration_months=6)
    db.add(pkg)
    db.commit()
    user = User(
        email="q@ex.com",
        password="x",
        subscription="Batch 15",
        package_id=pkg.id,
        payment_status="Credit",
        approve="1",
        total_amount=10000,
    )
    db.add(user)
    db.commit()
    create_extension_quote(db, user, features=["video"], extension_days=10, amount_inr=None, note=None, admin_id=1)
    monkeypatch.setattr("app.services.payments.try_finalize_pending_extension_payment", lambda _db, _u: None)
    offer = get_extension_offer(db, user)
    assert offer["enabled"] is True
    assert offer["offer_type"] == "admin_quote"
    assert offer["extension_days"] == 10
    db.close()


def test_payment_fulfillment_creates_grants():
    db = _session()
    pkg = Package(name="P", total_amount=12000, duration_months=6)
    db.add(pkg)
    db.commit()
    user = User(
        email="pay@ex.com",
        password="x",
        subscription="Batch 15",
        package_id=pkg.id,
        payment_status="Credit",
        approve="1",
        total_amount=12000,
    )
    db.add(user)
    db.commit()
    quote = create_extension_quote(
        db, user, features=["mock"], extension_days=7, amount_inr=500, note="test", admin_id=1
    )
    txn = RegistrationPaymentTxn(
        request_id="extq_test",
        user_id=user.id,
        batch_slug="batch_15",
        package_id=pkg.id,
        extension_quote_id=quote.id,
        amount=500,
        gateway="extension",
        gateway_status="created",
        is_finalized="0",
    )
    db.add(txn)
    db.commit()
    paid_at = datetime.utcnow()
    _apply_registration_payment_success(
        db,
        txn=txn,
        user=user,
        order_id="ord_1",
        payment_id="pay_1",
        signature="",
        raw_payload={},
        source="test",
    )
    db.refresh(quote)
    assert quote.status == "paid"
    assert quote.access_end_at and quote.access_end_at >= paid_at + timedelta(days=6)
    grants = db.query(UserAccessGrant).filter(UserAccessGrant.user_id == user.id).all()
    assert len(grants) == 1
    assert grants[0].feature == "mock"
    db.close()


def test_init_extension_payment_uses_quote_amount(monkeypatch):
    db = _session()
    pkg = Package(name="P", total_amount=9000, duration_months=6)
    db.add(pkg)
    db.commit()
    user = User(
        email="init@ex.com",
        password="x",
        subscription="Batch 15",
        package_id=pkg.id,
        payment_status="Credit",
        approve="1",
        total_amount=9000,
    )
    db.add(user)
    db.commit()
    quote = create_extension_quote(
        db, user, features=["video"], extension_days=5, amount_inr=333, note=None, admin_id=1
    )
    monkeypatch.setattr("app.services.payments.try_finalize_pending_extension_payment", lambda _db, _u: None)
    out = init_extension_payment(db, user)
    assert out["offer_type"] == "admin_quote"
    assert out["amount"] == 333
    assert out["extension_days"] == 5
    txn = db.query(RegistrationPaymentTxn).filter(RegistrationPaymentTxn.request_id == out["request_id"]).first()
    assert txn.extension_quote_id == quote.id
    db.close()


def test_free_manual_grant_unchanged():
    """Admin instant grants still set end_at directly (no quote)."""
    db = _session()
    user = User(
        email="free@ex.com",
        password="x",
        subscription="Batch 15",
        payment_status="Credit",
        approve="1",
    )
    db.add(user)
    db.commit()
    end_at = datetime.utcnow() + timedelta(days=3)
    db.add(UserAccessGrant(user_id=user.id, feature="video", end_at=end_at, created_by_admin_id=1))
    db.commit()
    assert db.query(UserExtensionQuote).count() == 0
    saved = db.query(UserAccessGrant).filter(UserAccessGrant.user_id == user.id).one()
    assert saved.feature == "video"
    assert saved.end_at == end_at
    db.close()