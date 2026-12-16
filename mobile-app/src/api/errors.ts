export function isExpiredTokenError(message: string): boolean {
  return message.toLowerCase().includes('invalid or expired token');
}

export function isSessionInvalidError(message: string): boolean {
  return message.toLowerCase().includes('another device');
}

export async function parseApiError(response: Response): Promise<string> {
  try {
    const data = (await response.json()) as { detail?: unknown; message?: string };
    if (typeof data.detail === 'string') return data.detail;
    if (Array.isArray(data.detail)) {
      return data.detail.map((d) => JSON.stringify(d)).join('; ');
    }
    if (data.message) return data.message;
  } catch {
  }
  return `HTTP error ${response.status}`;
}