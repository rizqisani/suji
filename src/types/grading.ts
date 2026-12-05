import type { QuestionType, MultiSelectScoring } from './exam';
import type { ChoiceFormatId } from '../utils/choiceFormats';

export interface AnswerSheetPage {
  id: string;
  name: string;
  dataUrl: string;
  width: number;
  height: number;
}

export interface GradingQuestion {
  id: string;
  type: QuestionType;
  variant?: string;
  choiceFormat?: ChoiceFormatId;
  gradingWeightType?: QuestionType;
  multiSelectScoring?: MultiSelectScoring;
  number: number;
  text: string;
  stimulus?: string;
  maxScore: number;
  expected: string;
  accepted: string[];
  options?: { key: string; text: string }[];
  statements?: { text: string; correct: boolean }[];
  statementLabels?: { positive: string; negative: string; positiveLabel?: string; negativeLabel?: string };
  pairs?: { premise: string; match: string }[];
  choices?: string[];
  matchingNumbers?: number[];
  matchingChoiceLabels?: string[];
  rubric?: { criteria: string; points: number }[];
  explanation?: string;
}

export interface GradedAnswer {
  questionId: string;
  originalAnswer: string;
  answer: string;
  readingStatus: 'answered' | 'blank' | 'unreadable';
  confidence: number;
  pageNumbers: number[];
  score: number | null;
  suggestedScore: number | null;
  feedback: string;
  needsReview: boolean;
  reviewed: boolean;
  note: string;
  method: 'key' | 'ai' | 'teacher' | 'unresolved';
  confirmedBlank?: boolean;
  answerEditedByTeacher?: boolean;
  aiExplanation?: string;
}

export interface GradingTotals {
  earned: number;
  possible: number;
  provisionalGrade: number;
  unresolved: number;
  unreviewed: number;
  sections: { type: QuestionType; earned: number; possible: number; weight: number }[];
}

export interface GradingRecord {
  id: string;
  version: number;
  examId: string;
  examTitle: string;
  subject: string;
  grade: string;
  schoolName?: string;
  teacherName?: string;
  academicYear?: string;
  semester?: string;
  examType?: string;
  studentName: string;
  studentNumber: string;
  className: string;
  createdAt: string;
  updatedAt: string;
  status: 'draft' | 'final';
  checkMode?: 'quick' | 'complete';
  questions: GradingQuestion[];
  weights: Record<QuestionType, number>;
  pages: AnswerSheetPage[];
  items: GradedAnswer[];
  warnings: string[];
  totals: GradingTotals;
}

export type GradingSummary = Pick<GradingRecord, 'id' | 'version' | 'examId' | 'examTitle' | 'studentName' | 'studentNumber' | 'className' | 'status' | 'createdAt' | 'updatedAt' | 'totals'>;

export const QUESTION_TYPE_LABELS: Record<QuestionType, string> = {
  multipleChoice: 'Pilihan ganda', complexMultipleChoice: 'PG kompleks', matching: 'Menjodohkan',
  shortAnswer: 'Isian singkat', essay: 'Uraian',
};

export const SHEET_LIMITS = { maxPages: 12, maxFileBytes: 25 * 1024 * 1024, maxTotalBytes: 50 * 1024 * 1024, maxPageDataLength: 3_000_000, maxDataLength: 20_000_000, maxDimension: 2200 };
