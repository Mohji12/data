from __future__ import annotations

from datetime import datetime
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import cast, func, or_
from sqlalchemy.orm import Session
from sqlalchemy.types import Integer

from app.db import get_db
from app.models import Audit, FolderMaster, User, UserVideoProgress, Video, VideoQuestion
from app.schemas import (
    VideoDetail,
    VideoFolderItem,
    VideoListItem,
    VideoListPage,
    VideoProgressRequest,
    VideoProgressResponse,
    VideoQuestionCreate,
    VideoQuestionCreateResponse,
)
from app.security import get_current_user
from app.services.access import can_access_video_library, video_access_scope
from app.services.batch_match import find_in_set_sql
from app.services.uploads import public_video_thumbnail_url
from app.services.module_exam_gate import _load_folder_exam_map
from app.services.video_progress import (
    WATCHED_THRESHOLD_SECONDS,
    is_video_watched,
    progress_fields_from_row,
    upsert_watch_progress,
)

router = APIRouter(prefix="/videos", tags=["videos"])


def _public_video_thumbnail_url(image: Optional[str]) -> Optional[str]:
    return public_video_thumbnail_url(image)


def _folder_label_from_video_csv(db: Session, video: Video) -> tuple[Optional[int], Optional[str]]:
    """Resolve folder id/name when `videos.folder` is comma-separated (legacy)."""
    raw = (video.folder or "").strip()
    if not raw:
        return None, None
    for part in raw.split(","):
        p = part.strip()
        if p.isdigit():
            fid = int(p)
            fm = db.query(FolderMaster).filter(FolderMaster.id == fid).first()
            if fm:
                return fid, fm.name
    return None, None


def _subscription_in_csv(subscription: str | None, csv_column: str | None) -> bool:
    """Match legacy PHP FIND_IN_SET(subscription, batch) / folder membership (comma-separated)."""
    sub = (subscription or "").strip()
    if not sub:
        return False
    parts = [p.strip() for p in (csv_column or "").split(",") if p.strip()]
    sub_l = sub.lower()
    return any(p.lower() == sub_l for p in parts)


def _ensure_video_access(db: Session, user: User) -> None:
    allowed, reason = can_access_video_library(db, user)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail=reason or "Video library access denied.",
        )


def _video_scope(db: Session, user: User) -> str:
    """'full' | 'mcq' — 'mcq' users may only see folders whose name contains 'mcq'
    (same test the dashboard uses for the ?collection=mcq view)."""
    _ensure_video_access(db, user)
    return video_access_scope(db, user) or "full"


def _folder_name_is_mcq(name: Optional[str]) -> bool:
    return "mcq" in (name or "").lower()


def _mcq_folder_ids(db: Session, subscription: str) -> set[int]:
    rows = (
        db.query(FolderMaster.id, FolderMaster.name)
        .filter(
            FolderMaster.status == "1",
            find_in_set_sql(FolderMaster.batch, subscription),
        )
        .all()
    )
    return {int(fid) for fid, name in rows if _folder_name_is_mcq(name)}


def _video_folder_ids(video: Video) -> set[int]:
    ids: set[int] = set()
    for part in (video.folder or "").split(","):
        p = part.strip()
        if p.isdigit():
            ids.add(int(p))
    return ids


def _ensure_video_in_scope(db: Session, user: User, video: Video, scope: str) -> None:
    """403 when an MCQ-only user requests a video outside the MCQ folders."""
    if scope != "mcq":
        return
    allowed_ids = _mcq_folder_ids(db, (user.subscription or "").strip())
    if not (_video_folder_ids(video) & allowed_ids):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Your access is limited to Topic Wise MCQ content.",
        )


