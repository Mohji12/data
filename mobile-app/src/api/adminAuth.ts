import { apiClient } from '@/src/api/client';
import {
  clearAdminToken,
  clearStudentToken,
  setAdminToken,
} from '@/src/storage/token';

export type AdminLoginResponse = {
  admin_id: number;
  name?: string | null;
  username: string;
  user_type?: string | null;
  access_token: string;
  token_type?: string;
};

export async function loginAdmin(username: string, password: string): Promise<AdminLoginResponse> {
  const res = await apiClient<AdminLoginResponse>('/admin/auth/login', {
    method: 'POST',
    auth: false,
    body: JSON.stringify({ username: username.trim(), password }),
  });
  if (res.access_token) {
    await clearStudentToken();
    await setAdminToken(res.access_token);
  }
  return res;
}

export function fetchAdminMe() {
  return apiClient<AdminLoginResponse>('/admin/auth/me', { asAdmin: true });
}

export async function logoutAdmin(): Promise<void> {
  try {
    await apiClient('/admin/auth/logout', { method: 'POST', asAdmin: true });
  } catch {
    /* token may already be invalid */
  }
  await clearAdminToken();
}