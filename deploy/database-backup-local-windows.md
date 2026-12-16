# Local hourly backup (Windows PC)

Use this **before** moving the same job to EC2. Your Drive folder is already configured:

`14SxZoE2komnSWXyCTHiDreS1zeTHF9fF`

## 1. Google OAuth (your existing Google account)

1. [Google Cloud Console](https://console.cloud.google.com/) → enable **Google Drive API**.
2. **OAuth consent screen** → External (or Internal) → add scope `../auth/drive` → add test user **mohangola47@gmail.com** if in Testing mode.
3. **Credentials → Create credentials → OAuth client ID → Desktop app** → download JSON.
4. Save as `backend/secrets/google-oauth-client.json` (never commit).

## 2. Python deps + sign in once

```powershell
cd e:\data-main\backend
.\.venv\Scripts\Activate.ps1   # or venv
pip install -r requirements.txt
python scripts/google_drive_oauth_login.py
```

Browser opens → sign in with the Google account that **owns** the backup folder.

## 3. `.env` (already uses your DB + SMTP)

```env
DB_BACKUP_DRIVE_FOLDER_ID=14SxZoE2komnSWXyCTHiDreS1zeTHF9fF
DB_BACKUP_NOTIFY_EMAIL=mohangola47@gmail.com
GOOGLE_DRIVE_OAUTH_CLIENT_JSON=e:\data-main\backend\secrets\google-oauth-client.json
GOOGLE_DRIVE_OAUTH_TOKEN_JSON=e:\data-main\backend\secrets\google-drive-token.json
```

## 4. Run one backup

```powershell
python scripts/hourly_db_backup_to_drive.py
```

SQL files are also kept under `backend/dumps/`.

## 5. Hourly on Windows (optional)

```powershell
powershell -ExecutionPolicy Bypass -File scripts\register-local-hourly-backup.ps1
```

PC must be awake; for 24/7 backups use EC2 + service account (`deploy/database-backup-drive.md`).