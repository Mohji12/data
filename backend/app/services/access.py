from __future__ import annotations

from datetime import date, datetime, timedelta
import re
import time
from typing import Any

from sqlalchemy.exc import OperationalError
from sqlalchemy.orm import Session

from app.models import (
    Country,
    Option,
    Package,
    User,
    UserAccessGrant,
    UserPackagePayment,
    UserSubscription,
)
from app.services.registration import (
    BATCH_COURSE_MONTHS_DEFAULT,
    _add_months,
    _to_display_usd,
    course_end_from_batch_start,
)


def _csv_tokens(value: str | None) -> set[str]:
    if not value:
        return set()
    return {part.strip().lower() for part in value.split(",") if part.strip()}


_option_cache: dict[str, tuple[str, float]] = {}
_OPTION_CACHE_TTL_SEC = 60.0


def clear_local_option_cache(option_name: str | None = None) -> None:
    if option_name:
        _option_cache.pop(option_name, None)
    else:
        _option_cache.clear()


def get_option_value(db: Session, option_name: str) -> str:
    """Read site option with short TTL cache and retry on transient DB drops."""
    from app.services.cache import cache_get, cache_set

    redis_hit = cache_get(f"opt:{option_name}")
    if isinstance(redis_hit, str):
        return redis_hit

    now = time.monotonic()
    cached = _option_cache.get(option_name)
    if cached is not None:
        value, expires_at = cached
        if now < expires_at:
            return value
        _option_cache.pop(option_name, None)

    last_exc: Exception | None = None
    for attempt in range(3):
        try:
            row = db.query(Option).filter(Option.option_name == option_name).first()
            value = (row.option_value or "").strip() if row else ""
            _option_cache[option_name] = (value, now + _OPTION_CACHE_TTL_SEC)
            cache_set(f"opt:{option_name}", value, ttl_sec=int(_OPTION_CACHE_TTL_SEC))
            return value
        except OperationalError as exc:
            last_exc = exc
            db.rollback()
            if attempt < 2:
                time.sleep(0.15 * (attempt + 1))
    assert last_exc is not None
    raise last_exc


def subscription_allowed(option_value: str, subscription: str | None) -> bool:
    allowed = _csv_tokens(option_value)
    if not allowed:
        return False
    if "all" in allowed or "*" in allowed:
        return True
    sub = (subscription or "").strip().lower()
    return bool(sub and sub in allowed)


def bool_option(value: str | None) -> bool:
    return (value or "").strip().lower() in {"1", "true", "yes", "on"}


def batch_slug(batch_name: str | None) -> str:
    raw = (batch_name or "").strip().lower()
    if not raw:
        return ""
    slug = re.sub(r"[^a-z0-9]+", "-", raw).strip("-")
    return slug


def subscription_batch_keys(batch_name: str | None) -> set[str]:
    """Match user.subscription to user_subscriptions.batch_slug (hyphen vs space variants)."""
    raw = (batch_name or "").strip()
    if not raw:
        return set()
    lowered = raw.lower()
    hyphen = batch_slug(raw)
    keys = {lowered, hyphen, lowered.replace(" ", "-"), lowered.replace("-", " ")}
    # Canonical aliases for noisy labels like "Batch 15 - master classes ..."
    m = re.search(r"\bbatch\s*[- ]*(\d+)\b", lowered)
    if m:
        n = m.group(1)
        keys.update({f"batch {n}", f"batch-{n}"})
    return {k for k in keys if k}


def find_active_user_subscription(db: Session, user: User) -> UserSubscription | None:
    keys = subscription_batch_keys(user.subscription)
    q = (
        db.query(UserSubscription)
        .filter(
            UserSubscription.user_id == user.id,
            UserSubscription.status == "active",
        )
        .order_by(UserSubscription.end_at.desc())
    )
    if keys:
        rows = q.all()
        for row in rows:
            if (row.batch_slug or "").strip().lower() in keys:
                return row
    return q.first()


def certificate_option_key(kind: str, batch_name: str | None) -> str:
    slug = batch_slug(batch_name)
    if not slug:
        return ""
    return f"certificate_{kind}::{slug}"


def extension_option_key(kind: str, batch_name: str | None) -> str:
    slug = batch_slug(batch_name)
    if not slug:
        return ""
    return f"extension_{kind}::{slug}"


def batch_closure_option_key(kind: str, batch_name: str | None) -> str:
    slug = batch_slug(batch_name)
    if not slug:
        return ""
    return f"batch_{kind}::{slug}"


