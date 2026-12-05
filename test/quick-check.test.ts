import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { gradingExam, extractedFixture } from './helpers/gradingFixture.ts';
import { matchingExam } from './helpers/matchingFixture.ts';
import { buildGradingQuestions, gradeExtractedAnswers } from '../src/utils/grading.ts';
import { needsQuickReview, quickCheckProgress, quickScanQuestions } from '../src/utils/quickCheck.ts';
import { QuickCheckTable } from '../src/components/QuickCheckTable.tsx';

test('Quick Check keeps objective rubric scores and transcriptions but ignores all AI score suggestions', () => {
  const exam = gradingExam(); exam.multipleChoice[0].explanation = 'Dua ditambah dua menghasilkan empat.';
  const questions = buildGradingQuestions(exam), raw = extractedFixture();
  const quick = gradeExtractedAnswers(questions, raw, 2, { deferAiEvaluation: true });
  const full = gradeExtractedAnswers(questions, raw, 2);
  assert.deepEqual(quick.items.slice(0, 5).map((i) => i.score), full.items.slice(0, 5).map((i) => i.score));
  assert.equal(full.items[5].score, 5); assert.equal(quick.items[5].score, null); assert.equal(quick.items[5].suggestedScore, null);
  assert.equal(quick.items[5].answer, raw.answers[5].answer); assert.equal(quick.items[5].originalAnswer, raw.answers[5].answer);
  assert.equal(quick.items[5].reviewed, false); assert.equal(quick.items[5].method, 'unresolved');
  assert.match(quick.items[5].feedback, /Quick Check.*Evaluasi/);
  assert.equal(questions[0].explanation, exam.multipleChoice[0].explanation);
  assert.deepEqual(quickCheckProgress(questions, quick.items), { objectiveEarned: 14, objectivePossible: 14, objectivePending: 0, essayTotal: 1, essayPending: 1, attention: 1 });
});

test('quick scan context keeps format and numbering while excluding keys, explanations, correct pairs and rubrics', () => {
  const exam = matchingExam(); exam.matching[0].explanation = 'Secret source explanation';
  const questions = buildGradingQuestions(exam), context = quickScanQuestions(questions);
  assert.deepEqual(context[0].matchingNumbers, [17, 18, 19, 20]);
  assert.deepEqual(context[0].matchingChoiceLabels, ['a', 'b', 'c', 'd']);
  for (const q of context) for (const key of ['expected', 'accepted', 'rubric', 'pairs', 'choices', 'explanation', 'maxScore']) assert.equal(key in q, false);
  assert.ok(!JSON.stringify(context).includes('Secret source explanation'));
  const binary = quickScanQuestions(buildGradingQuestions(gradingExam()))[2];
  assert.equal(binary.statementCount, 2); assert.equal(binary.statementLabels?.positive, 'S');
});

test('unclear and missing quick answers remain unresolved, and reviewing is distinct from reading confidence', () => {
  const questions = buildGradingQuestions(gradingExam()), raw = extractedFixture();
  raw.answers[0].confidence = 0.5; raw.answers = raw.answers.slice(0, 5);
  const quick = gradeExtractedAnswers(questions, raw, 2, { deferAiEvaluation: true });
  assert.equal(quick.items[0].score, null); assert.equal(quick.items[5].score, null);
  assert.equal(needsQuickReview(quick.items[0]), true);
  assert.equal(needsQuickReview({ ...quick.items[0], reviewed: true, score: 1 }), false);
  assert.equal(quickCheckProgress(questions, quick.items).objectivePending, 1);
});

test('quick table presents numbered matching answers, review controls, pending essays and per-question detail', () => {
  const questions = buildGradingQuestions(gradingExam());
  const graded = gradeExtractedAnswers(questions, extractedFixture(), 2, { deferAiEvaluation: true });
  const markup = renderToStaticMarkup(React.createElement(QuickCheckTable, { questions, allQuestions: questions, items: graded.items, busy: false, selectedId: null, pendingDefinitionIds: new Set<string>(), onAnswer: () => {}, onReviewed: () => {}, onDetail: () => {}, onNextAttention: () => {} }));
  assert.ok(markup.includes('Jawaban cepat nomor 1')); assert.ok(markup.includes('Detail soal 6'));
  assert.ok(markup.includes('Tinjau nomor 1')); assert.ok(markup.includes('Belum dinilai'));
  assert.ok(markup.includes('Poin objektif:')); assert.ok(markup.includes('Uraian:'));
});
