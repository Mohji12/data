import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { fetchDashboardSummary } from '@/src/api/auth';
import { Screen } from '@/src/components/Screen';
import { colors, spacing } from '@/src/constants/theme';
import { useAuthStore } from '@/src/store/auth';

export default function HomeScreen() {
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const { data: summary } = useQuery({
    queryKey: ['dashboardSummary'],
    queryFn: fetchDashboardSummary,
  });

  const ext = summary?.extension as { enabled?: boolean; headline?: string } | undefined;

  return (
    <Screen>
      <Text style={styles.greeting}>Hello, {user?.name || 'Doctor'}</Text>
      <Text style={styles.batch}>{summary?.subscription || user?.course || '—'}</Text>

      {ext?.enabled ? (
        <Pressable style={styles.banner} onPress={() => router.push('/(app)/extend')}>
          <Text style={styles.bannerTitle}>Extend your access</Text>
          <Text style={styles.bannerBody}>{ext.headline || 'Tap to view payment offer'}</Text>
        </Pressable>
      ) : null}

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Quick links</Text>
        <LinkRow label="Video library" onPress={() => router.push('/(app)/(tabs)/videos')} />
        <LinkRow label="Mock tests" onPress={() => router.push('/(app)/(tabs)/tests')} />
        <LinkRow label="Payments" onPress={() => router.push('/(app)/payments')} />
        <LinkRow label="Certificate" onPress={() => router.push('/(app)/certificate')} />
      </View>

      <View style={styles.card}>
        <Text style={styles.cardTitle}>Account</Text>
        <Row label="Email" value={summary?.email || user?.email || '—'} />
        <Row label="Payment" value={String(summary?.payment_status || '—')} />
      </View>
    </Screen>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value}</Text>
    </View>
  );
}

function LinkRow({ label, onPress }: { label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.linkRow}>
      <Text style={styles.linkLabel}>{label}</Text>
      <Text style={styles.linkArrow}>→</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  greeting: { fontSize: 26, fontWeight: '700', color: colors.slate },
  batch: { fontSize: 16, color: colors.inkMuted, marginBottom: spacing.lg },
  banner: {
    backgroundColor: '#eef8f6',
    borderColor: colors.mint,
    borderWidth: 1,
    borderRadius: 6,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  bannerTitle: { fontWeight: '700', color: colors.slate },
  bannerBody: { color: colors.inkMuted, marginTop: 4, fontSize: 14 },
  card: {
    backgroundColor: colors.chalk,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  cardTitle: { fontWeight: '700', color: colors.slate, marginBottom: spacing.sm },
  row: { flexDirection: 'row', justifyContent: 'space-between', marginVertical: 4 },
  rowLabel: { color: colors.inkMuted, fontSize: 14 },
  rowValue: { color: colors.ink, fontSize: 14, flexShrink: 1, textAlign: 'right' },
  linkRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  linkLabel: { fontSize: 16, color: colors.slate },
  linkArrow: { color: colors.mint, fontSize: 18 },
});