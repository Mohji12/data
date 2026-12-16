import { apiClient } from '@/src/api/client';

export type AdminSummary = {
  total_users?: number;
  active_users?: number;
  revenue_estimated?: number;
  total_videos?: number;
  pending_video_questions?: number;
  recent_users?: Array<{
    id: number;
    name?: string | null;
    email?: string | null;
    subscription?: string | null;
    payment_status?: string | null;
    approve?: string | null;
  }>;
};

export type AdminUserRow = {
  id: number;
  name?: string | null;
  email?: string | null;
  subscription?: string | null;
  payment_status?: string | null;
  approve?: string | null;
  contact_number?: string | null;
};

export type AdminUsersPage = {
  items: AdminUserRow[];
  total: number;
};

export function fetchAdminSummary() {
  return apiClient<AdminSummary>('/admin/misc/summary', { asAdmin: true });
}

export function fetchAdminUsers(params: { q?: string; offset?: number; limit?: number }) {
  const p = new URLSearchParams();
  if (params.q?.trim()) p.set('q', params.q.trim());
  p.set('offset', String(params.offset ?? 0));
  p.set('limit', String(params.limit ?? 40));
  return apiClient<AdminUsersPage>(`/admin/users?${p.toString()}`, { asAdmin: true });
}