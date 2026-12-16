import { getApiBaseUrl } from '@/src/constants/api';
import { isExpiredTokenError, parseApiError } from '@/src/api/errors';
import {
  clearStudentToken,
  getAccessToken,
  getAdminToken,
  getStudentToken,
  setStudentToken,
} from '@/src/storage/token';

type ApiClientOptions = RequestInit & {
  _retried?: boolean;
  auth?: boolean;
  /** Force admin bearer (for /admin/* when debugging). Defaults to active session token. */
  asAdmin?: boolean;
};

async function tryRefreshStudentToken(): Promise<boolean> {
  const current = await getStudentToken();
  if (!current) return false;
  try {
    const response = await fetch(`${getApiBaseUrl()}/auth/session/refresh`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${current}`,
        'Content-Type': 'application/json',
      },
    });
    if (!response.ok) return false;
    const data = (await response.json()) as { access_token?: string };
    if (!data?.access_token) return false;
    await setStudentToken(data.access_token);
    return true;
  } catch {
    return false;
  }
}

export async function apiClient<T = unknown>(
  endpoint: string,
  options: ApiClientOptions = {},
): Promise<T> {
  const path = endpoint.startsWith('/') ? endpoint : `/${endpoint}`;
  const useAuth = options.auth !== false;
  const token = useAuth
    ? options.asAdmin
      ? await getAdminToken()
      : await getAccessToken()
    : null;

  const headers = new Headers(options.headers || {});
  if (token) headers.set('Authorization', `Bearer ${token}`);
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }

  const { _retried, auth: _auth, ...fetchOptions } = options;
  const response = await fetch(`${getApiBaseUrl()}${path}`, {
    ...fetchOptions,
    headers,
  });

  if (!response.ok) {
    const errorMessage = await parseApiError(response);
    if (
      response.status === 401 &&
      !_retried &&
      useAuth &&
      isExpiredTokenError(errorMessage) &&
      !path.includes('/auth/session/refresh') &&
      !path.includes('/auth/login') &&
      !path.startsWith('/admin/')
    ) {
      const refreshed = await tryRefreshStudentToken();
      if (refreshed) {
        return apiClient<T>(endpoint, { ...options, _retried: true });
      }
    }
    throw new Error(errorMessage);
  }

  if (response.status === 204) return null as T;
  return response.json() as Promise<T>;
}

export async function apiUpload<T = unknown>(path: string, formData: FormData): Promise<T> {
  const response = await fetch(`${getApiBaseUrl()}${path.startsWith('/') ? path : `/${path}`}`, {
    method: 'POST',
    body: formData,
  });
  if (!response.ok) {
    throw new Error(await parseApiError(response));
  }
  return response.json() as Promise<T>;
}