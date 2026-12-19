from __future__ import annotations

import logging
import os
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Optional

logger = logging.getLogger(__name__)
from urllib.parse import urlparse

from fastapi import HTTPException, Request, UploadFile

from app.core.config import get_settings
from app.services.s3_storage import s3_uploads_enabled, upload_user_document

ALLOWED_EXTENSIONS = {".pdf", ".jpg", ".jpeg", ".png", ".webp"}
MAX_FILE_BYTES = 5 * 1024 * 1024


def save_registration_document(file: UploadFile) -> str:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in ALLOWED_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Unsupported document type")

    content = file.file.read()
    if len(content) > MAX_FILE_BYTES:
        raise HTTPException(status_code=400, detail="Document exceeds 5MB limit")

    settings = get_settings()
    if s3_uploads_enabled(settings):
        return upload_user_document(content, suffix, settings)

    uploads_dir = Path(__file__).resolve().parent.parent.parent / "uploads" / "registration"
    os.makedirs(uploads_dir, exist_ok=True)
    filename = f"{uuid.uuid4().hex}{suffix}"
    path = uploads_dir / filename
    path.write_bytes(content)
    return filename


MAX_VIDEO_BYTES = 200 * 1024 * 1024


def save_batch_brochure(file: UploadFile) -> str:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix != ".pdf":
        raise HTTPException(status_code=400, detail="Only PDF brochure is allowed")

    content = file.file.read()
    if len(content) > MAX_FILE_BYTES:
        raise HTTPException(status_code=400, detail="Brochure exceeds 5MB limit")

    uploads_dir = Path(__file__).resolve().parent.parent.parent / "uploads" / "brochures"
    os.makedirs(uploads_dir, exist_ok=True)
    filename = f"{uuid.uuid4().hex}{suffix}"
    (uploads_dir / filename).write_bytes(content)
    return filename


def save_batch_video(file: UploadFile) -> str:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in {".mp4", ".mov", ".avi", ".mkv"}:
        raise HTTPException(status_code=400, detail="Unsupported video format. Use MP4, MOV, AVI, or MKV.")

    # Note: For large videos, reading into memory might be risky. 
    # But for now, we follow the pattern of other upload functions.
    content = file.file.read()
    if len(content) > MAX_VIDEO_BYTES:
        raise HTTPException(status_code=400, detail="Video exceeds 200MB limit")

    uploads_dir = Path(__file__).resolve().parent.parent.parent / "uploads" / "batch_videos"
    os.makedirs(uploads_dir, exist_ok=True)
    filename = f"{uuid.uuid4().hex}{suffix}"
    (uploads_dir / filename).write_bytes(content)
    return filename


def video_thumbnail_upload_dir() -> Path:
    """Matches legacy PHP path segment: upload/video/image/"""
    return Path(__file__).resolve().parent.parent.parent / "uploads" / "video" / "image"


# These hosts do not serve uploads/video/image. krintixsample returns HTML; the
# marketing site is the public website, not the API.
_BLOCKED_THUMBNAIL_HOSTS = {
    "krintixsample.site",
    "www.krintixsample.site",
    "harishcriticalcareclasses.com",
    "www.harishcriticalcareclasses.com",
}
_VIDEO_THUMBNAIL_API = "https://new.harishcriticalcareclasses.com"


def _usable_thumbnail_base(url: str) -> Optional[str]:
    base = (url or "").strip().rstrip("/")
    if not base:
        return None
    host = (urlparse(base).hostname or "").lower()
    if not host or host in {"127.0.0.1", "localhost", "0.0.0.0"}:
        return None
    if host in _BLOCKED_THUMBNAIL_HOSTS:
        return None
    return base


