"""Upload raw files (e.g. SQL backups) to Cloudinary."""

from __future__ import annotations

import logging
import os
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)


def cloudinary_configured() -> bool:
    url = (os.getenv("CLOUDINARY_URL") or "").strip()
    if url:
        return True
    cloud_name = (os.getenv("CLOUDINARY_CLOUD_NAME") or "").strip()
    api_key = (os.getenv("CLOUDINARY_API_KEY") or "").strip()
    api_secret = (os.getenv("CLOUDINARY_API_SECRET") or "").strip()
    return bool(cloud_name and api_key and api_secret)


def configure_cloudinary() -> None:
    import cloudinary

    url = (os.getenv("CLOUDINARY_URL") or "").strip()
    if url:
        cloudinary.config(cloudinary_url=url, secure=True)
        return
    cloud_name = (os.getenv("CLOUDINARY_CLOUD_NAME") or "").strip()
    api_key = (os.getenv("CLOUDINARY_API_KEY") or "").strip()
    api_secret = (os.getenv("CLOUDINARY_API_SECRET") or "").strip()
    if not (cloud_name and api_key and api_secret):
        raise RuntimeError(
            "Set CLOUDINARY_URL or CLOUDINARY_CLOUD_NAME + CLOUDINARY_API_KEY + CLOUDINARY_API_SECRET"
        )
    cloudinary.config(cloud_name=cloud_name, api_key=api_key, api_secret=api_secret, secure=True)


def upload_raw_file(
    local_path: Path,
    *,
    folder: str = "db-backups",
    public_id: str | None = None,
    tags: list[str] | None = None,
) -> dict[str, Any]:
    """Upload as resource_type=raw; returns Cloudinary API response (secure_url, public_id, bytes, …)."""
    import cloudinary.uploader

    configure_cloudinary()
    path = Path(local_path)
    if not path.is_file():
        raise FileNotFoundError(path)

    options: dict[str, Any] = {
        "resource_type": "raw",
        "folder": folder.strip("/"),
        "use_filename": True,
        "unique_filename": False,
        "overwrite": True,
    }
    if public_id:
        options["public_id"] = public_id.strip("/")
    if tags:
        options["tags"] = tags

    logger.info("Cloudinary upload %s (folder=%s)", path.name, folder)
    result = cloudinary.uploader.upload(str(path), **options)
    return result


def upload_image_bytes(
    content: bytes,
    *,
    folder: str = "whatsapp-headers",
    public_id: str | None = None,
) -> str:
    """Upload image bytes; returns HTTPS secure_url suitable for WhatsApp template headers."""
    import cloudinary.uploader

    configure_cloudinary()
    options: dict[str, Any] = {
        "folder": folder.strip("/"),
        "resource_type": "image",
        "unique_filename": True,
        "overwrite": False,
    }
    if public_id:
        options["public_id"] = public_id.strip("/")
    logger.info("Cloudinary image upload (folder=%s, %s bytes)", folder, len(content))
    result = cloudinary.uploader.upload(content, **options)
    url = str(result.get("secure_url") or "").strip()
    if not url:
        raise RuntimeError("Cloudinary upload did not return secure_url")
    return url


def delete_resources_by_prefix(*, folder: str, name_prefix: str, keep_newest: int) -> int:
    """List raw assets under folder and delete oldest matching prefix, keeping newest N."""
    if keep_newest < 1:
        return 0

    import cloudinary.api

    configure_cloudinary()
    prefix = f"{folder.strip('/')}/"
    deleted = 0
    matched: list[dict[str, Any]] = []
    next_cursor = None
    while True:
        resp = cloudinary.api.resources(
            type="upload",
            resource_type="raw",
            prefix=prefix,
            max_results=500,
            next_cursor=next_cursor,
        )
        for item in resp.get("resources") or []:
            pub = str(item.get("public_id") or "")
            base = pub.split("/")[-1]
            if base.startswith(name_prefix):
                matched.append(
                    {
                        "public_id": pub,
                        "created_at": str(item.get("created_at") or ""),
                    }
                )
        next_cursor = resp.get("next_cursor")
        if not next_cursor:
            break

    matched.sort(key=lambda x: x["created_at"], reverse=True)
    import cloudinary.uploader

    for item in matched[keep_newest:]:
        cloudinary.uploader.destroy(item["public_id"], resource_type="raw")
        deleted += 1
        logger.info("Cloudinary pruned %s", item["public_id"])

    return deleted