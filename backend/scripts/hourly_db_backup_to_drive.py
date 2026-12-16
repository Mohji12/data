#!/usr/bin/env python3
"""
Hourly MySQL backup: full .sql (CREATE + INSERT) → Google Drive → email with link.

Run manually:
  python scripts/hourly_db_backup_to_drive.py

Production: enable deploy/criticalcare-db-backup.timer on the API server.
"""
from __future__ import annotations

import argparse
import gzip
import logging
import os
import sys
from datetime import datetime, timezone
from pathlib import Path

_BACKEND = Path(__file__).resolve().parents[1]
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

import importlib.util

from app.core.config import get_settings  # noqa: E402
from app.services.google_drive import prune_folder_backups, upload_file_to_folder  # noqa: E402
from app.services.mailer import send_html_email  # noqa: E402

_export_spec = importlib.util.spec_from_file_location(
    "export_database_sql", _BACKEND / "scripts" / "export_database_sql.py"
)
assert _export_spec and _export_spec.loader
_export = importlib.util.module_from_spec(_export_spec)
_export_spec.loader.exec_module(_export)
_apply_db_env_overrides = _export._apply_db_env_overrides
_default_output_path = _export._default_output_path
_find_mysqldump = _export._find_mysqldump
export_via_mysqldump = _export.export_via_mysqldump
export_via_python = _export.export_via_python

logger = logging.getLogger("db_backup")


def _run_export(output: Path, method: str) -> None:
    settings = get_settings()
    _apply_db_env_overrides(settings)
    if method == "auto":
        use = "mysqldump" if _find_mysqldump() else "python"
    else:
        use = method
    logger.info("Export method: %s -> %s", use, output)
    try:
        if use == "mysqldump":
            export_via_mysqldump(settings, output, tables=None, schema_only=False, data_only=False)
        else:
            export_via_python(
                settings,
                output,
                tables=None,
                schema_only=False,
                data_only=False,
                batch_rows=200,
            )
    except RuntimeError as exc:
        if use == "mysqldump" and method == "auto":
            logger.warning("mysqldump failed (%s); using Python export", exc)
            export_via_python(
                settings,
                output,
                tables=None,
                schema_only=False,
                data_only=False,
                batch_rows=200,
            )
        else:
            raise


def _maybe_gzip(sql_path: Path, enabled: bool) -> Path:
    if not enabled:
        return sql_path
    gz_path = sql_path.with_suffix(sql_path.suffix + ".gz")
    with sql_path.open("rb") as src, gzip.open(gz_path, "wb", compresslevel=6) as dst:
        while chunk := src.read(1024 * 1024):
            dst.write(chunk)
    sql_path.unlink(missing_ok=True)
    return gz_path


