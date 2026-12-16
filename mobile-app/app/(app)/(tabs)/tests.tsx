import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { fetchExams } from '@/src/api/exams';
import { Screen } from '@/src/components/Screen';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { colors, spacing } from '@/src/constants/theme';
import { useAuthStore } from '@/src/store/auth';

export default function TestsScreen() {
  const router = useRouter();
  const userId = Number(useAuthStore((s) => s.user?.id));

  const { data: exams, isLoading, error } = useQuery({
    queryKey: ['exams', userId],
    enabled: Number.isFinite(userId) && userId > 0,
    queryFn: () => fetchExams(userId),
  });

  return (
    <Screen>
      <Text style={styles.title}>Mock tests</Text>
      {isLoading && <ActivityIndicator color={colors.mint} />}
      {error ? <Text style={styles.err}>Could not load exams.</Text> : null}
      {(exams || []).map((q) => {
        const locked = Boolean(q.module_locked) && !q.is_finished && !q.has_active_attempt;
        return (
          <View key={q.id} style={styles.card}>
            <Text style={styles.examTitle}>{q.title}</Text>
            <Text style={styles.meta}>
              {q.total_questions || 0} questions · {Math.round((q.duration_seconds || 0) / 60)} min
            </Text>
            <Text style={styles.meta}>
              Attempts {q.attempts_used ?? 0}/{q.max_attempts ?? 2}
            </Text>
            {locked && q.module_unlock_hint ? (
              <Text style={styles.hint}>{q.module_unlock_hint}</Text>
            ) : null}
            <View style={styles.actions}>
              {q.is_finished ? (
                <>
                  <Text style={styles.done}>Completed</Text>
                  <PrimaryButton
                    variant="secondary"
                    title="View result"
                    onPress={() =>
                      router.push({ pathname: '/(app)/exam-result', params: { examId: String(q.id) } })
                    }
                  />
                </>
              ) : locked ? (
                <Text style={styles.locked}>Locked</Text>
              ) : (
                <PrimaryButton
                  title={q.has_active_attempt ? 'Resume' : q.attempts_used ? 'Retake' : 'Start'}
                  onPress={() => router.push({ pathname: '/(app)/exam/[id]', params: { id: String(q.id) } })}
                />
              )}
            </View>
          </View>
        );
      })}
      {exams?.length === 0 && !isLoading ? (
        <Text style={styles.muted}>No mock tests for your subscription.</Text>
      ) : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 22, fontWeight: '700', color: colors.slate, marginBottom: spacing.lg },
  err: { color: colors.blush, marginBottom: spacing.md },
  card: {
    backgroundColor: colors.chalk,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 6,
    padding: spacing.md,
    marginBottom: spacing.md,
  },
  examTitle: { fontSize: 16, fontWeight: '600', color: colors.slate },
  meta: { fontSize: 12, color: colors.inkMuted, marginTop: 4 },
  hint: { fontSize: 12, color: '#b45309', marginTop: 8 },
  actions: { marginTop: spacing.md, gap: spacing.sm },
  done: { color: colors.mint, fontWeight: '700', marginBottom: spacing.sm },
  locked: { color: colors.inkMuted },
  muted: { color: colors.inkMuted },
});