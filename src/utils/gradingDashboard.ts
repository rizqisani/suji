import { DASHBOARD_METADATA_FIELDS, type DashboardRecord, type DashboardQuestion, type DashboardFilters } from '../types/gradingDashboard.ts';
import { gradingCsvCell } from './grading.ts';

export const isFinalDashboardGrade = (record: DashboardRecord) => record.status === 'final' && record.totals.unresolved === 0 && record.totals.unreviewed === 0 && record.totals.possible > 0 && Number.isFinite(record.totals.provisionalGrade) && record.totals.provisionalGrade >= 0 && record.totals.provisionalGrade <= 100 && Boolean(record.studentName.trim());
export const dashboardStatus = (record: DashboardRecord) => isFinalDashboardGrade(record) ? 'Final' : record.status === 'final' ? 'Final perlu diperiksa' : record.totals.unresolved ? 'Draf belum lengkap' : 'Draf';
const round = (n: number) => Math.round(n * 100) / 100;
export function dashboardMetrics(records: DashboardRecord[], threshold: number) {
  const finals = records.filter(isFinalDashboardGrade), grades = finals.map((r) => r.totals.provisionalGrade).sort((a, b) => a - b);
  const average = grades.length ? round(grades.reduce((sum, grade) => sum + grade, 0) / grades.length) : null;
  const median = grades.length ? round((grades[Math.floor((grades.length - 1) / 2)] + grades[Math.floor(grades.length / 2)]) / 2) : null;
  return { count: records.length, final: finals.length, pending: records.length - finals.length, incomplete: records.filter((r) => r.totals.unresolved > 0).length,
    average, median, min: grades[0] ?? null, max: grades.at(-1) ?? null, passed: finals.filter((r) => r.totals.provisionalGrade >= threshold).length,
    unresolved: records.reduce((sum, r) => sum + r.totals.unresolved, 0), unreviewed: records.reduce((sum, r) => sum + r.totals.unreviewed, 0),
    distribution: [[0, 50], [50, 60], [60, 70], [70, 80], [80, 90], [90, 101]].map(([min, max]) => ({ label: `${min}–${max === 101 ? 100 : max - 1}`, count: grades.filter((g) => g >= min && g < max).length })),
  };
}
export function questionDashboardMetrics(questions: DashboardQuestion[], records: DashboardRecord[]) {
  return questions.map((q) => {
    const scores = records.map((r) => ({ record: r, item: r.scores.find((s) => s.questionId === q.id) }));
    const finals = scores.filter(({ record, item }) => isFinalDashboardGrade(record) && item?.score != null);
    const earned = finals.reduce((sum, { item }) => sum + item!.score!, 0);
    return { question: q, finalCount: finals.length, average: finals.length ? round(earned / finals.length) : null,
      percent: finals.length && q.maxScore > 0 ? round(earned / finals.length / q.maxScore * 100) : null,
      full: q.maxScore > 0 ? finals.filter(({ item }) => Math.abs(item!.score! - q.maxScore) < 1e-6).length : 0,
      zero: finals.filter(({ item }) => item!.score === 0).length,
      pending: scores.filter(({ item }) => item?.score == null).length,
      unreviewed: scores.filter(({ item }) => !item?.reviewed).length,
    };
  });
}
export function dashboardCsv(records: DashboardRecord[], threshold: number): string {
  const rows: unknown[][] = [['Nama siswa', 'Nomor peserta', 'Kelas', 'Sekolah', 'Tahun ajaran', 'Semester', 'Mata pelajaran', 'Jenjang/kelas acuan', 'Guru', 'Jenis ujian', 'Naskah', 'Versi acuan', 'Status', 'Nilai final', 'Nilai sementara lengkap', 'Poin diperoleh', 'Poin maksimum', 'Belum dinilai', 'Belum ditinjau', 'Batas ketuntasan rekap', 'Ketuntasan final', 'Tanggal pemeriksaan', 'Diperbarui']];
  for (const r of records) rows.push([r.studentName, r.studentNumber, r.className, r.schoolName, r.academicYear, r.semester, r.subject, r.grade, r.teacherName, r.examType, r.examTitle, r.referenceVersion.slice(0, 8), dashboardStatus(r),
    isFinalDashboardGrade(r) ? r.totals.provisionalGrade : '', !isFinalDashboardGrade(r) && !r.totals.unresolved ? r.totals.provisionalGrade : '',
    r.totals.earned, r.totals.possible, r.totals.unresolved, r.totals.unreviewed, threshold,
    isFinalDashboardGrade(r) ? r.totals.provisionalGrade >= threshold ? 'Tuntas' : 'Belum tuntas' : 'Belum final', r.createdAt, r.updatedAt]);
  return '\uFEFF' + rows.map((row) => row.map(gradingCsvCell).join(',')).join('\r\n');
}

