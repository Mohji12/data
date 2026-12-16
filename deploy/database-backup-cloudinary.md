# MySQL backup → Cloudinary (every 4 hours)

Exports **all user databases** (or one with `--one-db`) to `.sql.gz` files with **CREATE + INSERT**, uploads to Cloudinary **raw** storage, emails links to `DB_BACKUP_NOTIFY_EMAIL`.

## `.env`

```env
CLOUDINARY_URL=cloudinary://API_KEY:API_SECRET@CLOUD_NAME
DB_BACKUP_CLOUDINARY_FOLDER=db-backups
DB_BACKUP_NOTIFY_EMAIL=mohangola47@gmail.com
DB_BACKUP_GZIP=true
DB_BACKUP_CLOUDINARY_KEEP_COUNT=42
```

## Manual run

```bash
cd backend && source venv/bin/activate
pip install -r requirements.txt
python scripts/scheduled_db_backup_cloudinary.py
```

Windows (local, every 4h):

```powershell
pip install -r requirements.txt
python scripts/scheduled_db_backup_cloudinary.py
powershell -ExecutionPolicy Bypass -File scripts\register-local-cloudinary-backup.ps1
```

## EC2 timer

```bash
sudo cp deploy/criticalcare-db-backup-cloudinary.* /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now criticalcare-db-backup-cloudinary.timer
```

Runs at **00:00, 04:00, 08:00, 12:00, 16:00, 20:00** server time.

## File size

Large DBs are **gzip**ped. Cloudinary has per-file size limits by plan (often ~100MB on free tiers). If upload fails, use `--one-db` for the main database only or upgrade Cloudinary / use S3 or Drive for huge dumps.