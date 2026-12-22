from __future__ import annotations

import io
from unittest.mock import MagicMock

import pytest
from fastapi import UploadFile

from app.services.whatsapp_contact_upload import _parse_csv_stream, list_title_for_upload


def test_parse_csv_with_headers():
    raw = io.BytesIO(
        b"phone,name,email\n9876543210,Alice,a@example.com\n919876543211,Bob,\n"
    )
    rows = _parse_csv_stream(raw)
    assert len(rows) == 2
    assert rows[0].phone == "919876543210"
    assert rows[0].name == "Alice"
    assert rows[0].email == "a@example.com"


def test_list_title_format():
    from datetime import datetime

    db = MagicMock()
    db.query.return_value.scalar.return_value = 0
    assert list_title_for_upload(db, datetime(2026, 12, 19, 11, 30, 0)) == "Upload 1"
    db.query.return_value.scalar.return_value = 4
    assert list_title_for_upload(db) == "Upload 5"


def test_parse_csv_skips_opt_out():
    raw = io.BytesIO(
        b"phone_number,marketing_opt_in\n9876543210,yes\n9876543211,no\n"
    )
    rows = _parse_csv_stream(raw)
    assert len(rows) == 1
    assert rows[0].phone == "919876543210"


def test_parse_csv_no_header_two_columns():
    raw = io.BytesIO(b"9876543210,Charlie\n")
    rows = _parse_csv_stream(raw)
    assert len(rows) == 1
    assert rows[0].phone == "919876543210"
    assert rows[0].name == "Charlie"