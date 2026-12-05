import type { ComplexMultipleChoiceItem, MultiSelectScoring } from '../types/exam.ts';
import { getCmcCorrectList } from './questionHelpers.ts';

export const DEFAULT_MULTI_SELECT_SCORING: MultiSelectScoring = 'per_correct_capped';
export const MULTI_SELECT_GUIDANCE = 'PG kompleks multi-pilih: wajib ada minimal satu opsi pengecoh (salah); jangan jadikan semua opsi sebagai kunci benar. Buat minimal dua kunci benar, lebih sedikit dari jumlah opsi. Cantumkan jumlah pilihan yang harus dipilih pada petunjuk setiap butir, misalnya "Pilih 2 jawaban yang benar". Rubrik: satu poin untuk setiap pilihan benar; pilihan salah tidak menambah poin; bila jumlah pilihan siswa melebihi jumlah kunci benar, skor seluruh butir nol. Skor maksimum sama dengan jumlah kunci benar.';

export function isMultiSelectScoring(value: unknown): value is MultiSelectScoring {
  return value === 'per_correct_capped' || value === 'exact_match';
}
export function isMultiSelect(item: Pick<ComplexMultipleChoiceItem, 'options' | 'statements'>): boolean {
  return Boolean(item.options?.length && !item.statements?.length);
}
export function multiSelectKeyProblem(options: { key: string }[], keys: string[], minimum = 1): string {
  const available = options.map((option) => option.key.trim().toUpperCase());
  if (options.length < 2 || new Set(available).size !== available.length || available.some((key) => !key)) return 'Opsi PG kompleks harus terisi dan memiliki kode yang berbeda.';
  if (keys.length < minimum || new Set(keys).size !== keys.length || keys.some((key) => !available.includes(key))) return `Kunci PG kompleks harus berisi minimal ${minimum} opsi yang tersedia tanpa duplikat.`;
  if (keys.length >= options.length) return 'PG kompleks multi-pilih wajib memiliki minimal satu opsi pengecoh. Semua opsi tidak boleh menjadi kunci benar.';
  return '';
}
export function cmcMaxScore(item: ComplexMultipleChoiceItem): number {
  return isMultiSelect(item) && (item.multiSelectScoring || DEFAULT_MULTI_SELECT_SCORING) === 'per_correct_capped'
    ? getCmcCorrectList(item.correctAnswer).length : item.score ?? 3;
}
export function multiSelectRubric(item: ComplexMultipleChoiceItem): string {
  if (!isMultiSelect(item)) return '';
  const count = getCmcCorrectList(item.correctAnswer).length;
  const problem = multiSelectKeyProblem(item.options!, getCmcCorrectList(item.correctAnswer));
  if (problem) return `Kunci perlu diperbaiki: ${problem}`;
  return (item.multiSelectScoring || DEFAULT_MULTI_SELECT_SCORING) === 'per_correct_capped'
    ? `Pilih ${count} jawaban benar. Setiap pilihan benar bernilai 1 poin; pilihan salah 0 poin. Lebih dari ${count} pilihan: skor 0. Skor maksimum ${count}.`
    : `Pilih ${count} jawaban benar. Skor ${cmcMaxScore(item)} hanya jika seluruh pilihan tepat tanpa tambahan; selain itu 0.`;
}

export function cmcScoringGuidance(items: ComplexMultipleChoiceItem[], fallback = ''): string {
  const multi = items.filter(isMultiSelect);
  if (!multi.length) return fallback;
  return [...multi.map((item) => `No. ${item.number}: ${multiSelectRubric(item)}`),
    ...(items.some((item) => item.statements?.length) ? ['Tabel pernyataan: skor proporsional untuk setiap pernyataan yang benar, sesuai skor maksimum butir.'] : [])].join('\n');
}
/** Used on generated output: reject invalid keys instead of guessing which key to remove. */
export function prepareGeneratedMultiSelect<T extends ComplexMultipleChoiceItem>(item: T): T {
  if (!isMultiSelect(item)) return item;
  const keys = getCmcCorrectList(item.correctAnswer);
  const problem = multiSelectKeyProblem(item.options!, keys, 2);
  if (problem) throw new Error(`Soal PG kompleks ${item.number || ''} hasil AI belum valid: ${problem} Buat ulang soal tersebut.`);
  return { ...item, correctAnswer: keys, score: keys.length, multiSelectScoring: DEFAULT_MULTI_SELECT_SCORING };
}
