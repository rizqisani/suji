import type { GradingSummary } from './grading.ts';
import type { QuestionType } from './exam.ts';

export interface GradingDashboardExam { id: string; title: string; records: number; updatedAt: string }
export interface DashboardQuestion { id: string; number: string; type: QuestionType; text: string; maxScore: number }
export interface DashboardVersion { id: string; examId: string; examTitle: string; questions: DashboardQuestion[]; records: number; updatedAt: string }
export const DASHBOARD_METADATA_FIELDS = ['subject', 'grade', 'schoolName', 'teacherName', 'academicYear', 'semester', 'examType'] as const;
export type DashboardMetadataField = typeof DASHBOARD_METADATA_FIELDS[number];
export type DashboardMetadata = Record<DashboardMetadataField, string>;
export type DashboardFilters = Partial<Record<DashboardMetadataField | 'className', string>> & { startDate?: string; endDate?: string };
export interface DashboardRecord extends GradingSummary, DashboardMetadata {
  referenceVersion: string;
  scores: { questionId: string; score: number | null; reviewed: boolean }[];
}
export interface GradingDashboardData { examId: string | null; records: DashboardRecord[]; versions: DashboardVersion[] }
