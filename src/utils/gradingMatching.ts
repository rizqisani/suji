import type { MatchingQuestion } from '../types/exam';
import type { GradingQuestion } from '../types/grading';
import { buildMatchingLayout } from './matchingLayout';
import { normalizeGradingAnswer } from './gradingAnswers';

const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];

function readPairs(question: GradingQuestion, answer: string) {
  const parts = normalizeGradingAnswer(question, answer).split(/[,;\n]+/).filter((part) => part.trim());
  const pairs = parts.map((part) => {
    const match = /^([A-Z])\s*[=:–→-]\s*([IVX]+|\d+)$/i.exec(part.trim());
    if (!match) return null;
    const premise = match[1].toUpperCase().charCodeAt(0) - 65;
    const target = /^\d+$/.test(match[2]) ? Number(match[2]) - 1 : romans.indexOf(match[2].toUpperCase());
    return question.pairs?.[premise] && question.choices?.[target] !== undefined ? { premise, target } : null;
  });
  return pairs.every((pair) => pair !== null) ? pairs : null;
}

/** Human-facing labels; stored answers retain their original choice indices. */
export function formatMatchingAnswer(question: GradingQuestion, answer: string): string {
  if (question.type !== 'matching' || !answer.trim() || !question.matchingNumbers || !question.matchingChoiceLabels) return answer;
  const pairs = readPairs(question, answer);
  return pairs ? pairs.map(({ premise, target }) => `${question.matchingNumbers![premise]} → ${question.matchingChoiceLabels![target]}`).join('; ') : answer;
}

/** Project an old snapshot onto its unchanged source layout without rewriting stored grading data. */
export function matchingGradingPresentation(stored: GradingQuestion, source?: MatchingQuestion) {
  const identity = (answer: string) => answer;
  if (stored.type !== 'matching' || !stored.pairs?.length || stored.matchingNumbers?.length || !stored.choices?.length) return { question: stored, toDisplayAnswer: identity, toStoredAnswer: identity };
  const sameSource = source && source.number === stored.number && JSON.stringify(source.pairs) === JSON.stringify(stored.pairs);
  const candidate = sameSource ? source : { id: stored.id.replace(/^matching:/, ''), number: stored.number, instruction: stored.text, pairs: stored.pairs, distractors: stored.choices.filter((choice) => !stored.pairs!.some((pair) => pair.match === choice)) };
  const layout = buildMatchingLayout(candidate);
  const choices = layout.choices.map((choice) => choice.text);
  // Ambiguous or changed source choices must not silently change what a student's answer means.
  if (!layout.perPair || new Set(choices).size !== choices.length || new Set(stored.choices).size !== stored.choices.length || choices.length !== stored.choices.length || !stored.choices.every((choice) => choices.includes(choice))) return { question: stored, toDisplayAnswer: identity, toStoredAnswer: identity };
  const question: GradingQuestion = { ...stored, choices, matchingNumbers: layout.pairAnswers.map((pair) => pair.number), matchingChoiceLabels: layout.choices.map((choice) => choice.letter) };
  const translate = (from: GradingQuestion, to: GradingQuestion, answer: string) => {
    if (!answer.trim()) return answer;
    const pairs = readPairs(from, answer);
    return pairs ? pairs.map(({ premise, target }) => `${String.fromCharCode(65 + premise)}=${to.choices!.indexOf(from.choices![target]) + 1}`).join('; ') : answer;
  };
  const toDisplayAnswer = (answer: string) => translate(stored, question, answer);
  const toStoredAnswer = (answer: string) => translate(question, stored, answer);
  question.expected = formatMatchingAnswer(question, toDisplayAnswer(stored.expected));
  return { question, toDisplayAnswer, toStoredAnswer };
}
