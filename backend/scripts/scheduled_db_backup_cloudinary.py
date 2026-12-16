#!/usr/bin/env python3
"""
MySQL backup → .sql (CREATE + INSERT) → Cloudinary raw storage (every 4h via systemd / Task Scheduler).

  python scripts/scheduled_db_backup_cloudinary.py
  python scripts/scheduled_db_backup_cloudinary.py --one-db
  python scripts/scheduled_db_backup_cloudinary.py --dry-run
"""
from __future__ import annotations

import argparse
import gzip
import logging
import os
import shutil
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path

_BACKEND = Path(__file__).resolve().parents[1]
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

import importlib.util

from app.core.config import get_settings  # noqa: E402
from app.services.cloudinary_storage import delete_resources_by_prefix, upload_raw_file  # noqa: E402
from app.services.mailer import send_html_email  # noqa: E402

_export_spec = importlib.util.spec_from_file_location(
    "export_database_sql", _BACKEND / "scripts" / "export_database_sql.py"
)
assert _export_spec and _export_spec.loader
_export = importlib.util.module_from_spec(_export_spec)
_export_spec.loader.exec_module(_export)

logger = logging.getLogger("db_backup_cloudinary")


def _gzip(path: Path) -> Path:
    gz = path.with_suffix(path.suffix + ".gz")
    with path.open("rb") as src, gzip.open(gz, "wb", compresslevel=6) as dst:
        shutil.copyfileobj(src, dst, length=1024 * 1024)
    path.unlink(missing_ok=True)
    return gz


def _acquire_lock(lock_path: Path) -> tuple[object | None, bool]:
    try:
        import fcntl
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
    parser = argparse.ArgumentParser(description="SQL backup upload to Cloudinary.")
    parser.add_argument("--method", choices=("auto", "mysqldump", "python"), default="auto")
    parser.add_argument("--one-db", action="store_true", help="Only DB_NAME from .env (default: all user DBs)")
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--no-email", action="store_true")
    args = parser.parse_args(argv)

    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

    settings = get_settings()
    _export._apply_db_env_overrides(settings)

    folder = (os.getenv("DB_BACKUP_CLOUDINARY_FOLDER") or "db-backups").strip()
    notify = (os.getenv("DB_BACKUP_NOTIFY_EMAIL") or "mohangola47@gmail.com").strip()
    keep = max(0, int(os.getenv("DB_BACKUP_CLOUDINARY_KEEP_COUNT", "42")))
    gzip_files = os.getenv("DB_BACKUP_GZIP", "true").lower() in ("1", "true", "yes")
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")

    lock_path = _BACKEND / "dumps" / ".cloudinary_backup.lock"
    lock, ok = _acquire_lock(lock_path)
    if not ok:
        logger.warning("Another Cloudinary backup is running.")
        return 0

    method = args.method
    if method == "auto":
        method = "mysqldump" if _export._find_mysqldump() else "python"

    uploads: list[dict[str, str]] = []
    work_dir = Path(tempfile.mkdtemp(prefix="ccc_sql_backup_"))

    try:
        if args.one_db:
            sql_path = work_dir / f"{settings.db_name}_{stamp}.sql"
            logger.info("Exporting single database %s", settings.db_name)
            if method == "mysqldump":
                _export.export_via_mysqldump(
                    settings, sql_path, tables=None, schema_only=False, data_only=False
                )
            else:
                _export.export_via_python(
                    settings, sql_path, tables=None, schema_only=False, data_only=False, batch_rows=200
                )
            files = [sql_path]
        else:
            out_dir = work_dir / f"all_{stamp}"
            logger.info("Exporting all user databases")
            written = _export.export_all_databases(
                settings,
                method=method,
                out_dir=out_dir,
                combined_output=None,
                include_system=False,
                schema_only=False,
                data_only=False,
                batch_rows=200,
            )
            files = written

        for sql_path in files:
            upload_path = _gzip(sql_path) if gzip_files else sql_path
            pub_name = f"{stamp}/{upload_path.name}"
            if args.dry_run:
                uploads.append(
                    {
                        "name": upload_path.name,
                        "secure_url": f"(dry-run) {folder}/{pub_name}",
                        "bytes": str(upload_path.stat().st_size),
                    }
                )
                continue
            result = upload_raw_file(
                upload_path,
                folder=folder,
                public_id=f"{folder}/{stamp}/{upload_path.stem}",
                tags=["mysql-backup", settings.db_host],
            )
            uploads.append(
                {
                    "name": upload_path.name,
                    "secure_url": str(result.get("secure_url") or ""),
                    "bytes": str(result.get("bytes") or upload_path.stat().st_size),
                    "public_id": str(result.get("public_id") or ""),
                }
            )

        if not args.dry_run and keep > 0:
            delete_resources_by_prefix(folder=folder, name_prefix="", keep_newest=keep)

        if not args.dry_run and not args.no_email and notify and settings.smtp_host:
            rows = "".join(
                f"<li><a href=\"{u['secure_url']}\">{u['name']}</a> ({int(u['bytes']) // 1024} KB)</li>"
                for u in uploads
                if u.get("secure_url")
            )
            send_html_email(
                notify,
                f"CCC MySQL backup on Cloudinary — {stamp}",
                f"<p>Backup uploaded to Cloudinary folder <code>{folder}</code>.</p><ul>{rows}</ul>",
            )

        logger.info("Cloudinary backup done (%s file(s))", len(uploads))
        return 0
    except Exception as exc:
        logger.exception("Cloudinary backup failed")
        if notify and settings.smtp_host and not args.dry_run and not args.no_email:
            try:
                send_html_email(
                    notify,
                    "CCC MySQL Cloudinary backup FAILED",
                    f"<pre>{exc}</pre>",
                )
            except Exception:
                pass
        return 1
    finally:
        if lock is not None:
            try:
                import fcntl

                fcntl.flock(lock.fileno(), fcntl.LOCK_UN)
            except Exception:
                pass
            lock.close()
        shutil.rmtree(work_dir, ignore_errors=True)


if __name__ == "__main__":
    raise SystemExit(main())