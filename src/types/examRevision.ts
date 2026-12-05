import type { ExamPackage, QuestionType } from './exam.ts';

export const REVISION_SECTIONS: QuestionType[] = ['multipleChoice', 'complexMultipleChoice', 'matching', 'shortAnswer', 'essay'];
export const REVISION_LABELS: Record<QuestionType, string> = {
  multipleChoice: 'Pilihan ganda', complexMultipleChoice: 'PG kompleks', matching: 'Menjodohkan', shortAnswer: 'Isian singkat', essay: 'Uraian',
};
export type RevisionQuestion = ExamPackage[QuestionType][number];
export interface ExamRevisionRequest {
  exam: ExamPackage;
  instruction: string;
  scope: 'all' | 'section' | 'questions';
  section?: QuestionType;
  questionIds?: string[];
  targetCounts?: Partial<Record<QuestionType, number>>;
}
export interface ExamRevisionChange {
  section: QuestionType;
  action: 'kept' | 'revised' | 'added' | 'removed';
  before?: RevisionQuestion;
  after?: RevisionQuestion;
}
export interface ExamRevisionResult {
  revisionSummary: string;
  exam: ExamPackage;
  changes: ExamRevisionChange[];
}
