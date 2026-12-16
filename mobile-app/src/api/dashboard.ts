import { getApiBaseUrl } from '@/src/constants/api';
import { apiClient } from '@/src/api/client';
import { getStudentToken } from '@/src/storage/token';
import * as FileSystem from 'expo-file-system/legacy';
import * as Sharing from 'expo-sharing';

export type DashboardPayment = {
  id?: number;
  payment_date?: string | null;
  payment_status?: string | null;
  package_type?: string | null;
  amount?: number | null;
  currency_name?: string | null;
};

export type ExtensionOffer = {
  enabled: boolean;
  reason?: string;
  offer_type?: 'batch' | 'admin_quote' | string;
  extension_months?: number;
  extension_days?: number;
  feature_labels?: string[];
  payment_amount_inr?: number;
  estimated_amount?: number;
  headline?: string;
  extended_end_date?: string;
  access_preview_until?: string;
};

export type DashboardProfile = {
  id: number;
  title?: string | null;
  name?: string | null;
  email?: string | null;
  subscription?: string | null;
  hospital?: string | null;
  qualification?: string | null;
  speciality?: string | null;
  country_id?: number | null;
  state?: string | null;
  city?: string | null;
  pin_code?: string | null;
  contact_number?: string | null;
  payment_status?: string | null;
};

export function fetchPayments() {
  return apiClient<DashboardPayment[] | { items?: DashboardPayment[] }>('/dashboard/payments');
}

export function fetchExtensionOffer() {
  return apiClient<ExtensionOffer>('/dashboard/extension-offer');
}

export function fetchProfile() {
  return apiClient<DashboardProfile>('/dashboard/profile');
}

export type ProfileUpdateBody = {
  title?: string | null;
  name?: string | null;
  contact_number?: string | null;
  hospital?: string | null;
  qualification?: string | null;
  speciality?: string | null;
  country_id?: number | null;
  state?: string | null;
  city?: string | null;
  pin_code?: string | null;
};

export function updateProfile(body: ProfileUpdateBody) {
  return apiClient<DashboardProfile>('/dashboard/profile', {
    method: 'PUT',
    body: JSON.stringify(body),
  });
}

export function initExtensionPayment() {
  return apiClient<{ request_id: string; amount: number; currency: string }>(
    '/registration/extension/init',
    { method: 'POST' },
  );
}

export function confirmExtensionPayment(payload: {
  request_id: string;
  order_id: string;
  payment_id: string;
  signature: string;
  raw_payload?: Record<string, unknown>;
}) {
  return apiClient('/registration/extension/confirm', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export async function downloadCertificatePdf(filename: string): Promise<void> {
  const token = await getStudentToken();
  const url = `${getApiBaseUrl()}/certificate/download.pdf`;
  const path = `${FileSystem.cacheDirectory}${filename}`;
  const result = await FileSystem.downloadAsync(url, path, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  if (result.status !== 200) {
    throw new Error('Certificate download failed');
  }
  const canShare = await Sharing.isAvailableAsync();
  if (canShare) {
    await Sharing.shareAsync(result.uri, { mimeType: 'application/pdf', dialogTitle: 'Certificate' });
  } else {
    throw new Error('Sharing is not available on this device');
  }
}