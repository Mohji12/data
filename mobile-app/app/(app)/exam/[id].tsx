import { useLocalSearchParams, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import {
  bulkSubmitAnswers,
  fetchAllQuestions,
  finishExam,
  resumeExam,
  startExam,
  submitAnswer,
  type ExamBundle,
  type QuestionPayload,
} from '@/src/api/exams';
import { PrimaryButton } from '@/src/components/PrimaryButton';
import { colors, spacing } from '@/src/constants/theme';
import { resolveApiUrl } from '@/src/lib/resolveApiUrl';
import {
  clearExamLocalAnswers,
  readExamLocalAnswers,
  setExamLocalAnswer,
} from '@/src/storage/examLocalAnswers';
import { useAuthStore } from '@/src/store/auth';

function mergeLocalIntoBundle(data: ExamBundle, local: Record<number, string[]>): ExamBundle {
  if (!Object.keys(local).length) return data;
  return {
    ...data,
    questions: data.questions.map((q) => {
      const answers = local[q.id];
      if (answers?.length) return { ...q, user_answer: answers };
      return q;
    }),
  };
}

function answersForQuestion(
  q: QuestionPayload,
  displayIdx: number,
  currentId: number | undefined,
  selected: string[],
  local: Record<number, string[]>,
): string[] {
  if (q.id === currentId) return selected;
  const fromLocal = local[q.id];
  if (fromLocal?.length) return fromLocal;
  return (q.user_answer || []).map((a) => a.toUpperCase());
}

export default function ExamScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const examId = Number(id);
  const userId = Number(useAuthStore((s) => s.user?.id));
  const router = useRouter();

  const [bundle, setBundle] = useState<ExamBundle | null>(null);
  const [idx, setIdx] = useState(1);
  const [selected, setSelected] = useState<string[]>([]);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [finishing, setFinishing] = useState(false);
  const deadlineRef = useRef<number | null>(null);
  const localAnswersRef = useRef<Record<number, string[]>>({});

  const boot = useCallback(async () => {
    try {
      await startExam(examId, userId);
      try {
        await resumeExam(examId, userId);
      } catch {
        /* fresh start */
      }
      const data = await fetchAllQuestions(examId, userId);
      const local = await readExamLocalAnswers(examId, userId);
      localAnswersRef.current = local;
      setBundle(mergeLocalIntoBundle(data, local));
      deadlineRef.current = Date.now() + data.remaining_seconds * 1000;
      setSecondsLeft(data.remaining_seconds);
    } catch (e) {
      Alert.alert('Exam', e instanceof Error ? e.message : 'Could not start exam', [
        { text: 'OK', onPress: () => router.back() },
      ]);
    } finally {
      setLoading(false);
    }
  }, [examId, router, userId]);

  useEffect(() => {
    void boot();
  }, [boot]);

  const questions = bundle?.questions || [];
  const q = questions[idx - 1];

  useEffect(() => {
    if (!q) return;
    const fromLocal = localAnswersRef.current[q.id];
    const base = fromLocal?.length ? fromLocal : (q.user_answer || []).map((a) => a.toUpperCase());
    setSelected(base);
  }, [q?.id, q?.user_answer]);

  const persistLocalForQuestion = (questionId: number, answers: string[]) => {
    const next = { ...localAnswersRef.current };
    if (answers.length) next[questionId] = answers.map((a) => a.toUpperCase());
    else delete next[questionId];
    localAnswersRef.current = next;
    void setExamLocalAnswer(examId, userId, questionId, answers);
  };

  const toggleOption = (key: string) => {
    const k = key.toUpperCase();
    const next = q?.answer_type?.toLowerCase().includes('multi')
      ? selected.includes(k)
        ? selected.filter((x) => x !== k)
        : [...selected, k]
      : [k];
    setSelected(next);
    if (q) persistLocalForQuestion(q.id, next);
  };

  const persistCurrent = async () => {
    if (!q || !selected.length) return;
    try {
      await submitAnswer(examId, userId, {
        question_id: q.id,
        display_question_id: idx,
        answers: selected,
      });
      setBundle((prev) => {
        if (!prev) return prev;
        return {
          ...prev,
          questions: prev.questions.map((x) =>
            x.id === q.id ? { ...x, user_answer: selected } : x,
          ),
        };
      });
    } catch {
      /* local backup already saved */
    }
  };

  const onFinish = useCallback(async () => {
    if (finishing) return;
    setFinishing(true);
    const local = localAnswersRef.current;
    const questionsSnap = bundle?.questions || [];
    const currentQ = questionsSnap[idx - 1];
    try {
      if (currentQ && selected.length) {
        await submitAnswer(examId, userId, {
          question_id: currentQ.id,
          display_question_id: idx,
          answers: selected,
          is_last_question: true,
        });
      }
      const answers = questionsSnap
        .map((x) => ({
          question_id: x.id,
          answers: answersForQuestion(x, idx, currentQ?.id, selected, local),
        }))
        .filter((a) => a.answers.length > 0);
      if (answers.length) await bulkSubmitAnswers(examId, userId, answers);
      await finishExam(examId, userId);
      await clearExamLocalAnswers(examId, userId);
      router.replace({ pathname: '/(app)/exam-result', params: { examId: String(examId) } });
    } catch (e) {
      Alert.alert('Finish', e instanceof Error ? e.message : 'Could not finish');
      setFinishing(false);
    }
  }, [bundle?.questions, examId, finishing, idx, router, selected, userId]);

  useEffect(() => {
    if (!deadlineRef.current) return;
    const t = setInterval(() => {
      const left = Math.max(0, Math.floor((deadlineRef.current! - Date.now()) / 1000));
      setSecondsLeft(left);
      if (left === 0) void onFinish();
    }, 1000);
    return () => clearInterval(t);
  }, [onFinish]);

  if (loading || !bundle) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.mint} />
      </View>
    );
  }

  const mins = Math.floor((secondsLeft ?? 0) / 60);
  const secs = (secondsLeft ?? 0) % 60;
  const imageUri = q ? resolveApiUrl(q.image_url) : null;

  const isAnswered = (question: QuestionPayload, displayIndex: number) => {
    const answers = answersForQuestion(
      question,
      displayIndex,
      q?.id,
      selected,
      localAnswersRef.current,
    );
    return answers.length > 0;
  };

  return (
    <ScrollView style={styles.root} contentContainerStyle={styles.content}>
      <Text style={styles.timer}>
        {mins}:{secs.toString().padStart(2, '0')}
      </Text>
      <Text style={styles.progress}>
        Question {idx}/{questions.length}
      </Text>

      <View style={styles.palette}>
        {questions.map((item, i) => {
          const n = i + 1;
          const done = isAnswered(item, n);
          const current = n === idx;
          return (
            <Pressable
              key={item.id}
              style={[styles.palBtn, current && styles.palCurrent, done && styles.palDone]}
              onPress={() => {
                void persistCurrent().finally(() => setIdx(n));
              }}
            >
              <Text
                style={[
                  styles.palText,
                  current && styles.palTextCurrent,
                  done && styles.palTextDone,
                ]}
              >
                {n}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {q ? (
        <>
          {imageUri ? (
            <Image source={{ uri: imageUri }} style={styles.qImage} resizeMode="contain" />
          ) : null}
          <Text style={styles.qText}>{q.text}</Text>
          {q.options.map((opt) => {
            const on = selected.includes(opt.key.toUpperCase());
            return (
              <Pressable
                key={opt.key}
                style={[styles.opt, on && styles.optOn]}
                onPress={() => toggleOption(opt.key)}
              >
                <Text style={[styles.optKey, on && styles.optKeyOn]}>{opt.key}</Text>
                <Text style={styles.optText}>{opt.text}</Text>
              </Pressable>
            );
          })}
        </>
      ) : null}

      <View style={styles.nav}>
        <PrimaryButton
          variant="secondary"
          title="Previous"
          disabled={idx <= 1}
          onPress={() => {
            void persistCurrent().finally(() => setIdx((i) => Math.max(1, i - 1)));
          }}
          style={styles.navBtn}
        />
        {idx < questions.length ? (
          <PrimaryButton
            title="Next"
            onPress={() => {
              void persistCurrent().finally(() => setIdx((i) => i + 1));
            }}
            style={styles.navBtn}
          />
        ) : (
          <PrimaryButton
            title={finishing ? 'Submitting…' : 'Finish'}
            disabled={finishing}
            onPress={() => void onFinish()}
            style={styles.navBtn}
          />
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.chalkWarm },
  content: { padding: spacing.lg, paddingBottom: 48 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  timer: { fontSize: 22, fontWeight: '700', color: colors.mint, textAlign: 'right' },
  progress: { color: colors.inkMuted, marginBottom: spacing.sm },
  palette: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: spacing.md },
  palBtn: {
    minWidth: 36,
    height: 36,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.chalk,
  },
  palCurrent: { borderColor: colors.mint, backgroundColor: '#eef8f6' },
  palDone: { borderColor: colors.slate, backgroundColor: colors.chalk },
  palText: { fontSize: 13, fontWeight: '600', color: colors.inkMuted },
  palTextCurrent: { color: colors.mint },
  palTextDone: { color: colors.slate },
  qImage: {
    width: '100%',
    height: 200,
    marginBottom: spacing.md,
    backgroundColor: colors.chalk,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: colors.border,
  },
  qText: { fontSize: 16, color: colors.slate, lineHeight: 24, marginBottom: spacing.md },
  opt: {
    flexDirection: 'row',
    gap: spacing.sm,
    padding: spacing.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: 4,
    marginBottom: spacing.sm,
    backgroundColor: colors.chalk,
  },
  optOn: { borderColor: colors.mint, backgroundColor: '#eef8f6' },
  optKey: { fontWeight: '700', color: colors.slate, width: 24 },
  optKeyOn: { color: colors.mint },
  optText: { flex: 1, color: colors.ink },
  nav: { flexDirection: 'row', gap: spacing.sm, marginTop: spacing.lg },
  navBtn: { flex: 1 },
});