def get_certificate_batch_settings(db: Session, batch_name: str | None) -> dict[str, str]:
    enabled_key = certificate_option_key("enabled", batch_name)
    label_key = certificate_option_key("batch_label", batch_name)
    date_key = certificate_option_key("fixed_date", batch_name)
    course_key = certificate_option_key("course_line", batch_name)
    program_key = certificate_option_key("program_line", batch_name)
    show_date_key = certificate_option_key("show_date", batch_name)
    name_size_key = certificate_option_key("name_size", batch_name)
    return {
        "enabled": get_option_value(db, enabled_key) if enabled_key else "",
        "batch_label": get_option_value(db, label_key) if label_key else "",
        "fixed_date": get_option_value(db, date_key) if date_key else "",
        "course_line": get_option_value(db, course_key) if course_key else "",
        "program_line": get_option_value(db, program_key) if program_key else "",
        "show_date": get_option_value(db, show_date_key) if show_date_key else "",
        "name_size": get_option_value(db, name_size_key) if name_size_key else "",
    }


def resolve_certificate_completion_date(db: Session, user: User) -> date | None:
    """Official course completion date for certificate printing (per user/batch)."""
    settings = get_certificate_batch_settings(db, user.subscription)
    fixed = parse_iso_date(settings.get("fixed_date"))
    if fixed:
        return fixed
    official = _official_batch_end_date(db, user)
    if official:
        return official
    if user.package_id:
        pkg = db.query(Package).filter(Package.id == user.package_id).first()
        end = _one_time_course_end_date(pkg)
        if end:
            return end
    return None


def format_certificate_date(value: date | None) -> str:
    if not value:
        return ""
    return f"{value.day} {value.strftime('%B %Y')}"


def get_extension_batch_settings(db: Session, batch_name: str | None) -> dict[str, str]:
    slug_candidates: list[str] = []
    raw_slug = batch_slug(batch_name)
    if raw_slug:
        slug_candidates.append(raw_slug)
    for key in subscription_batch_keys(batch_name):
        s = batch_slug(key)
        if s and s not in slug_candidates:
            slug_candidates.append(s)

    fallback = {
        "enabled": "",
        "gross_amount": "",
        "gst_percentage": "",
        "gst_amount": "",
        "total_amount": "",
        "months": "",
        "start_date": "",
        "end_date": "",
        "base_date": "",
    }
    for slug in slug_candidates:
        out = {
            "enabled": get_option_value(db, f"extension_enabled::{slug}"),
            "gross_amount": get_option_value(db, f"extension_gross_amount::{slug}"),
            "gst_percentage": get_option_value(db, f"extension_gst_percentage::{slug}"),
            "gst_amount": get_option_value(db, f"extension_gst_amount::{slug}"),
            "total_amount": get_option_value(db, f"extension_total_amount::{slug}"),
            "months": get_option_value(db, f"extension_months::{slug}"),
            "start_date": get_option_value(db, f"extension_start_date::{slug}"),
            "end_date": get_option_value(db, f"extension_end_date::{slug}"),
            "base_date": get_option_value(db, f"extension_base_date::{slug}"),
        }
        if any((v or "").strip() for v in out.values()):
            return out
        fallback = out
    return fallback


def parse_iso_date(value: str | None) -> date | None:
    raw = (value or "").strip()
    if not raw:
        return None
    try:
        return datetime.fromisoformat(raw).date()
    except ValueError:
        return None


def _official_batch_end_date(db: Session, user: User) -> date | None:
    """Official course end: earliest of extension base_date (admin) and package one-time end."""
    manual = get_extension_batch_settings(db, user.subscription)
    base = parse_iso_date(manual.get("base_date"))
    pkg_end: date | None = None
    if user.package_id:
        pkg = db.query(Package).filter(Package.id == user.package_id).first()
        pkg_end = _one_time_course_end_date(pkg)
    if base and pkg_end:
        return min(base, pkg_end)
    return base or pkg_end


def _batch_access_closed_flag(db: Session, user: User) -> bool:
    key = batch_closure_option_key("access_closed", user.subscription)
    return bool(key) and bool_option(get_option_value(db, key))


def _batch_post_course_mode(db: Session, user: User) -> bool:
    """True when the batch course is closed for standard (non-extension) users."""
    if _batch_access_closed_flag(db, user):
        return True
    official_end = _official_batch_end_date(db, user)
    return bool(official_end and date.today() > official_end)


def _has_active_extension_access(db: Session, user: User) -> bool:
    """Paid 2-month extension with an active subscription window."""
    return _user_has_extension_payment(db, user) and has_active_subscription(
        db, user, user.subscription
    )


