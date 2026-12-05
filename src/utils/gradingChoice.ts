import type { GradingQuestion } from '../types/grading.ts';
import { CHOICE_FORMATS, type ChoiceFormatId } from './choiceFormats.ts';
import { STATEMENT_LABEL_PRESETS } from './questionHelpers.ts';
import { normalizeGradingAnswer, optionAnswerTokens } from './gradingAnswers.ts';
import type { MultiSelectScoring } from '../types/exam.ts';
import { DEFAULT_MULTI_SELECT_SCORING, isMultiSelectScoring, multiSelectKeyProblem, multiSelectRubric } from './multiSelectScoring.ts';

export function isChoiceQuestion(question: GradingQuestion): boolean {
  return question.type === 'multipleChoice' || question.type === 'complexMultipleChoice';
}

export function getChoiceFormat(question: GradingQuestion): ChoiceFormatId {
  if (question.choiceFormat && CHOICE_FORMATS.some((format) => format.id === question.choiceFormat)) return question.choiceFormat;
  if (question.statements?.length) {
    const labels = question.statementLabels;
    const presets = [['benar_salah', 'pgk_benar_salah'], ['true_false', 'pgk_true_false'], ['ya_tidak', 'pgk_ya_tidak'], ['setuju_tidak', 'pgk_setuju_tidak'], ['fakta_opini', 'pgk_fakta_opini']] as const;
    return presets.find(([key]) => STATEMENT_LABEL_PRESETS[key].positiveCode === labels?.positive && STATEMENT_LABEL_PRESETS[key].negativeCode === labels?.negative)?.[1] || 'pgk_custom';
  }
  if (question.type === 'complexMultipleChoice' || question.variant === 'multi_select' || optionAnswerTokens(question, question.expected).length > 1) return 'pgk_multi_select';
  return CHOICE_FORMATS.find((format) => format.type === 'multipleChoice' && format.subVariant === question.variant)?.id || 'pg_standard';
}

export function choiceFormatLabel(question: GradingQuestion): string {
  return CHOICE_FORMATS.find((format) => format.id === getChoiceFormat(question))!.label;
}

export function gradingMultiSelectRubric(question: GradingQuestion): string {
  if (getChoiceFormat(question) !== 'pgk_multi_select') return '';
  return multiSelectRubric({ id: question.id, number: question.number, question: question.text, options: question.options, correctAnswer: question.expected, score: question.maxScore, multiSelectScoring: question.multiSelectScoring || 'exact_match' });
}

export interface ChoiceDefinitionEdit {
  questionId: string;
  format: ChoiceFormatId;
  expected?: string;
  statementAnswers?: boolean[];
  labels?: GradingQuestion['statementLabels'];
  multiSelectScoring?: MultiSelectScoring;
}

