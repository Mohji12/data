"""Public file serving (no auth) — Meta/WhatsApp must fetch header images over HTTPS."""

from __future__ import annotations

import mimetypes

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse

from app.services.uploads import whatsapp_image_path

router = APIRouter(tags=["public-uploads"])


@router.get("/upload/whatsapp/{filename}")
def serve_whatsapp_header_image(filename: str) -> FileResponse:
    path = whatsapp_image_path(filename)
    if not path.is_file():
        raise HTTPException(status_code=404, detail="Image not found")
    media_type, _ = mimetypes.guess_type(path.name)
    return FileResponse(path, media_type=media_type or "image/jpeg", filename=path.name)