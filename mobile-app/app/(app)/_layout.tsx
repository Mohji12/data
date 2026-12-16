import { Redirect, Stack, type Href } from 'expo-router';
import { useAuthStore } from '@/src/store/auth';
import { useSessionGuard } from '@/src/hooks/useSessionGuard';
import { colors } from '@/src/constants/theme';

export default function AppLayout() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const role = useAuthStore((s) => s.user?.role);
  useSessionGuard(isAuthenticated && role === 'student');

  if (!isAuthenticated) {
    return <Redirect href="/(auth)/login" />;
  }
  if (role === 'admin') {
    return <Redirect href={'/(admin)/(tabs)' as Href} />;
  }

  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.chalkWarm },
        headerTintColor: colors.slate,
        contentStyle: { backgroundColor: colors.chalkWarm },
      }}
    >
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      <Stack.Screen name="video/[id]" options={{ title: 'Video' }} />
      <Stack.Screen name="exam/[id]" options={{ title: 'Exam', headerBackVisible: false }} />
      <Stack.Screen name="exam-result" options={{ title: 'Result' }} />
      <Stack.Screen name="payments" options={{ title: 'Payments' }} />
      <Stack.Screen name="extend" options={{ title: 'Extend access' }} />
      <Stack.Screen name="certificate" options={{ title: 'Certificate' }} />
      <Stack.Screen name="profile-edit" options={{ title: 'Edit profile' }} />
    </Stack>
  );
}