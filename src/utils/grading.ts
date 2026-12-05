import type { ExamPackage, QuestionType, MultiSelectScoring } from '../types/exam.ts';
import { DEFAULT_MULTI_SELECT_SCORING, isMultiSelectScoring, multiSelectKeyProblem } from './multiSelectScoring.ts';
import type { GradedAnswer, GradingQuestion, GradingRecord, GradingSummary, GradingTotals } from '../types/grading.ts';
import { getCmcCorrectList, resolveStatementLabels } from './questionHelpers.ts';
import { normalizeExtractedRows, normalizeGradingAnswer, optionAnswerTokens } from './gradingAnswers.ts';
import { getChoiceFormat, isChoiceQuestion } from './gradingChoice.ts';
import { buildMatchingLayout } from './matchingLayout.ts';
import { extractScannedIdentity } from './gradingIdentity.ts';

const round = (value: number) => Math.round(value * 100) / 100;
const text = (value: unknown, limit = 12000): string => typeof value === 'string' ? value.slice(0, limit) : '';
export const gradingQuestionNumberLabel = (q: GradingQuestion): string => q.matchingNumbers && q.matchingNumbers.length > 1 ? `${q.matchingNumbers[0]}–${q.matchingNumbers[q.matchingNumbers.length - 1]}` : String(q.number);
const maxScore = (value: unknown, fallback: number) => typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 10000 ? value : fallback;
export const GRADING_TYPES: QuestionType[] = ['multipleChoice', 'complexMultipleChoice', 'matching', 'shortAnswer', 'essay'];
const roman = (index: number) => ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'][index];

