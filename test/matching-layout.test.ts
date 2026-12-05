import assert from 'node:assert/strict';
import { test } from 'node:test';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Packer } from 'docx';
import { unzipSync, strFromU8 } from 'fflate';
import { matchingExam, matchingQuestion } from './helpers/matchingFixture.ts';
import { gradingExam } from './helpers/gradingFixture.ts';
import { buildMatchingLayout, getMatchingNumberRangeLabel, getMatchingSlotCount, getExamQuestionSlotCount, getNextExamQuestionNumber, renumberExamQuestions } from '../src/utils/matchingLayout.ts';
import { normalizeSingleExam } from '../src/utils/examImporter.ts';
import { examPackageToNaskahUjianData } from '../src/utils/exportWord.ts';
import { buildGradingQuestions, gradeExtractedAnswers, scoreObjective } from '../src/utils/grading.ts';
import { normalizeGradingAnswer } from '../src/utils/gradingAnswers.ts';
import { generateDocxDocument } from '../src/renderer/docx.ts';
import { generateAnswerKeyDocx, generateLjsDocx } from '../src/renderer/supportingDocs.ts';
import { ExamDocumentView } from '../src/components/ExamDocumentView.tsx';
import { AnswerKeyView } from '../src/components/AnswerKeyView.tsx';
import { StudentAnswerSheetView } from '../src/components/StudentAnswerSheetView.tsx';
import { GradingAnswerInput } from '../src/components/GradingAnswerInput.tsx';
import { formatMatchingAnswer, matchingGradingPresentation } from '../src/utils/gradingMatching.ts';

test('matching layout preserves 17–20, explicit a–d labels and a stable shuffled answer mapping', () => {
  const q = matchingQuestion(), layout = buildMatchingLayout(q);
  assert.equal(layout.rangeLabel, '17–20'); assert.deepEqual(layout.pairAnswers.map((p) => p.number), [17, 18, 19, 20]);
  assert.deepEqual(layout.choices.map((choice) => choice.letter), ['a', 'b', 'c', 'd']);
  assert.notDeepEqual(layout.choices.map((choice) => choice.pairIndex), [0, 1, 2, 3]);
  assert.deepEqual(buildMatchingLayout(structuredClone(q)), layout);
  for (const pair of layout.pairAnswers) assert.equal(layout.choices.find((choice) => choice.letter === pair.letter)!.text, pair.match);
  assert.deepEqual(buildMatchingLayout({ ...q, number: 30 }).choices, layout.choices);
  const withDistractor = buildMatchingLayout({ ...q, distractors: ['This event is not part of the story.'] });
  assert.equal(withDistractor.choices.length, 5); assert.equal(withDistractor.choices.filter((choice) => choice.isDistractor).length, 1);
});

test('renumbering consumes every numbered premise and updates a matching instruction range', () => {
  const exam = matchingExam();
  assert.equal(getMatchingSlotCount(exam.matching[0]), 4); assert.equal(getExamQuestionSlotCount(exam), 5); assert.equal(getNextExamQuestionNumber(exam), 22);
  exam.matching[0].pairs.push({ premise: 'Theme', match: 'Working together makes progress possible.' });
  const updated = renumberExamQuestions(exam);
  assert.equal(getMatchingNumberRangeLabel(updated.matching[0]), '17–21'); assert.equal(updated.shortAnswer[0].number, 22);
  assert.match(updated.matching[0].instruction, /^Questions 17–21/);
  const shifted = renumberExamQuestions(updated, 1);
  assert.equal(shifted.shortAnswer[0].number, 6); assert.match(shifted.matching[0].instruction, /^Questions 1–5/);
});

test('import recognizes external matching ranges and keeps colliding legacy group numbering', () => {
  const external = matchingExam(); delete external.matching[0].numbering;
  const imported = normalizeSingleExam(external)!;
  assert.equal(imported.matching[0].numbering, 'per_pair'); assert.equal(getMatchingNumberRangeLabel(imported.matching[0]), '17–20');
  const legacy = normalizeSingleExam(gradingExam())!;
  assert.equal(legacy.matching[0].numbering, 'group');
  assert.equal(getMatchingSlotCount(legacy.matching[0]), 1);
  assert.deepEqual(buildMatchingLayout(legacy.matching[0]).choices.map((choice) => choice.letter), ['I', 'II', 'III']);
});

