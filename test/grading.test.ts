import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildGradingQuestions, calculateGradingTotals, getGradingWeights, gradeExtractedAnswers, gradingCsvCell, scoreObjective } from '../src/utils/grading.ts';
import { gatewayUserContent } from '../src/server/aiVision.ts';
import { normalizeGradingAnswer, normalizeGradingAnswerForEditing } from '../src/utils/gradingAnswers.ts';
import { visionModelError } from '../src/utils/visionModel.ts';
import { extractedFixture, gradingExam } from './helpers/gradingFixture.ts';

test('all question formats have stable IDs, key snapshots and configured maximum points', () => {
  const questions = buildGradingQuestions(gradingExam());
  assert.equal(questions.length, 6);
  assert.equal(questions[2].expected, 'S, TS');
  assert.equal(questions[3].expected, 'A=I; B=II');
  assert.deepEqual(questions[3].choices, ['2', '4', '8']);
  assert.deepEqual(questions.map((q) => q.maxScore), [2, 2, 4, 4, 2, 6]);
  const exam = gradingExam(); exam.multipleChoice.push(exam.multipleChoice[0]);
  assert.throws(() => buildGradingQuestions(exam), /duplikat/);
});

test('objective scoring rejects ambiguous answers and uses explicit partial-credit rules', () => {
  const [pg, multi, binary, matching, short] = buildGradingQuestions(gradingExam());
  assert.equal(scoreObjective(pg, 'A').score, 2);
  assert.equal(scoreObjective(pg, 'B').score, 0);
  assert.equal(scoreObjective(pg, 'A,B').score, 0); // Multiple marks are recorded, even for a single-key format.
  assert.equal(scoreObjective(multi, 'C,A').score, 2);
  assert.equal(scoreObjective(multi, 'A,B,C').score, 0);
  assert.equal(scoreObjective(multi, 'A,A,C').score, null);
  assert.equal(scoreObjective(binary, 'S,S').score, 2);
  assert.equal(scoreObjective(binary, 'S').score, null);
  assert.equal(scoreObjective(matching, 'A=1; B=II').score, 4);
  assert.equal(scoreObjective(matching, 'A=III; B=II').score, 2);
  assert.equal(scoreObjective(matching, 'B=II').score, 2);
  assert.equal(scoreObjective(matching, 'A=I; A=II').score, null);
  assert.equal(scoreObjective(short, '  NEGATIF   DUA ').score, 2);
  assert.equal(scoreObjective(short, '2').score, null); // Preserve the minus sign.
  const math = { ...short, expected: 'x²', accepted: ['x²'] };
  assert.equal(scoreObjective(math, 'x2').score, null);
  assert.equal(scoreObjective({ ...math, expected: 'x', accepted: ['x'] }, 'X').score, null);
});

test('editing essay answers preserves typed whitespace while objective answers stay normalized', () => {
  const questions = buildGradingQuestions(gradingExam());
  const essay = questions.find((question) => question.type === 'essay')!;
  assert.equal(normalizeGradingAnswerForEditing(essay, 'Jawaban siswa '), 'Jawaban siswa ');
  assert.equal(normalizeGradingAnswerForEditing(questions[1], ' a dan c '), 'A, C');
});

test('AI may suggest essay points but cannot supply objective scores or finalize reviews', () => {
  const questions = buildGradingQuestions(gradingExam());
  const graded = gradeExtractedAnswers(questions, extractedFixture(), 2);
  assert.deepEqual(graded.items.map((item) => item.score), [2, 2, 4, 4, 2, 5]);
  assert.ok(graded.items.every((item) => !item.reviewed));
  assert.ok(graded.items[5].needsReview);
  assert.equal(graded.items[0].suggestedScore, null);
  const totals = calculateGradingTotals(questions, graded.items, getGradingWeights(gradingExam()));
  assert.equal(totals.earned, 19);
  assert.equal(totals.possible, 20);
  assert.equal(totals.provisionalGrade, 96.67);
  assert.equal(totals.unreviewed, 6);
});

test('unreadable, missing, duplicate and invalid page evidence never becomes automatic zero', () => {
  const questions = buildGradingQuestions(gradingExam());
  for (const mutation of ['missing', 'duplicate', 'low', 'unreadable', 'badPage', 'conflictingBlank']) {
    const raw = extractedFixture();
    if (mutation === 'missing') raw.answers.shift();
    else if (mutation === 'duplicate') raw.answers.push(raw.answers[0]);
    else if (mutation === 'low') raw.answers[0].confidence = 0.2;
    else if (mutation === 'unreadable') raw.answers[0].status = 'unreadable';
    else if (mutation === 'badPage') raw.answers[0].pageNumbers = [1, 999];
    else raw.answers[0].status = 'blank';
    const item = gradeExtractedAnswers(questions, raw, 2).items[0];
    assert.equal(item.score, null, mutation);
    assert.ok(item.needsReview, mutation);
  }
  const blank = extractedFixture(); blank.answers[0].status = 'blank'; blank.answers[0].answer = '';
  assert.equal(gradeExtractedAnswers(questions, blank, 2).items[0].score, 0);
});

test('missing keys and out-of-range AI marks require teacher input; rubric-only essays work', () => {
  const questions = buildGradingQuestions(gradingExam());
  questions[0].expected = '';
  const raw = extractedFixture(); raw.answers[5].suggestedScore = 500;
  assert.equal(gradeExtractedAnswers(questions, raw, 2).items[0].score, null);
  assert.equal(gradeExtractedAnswers(questions, raw, 2).items[5].score, null);
  questions[5].expected = ''; raw.answers[5].suggestedScore = 4;
  assert.equal(gradeExtractedAnswers(questions, raw, 2).items[5].score, 4);
  assert.throws(() => gradeExtractedAnswers(questions, { studentName: 'No answers' }, 2), /valid/);
});

