import { useQuery } from '@tanstack/react-query';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { fetchAdminSummary } from '@/src/api/admin';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { formatInrCompact, formatInrFull } from '@/src/lib/formatInr';
import { colors, spacing } from '@/src/constants/theme';

type StatProps = { label: string; value: string; hint?: string };

function StatCard({ label, value, hint }: StatProps) {
  return (
    <View style={styles.statCard} accessibilityLabel={`${label}: ${value}`}>
      <Text style={styles.statValue} numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.7}>
        {value}
      </Text>
      <Text style={styles.statLabel}>{label}</Text>
      {hint ? <Text style={styles.statHint}>{hint}</Text> : null}
    </View>
  );
}

type Props = {
  onOpenFullPanel: () => void;
  onOpenSection?: (path: string, title: string) => void;
};

const QUICK_LINKS = [
  { label: 'All users', path: '/admin/users' },
  { label: 'Payments', path: '/admin/payments' },
  { label: 'Videos', path: '/admin/content/videos' },
  { label: 'Exams', path: '/admin/quiz/exams' },
  { label: 'Email campaigns', path: '/admin/mail' },
];

export function AdminDashboardNative({ onOpenFullPanel, onOpenSection }: Props) {
  const { data, isLoading, error, refetch, isFetching } = useQuery({
    queryKey: ['adminSummary'],
    queryFn: fetchAdminSummary,
  });

  const revenue = Number(data?.revenue_estimated ?? 0);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.content}
      refreshControl={
        <RefreshControl refreshing={isFetching} onRefresh={() => void refetch()} tintColor={colors.mint} />
      }
    >
      <Text style={styles.title}>Admin dashboard</Text>

      {isLoading ? (
        <ActivityIndicator color={colors.mint} style={{ marginVertical: spacing.xl }} />
      ) : error ? (
        <Text style={styles.error}>{error instanceof Error ? error.message : 'Failed to load'}</Text>
      ) : (
        <>
          <View style={styles.statGrid}>
            <StatCard label="Total users" value={String(data?.total_users ?? 0)} />
            <StatCard label="Paid users" value={String(data?.active_users ?? 0)} />
            <StatCard
              label="Revenue (est.)"
              value={formatInrCompact(revenue)}
              hint={formatInrFull(revenue)}
            />
            <StatCard label="Videos" value={String(data?.total_videos ?? 0)} />
          </View>

          {Number(data?.pending_video_questions ?? 0) > 0 ? (
            <Pressable
              style={styles.banner}
              onPress={() =>
                onOpenSection?.('/admin/content/video-questions', 'Video questions') ?? onOpenFullPanel()
              }
            >
              <Text style={styles.bannerCount}>{data?.pending_video_questions}</Text>
              <Text style={styles.bannerText}>Video questions pending moderation</Text>
            </Pressable>
          ) : null}

          <Text style={styles.section}>Quick access</Text>
          <View style={styles.quickGrid}>
            {QUICK_LINKS.map((link) => (
              <Pressable
                key={link.path}
                style={({ pressed }) => [styles.quickChip, pressed && styles.quickChipPressed]}
                onPress={() =>
                  onOpenSection ? onOpenSection(link.path, link.label) : onOpenFullPanel()
                }
              >
                <Text style={styles.quickChipText}>{link.label}</Text>
              </Pressable>
            ))}
          </View>
          <PrimaryButton title="Open web dashboard" onPress={onOpenFullPanel} variant="secondary" style={styles.toolsBtn} />
          <Text style={styles.tabsHint}>Or use the Sections tab below for the full admin menu.</Text>

          <Text style={styles.section}>Recent registrations</Text>
          {(data?.recent_users ?? []).length === 0 ? (
            <Text style={styles.empty}>No recent signups.</Text>
          ) : (
            (data?.recent_users ?? []).map((u) => (
              <View key={u.id} style={styles.userRow}>
                <Text style={styles.userName}>
                  #{u.id} {u.name || '—'}
                </Text>
                <Text style={styles.userEmail} numberOfLines={1}>
                  {u.email}
                </Text>
                <Text style={styles.userMeta} numberOfLines={1}>
                  {[u.subscription, u.payment_status].filter(Boolean).join(' · ') || '—'}
                </Text>
              </View>
            ))
          )}

        </>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: { flex: 1, backgroundColor: colors.chalkWarm },
  content: { padding: spacing.md, paddingBottom: spacing.xl * 2 },
  title: {
    fontSize: 24,
    fontWeight: '800',
    color: colors.slate,
    marginBottom: spacing.md,
  },
  error: { color: colors.blush, marginVertical: spacing.md },
  statGrid: { gap: spacing.sm },
  statCard: {
    width: '100%',
    backgroundColor: colors.chalk,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    padding: spacing.md,
  },
  statValue: {
    fontSize: 28,
    fontWeight: '800',
    color: colors.slate,
    lineHeight: 34,
  },
  statLabel: {
    marginTop: 6,
    fontSize: 10,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.inkFaint,
  },
  statHint: { marginTop: 4, fontSize: 11, color: colors.inkMuted },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.md,
    padding: spacing.md,
    backgroundColor: '#fff8e6',
    borderWidth: 1,
    borderColor: '#f59e0b',
    borderRadius: 6,
  },
  bannerCount: { fontSize: 22, fontWeight: '800', color: '#b45309' },
  bannerText: { flex: 1, fontSize: 13, color: colors.slate, lineHeight: 18 },
  quickGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  quickChip: {
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.chalk,
  },
  quickChipPressed: { borderColor: colors.mint, backgroundColor: '#eef8f6' },
  quickChipText: { fontSize: 13, fontWeight: '600', color: colors.slate },
  toolsBtn: { marginTop: spacing.md },
  tabsHint: {
    marginTop: spacing.sm,
    fontSize: 12,
    color: colors.inkFaint,
    textAlign: 'center',
  },
  section: {
    marginTop: spacing.lg,
    marginBottom: spacing.sm,
    fontSize: 11,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
    color: colors.inkFaint,
  },
  empty: { color: colors.inkMuted },
  userRow: {
    paddingVertical: spacing.sm,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  userName: { fontWeight: '600', color: colors.slate },
  userEmail: { fontSize: 13, color: colors.inkMuted, marginTop: 2 },
  userMeta: { fontSize: 12, color: colors.inkFaint, marginTop: 2 },
});