export function buildGradingQuestions(exam: ExamPackage, multiSelectOverride?: MultiSelectScoring): GradingQuestion[] {
  if (!exam || typeof exam.id !== 'string' || !exam.id.trim() || exam.id.length > 200 || !exam.examSummary || GRADING_TYPES.some((key) => !Array.isArray(exam[key]))) throw new Error('Naskah ujian tidak valid.');
  const questions: GradingQuestion[] = [];
  for (const type of GRADING_TYPES) for (const q of exam[type]) {
    if (!q || typeof q.id !== 'string' || !q.id || !Number.isInteger(q.number) || q.number < 1) throw new Error('ID atau nomor soal tidak valid.');
    const item: GradingQuestion = { id: `${type}:${q.id}`, type, variant: 'variant' in q ? q.variant : undefined, number: q.number, text: text('question' in q ? q.question : q.instruction),
      stimulus: text('stimulus' in q ? q.stimulus : ''), maxScore: maxScore(q.score, type === 'essay' ? 5 : type === 'multipleChoice' ? 1 : type === 'matching' && 'pairs' in q ? Math.max(1, q.pairs.length) : type === 'shortAnswer' ? 2 : 3), expected: '', accepted: [] };
      if ('explanation' in q && q.explanation) item.explanation = text(q.explanation);
      if (type === 'multipleChoice' && 'options' in q) {
      item.options = q.options?.map((o) => ({ key: text(o.key, 20).toUpperCase(), text: text(o.text) }));
      const keys = [...new Set(optionAnswerTokens(item, normalizeGradingAnswer(item, q.correctAnswer)))];
      item.expected = keys.length && keys.every((key) => item.options?.some((o) => o.key === key)) ? keys.join(', ') : '';
      if (keys.length > 1 || String(q.variant) === 'multi_select') { item.type = 'complexMultipleChoice'; item.variant = 'multi_select'; item.gradingWeightType = type; }
    } else if (type === 'complexMultipleChoice' && 'statements' in q) {
      if (q.statements?.length) {
        const labels = resolveStatementLabels(q);
        if (labels.positiveCode === labels.negativeCode) throw new Error(`Soal ${q.number}: kode positif dan negatif harus berbeda.`);
        item.statementLabels = { positive: labels.positiveCode, negative: labels.negativeCode, positiveLabel: labels.positive, negativeLabel: labels.negative };
        if (q.statements.some((s) => typeof s.isCorrect !== 'boolean')) throw new Error(`Soal ${q.number}: kunci pernyataan belum valid.`);
        item.statements = q.statements.map((s) => ({ text: text(s.statement), correct: s.isCorrect }));
        item.expected = item.statements.map((s) => s.correct ? labels.positiveCode : labels.negativeCode).join(', ');
      }
    }
    if (type === 'complexMultipleChoice' && !item.statements?.length && 'options' in q) {
      item.options = q.options?.map((o) => ({ key: text(o.key, 20).toUpperCase(), text: text(o.text) }));
      const keys = [...new Set(getCmcCorrectList(q.correctAnswer))];
      item.expected = keys.length && keys.every((key) => item.options?.some((o) => o.key === key)) ? keys.join(', ') : '';
    }
    if (type === 'matching' && 'pairs' in q) {
      if (q.pairs.length > 20) throw new Error('Pemeriksaan menjodohkan mendukung maksimal 20 pasangan per butir.');
      item.pairs = q.pairs.map((p) => ({ premise: text(p.premise), match: text(p.match) }));
      const layout = buildMatchingLayout(q);
      item.choices = layout.choices.map((choice) => text(choice.text));
      if (layout.perPair) {
        item.matchingNumbers = layout.pairAnswers.map((pair) => pair.number);
        item.matchingChoiceLabels = layout.choices.map((choice) => choice.letter);
      }
      item.expected = layout.pairAnswers.map((pair, index) => `${layout.perPair ? pair.number : String.fromCharCode(65 + index)}=${pair.letter}`).join('; ');
    }
    if (type === 'shortAnswer' && 'correctAnswer' in q) {
      item.expected = text('expectedAnswer' in q && q.expectedAnswer || q.correctAnswer);
      item.accepted = [...new Set([item.expected, text(q.correctAnswer), ...('acceptedAnswers' in q ? q.acceptedAnswers || [] : [])].map((s) => text(s)).filter((s) => s.trim()))];
    }
    if (type === 'essay' && 'scoringRubric' in q) {
      item.expected = text(q.expectedAnswer);
      item.rubric = (q.scoringRubric || []).map((r) => ({ criteria: text(r.criteria), points: maxScore(r.points, 0) }));
      if (q.score === undefined && item.rubric.length) item.maxScore = maxScore(item.rubric.reduce((sum, r) => sum + r.points, 0), 5);
    }
    if (isChoiceQuestion(item)) item.choiceFormat = getChoiceFormat(item);
    if (item.choiceFormat === 'pgk_multi_select' && item.options?.length) {
      const sourceRule = 'multiSelectScoring' in q ? q.multiSelectScoring : undefined;
      if (sourceRule !== undefined && !isMultiSelectScoring(sourceRule)) throw new Error(`Soal ${q.number}: rubrik PG kompleks tidak valid.`);
      item.multiSelectScoring = multiSelectOverride || sourceRule || DEFAULT_MULTI_SELECT_SCORING;
      const keys = optionAnswerTokens(item, item.expected);
      const problem = item.expected ? multiSelectKeyProblem(item.options, keys) : '';
      if (problem) throw new Error(`Soal ${q.number}: ${problem}`);
      if (item.multiSelectScoring === 'per_correct_capped') item.maxScore = keys.length;
    }
    questions.push(item);
  }
  if (!questions.length || questions.length > 250) throw new Error('Pilih naskah berisi 1–250 butir soal.');
  if (new Set(questions.map((q) => q.id)).size !== questions.length) throw new Error('ID soal duplikat. Perbaiki naskah sebelum memeriksa jawaban.');
  if (JSON.stringify(questions).length > 300000) throw new Error('Naskah terlalu panjang untuk satu pemeriksaan.');
  return questions;
}

export function getGradingWeights(exam: ExamPackage): Record<QuestionType, number> {
  const guidelines = exam.scoringGuidelines;
  const values = [guidelines?.mcWeight, guidelines?.complexMcWeight, guidelines?.matchingWeight, guidelines?.shortAnswerWeight, guidelines?.essayWeight];
  return Object.fromEntries(GRADING_TYPES.map((key, i) => [key, typeof values[i] === 'number' && Number.isFinite(values[i]) && values[i]! >= 0 ? Math.min(values[i]!, 10000) : 0])) as Record<QuestionType, number>;
}

/** Exact matching preserves punctuation and signs: e.g. -2 must not match 2. */
export function normalizeShortAnswer(answer: string): string {
  const normalized = answer.normalize('NFC').trim().replace(/\s+/g, ' ');
  // Compatibility folding would incorrectly equate x² with x2. Case also
  // matters for variables and chemical symbols, unlike ordinary prose.
  const caseSensitive = /[$\\^_=+*/√∑∫πθ²³]/.test(normalized) || /^\p{L}{1,2}$/u.test(normalized) || /\p{L}\d|\d\p{L}/u.test(normalized);
  return caseSensitive ? normalized : normalized.toLocaleLowerCase('id');
}

