import { getAuthBearerToken } from '@/lib/authToken';

/** Local FastAPI when developing against uvicorn on port 8000. */
export const LOCAL_DEV_API = 'http://127.0.0.1:8000';

/**
 * API base for fetch(). In dev with VITE_API_USE_PROXY=true, returns '' so requests
 * go to the Vite server (localhost:8080) and are proxied to VITE_API_URL (or :8000).
 */
export function getApiBaseUrl(): string {
  const useProxy = import.meta.env.VITE_API_USE_PROXY === 'true';
  if (import.meta.env.DEV && useProxy) {
    return '';
  }

  const raw = String(import.meta.env.VITE_API_URL ?? '').trim();
  const url = raw || LOCAL_DEV_API;
  return url.replace(/\/$/, '');
}

function getProxyTargetForDisplay(): string {
  const raw = String(import.meta.env.VITE_API_URL ?? '').trim();
  return raw.replace(/\/$/, '') || LOCAL_DEV_API;
}

/** Base for `/upload/...` static files (always absolute — not Vite localhost when using dev proxy). */
export function getPublicAssetBaseUrl(): string {
  const doc = String(import.meta.env.VITE_DOCUMENT_PUBLIC_BASE_URL ?? '').trim();
  if (doc) return doc.replace(/\/$/, '');
  const api = getApiBaseUrl();
  if (api) return api;
  if (import.meta.env.DEV && import.meta.env.VITE_API_USE_PROXY === 'true') {
    return getProxyTargetForDisplay();
  }
  if (typeof window !== 'undefined') return window.location.origin.replace(/\/$/, '');
  return LOCAL_DEV_API;
}

/** For debugging in the browser console. */
export function getResolvedApiBaseForDisplay(): string {
  const base = getApiBaseUrl();
  if (base) return base;
  if (typeof window !== 'undefined') {
    return `${window.location.origin} → proxy → ${getProxyTargetForDisplay()}`;
  }
  return `(proxy) → ${getProxyTargetForDisplay()}`;
}

/**
 * Base URL for WhatsApp template header images (`/upload/whatsapp/…`).
 * Meta must fetch these from a public HTTPS host — usually API_PUBLIC_BASE_URL (api.*), not the marketing site.
 */