test('student preview, key and answer sheet all show the same explicit premise numbers and labels', () => {
  const exam = matchingExam();
  const preview = renderToStaticMarkup(React.createElement(ExamDocumentView, { exam, onUpdateExam() {}, onOpenSingleQuestionModal() {}, onShuffleExam() {} }));
  const key = renderToStaticMarkup(React.createElement(AnswerKeyView, { exam }));
  const sheet = renderToStaticMarkup(React.createElement(StudentAnswerSheetView, { exam }));
  assert.match(preview, /Soal Nomor 17–20/); assert.doesNotMatch(preview, /list-lower-alpha|list-upper-roman/);
  assert.match(preview, /grid-cols-\[42%_58%\]/);
  for (const pair of buildMatchingLayout(exam.matching[0]).pairAnswers) {
    assert.ok(preview.includes(`${pair.number}.`)); assert.ok(key.includes(`${pair.number}.`)); assert.ok(sheet.includes(String(pair.number)));
    assert.ok(preview.includes(`${pair.letter}.`)); assert.ok(key.includes(`${pair.letter}.`));
  }
});

test('structured JSON and Word retain the displayed answer order and actual semantic pairs', async () => {
  const exam = matchingExam(), layout = buildMatchingLayout(exam.matching[0]);
  const data = examPackageToNaskahUjianData(exam);
  const matching = data.bagianSoal.find((section) => section.tipe === 'menjodohkan')!.soal[0] as any;
  assert.deepEqual(matching.pilihan, layout.choices.map((choice) => choice.text));
  assert.deepEqual(matching.pairs, exam.matching[0].pairs);
  const imported = normalizeSingleExam(JSON.parse(JSON.stringify(data)))!;
  assert.deepEqual(buildMatchingLayout(imported.matching[0]).choices, layout.choices);
  const docs = [await generateDocxDocument(data), await generateAnswerKeyDocx(exam), await generateLjsDocx(exam)];
  for (const doc of docs) {
    const archive = unzipSync(new Uint8Array(await Packer.toBuffer(doc)));
    const xml = strFromU8(archive['word/document.xml']);
    assert.match(xml, /17–20/);
    for (const number of [17, 18, 19, 20]) assert.ok(xml.includes(String(number)));
  }
  const archive = unzipSync(new Uint8Array(await Packer.toBuffer(docs[0]))), xml = strFromU8(archive['word/document.xml']);
  const positions = layout.choices.map((choice) => xml.indexOf(choice.text.replace(/&/g, '&amp;')));
  assert.ok(positions.every((position) => position >= 0)); assert.deepEqual([...positions].sort((a, b) => a - b), positions);
});

test('grading accepts displayed numeric-premise / letter-choice answers using the shuffled key', () => {
  const exam = matchingExam(), source = exam.matching[0], layout = buildMatchingLayout(source), question = buildGradingQuestions(exam)[0];
  const answers = Object.fromEntries(layout.pairAnswers.map((pair) => [pair.number, pair.letter]));
  assert.equal(scoreObjective(question, normalizeGradingAnswer(question, answers)).score, 4);
  assert.equal(scoreObjective(question, question.expected).score, 4);
  assert.equal(scoreObjective(question, `${layout.pairAnswers[0].number}=${layout.pairAnswers[0].letter}`).score, 1);
  assert.deepEqual(question.choices, layout.choices.map((choice) => choice.text));
  assert.equal(exam.matching[0].pairs[0].match, source.pairs[0].match);
});

