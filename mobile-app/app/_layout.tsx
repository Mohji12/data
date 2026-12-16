import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { BrandedSplash } from '@/src/components/BrandedSplash';
import { useAuthStore } from '@/src/store/auth';

import 'react-native-reanimated';

SplashScreen.preventAutoHideAsync();

const queryClient = new QueryClient();

export default function RootLayout() {
  const initialize = useAuthStore((s) => s.initialize);
  const initialized = useAuthStore((s) => s.initialized);
  const [authReady, setAuthReady] = useState(false);
  const [splashDone, setSplashDone] = useState(false);

  useEffect(() => {
    void initialize().finally(() => {
      setAuthReady(true);
      void SplashScreen.hideAsync();
    });
  }, [initialize]);

  const onSplashFinish = useCallback(() => setSplashDone(true), []);

  const appReady = initialized && authReady && splashDone;

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <View style={{ flex: 1 }}>
          {appReady ? (
            <Stack screenOptions={{ headerShown: false }}>
              <Stack.Screen name="index" />
              <Stack.Screen name="(auth)" />
              <Stack.Screen name="(app)" />
              <Stack.Screen name="(admin)" />
            </Stack>
          ) : (
            <View style={{ flex: 1, backgroundColor: '#111927' }} />
          )}
          {!splashDone ? <BrandedSplash ready={authReady} onFinish={onSplashFinish} /> : null}
        </View>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}