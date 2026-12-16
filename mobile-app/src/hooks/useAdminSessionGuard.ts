import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useRouter } from 'expo-router';
import { fetchAdminMe } from '@/src/api/adminAuth';
import { useAuthStore } from '@/src/store/auth';

const POLL_MS = 60_000;

export function useAdminSessionGuard(enabled: boolean) {
  const router = useRouter();
  const logout = useAuthStore((s) => s.logout);
  const signingOut = useRef(false);

  useEffect(() => {
    if (!enabled) return;

    const signOut = async () => {
      if (signingOut.current) return;
      signingOut.current = true;
      await logout();
      router.replace('/(auth)/admin-login?reason=session');
      signingOut.current = false;
    };

    const tick = async () => {
      if (AppState.currentState !== 'active') return;
      try {
        await fetchAdminMe();
      } catch {
        await signOut();
      }
    };

    void tick();
    const interval = setInterval(() => void tick(), POLL_MS);
    const onAppState = (state: AppStateStatus) => {
      if (state === 'active') void tick();
    };
    const sub = AppState.addEventListener('change', onAppState);
    return () => {
      clearInterval(interval);
      sub.remove();
    };
  }, [enabled, logout, router]);
}