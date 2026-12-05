import assert from 'node:assert/strict';
import { test } from 'node:test';
import { evaluateSelectedAnswers } from '../src/server/gradingEvaluation.ts';
import { buildGradingQuestions, gradeExtractedAnswers } from '../src/utils/grading.ts';
import { gradingExam } from './helpers/gradingFixture.ts';

const fixture = () => {
  const questions = buildGradingQuestions(gradingExam());
  const items = gradeExtractedAnswers(questions, { answers: [] }, 1).items;
  return { questions, items };
};
const signal = () => new AbortController().signal;

test('evaluation uses corrected essay text and rubric without replacing OCR, evidence, notes or other questions', async () => {
  const { questions, items } = fixture();
  items[5] = { ...items[5], answer: 'Memiliki dua faktor, yaitu satu dan dirinya sendiri.', originalAnswer: 'Bacaan awal yang kurang jelas', score: 5, method: 'teacher', note: 'Catatan guru', reviewed: true };
  const before = structuredClone(items);
  const evaluated = await evaluateSelectedAnswers([questions[5]], items, async (targets) => {
    assert.equal(targets.length, 1); assert.equal(targets[0].answer, items[5].answer);
    assert.deepEqual(targets[0].question.rubric, questions[5].rubric);
    return { answers: [{ questionId: questions[5].id, suggestedScore: 6, feedback: 'Kedua kriteria terpenuhi.' }] };
  }, signal());
  assert.deepEqual(items, before);
  assert.deepEqual(evaluated.slice(0, 5), before.slice(0, 5));
  assert.equal(evaluated[5].answer, before[5].answer); assert.equal(evaluated[5].originalAnswer, before[5].originalAnswer);
  assert.deepEqual(evaluated[5].pageNumbers, before[5].pageNumbers); assert.equal(evaluated[5].confidence, 0);
  assert.equal(evaluated[5].note, before[5].note); assert.equal(evaluated[5].score, 6); assert.equal(evaluated[5].suggestedScore, 6);
  assert.equal(evaluated[5].reviewed, false); assert.equal(evaluated[5].method, 'ai'); assert.equal(evaluated[5].answerEditedByTeacher, true);
});

test('objective evaluation uses the stored PGK rule and never calls AI or changes other types', async () => {
  const { questions, items } = fixture(); items[1].answer = 'A, B';
  const evaluated = await evaluateSelectedAnswers([questions[1]], items, async () => { throw new Error('Must not call AI'); }, signal());
  assert.equal(evaluated[1].score, 1); assert.equal(evaluated[1].method, 'key');
  assert.equal(evaluated[1].suggestedScore, null);
  for (const index of [0, 2, 3, 4, 5]) assert.deepEqual(evaluated[index], items[index]);
});

test('unreadable/empty and missing keys stay unresolved; explicitly blank answers may earn zero', async () => {
  const { questions, items } = fixture();
  const noAi = async () => { throw new Error('Must not call AI'); };
  let evaluated = await evaluateSelectedAnswers([questions[5]], items, noAi, signal()); assert.equal(evaluated[5].score, null);
  items[5].confirmedBlank = true;
  evaluated = await evaluateSelectedAnswers([questions[5]], items, noAi, signal()); assert.equal(evaluated[5].score, 0);
  questions[5].rubric = []; questions[5].expected = ''; items[5].answer = 'Ada jawaban'; items[5].confirmedBlank = false;
  evaluated = await evaluateSelectedAnswers([questions[5]], items, noAi, signal()); assert.equal(evaluated[5].score, null);
});

test('malformed, missing, duplicate and out-of-range AI evaluations fail without mutating items', async () => {
  const { questions, items } = fixture(); items[5].answer = 'Dua faktor';
  const before = structuredClone(items), valid = { questionId: questions[5].id, suggestedScore: 3, feedback: 'Sebagian kriteria terpenuhi' };
  for (const raw of [null, {}, { answers: [] }, { answers: [valid, valid] }, { answers: [{ ...valid, questionId: 'other' }] }, { answers: [{ ...valid, suggestedScore: 999 }] }, { answers: [{ ...valid, feedback: '' }] }]) {
    await assert.rejects(evaluateSelectedAnswers([questions[5]], items, async () => raw, signal()));
    assert.deepEqual(items, before);
  }
});

test('alternate short answers are evaluated with text only, and an aborted request never starts AI', async () => {
  const { questions, items } = fixture(); items[4].answer = 'dua di bawah nol';
  const evaluated = await evaluateSelectedAnswers([questions[4]], items, async () => ({ answers: [{ questionId: questions[4].id, suggestedScore: 2, feedback: 'Setara dengan negatif dua.' }] }), signal());
  assert.equal(evaluated[4].score, 2);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(evaluateSelectedAnswers([questions[4]], items, async () => { throw new Error('Must not call AI'); }, controller.signal), { name: 'AbortError' });
});
