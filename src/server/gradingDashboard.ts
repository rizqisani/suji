import { createHash } from 'node:crypto';
import type { Express } from 'express';
import { DASHBOARD_METADATA_FIELDS, type DashboardMetadata, type GradingDashboardData, type DashboardVersion } from '../types/gradingDashboard.ts';
import { calculateGradingTotals, gradingQuestionNumberLabel } from '../utils/grading.ts';
import { matchingGradingPresentation } from '../utils/gradingMatching.ts';
import { listGradingDashboardExams, loadGradingDashboardSource, type GradingDashboardSource } from './database.ts';

function stable(value: any): any {
  return Array.isArray(value) ? value.map(stable) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])])) : value;
}
export function buildGradingDashboard(examId: string | null, rows: GradingDashboardSource[]): GradingDashboardData {
  const versions = new Map<string, DashboardVersion>();
  const records = rows.map(({ summary, questions, items, weights, metadata }) => {
    const savedMetadata = Object.fromEntries(DASHBOARD_METADATA_FIELDS.map((field) => [field, typeof metadata?.[field] === 'string' ? metadata[field]!.trim() : ''])) as DashboardMetadata;
    // Same numbering alone does not identify the same assessment. Include keys, rubrics and weights.
    const referenceVersion = createHash('sha256').update(JSON.stringify(stable({ examId: summary.examId, questions: questions.map(({ explanation, ...q }) => q), weights }))).digest('hex');
    let version = versions.get(referenceVersion);
    if (!version) {
      version = { id: referenceVersion, examId: summary.examId, examTitle: summary.examTitle, records: 0, updatedAt: summary.updatedAt, questions: questions.map((q) => ({ id: q.id, number: gradingQuestionNumberLabel(matchingGradingPresentation(q).question), type: q.type, text: q.text, maxScore: q.maxScore })) };
      versions.set(referenceVersion, version);
    }
    version.records++;
    // Recompute from saved scores; never count an unresolved answer as a completed grade.
    const scores = questions.map((question) => {
      const item = items.find((i) => i.questionId === question.id);
      const score = typeof item?.score === 'number' && Number.isFinite(item.score) && item.score >= 0 && item.score <= question.maxScore ? item.score : null;
      return { questionId: question.id, score, reviewed: item?.reviewed === true };
    });
    const totals = calculateGradingTotals(questions, scores as GradingDashboardSource['items'], weights);
    return { ...summary, ...savedMetadata, totals, referenceVersion, scores };
  });
  return { examId, records, versions: [...versions.values()] };
}

export function registerGradingDashboard(app: Express): void {
  app.get('/api/grading-dashboard/exams', async (_req, res) => {
    try { res.json({ success: true, exams: await listGradingDashboardExams() }); }
    catch { res.status(500).json({ success: false, error: 'Daftar rekap penilaian tidak dapat dimuat.' }); }
  });
  app.get('/api/grading-dashboard', async (req, res) => {
    const examId = req.query.examId;
    const all = req.query.scope === 'all';
    if (req.query.scope !== undefined && !all || all && examId !== undefined || !all && (typeof examId !== 'string' || !examId.trim() || examId.length > 200)) return res.status(400).json({ success: false, error: 'Pilih Semua data atau satu naskah yang akan direkap.' });
    try { res.json({ success: true, ...buildGradingDashboard(all ? null : examId as string, await loadGradingDashboardSource(all ? undefined : examId as string)) }); }
    catch { res.status(500).json({ success: false, error: 'Rekap penilaian tidak dapat dimuat. Coba muat ulang.' }); }
  });
}
