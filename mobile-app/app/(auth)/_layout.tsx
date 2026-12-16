import { Stack } from 'expo-router';
import { colors } from '@/src/constants/theme';

export default function AuthLayout() {
  return (
    <Stack
      screenOptions={{
        headerStyle: { backgroundColor: colors.chalkWarm },
        headerTintColor: colors.slate,
        contentStyle: { backgroundColor: colors.chalkWarm },
      }}
    >
      <Stack.Screen name="login" options={{ headerShown: false }} />
      <Stack.Screen name="admin-login" options={{ headerShown: false }} />
      <Stack.Screen name="forgot-password" options={{ headerShown: false }} />
      <Stack.Screen name="register/personal" options={{ title: 'Register — Personal' }} />
      <Stack.Screen name="register/professional" options={{ title: 'Register — Details' }} />
      <Stack.Screen name="register/payment" options={{ title: 'Payment' }} />
      <Stack.Screen name="register/success" options={{ title: 'Success', headerBackVisible: false }} />
    </Stack>
  );
}