import { useRouter } from 'expo-router';
import * as Linking from 'expo-linking';
import { useCallback, useEffect, useRef, useState } from 'react';
import { handleAdminWebDownload } from '@/src/lib/adminWebDownloads';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';
import { buildAdminWebInjectionScript, buildAdminWebLayoutFixScript } from '@/src/lib/adminWebInject';
import { getWebOrigin } from '@/src/constants/web';
import { colors } from '@/src/constants/theme';
import { getAdminToken } from '@/src/storage/token';
import { useAuthStore } from '@/src/store/auth';

function isSameOrigin(url: string, origin: string): boolean {
  try {
    const u = new URL(url);
    const o = new URL(origin);
    return u.protocol === o.protocol && u.host === o.host;
  } catch {
    return false;
  }
}

function isAdminLoginPath(url: string, origin: string): boolean {
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/$/, '');
    return isSameOrigin(url, origin) && (path === '/admin/login' || path.endsWith('/admin/login'));
  } catch {
    return false;
  }
}

type Props = {
  /** Path under web origin, e.g. `/admin` or `/admin/users`. */
  initialPath?: string;
};

export function AdminWebView({ initialPath = '/admin' }: Props) {
  const router = useRouter();
  const logout = useAuthStore((s) => s.logout);
  const webRef = useRef<InstanceType<typeof WebView> | null>(null);
  const hadAuthedAdminRef = useRef(false);
  const [token, setToken] = useState<string | null>(null);

  const origin = getWebOrigin();
  const startUrl = `${origin}${initialPath.startsWith('/') ? initialPath : `/${initialPath}`}`;

  useEffect(() => {
    void getAdminToken().then(setToken);
  }, []);

  const injection = token ? buildAdminWebInjectionScript(token) : '';
  const layoutFix = buildAdminWebLayoutFixScript();

  const onNavChange = useCallback(
    (nav: WebViewNavigation) => {
      if (!nav.url) return;
      if (
        !nav.loading &&
        !nav.url.startsWith('about:') &&
        !nav.url.startsWith('blob:') &&
        !nav.url.startsWith('data:') &&
        !isSameOrigin(nav.url, origin)
      ) {
        webRef.current?.stopLoading();
        void Linking.openURL(nav.url);
        return;
      }
      if (isAdminLoginPath(nav.url, origin)) {
        if (hadAuthedAdminRef.current) {
          hadAuthedAdminRef.current = false;
          void logout().then(() => router.replace('/(auth)/admin-login'));
        }
        return;
      }
      if (nav.url.includes('/admin') && !isAdminLoginPath(nav.url, origin)) {
        hadAuthedAdminRef.current = true;
      }
    },
    [logout, origin, router],
  );

  if (!token) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.mint} size="large" />
      </View>
    );
  }

  return (
    <WebView
      ref={webRef}
      source={{ uri: startUrl }}
      style={styles.web}
      injectedJavaScriptBeforeContentLoaded={injection}
      injectedJavaScript={`${injection}\n${layoutFix}`}
      onNavigationStateChange={onNavChange}
      onLoadEnd={() => webRef.current?.injectJavaScript(layoutFix)}
      onError={() => {
        /* user can pull to refresh via reload from app restart */
      }}
      domStorageEnabled
      javaScriptEnabled
      allowsFullscreenVideo
      {...(Platform.OS === 'android'
        ? { textZoom: 100, scalesPageToFit: false as const }
        : {})}
      setBuiltInZoomControls={false}
      onMessage={(event: WebViewMessageEvent) => {
        void handleAdminWebDownload(event.nativeEvent.data).catch(() => {});
      }}
    />
  );
}

const styles = StyleSheet.create({
  web: { flex: 1, width: '100%', alignSelf: 'stretch', backgroundColor: colors.chalkWarm },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.chalkWarm },
});