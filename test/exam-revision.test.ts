import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { gradingExam } from './helpers/gradingFixture.ts';
import { matchingQuestion } from './helpers/matchingFixture.ts';
import { examRevisionPayload, materializeExamRevision, planExamRevision } from '../src/server/examRevision.ts';
import { REVISION_SECTIONS } from '../src/types/examRevision.ts';
import { examRevisionFingerprint, saveExamRevision } from '../src/utils/examRevision.ts';
import { STORAGE_KEY_EXAMS } from '../src/utils/storage.ts';
import { AiReviseExamModal, RevisionQuestionPreview } from '../src/components/AiReviseExamModal.tsx';

const keep = (q: any) => ({ sourceId: q.id, action: 'keep' });
const revise = (q: any, patch: any = {}) => ({ sourceId: q.id, action: 'revise', data: { ...q, ...patch } });
const output = (sections: any) => ({ revisionSummary: 'Perubahan sesuai instruksi guru.', sections });

test('scoped revision preserves unrelated content, IDs, metadata, teacher weighting and snapshot data', () => {
  const exam = gradingExam(), before = structuredClone(exam);
  (exam.essay[0] as any).customTeacherField = 'tetap disimpan';
  const plan = planExamRevision({ exam, instruction: 'Perbaiki uraian.', scope: 'questions', questionIds: ['essay'] });
  const result = materializeExamRevision(plan, output({ essay: [revise(exam.essay[0], { question: 'Uraikan alasan 2 prima.', id: 'evil-id', number: 999, score: 800, arbitrary: 'ignored' })] }));
  for (const section of REVISION_SECTIONS.filter((s) => s !== 'essay')) assert.deepEqual(result.exam[section], before[section]);
  assert.equal(result.exam.essay[0].id, 'essay'); assert.equal(result.exam.essay[0].number, 6); assert.equal(result.exam.essay[0].score, 6);
  assert.equal((result.exam.essay[0] as any).customTeacherField, 'tetap disimpan'); assert.equal((result.exam.essay[0] as any).arbitrary, undefined);
  assert.deepEqual(result.exam.scoringGuidelines, before.scoringGuidelines); assert.deepEqual(result.exam.kopConfig, before.kopConfig); assert.deepEqual(result.exam.examSummary, before.examSummary);
  assert.equal(exam.essay[0].question, before.essay[0].question);
  const zeroExam = gradingExam(); zeroExam.multipleChoice[0].score = 0;
  const zero = materializeExamRevision(planExamRevision({ exam: zeroExam, instruction: 'Perbaiki.', scope: 'questions', questionIds: ['pg'] }), output({ multipleChoice: [revise(zeroExam.multipleChoice[0])] }));
  assert.equal(zero.exam.multipleChoice[0].score, 0);
  assert.throws(() => materializeExamRevision(plan, output({ essay: [keep(exam.essay[0])], multipleChoice: [] })), /luar cakupan/);
});

