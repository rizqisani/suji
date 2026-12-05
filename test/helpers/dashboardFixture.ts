import { gradingExam } from './gradingFixture.ts';
import { matchingQuestion } from './matchingFixture.ts';
import { buildGradingQuestions, calculateGradingTotals, getGradingWeights, gradingSummary } from '../../src/utils/grading.ts';
import type { GradingRecord } from '../../src/types/grading.ts';
import type { GradingDashboardSource } from '../../src/server/database.ts';

export function dashboardFixture(id: string, ratio = 1, status: 'draft' | 'final' = 'final'): GradingRecord {
  const exam = gradingExam(); exam.matching = [matchingQuestion()]; exam.shortAnswer[0].number = 21; exam.essay[0].number = 22;
  const questions = buildGradingQuestions(exam), weights = getGradingWeights(exam);
  const items = questions.map((q) => ({ questionId: q.id, originalAnswer: 'PRIVATE ORIGINAL OCR', answer: 'PRIVATE ANSWER', readingStatus: 'answered' as const, confidence: 0.95, pageNumbers: [1], score: q.maxScore * ratio, suggestedScore: null, feedback: 'PRIVATE FEEDBACK', needsReview: false, reviewed: status === 'final', note: 'PRIVATE NOTE', method: 'teacher' as const }));
  return { id, version: 1, examId: exam.id, examTitle: 'Uji Rekap', subject: 'Matematika', grade: 'VII', studentName: `Siswa ${id}`, studentNumber: id, className: 'VII A', createdAt: '2026-12-05T00:00:00.000Z', updatedAt: '2026-12-05T01:00:00.000Z', status,
    questions, weights, items, pages: [{ id: 'page', name: 'PRIVATE SCAN', dataUrl: 'data:image/png;base64,PRIVATE_PAGE_BYTES', width: 100, height: 100 }], warnings: [], totals: calculateGradingTotals(questions, items, weights) };
}
export const dashboardSource = (record: GradingRecord): GradingDashboardSource => ({ summary: gradingSummary(record), questions: record.questions, items: record.items, weights: record.weights,
  metadata: { subject: record.subject, grade: record.grade, schoolName: record.schoolName, teacherName: record.teacherName, academicYear: record.academicYear, semester: record.semester, examType: record.examType } });
