import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHOICE_FORMATS, GENERATOR_FORMAT_OPTIONS } from '../src/utils/choiceFormats.ts';
import { applyChoiceDefinition, choiceDefinitionKey, convertChoiceAnswer, getChoiceFormat } from '../src/utils/gradingChoice.ts';
import { buildGradingQuestions, calculateGradingTotals, getGradingWeights, gradeExtractedAnswers, scoreObjective } from '../src/utils/grading.ts';
import type { GradingQuestion } from '../src/types/grading.ts';
import { STATEMENT_LABEL_PRESETS } from '../src/utils/questionHelpers.ts';
import { gradingExam } from './helpers/gradingFixture.ts';

const legacyQuestion = (): GradingQuestion => ({ id: 'multipleChoice:legacy', type: 'multipleChoice', number: 1, text: 'Pilih jawaban.', expected: 'C', accepted: [], maxScore: 2,
  options: ['A', 'B', 'C', 'D'].map((key) => ({ key, text: `Opsi ${key}` })) });

test('screenshot regression: old single-choice cards accept B,C and can be repaired to PG complex', () => {
  const old = legacyQuestion();
  assert.equal(scoreObjective(old, 'B, C').score, 0); // Accepted as marked, not rejected or silently cleared.
  const updated = applyChoiceDefinition(old, { questionId: old.id, format: 'pgk_multi_select', expected: 'B,C' });
  assert.equal(updated.type, 'complexMultipleChoice');
  assert.equal(updated.id, old.id);
  assert.equal(updated.expected, 'B, C');
  assert.equal(convertChoiceAnswer(old, updated, 'B, C'), 'B, C');
  assert.equal(scoreObjective(updated, 'B,C').score, 2);
  assert.equal(scoreObjective(updated, 'B').score, 1);
  assert.equal(scoreObjective(updated, 'A,B,C').score, 0);
  assert.equal(old.expected, 'C'); // Source snapshot was not mutated.
});

test('every choice format offered by the generator is recognized during grading', () => {
  const generatorChoices = GENERATOR_FORMAT_OPTIONS.filter((format) => ['multipleChoice', 'complexMultipleChoice'].includes(format.type));
  assert.equal(generatorChoices.length, 9);
  for (const format of generatorChoices) {
    const exam = gradingExam(); exam.multipleChoice = []; exam.complexMultipleChoice = [];
    if (format.type === 'multipleChoice') exam.multipleChoice = [{ id: format.id, number: 1, question: format.label,
      variant: format.subVariant as any, options: ['A', 'B', ...(format.id === 'pg_true_false' ? [] : ['C', 'D', 'E'])].map((key) => ({ key, text: `Opsi ${key}` })), correctAnswer: 'A' }];
    else if (format.id === 'pgk_multi_select') exam.complexMultipleChoice = [{ id: format.id, number: 1, question: format.label, variant: 'multi_select', options: ['A', 'B', 'C', 'D', 'E'].map((key) => ({ key, text: key })), correctAnswer: ['A', 'E'] }];
    else exam.complexMultipleChoice = [{ id: format.id, number: 1, question: format.label, variant: format.subVariant as any,
      statementLabels: STATEMENT_LABEL_PRESETS[format.id.replace('pgk_', '')], statements: [{ statement: 'Pernyataan pertama', isCorrect: true }, { statement: 'Pernyataan kedua', isCorrect: false }] }];
    const question = buildGradingQuestions(exam)[0];
    assert.equal(getChoiceFormat(question), format.id, format.label);
    assert.equal(scoreObjective(question, question.expected).score, question.maxScore, format.label);
  }
});

test('facts/opinions and custom binary labels work alongside all generator formats', () => {
  for (const format of CHOICE_FORMATS.filter((entry) => entry.input === 'statements')) {
    const before = legacyQuestion();
    const after = applyChoiceDefinition(before, { questionId: before.id, format: format.id, labels: { positive: 'OK', negative: 'NO', positiveLabel: 'Sesuai', negativeLabel: 'Tidak sesuai' } });
    assert.equal(after.statements?.length, 4);
    assert.equal(scoreObjective(after, after.expected).score, 2);
    const converted = convertChoiceAnswer(before, after, 'C');
    assert.equal(converted, after.expected);
    const reverted = applyChoiceDefinition(after, { questionId: before.id, format: 'pgk_multi_select' });
    assert.equal(reverted.expected, 'C');
    assert.equal(convertChoiceAnswer(after, reverted, converted), 'C');
  }
});

test('legacy multi-key data is inferred without relying on the student answer', () => {
  const question = { ...legacyQuestion(), expected: 'B, C' };
  assert.equal(getChoiceFormat(question), 'pgk_multi_select');
  assert.equal(scoreObjective(question, 'C,B').score, 2);
  assert.equal(getChoiceFormat(legacyQuestion()), 'pg_standard');
  const exam = gradingExam(); exam.multipleChoice[0].correctAnswer = ['A', 'B'] as unknown as string;
  exam.multipleChoice[0].options.push({ key: 'C', text: 'Pengecoh' });
  const inferred = buildGradingQuestions(exam)[0];
  assert.equal(inferred.type, 'complexMultipleChoice');
  assert.equal(inferred.gradingWeightType, 'multipleChoice');
  assert.equal(inferred.expected, 'A, B');
});

test('format repairs preserve the original weighting group and reject invalid keys', () => {
  const exam = gradingExam();
  exam.multipleChoice[0].options.push({ key: 'C', text: 'Pengecoh' });
  const before = buildGradingQuestions(exam);
  const after = before.map((q, i) => i ? q : applyChoiceDefinition(q, { questionId: q.id, format: 'pgk_multi_select', expected: 'A,B' }));
  const graded = gradeExtractedAnswers(after, { answers: after.map((q) => ({ questionId: q.id, answer: q.expected, confidence: 1, status: 'answered', pageNumbers: [1], suggestedScore: q.maxScore })) }, 1);
  const totals = calculateGradingTotals(after, graded.items, getGradingWeights(exam));
  assert.equal(totals.sections.find((section) => section.type === 'multipleChoice')!.possible, 2);
  assert.equal(totals.provisionalGrade, 100);
  assert.notEqual(choiceDefinitionKey(before[0]), choiceDefinitionKey(after[0]));
  assert.throws(() => applyChoiceDefinition(before[0], { questionId: before[0].id, format: 'pgk_multi_select', expected: 'Z' }), /opsi/);
  assert.throws(() => applyChoiceDefinition(before[0], { questionId: before[0].id, format: 'pgk_multi_select', expected: 'A,A' }), /duplikat/);
  assert.throws(() => applyChoiceDefinition(before[0], { questionId: before[0].id, format: 'pg_standard', expected: 'A,B' }), /satu kunci/);
});

test('single true/false accepts labels and letters without confusing option B with Benar', () => {
  const question: GradingQuestion = { ...legacyQuestion(), choiceFormat: 'pg_true_false', variant: 'true_false', expected: 'A', options: [{ key: 'A', text: 'True (Benar)' }, { key: 'B', text: 'False (Salah)' }] };
  assert.equal(scoreObjective(question, 'True').score, 2);
  assert.equal(scoreObjective(question, 'Benar').score, 2);
  assert.equal(scoreObjective(question, 'False').score, 0);
  assert.equal(scoreObjective(question, 'B').score, 0);
  assert.equal(scoreObjective(question, 'A,B').score, 0);
});