test('exact counts, explicit add/remove and original identities are validated instead of guessing or silently slicing', () => {
  const exam = gradingExam();
  const request = { exam, instruction: 'Tambahkan PG.', scope: 'section', section: 'multipleChoice', targetCounts: { multipleChoice: 2 } };
  const plan = planExamRevision(request);
  assert.throws(() => materializeExamRevision(plan, output({ multipleChoice: [keep(exam.multipleChoice[0])] })), /tepat 2/);
  const addition = { sourceId: '', action: 'add', data: { ...exam.multipleChoice[0], question: 'Tambahan baru' } };
  const result = materializeExamRevision(plan, output({ multipleChoice: [keep(exam.multipleChoice[0]), addition] }));
  assert.notEqual(result.exam.multipleChoice[1].id, 'pg'); assert.equal(result.exam.multipleChoice.length, 2);
  assert.deepEqual(result.exam.scoringGuidelines, exam.scoringGuidelines);
  assert.throws(() => materializeExamRevision(plan, output({ multipleChoice: [addition, addition] })), /menghilangkan/);
  assert.throws(() => materializeExamRevision(plan, output({ multipleChoice: [keep(exam.multipleChoice[0]), keep(exam.multipleChoice[0])] })), /duplikat/);
  const reduce = planExamRevision({ ...request, section: 'complexMultipleChoice', targetCounts: { complexMultipleChoice: 1 } });
  const reduced = materializeExamRevision(reduce, output({ complexMultipleChoice: [keep(exam.complexMultipleChoice[1])] }));
  assert.equal(reduced.changes.find((c) => c.action === 'removed')?.before?.id, 'multi');
  assert.deepEqual(reduced.exam.scoringGuidelines, exam.scoringGuidelines);
  assert.throws(() => planExamRevision({ ...request, targetCounts: { essay: 2 } }), /cakupan/);
  assert.throws(() => planExamRevision({ ...request, targetCounts: { multipleChoice: 1.5 } }), /0–100/);
  assert.throws(() => planExamRevision({ ...request, scope: 'questions', questionIds: ['missing'] }), /tidak ditemukan/);
  assert.throws(() => planExamRevision({ ...request, scope: 'questions', questionIds: ['pg'] }), /cakupan/);
});

test('all generator variants retain valid keys and rubrics, including capped PGK, exact-match and custom binary labels', () => {
  const exam = gradingExam();
  const plan = planExamRevision({ exam, instruction: 'Perbaiki.', scope: 'all' });
  const sections = Object.fromEntries(REVISION_SECTIONS.map((s) => [s, exam[s].map((q) => revise(q))]));
  const result = materializeExamRevision(plan, output(sections));
  assert.equal(result.exam.complexMultipleChoice[0].score, 2); assert.equal(result.exam.complexMultipleChoice[0].multiSelectScoring, 'per_correct_capped');
  assert.deepEqual(result.exam.complexMultipleChoice[1].statementLabels, exam.complexMultipleChoice[1].statementLabels);
  for (const variant of ['standard', 'true_false', 'association', 'cause_effect']) {
    const data = { ...exam.multipleChoice[0], variant };
    const actual = materializeExamRevision(planExamRevision({ exam, instruction: 'Ubah format.', scope: 'section', section: 'multipleChoice' }), output({ multipleChoice: [revise(data)] }));
    assert.equal(actual.exam.multipleChoice[0].variant, variant);
  }
  const pgk = exam.complexMultipleChoice[0]; pgk.multiSelectScoring = 'exact_match'; pgk.score = 7;
  const exact = materializeExamRevision(planExamRevision({ exam, instruction: 'Perbaiki.', scope: 'questions', questionIds: ['multi'] }), output({ complexMultipleChoice: [revise(pgk, { multiSelectScoring: 'per_correct_capped' })] }));
  assert.equal(exact.exam.complexMultipleChoice[0].multiSelectScoring, 'exact_match'); assert.equal(exact.exam.complexMultipleChoice[0].score, 7);
  for (const patch of [{ correctAnswer: ['A', 'B', 'C'] }, { correctAnswer: ['A', 'Z'] }, { correctAnswer: ['A', 'A'] }, { correctAnswer: undefined }, { statements: [{ statement: 's', isCorrect: true }] }]) {
    assert.throws(() => materializeExamRevision(plan, output({ ...sections, complexMultipleChoice: [revise(pgk, patch), keep(exam.complexMultipleChoice[1])] })));
  }
  assert.throws(() => materializeExamRevision(plan, output({ ...sections, multipleChoice: [revise(exam.multipleChoice[0], { correctAnswer: undefined })] })), /Kunci PG/);
  assert.throws(() => materializeExamRevision(plan, output({ ...sections, essay: [revise(exam.essay[0], { scoringRubric: [] })] })), /Rubrik/);
  assert.throws(() => materializeExamRevision(plan, output({ ...sections, complexMultipleChoice: [keep(pgk), revise(exam.complexMultipleChoice[1], { statements: [{ statement: 'x', isCorrect: 'false' }] })] })), /benar atau salah/);
});

