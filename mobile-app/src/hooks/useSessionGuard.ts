import { useEffect, useRef } from 'react';
import { AppState, type AppStateStatus } from 'react-native';
import { useRouter } from 'expo-router';
import { checkSession } from '@/src/api/auth';
import { isSessionInvalidError } from '@/src/api/errors';
import { useAuthStore } from '@/src/store/auth';

const SESSION_POLL_MS = 45_000;

export function useSessionGuard(enabled: boolean) {
  const router = useRouter();
  const logout = useAuthStore((s) => s.logout);
  const signingOut = useRef(false);

  useEffect(() => {
    if (!enabled) return;

    const signOut = async (message?: string) => {
      if (signingOut.current) return;
      signingOut.current = true;
      await logout();
      router.replace(`/(auth)/login?reason=${encodeURIComponent(message || 'session')}`);
      signingOut.current = false;
    };

    const tick = async () => {
      if (AppState.currentState !== 'active') return;
      try {
        await checkSession();
      } catch (error) {
        const msg = error instanceof Error ? error.message : '';
        if (isSessionInvalidError(msg)) {
          await signOut(msg);
        }
      }
    };

    void tick();
    const interval = setInterval(() => void tick(), SESSION_POLL_MS);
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