def _user_has_extension_payment(db: Session, user: User) -> bool:
    user_keys = subscription_batch_keys(user.subscription)
    rows = (
        db.query(UserPackagePayment.subscription)
        .filter(
            UserPackagePayment.user_id == user.id,
            UserPackagePayment.payment_status == "Credit",
            UserPackagePayment.package_type.ilike("Topup Extension%"),
        )
        .all()
    )
    if not rows:
        return False
    if not user_keys:
        return True
    for (paid_sub,) in rows:
        paid_keys = subscription_batch_keys(paid_sub)
        if not paid_keys or (paid_keys & user_keys):
            return True
    return False


def _latest_user_subscription(db: Session, user: User) -> UserSubscription | None:
    keys = subscription_batch_keys(user.subscription)
    q = (
        db.query(UserSubscription)
        .filter(UserSubscription.user_id == user.id, UserSubscription.status == "active")
        .order_by(UserSubscription.end_at.desc())
    )
    if keys:
        for row in q.all():
            if (row.batch_slug or "").strip().lower() in keys:
                return row
    return q.first()


def _extension_batch_end_at(
    manual: dict[str, str],
    active_sub: UserSubscription | None,
) -> datetime | None:
    base_date = parse_iso_date(manual.get("base_date"))
    if base_date:
        return datetime.combine(base_date, datetime.max.time()).replace(microsecond=0)
    if active_sub and active_sub.end_at:
        return active_sub.end_at
    return None


def resolve_extension_access_end_at(
    manual: dict[str, str],
    batch_end: datetime | None,
    months: int,
) -> datetime | None:
    """Cohort access end after extension payment.

    Batch 15 (and similar) use extension_end_date as the fixed access end (e.g. 15 Sep 2026).
    Fall back to base/course end + months when no fixed end is configured.
    """
    fixed = parse_iso_date(manual.get("end_date"))
    if fixed:
        return datetime.combine(fixed, datetime.max.time()).replace(microsecond=0)
    if batch_end:
        return _add_months(batch_end, int(months or 2))
    return None


def _format_extension_headline(
    batch_name: str,
    batch_end: datetime | None,
    extended_end: datetime | None,
    months: int,
    gross: float,
    total: float,
) -> str:
    def fmt(dt: datetime | None) -> str:
        if not dt:
            return ""
        d = dt.date()
        suffix = "th"
        if d.day in {1, 21, 31}:
            suffix = "st"
        elif d.day in {2, 22}:
            suffix = "nd"
        elif d.day in {3, 23}:
            suffix = "rd"
        month = d.strftime("%B")
        return f"{d.day}{suffix} {month} {d.year}"

    end_label = fmt(batch_end)
    ext_label = fmt(extended_end)
    gross_txt = f"Rs {int(gross):,}" if gross else ""
    total_txt = f"Rs {int(total):,}" if total else ""
    price = f"{gross_txt} plus GST ({total_txt})" if gross_txt and total_txt else total_txt
    label = (batch_name or "Your batch").strip()
    if end_label and ext_label:
        return (
            f"{label} officially ended on {end_label}. Pay now to unlock video library and mock tests "
            f"immediately until {ext_label}. {price}."
        )
    if ext_label:
        return (
            f"Pay now to unlock video library and mock tests immediately until {ext_label}. {price}."
        ).strip()
    return f"Extend your access by {months} months. {price}.".strip()


def user_feature_grants(db: Session, user: User) -> set[str]:
    """Active manual admin grants: feature values like 'video', 'mock', 'mcq', 'all'."""
    now = datetime.utcnow()
    rows = (
        db.query(UserAccessGrant.feature)
        .filter(
            UserAccessGrant.user_id == user.id,
            UserAccessGrant.end_at >= now,
        )
        .all()
    )
    return {(f or "").strip().lower() for (f,) in rows if f}


def has_active_subscription(db: Session, user: User, batch_name: str | None = None) -> bool:
    if not user:
        return False
    now = datetime.utcnow()
    if batch_name:
        keys = subscription_batch_keys(batch_name)
        row = (
            db.query(UserSubscription)
            .filter(
                UserSubscription.user_id == user.id,
                UserSubscription.status == "active",
                UserSubscription.start_at <= now,
                UserSubscription.end_at >= now,
            )
            .order_by(UserSubscription.end_at.desc())
            .all()
        )
        for sub in row:
            if (sub.batch_slug or "").strip().lower() in keys:
                return True
        return False
    active = find_active_user_subscription(db, user)
    if not active:
        return False
    return active.start_at <= now <= active.end_at


def _one_time_course_end_date(pkg: Package | None) -> date | None:
    """CCM-style one-time batches: access until batch_start_date + 6 months when batch_start is set."""
    if not pkg:
        return None
    if (pkg.plan_type or "one_time").strip().lower() == "subscription":
        return None
    start = _coerce_date(pkg.batch_start_date)
    if start:
        return course_end_from_batch_start(start, BATCH_COURSE_MONTHS_DEFAULT)
    return _coerce_date(pkg.end_date)


