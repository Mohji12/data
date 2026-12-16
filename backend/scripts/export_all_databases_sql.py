#!/usr/bin/env python3
"""
Export every MySQL database on the server to .sql files (CREATE + INSERT).

From backend/:

  python scripts/export_all_databases_sql.py
  python scripts/export_all_databases_sql.py --combined -o dumps/all_databases.sql
  python scripts/export_all_databases_sql.py --include-system
  python scripts/export_all_databases_sql.py --list

Uses DB_* from backend/.env (same as export_database_sql.py).
"""
from __future__ import annotations

import argparse
import sys
from datetime import datetime
from pathlib import Path

_BACKEND = Path(__file__).resolve().parents[1]
if str(_BACKEND) not in sys.path:
    sys.path.insert(0, str(_BACKEND))

import importlib.util

_spec = importlib.util.spec_from_file_location(
    "export_database_sql", _BACKEND / "scripts" / "export_database_sql.py"
)
assert _spec and _spec.loader
_mod = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_mod)
_apply_db_env_overrides = _mod._apply_db_env_overrides
export_all_databases = _mod.export_all_databases
list_databases = _mod.list_databases
_find_mysqldump = _mod._find_mysqldump

from app.core.config import get_settings  # noqa: E402


def main() -> int:
    parser = argparse.ArgumentParser(description="Export all MySQL databases to .sql files.")
    parser.add_argument(
        "-o",
        "--output",
        type=Path,
        help="With --combined: single output file. Without: output directory.",
    )
    parser.add_argument(
        "--combined",
        action="store_true",
        help="One .sql file for all databases (mysqldump --all-databases when available)",
    )
    parser.add_argument(
        "--method",
        choices=("auto", "mysqldump", "python"),
        default="auto",
    )
    parser.add_argument(
        "--include-system",
        action="store_true",
        help="Include mysql, sys, information_schema, performance_schema",
    )
    parser.add_argument("--list", action="store_true", help="List databases and exit")
    parser.add_argument("--schema-only", action="store_true")
    parser.add_argument("--data-only", action="store_true")
    parser.add_argument("--batch-rows", type=int, default=200)
    args = parser.parse_args()

    if args.schema_only and args.data_only:
        parser.error("Use only one of --schema-only or --data-only")

    settings = get_settings()
    _apply_db_env_overrides(settings)

    if args.list:
        for name in list_databases(settings, include_system=args.include_system):
            print(name)
        return 0

    method = args.method
    if method == "auto":
        method = "mysqldump" if _find_mysqldump() else "python"
        print(f"Using method: {method}")

    stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
    if args.combined:
        out_file = args.output or (_BACKEND / "dumps" / f"all_databases_{stamp}.sql")
        export_all_databases(
            settings,
            method=method,
            out_dir=None,
            combined_output=out_file,
            include_system=args.include_system,
            schema_only=args.schema_only,
            data_only=args.data_only,
            batch_rows=max(1, args.batch_rows),
        )
    else:
        out_dir = args.output or (_BACKEND / "dumps" / f"all_databases_{stamp}")
        export_all_databases(
            settings,
            method=method,
            out_dir=out_dir,
            combined_output=None,
            include_system=args.include_system,
            schema_only=args.schema_only,
            data_only=args.data_only,
            batch_rows=max(1, args.batch_rows),
        )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())