test('weights normalize only active sections and zero weights use raw points', () => {
  const exam = gradingExam(); const questions = buildGradingQuestions(exam).filter((q) => q.type === 'multipleChoice');
  const items = gradeExtractedAnswers(questions, { answers: [extractedFixture().answers[0]] }, 1).items;
  assert.equal(calculateGradingTotals(questions, items, getGradingWeights(exam)).provisionalGrade, 100);
  const zero = Object.fromEntries(Object.keys(getGradingWeights(exam)).map((key) => [key, 0])) as ReturnType<typeof getGradingWeights>;
  assert.equal(calculateGradingTotals(questions, items, zero).provisionalGrade, 100);
});

test('chat gateway receives actual image parts while text-only calls remain unchanged', () => {
  const content = gatewayUserContent([{ role: 'user', parts: [{ text: 'Read this scan.' }, { inlineData: { mimeType: 'image/jpeg', data: 'YWJj' } }] }], 'fallback');
  assert.deepEqual(content, [{ type: 'text', text: 'Read this scan.' }, { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,YWJj', detail: 'high' } }]);
  assert.equal(gatewayUserContent('Plain text', 'Plain text'), 'Plain text');
});

test('multiple-student detections block automatic scores and zero-point questions stay unweighted', () => {
  const exam = gradingExam();
  const raw = { ...extractedFixture(), multipleStudents: true };
  const mixed = gradeExtractedAnswers(buildGradingQuestions(exam), raw, 2);
  assert.ok(mixed.items.every((item) => item.score === null && item.needsReview));
  assert.ok(mixed.warnings.some((message) => message.includes('lebih dari satu siswa')));
  exam.essay[0].score = 0;
  assert.equal(buildGradingQuestions(exam).find((q) => q.type === 'essay')!.maxScore, 0);
});

test('CSV escapes quotes and neutralizes spreadsheet formulas from OCR or names', () => {
  assert.equal(gradingCsvCell('=SUM(1,2)'), '"\'=SUM(1,2)"');
  assert.equal(gradingCsvCell('\t+1'), '"\'\t+1"');
  assert.equal(gradingCsvCell('Siswa "A"'), '"Siswa ""A"""');
});

test('OCR arrays and number/section references populate cards without requiring exact IDs', () => {
  const questions = buildGradingQuestions(gradingExam());
  const result = gradeExtractedAnswers(questions, { answers: [
    { number: 2, type: 'PG Kompleks', answer: ['C', 'A'], status: 'answered', confidence: 0.96, pageNumbers: [1] },
    { questionId: 'binary', answer: [true, false], status: 'answered', confidence: 0.95, pageNumbers: [1] },
    { questionNumber: 6, questionType: 'uraian', answer: 'Faktor 1 dan 2.', status: 'unreadable', confidence: 0.4, pageNumbers: [2] },
  ] }, 2);
  assert.equal(result.items[1].answer, 'C, A');
  assert.equal(result.items[1].score, 2);
  assert.equal(result.items[1].needsReview, true);
  assert.equal(result.items[2].answer, 'S, TS');
  assert.equal(result.items[2].score, 4);
  assert.equal(result.items[5].answer, 'Faktor 1 dan 2.');
  assert.equal(result.items[5].score, null);
});

test('PG complex accepts one or many choices in typed and structured answer formats', () => {
  const multi = buildGradingQuestions(gradingExam())[1];
  for (const value of ['A,C', 'a dan c', 'AC', 'A / C', 'A + C', '["A","C"]']) assert.equal(scoreObjective(multi, value).score, 2, value);
  assert.equal(scoreObjective(multi, 'A').score, 1); // Each correct choice earns one point within the selection limit.
  assert.equal(scoreObjective(multi, 'A,B,C').score, 0); // Never restrict extra wrong choices out of the record.
  assert.equal(normalizeGradingAnswer(multi, [{ key: 'A', selected: true }, { key: 'B', selected: false }, { key: 'C', selected: true }]), 'A, C');
});

test('ambiguous numbers or mismatched scan context cannot earn automatic points', () => {
  const questions = buildGradingQuestions(gradingExam());
  const mismatched = gradeExtractedAnswers(questions, { answers: [{ number: 1, type: 'PG Kompleks', answer: ['A', 'B'], confidence: 1, status: 'answered', pageNumbers: [1] }] }, 1);
  assert.equal(mismatched.items[0].answer, 'A, B');
  assert.equal(mismatched.items[0].score, null);
  assert.match(mismatched.items[0].feedback, /berbeda dari naskah/);
  questions[1].number = 1;
  const ambiguous = gradeExtractedAnswers(questions, { answers: [{ number: 1, answer: 'A', confidence: 1, status: 'answered', pageNumbers: [1] }] }, 1);
  assert.equal(ambiguous.items[0].answer, '');
  assert.equal(ambiguous.items[1].answer, '');
  assert.ok(ambiguous.warnings.some((warning) => warning.includes('dipasangkan')));
});

test('known text-only GPT-OSS aliases are rejected for image reading', () => {
  for (const model of ['openai-gpt-oss-120b', 'openai/gpt-oss-120b', 'gpt-oss-20b']) assert.match(visionModelError(model)!, /hanya memproses teks/);
  assert.equal(visionModelError('google/gemini-2.5-flash-lite'), null);
  assert.equal(visionModelError('provider/custom-model'), null); // Do not guess capabilities for opaque aliases.
});