def public_video_thumbnail_url(image: Optional[str]) -> Optional[str]:
    """URL for a file stored under uploads/video/image and served at /upload/video/image/.

    Those files live on the API host. krintixsample.site and the marketing site
    return a web page for this path, so they are never used.
    """
    raw = (image or "").strip().replace("\\", "/")
    if not raw:
        return None
    marker = "/upload/video/image/"
    if raw.startswith("http://") or raw.startswith("https://"):
        idx = raw.find(marker)
        name = raw[idx + len(marker):] if idx >= 0 else raw.split("/")[-1]
    else:
        name = raw.split("/")[-1]
    name = name.split("?")[0].split("#")[0].strip()
    if not name or name in {".", "..", "0", "null"} or "/" in name:
        return None
    settings = get_settings()
    base = _usable_thumbnail_base(settings.api_public_base_url) or _usable_thumbnail_base(
        settings.legacy_upload_base_url
    )
    if not base:
        configured = f"{settings.api_public_base_url} {settings.legacy_upload_base_url}".lower()
        if "127.0.0.1" in configured or "localhost" in configured:
            return f"/upload/video/image/{name}"
        base = _VIDEO_THUMBNAIL_API
    return f"{base}/upload/video/image/{name}"


def question_image_upload_dir() -> Path:
    """Legacy PHP: upload/questions/image/"""
    return Path(__file__).resolve().parent.parent.parent / "uploads" / "questions" / "image"


def save_question_image(file: UploadFile) -> str:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in {".jpg", ".jpeg", ".png", ".webp"}:
        raise HTTPException(status_code=400, detail="Unsupported image type")
    content = file.file.read()
    if len(content) > MAX_FILE_BYTES:
        raise HTTPException(status_code=400, detail="Image exceeds 5MB limit")
    d = question_image_upload_dir()
    os.makedirs(d, exist_ok=True)
    filename = f"{uuid.uuid4().hex}{suffix}"
    (d / filename).write_bytes(content)
    return filename


def remove_question_image_file(filename: Optional[str]) -> None:
    if not filename or not str(filename).strip():
        return
    fn = str(filename).strip()
    for root in (question_image_upload_dir(), Path(__file__).resolve().parent.parent.parent / "uploads" / "question_images"):
        p = root / fn
        if p.is_file():
            try:
                p.unlink()
            except OSError:
                pass


def save_video_thumbnail(file: UploadFile) -> str:
    """Admin video list thumbnail → uploads/video/image/ (same relative path as PHP)."""
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in {".jpg", ".jpeg", ".png", ".webp"}:
        raise HTTPException(status_code=400, detail="Unsupported image type")
    content = file.file.read()
    if len(content) > MAX_FILE_BYTES:
        raise HTTPException(status_code=400, detail="Image exceeds 5MB limit")
    d = video_thumbnail_upload_dir()
    os.makedirs(d, exist_ok=True)
    filename = f"{uuid.uuid4().hex}{suffix}"
    (d / filename).write_bytes(content)
    return filename


def whatsapp_image_upload_dir() -> Path:
    """Admin WhatsApp campaign images (served at /upload/whatsapp/)."""
    return Path(__file__).resolve().parent.parent.parent / "uploads" / "whatsapp"


@dataclass(frozen=True)
class WhatsAppImageSaveResult:
    filename: str
    public_url: str | None = None
    storage: Literal["disk", "cloudinary"] = "disk"
    relative_path: str | None = None


def _whatsapp_header_cloudinary_enabled() -> bool:
    settings = get_settings()
    if not settings.whatsapp_header_use_cloudinary:
        return False
    from app.services.cloudinary_storage import cloudinary_configured

    return cloudinary_configured()


def save_whatsapp_image(file: UploadFile) -> WhatsAppImageSaveResult:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in {".jpg", ".jpeg", ".png", ".webp"}:
        raise HTTPException(status_code=400, detail="Unsupported image type. Use JPG, PNG, or WEBP.")
    content = file.file.read()
    if len(content) > MAX_FILE_BYTES:
        raise HTTPException(status_code=400, detail="Image exceeds 5MB limit")

    file_id = f"{uuid.uuid4().hex}{suffix}"

    if _whatsapp_header_cloudinary_enabled():
        from app.services.cloudinary_storage import upload_image_bytes

        settings = get_settings()
        try:
            secure_url = upload_image_bytes(
                content,
                folder=settings.whatsapp_header_cloudinary_folder,
            )
            return WhatsAppImageSaveResult(
                filename=file_id,
                public_url=secure_url,
                storage="cloudinary",
                relative_path=None,
            )
        except Exception as exc:
            logger.warning("Cloudinary WhatsApp header upload failed, saving to disk: %s", exc)

    d = whatsapp_image_upload_dir()
    os.makedirs(d, exist_ok=True)
    (d / file_id).write_bytes(content)
    rel = f"/upload/whatsapp/{file_id}"
    return WhatsAppImageSaveResult(filename=file_id, storage="disk", relative_path=rel)


