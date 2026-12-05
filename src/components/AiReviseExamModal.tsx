import React, { useEffect, useRef, useState } from 'react';
import { Loader2, Sparkles, X } from 'lucide-react';
import type { ExamPackage, QuestionType } from '../types/exam.ts';
import { REVISION_LABELS, REVISION_SECTIONS, type ExamRevisionRequest, type ExamRevisionResult, type RevisionQuestion } from '../types/examRevision.ts';
import { fetchWithAiGateway, parseApiResponse } from '../utils/apiHelper.ts';
import { examRevisionFingerprint } from '../utils/examRevision.ts';
import { buildMatchingLayout, getExamQuestionSlotCount, getMatchingNumberRangeLabel, matchingMaxScore } from '../utils/matchingLayout.ts';
import { cmcMaxScore, multiSelectRubric } from '../utils/multiSelectScoring.ts';
import { resolveStatementLabels } from '../utils/questionHelpers.ts';
import { MathText } from './MathText.tsx';

const PRESETS = [
  ['Perbaiki mutu', 'Perbaiki bahasa yang ambigu, kualitas pengecoh, kunci, pembahasan dan indikator. Pertahankan soal yang sudah baik, jenis soal dan jumlahnya.'],
  ['Tingkatkan HOTS', 'Revisi soal dalam cakupan menjadi lebih kontekstual dan berbasis penalaran C4–C6. Gunakan stimulus yang relevan dan lengkapi pembahasan serta indikator. Pertahankan jenis dan jumlah soal.'],
  ['Variasi baru', 'Tulis ulang semua soal dalam cakupan menjadi variasi baru dengan topik, kompetensi, jenis soal dan tingkat kesulitan setara. Perbarui kunci, pembahasan dan rubrik agar sesuai.'],
  ['Tambah sesuai target', 'Tambahkan soal untuk memenuhi target jumlah. Pertahankan seluruh soal lama yang sudah baik; soal tambahan mengikuti materi, jenis soal, kelas dan kurikulum naskah.'],
  ['Kurangi sesuai target', 'Kurangi soal hingga target jumlah dengan memilih butir paling berkualitas dan cakupan materi yang proporsional. Pertahankan isi soal terpilih yang sudah baik.'],
] as const;

export function RevisionQuestionPreview({ section, item }: { section: QuestionType; item?: RevisionQuestion }) {
  if (!item) return <p className="text-slate-500">—</p>;
  const q = item as any;
  const formula = (value: string) => <MathText text={value} />;
  const matching = section === 'matching' ? buildMatchingLayout(q) : null;
  const labels = section === 'complexMultipleChoice' ? resolveStatementLabels(q) : null;
  const maximum = section === 'complexMultipleChoice' ? cmcMaxScore(q) : section === 'matching' ? matchingMaxScore(q) : q.score;
  return <div className="space-y-2 whitespace-pre-wrap break-words text-sm text-slate-800">
    {q.stimulus && <div className="rounded bg-slate-100 p-2">{formula(q.stimulus)}</div>}
    <p className="font-semibold">{formula(q.question || q.instruction)}</p>
    {q.options?.map((o: any) => <p key={o.key}><strong>{o.key}.</strong> {formula(o.text)}</p>)}
    {q.statements?.map((s: any, i: number) => <p key={i}>{i + 1}. {formula(s.statement)} → <strong>{s.isCorrect ? labels?.positive : labels?.negative}</strong></p>)}
    {matching && <>
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <div>{matching.pairAnswers.map((p, i) => <p key={i}>{p.premiseLabel}. {formula(p.premise)}</p>)}</div>
        <div>{matching.choices.map((c) => <p key={c.letter}>{c.letter}. {formula(c.text)}</p>)}</div>
      </div>
      <p className="text-emerald-800">Kunci: {matching.pairAnswers.map((p) => `${p.premiseLabel} → ${p.letter}`).join('; ')}</p>
    </>}
    {q.correctAnswer !== undefined && <p className="text-emerald-800"><strong>Kunci:</strong> {formula(Array.isArray(q.correctAnswer) ? q.correctAnswer.join(', ') : q.correctAnswer)}</p>}
    {!!q.acceptedAnswers?.length && <p>Variasi diterima: {formula(q.acceptedAnswers.join(' / '))}</p>}
    {q.expectedAnswer && <div><strong>Jawaban acuan:</strong> {formula(q.expectedAnswer)}</div>}
    {q.scoringRubric?.map((r: any, i: number) => <p key={i}>{formula(r.criteria)} — {r.points} poin</p>)}
    {section === 'complexMultipleChoice' && q.options?.length > 0 && <p className="text-emerald-800">{multiSelectRubric(q)}</p>}
    {maximum !== undefined && <p>Skor maksimum: <strong>{maximum}</strong></p>}
    {q.explanation && <p><strong>Pembahasan:</strong> {formula(q.explanation)}</p>}
    {(q.indicator || q.cognitiveLevel || q.materialScope) && <p className="text-slate-600">{formula([q.cognitiveLevel, q.materialScope, q.indicator].filter(Boolean).join(' · '))}</p>}
  </div>;
}

