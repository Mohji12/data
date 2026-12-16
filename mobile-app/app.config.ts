import type { ExpoConfig } from 'expo/config';

const apiUrl = process.env.EXPO_PUBLIC_API_URL || 'https://api.harishcriticalcareclasses.com';

const config: ExpoConfig = {
  name: 'CCC Learn',
  slug: 'ccc-learn',
  version: '1.0.0',
  orientation: 'portrait',
  icon: './assets/images/icon.png',
  scheme: 'ccclearn',
  userInterfaceStyle: 'light',
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'com.harishcriticalcare.classes',
  },
  android: {
    package: 'com.harishcriticalcare.classes',
    adaptiveIcon: {
      backgroundColor: '#111927',
      foregroundImage: './assets/images/android-icon-foreground.png',
    },
  },
  web: {
    bundler: 'metro',
    output: 'static',
    favicon: './assets/images/favicon.png',
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-sharing',
    [
      'expo-splash-screen',
      {
        image: './assets/images/splash-icon.png',
        imageWidth: 120,
        resizeMode: 'contain',
        backgroundColor: '#111927',
      },
    ],
    [
      'expo-build-properties',
      {
        android: {
          // Real phones (2017+) are arm64; single-ABI APKs are smaller and sideload more reliably.
          buildArchs: ['arm64-v8a'],
          useLegacyPackaging: true,
        },
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    apiUrl,
    eas: {
      projectId: 'a5877db2-6d4b-4b9b-bd7e-b94f3308d7cc',
    },
  },
};

export default config;