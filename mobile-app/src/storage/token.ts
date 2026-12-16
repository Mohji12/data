import * as SecureStore from 'expo-secure-store';

const STUDENT_TOKEN_KEY = 'student_access_token';
const ADMIN_TOKEN_KEY = 'admin_access_token';

export function tokenLooksValid(token: string | null): boolean {
  return studentTokenLooksValid(token);
}

export async function getStudentToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(STUDENT_TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function setStudentToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(STUDENT_TOKEN_KEY, token);
}

export async function clearStudentToken(): Promise<void> {
  await SecureStore.deleteItemAsync(STUDENT_TOKEN_KEY);
}

export async function getAdminToken(): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(ADMIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

export async function setAdminToken(token: string): Promise<void> {
  await SecureStore.setItemAsync(ADMIN_TOKEN_KEY, token);
}

export async function clearAdminToken(): Promise<void> {
  await SecureStore.deleteItemAsync(ADMIN_TOKEN_KEY);
}

/** Active bearer: admin takes precedence when both exist (should not happen). */
export async function getAccessToken(): Promise<string | null> {
  const admin = await getAdminToken();
  if (admin && studentTokenLooksValid(admin)) return admin;
  const student = await getStudentToken();
  if (student && studentTokenLooksValid(student)) return student;
  return admin || student;
}

export async function getAuthRole(): Promise<'admin' | 'student' | null> {
  const admin = await getAdminToken();
  if (admin && studentTokenLooksValid(admin)) return 'admin';
  const student = await getStudentToken();
  if (student && studentTokenLooksValid(student)) return 'student';
  if (admin) return 'admin';
  if (student) return 'student';
  return null;
}

export function studentTokenLooksValid(token: string | null): boolean {
  if (!token || token.split('.').length < 3) return false;
  try {
    const payloadPart = token.split('.')[1];
    const padded = payloadPart.replace(/-/g, '+').replace(/_/g, '/') + '==';
    const decode =
      typeof globalThis.atob === 'function'
        ? globalThis.atob.bind(globalThis)
        : null;
    if (!decode) return Boolean(token);
    const json = decode(padded);
    const payload = JSON.parse(json) as { exp?: number };
    const exp = Number(payload?.exp || 0);
    if (!exp) return true;
    return exp * 1000 > Date.now() - 60_000;
  } catch {
    return Boolean(token);
  }
}