def _one_time_course_start_date(pkg: Package | None) -> date | None:
    if not pkg:
        return None
    if (pkg.plan_type or "one_time").strip().lower() == "subscription":
        return None
    return _coerce_date(pkg.batch_start_date)


def ensure_one_time_batch_access(db: Session, user: User) -> tuple[bool, str | None]:
    # Paid 2-month extension: active subscription window overrides batch closure for video/mock.
    if _has_active_extension_access(db, user):
        return True, None
    if _batch_post_course_mode(db, user):
        return False, "Your batch access period has ended."
    if has_active_subscription(db, user, user.subscription):
        return True, None
    if not user.package_id:
        return True, None
    pkg = db.query(Package).filter(Package.id == user.package_id).first()
    start = _one_time_course_start_date(pkg)
    end = _official_batch_end_date(db, user) or _one_time_course_end_date(pkg)
    if not end:
        return True, None
    today = date.today()
    if start and today < start:
        return False, f"Your batch access starts on {start.strftime('%d %b %Y')}."
    if today > end:
        return False, "Your batch access period has ended."
    return True, None


def ensure_subscription_entitlement(db: Session, user: User, batch_name: str | None = None) -> tuple[bool, str | None]:
    # Backward compatibility: only enforce when user has subscription rows for this batch.
    sub_name = (batch_name or user.subscription or "").strip()
    if not sub_name:
        return False, "No subscription assigned."
    keys = subscription_batch_keys(sub_name)
    rows = (
        db.query(UserSubscription.batch_slug)
        .filter(UserSubscription.user_id == user.id)
        .all()
    )
    if not rows:
        return True, None
    if keys and not any((slug or "").strip().lower() in keys for (slug,) in rows):
        return True, None
    if not has_active_subscription(db, user, sub_name):
        return False, "Your subscription plan has expired."
    return True, None


def is_certificate_only_user(db: Session, user: User) -> bool:
    """Users who may log in only to download their completion certificate."""
    # Extension users keep full course access until their extended window ends.
    if _has_active_extension_access(db, user):
        return False
    # Manual admin grants unlock content — the account is no longer cert-only.
    if user_feature_grants(db, user) & {"video", "mock", "mcq", "all"}:
        return False
    if subscription_allowed(
        get_option_value(db, "certificate_only_access"),
        user.subscription,
    ):
        return True
    # Post-course users without extension: certificate-only dashboard (video/mock gated elsewhere).
    if _batch_post_course_mode(db, user) and not _user_has_extension_payment(db, user):
        batch_settings = get_certificate_batch_settings(db, user.subscription)
        if (batch_settings.get("enabled") or "").strip() == "1":
            return True
    return False


def can_access_certificate(db: Session, user: User) -> tuple[bool, str | None]:
    if not bool_option(get_option_value(db, "display_download_certificate")):
        return False, "Certificate download is disabled by admin."
    allowed = get_option_value(db, "access_download_certificate")
    if allowed and not subscription_allowed(allowed, user.subscription):
        return False, "Your subscription does not include certificate download."
    batch_settings = get_certificate_batch_settings(db, user.subscription)
    if (batch_settings.get("enabled") or "").strip() != "1":
        return False, "Certificate download is disabled for your batch."
    if (user.payment_status or "").strip().lower() != "credit":
        return False, "Payment not completed."
    if (user.approve or "").strip() != "1":
        return False, "Account not approved."
    if is_certificate_only_user(db, user):
        return True, None
    # Extension users keep video/mock during extended access; certificate only after it ends.
    if _has_active_extension_access(db, user):
        return False, "Certificate will be available after your extended course access ends."
    manual = get_extension_batch_settings(db, user.subscription)
    batch_has_post_course_rules = _batch_access_closed_flag(db, user) or bool(
        parse_iso_date(manual.get("base_date"))
    )
    if batch_has_post_course_rules and not _batch_post_course_mode(db, user):
        return False, "Certificate will be available after course completion."
    # After official course closure, allow certificate even if extension subscription rows expired.
    if _batch_post_course_mode(db, user) and not has_active_subscription(
        db, user, user.subscription
    ):
        return True, None
    ent_ok, ent_reason = ensure_subscription_entitlement(db, user)
    if not ent_ok:
        return False, ent_reason
    return True, None


