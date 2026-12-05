import type { QuestionType } from '../types/exam.ts';

export const CHOICE_FORMATS = [
  { id: 'pg_standard', type: 'multipleChoice', subVariant: 'standard', label: 'Pilihan Ganda Biasa (1 Jawaban)', hint: '4 atau 5 opsi A–D/E', input: 'options' },
  { id: 'pg_true_false', type: 'multipleChoice', subVariant: 'true_false', label: 'Pilihan Ganda True / False (T/F Tunggal)', hint: '2 opsi True/False atau Benar/Salah', input: 'options' },
  { id: 'pg_association', type: 'multipleChoice', subVariant: 'association', label: 'PG Asosiasi (Pernyataan 1, 2, 3, 4)', hint: 'Kombinasi nomor dalam opsi A–E', input: 'options' },
  { id: 'pg_cause_effect', type: 'multipleChoice', subVariant: 'cause_effect', label: 'PG Hubungan Sebab–Akibat (Pernyataan–Alasan)', hint: 'Analisis pernyataan dan alasan', input: 'options' },
  { id: 'pgk_multi_select', type: 'complexMultipleChoice', subVariant: 'multi_select', label: 'PG Kompleks: Multi-Pilih Centang', hint: 'Dapat memilih lebih dari satu opsi', input: 'options' },
  { id: 'pgk_benar_salah', type: 'complexMultipleChoice', subVariant: 'benar_salah', label: 'PG Kompleks: Tabel Benar / Salah (B / S)', hint: 'Tabel ceklist tiap pernyataan', input: 'statements' },
  { id: 'pgk_true_false', type: 'complexMultipleChoice', subVariant: 'true_false', label: 'PG Kompleks: Tabel True / False (T / F)', hint: 'Tabel ceklist kolom True / False', input: 'statements' },
  { id: 'pgk_ya_tidak', type: 'complexMultipleChoice', subVariant: 'binary_table', label: 'PG Kompleks: Tabel Ya / Tidak (Y / T)', hint: 'Tabel penilaian per pernyataan', input: 'statements' },
  { id: 'pgk_setuju_tidak', type: 'complexMultipleChoice', subVariant: 'binary_table', label: 'PG Kompleks: Tabel Setuju / Tidak Setuju', hint: 'Tabel evaluasi sikap/opini', input: 'statements' },
  { id: 'pgk_fakta_opini', type: 'complexMultipleChoice', subVariant: 'binary_table', label: 'PG Kompleks: Tabel Fakta / Opini', hint: 'Tabel fakta dan opini', input: 'statements' },
  { id: 'pgk_custom', type: 'complexMultipleChoice', subVariant: 'binary_table', label: 'PG Kompleks: Tabel Label Khusus', hint: 'Dua label sesuai naskah', input: 'statements' },
] as const;

export type ChoiceFormatId = typeof CHOICE_FORMATS[number]['id'];
export type GeneratorFormatId = ChoiceFormatId | 'matching' | 'shortAnswer' | 'essay';
export const GENERATOR_FORMAT_OPTIONS: { id: GeneratorFormatId; type: QuestionType; subVariant: string; label: string; hint: string }[] = [
  ...CHOICE_FORMATS.filter((format) => !['pgk_fakta_opini', 'pgk_custom'].includes(format.id)).map((format) => ({ ...format,
    subVariant: format.id === 'pgk_ya_tidak' ? 'ya_tidak' : format.id === 'pgk_setuju_tidak' ? 'setuju_tidak' : format.subVariant })),
  { id: 'matching', type: 'matching', subVariant: 'matching', label: 'Menjodohkan (Matching)', hint: 'Pasangan kolom kiri, kanan & pengecoh' },
  { id: 'shortAnswer', type: 'shortAnswer', subVariant: 'shortAnswer', label: 'Isian Singkat', hint: 'Jawaban kata kunci / angka pasti' },
  { id: 'essay', type: 'essay', subVariant: 'essay', label: 'Uraian / Essay', hint: 'Soal uraian + rubrik penskoran' },
];