/** Calendar day in Jakarta, so an assessment after midnight is not put on yesterday's UTC date. */
export function dashboardDay(value: string): string {
  const timestamp = Date.parse(value);
  return Number.isFinite(timestamp) ? new Date(timestamp + 7 * 60 * 60 * 1000).toISOString().slice(0, 10) : '';
}
export function filterDashboardRecords(records: DashboardRecord[], filters: DashboardFilters): DashboardRecord[] {
  return records.filter((record) => {
    for (const key of ['className', ...DASHBOARD_METADATA_FIELDS] as const) if (filters[key] !== undefined && record[key].trim() !== filters[key]) return false;
    const day = dashboardDay(record.createdAt);
    return (!filters.startDate || day >= filters.startDate && Boolean(day)) && (!filters.endDate || day <= filters.endDate && Boolean(day));
  });
}
/** Incomplete school/year/class/participant identities are not inferred. Editing an old result is not a new attempt. */
export function latestDashboardAttempts(records: DashboardRecord[]): DashboardRecord[] {
  const latest = new Map<string, DashboardRecord>(), unknown: DashboardRecord[] = [];
  for (const record of records) {
    if (!record.studentNumber.trim() || !record.className.trim() || !record.schoolName.trim() || !record.academicYear.trim()) { unknown.push(record); continue; }
    const key = JSON.stringify([record.examId, record.schoolName, record.academicYear, record.className, record.studentNumber].map((s) => s.trim().toLocaleLowerCase('id')));
    const previous = latest.get(key);
    if (!previous || record.createdAt.localeCompare(previous.createdAt) > 0 || record.createdAt === previous.createdAt && (record.updatedAt.localeCompare(previous.updatedAt) > 0 || record.updatedAt === previous.updatedAt && record.id > previous.id)) latest.set(key, record);
  }
  return [...latest.values(), ...unknown];
}
export type DashboardGrouping = 'className' | 'subject' | 'examId' | 'teacherName';
export const DASHBOARD_GROUP_LABELS: Record<DashboardGrouping, string> = { className: 'Kelas', subject: 'Mata pelajaran', examId: 'Naskah', teacherName: 'Guru' };
export interface DashboardManagementGroup {
  id: string; label: string; context: string; filters: DashboardFilters; examId?: string;
  exams: number; metrics: ReturnType<typeof dashboardMetrics>; followUp: number;
}
export function managementDashboardGroups(records: DashboardRecord[], grouping: DashboardGrouping, threshold: number): DashboardManagementGroup[] {
  const groups = new Map<string, { info: Omit<DashboardManagementGroup, 'metrics' | 'followUp' | 'exams'>; records: DashboardRecord[] }>();
  for (const record of records) {
    const keys = ['schoolName', 'academicYear', grouping, ...(grouping === 'subject' ? ['grade'] : [])] as const;
    const id = JSON.stringify(keys.map((k) => record[k as keyof DashboardRecord]));
    let group = groups.get(id);
    if (!group) {
      const filters: DashboardFilters = { schoolName: record.schoolName, academicYear: record.academicYear };
      if (grouping === 'subject') { filters.subject = record.subject; filters.grade = record.grade; }
      if (grouping === 'className') filters.className = record.className;
      if (grouping === 'teacherName') filters.teacherName = record.teacherName;
      group = { info: { id, label: grouping === 'examId' ? record.examTitle : record[grouping] || `${DASHBOARD_GROUP_LABELS[grouping]} belum tercatat`, context: [record.schoolName || 'Sekolah belum tercatat', record.academicYear || 'Tahun belum tercatat', grouping === 'subject' ? record.grade : ''].filter(Boolean).join(' · '), filters, ...(grouping === 'examId' ? { examId: record.examId } : {}) }, records: [] };
      groups.set(id, group);
    }
    group.records.push(record);
  }
  return [...groups.values()].map(({ info, records }) => ({ ...info, exams: new Set(records.map((r) => r.examId)).size, metrics: dashboardMetrics(records, threshold), followUp: records.filter((r) => !isFinalDashboardGrade(r) || r.totals.provisionalGrade < threshold).length }))
    .sort((a, b) => b.metrics.pending - a.metrics.pending || b.followUp - a.followUp || a.label.localeCompare(b.label, 'id'));
}
export function managementDashboardCsv(groups: DashboardManagementGroup[], threshold: number): string {
  const rows: unknown[][] = [['Kelompok', 'Konteks', 'Jumlah naskah', 'Jumlah pemeriksaan', 'Nilai final', 'Belum final', 'Rata-rata hasil final', 'Median hasil final', 'Tuntas', 'Ketuntasan persen', 'Prioritas tindak lanjut', 'Batas ketuntasan rekap']];
  for (const group of groups) rows.push([group.label, group.context, group.exams, group.metrics.count, group.metrics.final, group.metrics.pending, group.metrics.average ?? '', group.metrics.median ?? '', group.metrics.passed, group.metrics.final ? round(group.metrics.passed / group.metrics.final * 100) : '', group.followUp, threshold]);
  return '\uFEFF' + rows.map((row) => row.map(gradingCsvCell).join(',')).join('\r\n');
}