export function AiReviseExamModal({ exam, onClose, onSave }: {
  exam: ExamPackage; onClose: () => void;
  onSave: (source: ExamPackage, revised: ExamPackage, mode: 'copy' | 'replace') => void;
}) {
  const [source] = useState(() => structuredClone(exam));
  const [scope, setScope] = useState<ExamRevisionRequest['scope']>('all');
  const [section, setSection] = useState<QuestionType>('multipleChoice');
  const [selected, setSelected] = useState<string[]>([]);
  const [targets, setTargets] = useState<Partial<Record<QuestionType, string>>>({});
  const [instruction, setInstruction] = useState('');
  const [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [preview, setPreview] = useState<ExamRevisionResult | null>(null);
  const [showKept, setShowKept] = useState(false), [allowReplace, setAllowReplace] = useState(false);
  const controller = useRef<AbortController | null>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const stale = examRevisionFingerprint(exam) !== examRevisionFingerprint(source);
  const visibleSections = scope === 'section' ? [section] : REVISION_SECTIONS;
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    dialog.current?.focus();
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { event.preventDefault(); closeRef.current(); }
      if (event.key === 'Tab') {
        const focusable = [...(dialog.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select:not(:disabled), textarea:not(:disabled), summary, [tabindex="0"]') || [])].filter((element) => element.getClientRects().length);
        const first = focusable[0], last = focusable.at(-1);
        if (event.shiftKey && (document.activeElement === first || document.activeElement === dialog.current)) { event.preventDefault(); last?.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first?.focus(); }
      }
    };
    document.addEventListener('keydown', handleKey);
    return () => { document.removeEventListener('keydown', handleKey); controller.current?.abort(); previous?.focus(); };
  }, []);

  const clearPreview = () => { setPreview(null); setAllowReplace(false); setError(''); };
  const cancel = () => { controller.current?.abort(); controller.current = null; setBusy(false); setError('Proses dibatalkan. Naskah asli tetap tersimpan.'); };
  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); clearPreview();
    if (stale) return setError('Naskah acuan berubah. Tutup lalu buka kembali fitur ini.');
    if (scope === 'questions' && !selected.length) return setError('Pilih minimal satu soal.');
    const targetCounts: Partial<Record<QuestionType, number>> = {};
    for (const s of visibleSections) if (scope !== 'questions' && targets[s]?.trim()) {
      const count = Number(targets[s]);
      if (!Number.isInteger(count) || count < 0 || count > 100) return setError('Target jumlah harus bilangan bulat 0–100.');
      targetCounts[s] = count;
    }
    if (!instruction.trim() && !Object.keys(targetCounts).length) return setError('Tulis instruksi, pilih preset, atau tentukan target jumlah.');
    const active = new AbortController(); controller.current = active; setBusy(true);
    try {
      const response = await fetchWithAiGateway('/api/revise-exam-ai', { method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: active.signal,
        body: JSON.stringify({ exam: source, scope, section, questionIds: selected, targetCounts, instruction: instruction.trim() || 'Sesuaikan jumlah tiap bagian dengan target. Pertahankan soal lama yang baik dan lengkapi kekurangannya.' } satisfies ExamRevisionRequest) });
      const result = await parseApiResponse<ExamRevisionResult>(response);
      if (controller.current === active) setPreview(result);
    } catch (reason) { if (controller.current === active) setError(reason instanceof Error ? reason.message : 'Rombak soal gagal.'); }
    finally { if (controller.current === active) { controller.current = null; setBusy(false); } }
  };
  const save = (mode: 'copy' | 'replace') => {
    if (!preview || stale || (mode === 'replace' && !allowReplace)) return;
    try { onSave(source, preview.exam, mode); onClose(); }
    catch (reason) { setError(reason instanceof Error ? reason.message : 'Hasil tidak dapat disimpan.'); }
  };
  const numberLabel = (s: QuestionType, q: any) => s === 'matching' ? getMatchingNumberRangeLabel(q) : String(q.number);
  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-2 sm:p-4">
    <div ref={dialog} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="revise-exam-title" className="flex max-h-[95dvh] w-full max-w-6xl flex-col overflow-hidden rounded-xl bg-white shadow-xl outline-none">
      <header className="flex items-center justify-between gap-3 border-b bg-indigo-50 px-4 py-3">
        <div><h2 id="revise-exam-title" className="font-bold text-indigo-950">Rombak Soal AI</h2><p className="text-xs text-slate-600">{source.examSummary.title}</p></div>
        <button type="button" onClick={onClose} aria-label="Tutup rombak soal" className="rounded p-2 hover:bg-indigo-100"><X className="h-5 w-5" /></button>
      </header>
      <form onSubmit={submit} className="min-h-0 overflow-y-auto p-3 sm:p-4">
        <p className="mb-3 text-sm text-slate-600">Tinjau perubahan sebelum menyimpan. Identitas ujian, kop, dan bobot bagian dipertahankan. Riwayat pemeriksaan siswa tetap memakai naskah acuan tersimpannya.</p>
        {stale && <p role="alert" className="mb-3 rounded bg-amber-50 p-2 text-amber-900">Naskah acuan telah berubah. Tutup dan buka kembali untuk memakai versi terbaru.</p>}
        <fieldset disabled={busy || stale} onChange={clearPreview} className="space-y-3 disabled:opacity-60">
          <div className="flex flex-wrap items-end gap-3">
            <label className="text-sm">Cakupan<select aria-label="Cakupan perombakan" value={scope} onChange={(e) => { setScope(e.target.value as typeof scope); setTargets({}); }} className="mt-1 block rounded border p-2"><option value="all">Seluruh naskah</option><option value="section">Satu bagian</option><option value="questions">Soal tertentu</option></select></label>
            {scope === 'section' && <label className="text-sm">Bagian<select aria-label="Bagian perombakan" value={section} onChange={(e) => { setSection(e.target.value as QuestionType); setTargets({}); }} className="mt-1 block rounded border p-2">{REVISION_SECTIONS.map((s) => <option key={s} value={s}>{REVISION_LABELS[s]}</option>)}</select></label>}
          </div>
          {scope === 'questions' && <div className="max-h-48 overflow-y-auto rounded border p-2">
            {REVISION_SECTIONS.map((s) => <div key={s}><p className="my-1 text-xs font-bold text-slate-500">{REVISION_LABELS[s]}</p>{source[s].map((q: any) => <label key={q.id} className="flex items-start gap-2 py-1 text-sm"><input type="checkbox" checked={selected.includes(q.id)} onChange={(e) => setSelected((ids) => e.target.checked ? [...ids, q.id] : ids.filter((id) => id !== q.id))} className="mt-1" /><span>No. {numberLabel(s, q)} · <MathText text={q.question || q.instruction} /></span></label>)}</div>)}
          </div>}
          <div className="flex flex-wrap gap-2">{PRESETS.map(([label, prompt]) => <button key={label} type="button" onClick={() => { clearPreview(); setInstruction(prompt); }} className="rounded border px-2 py-1 text-xs font-semibold text-indigo-800 hover:bg-indigo-50">{label}</button>)}</div>
          <label className="block text-sm font-semibold">Instruksi perombakan<textarea aria-label="Instruksi perombakan" value={instruction} onChange={(e) => setInstruction(e.target.value)} maxLength={10000} rows={3} placeholder="Contoh: Perbaiki pengecoh yang terlalu mudah dan pertahankan soal yang sudah baik." className="mt-1 w-full rounded border p-2 font-normal" /></label>
          {scope !== 'questions' && <details className="rounded border p-2"><summary className="cursor-pointer text-sm font-semibold">Target jumlah per bagian (opsional)</summary><p className="my-2 text-xs text-slate-500">Kosong = jumlah tetap. Isi 0 untuk mengosongkan bagian. Menjodohkan dihitung per kelompok; nomor pasangan tetap ditampilkan pada naskah.</p><div className="grid grid-cols-2 gap-2 sm:grid-cols-5">{visibleSections.map((s) => <label key={s} className="text-xs">{REVISION_LABELS[s]} · saat ini {source[s].length}<input type="number" min={0} max={100} step={1} aria-label={`Target ${REVISION_LABELS[s]}`} value={targets[s] ?? ''} onChange={(e) => setTargets((v) => ({ ...v, [s]: e.target.value }))} placeholder={String(source[s].length)} className="mt-1 w-full rounded border p-2" /></label>)}</div></details>}
          <button type="submit" className="flex items-center gap-2 rounded bg-indigo-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-50"><Sparkles className="h-4 w-4" />Proses dan tinjau perubahan</button>
        </fieldset>
        {busy && <div role="status" className="my-3 flex flex-wrap items-center gap-2 text-sm text-indigo-800"><Loader2 className="h-4 w-4 animate-spin" />AI sedang menyiapkan revisi… <button type="button" onClick={cancel} className="rounded border px-2 py-1">Batalkan proses</button></div>}
        {preview && <section aria-label="Pratinjau perombakan" className="mt-4 space-y-3 border-t pt-3">
          <h3 className="font-bold">Tinjau hasil sebelum menyimpan</h3><p className="text-sm">{preview.revisionSummary}</p>
          <div className="flex flex-wrap gap-2 text-xs">{REVISION_SECTIONS.map((s) => <span key={s} className="rounded bg-slate-100 px-2 py-1">{REVISION_LABELS[s]}: {source[s].length} → {preview.exam[s].length}</span>)}<span className="rounded bg-indigo-50 px-2 py-1">Total nomor: {getExamQuestionSlotCount(source)} → {getExamQuestionSlotCount(preview.exam)}</span></div>
          <p className="text-xs text-slate-600">{preview.changes.filter((c) => c.action === 'revised').length} direvisi · {preview.changes.filter((c) => c.action === 'added').length} ditambah · {preview.changes.filter((c) => c.action === 'removed').length} dihapus · {preview.changes.filter((c) => c.action === 'kept').length} dipertahankan. Perubahan jumlah dapat menggeser nomor berikutnya.</p>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={showKept} onChange={(e) => setShowKept(e.target.checked)} />Tampilkan juga soal yang dipertahankan</label>
          {preview.changes.filter((c) => showKept || c.action !== 'kept').map((change, index) => <details key={`${change.section}-${change.before?.id || change.after?.id}`} open={index === 0} className="rounded border p-2">
            <summary className="cursor-pointer text-sm font-semibold">{REVISION_LABELS[change.section]} · No. {numberLabel(change.section, change.before || change.after)} · {{ kept: 'Dipertahankan', revised: 'Direvisi', added: 'Ditambah', removed: 'Dihapus' }[change.action]}</summary>
            <div className="mt-2 grid gap-3 md:grid-cols-2"><div className="min-w-0 rounded bg-slate-50 p-2"><p className="mb-2 text-xs font-bold text-slate-500">SEBELUM</p><RevisionQuestionPreview section={change.section} item={change.before} /></div><div className="min-w-0 rounded bg-emerald-50/60 p-2"><p className="mb-2 text-xs font-bold text-emerald-800">SESUDAH {change.after ? `· No. ${numberLabel(change.section, change.after)}` : ''}</p><RevisionQuestionPreview section={change.section} item={change.after} /></div></div>
          </details>)}
        </section>}
        {error && <p role="alert" className="mt-3 rounded border border-red-200 bg-red-50 p-2 text-sm text-red-800">{error}</p>}
      </form>
      {preview && <footer className="shrink-0 space-y-2 border-t bg-white p-3">
        <label className="flex items-start gap-2 text-xs text-slate-600"><input type="checkbox" checked={allowReplace} onChange={(e) => setAllowReplace(e.target.checked)} className="mt-0.5" />Saya sudah meninjau hasil dan ingin mengganti naskah ini. Cadangan naskah asli akan ditambahkan ke Bank Soal.</label>
        <div className="flex flex-wrap justify-end gap-2"><button type="button" onClick={() => save('replace')} disabled={!allowReplace || stale} className="rounded border px-3 py-2 text-sm disabled:opacity-40">Terapkan ke naskah ini + cadangan</button><button type="button" onClick={() => save('copy')} disabled={stale} className="rounded bg-indigo-700 px-3 py-2 text-sm font-semibold text-white disabled:opacity-40">Simpan sebagai naskah baru</button></div>
      </footer>}
    </div>
  </div>;
}
