import assert from 'node:assert/strict';
import { test } from 'node:test';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { buildGradingQuestions, scoreObjective } from '../src/utils/grading.ts';
import { applyChoiceDefinition, gradingMultiSelectRubric } from '../src/utils/gradingChoice.ts';
import { cmcMaxScore, multiSelectRubric, prepareGeneratedMultiSelect } from '../src/utils/multiSelectScoring.ts';
import { applyAnswerKeyJsonToExam, buildAnswerKeyJsonPayload } from '../src/utils/answerKeyImporter.ts';
import { normalizeSingleExam } from '../src/utils/examImporter.ts';
import { examPackageToNaskahUjianData } from '../src/utils/exportWord.ts';
import { generateAnswerKeyDocx, generateRubrikDocx } from '../src/renderer/supportingDocs.ts';
import { ScoringRubricView } from '../src/components/ScoringRubricView.tsx';
import { AnswerKeyView } from '../src/components/AnswerKeyView.tsx';
import { Packer } from 'docx';
import { unzipSync, strFromU8 } from 'fflate';
import { gradingExam } from './helpers/gradingFixture.ts';

test('two-key rubric gives one point per correct choice, zero for over-selection, and never accepts an all-correct key', () => {
  const q = buildGradingQuestions(gradingExam())[1];
  assert.equal(q.multiSelectScoring, 'per_correct_capped');
  assert.equal(q.maxScore, 2);
  for (const [answer, expected] of [['A,C', 2], ['A', 1], ['C', 1], ['A,B', 1], ['B,C', 1], ['B', 0], ['A,B,C', 0]] as const) assert.equal(scoreObjective(q, answer).score, expected, answer);
  assert.equal(scoreObjective(q, '', true).score, 0);
  assert.equal(scoreObjective(q, '').score, null);
  assert.equal(scoreObjective(q, 'A,A').score, null);
  assert.equal(scoreObjective({ ...q, expected: 'A,B,C' }, 'A,B,C').score, null);
  assert.match(gradingMultiSelectRubric(q), /Lebih dari 2 pilihan: skor 0/);
  const exam = gradingExam();
  exam.complexMultipleChoice[0].options!.push({ key: 'D', text: '5' }, { key: 'E', text: '6' });
  exam.complexMultipleChoice[0].correctAnswer = ['A', 'C', 'D'];
  const three = buildGradingQuestions(exam)[1];
  assert.equal(three.maxScore, 3);
  assert.equal(scoreObjective(three, 'A,C').score, 2);
  assert.equal(scoreObjective(three, 'A,C,D').score, 3);
  assert.equal(scoreObjective(three, 'A,B,C,D').score, 0);
});

test('per-question, preflight overrides and old grading snapshots keep explicit scoring semantics', () => {
  const exam = gradingExam();
  exam.complexMultipleChoice[0].multiSelectScoring = 'exact_match';
  const exact = buildGradingQuestions(exam)[1];
  assert.equal(exact.maxScore, 3);
  assert.equal(scoreObjective(exact, 'A').score, 0);
  assert.equal(scoreObjective(exact, 'A,C').score, 3);
  const partial = buildGradingQuestions(exam, 'per_correct_capped')[1];
  assert.equal(partial.maxScore, 2);
  assert.equal(scoreObjective(partial, 'A,B').score, 1);
  assert.equal(exam.complexMultipleChoice[0].multiSelectScoring, 'exact_match');
  const old = { ...exact, multiSelectScoring: undefined };
  assert.equal(scoreObjective(old, 'A').score, 0);
  const repaired = applyChoiceDefinition(old, { questionId: old.id, format: 'pgk_multi_select', expected: 'A,C', multiSelectScoring: 'per_correct_capped' });
  assert.equal(repaired.maxScore, 2);
  assert.equal(scoreObjective(repaired, 'A,B').score, 1);
  assert.throws(() => applyChoiceDefinition(old, { questionId: old.id, format: 'pgk_multi_select', expected: 'A,B,C' }), /pengecoh/);
});