def can_access_video_library(db: Session, user: User) -> tuple[bool, str | None]:
    # Manual admin grants override the per-batch option list, subscription
    # window, batch closure, and certificate-only mode — payment and approval
    # are still required.
    has_video_grant = bool(user_feature_grants(db, user) & {"video", "mcq", "all"})

    if is_certificate_only_user(db, user) and not has_video_grant:
        return False, "Your account is limited to certificate download only."
    if (user.payment_status or "").strip().lower() != "credit":
        return False, "Payment not completed."
    approve = (user.approve or "").strip()
    if approve not in {"1"}:
        return False, "Account not approved."

    display_video = bool_option(get_option_value(db, "display_video_library_link"))
    if not display_video:
        return False, "Video library disabled by admin option."

    allowed_subscriptions = get_option_value(db, "access_video_library_link")
    if (
        allowed_subscriptions
        and not subscription_allowed(allowed_subscriptions, user.subscription)
        and not has_video_grant
    ):
        return False, "Your subscription does not include video library."

    ent_ok, ent_reason = ensure_subscription_entitlement(db, user)
    if not ent_ok and not has_video_grant:
        return False, ent_reason
    batch_ok, batch_reason = ensure_one_time_batch_access(db, user)
    if not batch_ok and not has_video_grant:
        return False, batch_reason

    return True, None


def can_access_mock_test(db: Session, user: User) -> tuple[bool, str | None]:
    has_mock_grant = bool(user_feature_grants(db, user) & {"mock", "all"})
    if is_certificate_only_user(db, user) and not has_mock_grant:
        return False, "Your account is limited to certificate download only."
    if (user.payment_status or "").strip().lower() != "credit":
        return False, "Payment not completed."
    if (user.approve or "").strip() != "1":
        return False, "Account not approved."
    allowed_subscriptions = get_option_value(db, "access_quiz_link")
    if (
        allowed_subscriptions
        and not subscription_allowed(allowed_subscriptions, user.subscription)
        and not has_mock_grant
    ):
        return False, "Your subscription does not include mock tests."
    ent_ok, ent_reason = ensure_subscription_entitlement(db, user)
    if not ent_ok and not has_mock_grant:
        return False, ent_reason
    batch_ok, batch_reason = ensure_one_time_batch_access(db, user)
    if not batch_ok and not has_mock_grant:
        return False, batch_reason
    return True, None


def video_access_scope(db: Session, user: User) -> str | None:
    """'full' | 'mcq' | None — 'mcq' when the user's only video path is an
    MCQ-only grant (restrict to MCQ-named folders); None = no video access."""
    allowed, _ = can_access_video_library(db, user)
    if not allowed:
        return None
    grants = user_feature_grants(db, user)
    if grants & {"video", "all"}:
        return "full"
    if "mcq" in grants:
        ent_ok, _ = ensure_subscription_entitlement(db, user)
        batch_ok, _ = ensure_one_time_batch_access(db, user)
        if not (ent_ok and batch_ok):
            return "mcq"
    return "full"