export function scoreObjective(question: GradingQuestion, answer: string, blank = false): { score: number | null; reason: string } {
  if (!question.expected.trim() && !(question.type === 'essay' && question.rubric?.some((r) => r.criteria.trim()))) return { score: null, reason: 'Kunci jawaban atau rubrik belum tersedia.' };
  if (blank) return { score: 0, reason: 'Jawaban kosong pada halaman yang terbaca.' };
  if (!answer.trim()) return { score: null, reason: 'Jawaban belum terbaca.' };
  const value = normalizeGradingAnswer(question, answer).toUpperCase();
  if (isChoiceQuestion(question) && question.options?.length && !question.statements?.length) {
    const tokens = optionAnswerTokens(question, value);
    if (!tokens.length || new Set(tokens).size !== tokens.length || tokens.some((key) => !question.options!.some((option) => option.key === key))) return { score: null, reason: 'Opsi jawaban tidak valid atau berulang; periksa tanda pada scan.' };
    const correct = optionAnswerTokens(question, question.expected);
    const multi = getChoiceFormat(question) === 'pgk_multi_select';
    if (!correct.length || new Set(correct).size !== correct.length || correct.some((key) => !question.options!.some((option) => option.key === key)) || !multi && correct.length !== 1) return { score: null, reason: 'Format atau kunci acuan belum konsisten. Perbaiki format soal dan kunci sebelum menilai.' };
    const matches = tokens.length === correct.length && tokens.every((key) => correct.includes(key));
    if (multi) {
      const problem = multiSelectKeyProblem(question.options!, correct);
      if (problem) return { score: null, reason: problem };
      if (question.multiSelectScoring === 'per_correct_capped') {
        if (tokens.length > correct.length) return { score: 0, reason: `Memilih ${tokens.length} opsi, melebihi batas ${correct.length}; skor seluruh butir 0.` };
        const points = tokens.filter((key) => correct.includes(key)).length;
        return { score: points, reason: `${points} pilihan benar × 1 poin. Batas ${correct.length} pilihan; skor maksimum ${correct.length}. Pilihan salah tidak menambah poin.` };
      }
    }
    return { score: matches ? question.maxScore : 0, reason: multi ? 'Multi-pilih: skor penuh hanya jika seluruh pilihan tepat, tanpa pilihan tambahan.' : tokens.length > 1 ? 'Seluruh tanda siswa dicatat. Pada format satu-jawaban, lebih dari satu pilihan mendapat skor 0. Format/kunci dapat diperbaiki oleh guru.' : 'Dicocokkan dengan kunci pilihan ganda.' };
  }
  if (question.type === 'complexMultipleChoice') {
    const tokens = question.statements?.length ? value.split(/[,;\s]+/).filter(Boolean) : optionAnswerTokens(question, value);
    if (question.statements?.length) {
      const labels = question.statementLabels!;
      if (tokens.length !== question.statements.length || tokens.some((token) => ![labels.positive, labels.negative, '-'].includes(token))) return { score: null, reason: `Isi ${question.statements.length} kode ${labels.positive}/${labels.negative}, pisahkan dengan koma. Gunakan - untuk pernyataan yang kosong.` };
      const matches = question.statements.filter((s, i) => tokens[i] === (s.correct ? labels.positive : labels.negative)).length;
      return { score: round(question.maxScore * matches / tokens.length), reason: 'Skor proporsional per pernyataan yang benar.' };
    }
    if (!tokens.length || new Set(tokens).size !== tokens.length || tokens.some((key) => !question.options?.some((o) => o.key === key))) return { score: null, reason: 'Opsi ganda tidak valid atau berulang; periksa tanda pada scan.' };
    const correct = question.expected.split(/[,;\s]+/).filter(Boolean);
    return { score: tokens.length === correct.length && tokens.every((key) => correct.includes(key)) ? question.maxScore : 0, reason: 'Multi-pilih: skor penuh hanya jika seluruh pilihan tepat, tanpa pilihan tambahan.' };
  }
  if (question.type === 'matching') {
    const pairs = value.split(/[,;\n]+/).map((s) => s.trim()).filter(Boolean).map((s) => /^([A-Z])\s*[=:–-]\s*([IVX]+|\d+)$/.exec(s));
    if (!pairs.length || pairs.some((p) => !p) || new Set(pairs.map((p) => p![1])).size !== pairs.length) return { score: null, reason: question.matchingNumbers ? `Gunakan nomor premis dan huruf pilihan, misalnya ${question.matchingNumbers[0]}=a. Pasangan yang tidak dijawab boleh dihilangkan.` : 'Gunakan format A=II; B=I. Pasangan yang tidak dijawab boleh dihilangkan.' };
    let correct = 0;
    for (const pair of pairs) {
      const index = pair![1].charCodeAt(0) - 65;
      const target = /^\d+$/.test(pair![2]) ? Number(pair![2]) - 1 : Array.from({ length: 20 }, (_, i) => roman(i)).indexOf(pair![2]);
      if (!question.pairs?.[index] || target < 0 || !question.choices?.[target]) return { score: null, reason: question.matchingNumbers ? 'Nomor premis atau huruf pilihan tidak tersedia pada naskah.' : 'Huruf premis atau nomor pilihan tidak tersedia pada naskah.' };
      if (question.pairs[index].match === question.choices[target]) correct++;
    }
    return { score: round(question.maxScore * correct / question.pairs!.length), reason: 'Skor proporsional per pasangan yang benar; pasangan kosong tidak mendapat poin.' };
  }
  if (question.type === 'shortAnswer' && question.accepted.some((key) => normalizeShortAnswer(key) === normalizeShortAnswer(answer))) return { score: question.maxScore, reason: 'Sesuai kunci atau variasi jawaban yang diterima.' };
  return { score: null, reason: question.type === 'essay' ? 'Usulan AI perlu ditinjau sesuai rubrik.' : 'Isian berbeda dari kunci; tinjau kesetaraan jawaban.' };
}