export function getWhatsAppUploadBaseUrl(): string {
  const wa = String(import.meta.env.VITE_WHATSAPP_UPLOAD_BASE_URL ?? '').trim();
  if (wa) return wa.replace(/\/$/, '');
  const api = getApiBaseUrl();
  if (api && /^https:\/\//i.test(api)) return api;
  const doc = String(import.meta.env.VITE_DOCUMENT_PUBLIC_BASE_URL ?? '').trim();
  if (doc) return doc.replace(/\/$/, '');
  if (typeof window !== 'undefined') return window.location.origin.replace(/\/$/, '');
  return LOCAL_DEV_API;
}

export function resolveWhatsAppUploadUrl(pathOrUrl: string | null | undefined): string | null {
  const s = (pathOrUrl || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  const base = getWhatsAppUploadBaseUrl();
  const path = s.startsWith('/') ? s : `/${s}`;
  return `${base}${path}`;
}

/** Public static files mounted on the API (e.g. `/upload/brochures/...`) — prefix API base when the URL is relative. */
export function resolvePublicUploadUrl(pathOrUrl: string | null | undefined): string | null {
  const s = (pathOrUrl || '').trim();
  if (!s) return null;
  if (/^https?:\/\//i.test(s)) return s;
  const base = getPublicAssetBaseUrl();
  const path = s.startsWith('/') ? s : `/${s}`;
  return `${base}${path}`;
}

/** Campaign hero images live on the API `/upload/campaigns/` mount. Always return an absolute URL so iframe srcDoc can load them. */
export function resolveCampaignImageUrl(filenameOrUrl: string | null | undefined): string | null {
  const raw = (filenameOrUrl || '').trim();
  if (!raw) return null;
  const marker = '/upload/campaigns/';
  const idx = raw.replace(/\\/g, '/').indexOf(marker);
  let fn = raw;
  if (idx >= 0) {
    fn = raw.slice(idx + marker.length).split(/[?#]/)[0];
  } else if (/^https?:\/\//i.test(raw)) {
    return raw;
  } else {
    fn = raw.split(/[\\/]/).pop() || raw;
  }
  if (!fn) return null;
  const path = `${marker}${fn}`;
  return `${getPublicAssetBaseUrl()}${path}`;
}

/** Video thumbnails are files on the API (`/upload/video/image/`), even if a stored URL points at the website. */
export function resolveVideoThumbnailUrl(url: string | null | undefined): string | null {
  const raw = (url || '').trim();
  if (!raw) return null;
  const marker = '/upload/video/image/';
  const idx = raw.indexOf(marker);
  if (idx >= 0) {
    const name = raw.slice(idx + marker.length).split(/[?#]/)[0];
    if (!name || name === '0' || name === 'null') return null;
    return resolvePublicUploadUrl(`${marker}${name}`);
  }
  const tail = raw.split(/[\\/]/).pop() || raw;
  if (!tail || tail === '0' || tail === 'null') return null;
  return resolvePublicUploadUrl(raw);
}

function resolveApiUrl(pathWithQuery: string): string {
  const path = pathWithQuery.startsWith('/') ? pathWithQuery : `/${pathWithQuery}`;
  return `${getApiBaseUrl()}${path}`;
}

function filenameFromContentDisposition(header: string | null, fallback: string): string {
  if (!header) return fallback;
  const star = /filename\*=UTF-8''([^;]+)/i.exec(header);
  if (star?.[1]) {
    try {
      return decodeURIComponent(star[1].trim());
    } catch {
      return star[1].trim();
    }
  }
  const plain = /filename="?([^";\n]+)"?/i.exec(header);
  return plain?.[1]?.trim() || fallback;
}

async function parseDownloadError(res: Response): Promise<string> {
  const text = await res.text();
  try {
    const parsed = JSON.parse(text) as { detail?: unknown; message?: string };
    if (typeof parsed.detail === 'string') return parsed.detail;
    if (parsed.message) return parsed.message;
  } catch {
    if (text.trim()) return text.slice(0, 200);
  }
  return `Download failed (${res.status})`;
}

/** Fetch CSV/XLSX/PDF with admin or student Bearer token and trigger a file save. */
export async function downloadAuthenticatedFile(
  pathWithQuery: string,
  defaultFilename?: string,
): Promise<void> {
  const token = getAuthBearerToken();
  if (!token) {
    throw new Error('Not signed in. Please log in again and retry the download.');
  }

  const fallback =
    defaultFilename || pathWithQuery.split('/').pop()?.split('?')[0] || 'download.bin';
  const res = await fetch(resolveApiUrl(pathWithQuery), {
    headers: { Authorization: `Bearer ${token}` },
  });

  if (!res.ok) {
    throw new Error(await parseDownloadError(res));
  }

  const blob = await res.blob();
  const filename = filenameFromContentDisposition(res.headers.get('Content-Disposition'), fallback);

  const mobileBridge = (window as unknown as { ReactNativeWebView?: { postMessage: (s: string) => void } })
    .ReactNativeWebView;
  if ((window as unknown as { __CCC_MOBILE_ADMIN__?: boolean }).__CCC_MOBILE_ADMIN__ && mobileBridge) {
    await new Promise<void>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          mobileBridge.postMessage(
            JSON.stringify({
              type: 'ccc-download',
              filename,
              dataUrl: typeof reader.result === 'string' ? reader.result : '',
            }),
          );
          resolve();
        } catch (e) {
          reject(e);
        }
      };
      reader.onerror = () => reject(reader.error || new Error('Could not read download'));
      reader.readAsDataURL(blob);
    });
    return;
  }

  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

/** CSV/XLSX export with Authorization header (admin sessionStorage token supported). */
export async function openAuthenticatedExport(
  pathWithQuery: string,
  defaultFilename?: string,
): Promise<void> {
  await downloadAuthenticatedFile(pathWithQuery, defaultFilename);
}

/** PDF download with Bearer; opens in a new tab via blob URL. */
export async function openAuthenticatedPdf(pathWithQuery: string): Promise<void> {
  const token = getAuthBearerToken();
  if (!token) {
    throw new Error('Not signed in. Please log in again and retry the download.');
  }

  const res = await fetch(resolveApiUrl(pathWithQuery), {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    throw new Error(await parseDownloadError(res));
  }

  const blob = await res.blob();
  const filename =
    filenameFromContentDisposition(res.headers.get('Content-Disposition'), 'document.pdf') ||
    'document.pdf';

  const mobileBridge = (window as unknown as { ReactNativeWebView?: { postMessage: (s: string) => void } })
    .ReactNativeWebView;
  if ((window as unknown as { __CCC_MOBILE_ADMIN__?: boolean }).__CCC_MOBILE_ADMIN__ && mobileBridge) {
    await new Promise<void>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        try {
          mobileBridge.postMessage(
            JSON.stringify({
              type: 'ccc-download',
              filename,
              dataUrl: typeof reader.result === 'string' ? reader.result : '',
            }),
          );
          resolve();
        } catch (e) {
          reject(e);
        }
      };
      reader.onerror = () => reject(reader.error || new Error('Could not read PDF'));
      reader.readAsDataURL(blob);
    });
    return;
  }

  const dl = URL.createObjectURL(blob);
  window.open(dl, '_blank', 'noopener,noreferrer');
  setTimeout(() => URL.revokeObjectURL(dl), 60_000);
}
