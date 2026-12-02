"""Per-user paid extension quotes: pro-rata pricing and post-payment grants."""

from __future__ import annotations

import json
from datetime import datetime, timedelta
from typing import Any

from sqlalchemy.orm import Session

from app.models import Package, User, UserAccessGrant, UserExtensionQuote
from app.services.access import batch_slug
from app.services.registration import BATCH_COURSE_MONTHS_DEFAULT, extend_active_subscription

ALLOWED_FEATURES = frozenset({"video", "mock", "mcq", "all"})

FEATURE_LABELS = {
    "video": "Video Library",
    "mock": "Mock Tests",
    "mcq": "Topic Wise MCQ's",
    "all": "Full subscription",
}


def normalize_features(raw: list[str] | None) -> list[str]:
    items = [str(f).strip().lower() for f in (raw or []) if str(f).strip()]
    if not items:
        return []
    if "all" in items:
        return ["all"]
    return list(dict.fromkeys(f for f in items if f in ALLOWED_FEATURES))


def _course_days(db: Session, user: User, pkg: Package | None) -> int:
    if pkg and pkg.duration_months:
        return max(int(pkg.duration_months) * 30, 1)
    from app.services.access import get_subscription_period_for_profile

    period = get_subscription_period_for_profile(db, user) or {}
    start_raw = period.get("course_start_at")
    end_raw = period.get("course_end_at")
    if start_raw and end_raw:
        try:
            start = datetime.fromisoformat(str(start_raw).replace("Z", "")).date()
            end = datetime.fromisoformat(str(end_raw).replace("Z", "")).date()
            days = (end - start).days
            if days > 0:
                return days
        except ValueError:
            pass
    return BATCH_COURSE_MONTHS_DEFAULT * 30


def calculate_quote_pricing(db: Session, user: User, extension_days: int) -> dict[str, Any]:
    days = max(1, int(extension_days))
    pkg = db.query(Package).filter(Package.id == user.package_id).first() if user.package_id else None
    course_days = _course_days(db, user, pkg)
    course_total = float(user.total_amount or 0) or float((pkg.total_amount if pkg else 0) or 0)
    gst_pct = float(user.gst_percentage if user.gst_percentage is not None else (pkg.gst_percentage if pkg else 0) or 0)
    course_gross = float(user.gross_amount or 0) or float((pkg.gross_amount if pkg else 0) or 0)
    if course_gross <= 0 and course_total > 0:
        if gst_pct > 0:
            course_gross = round(course_total / (1 + gst_pct / 100), 2)
        else:
            course_gross = course_total
    if course_total <= 0:
        course_total = course_gross * (1 + gst_pct / 100) if gst_pct else course_gross

    daily_total = course_total / course_days
    daily_gross = course_gross / course_days
    amount_inr = round(daily_total * days, 2)
    gross_amount = round(daily_gross * days, 2)
    gst_amount = round(amount_inr - gross_amount, 2) if gst_pct else 0.0
    if gst_amount < 0:
        gst_amount = round(gross_amount * gst_pct / 100, 2)
        amount_inr = round(gross_amount + gst_amount, 2)

    return {
        "extension_days": days,
        "course_days": course_days,
        "course_total_inr": round(course_total, 2),
        "calculated_amount_inr": amount_inr,
        "gross_amount": gross_amount,
        "gst_percentage": gst_pct,
        "gst_amount": gst_amount,
        "amount_inr": amount_inr,
        "pricing_mode": "auto",
    }


def get_pending_quote(db: Session, user_id: int) -> UserExtensionQuote | None:
    now = datetime.utcnow()
    return (
        db.query(UserExtensionQuote)
        .filter(
            UserExtensionQuote.user_id == user_id,
            UserExtensionQuote.status == "pending",
        )
        .order_by(UserExtensionQuote.created_at.desc())
        .first()
    )


def cancel_pending_quotes(db: Session, user_id: int, *, exclude_id: int | None = None) -> None:
    q = db.query(UserExtensionQuote).filter(
        UserExtensionQuote.user_id == user_id,
        UserExtensionQuote.status == "pending",
    )
    if exclude_id is not None:
        q = q.filter(UserExtensionQuote.id != exclude_id)
    for row in q.all():
        row.status = "cancelled"
        db.add(row)


def parse_features(quote: UserExtensionQuote) -> list[str]:
    try:
        data = json.loads(quote.features_json or "[]")
    except json.JSONDecodeError:
        return []
    return normalize_features(data if isinstance(data, list) else [])