/** IDs/text/options stay tied to the record; per-choice scoring derives maximum points from the key. */
export function applyChoiceDefinition(question: GradingQuestion, edit: ChoiceDefinitionEdit): GradingQuestion {
  if (!isChoiceQuestion(question) || question.id !== edit.questionId) throw new Error('Soal pilihan ganda tidak ditemukan.');
  const format = CHOICE_FORMATS.find((entry) => entry.id === edit.format);
  if (!format) throw new Error('Format pilihan ganda tidak valid.');
  const base = { ...question, type: format.type, variant: format.subVariant, choiceFormat: format.id,
    gradingWeightType: question.gradingWeightType || question.type } as GradingQuestion;
  if (format.input === 'options') {
    const options = question.options?.length ? question.options : question.statements?.map((statement, i) => ({ key: String.fromCharCode(65 + i), text: statement.text })) || [];
    if (!options.length || options.length > 26) throw new Error('Format opsi memerlukan 1–26 pilihan.');
    const previous = question.statements?.length ? question.statements.flatMap((s, i) => s.correct ? [options[i].key] : []).join(', ') : question.expected;
    const expected = edit.expected === undefined ? previous : edit.expected;
    if (typeof expected !== 'string' || expected.length > 500) throw new Error('Kunci opsi tidak valid.');
    const tokens = optionAnswerTokens({ ...base, options }, expected);
    if (new Set(tokens).size !== tokens.length || tokens.some((key) => !options.some((option) => option.key === key))) throw new Error('Kunci harus berisi opsi yang tersedia tanpa duplikat.');
    if (format.type === 'multipleChoice' && tokens.length > 1) {
      if (edit.expected !== undefined) throw new Error('Format satu-jawaban memerlukan satu kunci. Pilih PG kompleks untuk beberapa kunci.');
      tokens.length = 0; // Do not choose one correct answer on the teacher's behalf.
    }
    if (edit.multiSelectScoring !== undefined && !isMultiSelectScoring(edit.multiSelectScoring)) throw new Error('Rubrik PG kompleks tidak valid.');
    const rule = format.id === 'pgk_multi_select' ? edit.multiSelectScoring ?? question.multiSelectScoring ?? (getChoiceFormat(question) === 'pgk_multi_select' ? undefined : DEFAULT_MULTI_SELECT_SCORING) : undefined;
    if (format.id === 'pgk_multi_select' && tokens.length) {
      const problem = multiSelectKeyProblem(options, tokens);
      if (problem) throw new Error(problem);
    }
    return { ...base, options, expected: tokens.join(', '), statements: undefined, statementLabels: undefined, multiSelectScoring: rule,
      maxScore: rule === 'per_correct_capped' ? tokens.length : base.maxScore };
  }
  const presetNames: Record<string, string> = { pgk_benar_salah: 'benar_salah', pgk_true_false: 'true_false', pgk_ya_tidak: 'ya_tidak', pgk_setuju_tidak: 'setuju_tidak', pgk_fakta_opini: 'fakta_opini' };
  const presetName = presetNames[format.id];
  const preset = presetName ? STATEMENT_LABEL_PRESETS[presetName] : undefined;
  const labels = preset ? { positive: preset.positiveCode!, negative: preset.negativeCode!, positiveLabel: preset.positive, negativeLabel: preset.negative } : edit.labels || question.statementLabels || { positive: 'B', negative: 'S', positiveLabel: 'Benar', negativeLabel: 'Salah' };
  if (!labels || [labels.positive, labels.negative].some((value) => typeof value !== 'string' || !value.trim() || value.length > 40 || /[,;\s]/.test(value)) || labels.positive.toUpperCase() === labels.negative.toUpperCase()) throw new Error('Dua kode label tabel harus terisi, berbeda, dan tanpa spasi/koma.');
  const normalizedLabels = { positive: labels.positive.toUpperCase(), negative: labels.negative.toUpperCase(), positiveLabel: (labels.positiveLabel || labels.positive).slice(0, 100), negativeLabel: (labels.negativeLabel || labels.negative).slice(0, 100) };
  const selected = optionAnswerTokens(question, question.expected);
  const statements = question.statements?.length ? question.statements : question.options?.map((option) => ({ text: option.text, correct: selected.includes(option.key) })) || [];
  if (!statements.length || statements.length > 100) throw new Error('Tabel memerlukan 1–100 pernyataan.');
  if (edit.statementAnswers !== undefined && (!Array.isArray(edit.statementAnswers) || edit.statementAnswers.length !== statements.length || edit.statementAnswers.some((value) => typeof value !== 'boolean'))) throw new Error('Kunci pernyataan tidak lengkap.');
  const updated = statements.map((statement, i) => ({ ...statement, correct: edit.statementAnswers?.[i] ?? statement.correct }));
  return { ...base, multiSelectScoring: undefined, options: undefined, statements: updated, statementLabels: normalizedLabels, expected: updated.map((statement) => statement.correct ? normalizedLabels.positive : normalizedLabels.negative).join(', ') };
}

export function choiceDefinitionKey(question: GradingQuestion): string {
  return JSON.stringify({ format: getChoiceFormat(question), expected: question.expected, statements: question.statements, labels: question.statementLabels, multiSelectScoring: question.multiSelectScoring, maxScore: question.maxScore });
}

export function convertChoiceAnswer(before: GradingQuestion, after: GradingQuestion, answer: string): string {
  if (!answer.trim()) return '';
  if (!before.statements?.length && after.statements?.length) {
    const tokens = optionAnswerTokens(before, answer);
    if (tokens.some((key) => !before.options?.some((option) => option.key === key))) return answer;
    return after.statements.map((_, i) => tokens.includes(before.options![i].key) ? after.statementLabels!.positive : after.statementLabels!.negative).join(', ');
  }
  if (before.statements?.length) {
    const tokens = normalizeGradingAnswer(before, answer).split(/[,;\s]+/).filter(Boolean);
    if (tokens.length !== before.statements.length || tokens.some((token) => ![before.statementLabels!.positive, before.statementLabels!.negative, '-'].includes(token))) return answer;
    if (after.statements?.length) return tokens.map((token) => token === '-' ? '-' : token === before.statementLabels!.positive ? after.statementLabels!.positive : after.statementLabels!.negative).join(', ');
    return after.options!.filter((_, i) => tokens[i] === before.statementLabels!.positive).map((option) => option.key).join(', ');
  }
  return normalizeGradingAnswer(after, answer);
}
