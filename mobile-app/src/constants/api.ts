const DEFAULT_API = 'https://api.harishcriticalcareclasses.com';

export function getApiBaseUrl(): string {
  const raw = (process.env.EXPO_PUBLIC_API_URL || '').trim();
  return (raw || DEFAULT_API).replace(/\/$/, '');
}