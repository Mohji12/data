import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { fetchExamResult } from '@/src/api/exams';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { Screen } from '@/src/components/Screen';
import { colors, spacing } from '@/src/constants/theme';
import { useAuthStore } from '@/src/store/auth';

export default function ExamResultScreen() {
  const { examId } = useLocalSearchParams<{ examId: string }>();
  const id = Number(examId);
  const userId = Number(useAuthStore((s) => s.user?.id));
  const router = useRouter();

  const { data, isLoading, error } = useQuery({
    queryKey: ['examResult', id, userId],
    enabled: Number.isFinite(id) && Number.isFinite(userId),
    queryFn: () => fetchExamResult(id, userId),
  });

  return (
    <Screen>
      {isLoading ? (
        <ActivityIndicator color={colors.mint} />
      ) : error || !data ? (
        <Text style={styles.err}>Result not available yet.</Text>
      ) : (
        <View>
          <Text style={styles.title}>{data.exam_title}</Text>
          <Row label="Answered" value={`${data.total_answered}/${data.total_questions}`} />
          <Row label="Correct" value={String(data.total_correct)} />
          <Row label="Wrong" value={String(data.total_wrong)} />
          <Row label="Marks" value={String(data.total_marks)} />
        </View>
      )}
      <PrimaryButton title="Back to tests" onPress={() => router.replace('/(app)/(tabs)/tests')} />
    </Screen>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.row}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 20, fontWeight: '700', color: colors.slate, marginBottom: spacing.lg },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  label: { color: colors.inkMuted },
  value: { fontWeight: '600', color: colors.slate },
  err: { color: colors.blush, marginBottom: spacing.lg },
});