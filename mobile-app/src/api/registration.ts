import { apiClient, apiUpload } from '@/src/api/client';
import type {
  BatchDefinition,
  Country,
  RegPackage,
  RegistrationInitBody,
} from '@/src/types/registration';

export async function fetchCountries(): Promise<Country[]> {
  const res = await apiClient<Country[]>('/registration/countries', { auth: false });
  return Array.isArray(res) ? res : [];
}

export async function fetchBatches(): Promise<BatchDefinition[]> {
  const res = await apiClient<BatchDefinition[]>('/registration/batches', { auth: false });
  return Array.isArray(res) ? res : [];
}

export async function fetchPackages(params: {
  batch_slug: string;
  country_id: number;
  registration_type: string;
}): Promise<RegPackage[]> {
  const p = new URLSearchParams();
  p.set('batch_slug', params.batch_slug);
  p.set('country_id', String(params.country_id));
  p.set('registration_type', params.registration_type);
  const res = await apiClient<RegPackage[]>(`/registration/packages?${p.toString()}`, {
    auth: false,
  });
  return Array.isArray(res) ? res : [];
}

export async function checkIdentity(email: string, contact_number: string) {
  return apiClient<{ available: boolean; message?: string }>('/registration/check-identity', {
    method: 'POST',
    body: JSON.stringify({ email, contact_number }),
    auth: false,
  });
}

export async function uploadRegistrationDocument(uri: string, fileName: string, mimeType: string) {
  const form = new FormData();
  form.append('file', {
    uri,
    name: fileName,
    type: mimeType,
  } as unknown as Blob);
  return apiUpload<{ filename: string; view_url?: string }>('/registration/upload-document', form);
}

export async function initRegistration(body: RegistrationInitBody) {
  return apiClient<{
    registration_id: number;
    request_id: string;
    payment_status: string;
    amount: { total_inr?: number; amount_inr?: number };
  }>('/registration/init', {
    method: 'POST',
    body: JSON.stringify(body),
    auth: false,
  });
}

export async function createPaymentOrder(request_id: string) {
  return apiClient<{
    request_id: string;
    order_id: string;
    amount: number;
    currency: string;
    key_id?: string;
    user_name: string;
    user_email: string;
    user_contact?: string;
  }>('/registration/payment/order', {
    method: 'POST',
    body: JSON.stringify({ request_id }),
    auth: false,
  });
}

export async function finalizePayment(payload: {
  request_id: string;
  order_id: string;
  payment_id: string;
  signature: string;
  raw_payload?: Record<string, unknown>;
}) {
  return apiClient('/registration/payment/callback', {
    method: 'POST',
    body: JSON.stringify(payload),
    auth: false,
  });
}

export async function getRegistrationStatus(registration_id: number) {
  return apiClient(`/registration/${registration_id}/status`, { auth: false });
}