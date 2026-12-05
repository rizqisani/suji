import type { GradedAnswer, GradingQuestion } from '../types/grading';

export function needsQuickReview(item: GradedAnswer): boolean {
  return !item.reviewed && (item.needsReview || item.score === null);
}
export function quickCheckProgress(questions: GradingQuestion[], items: GradedAnswer[]) {
  const byId = new Map(items.map((item) => [item.questionId, item]));
  const objective = questions.filter((q) => q.type !== 'essay');
  const essays = questions.filter((q) => q.type === 'essay');
  return {
    objectiveEarned: Math.round(objective.reduce((sum, q) => sum + (byId.get(q.id)?.score ?? 0), 0) * 100) / 100,
    objectivePossible: objective.reduce((sum, q) => sum + q.maxScore, 0),
    objectivePending: objective.filter((q) => byId.get(q.id)?.score == null).length,
    essayTotal: essays.length, essayPending: essays.filter((q) => byId.get(q.id)?.score == null).length,
    attention: items.filter(needsQuickReview).length,
  };
}

/** Only reading context goes to vision in quick mode; keys, explanations and rubrics stay in the app. */
export function quickScanQuestions(questions: GradingQuestion[]) {
  return questions.map((q) => ({ id: q.id, number: q.number, type: q.type, variant: q.variant, text: q.text.slice(0, 220),
    optionKeys: q.options?.map((option) => option.key), statementCount: q.statements?.length, statementLabels: q.statementLabels,
    matchingNumbers: q.matchingNumbers, matchingChoiceLabels: q.matchingChoiceLabels, premiseCount: q.pairs?.length, choiceCount: q.choices?.length }));
}
