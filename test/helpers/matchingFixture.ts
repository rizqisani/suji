import { gradingExam } from './gradingFixture.ts';
import type { ExamPackage, MatchingQuestion } from '../../src/types/exam.ts';

export function matchingQuestion(): MatchingQuestion {
  return { id: 'narrative-matching-17', number: 17, numbering: 'per_pair', score: 4,
    instruction: 'Questions 17–20. Match each narrative structure with its correct event (A–D). Each letter is used once.',
    pairs: [
      { premise: 'Orientation', match: 'Gurung Mali was a village without electricity, and Nayau wanted to improve the situation.' },
      { premise: 'Complication', match: 'Nayau’s project faced financial difficulties, geographical challenges, and doubts from some villagers.' },
      { premise: 'Resolution', match: 'The villagers successfully completed the micro hydropower plant and obtained electricity.' },
      { premise: 'Coda', match: 'The story ends with Nayau’s message that togetherness can overcome limitations.' },
    ] };
}
export function matchingExam(): ExamPackage {
  const exam = gradingExam();
  return { ...exam, id: 'matching-layout-test', multipleChoice: [], complexMultipleChoice: [], matching: [matchingQuestion()], shortAnswer: [{ ...exam.shortAnswer[0], number: 21 }], essay: [] };
}
