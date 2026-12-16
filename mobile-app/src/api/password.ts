import { apiClient } from '@/src/api/client';

export function requestPasswordOtp(email: string) {
  return apiClient<{ message?: string }>('/auth/forgot-password/request-otp', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim() }),
    auth: false,
  });
}

export function resetPasswordWithOtp(email: string, otp: string, password: string) {
  return apiClient<{ message?: string }>('/auth/forgot-password/reset', {
    method: 'POST',
    body: JSON.stringify({ email: email.trim(), otp: otp.trim(), password }),
    auth: false,
  });
}