def get_subscription_period_for_profile(db: Session, user: User) -> dict | None:
    """Batch/course access window for profile and dashboard (one_time + subscription, incl. extension)."""
    pkg = db.query(Package).filter(Package.id == user.package_id).first() if user.package_id else None
    plan_type = (pkg.plan_type or "one_time").strip().lower() if pkg else "one_time"
    manual = get_extension_batch_settings(db, user.subscription)
    extension_batch_configured = (manual.get("enabled") or "").strip() == "1"
    has_extended = _user_has_extension_payment(db, user)
    now = datetime.utcnow()

    active_sub = find_active_user_subscription(db, user)
    sub_row = active_sub or _latest_user_subscription(db, user)

    pkg_start_dt: datetime | None = None
    pkg_end_dt: datetime | None = None
    if pkg and plan_type == "one_time":
        start_d = _one_time_course_start_date(pkg)
        end_d = _one_time_course_end_date(pkg)
        if start_d:
            pkg_start_dt = datetime.combine(start_d, datetime.min.time())
        if end_d:
            pkg_end_dt = datetime.combine(end_d, datetime.max.time()).replace(microsecond=0)

    official_batch_end = _extension_batch_end_at(manual, sub_row if not has_extended else None)
    if not official_batch_end and pkg_end_dt:
        official_batch_end = pkg_end_dt
    if not official_batch_end and sub_row and sub_row.end_at and not has_extended:
        official_batch_end = sub_row.end_at

    if plan_type == "subscription" and not sub_row and not pkg:
        return None

    if plan_type == "subscription" and not sub_row:
        return {
            "plan_type": "subscription",
            "status": "pending",
            "start_at": None,
            "end_at": None,
            "original_end_at": None,
            "is_extended": False,
            "duration_months": int(pkg.duration_months or 0) if pkg and pkg.duration_months else None,
            "days_remaining": None,
            "extension_months": None,
            "end_at_if_extended": None,
        }

    start_at: datetime | None = None
    end_at: datetime | None = None

    if has_extended and sub_row and sub_row.end_at:
        end_at = sub_row.end_at
        start_at = sub_row.start_at
    elif plan_type == "subscription" and sub_row:
        end_at = sub_row.end_at
        start_at = sub_row.start_at
    elif has_active_subscription(db, user) and sub_row and sub_row.end_at:
        end_at = sub_row.end_at
        start_at = sub_row.start_at
    else:
        end_at = official_batch_end or pkg_end_dt
        start_at = pkg_start_dt or user.payment_date or user.created_at

    if not end_at and not official_batch_end:
        if not extension_batch_configured and plan_type != "subscription":
            return None

    if not end_at:
        end_at = official_batch_end

    if not end_at and plan_type == "subscription":
        return {
            "plan_type": "subscription",
            "status": "pending",
            "start_at": start_at,
            "end_at": None,
            "original_end_at": None,
            "is_extended": False,
            "duration_months": int(pkg.duration_months or 0) if pkg and pkg.duration_months else None,
            "days_remaining": None,
            "extension_months": None,
            "end_at_if_extended": None,
        }

    if sub_row and sub_row.end_at and now > sub_row.end_at and not has_extended and plan_type == "subscription":
        status = "expired"
    elif start_at and now < start_at:
        status = "pending"
    elif end_at and now > end_at:
        status = "expired"
    elif active_sub and active_sub.start_at <= now <= active_sub.end_at:
        status = "active"
    elif has_extended and end_at and now <= end_at:
        status = "active"
    else:
        status = "active" if end_at and now <= end_at else "expired"

    days_remaining = (end_at.date() - now.date()).days if end_at else None
    duration = None
    if sub_row and sub_row.duration_months:
        duration = int(sub_row.duration_months)
    elif pkg and pkg.duration_months:
        duration = int(pkg.duration_months)

    original_end_at = official_batch_end if has_extended else None

    offer = get_extension_offer(db, user)
    ext_months = int(offer.get("extension_months") or 0) if offer.get("enabled") else None
    end_if_extended = None
    if ext_months and not has_extended:
        # Prefer fixed cohort end (e.g. Batch 15 → 15 Sep 2026) when configured.
        end_if_extended = resolve_extension_access_end_at(manual, official_batch_end or end_at, ext_months)
        if not end_if_extended:
            projection_base = official_batch_end or end_at
            if projection_base:
                end_if_extended = _add_months(projection_base, ext_months)

    return {
        "plan_type": plan_type,
        "status": status,
        "start_at": start_at,
        "end_at": end_at,
        "original_end_at": original_end_at,
        "is_extended": has_extended,
        "duration_months": duration,
        "days_remaining": days_remaining,
        "extension_months": ext_months,
        "end_at_if_extended": end_if_extended,
    }


