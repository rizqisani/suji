import type { ExamPackage } from '../../src/types/exam.ts';
import { SAMPLE_EXAMS } from '../../src/data/defaultPresets.ts';
import { buildGradingQuestions } from '../../src/utils/grading.ts';

export function gradingExam(): ExamPackage {
  return { ...structuredClone(SAMPLE_EXAMS[0]), id: 'grading-test-exam',
    examSummary: { ...SAMPLE_EXAMS[0].examSummary, title: 'Uji Pemeriksaan', subject: 'Matematika' },
    multipleChoice: [{ id: 'pg', number: 1, question: 'Hasil $2+2$ adalah…', options: [{ key: 'A', text: '4' }, { key: 'B', text: '5' }], correctAnswer: 'A', score: 2 }],
    complexMultipleChoice: [
      { id: 'multi', number: 2, question: 'Pilih bilangan prima.', options: [{ key: 'A', text: '2' }, { key: 'B', text: '4' }, { key: 'C', text: '3' }], correctAnswer: ['A', 'C'], score: 3 },
      { id: 'binary', number: 3, variant: 'binary_table', question: 'Tentukan setuju atau tidak setuju.', statementLabels: { positive: 'Setuju', negative: 'Tidak setuju', positiveCode: 'S', negativeCode: 'TS' }, statements: [{ statement: 'Dua adalah prima.', isCorrect: true }, { statement: 'Empat adalah prima.', isCorrect: false }], score: 4 },
    ],
    matching: [{ id: 'match', number: 4, instruction: 'Pasangkan hasil operasi.', pairs: [{ premise: '1+1', match: '2' }, { premise: '2+2', match: '4' }], distractors: ['8'], score: 4 }],
    shortAnswer: [{ id: 'short', number: 5, question: 'Hasil 1−3?', correctAnswer: '-2', acceptedAnswers: ['negatif dua'], score: 2 }],
    essay: [{ id: 'essay', number: 6, question: 'Jelaskan mengapa 2 bilangan prima.', expectedAnswer: 'Memiliki tepat dua faktor, 1 dan 2.', scoringRubric: [{ criteria: 'Menyebut tepat dua faktor', points: 4 }, { criteria: 'Menyebut faktor 1 dan 2', points: 2 }], score: 6 }],
    scoringGuidelines: { mcWeight: 20, complexMcWeight: 20, matchingWeight: 20, shortAnswerWeight: 20, essayWeight: 20, formula: '' },
  };
}

export function extractedFixture() {
  const answers = ['A', 'C,A', 'S,TS', 'A=I; B=II', '-2', 'Karena faktornya hanya 1 dan 2.'];
  return { studentName: 'Siswa Uji', studentNumber: '17', className: 'VII A', warnings: [], answers: buildGradingQuestions(gradingExam()).map((q, i) => ({ questionId: q.id, answer: answers[i], confidence: 0.96, pageNumbers: [i === 5 ? 2 : 1], status: 'answered', suggestedScore: i === 5 ? 5 : 999, feedback: i === 5 ? 'Faktor benar, penjelasan belum menyebut tepat dua.' : 'Tulisan terbaca jelas.' })) };
}
