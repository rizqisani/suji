import assert from 'node:assert/strict';
import { test } from 'node:test';
import { dashboardFixture, dashboardSource } from './helpers/dashboardFixture.ts';
import { buildGradingDashboard } from '../src/server/gradingDashboard.ts';
import { dashboardCsv, dashboardMetrics, dashboardStatus, isFinalDashboardGrade, questionDashboardMetrics, dashboardDay, filterDashboardRecords, latestDashboardAttempts, managementDashboardGroups, managementDashboardCsv } from '../src/utils/gradingDashboard.ts';

test('dashboard statistics exclude drafts and unresolved grades instead of treating them as zero; final grade uses saved weights', () => {
  const a = dashboardFixture('a', 0.75), b = dashboardFixture('b', 0.5), draft = dashboardFixture('draft', 1, 'draft'), incomplete = dashboardFixture('missing', 1, 'draft');
  incomplete.items[0].score = null as any;
  a.totals.provisionalGrade = 999;
  const original = structuredClone(a);
  const result = buildGradingDashboard(a.examId, [a, b, draft, incomplete].map(dashboardSource));
  const metrics = dashboardMetrics(result.records, 75);
  assert.equal(metrics.final, 2); assert.equal(metrics.pending, 2); assert.equal(metrics.average, 62.5); assert.equal(metrics.median, 62.5); assert.equal(metrics.min, 50); assert.equal(metrics.max, 75); assert.equal(metrics.passed, 1); assert.equal(metrics.incomplete, 1);
  assert.equal(metrics.distribution.reduce((sum, bin) => sum + bin.count, 0), 2);
  assert.equal(result.records[0].totals.provisionalGrade, 75); assert.deepEqual(a, original);
  const analysis = questionDashboardMetrics(result.versions[0].questions, result.records);
  assert.equal(analysis[0].percent, 62.5); assert.equal(analysis[0].finalCount, 2); assert.equal(analysis[0].pending, 1); assert.equal(analysis[0].unreviewed, 2);
  assert.match(result.versions[0].questions.find((q) => q.type === 'matching')!.number, /17–20/);
  const empty = dashboardMetrics([], 75); assert.equal(empty.average, null); assert.equal(empty.min, null); assert.equal(empty.max, null);
});

test('reference versions separate changed keys, rubrics and weights while ignoring explanation-only edits', () => {
  const a = dashboardFixture('one'), same = dashboardFixture('same'), key = dashboardFixture('key'), weight = dashboardFixture('weight'), rubric = dashboardFixture('rubric');
  same.questions[0].explanation = 'New explanation'; key.questions[0].expected = 'B'; weight.weights.multipleChoice = 99; rubric.questions.at(-1)!.rubric![0].points += 1;
  const data = buildGradingDashboard(a.examId, [a, same, key, weight, rubric].map(dashboardSource));
  assert.equal(data.versions.length, 4); assert.equal(data.records[0].referenceVersion, data.records[1].referenceVersion);
  assert.equal(new Set(data.records.slice(2).map((r) => r.referenceVersion)).size, 3);
  const serialized = JSON.stringify(data);
  for (const secret of ['PRIVATE_PAGE_BYTES', 'PRIVATE ORIGINAL OCR', 'PRIVATE ANSWER', 'PRIVATE FEEDBACK', 'PRIVATE NOTE', '"expected":', '"rubric":', '"pages":']) assert.ok(!serialized.includes(secret), secret);
});

test('dashboard CSV preserves participant zeros, final/draft distinction and spreadsheet formula protection', () => {
  const a = dashboardFixture('0017'), draft = dashboardFixture('draft', 1, 'draft'), pending = dashboardFixture('pending', 1, 'draft');
  a.studentName = '=1+1'; pending.items[0].score = null as any;
  const data = buildGradingDashboard(a.examId, [a, draft, pending].map(dashboardSource));
  const csv = dashboardCsv(data.records, 75), lines = csv.split('\r\n');
  assert.match(lines[1], /"'=1\+1"/); assert.match(lines[1], /"0017"/); assert.match(lines[1], /"Final","100",""/);
  assert.match(lines[2], /"Draf","","100"/); assert.match(lines[3], /"Draf belum lengkap","",""/);
  const invalidFinal = { ...data.records[2], status: 'final' as const };
  assert.equal(isFinalDashboardGrade(invalidFinal), false); assert.equal(dashboardStatus(invalidFinal), 'Final perlu diperiksa');
});