@router.get("/folders", response_model=list[VideoFolderItem])
def list_video_folders(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[VideoFolderItem]:
    scope = _video_scope(db, current_user)
    subscription = (current_user.subscription or "").strip()
    if not subscription:
        return []
    # PHP folder_wise: FIND_IN_SET(subscription, folder_master.batch)
    folders = (
        db.query(FolderMaster)
        .filter(
            FolderMaster.status == "1",
            find_in_set_sql(FolderMaster.batch, subscription),
        )
        .order_by(FolderMaster.display_order.asc(), FolderMaster.id.asc())
        .all()
    )
    if scope == "mcq":
        folders = [f for f in folders if _folder_name_is_mcq(f.name)]
    if not folders:
        return []

    # Bulk-load everything once — per-folder queries made this endpoint very slow.
    video_rows = (
        db.query(Video.id, Video.folder)
        .filter(Video.status == "1", find_in_set_sql(Video.batch, subscription))
        .all()
    )
    folder_video_ids: dict[int, list[int]] = {}
    all_video_ids: set[int] = set()
    for vid, folder_csv in video_rows:
        all_video_ids.add(int(vid))
        for part in (folder_csv or "").split(","):
            p = part.strip()
            if p.isdigit():
                folder_video_ids.setdefault(int(p), []).append(int(vid))

    watched_by_id: dict[int, int] = {}
    if all_video_ids:
        progress_rows = (
            db.query(UserVideoProgress.video_id, UserVideoProgress.watched_seconds)
            .filter(
                UserVideoProgress.user_id == current_user.id,
                UserVideoProgress.video_id.in_(all_video_ids),
            )
            .all()
        )
        watched_by_id = {int(v): int(s or 0) for v, s in progress_rows}

    exam_map = _load_folder_exam_map(db)

    items: list[VideoFolderItem] = []
    for f in folders:
        video_ids = folder_video_ids.get(f.id, [])
        total = len(video_ids)
        watched = sum(
            1 for vid in video_ids if watched_by_id.get(vid, 0) >= WATCHED_THRESHOLD_SECONDS
        )
        mapped_exam = exam_map.get(f.id)
        items.append(
            VideoFolderItem(
                id=f.id,
                name=f.name,
                display_order=f.display_order or 0,
                videos_total=total,
                videos_watched=watched,
                module_test_unlocked=(total > 0 and watched >= total) if mapped_exam else None,
            )
        )
    return items


@router.get("", response_model=VideoListPage)
def list_videos(
    folder_id: Optional[int] = Query(None),
    title: Optional[str] = Query(None),
    page: int = Query(1, ge=1),
    page_size: int = Query(12, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VideoListPage:
    scope = _video_scope(db, current_user)
    subscription = (current_user.subscription or "").strip()
    if not subscription:
        return VideoListPage(items=[], total=0, page=page, page_size=page_size, has_more=False)

    mcq_ids: set[int] = set()
    if scope == "mcq":
        mcq_ids = _mcq_folder_ids(db, subscription)
        if folder_id is not None and folder_id not in mcq_ids:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Your access is limited to Topic Wise MCQ content.",
            )
        if not mcq_ids:
            return VideoListPage(items=[], total=0, page=page, page_size=page_size, has_more=False)

    # PHP: FIND_IN_SET(subscription, videos.batch); folder: FIND_IN_SET(folder_id, videos.folder)
    filters = [
        Video.status == "1",
        find_in_set_sql(Video.batch, subscription),
    ]
    if folder_id is not None:
        filters.append(find_in_set_sql(Video.folder, str(folder_id)))
    elif scope == "mcq":
        filters.append(
            or_(*[find_in_set_sql(Video.folder, str(fid)) for fid in mcq_ids])
        )
    if title:
        filters.append(func.lower(func.coalesce(Video.title, "")).contains(title.lower()))

    total = db.query(func.count(Video.id)).filter(*filters).scalar() or 0
    offset = (page - 1) * page_size

    selected_folder_name: str | None = None
    if folder_id is not None:
        fm = db.query(FolderMaster).filter(FolderMaster.id == folder_id).first()
        selected_folder_name = fm.name if fm else None

    base = db.query(Video).filter(*filters).order_by(Video.upload_date.desc(), Video.id.desc())
    video_rows = base.offset(offset).limit(page_size).all()

    items: list[VideoListItem] = []
    if folder_id is not None:
        for video in video_rows:
            items.append(
                VideoListItem(
                    id=video.id,
                    title=video.title,
                    folder_id=folder_id,
                    folder_name=selected_folder_name,
                    thumbnail_url=_public_video_thumbnail_url(video.image),
                    description=video.description,
                    upload_date=video.upload_date,
                )
            )
    else:
        joined = (
            db.query(Video, FolderMaster.name.label("folder_name"), FolderMaster.id.label("folder_id"))
            .outerjoin(FolderMaster, cast(Video.folder, Integer) == FolderMaster.id)
            .filter(*filters)
            .order_by(Video.upload_date.desc(), Video.id.desc())
            .offset(offset)
            .limit(page_size)
            .all()
        )
        for video, folder_name, folder_key in joined:
            items.append(
                VideoListItem(
                    id=video.id,
                    title=video.title,
                    folder_id=folder_key,
                    folder_name=folder_name,
                    thumbnail_url=_public_video_thumbnail_url(video.image),
                    description=video.description,
                    upload_date=video.upload_date,
                )
            )
    has_more = offset + len(items) < total
    return VideoListPage(
        items=items,
        total=total,
        page=page,
        page_size=page_size,
        has_more=has_more,
    )


@router.post("/{video_id}/play-audit")
def audit_video_play(
    video_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict:
    """PHP `show.php` play tracking: used by admin video-activity CSV."""
    scope = _video_scope(db, current_user)
    video = db.query(Video).filter(Video.id == video_id, Video.status == "1").first()
    if not video:
        raise HTTPException(status_code=404, detail="Video not found")
    _ensure_video_in_scope(db, current_user, video, scope)
    if not _subscription_in_csv(current_user.subscription, video.batch):
        raise HTTPException(status_code=403, detail="Video not available for your subscription.")
    db.add(
        Audit(
            user_id=current_user.id,
            file_id=video.id,
            file_type="video",
            activity="Video Details Page Play Video",
            activity_details=f"Play Video - {video.title}",
            activity_datetime=datetime.utcnow(),
        )
    )
    db.commit()
    return {"status": "ok"}


@router.post("/{video_id}/progress", response_model=VideoProgressResponse)
def record_video_progress(
    video_id: int,
    payload: VideoProgressRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VideoProgressResponse:
    """Accumulate played seconds for dashboard KPIs (heartbeat from the player)."""
    scope = _video_scope(db, current_user)
    video = db.query(Video).filter(Video.id == video_id, Video.status == "1").first()
    if not video:
        raise HTTPException(status_code=404, detail="Video not found")
    _ensure_video_in_scope(db, current_user, video, scope)
    if not _subscription_in_csv(current_user.subscription, video.batch):
        raise HTTPException(status_code=403, detail="Video not available for your subscription.")

    row = upsert_watch_progress(
        db,
        user_id=current_user.id,
        video_id=video.id,
        delta_seconds=payload.delta_seconds,
        position_seconds=payload.position_seconds,
        duration_seconds=payload.duration_seconds,
    )
    return VideoProgressResponse(
        video_id=video.id,
        watched_seconds=int(row.watched_seconds or 0),
        last_position_seconds=row.last_position_seconds,
        is_watched=is_video_watched(row.watched_seconds, threshold=WATCHED_THRESHOLD_SECONDS),
    )


@router.get("/{video_id}", response_model=VideoDetail)
def get_video_detail(
    video_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VideoDetail:
    scope = _video_scope(db, current_user)

    video = db.query(Video).filter(Video.id == video_id, Video.status == "1").first()
    if not video:
        raise HTTPException(status_code=404, detail="Video not found")
    _ensure_video_in_scope(db, current_user, video, scope)

    folder_key, folder_name = _folder_label_from_video_csv(db, video)
    if not _subscription_in_csv(current_user.subscription, video.batch):
        raise HTTPException(
            status_code=403,
            detail=(
                "Video not available for your subscription. "
                f"Your batch is “{(current_user.subscription or '').strip() or 'unknown'}”. "
                "Ask admin to add this batch on the video’s Batch field."
            ),
        )

    if not (video.video_link or "").strip():
        raise HTTPException(
            status_code=404,
            detail="This video has no playable link configured. Please contact support or your admin.",
        )

    # PHP Videos::video_details — page open audit.
    db.add(
        Audit(
            user_id=current_user.id,
            file_id=video.id,
            file_type="video",
            activity="Video Details Page Open",
            activity_details=f"Video Title - {video.title}",
            activity_datetime=datetime.utcnow(),
        )
    )
    db.commit()

    prog = (
        db.query(UserVideoProgress)
        .filter(
            UserVideoProgress.user_id == current_user.id,
            UserVideoProgress.video_id == video.id,
        )
        .first()
    )
    resume = progress_fields_from_row(prog)

    return VideoDetail(
        id=video.id,
        title=video.title,
        description=video.description,
        folder_id=folder_key,
        folder_name=folder_name,
        thumbnail_url=_public_video_thumbnail_url(video.image),
        video_url=video.video_link,
        upload_date=video.upload_date,
        **resume,
    )


@router.post("/{video_id}/questions", response_model=VideoQuestionCreateResponse)
def submit_video_question(
    video_id: int,
    payload: VideoQuestionCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VideoQuestionCreateResponse:
    scope = _video_scope(db, current_user)

    question_text = payload.question.strip()
    if not question_text:
        raise HTTPException(status_code=400, detail="Question is required.")

    video = db.query(Video).filter(Video.id == video_id, Video.status == "1").first()
    if not video:
        raise HTTPException(status_code=404, detail="Video not found")
    _ensure_video_in_scope(db, current_user, video, scope)

    db.add(
        VideoQuestion(
            users_id=current_user.id,
            question=question_text,
            created_at=datetime.utcnow(),
        )
    )
    db.commit()

    return VideoQuestionCreateResponse(
        status="ok",
        message="Question submitted successfully.",
    )
