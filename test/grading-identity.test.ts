import assert from 'node:assert/strict';
import { test } from 'node:test';
import { extractScannedIdentity, fillScannedIdentity } from '../src/utils/gradingIdentity.ts';
import { buildGradingQuestions, gradeExtractedAnswers } from '../src/utils/grading.ts';
import { gradingExam } from './helpers/gradingFixture.ts';

test('scan identity accepts nested Indonesian field names and preserves participant number zeros and separators', () => {
  const raw = { studentName: '', studentNumber: 'NIS-9876', identitas_siswa: { 'Nama Siswa': '  NURUL\nMAULIDA  ', 'Kelas / Rombel': 'VII A', 'Nomor Peserta': '0017/PSAS-2026' } };
  const result = extractScannedIdentity(raw);
  assert.deepEqual(result, { studentName: 'NURUL MAULIDA', studentNumber: '0017/PSAS-2026', className: 'VII A' });
  const graded = gradeExtractedAnswers(buildGradingQuestions(gradingExam()), { ...raw, answers: [] }, 1);
  assert.equal(graded.studentName, result.studentName); assert.equal(graded.studentNumber, result.studentNumber); assert.equal(graded.className, result.className);
  assert.ok(graded.items.every((item) => item.score === null));
});

test('unknown, unreadable and multi-student identities are never invented or copied from exam metadata', () => {
  const empty = { studentName: '', studentNumber: '', className: '' };
  assert.deepEqual(extractScannedIdentity({ studentName: 'tidak terbaca', studentNumber: '?', className: 'N/A' }), empty);
  assert.deepEqual(extractScannedIdentity({ identity: { studentName: { value: 'Do not use', status: 'unreadable' }, studentNumber: null, className: { text: 'VII A', status: 'uncertain' } } }), empty);
  assert.deepEqual(extractScannedIdentity({ studentName: 'Siswa 1', studentNumber: '0001', className: 'VII A', multipleStudents: true }), empty);
  assert.deepEqual(extractScannedIdentity({ examSummary: { grade: 'VII A', title: 'Exam title' }, answers: [] }), empty);
});

test('readable value wrappers and numeric IDs are supported without converting written IDs to numbers', () => {
  assert.deepEqual(extractScannedIdentity({ identity: { name: { value: 'Aisyah', status: 'answered' }, participantNumber: { text: '00008' }, class: 'VIII-2' } }), { studentName: 'Aisyah', studentNumber: '00008', className: 'VIII-2' });
  assert.equal(extractScannedIdentity({ studentNumber: 17 }).studentNumber, '17');
  assert.equal(extractScannedIdentity({ studentNumber: ['17', '18'] }).studentNumber, '');
});

test('scan filling is per field and preserves teacher or saved identity values', () => {
  const scanned = { studentName: 'Nama AI', studentNumber: '00017', className: 'VII A' };
  assert.deepEqual(fillScannedIdentity({ studentName: '  Nama guru  ', studentNumber: '', className: '   ' }, scanned), { studentName: 'Nama guru', studentNumber: '00017', className: 'VII A' });
  assert.deepEqual(fillScannedIdentity({ studentName: 'Nama guru', studentNumber: '00009', className: 'VIII B' }, scanned), { studentName: 'Nama guru', studentNumber: '00009', className: 'VIII B' });
  assert.deepEqual(fillScannedIdentity(null, { studentName: '', studentNumber: '', className: '' }), { studentName: '', studentNumber: '', className: '' });
});
