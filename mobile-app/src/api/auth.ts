import { apiClient } from '@/src/api/client';
import { clearAdminToken, clearStudentToken, setStudentToken } from '@/src/storage/token';

export type LoginResponse = {
  id: number;
  user_id: number;
  name: string | null;
  email: string;
  subscription: string | null;
  access_token: string;
};

export type DashboardSummary = {
  user_id: number;
  name: string | null;
  email: string;
  subscription: string | null;
  payment_status?: string;
  certificate_only?: boolean;
  certificate?: { enabled?: boolean };
  extension?: {
    enabled?: boolean;
    headline?: string;
    offer_type?: string;
    extension_days?: number;
    feature_labels?: string[];
    payment_amount_inr?: number;
    estimated_amount?: number;
    extension_months?: number;
    reason?: string;
  };
};

export async function loginStudent(email: string, password: string): Promise<LoginResponse> {
  const response = await apiClient<LoginResponse>('/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), password }),
    auth: false,
  });
  if (!response.access_token) {
    throw new Error('Login failed — no token returned.');
  }
  await clearAdminToken();
  await setStudentToken(response.access_token);
  return response;
}

export async function fetchDashboardSummary(): Promise<DashboardSummary> {
  return apiClient<DashboardSummary>('/dashboard/summary');
}

export async function checkSession(): Promise<void> {
  await apiClient('/auth/session/check');
}

export async function logoutStudent(): Promise<void> {
  try {
    await apiClient('/auth/logout', { method: 'POST' });
  } catch {
    /* ignore */
  }
  await clearStudentToken();
}