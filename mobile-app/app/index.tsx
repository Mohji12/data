import { Redirect, type Href } from 'expo-router';
import { useAuthStore } from '@/src/store/auth';

export default function Index() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const role = useAuthStore((s) => s.user?.role);
  if (isAuthenticated && role === 'admin') {
    return <Redirect href={'/(admin)/(tabs)' as Href} />;
  }
  if (isAuthenticated) {
    return <Redirect href="/(app)/(tabs)/home" />;
  }
  return <Redirect href="/(auth)/login" />;
}