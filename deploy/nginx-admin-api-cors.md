# Nginx: admin API + CORS (harishcriticalcareclasses.com → new.harish…)

Browsers send **OPTIONS** before `POST` upload with `Authorization`. If nginx answers OPTIONS without CORS headers, you see:

`No 'Access-Control-Allow-Origin' header is present`

## 1) Proxy `/admin/` to uvicorn on the API host

On **`new.harishcriticalcareclasses.com`** (and **`api.harishcriticalcareclasses.com`** if used):

```nginx
location /admin/ {
    proxy_pass http://127.0.0.1:8000/admin/;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    client_max_body_size 10M;
}
```

If upload fails with **CORS** in the browser but small GETs work, check nginx **`413 Request Entity Too Large`** on POST (no CORS header on 413). Increase `client_max_body_size` as above and reload nginx.

Do **not** return 404/405 for OPTIONS in nginx — let it reach FastAPI (or add headers below).

## 2) Optional: CORS at nginx (if API is not updated yet)

Inside the same `location /admin/` block:

```nginx
set $cors_origin "";
if ($http_origin ~* ^https://([\w-]+\.)*harishcriticalcareclasses\.com$) {
    set $cors_origin $http_origin;
}

if ($request_method = OPTIONS) {
    add_header Access-Control-Allow-Origin $cors_origin always;
    add_header Access-Control-Allow-Credentials true always;
    add_header Access-Control-Allow-Methods "GET, POST, PUT, PATCH, DELETE, OPTIONS" always;
    add_header Access-Control-Allow-Headers $http_access_control_request_headers always;
    add_header Content-Length 0;
    return 204;
}

add_header Access-Control-Allow-Origin $cors_origin always;
add_header Access-Control-Allow-Credentials true always;
```

Then `sudo nginx -t && sudo systemctl reload nginx`.

## 3) Deploy FastAPI CORS fix

```bash
cd /home/ubuntu/data && git pull origin main
sudo systemctl restart criticalcare-api
```

Test from your PC:

```bash
curl -i -X OPTIONS "https://new.harishcriticalcareclasses.com/admin/whatsapp/upload-image" \
  -H "Origin: https://harishcriticalcareclasses.com" \
  -H "Access-Control-Request-Method: POST" \
  -H "Access-Control-Request-Headers: authorization"
```

Expect `204` or `200` and `Access-Control-Allow-Origin: https://harishcriticalcareclasses.com`.

## 4) Same-origin workaround

Open admin at **`https://new.harishcriticalcareclasses.com`** (same host as `VITE_API_URL`) — no cross-origin upload.