export function gradeExtractedAnswers(questions: GradingQuestion[], raw: unknown, pageCount: number, options: { deferAiEvaluation?: boolean } = {}): { items: GradedAnswer[]; warnings: string[]; studentName: string; studentNumber: string; className: string } {
  if (!raw || typeof raw !== 'object' || !Array.isArray((raw as any).answers)) throw new Error('Respons AI tidak berisi daftar jawaban yang valid. Coba ulangi dengan model vision.');
  const result = raw as any;
  if (result.answers.length > 500) throw new Error('Respons AI memuat terlalu banyak jawaban.');
  const warnings: string[] = Array.isArray(result.warnings) ? result.warnings.filter((s: any) => typeof s === 'string').slice(0, 20).map((s: string) => s.slice(0, 500)) : [];
  if (result.multipleStudents === true) warnings.push('Terdeteksi lebih dari satu siswa. Pisahkan berkas per siswa dan lakukan pemeriksaan ulang. Skor otomatis tidak diterapkan.');
  const normalized = normalizeExtractedRows(questions, result.answers);
  if (normalized.unmatched) warnings.push(`${normalized.unmatched} bacaan tidak dapat dipasangkan secara pasti dengan nomor/jenis soal pada naskah.`);
  const items = questions.map((question): GradedAnswer => {
    const matches = normalized.matches.get(question.id) || [];
    const entry = matches.length === 1 && result.multipleStudents !== true ? matches[0] : null;
    const answer = text(entry?.answer) || (matches.length > 1 && result.multipleStudents !== true ? matches.map((candidate) => candidate.answer).filter(Boolean).join(' | ').slice(0, 12000) : '');
    const pageNumbers = Array.isArray(entry?.pageNumbers) ? [...new Set<number>(entry.pageNumbers.filter((n: unknown) => Number.isInteger(n) && Number(n) >= 1 && Number(n) <= pageCount))] : [];
    const confidence = typeof entry?.confidence === 'number' && Number.isFinite(entry.confidence) && entry.confidence >= 0 && entry.confidence <= 1 ? entry.confidence : 0;
    const readingStatus = ['answered', 'blank', 'unreadable'].includes(entry?.status) ? entry.status as GradedAnswer['readingStatus'] : 'unreadable';
    const validReferences = Array.isArray(entry?.pageNumbers) && entry.pageNumbers.every((n: unknown) => Number.isInteger(n) && Number(n) >= 1 && Number(n) <= pageCount);
    const reliable = matches.length === 1 && !entry?.metadataIncomplete && !entry?.contextMismatch && confidence >= 0.85 && validReferences && pageNumbers.length > 0 && readingStatus !== 'unreadable' && (readingStatus === 'blank' ? !answer.trim() : Boolean(answer.trim()));
    const automatic = reliable ? scoreObjective(question, answer, readingStatus === 'blank') : { score: null, reason: matches.length > 1 ? 'AI mengembalikan jawaban ganda untuk butir ini.' : 'Bacaan atau rujukan halaman belum meyakinkan; periksa scan.' };
    const suggested = !options.deferAiEvaluation && typeof entry?.suggestedScore === 'number' && Number.isFinite(entry.suggestedScore) && entry.suggestedScore >= 0 && entry.suggestedScore <= question.maxScore ? round(entry.suggestedScore) : null;
    const aiScorable = reliable && ['shortAnswer', 'essay'].includes(question.type) && automatic.score === null && Boolean(question.expected.trim() || question.type === 'essay' && question.rubric?.some((r) => r.criteria.trim()));
    return { questionId: question.id, originalAnswer: text(entry?.originalAnswer) || answer, answer, readingStatus, confidence, pageNumbers,
      score: automatic.score ?? (aiScorable ? suggested : null), suggestedScore: aiScorable ? suggested : null,
      feedback: `${automatic.reason}${options.deferAiEvaluation && aiScorable ? ' Quick Check menunda evaluasi ini. Gunakan Evaluasi soal ini atau Evaluasi bagian ini untuk menilainya.' : ''}${entry?.contextMismatch ? ' Jenis/nomor pada scan berbeda dari naskah acuan. Pilih kunci yang sesuai; jenis soal tidak diubah otomatis.' : ''}${text(entry?.feedback, options.deferAiEvaluation ? 300 : 2000) ? ` ${text(entry.feedback, options.deferAiEvaluation ? 300 : 2000)}` : ''}`,
      needsReview: !reliable || Boolean(entry?.mappedByNumber) || automatic.score === null || question.type === 'essay', reviewed: false, note: '',
      method: automatic.score !== null ? 'key' : aiScorable && suggested !== null ? 'ai' : 'unresolved' };
  });
  if (items.every((item) => item.score === null)) warnings.push('Belum ada jawaban yang dapat dinilai. Periksa dukungan vision pada model, kualitas scan, kelengkapan halaman, dan kecocokan naskah.');
  return { items, warnings, ...extractScannedIdentity(result) };
}