def quote_to_dict(quote: UserExtensionQuote) -> dict[str, Any]:
    features = parse_features(quote)
    now = datetime.utcnow()
    return {
        "id": quote.id,
        "user_id": quote.user_id,
        "features": features,
        "feature_labels": [FEATURE_LABELS.get(f, f) for f in features],
        "extension_days": quote.extension_days,
        "calculated_amount_inr": quote.calculated_amount_inr,
        "amount_inr": quote.amount_inr,
        "gross_amount": quote.gross_amount,
        "gst_percentage": quote.gst_percentage,
        "gst_amount": quote.gst_amount,
        "pricing_mode": quote.pricing_mode,
        "status": quote.status,
        "payment_request_id": quote.payment_request_id,
        "access_end_at": quote.access_end_at.isoformat() if quote.access_end_at else None,
        "access_preview_until": (
            (now + timedelta(days=int(quote.extension_days or 0))).isoformat()
            if quote.status == "pending"
            else (quote.access_end_at.isoformat() if quote.access_end_at else None)
        ),
        "note": quote.note,
        "created_by_admin_id": quote.created_by_admin_id,
        "created_at": quote.created_at.isoformat() if quote.created_at else None,
        "paid_at": quote.paid_at.isoformat() if quote.paid_at else None,
        "active": quote.status == "pending"
        or (quote.status == "paid" and quote.access_end_at and quote.access_end_at >= now),
    }


def format_admin_quote_headline(quote: UserExtensionQuote) -> str:
    features = parse_features(quote)
    labels = ", ".join(FEATURE_LABELS.get(f, f) for f in features) or "course content"
    days = int(quote.extension_days or 0)
    total = int(round(float(quote.amount_inr or 0)))
    return (
        f"Pay ₹{total:,} to unlock {labels} for {days} day{'s' if days != 1 else ''}. "
        f"Access starts immediately after payment."
    )


def fulfill_paid_quote(db: Session, quote: UserExtensionQuote, *, paid_at: datetime | None = None) -> datetime:
    if quote.status == "paid" and quote.access_end_at:
        return quote.access_end_at
    now = paid_at or datetime.utcnow()
    end_at = now + timedelta(days=max(1, int(quote.extension_days or 1)))
    features = parse_features(quote)
    note = (quote.note or "").strip() or "Paid extension offer"
    admin_id = quote.created_by_admin_id

    user = db.query(User).filter(User.id == quote.user_id).first()
    for feature in features:
        db.add(
            UserAccessGrant(
                user_id=quote.user_id,
                feature=feature,
                end_at=end_at,
                note=note[:255],
                created_by_admin_id=admin_id,
            )
        )
    if "all" in features and user:
        extend_active_subscription(
            db,
            user_id=quote.user_id,
            batch_slug=batch_slug(user.subscription),
            extend_months=0,
            activated_at=now,
            extension_end_at=end_at,
            package_id=user.package_id,
        )

    quote.status = "paid"
    quote.paid_at = now
    quote.access_end_at = end_at
    db.add(quote)
    cancel_pending_quotes(db, quote.user_id, exclude_id=quote.id)
    return end_at


def create_extension_quote(
    db: Session,
    user: User,
    *,
    features: list[str],
    extension_days: int,
    amount_inr: float | None,
    note: str | None,
    admin_id: int | None,
) -> UserExtensionQuote:
    normalized = normalize_features(features)
    if not normalized:
        raise ValueError("Select at least one content type.")
    days = max(1, min(int(extension_days), 3660))
    pricing = calculate_quote_pricing(db, user, days)
    calculated = float(pricing["amount_inr"])
    manual = amount_inr is not None and float(amount_inr) > 0
    final_amount = float(amount_inr) if manual else calculated
    if final_amount <= 0:
        raise ValueError("Extension amount must be greater than zero.")

    cancel_pending_quotes(db, user.id)
    quote = UserExtensionQuote(
        user_id=user.id,
        features_json=json.dumps(normalized),
        extension_days=days,
        calculated_amount_inr=calculated,
        amount_inr=round(final_amount, 2),
        gross_amount=float(pricing["gross_amount"]),
        gst_percentage=float(pricing["gst_percentage"]),
        gst_amount=float(pricing["gst_amount"]),
        pricing_mode="manual" if manual and abs(final_amount - calculated) > 0.01 else "auto",
        status="pending",
        note=(note or "").strip() or None,
        created_by_admin_id=admin_id,
    )
    if manual and abs(final_amount - calculated) > 0.01:
        ratio = final_amount / calculated if calculated else 1.0
        quote.gross_amount = round(float(pricing["gross_amount"]) * ratio, 2)
        quote.gst_amount = round(float(pricing["gst_amount"]) * ratio, 2)
        quote.amount_inr = round(quote.gross_amount + quote.gst_amount, 2)
    db.add(quote)
    db.commit()
    db.refresh(quote)
    return quote