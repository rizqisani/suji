import type { ExamPackage, MatchingQuestion } from '../types/exam.ts';

type MatchingInput = Pick<MatchingQuestion, 'id' | 'number' | 'instruction' | 'pairs' | 'distractors' | 'numbering'>;
export const MATCHING_GUIDANCE = 'Untuk menjodohkan, satu kelompok berisi beberapa pasangan premise-match yang benar. Setiap premis mendapat satu nomor soal berurutan, misalnya kelompok 17–20 memiliki 4 pasangan. Simpan teks premis/jawaban tanpa awalan nomor atau huruf; aplikasi memberi nomor premis dan mengacak kolom kanan dengan label a, b, c, d secara konsisten dengan kunci. Jumlah menjodohkan pada komposisi adalah jumlah kelompok.';
export function indexToMatchingLetter(index: number): string {
  let label = ''; for (let n = index + 1; n > 0; n = Math.floor((n - 1) / 26)) label = String.fromCharCode(97 + (n - 1) % 26) + label;
  return label;
}
const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];
export function getMatchingNumbering(q: Pick<MatchingQuestion, 'number' | 'pairs' | 'instruction' | 'numbering'>): 'per_pair' | 'group' {
  if (q.numbering) return q.numbering;
  const range = /(\d+)\s*[–—-]\s*(\d+)/.exec(q.instruction || '');
  return range && Number(range[1]) === q.number && Number(range[2]) === q.number + q.pairs.length - 1 ? 'per_pair' : 'group';
}
export const getMatchingSlotCount = (q: Pick<MatchingQuestion, 'number' | 'pairs' | 'instruction' | 'numbering'>) => getMatchingNumbering(q) === 'per_pair' ? Math.max(1, q.pairs.length) : 1;
export const matchingMaxScore = (q: MatchingQuestion) => q.score ?? (getMatchingNumbering(q) === 'per_pair' ? Math.max(1, q.pairs.length) : 4);
export function getMatchingNumberRangeLabel(q: Pick<MatchingQuestion, 'number' | 'pairs' | 'instruction' | 'numbering'>): string {
  const end = q.number + getMatchingSlotCount(q) - 1;
  return end > q.number ? `${q.number}–${end}` : String(q.number);
}

/** Same deterministic shuffle as the supplied repository; no randomness during rendering. */
export function buildMatchingLayout(q: MatchingInput) {
  const perPair = getMatchingNumbering(q) === 'per_pair';
  const pairs = q.pairs || [], distractors = q.distractors || [];
  const choices = [...pairs.map((p, i) => ({ text: p.match, pairIndex: i, isDistractor: false })), ...distractors.map((text) => ({ text, pairIndex: -1, isDistractor: true }))];
  if (perPair) {
    const seed = [q.id || '', pairs.map((p) => `${p.premise}=>${p.match}`).join('|'), distractors.join('|')].join('::');
    let hash = 0x811c9dc5;
    for (let i = 0; i < seed.length; i++) { hash ^= seed.charCodeAt(i); hash = Math.imul(hash, 0x01000193); }
    hash >>>= 0;
    let state = hash;
    const random = () => { state = (state + 0x6d2b79f5) >>> 0; let t = Math.imul(state ^ state >>> 15, 1 | state); t = (t + Math.imul(t ^ t >>> 7, 61 | t)) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
    for (let i = choices.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [choices[i], choices[j]] = [choices[j], choices[i]]; }
    if (pairs.length >= 2 && choices.length >= 2) {
      const monotonic = () => choices.filter((item) => item.pairIndex >= 0).every((item, i) => item.pairIndex === i);
      if (choices.every((item, i) => item.pairIndex === -1 || item.pairIndex === i) || monotonic()) {
        const shift = 1 + hash % (choices.length - 1);
        choices.push(...choices.splice(0, shift));
        if (monotonic()) {
          const first = choices.findIndex((item) => item.pairIndex >= 0);
          let last = choices.length - 1;
          while (last >= 0 && choices[last].pairIndex < 0) last--;
          if (first !== last) [choices[first], choices[last]] = [choices[last], choices[first]];
        }
      }
    }
  }
  const labeled = choices.map((item, i) => ({ ...item, letter: perPair ? indexToMatchingLetter(i) : romans[i] || String(i + 1) }));
  return { perPair, rangeLabel: getMatchingNumberRangeLabel(q), choices: labeled,
    pairAnswers: pairs.map((pair, i) => ({ ...pair, number: q.number + (perPair ? i : 0), premiseLabel: perPair ? String(q.number + i) : indexToMatchingLetter(i), letter: labeled.find((choice) => choice.pairIndex === i)!.letter })) };
}

export function inferImportedMatchingNumbering(matching: MatchingQuestion[], others: { number: number }[]): MatchingQuestion[] {
  return matching.map((q) => {
    if (q.numbering || getMatchingNumbering(q) === 'per_pair') return { ...q, numbering: getMatchingNumbering(q) };
    const end = q.number + q.pairs.length - 1;
    const collision = [...others, ...matching.filter((other) => other !== q)].some((other) => other.number > q.number && other.number <= end);
    return { ...q, numbering: collision ? 'group' : 'per_pair' };
  });
}

export function renumberExamQuestions(exam: ExamPackage, start?: number): ExamPackage {
  const first = Math.min(...[...exam.multipleChoice, ...exam.complexMultipleChoice, ...exam.matching, ...exam.shortAnswer, ...exam.essay].map((q) => q.number).filter((n) => n > 0));
  let number = start ?? (Number.isFinite(first) ? first : 1);
  return { ...exam,
    multipleChoice: exam.multipleChoice.map((q) => ({ ...q, number: number++ })),
    complexMultipleChoice: exam.complexMultipleChoice.map((q) => ({ ...q, number: number++ })),
    matching: exam.matching.map((q) => {
      const numbering = getMatchingNumbering(q), span = getMatchingSlotCount(q);
      const instruction = numbering === 'per_pair' ? q.instruction.replace(/^(\s*(?:Questions?|Soal(?:\s+Nomor)?|Nomor)\s*)(\d+)\s*[–—-]\s*(\d+)/i, (_match, prefix) => `${prefix}${number}–${number + span - 1}`) : q.instruction;
      const next = { ...q, number, numbering, instruction }; number += span; return next;
    }),
    shortAnswer: exam.shortAnswer.map((q) => ({ ...q, number: number++ })),
    essay: exam.essay.map((q) => ({ ...q, number: number++ })),
  };
}
export function getExamQuestionSlotCount(exam: ExamPackage): number {
  return exam.multipleChoice.length + exam.complexMultipleChoice.length + exam.matching.reduce((sum, q) => sum + getMatchingSlotCount(q), 0) + exam.shortAnswer.length + exam.essay.length;
}
export function getNextExamQuestionNumber(exam: ExamPackage): number {
  return Math.max(0, ...[...exam.multipleChoice, ...exam.complexMultipleChoice, ...exam.shortAnswer, ...exam.essay].map((q) => q.number), ...exam.matching.map((q) => q.number + getMatchingSlotCount(q) - 1)) + 1;
}