test('generator attaches a deterministic rubric and refuses all-correct, duplicate and invented keys', () => {
  const source = gradingExam().complexMultipleChoice[0];
  const generated = prepareGeneratedMultiSelect(source);
  assert.equal(generated.score, 2);
  assert.equal(generated.multiSelectScoring, 'per_correct_capped');
  assert.equal(source.score, 3);
  assert.throws(() => prepareGeneratedMultiSelect({ ...source, correctAnswer: ['A', 'B', 'C'] }), /pengecoh/);
  assert.throws(() => prepareGeneratedMultiSelect({ ...source, correctAnswer: ['A', 'A'] }), /duplikat/);
  assert.throws(() => prepareGeneratedMultiSelect({ ...source, correctAnswer: ['A', 'Z'] }), /tersedia/);
  assert.throws(() => prepareGeneratedMultiSelect({ ...source, correctAnswer: [] }), /minimal 2/);
  assert.throws(() => buildGradingQuestions({ ...gradingExam(), complexMultipleChoice: [{ ...source, correctAnswer: ['A', 'B', 'C'] }] }), /pengecoh/);
});

test('key JSON, whole-exam and structured-document round trips preserve the rubric used by grading', () => {
  const exam = gradingExam();
  exam.complexMultipleChoice[0] = prepareGeneratedMultiSelect(exam.complexMultipleChoice[0]);
  const payload = buildAnswerKeyJsonPayload(exam);
  const key = payload.kunciPilihanGandaKompleks![0];
  assert.equal(key.multiSelectScoring, 'per_correct_capped'); assert.equal(key.score, 2); assert.equal(key.batasPilihan, 2);
  assert.match(key.rubrik!, /pilihan benar bernilai 1 poin/);
  const target = gradingExam(); target.complexMultipleChoice[0].multiSelectScoring = 'exact_match';
  const imported = applyAnswerKeyJsonToExam(target, JSON.stringify(payload));
  assert.equal(imported.success, true);
  assert.equal(imported.updatedExam!.complexMultipleChoice[0].multiSelectScoring, 'per_correct_capped');
  const normalized = normalizeSingleExam(JSON.parse(JSON.stringify(exam)));
  assert.ok(normalized);
  assert.equal(normalized.complexMultipleChoice[0].multiSelectScoring, 'per_correct_capped');
  assert.equal(scoreObjective(buildGradingQuestions(normalized)[1], 'A,B').score, 1);
  const structured = examPackageToNaskahUjianData(exam);
  const structuredItem = structured.bagianSoal.find((section) => section.tipe === 'pg_kompleks')!.soal[0] as any;
  assert.equal(structuredItem.multiSelectScoring, 'per_correct_capped'); assert.equal(structuredItem.score, 2);
  const reimported = normalizeSingleExam(structured);
  assert.ok(reimported);
  assert.equal(reimported.complexMultipleChoice[0].multiSelectScoring, 'per_correct_capped');
  assert.equal(scoreObjective(buildGradingQuestions(reimported).find((q) => q.type === 'complexMultipleChoice')!, 'A,B').score, 1);
});

test('answer keys, printed rubric and Word exports describe the same limit and maximum', async () => {
  const exam = gradingExam();
  const keyHtml = renderToStaticMarkup(React.createElement(AnswerKeyView, { exam }));
  const rubricHtml = renderToStaticMarkup(React.createElement(ScoringRubricView, { exam }));
  assert.match(keyHtml, /Lebih dari 2 pilihan: skor 0/);
  assert.match(rubricHtml, /Skor maksimum 2/);
  for (const doc of [generateAnswerKeyDocx(exam), generateRubrikDocx(exam)]) {
    const zip = unzipSync(new Uint8Array(await Packer.toBuffer(await doc)));
    const text = strFromU8(zip['word/document.xml']);
    assert.match(text, /Lebih dari 2 pilihan: skor 0/);
    assert.match(text, /Skor maksimum 2/);
  }
  assert.equal(cmcMaxScore(exam.complexMultipleChoice[0]), 2);
  assert.match(multiSelectRubric(exam.complexMultipleChoice[0]), /pilihan salah 0 poin/);
});