export function calculateGradingTotals(questions: GradingQuestion[], items: GradedAnswer[], weights: Record<QuestionType, number>): GradingTotals {
  const sections = GRADING_TYPES.map((type) => {
    const group = questions.filter((q) => (q.gradingWeightType || q.type) === type);
    return { type, earned: round(group.reduce((sum, q) => sum + (items.find((i) => i.questionId === q.id)?.score ?? 0), 0)), possible: round(group.reduce((sum, q) => sum + q.maxScore, 0)), weight: weights[type] || 0 };
  }).filter((s) => s.possible > 0);
  const totalWeight = sections.reduce((sum, s) => sum + s.weight, 0);
  const earned = round(sections.reduce((sum, s) => sum + s.earned, 0));
  const possible = round(sections.reduce((sum, s) => sum + s.possible, 0));
  return { sections, earned, possible, provisionalGrade: round(totalWeight ? sections.reduce((sum, s) => sum + s.earned / s.possible * s.weight / totalWeight * 100, 0) : earned / (possible || 1) * 100),
    unresolved: questions.filter((q) => items.find((item) => item.questionId === q.id)?.score == null).length,
    unreviewed: questions.filter((q) => !items.find((item) => item.questionId === q.id)?.reviewed).length };
}

export function gradingSummary(record: GradingRecord): GradingSummary {
  const { id, version, examId, examTitle, studentName, studentNumber, className, status, createdAt, updatedAt, totals } = record;
  return { id, version, examId, examTitle, studentName, studentNumber, className, status, createdAt, updatedAt, totals };
}

/** CSV formula injection protection for names, OCR text and teacher notes. */
export function gradingCsvCell(value: unknown): string {
  const valueText = String(value ?? '');
  const safe = /^[\s\u0000-\u001f]*[=+@-]/.test(valueText) ? `'${valueText}` : valueText;
  return `"${safe.replace(/"/g, '""')}"`;
}
