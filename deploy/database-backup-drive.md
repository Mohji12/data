# Hourly MySQL backup → Google Drive → email

Backups are full `.sql` dumps (**CREATE TABLE** + **INSERT** data), uploaded to your Drive folder, then you get an email with the file link.

**Target folder:** [Google Drive backup folder](https://drive.google.com/drive/folders/14SxZoE2komnSWXyCTHiDreS1zeTHF9fF)

**Notify email:** `mohangola47@gmail.com` (override with `DB_BACKUP_NOTIFY_EMAIL` in `.env`)

## One-time Google Cloud setup

1. Open [Google Cloud Console](https://console.cloud.google.com/) → create or select a project.
2. **APIs & Services → Enable APIs** → enable **Google Drive API**.
3. **IAM → Service Accounts → Create** (e.g. `ccc-db-backup`).
4. **Keys → Add key → JSON** → download the file.
5. On the **API EC2 server**, save it outside git, e.g.  
   `/home/ubuntu/data/backend/secrets/google-drive-sa.json`  
   `chmod 600` and owned by `ubuntu`.
6. Open the JSON and copy the `client_email` (e.g. `ccc-db-backup@….iam.gserviceaccount.com`).
7. In Google Drive, open your [backup folder](https://drive.google.com/drive/folders/14SxZoE2komnSWXyCTHiDreS1zeTHF9fF) → **Share** → add that `client_email` as **Editor**.

## Backend `.env` (production)

Add to `/home/ubuntu/data/backend/.env`:

```env
GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON=/home/ubuntu/data/backend/secrets/google-drive-sa.json
DB_BACKUP_DRIVE_FOLDER_ID=14SxZoE2komnSWXyCTHiDreS1zeTHF9fF
DB_BACKUP_NOTIFY_EMAIL=mohangola47@gmail.com
# Optional: gzip large dumps (.sql.gz). Default: false (plain .sql).
# DB_BACKUP_GZIP=true
# Keep newest N files in Drive (default 168 = 7 days of hourly). 0 = no pruning.
# DB_BACKUP_DRIVE_KEEP_COUNT=168
# DB_BACKUP_DELETE_LOCAL_AFTER_UPLOAD=true
```

SMTP must already work (`SMTP_HOST`, `SMTP_PASSWORD`, `SMTP_FROM`, etc.) — same as registration emails.

Install MySQL client on the server for faster dumps (recommended):

```bash
sudo apt-get update && sudo apt-get install -y mysql-client
```

## Install timer on EC2

```bash
cd /home/ubuntu/data
git pull
cd backend && source venv/bin/activate && pip install -r requirements.txt

sudo cp deploy/criticalcare-db-backup.service deploy/criticalcare-db-backup.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now criticalcare-db-backup.timer
sudo systemctl list-timers criticalcare-db-backup.timer
```

## Manual test

```bash
cd /home/ubuntu/data/backend
source venv/bin/activate
python scripts/hourly_db_backup_to_drive.py
```

Dry run (export only, no upload):

```bash
python scripts/hourly_db_backup_to_drive.py --dry-run
```

## Logs

```bash
sudo journalctl -u criticalcare-db-backup.service -n 100 --no-pager
```

Local SQL files (until pruned): `backend/dumps/<db>_<timestamp>.sql`