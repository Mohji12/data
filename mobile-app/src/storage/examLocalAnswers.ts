import AsyncStorage from '@react-native-async-storage/async-storage';

function key(examId: number, userId: number) {
  return `examLocalAnswers:${examId}:${userId}`;
}

export async function readExamLocalAnswers(
  examId: number,
  userId: number,
): Promise<Record<number, string[]>> {
  try {
    const raw = await AsyncStorage.getItem(key(examId, userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, string[]>;
    const out: Record<number, string[]> = {};
    for (const [k, v] of Object.entries(parsed)) {
      const qid = Number(k);
      if (!Number.isFinite(qid) || !Array.isArray(v) || !v.length) continue;
      out[qid] = v.map((a) => String(a).toUpperCase());
    }
    return out;
  } catch {
    return {};
  }
}

export async function writeExamLocalAnswers(
  examId: number,
  userId: number,
  map: Record<number, string[]>,
): Promise<void> {
  const payload: Record<string, string[]> = {};
  for (const [qid, answers] of Object.entries(map)) {
    if (answers?.length) payload[String(qid)] = answers;
  }
  await AsyncStorage.setItem(key(examId, userId), JSON.stringify(payload));
}

export async function setExamLocalAnswer(
  examId: number,
  userId: number,
  questionId: number,
  answers: string[],
): Promise<void> {
  const current = await readExamLocalAnswers(examId, userId);
  if (answers.length) current[questionId] = answers.map((a) => a.toUpperCase());
  else delete current[questionId];
  await writeExamLocalAnswers(examId, userId, current);
}

export async function clearExamLocalAnswers(examId: number, userId: number): Promise<void> {
  await AsyncStorage.removeItem(key(examId, userId));
}