from __future__ import annotations

from io import BytesIO

import pytest
from fastapi import UploadFile

from app.services import uploads as uploads_mod


def test_save_whatsapp_image_uses_cloudinary_when_enabled(monkeypatch):
    monkeypatch.setattr(uploads_mod, "_whatsapp_header_cloudinary_enabled", lambda: True)

    import app.services.cloudinary_storage as cs

    monkeypatch.setattr(
        cs,
        "upload_image_bytes",
        lambda content, *, folder: "https://res.cloudinary.com/demo/image/upload/v1/x.jpg",
    )

    file = UploadFile(filename="a.jpg", file=BytesIO(b"\xff\xd8\xff"))
    result = uploads_mod.save_whatsapp_image(file)
    assert result.storage == "cloudinary"
    assert result.public_url.startswith("https://")


def test_save_whatsapp_image_falls_back_to_disk_when_cloudinary_fails(monkeypatch, tmp_path):
    monkeypatch.setattr(uploads_mod, "_whatsapp_header_cloudinary_enabled", lambda: True)
    monkeypatch.setattr(uploads_mod, "whatsapp_image_upload_dir", lambda: tmp_path)

    import app.services.cloudinary_storage as cs

    def _boom(*_a, **_k):
        raise RuntimeError("cloudinary down")

    monkeypatch.setattr(cs, "upload_image_bytes", _boom)

    file = UploadFile(filename="a.png", file=BytesIO(b"\x89PNG\r\n\x1a\n"))
    result = uploads_mod.save_whatsapp_image(file)
    assert result.storage == "disk"
    assert (tmp_path / result.filename).is_file()


def test_save_whatsapp_image_disk_when_cloudinary_disabled(monkeypatch, tmp_path):
    monkeypatch.setattr(uploads_mod, "_whatsapp_header_cloudinary_enabled", lambda: False)
    monkeypatch.setattr(uploads_mod, "whatsapp_image_upload_dir", lambda: tmp_path)

    file = UploadFile(filename="a.png", file=BytesIO(b"\x89PNG\r\n\x1a\n"))
    result = uploads_mod.save_whatsapp_image(file)
    assert result.storage == "disk"
    assert result.relative_path
    assert (tmp_path / result.filename).is_file()