test('OCR joins numbered matching rows, keeps missing rows unresolved and handles explicitly blank rows', () => {
  const exam = matchingExam(), questions = buildGradingQuestions(exam), layout = buildMatchingLayout(exam.matching[0]);
  const rows = layout.pairAnswers.map((pair) => ({ number: pair.number, type: 'matching', answer: pair.letter, confidence: 0.99, status: 'answered', pageNumbers: [1] }));
  const graded = gradeExtractedAnswers(questions, { answers: rows }, 1);
  assert.equal(graded.items[0].score, 4);
  assert.equal(gradeExtractedAnswers(questions, { answers: rows.slice(0, 2) }, 1).items[0].score, null);
  const blanks = rows.map((row, index) => index === 1 ? { ...row, answer: '', status: 'blank' } : row);
  assert.equal(gradeExtractedAnswers(questions, { answers: blanks }, 1).items[0].score, 3);
  assert.equal(gradeExtractedAnswers(questions, { answers: [...rows, rows[0]] }, 1).items[0].score, null);
  const noEvidence = rows.map((row, index) => index === 0 ? { ...row, pageNumbers: [] } : row);
  assert.equal(gradeExtractedAnswers(questions, { answers: noEvidence }, 1).items[0].score, null);
  const conflicting = rows.map((row, index) => index === 0 ? { ...row, status: 'blank' } : row);
  assert.equal(gradeExtractedAnswers(questions, { answers: conflicting }, 1).items[0].score, null);
});

test('old grading snapshots show the source numbers and letters without changing the stored answer meaning', () => {
  const exam = matchingExam(), source = exam.matching[0];
  const legacyExam = structuredClone(exam); legacyExam.matching[0].numbering = 'group';
  const stored = buildGradingQuestions(legacyExam)[0], before = structuredClone(stored);
  const view = matchingGradingPresentation(stored, source), layout = buildMatchingLayout(source);
  assert.deepEqual(view.question.matchingNumbers, [17, 18, 19, 20]);
  assert.deepEqual(view.question.choices, layout.choices.map((choice) => choice.text));
  const oldAnswer = 'A=2; B=1; C=3; D=4'; // Deliberately includes wrong answers.
  const displayed = view.toDisplayAnswer(oldAnswer);
  assert.equal(view.toStoredAnswer(displayed), oldAnswer);
  assert.equal(scoreObjective(view.question, displayed).score, scoreObjective(stored, oldAnswer).score);
  for (const [index, target] of [1, 0, 2, 3].entries()) {
    const label = layout.choices.find((choice) => choice.text === stored.choices![target])!.letter;
    assert.ok(formatMatchingAnswer(view.question, displayed).includes(`${17 + index} → ${label}`));
  }
  assert.equal(scoreObjective(stored, view.toStoredAnswer(view.question.expected)).score, 4);
  assert.equal(view.toStoredAnswer('17=?; 18=a'), '17=?; 18=a');
  assert.deepEqual(stored, before);
  const recovered = matchingGradingPresentation(stored);
  assert.deepEqual(recovered.question.choices, view.question.choices); // Range in old snapshot is enough.
  assert.equal(matchingGradingPresentation(view.question, source).question, view.question);
  const ambiguous = { ...stored, choices: [stored.choices![0], stored.choices![0], ...stored.choices!.slice(2)] };
  assert.equal(matchingGradingPresentation(ambiguous, source).question, ambiguous);
});

test('matching review renders number → letter controls and untruncated answer choices', () => {
  const exam = matchingExam(), source = exam.matching[0];
  exam.matching[0] = { ...source, numbering: 'group' };
  const stored = buildGradingQuestions(exam)[0], view = matchingGradingPresentation(stored, source);
  const markup = renderToStaticMarkup(React.createElement(GradingAnswerInput, { question: view.question, value: view.toDisplayAnswer('A=II; B=I'), blank: false, onChange: () => {} }));
  for (const number of [17, 18, 19, 20]) assert.ok(markup.includes(`aria-label="Jawaban pasangan ${number}"`));
  for (const letter of ['a', 'b', 'c', 'd']) assert.match(markup, new RegExp(`<option value="\\d"[^>]*>${letter}</option>`));
  assert.ok(markup.includes('Pilihan jawaban pada naskah'));
  for (const choice of view.question.choices!) assert.ok(markup.includes(choice));
  assert.ok(markup.includes('17 → ')); assert.ok(!markup.includes('A=II'));
  assert.equal(scoreObjective(view.question, '17 → a').score, scoreObjective(view.question, '17=a').score);
});