def whatsapp_image_path(filename: str) -> Path:
    fn = Path((filename or "").strip()).name
    if not fn:
        raise HTTPException(status_code=400, detail="Invalid image filename")
    return whatsapp_image_upload_dir() / fn


def validate_public_https_media_url(url: str) -> None:
    """Meta/WapBlaster must fetch header media from a public HTTPS URL."""
    from urllib import error, request
    from urllib.parse import urlparse

    raw = (url or "").strip()
    if not raw:
        raise HTTPException(status_code=422, detail="Header image URL is required")
    parsed = urlparse(raw)
    if parsed.scheme.lower() != "https":
        raise HTTPException(
            status_code=422,
            detail="Header image must use HTTPS so Meta can download it (set API_PUBLIC_BASE_URL or paste a CDN URL).",
        )
    req = request.Request(
        raw,
        method="GET",
        headers={"Range": "bytes=0-1023", "User-Agent": "CriticalCare-WhatsApp/1.0"},
    )
    try:
        with request.urlopen(req, timeout=12) as resp:
            code = int(resp.status or 0)
            if code >= 400:
                raise HTTPException(
                    status_code=422,
                    detail=(
                        f"Header image URL returned HTTP {code}. Meta cannot load this file. "
                        f"If you run the API locally, the image must be on the same public host as API_PUBLIC_BASE_URL "
                        f"(upload on production or use a hosted image URL). URL: {raw}"
                    ),
                )
    except HTTPException:
        raise
    except error.HTTPError as exc:
        if exc.code in (200, 206):
            return
        raise HTTPException(
            status_code=422,
            detail=(
                f"Header image URL not reachable (HTTP {exc.code}). "
                f"Upload the image on your production API or paste a public HTTPS image link. URL: {raw}"
            ),
        ) from exc
    except error.URLError as exc:
        raise HTTPException(
            status_code=422,
            detail=f"Header image URL could not be fetched: {exc.reason or exc}. URL: {raw}",
        ) from exc


def public_https_base_from_request(request: Request | None) -> str | None:
    if request is None:
        return None
    proto = (request.headers.get("x-forwarded-proto") or request.url.scheme or "").split(",")[0].strip().lower()
    host = (request.headers.get("x-forwarded-host") or request.headers.get("host") or "").split(",")[0].strip()
    if not host or proto != "https":
        return None
    host_lower = host.lower()
    if "localhost" in host_lower or "127.0.0.1" in host_lower:
        return None
    # Standard HTTPS port — drop :443 from Host if present.
    if host_lower.endswith(":443"):
        host = host[:-4]
    return f"https://{host}"


def whatsapp_image_public_url(filename: str) -> str:
    settings = get_settings()
    base = (settings.api_public_base_url or "").strip().rstrip("/")
    if not base or not base.lower().startswith("https://"):
        raise HTTPException(
            status_code=422,
            detail=(
                "API_PUBLIC_BASE_URL must be a public HTTPS URL so Meta can fetch images for templates. "
                "For image + free text (24h window), use Send mode: Free text."
            ),
        )
    fn = Path((filename or "").strip()).name
    return f"{base}/upload/whatsapp/{fn}"


def whatsapp_image_public_url_candidates(filename: str, request: Request | None = None) -> list[str]:
    """HTTPS URLs Meta may use to fetch a stored whatsapp header image (same file on this API host)."""
    fn = Path((filename or "").strip()).name
    if not fn:
        return []
    rel = f"/upload/whatsapp/{fn}"
    bases: list[str] = []
    settings = get_settings()
    from_request = public_https_base_from_request(request)
    if from_request:
        bases.append(from_request.rstrip("/"))
    media_base = (settings.whatsapp_media_public_base_url or "").strip().rstrip("/")
    if media_base.lower().startswith("https://") and media_base not in bases:
        bases.append(media_base)
    configured = (settings.api_public_base_url or "").strip().rstrip("/")
    if configured.lower().startswith("https://") and configured not in bases:
        bases.append(configured)
    return [f"{base}{rel}" for base in bases]