test('all-data management keeps different assessments, years and schools distinct and filters by saved metadata and Jakarta date', () => {
  const a = dashboardFixture('a', 0.9), b = dashboardFixture('b', 0.6), c = dashboardFixture('c', 1, 'draft');
  Object.assign(a, { schoolName: 'Sekolah A', academicYear: '2026/2027', teacherName: 'Guru Satu', semester: 'Ganjil', examType: 'PSAS', studentNumber: '001', createdAt: '2026-12-04T18:00:00.000Z' });
  Object.assign(b, { examId: 'exam-english', examTitle: 'Bahasa Inggris', subject: 'Bahasa Inggris', schoolName: 'Sekolah A', academicYear: '2026/2027', teacherName: 'Guru Dua', semester: 'Ganjil', className: 'VII A', createdAt: '2026-12-04T16:00:00.000Z' });
  Object.assign(c, { schoolName: 'Sekolah B', academicYear: '2025/2026', teacherName: 'Guru Satu' });
  const data = buildGradingDashboard(null, [a, b, c].map(dashboardSource));
  assert.equal(data.examId, null); assert.equal(data.versions.length, 2); assert.notEqual(data.records[0].referenceVersion, data.records[1].referenceVersion);
  assert.equal(dashboardDay(a.createdAt), '2026-12-05'); assert.equal(dashboardDay(b.createdAt), '2026-12-04');
  const filtered = filterDashboardRecords(data.records, { schoolName: 'Sekolah A', academicYear: '2026/2027', teacherName: 'Guru Satu', startDate: '2026-12-05', endDate: '2026-12-05' });
  assert.deepEqual(filtered.map((r) => r.id), ['a']);
  assert.deepEqual(filterDashboardRecords(data.records, { subject: 'Bahasa Inggris' }).map((r) => r.id), ['b']);
  assert.equal(managementDashboardGroups(data.records, 'className', 75).length, 2);
  const subjects = managementDashboardGroups(data.records, 'subject', 75); assert.equal(subjects.length, 3);
  assert.equal(subjects.find((g) => g.label === 'Bahasa Inggris')!.metrics.average, 60);
  const math = subjects.find((g) => g.label === 'Matematika' && g.metrics.final === 1)!;
  assert.equal(filterDashboardRecords(data.records, math.filters).length, 1);
  const csv = managementDashboardCsv(subjects, 75); assert.ok(csv.includes('Guru') === false); assert.ok(csv.includes('2026/2027')); assert.ok(csv.includes('Bahasa Inggris'));
  const legacy = buildGradingDashboard(null, [dashboardSource(dashboardFixture('old'))]).records[0];
  assert.equal(legacy.schoolName, ''); assert.equal(legacy.academicYear, ''); assert.equal(legacy.teacherName, '');
  assert.equal(managementDashboardGroups([legacy], 'teacherName', 75)[0].label, 'Guru belum tercatat');
});

test('latest attempt selection uses creation date per identified student and assessment without collapsing missing IDs or hiding a pending latest attempt', () => {
  const older = dashboardFixture('old'), latest = dashboardFixture('new', 0.5, 'draft'), otherExam = dashboardFixture('other'), noId1 = dashboardFixture('no-id-1'), noId2 = dashboardFixture('no-id-2');
  for (const r of [older, latest, otherExam]) { r.studentNumber = '0017'; r.schoolName = 'Sekolah A'; r.academicYear = '2026/2027'; }
  older.createdAt = '2026-12-01T00:00:00.000Z'; older.updatedAt = '2026-12-06T00:00:00.000Z'; latest.createdAt = '2026-12-05T00:00:00.000Z'; otherExam.examId = 'different-exam';
  noId1.studentNumber = ''; noId2.studentNumber = ''; noId1.studentName = noId2.studentName = 'Nama sama';
  const data = buildGradingDashboard(null, [older, latest, otherExam, noId1, noId2].map(dashboardSource));
  const records = latestDashboardAttempts(data.records);
  assert.equal(records.length, 4); assert.ok(!records.some((r) => r.id === 'old')); assert.ok(records.some((r) => r.id === 'new'));
  assert.equal(records.filter(isFinalDashboardGrade).length, 3);
  assert.equal(managementDashboardGroups(records, 'examId', 75).reduce((sum, g) => sum + g.metrics.count, 0), 4);
  const exported = dashboardCsv(records, 75); assert.ok(exported.includes('Sekolah A')); assert.ok(exported.includes('2026/2027'));
  const unidentified = data.records.slice(0, 2).map((r) => ({ ...r, schoolName: '', academicYear: '' }));
  assert.equal(latestDashboardAttempts(unidentified).length, 2);
});
