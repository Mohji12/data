# Download `uploads/` from production (16.171.69.143)

`https://api.harishcriticalcareclasses.com` points to **16.171.69.143**.  
On the server, files live under:

```text
/home/ubuntu/data/backend/uploads/
├── registration/
├── brochures/
├── batch_videos/
├── video/image/
├── questions/image/
├── whatsapp/
├── campaigns/
└── testimonials/
```

There is **no public directory listing** — you need **SSH + scp** for a full copy.

## Full download (recommended)

1. Find the **.pem** key for this EC2 instance (AWS Console → EC2 → Key pairs, or the key you used when launching the server).
2. Fix key permissions (Windows):

```powershell
$key = "C:\Users\YOURNAME\Downloads\YOUR-ec2-key.pem"
icacls $key /inheritance:r
icacls $key /grant:r "$($env:USERNAME):(R)"
icacls $key /remove "Authenticated Users"
```

3. Run from repo root:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\pull_server_uploads.ps1 -KeyPath "C:\path\to\correct-key.pem"
```

Files land in `e:\data-main\server-mirror\uploads\`.

4. If path differs, SSH in and check:

```bash
ssh -i your-key.pem ubuntu@16.171.69.143
sudo find /home/ubuntu -type d -name uploads -path "*/backend/uploads"
```

## Partial download (HTTP, DB-linked files only)

If you have working `DB_*` in `backend/.env` from a IP allowed by MySQL:

```bash
cd backend
python scripts/mirror_referenced_uploads.py --base https://api.harishcriticalcareclasses.com
```

This only fetches files **referenced in the database**, not every file on disk.

## S3

If production uses `S3_BUCKET_NAME`, registration docs may be in S3 — not under `uploads/` on disk. Check server `.env`.