def resolve_reachable_whatsapp_image_public_url(
    filename: str,
    request: Request | None = None,
) -> tuple[str, bool, list[str]]:
    """
    Pick a public HTTPS URL for a file just saved on this server.
    Returns (best_url, reachable_by_meta, all_candidates).
    """
    candidates = whatsapp_image_public_url_candidates(filename, request)
    if not candidates:
        try:
            return whatsapp_image_public_url(filename), False, []
        except HTTPException:
            raise HTTPException(
                status_code=422,
                detail="API_PUBLIC_BASE_URL must be a public HTTPS URL for template header images.",
            ) from None

    on_disk = whatsapp_image_path(filename).is_file()
    req_base = public_https_base_from_request(request)
    if on_disk and req_base:
        # EC2/nginx serves this host → uvicorn; skip hairpin self-HTTP checks (often fail from inside).
        trusted = f"{req_base.rstrip('/')}/upload/whatsapp/{Path(filename).name}"
        return trusted, True, candidates

    for url in candidates:
        try:
            validate_public_https_media_url(url)
            return url, True, candidates
        except HTTPException:
            continue
        except Exception as exc:
            logger.warning("WhatsApp header URL check failed for %s: %s", url, exc)
            continue

    primary = candidates[0] if candidates else whatsapp_image_public_url(filename)
    if on_disk:
        logger.warning(
            "WhatsApp header %s is on disk but public URL check failed (tried %s)",
            filename,
            candidates,
        )
    return primary, False, candidates


def campaign_image_upload_dir() -> Path:
    return Path(__file__).resolve().parent.parent.parent / "uploads" / "campaigns"


def save_campaign_image(file: UploadFile) -> str:
    return save_admin_image(file, "campaigns")


def load_campaign_hero_bytes(filename: str) -> tuple[bytes, str] | None:
    """Return (bytes, image-subtype) for a stored campaign hero file, if it exists locally."""
    fn = Path((filename or "").strip()).name
    if not fn or fn.startswith("."):
        return None
    path = campaign_image_upload_dir() / fn
    if not path.is_file():
        return None
    suffix = path.suffix.lower().lstrip(".")
    subtype = {"jpg": "jpeg", "jpeg": "jpeg", "png": "png", "gif": "gif", "webp": "webp"}.get(suffix, "jpeg")
    return path.read_bytes(), subtype


def campaign_image_public_url(filename: str) -> str:
    settings = get_settings()
    base = (settings.api_public_base_url or "").strip().rstrip("/")
    fn = Path((filename or "").strip()).name
    if not fn:
        return ""
    if base:
        return f"{base}/upload/campaigns/{fn}"
    return f"/upload/campaigns/{fn}"


def testimonial_image_upload_dir() -> Path:
    return Path(__file__).resolve().parent.parent.parent / "uploads" / "testimonials"


def testimonial_image_public_url(filename: str) -> str:
    """Public URL for a file under uploads/testimonials served at /upload/testimonials/."""
    settings = get_settings()
    base = (settings.api_public_base_url or "").strip().rstrip("/")
    fn = Path((filename or "").strip()).name
    if not fn:
        return ""
    if base:
        return f"{base}/upload/testimonials/{fn}"
    return f"/upload/testimonials/{fn}"


def remove_testimonial_image_file(filename: Optional[str]) -> None:
    fn = Path((filename or "").strip()).name
    if not fn:
        return
    p = testimonial_image_upload_dir() / fn
    if p.is_file():
        try:
            p.unlink()
        except OSError:
            pass


def save_admin_image(file: UploadFile, kind: str) -> str:
    suffix = Path(file.filename or "").suffix.lower()
    if suffix not in {".jpg", ".jpeg", ".png", ".webp"}:
        raise HTTPException(status_code=400, detail="Unsupported image type")
    content = file.file.read()
    if len(content) > MAX_FILE_BYTES:
        raise HTTPException(status_code=400, detail="Image exceeds 5MB limit")
    uploads_dir = Path(__file__).resolve().parent.parent.parent / "uploads" / kind
    os.makedirs(uploads_dir, exist_ok=True)
    filename = f"{uuid.uuid4().hex}{suffix}"
    (uploads_dir / filename).write_bytes(content)
    return filename
