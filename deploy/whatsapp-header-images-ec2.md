# WhatsApp template header images on EC2

Template **newone** needs a **public HTTPS** header image URL for Meta/WapBlaster.

## Where files are stored

`POST /admin/whatsapp/upload-image` saves files under:

`/home/ubuntu/data/backend/uploads/whatsapp/`

(same path as `scripts/deploy-production.sh` / `APP_ROOT`).

## CORS (admin on a different host than the API)

If users open admin at `https://harishcriticalcareclasses.com` but `VITE_API_URL` points to `https://new.harishcriticalcareclasses.com`, the API must allow that origin.

In `backend/.env` include all site hostnames in `CORS_ORIGINS` (apex, `www`, `new`, `api`). After deploy, API also allows `*.harishcriticalcareclasses.com` via regex.

## Environment (server `backend/.env`)

| Variable | EC2 typical value |
|----------|-------------------|
| `API_PUBLIC_BASE_URL` | `https://api.harishcriticalcareclasses.com` |
| `WHATSAPP_HEADER_USE_CLOUDINARY` | `false` (use disk on EC2) |
| `WHATSAPP_MEDIA_PUBLIC_BASE_URL` | Set only if needed — see below |

## Admin on `new.harish…` but public URL uses `api.harish…`

Uploads go to the same EC2 API process. Meta must GET the image over HTTPS.

1. **Preferred:** nginx on **both** hosts proxies `/upload/whatsapp/` to uvicorn (`127.0.0.1:8000`).
2. **Or:** set `WHATSAPP_MEDIA_PUBLIC_BASE_URL=https://new.harishcriticalcareclasses.com` if that vhost already serves `/upload/` correctly.

After upload, open in a browser:

`https://api.harishcriticalcareclasses.com/upload/whatsapp/<filename>.jpg`

You must see the image, not 404.

## Nginx snippet (both server names)

```nginx
location /upload/whatsapp/ {
    proxy_pass http://127.0.0.1:8000/upload/whatsapp/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-Proto $scheme;
}
```

Reload nginx, restart `criticalcare-api`, upload again in admin.

## Optional Cloudinary

Set `WHATSAPP_HEADER_USE_CLOUDINARY=true` and `CLOUDINARY_*` on the server to skip disk/nginx for headers.