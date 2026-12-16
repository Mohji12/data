import { Redirect, Stack } from 'expo-router';
import { useAuthStore } from '@/src/store/auth';
import { useAdminSessionGuard } from '@/src/hooks/useAdminSessionGuard';

export default function AdminRootLayout() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const role = useAuthStore((s) => s.user?.role);
  useAdminSessionGuard(isAuthenticated && role === 'admin');

  if (!isAuthenticated) {
    return <Redirect href="/(auth)/admin-login" />;
  }
  if (role !== 'admin') {
    return <Redirect href="/(app)/(tabs)/home" />;
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="panel" />
    </Stack>
  );
}