def get_extension_offer(db: Session, user: User) -> dict:
    from app.services.extension_quote import format_admin_quote_headline, get_pending_quote, quote_to_dict
    from app.services.payments import try_finalize_pending_extension_payment

    try_finalize_pending_extension_payment(db, user)
    now = datetime.utcnow()
    if not (user.subscription or "").strip():
        return {"enabled": False, "reason": "No subscription assigned.", "extension_months": 2}
    if (user.payment_status or "").strip().lower() != "credit":
        return {"enabled": False, "reason": "Complete your registration payment first.", "extension_months": 2}
    if (user.approve or "").strip() != "1":
        return {"enabled": False, "reason": "Your account is not approved yet.", "extension_months": 2}

    pending_quote = get_pending_quote(db, user.id)
    if pending_quote:
        q = quote_to_dict(pending_quote)
        preview_end = now + timedelta(days=int(pending_quote.extension_days or 0))
        return {
            "enabled": True,
            "offer_type": "admin_quote",
            "reason": None,
            "extension_days": pending_quote.extension_days,
            "extension_months": max(1, (int(pending_quote.extension_days) + 29) // 30),
            "quote_id": pending_quote.id,
            "features": q["features"],
            "feature_labels": q["feature_labels"],
            "currency_name": "INR",
            "gross_amount": pending_quote.gross_amount,
            "gst_percentage": pending_quote.gst_percentage,
            "gst_amount": pending_quote.gst_amount,
            "payment_amount_inr": pending_quote.amount_inr,
            "estimated_amount": pending_quote.amount_inr,
            "access_preview_until": preview_end.isoformat(),
            "extended_end_date": preview_end.date().isoformat(),
            "headline": format_admin_quote_headline(pending_quote),
        }

    if _user_has_extension_payment(db, user):
        return {"enabled": False, "reason": "You have already purchased the extension.", "extension_months": 2}

    active_sub = _latest_user_subscription(db, user)
    batch_end = None
    days_to_expiry = None
    if active_sub and active_sub.end_at:
        batch_end = active_sub.end_at
        days_to_expiry = (active_sub.end_at.date() - now.date()).days

    result: dict[str, Any] = {
        "enabled": False,
        "reason": None,
        "days_to_expiry": days_to_expiry,
        "current_end_at": batch_end,
        "extension_months": 2,
        "estimated_amount": None,
        "currency_name": None,
    }

    manual = get_extension_batch_settings(db, user.subscription)
    if (manual.get("enabled") or "").strip() == "1":
        m_start = manual.get("start_date")
        m_end = manual.get("end_date")
        show_link = True
        if m_start and now.date() < (parse_iso_date(m_start) or now.date()):
            show_link = False
        if m_end and now.date() > (parse_iso_date(m_end) or now.date()):
            show_link = False

        configured_end = _extension_batch_end_at(manual, active_sub)
        if configured_end:
            batch_end = configured_end
            days_to_expiry = (configured_end.date() - now.date()).days
            result["current_end_at"] = configured_end
            result["days_to_expiry"] = days_to_expiry

        if show_link:
            try:
                m_amt = float(manual.get("total_amount") or 0)
                m_months = int(manual.get("months") or 2)
                m_gross = float(manual.get("gross_amount") or m_amt)
                m_gst_pct = float(manual.get("gst_percentage") or 0)
                m_gst_amt = float(manual.get("gst_amount") or 0)
                if m_amt > 0:
                    extended_end = resolve_extension_access_end_at(manual, batch_end, m_months)
                    result["enabled"] = True
                    result["extension_months"] = m_months
                    result["currency_name"] = "INR"
                    result["gross_amount"] = m_gross
                    result["gst_percentage"] = m_gst_pct
                    result["gst_amount"] = m_gst_amt
                    result["payment_amount_inr"] = m_amt
                    result["estimated_amount"] = m_amt
                    result["batch_end_date"] = batch_end.date().isoformat() if batch_end else None
                    result["extended_end_date"] = extended_end.date().isoformat() if extended_end else None
                    result["headline"] = _format_extension_headline(
                        (user.subscription or "").strip(),
                        batch_end,
                        extended_end,
                        m_months,
                        m_gross,
                        m_amt,
                    )

                    country = db.query(Country).filter(Country.id == user.country_id).first() if user.country_id else None
                    if country and (country.name or "").strip().lower() != "india":
                        result["currency_name"] = "USD"
                        usd_rate = 85.0
                        row = db.query(Option).filter(Option.option_name == "usd_rate").first()
                        try:
                            usd_rate = float((row.option_value if row else "85") or "85")
                        except ValueError:
                            usd_rate = 85.0
                        foreign_total = float(manual.get("foreign_total_amount") or 0)
                        if foreign_total > 0:
                            result["estimated_amount"] = foreign_total
                        else:
                            result["estimated_amount"] = round(m_amt / usd_rate, 2)
                        result["display_amount_usd"] = result["estimated_amount"]
                    return result
            except Exception:
                pass
        if not show_link:
            result["reason"] = "Extension payment is not open yet."
            return result

    if not active_sub:
        result["reason"] = "No active subscription found."
        return result

    days_to_expiry = (active_sub.end_at.date() - now.date()).days if active_sub.end_at else None
    result["days_to_expiry"] = days_to_expiry
    result["current_end_at"] = active_sub.end_at

    # Fallback to automated pro-rata logic (Legacy)
    if days_to_expiry is not None and days_to_expiry < 0:
        result["reason"] = "Subscription already expired."
        return result
    if days_to_expiry is not None and days_to_expiry > 15:
        result["reason"] = "Extension opens 15 days before expiry."
        return result

    pkg = db.query(Package).filter(Package.id == active_sub.package_id).first()
    if not pkg:
        result["reason"] = "Current package not found."
        return result
    duration = int(active_sub.duration_months or pkg.duration_months or 0)
    if duration <= 0:
        result["reason"] = "Current package has invalid duration."
        return result
    base_total = float(pkg.total_amount or (pkg.gross_amount or 0.0) + (pkg.gst_amount or 0.0))
    amount = round(base_total * (2.0 / float(duration)), 2)

    currency = "INR"
    country = db.query(Country).filter(Country.id == user.country_id).first() if user.country_id else None
    if country and (country.name or "").strip().lower() != "india":
        currency = "USD"
        usd_rate = 85.0
        row = db.query(Option).filter(Option.option_name == "usd_rate").first()
        try:
            usd_rate = float((row.option_value if row else "85") or "85")
        except ValueError:
            usd_rate = 85.0
        amount = _to_display_usd(amount, usd_rate)
    result["enabled"] = True
    result["estimated_amount"] = amount
    result["currency_name"] = currency
    return result


def _iso_optional(dt: datetime | date | None) -> str | None:
    return dt.isoformat() if dt else None


def _coerce_date(value: datetime | date | None) -> date | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    return None


def _subscriptions_for_user_batch(user: User, subs: list[UserSubscription]) -> list[UserSubscription]:
    keys = subscription_batch_keys(user.subscription)
    if not keys:
        return subs
    matched = [s for s in subs if (s.batch_slug or "").strip().lower() in keys]
    return matched if matched else subs


def _pick_user_subscription_row(
    subs: list[UserSubscription], *, now: datetime
) -> tuple[UserSubscription | None, str]:
    if not subs:
        return None, "pending"
    active = [
        s
        for s in subs
        if (s.status or "").strip().lower() == "active" and s.start_at <= now <= s.end_at
    ]
    if active:
        return max(active, key=lambda s: s.end_at), "active"
    latest = max(subs, key=lambda s: s.end_at)
    if latest.end_at and latest.end_at < now:
        return latest, "expired"
    if latest.start_at and latest.start_at > now:
        return latest, "pending"
    return latest, "expired"


def admin_subscription_summary(
    user: User,
    *,
    pkg: Package | None = None,
    subs: list[UserSubscription] | None = None,
) -> dict[str, Any]:
    """Course access window for admin user list (subscription + one-time plans)."""
    now = datetime.utcnow()
    pay_ok = (user.payment_status or "").strip().lower() == "credit"
    plan_type = (pkg.plan_type or "one_time").strip().lower() if pkg else "one_time"
    package_name = (pkg.name or "").strip() if pkg else None
    duration = int(pkg.duration_months or 0) if pkg and pkg.duration_months else None

    if not pay_ok:
        return {
            "plan_type": plan_type,
            "plan_type_label": "Subscription" if plan_type == "subscription" else "One-time",
            "package_name": package_name,
            "duration_months": duration,
            "course_start_at": None,
            "course_end_at": None,
            "access_status": "no_payment",
            "days_remaining": None,
        }

    if plan_type == "subscription":
        user_subs = _subscriptions_for_user_batch(user, subs or [])
        row, access_status = _pick_user_subscription_row(user_subs, now=now)
        if row:
            days_remaining = (row.end_at.date() - now.date()).days if row.end_at else None
            dur = int(row.duration_months or 0) or duration
            label = f"Subscription ({dur}M)" if dur else "Subscription"
            return {
                "plan_type": "subscription",
                "plan_type_label": label,
                "package_name": package_name,
                "duration_months": dur,
                "course_start_at": _iso_optional(row.start_at),
                "course_end_at": _iso_optional(row.end_at),
                "access_status": access_status,
                "days_remaining": days_remaining,
            }
        label = f"Subscription ({duration}M)" if duration else "Subscription"
        return {
            "plan_type": "subscription",
            "plan_type_label": label,
            "package_name": package_name,
            "duration_months": duration,
            "course_start_at": None,
            "course_end_at": None,
            "access_status": "pending",
            "days_remaining": None,
        }

    start = None
    if pkg and pkg.batch_start_date:
        start = pkg.batch_start_date
    elif user.payment_date:
        start = user.payment_date
    elif user.created_at:
        start = user.created_at
    course_start = _one_time_course_start_date(pkg)
    if course_start:
        start = datetime.combine(course_start, datetime.min.time())
    end = _one_time_course_end_date(pkg)
    access_status = "active"
    today = now.date()
    if course_start and today < course_start:
        access_status = "pending"
    elif end and end < today:
        access_status = "expired"
    days_remaining = (end - today).days if end and today <= end else None
    return {
        "plan_type": "one_time",
        "plan_type_label": "One-time access",
        "package_name": package_name,
        "duration_months": duration,
        "course_start_at": _iso_optional(start),
        "course_end_at": _iso_optional(end),
        "access_status": access_status,
        "days_remaining": days_remaining,
    }


def batch_admin_subscription_summaries(db: Session, users: list[User]) -> dict[int, dict[str, Any]]:
    if not users:
        return {}
    user_ids = [u.id for u in users]
    package_ids = {u.package_id for u in users if u.package_id}
    packages: dict[int, Package] = {}
    if package_ids:
        packages = {p.id: p for p in db.query(Package).filter(Package.id.in_(package_ids)).all()}
    all_subs = (
        db.query(UserSubscription)
        .filter(UserSubscription.user_id.in_(user_ids))
        .order_by(UserSubscription.end_at.desc())
        .all()
    )
    subs_by_user: dict[int, list[UserSubscription]] = {}
    for sub in all_subs:
        subs_by_user.setdefault(sub.user_id, []).append(sub)
    return {
        u.id: admin_subscription_summary(
            u,
            pkg=packages.get(u.package_id) if u.package_id else None,
            subs=subs_by_user.get(u.id, []),
        )
        for u in users
    }
