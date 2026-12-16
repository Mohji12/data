"""Upload files to Google Drive (service account or local OAuth)."""

from __future__ import annotations

import logging
from pathlib import Path
from typing import Any

logger = logging.getLogger(__name__)

SERVICE_ACCOUNT_SCOPES = ("https://www.googleapis.com/auth/drive.file",)
OAUTH_SCOPES = ("https://www.googleapis.com/auth/drive",)


def build_drive_service(
    *,
    service_account_json: str | None = None,
    oauth_client_json: str | None = None,
    oauth_token_json: str | None = None,
) -> Any:
    """Service account (server) or OAuth token (local desktop with your Google account)."""
    from googleapiclient.discovery import build

    sa = (service_account_json or "").strip()
    if sa and Path(sa).is_file():
        from google.oauth2 import service_account

        creds = service_account.Credentials.from_service_account_file(
            sa,
            scopes=list(SERVICE_ACCOUNT_SCOPES),
        )
        return build("drive", "v3", credentials=creds, cache_discovery=False)

    client_path = (oauth_client_json or "").strip()
    token_path = (oauth_token_json or "").strip()
    if client_path and token_path and Path(client_path).is_file():
        from google.auth.transport.requests import Request
        from google.oauth2.credentials import Credentials

        token_file = Path(token_path)
        creds: Credentials | None = None
        if token_file.is_file():
            creds = Credentials.from_authorized_user_file(str(token_file), list(OAUTH_SCOPES))
        if not creds or not creds.valid:
            if creds and creds.expired and creds.refresh_token:
                creds.refresh(Request())
            else:
                from google_auth_oauthlib.flow import InstalledAppFlow

                flow = InstalledAppFlow.from_client_secrets_file(client_path, list(OAUTH_SCOPES))
                creds = flow.run_local_server(port=0)
            token_file.parent.mkdir(parents=True, exist_ok=True)
            token_file.write_text(creds.to_json(), encoding="utf-8")
        return build("drive", "v3", credentials=creds, cache_discovery=False)

    raise RuntimeError(
        "Google Drive not configured. Set GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON (server) or "
        "GOOGLE_DRIVE_OAUTH_CLIENT_JSON + GOOGLE_DRIVE_OAUTH_TOKEN_JSON (local). "
        "Run: python scripts/google_drive_oauth_login.py"
    )


def _service(
    *,
    service_account_json: str | None,
    oauth_client_json: str | None = None,
    oauth_token_json: str | None = None,
) -> Any:
    return build_drive_service(
        service_account_json=service_account_json,
        oauth_client_json=oauth_client_json,
        oauth_token_json=oauth_token_json,
    )


def upload_file_to_folder(
    local_path: Path,
    *,
    folder_id: str,
    service_account_json: str = "",
    oauth_client_json: str = "",
    oauth_token_json: str = "",
    display_name: str | None = None,
    mime_type: str = "application/sql",
    share_reader_email: str | None = None,
) -> dict[str, str]:
    """Upload a file into a Drive folder. Returns id and webViewLink."""
    from googleapiclient.http import MediaFileUpload

    path = Path(local_path)
    if not path.is_file():
        raise FileNotFoundError(path)

    name = (display_name or path.name).strip()
    service = _service(
        service_account_json=service_account_json,
        oauth_client_json=oauth_client_json,
        oauth_token_json=oauth_token_json,
    )
    metadata: dict[str, Any] = {"name": name, "parents": [folder_id]}
    media = MediaFileUpload(str(path), mimetype=mime_type, resumable=True)
    created = (
        service.files()
        .create(body=metadata, media_body=media, fields="id,webViewLink,name")
        .execute()
    )
    file_id = str(created.get("id") or "")
    link = str(created.get("webViewLink") or f"https://drive.google.com/file/d/{file_id}/view")

    if share_reader_email and file_id and (service_account_json or "").strip():
        try:
            service.permissions().create(
                fileId=file_id,
                body={"type": "user", "role": "reader", "emailAddress": share_reader_email.strip()},
                sendNotificationEmail=False,
            ).execute()
        except Exception as exc:
            logger.warning("Drive reader share for %s failed: %s", share_reader_email, exc)

    logger.info("Uploaded %s -> Drive file %s", path, file_id)
    return {"id": file_id, "webViewLink": link, "name": str(created.get("name") or name)}


def prune_folder_backups(
    *,
    folder_id: str,
    service_account_json: str = "",
    oauth_client_json: str = "",
    oauth_token_json: str = "",
    name_prefix: str,
    keep_count: int,
) -> int:
    """Delete oldest files in folder whose names start with prefix; keep newest keep_count."""
    if keep_count < 1:
        return 0

    service = _service(
        service_account_json=service_account_json,
        oauth_client_json=oauth_client_json,
        oauth_token_json=oauth_token_json,
    )
    q = f"'{folder_id}' in parents and trashed = false"
    files: list[dict[str, str]] = []
    page_token: str | None = None
    while True:
        resp = (
            service.files()
            .list(
                q=q,
                fields="nextPageToken, files(id, name, createdTime)",
                pageSize=200,
                pageToken=page_token,
                orderBy="createdTime desc",
            )
            .execute()
        )
        for item in resp.get("files") or []:
            name = str(item.get("name") or "")
            if name.startswith(name_prefix):
                files.append(
                    {
                        "id": str(item.get("id") or ""),
                        "name": name,
                        "createdTime": str(item.get("createdTime") or ""),
                    }
                )
        page_token = resp.get("nextPageToken")
        if not page_token:
            break

    files.sort(key=lambda x: x["createdTime"], reverse=True)
    to_delete = files[keep_count:]
    deleted = 0
    for item in to_delete:
        fid = item["id"]
        if not fid:
            continue
        service.files().delete(fileId=fid).execute()
        deleted += 1
        logger.info("Pruned old backup %s", item["name"])
    return deleted