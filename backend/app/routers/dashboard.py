from __future__ import annotations

from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.db import get_db
from app.models import FolderMaster, User, UserPackagePayment
from app.schemas import (
    AssistantMessageRequest,
    AssistantMessageResponse,
    ContinueWatchingItem,
    ContinueWatchingResponse,
    DashboardPaymentItem,
    DashboardProfile,
    DashboardProfileUpdateRequest,
    DashboardStats,
    DashboardSummary,
    FeatureAccess,
    SubscriptionPeriodInfo,
)
from app.security import get_current_user
from app.services.access import (
    can_access_certificate,
    can_access_mock_test,
    can_access_video_library,
    get_extension_offer,
    get_subscription_period_for_profile,
    is_certificate_only_user,
    video_access_scope,
)
from app.services.batch_match import find_in_set_sql
from app.services.student_assistant import answer_student
from app.services.video_progress import build_continue_watching_list, build_dashboard_stats

router = APIRouter(prefix="/dashboard", tags=["dashboard"])


def _build_dashboard_profile(db: Session, user: User) -> DashboardProfile:
    period_raw = get_subscription_period_for_profile(db, user)
    period = SubscriptionPeriodInfo(**period_raw) if period_raw else None
    return DashboardProfile(
        id=user.id,
        registration_type=user.registration_type,
        subscription=user.subscription,
        title=user.title,
        name=user.name,
        email=user.email,
        contact_number=user.contact_number,
        hospital=user.hospital,
        qualification=user.qualification,
        speciality=user.speciality,
        country_id=user.country_id,
        state=user.state,
        city=user.city,
        pin_code=user.pin_code,
        currency_name=user.currency_name,
        payment_status=user.payment_status,
        approve=user.approve,
        subscription_period=period,
    )


@router.get("/summary", response_model=DashboardSummary)
def dashboard_summary(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DashboardSummary:
    can_video, video_reason = can_access_video_library(db, current_user)

    mock_enabled, mock_reason = can_access_mock_test(db, current_user)

    certificate_enabled, certificate_reason = can_access_certificate(db, current_user)
    certificate_only = is_certificate_only_user(db, current_user) and certificate_enabled

    period_raw = get_subscription_period_for_profile(db, current_user)
    batch_access = SubscriptionPeriodInfo(**period_raw) if period_raw else None

    return DashboardSummary(
        user_id=current_user.id,
        name=current_user.name,
        email=current_user.email,
        subscription=current_user.subscription,
        video=FeatureAccess(enabled=can_video, reason=video_reason),
        mock_test=FeatureAccess(enabled=mock_enabled, reason=mock_reason),
        certificate=FeatureAccess(enabled=certificate_enabled, reason=certificate_reason),
        certificate_only=certificate_only,
        extension=get_extension_offer(db, current_user),
        batch_access=batch_access,
    )


@router.post("/assistant", response_model=AssistantMessageResponse)
def dashboard_assistant(
    payload: AssistantMessageRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> AssistantMessageResponse:
    """Course, progress, and scores for the logged-in student only."""
    return AssistantMessageResponse(**answer_student(db, current_user, payload.message))


def _mcq_folder_ids_for_user(db: Session, subscription: str) -> set[int]:
    rows = (
        db.query(FolderMaster.id, FolderMaster.name)
        .filter(
            FolderMaster.status == "1",
            find_in_set_sql(FolderMaster.batch, subscription),
        )
        .all()
    )
    return {int(fid) for fid, name in rows if "mcq" in (name or "").lower()}


@router.get("/continue-watching", response_model=ContinueWatchingResponse)
def dashboard_continue_watching(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ContinueWatchingResponse:
    can_video, _ = can_access_video_library(db, current_user)
    if not can_video:
        return ContinueWatchingResponse(items=[])
    scope = video_access_scope(db, current_user) or "full"
    subscription = (current_user.subscription or "").strip()
    mcq_ids = _mcq_folder_ids_for_user(db, subscription) if scope == "mcq" else set()
    raw = build_continue_watching_list(
        db,
        current_user,
        video_scope=scope,
        mcq_folder_ids=mcq_ids,
    )
    return ContinueWatchingResponse(items=[ContinueWatchingItem(**row) for row in raw])


@router.get("/stats", response_model=DashboardStats)
def dashboard_stats(
    folder_id: Optional[int] = Query(None, ge=1),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DashboardStats:
    """KPI aggregates for the student dashboard (watch progress + quiz)."""
    data = build_dashboard_stats(db, current_user, folder_id=folder_id)
    return DashboardStats(**data)


@router.get("/profile", response_model=DashboardProfile)
def dashboard_profile(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DashboardProfile:
    return _build_dashboard_profile(db, current_user)


@router.get("/extension-offer")
def dashboard_extension_offer(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    return get_extension_offer(db, current_user)


@router.put("/profile", response_model=DashboardProfile)
def update_dashboard_profile(
    payload: DashboardProfileUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> DashboardProfile:
    for field in (
        "title",
        "name",
        "contact_number",
        "hospital",
        "qualification",
        "speciality",
        "country_id",
        "state",
        "city",
        "pin_code",
    ):
        value = getattr(payload, field)
        if isinstance(value, str):
            value = value.strip()
        setattr(current_user, field, value)

    db.add(current_user)
    db.commit()
    db.refresh(current_user)

    return _build_dashboard_profile(db, current_user)


@router.get("/payments", response_model=list[DashboardPaymentItem])
def dashboard_payments(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[DashboardPaymentItem]:
    rows = (
        db.query(UserPackagePayment)
        .filter(UserPackagePayment.user_id == current_user.id)
        .order_by(UserPackagePayment.id.desc())
        .all()
    )

    return [
        DashboardPaymentItem(
            id=row.id,
            subscription=row.subscription,
            package_type=row.package_type,
            currency_name=row.currency_name,
            payment_status=row.payment_status,
            payment_type=row.payment_type,
            payment_date=row.payment_date,
        )
        for row in rows
    ]
