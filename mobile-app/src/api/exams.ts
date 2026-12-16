import { apiClient } from '@/src/api/client';

export type ExamSummary = {
  id: number;
  title: string;
  total_questions?: number;
  duration_seconds?: number;
  attempts_used?: number;
  max_attempts?: number;
  is_finished?: boolean;
  has_active_attempt?: boolean;
  module_locked?: boolean;
  module_unlock_hint?: string | null;
};

export type QuestionPayload = {
  id: number;
  text: string;
  image_url?: string | null;
  answer_type: string;
  options: { key: string; text: string }[];
  user_answer?: string[] | null;
};

export type ExamBundle = {
  exam_id: number;
  exam_title: string;
  questions: QuestionPayload[];
  remaining_seconds: number;
};

export type ResultSummary = {
  exam_id: number;
  exam_title: string;
  total_questions: number;
  total_answered: number;
  total_correct: number;
  total_wrong: number;
  total_marks: number;
};

export function fetchExams(userId: number) {
  return apiClient<ExamSummary[]>(`/exams?user_id=${userId}`);
}

export function startExam(examId: number, userId: number) {
  return apiClient(`/exams/${examId}/start?user_id=${userId}`, { method: 'POST' });
}

export function resumeExam(examId: number, userId: number) {
  return apiClient(`/exams/${examId}/resume?user_id=${userId}`, { method: 'POST' });
}

export function fetchAllQuestions(examId: number, userId: number) {
  return apiClient<ExamBundle>(`/exams/${examId}/all-questions?user_id=${userId}`);
}

export function submitAnswer(
  examId: number,
  userId: number,
  body: {
    question_id: number;
    display_question_id: number;
    answers: string[];
    is_last_question?: boolean;
  },
) {
  return apiClient(`/exams/${examId}/answer`, {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, ...body }),
  });
}

export function bulkSubmitAnswers(
  examId: number,
  userId: number,
  answers: { question_id: number; answers: string[] }[],
) {
  return apiClient(`/exams/${examId}/answers/bulk`, {
    method: 'POST',
    body: JSON.stringify({ user_id: userId, answers }),
  });
}

export function finishExam(examId: number, userId: number) {
  return apiClient<ResultSummary>(`/exams/${examId}/finish?user_id=${userId}`, { method: 'POST' });
}

export function fetchExamResult(examId: number, userId: number, attemptNo?: number) {
  const q = attemptNo ? `&attempt_no=${attemptNo}` : '';
  return apiClient<ResultSummary>(`/exams/${examId}/result?user_id=${userId}${q}`);
}