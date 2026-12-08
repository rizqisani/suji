import type { GradingQuestion } from '../types/grading.ts';

/** Decode answer formats without consulting the correct answer. */
export function optionAnswerTokens(question: GradingQuestion, value: string): string[] {
  const cleaned = value.trim().toUpperCase().replace(/\s+(?:DAN|AND)\s+/g, ',').replace(/[\[\]()"']/g, '');
  const tokens = cleaned.split(/[,;\s/+&|]+/).filter(Boolean);
  if (tokens.length === 1 && tokens[0].length > 1 && question.options?.every((o) => o.key.length === 1)
    && [...tokens[0]].every((key) => question.options!.some((o) => o.key === key))) return [...tokens[0]];
  return tokens;
}

export function statementAnswerToken(question: GradingQuestion, value: unknown): string {
  const labels = question.statementLabels!;
  if (typeof value === 'boolean') return value ? labels.positive : labels.negative;
  const token = String(value ?? '').trim();
  if ([labels.positive, labels.negative, '?', '-'].includes(token.toUpperCase())) return token.toUpperCase();
  if (token.toLowerCase() === labels.positiveLabel?.toLowerCase() || token.toLowerCase() === 'true') return labels.positive;
  if (token.toLowerCase() === labels.negativeLabel?.toLowerCase() || token.toLowerCase() === 'false') return labels.negative;
  return token;
}

export function normalizeGradingAnswer(question: GradingQuestion, value: unknown): string {
  if (typeof value === 'string' && /^[\[{]/.test(value.trim())) {
    try { const parsed = JSON.parse(value.slice(0, 12000)); if (parsed && typeof parsed === 'object') return normalizeGradingAnswer(question, parsed); } catch { /* Preserve incomplete or non-JSON transcription below. */ }
  }
  if (value && typeof value === 'object' && !Array.isArray(value) && question.options?.length) {
    const selected = (value as any).selectedOptions ?? (value as any).selectedAnswers;
    if (Array.isArray(selected)) return normalizeGradingAnswer(question, selected);
  }
  if (question.statements?.length && Array.isArray(value)) return value.map((entry) => statementAnswerToken(question, typeof entry === 'object' && entry ? entry.answer ?? entry.value : entry)).join(', ');
  if (question.options?.length && Array.isArray(value)) return value.filter((entry) => !entry || typeof entry !== 'object' || entry.selected !== false && entry.checked !== false).map((entry) => typeof entry === 'string' ? entry : entry?.key ?? entry?.option ?? '').filter(Boolean).join(', ');
  if (question.type === 'matching' && value && typeof value === 'object') {
    if (Array.isArray(value)) return normalizeGradingAnswer(question, value.map((entry) => typeof entry === 'string' ? entry : `${entry?.premise ?? entry?.left ?? ''}=${entry?.match ?? entry?.choice ?? entry?.right ?? ''}`).join('; '));
    return normalizeGradingAnswer(question, Object.entries(value).map(([premise, match]) => `${premise}=${match}`).join('; '));
  }
  if (typeof value !== 'string') return value == null ? '' : typeof value === 'object' ? JSON.stringify(value).slice(0, 12000) : String(value);
  const answer = value.slice(0, 12000).trim();
  if (question.matchingNumbers && question.matchingChoiceLabels && answer) {
    const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
    const parsed = answer.split(/[,;\n]+/).filter((part) => part.trim()).map((part) => {
        const match = /^(\d+|[A-Z])\s*[=:–→-]\s*([A-Z]+|\d+)$/i.exec(part.trim());
      if (!match) return null;
      const premise = /^\d+$/.test(match[1]) ? question.matchingNumbers!.indexOf(Number(match[1])) : match[1].toUpperCase().charCodeAt(0) - 65;
      let target = /^\d+$/.test(match[2]) ? Number(match[2]) - 1 : question.matchingChoiceLabels!.findIndex((label) => label.toUpperCase() === match[2].toUpperCase());
      if (target < 0) target = romans.indexOf(match[2].toUpperCase());
      return premise >= 0 && premise < question.matchingNumbers!.length && target >= 0 && target < question.choices!.length ? `${String.fromCharCode(65 + premise)}=${target + 1}` : null;
    });
    if (parsed.length && parsed.every(Boolean)) return parsed.join('; ');
  }
  if (question.statements?.length) return answer.split(/[,;\n]+/).map((entry) => statementAnswerToken(question, entry)).join(', ');
  if (question.options?.length) {
    const tokens = optionAnswerTokens(question, answer);
    // Keep unrecognised transcription visible for review rather than erase it.
    if (tokens.length && tokens.every((key) => question.options!.some((option) => option.key === key))) return tokens.join(', ');
    if (question.options.length === 2) {
      const positive = question.options.filter((option) => /\b(true|benar)\b/i.test(option.text));
      const negative = question.options.filter((option) => /\b(false|salah)\b/i.test(option.text));
      if (positive.length === 1 && negative.length === 1 && positive[0].key !== negative[0].key) {
        if (/^(true|benar|t)$/i.test(answer)) return positive[0].key;
        if (/^(false|salah|f)$/i.test(answer)) return negative[0].key;
      }
    }
  }
  return answer;
}

export function normalizeGradingAnswerForEditing(question: GradingQuestion, value: string): string {
  return question.type === 'essay' ? value.slice(0, 12000) : normalizeGradingAnswer(question, value);
}

const typeAliases: Record<string, string> = {
  multiplechoice: 'multipleChoice', pg: 'multipleChoice', pilihanganda: 'multipleChoice',
  complexmultiplechoice: 'complexMultipleChoice', pgk: 'complexMultipleChoice', pgkompleks: 'complexMultipleChoice', pilihangandakompleks: 'complexMultipleChoice',
  matching: 'matching', menjodohkan: 'matching', shortanswer: 'shortAnswer', isian: 'shortAnswer', isiansingkat: 'shortAnswer', essay: 'essay', uraian: 'essay',
};

/** Resolve stable IDs first, then only unambiguous number/section references. */
export function normalizeExtractedRows(questions: GradingQuestion[], rows: any[]) {
  let unmatched = 0;
  const matches = new Map<string, any[]>();
  for (const raw of rows) {
    if (!raw || typeof raw !== 'object') { unmatched++; continue; }
    const ref = String(raw.questionId ?? raw.question_id ?? '').trim();
    const numberValue = raw.questionNumber ?? raw.number ?? raw.nomor ?? (/^\d+$/.test(ref) ? ref : undefined);
    const number = typeof numberValue === 'number' ? numberValue : /^\d+$/.test(String(numberValue)) ? Number(numberValue) : undefined;
    const type = typeAliases[String(raw.questionType ?? raw.type ?? raw.jenis ?? '').replace(/[^a-z]/gi, '').toLowerCase()];
    let candidates = questions.filter((q) => q.id === ref);
    let mapped = false;
    if (!candidates.length && ref) candidates = questions.filter((q) => q.id.slice(q.id.indexOf(':') + 1) === ref && (!type || q.type === type));
    if (!candidates.length && number !== undefined) {
      const byNumber = questions.filter((q) => q.number === number || q.matchingNumbers?.includes(number));
      candidates = type ? byNumber.filter((q) => q.type === type) : byNumber;
      if (!candidates.length && byNumber.length === 1) candidates = byNumber;
      mapped = true;
    }
    if (candidates.length !== 1) { unmatched++; continue; }
    const question = candidates[0];
    const input = raw.answer ?? raw.selectedOptions ?? raw.selectedAnswers ?? raw.jawaban ?? raw.studentAnswer;
    const originalAnswer = typeof input === 'string' ? input.slice(0, 12000) : input === undefined ? '' : JSON.stringify(input).slice(0, 12000);
    let answer = normalizeGradingAnswer(question, input);
    const singleMatchingRow = question.matchingNumbers?.includes(number!) && (!answer || /^[a-z]+$/i.test(answer) || /^\d+$/.test(answer));
    if (singleMatchingRow && answer) answer = normalizeGradingAnswer(question, `${number}=${answer}`);
    const pageValue = raw.pageNumbers ?? raw.pages ?? raw.pageNumber ?? raw.page;
    const pageNumbers = Array.isArray(pageValue) ? pageValue.map((page) => typeof page === 'string' && /^\d+$/.test(page) ? Number(page) : page) : Number.isInteger(pageValue) ? [pageValue] : [];
    const normalized = { ...raw, questionId: question.id, answer, originalAnswer, pageNumbers,
      status: raw.status || (answer ? 'answered' : 'unreadable'),
      metadataIncomplete: !['answered', 'blank', 'unreadable'].includes(raw.status),
      contextMismatch: Boolean(type && type !== question.type || number !== undefined && number !== question.number && !question.matchingNumbers?.includes(number)),
      ...(singleMatchingRow ? { matchingPremiseNumber: number } : {}),
      mappedByNumber: mapped };
    matches.set(question.id, [...(matches.get(question.id) || []), normalized]);
  }
  for (const question of questions.filter((q) => q.matchingNumbers?.length)) {
    const entries = matches.get(question.id) || [];
    if (!entries.length || !entries.every((entry) => entry.matchingPremiseNumber !== undefined)) continue;
    const numbers = entries.map((entry) => entry.matchingPremiseNumber);
    if (new Set(numbers).size !== numbers.length) continue;
    const answered = entries.filter((entry) => entry.status !== 'blank');
    const complete = question.matchingNumbers!.every((number) => numbers.includes(number));
    matches.set(question.id, [{ ...entries[0], answer: answered.map((entry) => entry.answer).filter(Boolean).join('; '), originalAnswer: entries.map((entry) => `${entry.matchingPremiseNumber}=${entry.originalAnswer}`).join('; '),
      confidence: Math.min(...entries.map((entry) => typeof entry.confidence === 'number' ? entry.confidence : 0)),
      pageNumbers: [...new Set(entries.flatMap((entry) => entry.pageNumbers))],
      status: entries.every((entry) => entry.status === 'blank') ? 'blank' : entries.some((entry) => entry.status === 'unreadable') ? 'unreadable' : 'answered',
      metadataIncomplete: !complete || entries.some((entry) => entry.metadataIncomplete || !entry.pageNumbers.length || entry.status === 'answered' && !entry.answer.trim() || entry.status === 'blank' && Boolean(entry.answer.trim())), contextMismatch: entries.some((entry) => entry.contextMismatch), mappedByNumber: entries.some((entry) => entry.mappedByNumber) }]);
  }
  return { matches, unmatched };
}
