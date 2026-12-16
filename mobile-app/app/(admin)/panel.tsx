import { useLocalSearchParams, useRouter } from 'expo-router';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AdminWebView } from '@/src/components/AdminWebView';
import { colors, spacing } from '@/src/constants/theme';

/** Full web admin screen for a single route. */
export default function AdminWebPanelScreen() {
  const router = useRouter();
  const { path, title } = useLocalSearchParams<{ path?: string; title?: string }>();
  const initialPath = (path && String(path).startsWith('/') ? String(path) : '/admin') as string;
  const screenTitle = title ? String(title) : 'Admin';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.bar}>
        <Pressable onPress={() => router.back()} style={styles.back} accessibilityRole="button">
          <Text style={styles.backText}>← Back</Text>
        </Pressable>
        <Text style={styles.barTitle} numberOfLines={1}>
          {screenTitle}
        </Text>
        <View style={styles.spacer} />
      </View>
      <Text style={styles.menuHint}>Use Menu in the page header to jump to other admin areas.</Text>
      <View style={styles.fill}>
        <AdminWebView initialPath={initialPath} />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.monitorBg },
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: spacing.sm,
    paddingVertical: spacing.sm,
    backgroundColor: colors.monitorCard,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255,255,255,0.08)',
  },
  back: { paddingHorizontal: spacing.sm, paddingVertical: 6, minWidth: 72 },
  backText: { color: colors.mint, fontSize: 14, fontWeight: '600' },
  barTitle: {
    flex: 1,
    textAlign: 'center',
    color: colors.chalkOnDark,
    fontWeight: '700',
    fontSize: 15,
    paddingHorizontal: 4,
  },
  spacer: { width: 72 },
  menuHint: {
    fontSize: 11,
    color: colors.chalkMutedOnDark,
    textAlign: 'center',
    paddingVertical: 6,
    paddingHorizontal: spacing.md,
    backgroundColor: colors.monitorCard,
  },
  fill: { flex: 1 },
});