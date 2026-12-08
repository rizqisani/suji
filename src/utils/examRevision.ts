import { browserStorage } from './workspaceStorage';
import type { ExamPackage } from '../types/exam.ts';
import { REVISION_SECTIONS } from '../types/examRevision.ts';
import { notifyAppStateChanged } from './appStateEvents.ts';
import { loadSavedExams, STORAGE_KEY_EXAMS } from './storage.ts';

/** Ignore persistence timestamps, but compare all actual source data before replacing it. */
export function examRevisionFingerprint(exam: ExamPackage): string {
  const { updatedAt, ...data } = exam;
  const stable = (value: any): any => Array.isArray(value) ? value.map(stable) : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map((key) => [key, stable(value[key])])) : value;
  return JSON.stringify(stable(data));
}
export function revisionCopy(exam: ExamPackage, suffix = 'Revisi AI'): ExamPackage {
  const now = new Date().toISOString();
  return { ...structuredClone(exam), id: `exam-${crypto.randomUUID()}`, createdAt: now, updatedAt: now, examSummary: { ...exam.examSummary, title: `${exam.examSummary.title} (${suffix})` } };
}

/** One localStorage write saves both backup and result, or leaves the bank unchanged on quota failure. */
export function saveExamRevision(source: ExamPackage, revised: ExamPackage, mode: 'copy' | 'replace'): ExamPackage {
  const bank = loadSavedExams();
  let result: ExamPackage, next: ExamPackage[];
  if (mode === 'replace') {
    const latest = bank.find((exam) => exam.id === source.id);
    if (!latest || examRevisionFingerprint(latest) !== examRevisionFingerprint(source)) throw new Error('Naskah asli berubah atau sudah dihapus. Buka ulang Rombak Soal untuk memakai versi terbaru.');
    if (revised.id !== source.id) throw new Error('ID naskah hasil tidak sesuai acuan.');
    const backup = revisionCopy(source, 'Cadangan sebelum rombak AI');
    result = { ...structuredClone(revised), updatedAt: new Date().toISOString() };
    next = [backup, ...bank.map((exam) => exam.id === source.id ? result : exam)];
  } else { result = revisionCopy(revised); next = [result, ...bank]; }
  if (!REVISION_SECTIONS.some((section) => result[section].length)) throw new Error('Naskah hasil kosong.');
  browserStorage.setItem(STORAGE_KEY_EXAMS, JSON.stringify(next));
  notifyAppStateChanged();
  return result;
}