def _acquire_lock(lock_path: Path) -> tuple[object | None, bool]:
    """Return (lock handle, ok_to_run). ok_to_run is False if another Unix job holds the lock."""
    try:
        import fcntl  # Unix only
    except ImportError:
        return None, True
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    handle = lock_path.open("w")
    try:
        fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        handle.close()
        return None, False
    handle.write(str(os.getpid()))
    handle.flush()
    return handle, True


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="MySQL backup to Google Drive + email.")
    parser.add_argument("--method", choices=("auto", "mysqldump", "python"), default="auto")
    parser.add_argument("--dry-run", action="store_true", help="Export only; skip Drive and email")
    parser.add_argument("--no-email", action="store_true")
    parser.add_argument("--no-upload", action="store_true")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    settings = get_settings()
    _apply_db_env_overrides(settings)

    folder_id = (os.getenv("DB_BACKUP_DRIVE_FOLDER_ID") or "14SxZoE2komnSWXyCTHiDreS1zeTHF9fF").strip()
    creds_path = (
        os.getenv("GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON")
        or os.getenv("GOOGLE_APPLICATION_CREDENTIALS")
        or ""
    ).strip()
    oauth_client = (os.getenv("GOOGLE_DRIVE_OAUTH_CLIENT_JSON") or "").strip()
    oauth_token = (os.getenv("GOOGLE_DRIVE_OAUTH_TOKEN_JSON") or "").strip()
    if not oauth_client:
        oauth_client = str(_BACKEND / "secrets" / "google-oauth-client.json")
    if not oauth_token:
        oauth_token = str(_BACKEND / "secrets" / "google-drive-token.json")
    notify_email = (os.getenv("DB_BACKUP_NOTIFY_EMAIL") or "mohangola47@gmail.com").strip()
    compress = os.getenv("DB_BACKUP_GZIP", "false").lower() in ("1", "true", "yes")
    keep_count = max(0, int(os.getenv("DB_BACKUP_DRIVE_KEEP_COUNT", "168")))

    lock_path = _BACKEND / "dumps" / ".backup.lock"
    lock, ok = _acquire_lock(lock_path)
    if not ok:
        logger.warning("Another backup is running; exit.")
        return 0

    sql_path = _default_output_path(settings.db_name)
    upload_path = sql_path
    drive_info: dict[str, str] = {}
    error: str | None = None

    try:
        _run_export(sql_path, args.method)
        upload_path = _maybe_gzip(sql_path, compress)

        if not args.dry_run and not args.no_upload:
            has_sa = bool(creds_path and Path(creds_path).is_file())
            has_oauth = Path(oauth_client).is_file() and (
                Path(oauth_token).is_file()
                or os.getenv("GOOGLE_DRIVE_ALLOW_OAUTH_BROWSER", "true").lower()
                in ("1", "true", "yes")
            )
            if not has_sa and not has_oauth:
                raise RuntimeError(
                    "Drive not configured. Server: GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON. "
                    "Local PC: save OAuth client JSON and run scripts/google_drive_oauth_login.py"
                )
            mime = "application/gzip" if upload_path.suffix.endswith(".gz") else "application/sql"
            drive_info = upload_file_to_folder(
                upload_path,
                folder_id=folder_id,
                service_account_json=creds_path if has_sa else "",
                oauth_client_json=oauth_client if not has_sa else "",
                oauth_token_json=oauth_token if not has_sa else "",
                mime_type=mime,
                share_reader_email=notify_email if has_sa else None,
            )
            if keep_count > 0:
                prefix = f"{settings.db_name}_"
                prune_folder_backups(
                    folder_id=folder_id,
                    service_account_json=creds_path if has_sa else "",
                    oauth_client_json=oauth_client if not has_sa else "",
                    oauth_token_json=oauth_token if not has_sa else "",
                    name_prefix=prefix,
                    keep_count=keep_count,
                )

        if not args.dry_run and not args.no_email and notify_email:
            if not settings.smtp_host:
                raise RuntimeError("SMTP_HOST is not configured; cannot send backup email.")
            link = drive_info.get("webViewLink") or f"https://drive.google.com/drive/folders/{folder_id}"
            size_mb = upload_path.stat().st_size / (1024 * 1024)
            now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC")
            subject = f"CCC database backup — {settings.db_name} — {now}"
            html = f"""
            <p>Hourly MySQL backup completed.</p>
            <ul>
              <li><strong>Database:</strong> {settings.db_name}</li>
              <li><strong>File:</strong> {upload_path.name} ({size_mb:.1f} MB)</li>
              <li><strong>Download:</strong> <a href="{link}">{link}</a></li>
              <li><strong>Drive folder:</strong> <a href="https://drive.google.com/drive/folders/{folder_id}">open folder</a></li>
            </ul>
            <p>Restore: <code>mysql -u USER -p DB_NAME &lt; backup.sql</code> (gunzip first if .sql.gz).</p>
            """
            send_html_email(notify_email, subject, html)

        logger.info("Backup finished: %s", upload_path.name)
        return 0
    except Exception as exc:
        error = str(exc)
        logger.exception("Backup failed")
        if notify_email and settings.smtp_host and not args.dry_run:
            try:
                send_html_email(
                    notify_email,
                    f"CCC database backup FAILED — {settings.db_name}",
                    f"<p>Backup failed at {datetime.now(timezone.utc).isoformat()}.</p><pre>{error}</pre>",
                )
            except Exception:
                logger.exception("Failure notification email could not be sent")
        return 1
    finally:
        if lock is not None:
            try:
                import fcntl

                fcntl.flock(lock.fileno(), fcntl.LOCK_UN)
            except Exception:
                pass
            lock.close()
        # Keep latest local copy in dumps/; optional remove uploaded raw file to save disk
        if os.getenv("DB_BACKUP_DELETE_LOCAL_AFTER_UPLOAD", "false").lower() in ("1", "true", "yes"):
            upload_path.unlink(missing_ok=True)


if __name__ == "__main__":
    raise SystemExit(main())