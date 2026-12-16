#!/usr/bin/env python3
"""One-time Google sign-in for local Drive uploads (your existing Google account)."""
from __future__ import annotations

import os
import sys
from pathlib import Path

_BACKEND = Path(__file__).resolve().parents[1]
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

from app.services.google_drive import build_drive_service  # noqa: E402


def main() -> int:
    client = (
        os.getenv("GOOGLE_DRIVE_OAUTH_CLIENT_JSON")
        or str(_BACKEND / "secrets" / "google-oauth-client.json")
    ).strip()
    token = (
        os.getenv("GOOGLE_DRIVE_OAUTH_TOKEN_JSON")
        or str(_BACKEND / "secrets" / "google-drive-token.json")
    ).strip()

    if not Path(client).is_file():
        print(
            "Download OAuth Desktop client JSON from Google Cloud Console and save as:\n"
            f"  {client}\n"
            "Enable Google Drive API, OAuth consent screen, Credentials → Desktop app."
        )
        return 1

    print("Opening browser for Google sign-in (use the account that owns the backup folder)...")
    build_drive_service(oauth_client_json=client, oauth_token_json=token)
    print(f"Saved token: {token}")
    print("Run: python scripts/hourly_db_backup_to_drive.py")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())