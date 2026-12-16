#!/usr/bin/env python3
"""
Download upload files referenced in the database from the public API host.
Does NOT replace a full server uploads/ copy (orphan files need SSH — see scripts/pull_server_uploads.ps1).

  python scripts/mirror_referenced_uploads.py
  python scripts/mirror_referenced_uploads.py --base https://api.harishcriticalcareclasses.com
"""
from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path
from urllib.parse import urljoin, urlparse

_BACKEND = Path(__file__).resolve().parents[1]
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

import pymysql
import requests

from app.core.config import get_settings
from scripts.export_database_sql import _apply_db_env_overrides

API_PREFIXES = (
    "/upload/user/document_file/",
    "/upload/brochures/",
    "/upload/batch_videos/",
    "/upload/video/image/",
    "/upload/quiz/questions/",
    "/upload/whatsapp/",
    "/upload/campaigns/",
    "/upload/testimonials/",
)

FILENAME_RE = re.compile(
    r"(?:upload/(?:user/document_file|brochures|batch_videos|video/image|quiz/questions|whatsapp|campaigns|testimonials)/)?"
    r"([A-Za-z0-9._-]+\.(?:pdf|jpe?g|png|webp|mp4|mov|avi|mkv|gif))"
    r"(?:\?.*)?$",
    re.I,
)


def _collect_urls_from_db(conn) -> set[tuple[str, str]]:
    """Return set of (url_path, basename) e.g. (/upload/video/image/foo.jpg, foo.jpg)."""
    out: set[tuple[str, str]] = set()
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT TABLE_NAME, COLUMN_NAME
            FROM information_schema.COLUMNS
            WHERE TABLE_SCHEMA = DATABASE()
              AND DATA_TYPE IN ('varchar', 'text', 'mediumtext', 'longtext', 'char')
            """
        )
        columns = cur.fetchall()
        for table, column in columns:
            try:
                cur.execute(f"SELECT DISTINCT `{column}` FROM `{table}` WHERE `{column}` IS NOT NULL")
            except Exception:
                continue
            for (val,) in cur.fetchall():
                raw = str(val or "").strip()
                if not raw or len(raw) > 2000:
                    continue
                for prefix in API_PREFIXES:
                    if prefix.rstrip("/") in raw.replace("\\", "/"):
                        name = raw.split("/")[-1].split("?")[0]
                        if name and "." in name:
                            out.add((prefix + name, name))
                        break
                else:
                    m = FILENAME_RE.search(raw.replace("\\", "/"))
                    if m:
                        name = m.group(1)
                        for prefix in API_PREFIXES:
                            pass
                        if "/" in raw and "upload/" in raw:
                            path = "/" + raw.split("/", 1)[1] if raw.startswith("http") else raw
                            if not path.startswith("/upload/"):
                                for p in API_PREFIXES:
                                    if raw.endswith(name):
                                        out.add((p + name, name))
                            else:
                                out.add((path.split("?")[0], name))
    return out


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base", default="https://api.harishcriticalcareclasses.com")
    parser.add_argument("-o", "--output", type=Path, default=_BACKEND.parent / "server-mirror" / "referenced-uploads")
    parser.add_argument("--limit", type=int, default=0)
    args = parser.parse_args()
    base = args.base.rstrip("/")

    settings = get_settings()
    _apply_db_env_overrides(settings)
    conn = pymysql.connect(
        host=settings.db_host,
        port=settings.db_port,
        user=settings.db_user,
        password=settings.db_password,
        database=settings.db_name,
        charset="utf8mb4",
    )
    try:
        paths = _collect_urls_from_db(conn)
    finally:
        conn.close()

    items = sorted(paths)
    if args.limit > 0:
        items = items[: args.limit]
    print(f"Found {len(items)} referenced file path(s); saving under {args.output}")

    session = requests.Session()
    session.headers["User-Agent"] = "ccc-upload-mirror/1.0"
    ok = fail = 0
    for path, name in items:
        url = urljoin(base + "/", path.lstrip("/"))
        rel = path.lstrip("/").replace("upload/", "", 1)
        dest = args.output / rel.replace("/", "\\")
        dest.parent.mkdir(parents=True, exist_ok=True)
        if dest.is_file() and dest.stat().st_size > 0:
            ok += 1
            continue
        try:
            r = session.get(url, timeout=120, stream=True)
            if r.status_code != 200:
                fail += 1
                print(f"  MISS {r.status_code} {url}")
                continue
            with dest.open("wb") as f:
                for chunk in r.iter_content(1024 * 256):
                    if chunk:
                        f.write(chunk)
            ok += 1
            print(f"  OK {path}")
        except Exception as exc:
            fail += 1
            print(f"  ERR {path}: {exc}")

    print(f"Done: {ok} ok, {fail} failed")
    return 0 if fail == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())