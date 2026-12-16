import { getApiBaseUrl } from '@/src/constants/api';

/** Resolve upload paths and relative URLs against the API host. */
export function resolveApiUrl(pathOrUrl: string | null | undefined): string | null {
  const raw = (pathOrUrl || '').trim();
  if (!raw) return null;
  if (/^https?:\/\//i.test(raw)) return raw;
  const base = getApiBaseUrl().replace(/\/$/, '');
  const path = raw.startsWith('/') ? raw : `/${raw}`;
  return `${base}${path}`;
}