test('matching retains numeric-premise/letter mapping and numbering mode; added pairs renumber subsequent items consistently', () => {
  const exam = gradingExam(); exam.multipleChoice = []; exam.complexMultipleChoice = []; exam.matching = [matchingQuestion()]; exam.shortAnswer[0].number = 21; exam.essay[0].number = 22;
  const plan = planExamRevision({ exam, instruction: 'Tambah satu pasangan.', scope: 'section', section: 'matching' });
  const result = materializeExamRevision(plan, output({ matching: [revise(exam.matching[0], { pairs: [...exam.matching[0].pairs, { premise: 'Tambahan', match: 'Peristiwa baru' }] })] }));
  assert.equal(result.exam.matching[0].id, exam.matching[0].id); assert.equal(result.exam.matching[0].numbering, 'per_pair'); assert.equal(result.exam.shortAnswer[0].number, 22);
  assert.match(result.exam.matching[0].instruction, /17–21/);
  const html = renderToStaticMarkup(React.createElement(RevisionQuestionPreview, { section: 'matching', item: result.exam.matching[0] }));
  assert.match(html, /17/); assert.match(html, /→/); assert.match(html, /Gurung Mali/);
  const payload = examRevisionPayload(plan);
  assert.ok(payload.contents.includes('targets')); assert.ok(!payload.contents.includes('essay-test')); assert.match(payload.config.systemInstruction, /jumlah KELOMPOK/);
});

test('copy/replace saves atomically with backup, catches stale sources and quota errors, never overwrites unrelated browser records', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map<string, string>(), source = gradingExam(); let failWrites = false;
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => { if (failWrites) throw new Error('QuotaExceeded'); values.set(key, value); } } });
  try {
    values.set(STORAGE_KEY_EXAMS, JSON.stringify([source])); values.set('student-history', 'DO NOT CHANGE');
    const revised = structuredClone(source); revised.essay[0].question = 'Baru';
    const copy = saveExamRevision(source, revised, 'copy'); assert.notEqual(copy.id, source.id);
    let bank = JSON.parse(values.get(STORAGE_KEY_EXAMS)!); assert.deepEqual(bank.find((e: any) => e.id === source.id), source);
    saveExamRevision(source, revised, 'replace'); bank = JSON.parse(values.get(STORAGE_KEY_EXAMS)!);
    const backup = bank.find((e: any) => e.examSummary.title.includes('Cadangan sebelum'));
    assert.equal(backup.essay[0].question, source.essay[0].question); assert.equal(bank.find((e: any) => e.id === source.id).essay[0].question, 'Baru');
    assert.equal(values.get('student-history'), 'DO NOT CHANGE');
    const before = values.get(STORAGE_KEY_EXAMS); assert.throws(() => saveExamRevision(source, revised, 'replace'), /berubah/); assert.equal(values.get(STORAGE_KEY_EXAMS), before);
    failWrites = true; assert.throws(() => saveExamRevision(revised, source, 'replace'), /QuotaExceeded/); assert.equal(values.get(STORAGE_KEY_EXAMS), before);
    assert.equal(examRevisionFingerprint({ ...source, updatedAt: 'other' }), examRevisionFingerprint(source));
  } finally { if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor); else Reflect.deleteProperty(globalThis, 'localStorage'); }
});

test('revision modal exposes scope selection and review-first workflow without changing original exam', () => {
  const exam = gradingExam(), before = JSON.stringify(exam);
  const html = renderToStaticMarkup(React.createElement(AiReviseExamModal, { exam, onClose() {}, onSave() {} }));
  assert.match(html, /Seluruh naskah/); assert.match(html, /Satu bagian/); assert.match(html, /Soal tertentu/);
  assert.match(html, /Target jumlah/); assert.match(html, /Proses dan tinjau perubahan/); assert.doesNotMatch(html, /Terapkan ke naskah ini/);
  assert.equal(JSON.stringify(exam), before);
});
