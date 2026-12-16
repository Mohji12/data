/** Public marketing + admin web (full panel). */
export const DEFAULT_WEB_ORIGIN = 'https://harishcriticalcareclasses.com';

export function getWebOrigin(): string {
  const raw = (process.env.EXPO_PUBLIC_WEB_URL || DEFAULT_WEB_ORIGIN).trim();
  return raw.replace(/\/$/, '');
}

export function getAdminWebUrl(): string {
  return `${getWebOrigin()}/admin`;
}