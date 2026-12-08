import React, { useEffect, useRef, useState } from 'react';
import { Camera, Upload, RotateCw, Trash2, ArrowUp, ArrowDown, ScanLine, Loader2, Save, CheckCircle2, FileDown, Printer, Plus, RefreshCw, AlertTriangle, ZoomIn, ZoomOut } from 'lucide-react';
import type { ExamPackage, QuestionType } from '../types/exam';
import type { AnswerSheetPage, GradedAnswer, GradingQuestion, GradingRecord, GradingSummary } from '../types/grading';
import { choiceDefinitionKey, choiceFormatLabel, convertChoiceAnswer, getChoiceFormat, isChoiceQuestion, gradingMultiSelectRubric } from '../utils/gradingChoice';
import { GradingChoiceEditor } from './GradingChoiceEditor';
import { QUESTION_TYPE_LABELS, SHEET_LIMITS } from '../types/grading';
import { buildGradingQuestions, calculateGradingTotals, gradingCsvCell, gradingSummary, scoreObjective, GRADING_TYPES, gradingQuestionNumberLabel } from '../utils/grading';
import { prepareAnswerSheetFiles, rotateAnswerSheetPage } from '../utils/answerSheetFiles';
import { fetchWithAiGateway, loadAiGatewayConfig, parseApiResponse } from '../utils/apiHelper';
import { normalizeGradingAnswerForEditing } from '../utils/gradingAnswers';
import { formatMatchingAnswer, matchingGradingPresentation } from '../utils/gradingMatching';
import { visionModelError } from '../utils/visionModel';
import { GradingAnswerInput } from './GradingAnswerInput';
import { ResizableGradingPanels } from './ResizableGradingPanels';
import { QuickCheckTable } from './QuickCheckTable';
import { needsQuickReview, quickCheckProgress } from '../utils/quickCheck';
import { printElementDirectly } from '../utils/printPdf';
import { MathText } from './MathText';
import type { MultiSelectScoring } from '../types/exam';

const button = 'min-h-8 inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50';
const field = 'min-h-8 w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-sm text-slate-900';
const dateText = (value: string) => new Date(value).toLocaleString('id-ID');

function downloadCsv(rows: unknown[][], name: string) {
  const blob = new Blob(['\uFEFF', rows.map((row) => row.map(gradingCsvCell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function GradingWorkspace({ exam, onDirtyChange, initialRecord, onOpenDashboard }: { exam: ExamPackage; onDirtyChange?: (dirty: boolean) => void; initialRecord?: GradingRecord | null; onOpenDashboard?: () => void }) {
  const [pages, setPages] = useState<AnswerSheetPage[]>([]);
  const [record, setRecord] = useState<GradingRecord | null>(null);
  const [history, setHistory] = useState<GradingSummary[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [identity, setIdentity] = useState({ studentName: '', studentNumber: '', className: '' });
  const [operation, setOperation] = useState('');
  const [evaluationScope, setEvaluationScope] = useState('');
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [dirty, setDirty] = useState(false);
  const [selectedPage, setSelectedPage] = useState(0);
  const [zoom, setZoom] = useState(1);
  const [onlyReview, setOnlyReview] = useState(false);
  const [onlyAttention, setOnlyAttention] = useState(false);
  const [checkMode, setCheckMode] = useState<'quick' | 'complete'>('quick');
  const [viewMode, setViewMode] = useState<'quick' | 'cards'>('cards');
  const [selectedQuestionId, setSelectedQuestionId] = useState<string | null>(null);
  const [multiSelectScoring, setMultiSelectScoring] = useState<'source' | MultiSelectScoring>('source');
  const abort = useRef<AbortController | null>(null);
  const upload = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const mounted = useRef(true);
  const workspaceElement = useRef<HTMLDivElement>(null);
  const detailCard = useRef<HTMLElement | null>(null);
  const savedQuestions = useRef<GradingQuestion[]>([]);
  const busy = Boolean(operation);
  const sourcePages = record?.pages || pages;
  const totals = record ? calculateGradingTotals(record.questions, record.items, record.weights) : null;
  const final = record?.status === 'final' && !dirty;
  const pendingDefinitions = record?.questions.filter((question) => {
    const original = savedQuestions.current.find((q) => q.id === question.id);
    return original && isChoiceQuestion(question) && choiceDefinitionKey(question) !== choiceDefinitionKey(original);
  }) || [];
  const gateway = loadAiGatewayConfig();
  const visionProblem = visionModelError(gateway?.visionModel || gateway?.model);
  const matchingViews = new Map(record?.questions.map((question) => [question.id, matchingGradingPresentation(question, exam.matching.find((source) => `matching:${source.id}` === question.id))]) || []);
  const sourceExplanations = new Map<string, string | undefined>(GRADING_TYPES.flatMap((type) => exam[type].map((q) => [`${type}:${q.id}`, 'explanation' in q ? q.explanation : undefined] as const)));
  const displayQuestion = (question: GradingQuestion) => matchingViews.get(question.id)?.question || question;
  const displayAnswer = (question: GradingQuestion, answer: string) => formatMatchingAnswer(displayQuestion(question), matchingViews.get(question.id)?.toDisplayAnswer(answer) ?? answer);
  const quickProgress = record ? quickCheckProgress(record.questions, record.items) : null;
  const incompleteQuick = Boolean(record && (record.checkMode === 'quick' || viewMode === 'quick') && totals?.unresolved);
  let examProblem = '';
  try { buildGradingQuestions(exam, multiSelectScoring === 'source' ? undefined : multiSelectScoring); } catch (e) { examProblem = (e as Error).message; }

  async function refreshHistory(offset = 0) {
    const response = await fetch(`/api/grading-records?examId=${encodeURIComponent(exam.id)}&offset=${offset}`);
    const result = await parseApiResponse<{ records: GradingSummary[]; hasMore: boolean }>(response);
    if (!mounted.current) return;
    setHistory((current) => offset ? [...current, ...result.records] : result.records);
    setHasMore(result.hasMore);
  }

  useEffect(() => {
    mounted.current = true;
    refreshHistory().catch((e) => { if (mounted.current) setError(e.message); });
    return () => { mounted.current = false; abort.current?.abort(); };
  }, [exam.id]);
  useEffect(() => { if (initialRecord) showRecord(initialRecord); }, [initialRecord?.id]);
  useEffect(() => { onDirtyChange?.(dirty || pages.length > 0 || busy); }, [dirty, pages.length, busy, onDirtyChange]);
  useEffect(() => { if (record?.id) workspaceElement.current?.scrollIntoView({ block: 'start' }); }, [record?.id]);
  useEffect(() => { if (selectedQuestionId) detailCard.current?.scrollIntoView({ block: 'start', behavior: 'smooth' }); }, [selectedQuestionId, viewMode]);
  useEffect(() => {
    const handler = (event: BeforeUnloadEvent) => { if (dirty || pages.length || busy) { event.preventDefault(); event.returnValue = ''; } };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [dirty, pages.length, busy]);

  function showRecord(next: GradingRecord, preserveView = false) {
    if (record?.id !== next.id) { setViewMode(next.checkMode === 'quick' ? 'quick' : 'cards'); setSelectedQuestionId(null); setOnlyAttention(false); }
    savedQuestions.current = structuredClone(next.questions);
    let repaired = false;
    const items = next.items.map((item) => {
      const question = next.questions.find((q) => q.id === item.questionId)!;
      if (preserveView || next.checkMode || item.method !== 'teacher' || item.score !== null || !item.answer.trim() || !isChoiceQuestion(question)) return item;
      const result = scoreObjective(question, item.answer);
      if (result.score === null) return item;
      repaired = true;
      return { ...item, score: result.score, reviewed: false, needsReview: true, feedback: result.reason };
    });
    setRecord(repaired ? { ...next, items, status: 'draft', totals: calculateGradingTotals(next.questions, items, next.weights) } : next);
    setPages([]); setDirty(repaired);
    if (!preserveView) { setSelectedPage(0); setZoom(1); setOnlyReview(false); }
    setHistory((current) => [gradingSummary(next), ...current.filter((s) => s.id !== next.id)]);
  }
  function updateRecord(update: (current: GradingRecord) => GradingRecord) {
    setRecord((current) => current ? { ...update(current), status: 'draft' } : current);
    setDirty(true); setNotice('');
  }
  function updateItem(questionId: string, patch: Partial<GradedAnswer>) {
    updateRecord((current) => ({ ...current, items: current.items.map((item) => item.questionId === questionId ? { ...item, ...patch, ...(patch.answer !== undefined && patch.answer !== item.answer || patch.score !== undefined && patch.score !== item.score ? { aiExplanation: undefined } : {}) } : item) }));
  }
  function changeAnswer(questionId: string, value: string, blank = false) {
    const stored = record?.questions.find((q) => q.id === questionId); if (!stored) return;
    const question = displayQuestion(stored), displayedAnswer = normalizeGradingAnswerForEditing(question, value);
    const answer = matchingViews.get(questionId)?.toStoredAnswer(displayedAnswer) ?? displayedAnswer;
    const automatic = scoreObjective(question, displayedAnswer, blank);
    updateItem(questionId, { answer, score: automatic.score, suggestedScore: null, reviewed: false, method: 'teacher', needsReview: true, confirmedBlank: blank, feedback: automatic.reason });
  }
  function openQuestion(questionId: string) {
    setSelectedQuestionId(questionId);
    const page = record?.items.find((item) => item.questionId === questionId)?.pageNumbers[0];
    if (page) setSelectedPage(page - 1);
  }
  function updateChoiceDefinition(updated: GradingQuestion) {
    updateRecord((current) => {
      const previous = current.questions.find((q) => q.id === updated.id)!;
      return { ...current, questions: current.questions.map((q) => q.id === updated.id ? updated : q), items: current.items.map((item) => {
        if (item.questionId !== updated.id) return item;
        const answer = convertChoiceAnswer(previous, updated, item.answer);
        const score = scoreObjective(updated, answer, item.confirmedBlank === true && !answer.trim());
        return { ...item, aiExplanation: undefined, answer, score: score.score, reviewed: false, needsReview: true, method: 'teacher', suggestedScore: null, feedback: `Format/kunci diperbarui guru. ${score.reason}` };
      }) };
    });
  }
  function newStudent() {
    if ((dirty || pages.length) && !window.confirm('Perubahan yang belum disimpan dan halaman unggahan akan ditutup. Lanjutkan ke siswa baru?')) return;
    setRecord(null); setPages([]); setDirty(false); setIdentity({ studentName: '', studentNumber: '', className: '' });
    setError(''); setNotice(''); setSelectedPage(0); setZoom(1);
    setSelectedQuestionId(null); setOnlyAttention(false);
  }
  async function run(label: string, action: () => Promise<void>) {
    if (busy) return;
    setOperation(label); setError(''); setNotice('');
    try { await action(); }
    catch (e) {
      if (mounted.current) {
        const message = (e as Error).name === 'AbortError' ? ['evaluating', 'discussing'].includes(label) ? 'Proses dibatalkan. Perubahan yang sudah disimpan tetap tersedia; muat ulang hasil bila perlu.' : 'Proses dibatalkan. Halaman yang sudah disiapkan tetap tersedia.' : (e as Error).message;
        const recovery = label === 'analyzing' && (e as Error).name !== 'AbortError'
          ? record ? ' Hasil dan tinjauan yang sudah tersimpan tidak ditimpa. Anda dapat melanjutkan peninjauan manual atau mencoba baca ulang nanti.'
            : ' Halaman unggahan tetap tersedia selama tampilan ini terbuka. Anda dapat memilih Mulai peninjauan manual untuk menyimpan scan dan mengisi jawaban tanpa AI.'
          : '';
        setError(message + recovery);
      }
    }
    finally { if (mounted.current) { setOperation(''); setProgress(''); } }
  }
  async function addFiles(files: File[]) {
    await run('preparing', async () => {
      abort.current = new AbortController();
      const prepared = await prepareAnswerSheetFiles(files, pages, setProgress, abort.current.signal);
      if (mounted.current) { setPages(prepared); setSelectedPage(pages.length); }
    });
  }
  async function analyze(manual = false) {
    await run('analyzing', async () => {
      abort.current = new AbortController();
      setProgress(checkMode === 'quick' ? 'Quick Check sedang membaca jawaban. Skor objektif dicocokkan dari kunci; evaluasi uraian dilakukan setelahnya…' : 'AI sedang membaca halaman dan mencocokkan jawaban. Proses dapat memerlukan beberapa menit…');
      const response = await fetchWithAiGateway('/api/grade-answer-sheet', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ exam, pages, ...identity, manual, checkMode, multiSelectScoring: multiSelectScoring === 'source' ? undefined : multiSelectScoring }), signal: abort.current.signal });
      const result = await parseApiResponse<{ record: GradingRecord }>(response);
      if (!mounted.current) return;
      showRecord(result.record); setNotice('Hasil awal dan gambar halaman sudah disimpan. Tinjau jawaban sebelum mengesahkan nilai.');
    });
  }
  async function reread() {
    if (!record) return;
    await run('analyzing', async () => {
      abort.current = new AbortController();
      setProgress('Membaca ulang scan dengan model vision. Tinjauan guru yang sudah disimpan dipertahankan…');
      const result = await parseApiResponse<{ record: GradingRecord }>(await fetchWithAiGateway(`/api/grading-records/${record.id}/reread`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: record.version }), signal: abort.current.signal }));
      if (mounted.current) { showRecord(result.record); setNotice('Pembacaan ulang tersimpan. Identitas yang berhasil terbaca mengisi kolom kosong; isian dan tinjauan guru dipertahankan.'); }
    });
  }
  async function persistReview(current: GradingRecord, finalize: boolean): Promise<GradingRecord> {
    const questionEdits = pendingDefinitions.map((q) => ({ questionId: q.id, format: getChoiceFormat(q), expected: q.expected, statementAnswers: q.statements?.map((statement) => statement.correct), labels: q.statementLabels, multiSelectScoring: q.multiSelectScoring }));
    const response = await fetch(`/api/grading-records/${current.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: current.version, studentName: current.studentName, studentNumber: current.studentNumber, className: current.className, items: current.items, questionEdits, finalize }) });
    return (await parseApiResponse<{ record: GradingRecord }>(response)).record;
  }
  async function save(finalize: boolean) {
    if (!record) return;
    await run('saving', async () => {
      const next = await persistReview(record, finalize);
      if (!mounted.current) return;
      showRecord(next, true); setNotice(finalize ? 'Nilai akhir telah disahkan dan disimpan.' : pendingDefinitions.length ? 'Format dan kunci tersimpan. Tinjau ulang butir yang berubah sebelum mengesahkan nilai.' : 'Tinjauan tersimpan sebagai draf.');
    });
  }
  async function evaluateSelection(selection: { section: QuestionType } | { questionIds: string[] }, label: string, scope: string) {
    if (!record || busy) return;
    await run('evaluating', async () => {
      abort.current = new AbortController();
      const signal = abort.current.signal;
      setEvaluationScope(scope);
      try {
        let current = record;
        if (dirty) {
          setProgress('Menyimpan jawaban, rubrik, dan tinjauan terbaru sebelum evaluasi…');
          current = await persistReview(current, false);
          if (!mounted.current) return;
          showRecord(current, true);
        }
        signal.throwIfAborted();
        setProgress(`Mengevaluasi ${label} berdasarkan jawaban pada kartu dan rubrik tersimpan…`);
        const response = await fetchWithAiGateway(`/api/grading-records/${current.id}/evaluate`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: current.version, ...selection }), signal });
        const result = await parseApiResponse<{ record: GradingRecord }>(response);
        if (!mounted.current) return;
        showRecord(result.record, true);
        setNotice(`Evaluasi ${label} selesai dan tersimpan sebagai draf. Tinjau skor serta alasan pada butir yang dievaluasi sebelum mengesahkan nilai.`);
      } finally { if (mounted.current) setEvaluationScope(''); }
    });
  }
  async function openRecord(id: string) {
    if (dirty && !window.confirm('Tinjauan belum disimpan. Buka hasil lain dan abaikan perubahan ini?')) return;
    if (pages.length && !window.confirm('Halaman unggahan belum diperiksa. Tutup unggahan dan buka hasil tersimpan?')) return;
    await run('loading', async () => {
      const result = await parseApiResponse<{ record: GradingRecord }>(await fetch(`/api/grading-records/${id}`));
      if (mounted.current) showRecord(result.record);
    });
  }
  async function explainQuestion(questionId: string) {
    if (!record || busy) return;
    await run('discussing', async () => {
      abort.current = new AbortController();
      let current = record;
      if (dirty) { current = await persistReview(current, false); if (!mounted.current) return; showRecord(current, true); }
      setProgress('Membuat pembahasan untuk soal yang dipilih. Skor dan tinjauan tidak diubah…');
      const result = await parseApiResponse<{ record: GradingRecord }>(await fetchWithAiGateway(`/api/grading-records/${current.id}/explanation`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: current.version, questionId }), signal: abort.current.signal }));
      if (mounted.current) { showRecord(result.record, true); setNotice('Pembahasan AI tersimpan. Skor dan tinjauan tidak diubah.'); }
    });
  }
  function studentCsv() {
    if (!record || !totals) return;
    downloadCsv([
      ['Nama', record.studentName, 'Nomor peserta', record.studentNumber, 'Kelas', record.className],
      ['Naskah', record.examTitle, 'Status', final ? 'Final' : 'Draf / sementara', 'Nilai 0–100', incompleteQuick ? 'Belum lengkap' : totals.provisionalGrade],
      ['Nomor', 'Jenis', 'Jawaban terbaca AI', 'Jawaban setelah tinjauan', 'Kunci', 'Skor', 'Maksimal', 'Ditinjau', 'Catatan guru'],
      ...record.questions.map((q) => { const item = record.items.find((i) => i.questionId === q.id)!;
        return [gradingQuestionNumberLabel(displayQuestion(q)), QUESTION_TYPE_LABELS[q.type], displayAnswer(q, item.originalAnswer), displayAnswer(q, item.answer), formatMatchingAnswer(displayQuestion(q), displayQuestion(q).expected), item.score ?? 'Belum dinilai', q.maxScore, item.reviewed ? 'Ya' : 'Belum', item.note]; }),
    ], `Pemeriksaan_${record.studentName.replace(/[^\p{L}\p{N}_-]/gu, '_') || 'Siswa'}.csv`);
  }
  const filtered = record?.questions.filter((q) => {
    const item = record.items.find((i) => i.questionId === q.id)!;
    return (!onlyReview || !item.reviewed) && (!onlyAttention || needsQuickReview(item));
  }).map(displayQuestion) || [];
  const evaluationSections = GRADING_TYPES.map((type) => ({ type, questions: filtered.filter((question) => question.type === type) })).filter((section) => section.questions.length);
  const selectedQuestion = record?.questions.find((q) => q.id === selectedQuestionId);
  const cardSections = viewMode === 'quick' ? selectedQuestion ? [{ type: selectedQuestion.type, questions: [displayQuestion(selectedQuestion)] }] : [] : evaluationSections;
  const displayItems = record?.items.map((item) => ({ ...item, answer: matchingViews.get(item.questionId)?.toDisplayAnswer(item.answer) ?? item.answer })) || [];
  function nextAttention() {
    const queue = filtered.filter((q) => needsQuickReview(record!.items.find((item) => item.questionId === q.id)!));
    if (!queue.length) return;
    const index = queue.findIndex((q) => q.id === selectedQuestionId);
    openQuestion(queue[(index + 1) % queue.length].id);
  }
  const idValues = record || identity;
  const referenceQuestions = record?.questions || (() => { try { return buildGradingQuestions(exam, multiSelectScoring === 'source' ? undefined : multiSelectScoring); } catch { return []; } })();
  const referenceSummary = Object.entries(QUESTION_TYPE_LABELS).map(([type, label]) => { const count = referenceQuestions.filter((q) => q.type === type).length; return count ? `${count} ${label}${type === 'multipleChoice' ? ' (satu jawaban)' : ''}` : ''; }).filter(Boolean).join(' · ');
  const reviewActions = record && totals && <>
    <button type="button" className={button} disabled={busy || !dirty} onClick={() => void save(false)}><Save size={15} /> Simpan tinjauan</button>
    <button type="button" className={`${button} !border-emerald-700 !bg-emerald-700 !text-white`} disabled={busy || Boolean(totals.unreviewed || totals.unresolved || !record.studentName.trim()) || final} onClick={() => void save(true)}><CheckCircle2 size={15} /> Sahkan nilai akhir</button>
  </>;

  return <div ref={workspaceElement} className="space-y-3">
    <header className="flex flex-wrap items-start justify-between gap-2">
      <div><div className="mb-1 text-xs font-bold uppercase tracking-widest text-indigo-600">Penilaian siswa</div>
        <h1 className="text-2xl font-bold text-slate-900">Pemeriksaan Jawaban</h1>
        <p className="mt-1 text-sm text-slate-600">{exam.examSummary.subject} · {exam.examSummary.grade}</p></div>
      <div className="flex flex-wrap gap-2">{onOpenDashboard && <button className={button} disabled={busy} onClick={onOpenDashboard}>Rekap penilaian</button>}<button className={button} disabled={busy} onClick={newStudent}><Plus size={15} /> Siswa baru</button></div>
    </header>
    {error && <div role="alert" className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800"><AlertTriangle size={18} className="shrink-0" />{error}</div>}
    {notice && <div role="status" className="rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-800">{notice}</div>}
    {busy && <div role="status" aria-live="polite" className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-900"><Loader2 className="animate-spin" size={20} /><span className="flex-1">{progress || 'Memproses…'}</span>{['preparing', 'analyzing', 'evaluating', 'discussing'].includes(operation) && <button className={button} onClick={() => abort.current?.abort()}>Batalkan</button>}</div>}

    <section className="rounded-2xl border border-slate-200 bg-white p-3">
      <div className="mb-2 flex items-center justify-between gap-2"><h2 className="font-bold text-slate-900">{record ? 'Identitas siswa' : '1. Siapkan lembar jawaban satu siswa'}</h2>{dirty && <span className="text-xs font-semibold text-amber-700">Belum disimpan</span>}</div>
      <p className="mb-2 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600"><strong>Acuan kunci:</strong> {referenceSummary}. Pastikan nomor, jenis soal, dan paket pada scan sesuai. Pilih naskah yang benar melalui Bank Soal bila berbeda.</p>
      <div className="grid gap-2 sm:grid-cols-3">
        {([{ key: 'studentName', label: 'Nama siswa', placeholder: 'Diisi dari scan jika dikosongkan', max: 200 }, { key: 'studentNumber', label: 'Nomor peserta / absen', placeholder: 'Diisi otomatis dari scan', max: 100 }, { key: 'className', label: 'Kelas / rombel', placeholder: 'Diisi otomatis dari scan', max: 100 }] as const).map(({ key, label, placeholder, max }) => <label key={key} className="block text-xs font-semibold text-slate-600">{label}<input className={`${field} mt-1`} maxLength={max} value={idValues[key]} disabled={busy} placeholder={placeholder}
          onChange={(event) => record ? updateRecord((current) => ({ ...current, [key]: event.target.value })) : setIdentity({ ...identity, [key]: event.target.value })} /></label>)}
      </div>
      <p className="mt-1.5 text-xs text-slate-500">Nama, nomor peserta, dan kelas yang terbaca dari scan langsung diisikan. Kolom yang telah diisi guru dipertahankan dan tetap dapat disunting.</p>
      {!record && <>
        <fieldset disabled={busy} className="mt-2 grid gap-2 rounded-lg border border-indigo-100 bg-indigo-50/50 p-2 sm:grid-cols-2">
          <legend className="px-1 text-xs font-semibold text-indigo-900">Mode pemeriksaan scan</legend>
          <label className="flex items-start gap-2 rounded-lg bg-white p-2 text-xs text-slate-700"><input type="radio" name="check-mode" value="quick" checked={checkMode === 'quick'} onChange={() => setCheckMode('quick')} /><span><strong>Quick Check</strong><span className="block mt-1">Baca jawaban, hitung skor objektif, tampilkan tabel. Uraian dievaluasi saat diperlukan; detail semua soal tetap tersedia.</span></span></label>
          <label className="flex items-start gap-2 rounded-lg bg-white p-2 text-xs text-slate-700"><input type="radio" name="check-mode" value="complete" checked={checkMode === 'complete'} onChange={() => setCheckMode('complete')} /><span><strong>Pemeriksaan lengkap</strong><span className="block mt-1">Baca scan dan minta usulan skor uraian sekaligus. Hasil dibuka sebagai kartu lengkap.</span></span></label>
        </fieldset>
        {exam.complexMultipleChoice.some((q) => q.options?.length && !q.statements?.length) && <div className="mt-2.5 rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm text-slate-700">
          <label className="block font-semibold">Rubrik PG kompleks multi-pilih sebelum pemeriksaan<select aria-label="Rubrik PG kompleks sebelum pemeriksaan" className={`${field} mt-2`} disabled={busy} value={multiSelectScoring} onChange={(event) => setMultiSelectScoring(event.target.value as 'source' | MultiSelectScoring)}>
            <option value="source">Ikuti rubrik pada kunci naskah</option><option value="per_correct_capped">1 poin per pilihan benar; kelebihan pilihan = 0</option><option value="exact_match">Skor penuh hanya jika semua tepat</option>
          </select></label>
          <p className="mt-2 text-xs">Aturan dan kunci ini disimpan bersama hasil siswa. Naskah tanpa rubrik memakai 1 poin per pilihan benar; batas pilihan mengikuti jumlah kunci.</p>
          <details className="mt-2 text-xs"><summary className="cursor-pointer font-semibold">Lihat rubrik dan skor maksimum per nomor</summary>{referenceQuestions.filter((q) => getChoiceFormat(q) === 'pgk_multi_select' && isChoiceQuestion(q)).map((q) => <p key={q.id} className="mt-2">No. {q.number}: {gradingMultiSelectRubric(q)}</p>)}</details>
        </div>}
        {visionProblem && <p role="alert" className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{visionProblem}</p>}
        <div className="mt-2.5 rounded-xl border-2 border-dashed border-indigo-200 bg-indigo-50/40 p-4 text-center">
          <Upload className="mx-auto mb-2 text-indigo-600" size={27} /><p className="font-semibold text-slate-800">Pilih PDF scan atau foto lembar jawaban</p>
          <p className="mt-1 text-xs leading-relaxed text-slate-500">Satu siswa per pemeriksaan. Maksimal {SHEET_LIMITS.maxPages} halaman, 25 MB per berkas. PDF beberapa halaman atau beberapa foto dapat digabung.</p>
          <div className="mt-2.5 flex flex-wrap justify-center gap-2"><button className={button} disabled={busy} onClick={() => upload.current?.click()}><Upload size={15} /> Pilih PDF / gambar</button><button className={button} disabled={busy} onClick={() => camera.current?.click()}><Camera size={15} /> Potret halaman</button></div>
          <input ref={upload} className="sr-only" aria-label="Unggah PDF atau foto jawaban" type="file" multiple accept="application/pdf,image/jpeg,image/png,image/webp,image/gif,image/bmp,image/avif" onChange={(event) => { const files = Array.from(event.target.files || []); event.target.value = ''; if (files.length) void addFiles(files); }} />
          <input ref={camera} className="sr-only" aria-label="Potret lembar jawaban" type="file" accept="image/*" capture="environment" onChange={(event) => { const files = Array.from(event.target.files || []); event.target.value = ''; if (files.length) void addFiles(files); }} />
        </div>
        <p className="mt-2 text-xs leading-relaxed text-slate-500">Gunakan foto terang, tegak, dan tidak terpotong. Saat Anda menekan Periksa, gambar dikirim ke Gemini atau AI Gateway yang dikonfigurasi; pilih model yang mendukung gambar (vision). Hasil serta gambar disimpan di database aplikasi.</p>
        <details className="mt-2 text-xs text-slate-600"><summary className="cursor-pointer font-semibold">Aturan penskoran</summary><p className="mt-2 leading-relaxed">PG satu-jawaban mendapat skor penuh jika tepat. PG multi-pilih mengikuti rubrik tersimpan: poin per pilihan benar dengan batas jumlah pilihan, atau semua harus tepat. Tabel PG kompleks dan menjodohkan mendapat skor proporsional per bagian. Isian yang sesuai kunci dicocokkan langsung; isian alternatif dan uraian memakai usulan AI untuk ditinjau. Nilai 0–100 mengikuti bobot bagian pada Pedoman Penskoran; bobot bagian yang tersedia dinormalisasi. Jika seluruh bobot nol, digunakan perbandingan total poin. Sesuaikan skor manual bila aturan sekolah berbeda; instruksi penskoran bebas dalam teks tidak mengubah aturan otomatis.</p></details>
        {examProblem && <p className="mt-2 text-sm text-red-700">{examProblem}</p>}
        <button className={`${button} mt-2.5 !border-indigo-700 !bg-indigo-700 !text-white hover:!bg-indigo-800`} disabled={busy || !pages.length || Boolean(examProblem) || Boolean(visionProblem)} onClick={() => void analyze()}><ScanLine size={17} /> {checkMode === 'quick' ? 'Quick Check' : 'Periksa lengkap'} {pages.length ? `${pages.length} halaman` : 'jawaban'} dengan AI</button>
        <button className={`${button} ml-2 mt-2.5`} disabled={busy || !pages.length || Boolean(examProblem)} onClick={() => void analyze(true)}>Mulai peninjauan manual</button>
      </>}
    </section>

    {sourcePages.length > 0 && <ResizableGradingPanels enabled={Boolean(record && totals)}>
      <section className={`min-w-0 rounded-2xl border border-slate-200 bg-white p-3 ${record ? 'xl:sticky xl:top-4' : ''}`}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold text-slate-900">{record ? 'Scan sumber' : '2. Periksa urutan dan arah halaman'}</h2><span className="text-xs text-slate-500">{sourcePages.length} halaman</span></div>
        {sourcePages[selectedPage] && <div role="group" aria-label="Kontrol zoom scan" className="sticky top-2 z-10 mb-2 grid grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
          <button type="button" aria-label="Perkecil scan" title="Perkecil scan" className={`${button} min-h-10 min-w-10 !justify-center !p-2`} disabled={zoom <= 0.5} onClick={() => setZoom((current) => Math.max(0.5, current - 0.25))}><ZoomOut size={18} /></button>
          <label className="min-w-0 text-xs text-slate-600"><span className="flex items-center justify-between gap-2"><span>Zoom</span><output aria-live="polite" aria-label="Persentase zoom scan" className="font-semibold tabular-nums text-slate-900">{Math.round(zoom * 100)}%</output></span><input aria-label="Perbesar scan" className="block min-h-6 w-full min-w-0 cursor-pointer accent-indigo-600" type="range" min="0.5" max="2.5" step="0.25" value={zoom} onChange={(event) => setZoom(Number(event.target.value))} /></label>
          <button type="button" aria-label="Perbesar scan satu langkah" title="Perbesar scan" className={`${button} min-h-10 min-w-10 !justify-center !p-2`} disabled={zoom >= 2.5} onClick={() => setZoom((current) => Math.min(2.5, current + 0.25))}><ZoomIn size={18} /></button>
          <button type="button" aria-label="Kembalikan zoom ke 100 persen" title="Kembalikan zoom ke 100%" className={`${button} min-h-10 !justify-center !px-2`} disabled={zoom === 1} onClick={() => setZoom(1)}>Reset</button>
        </div>}
        <div className="mb-2 flex gap-2 overflow-x-auto pb-2">{sourcePages.map((page, index) => <button key={page.id} title={page.name} className={`shrink-0 rounded-lg border-2 p-1 text-xs ${selectedPage === index ? 'border-indigo-600 bg-indigo-50' : 'border-slate-200'}`} onClick={() => setSelectedPage(index)}><img src={page.dataUrl} alt={`Halaman ${index + 1}`} className="h-14 w-10 object-contain" /><span>{index + 1}</span></button>)}</div>
        {sourcePages[selectedPage] && <>
          <p className="mb-2 truncate text-xs text-slate-500" title={sourcePages[selectedPage].name}>{sourcePages[selectedPage].name}</p>
          <div className="max-h-[65vh] overflow-auto rounded-lg border border-slate-200 bg-slate-100"><img src={sourcePages[selectedPage].dataUrl} alt={`Scan lembar jawaban halaman ${selectedPage + 1}`} className="block max-w-none" style={{ width: `${zoom * 100}%` }} /></div>
          {!record && <div className="mt-2 flex flex-wrap items-center gap-2"><button title="Putar halaman 90 derajat" className={button} disabled={busy} onClick={() => void run('rotating', async () => { const rotated = await rotateAnswerSheetPage(pages[selectedPage]); setPages((current) => current.map((p, i) => i === selectedPage ? rotated : p)); })}><RotateCw size={15} /></button>
              {[{ offset: -1, Icon: ArrowUp, label: 'Majukan halaman' }, { offset: 1, Icon: ArrowDown, label: 'Mundurkan halaman' }].map(({ offset, Icon, label }) => <button key={label} title={label} className={button} disabled={busy || selectedPage + offset < 0 || selectedPage + offset >= pages.length} onClick={() => { const next = [...pages]; [next[selectedPage], next[selectedPage + offset]] = [next[selectedPage + offset], next[selectedPage]]; setPages(next); setSelectedPage(selectedPage + offset); }}><Icon size={15} /></button>)}
              <button title="Hapus halaman unggahan" className={`${button} !text-red-600`} disabled={busy} onClick={() => { setPages((current) => current.filter((_, i) => i !== selectedPage)); setSelectedPage(Math.max(0, selectedPage - 1)); }}><Trash2 size={15} /></button>
          </div>}
        </>}
      </section>

      {record && totals && <section className="min-w-0 space-y-3">
        <div className="rounded-2xl border border-slate-200 bg-white p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold text-slate-900">3. Tinjau dan sahkan hasil</h2><span className={`rounded-full px-2 py-1 text-xs font-bold ${final ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>{final ? 'Nilai final' : 'Draf · perlu tinjauan'}</span></div>
          <div className="my-2.5 grid grid-cols-3 gap-2"><div className="rounded-xl bg-indigo-50 p-3"><div className="text-xs text-indigo-700">{incompleteQuick ? 'Poin objektif · belum lengkap' : final ? 'Nilai akhir' : 'Nilai sementara'}</div><div className="mt-1 text-2xl font-bold text-indigo-950">{incompleteQuick ? quickProgress?.objectiveEarned : totals.provisionalGrade}<span className="text-xs font-normal">{incompleteQuick ? ` / ${quickProgress?.objectivePossible}` : ' / 100'}</span></div></div><div className="rounded-xl bg-slate-50 p-3"><div className="text-xs text-slate-500">Belum ditinjau</div><div className="mt-1 text-2xl font-bold">{totals.unreviewed}</div></div><div className="rounded-xl bg-slate-50 p-3"><div className="text-xs text-slate-500">Belum ada skor</div><div className="mt-1 text-2xl font-bold">{totals.unresolved}</div></div></div>
          <p className="text-xs leading-relaxed text-slate-500">Poin {totals.earned} dari {totals.possible}. Butir tanpa skor belum menyumbang poin pada nilai sementara. Keyakinan bacaan adalah perkiraan AI. Hasil memakai salinan kunci saat diperiksa, sehingga perubahan kunci naskah berikutnya tidak mengubah riwayat.</p>
          {visionProblem && <p role="alert" className="mt-2 rounded-lg bg-amber-50 p-3 text-xs text-amber-900">{visionProblem}</p>}
          <button className={`${button} mt-2`} disabled={busy || dirty || Boolean(visionProblem)} onClick={() => void reread()}><ScanLine size={15} /> Baca ulang scan dengan AI</button>
          {dirty && <p className="mt-1 text-xs text-slate-500">Simpan tinjauan sebelum membaca ulang scan.</p>}
          {record.warnings.map((warning, index) => <p key={index} className="mt-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">{warning}</p>)}
          <div className="mt-2.5 flex flex-wrap gap-2">{reviewActions}</div>
          <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t pt-3"><label className="text-xs text-slate-600"><input type="checkbox" checked={onlyReview} onChange={(event) => setOnlyReview(event.target.checked)} className="mr-1.5" /> Hanya yang belum ditinjau</label><button className="text-xs font-semibold text-indigo-700 disabled:opacity-50" disabled={busy || !record.items.some((item) => !item.reviewed && !item.needsReview && item.score !== null)} onClick={() => updateRecord((current) => ({ ...current, items: current.items.map((item) => !item.needsReview && item.score !== null ? { ...item, reviewed: true } : item) }))}>Tandai bacaan jelas sesuai kunci sudah ditinjau</button></div>
        </div>

        <div role="group" aria-label="Tampilan hasil pemeriksaan" className="flex flex-wrap items-center gap-2">
          <button type="button" className={`${button} ${viewMode === 'quick' ? '!border-indigo-600 !bg-indigo-50 !text-indigo-800' : ''}`} aria-pressed={viewMode === 'quick'} onClick={() => setViewMode('quick')}>Tampilan cepat</button>
          <button type="button" className={`${button} ${viewMode === 'cards' ? '!border-indigo-600 !bg-indigo-50 !text-indigo-800' : ''}`} aria-pressed={viewMode === 'cards'} onClick={() => setViewMode('cards')}>Kartu lengkap</button>
          <label className="text-xs text-slate-600"><input type="checkbox" className="mr-1" checked={onlyAttention} onChange={(event) => setOnlyAttention(event.target.checked)} /> Hanya yang perlu diperiksa</label>
        </div>
        {viewMode === 'quick' && <>
          <QuickCheckTable questions={filtered} allQuestions={record.questions.map(displayQuestion)} items={displayItems} busy={busy} selectedId={selectedQuestionId} pendingDefinitionIds={new Set(pendingDefinitions.map((q) => q.id))}
            onAnswer={changeAnswer} onReviewed={(id, reviewed) => updateItem(id, { reviewed })} onDetail={openQuestion} onNextAttention={nextAttention} />
          {evaluationSections.length > 0 && <div className="flex flex-wrap gap-2" aria-label="Evaluasi bagian dari tabel cepat">{evaluationSections.map((section) => <button key={section.type} type="button" className={button} disabled={busy} onClick={() => void evaluateSelection({ questionIds: section.questions.map((q) => q.id) }, `bagian ${QUESTION_TYPE_LABELS[section.type]}`, `section:${section.type}`)}>Evaluasi {QUESTION_TYPE_LABELS[section.type]}</button>)}</div>}
          {selectedQuestion && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-indigo-50 p-2 text-xs text-indigo-900"><strong>Detail soal {gradingQuestionNumberLabel(displayQuestion(selectedQuestion))}</strong><button type="button" className={button} onClick={() => setSelectedQuestionId(null)}>Tutup detail</button></div>}
        </>}
        {filtered.length === 0 && <p className="rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">Tidak ada butir yang cocok dengan filter. Tampilkan semua soal atau simpan tinjauan.</p>}
        {evaluationSections.length > 0 && <p className="text-xs text-slate-500">Evaluasi memakai jawaban yang tampil pada kartu dan rubrik tersimpan. Perubahan terbaru disimpan otomatis terlebih dahulu. Dengan filter aktif, evaluasi bagian hanya mencakup soal yang ditampilkan.</p>}
        {cardSections.map((section) => <section key={section.type} aria-label={`Bagian ${QUESTION_TYPE_LABELS[section.type]}`} className="space-y-3">
          {viewMode === 'cards' && <>
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-indigo-100 bg-indigo-50 p-3">
            <div><h3 className="font-bold text-indigo-950">{QUESTION_TYPE_LABELS[section.type]}</h3><p className="text-xs text-indigo-700">{section.questions.length} soal{onlyReview ? ' yang belum ditinjau' : ''}</p></div>
            <button type="button" aria-label={`Evaluasi bagian ${QUESTION_TYPE_LABELS[section.type]}`} className={`${button} !border-indigo-300 !text-indigo-800`} disabled={busy} onClick={() => void evaluateSelection(onlyReview || onlyAttention ? { questionIds: section.questions.map((q) => q.id) } : { section: section.type }, `bagian ${QUESTION_TYPE_LABELS[section.type]}`, `section:${section.type}`)}>{evaluationScope === `section:${section.type}` ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}{evaluationScope === `section:${section.type}` ? 'Mengevaluasi…' : 'Evaluasi bagian ini'}</button>
          </div>
          </>}
          {section.questions.map((question) => { const item = record.items.find((i) => i.questionId === question.id)!; const pendingDefinition = pendingDefinitions.some((q) => q.id === question.id); return <article key={question.id} ref={question.id === selectedQuestionId ? detailCard : undefined} className={`rounded-2xl border bg-white p-3 ${item.reviewed ? 'border-emerald-200' : item.needsReview ? 'border-amber-300' : 'border-slate-200'}`}>
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-slate-900">No. {gradingQuestionNumberLabel(question)} <span className="font-normal text-slate-500">· {isChoiceQuestion(question) ? choiceFormatLabel(question) : QUESTION_TYPE_LABELS[question.type]}</span></h3><span className={`text-xs font-semibold ${item.reviewed ? 'text-emerald-700' : 'text-amber-700'}`}>{item.reviewed ? 'Sudah ditinjau' : item.needsReview ? 'Perlu tinjauan khusus' : 'Cocokkan dengan scan'}</span></div>
          <p className="whitespace-pre-wrap text-sm text-slate-800"><MathText text={question.text} /></p>
          <details className="mt-2 rounded-lg bg-slate-50 p-2 text-xs text-slate-600"><summary className="cursor-pointer font-semibold">Kunci, opsi, dan rubrik acuan</summary><div className="mt-2 space-y-1 whitespace-pre-wrap">{question.stimulus && <p><MathText text={question.stimulus} /></p>}<p><strong>Kunci: </strong><MathText text={formatMatchingAnswer(question, question.expected) || '(belum tersedia)'} /></p>{question.options?.map((option) => <p key={option.key}>{option.key}. <MathText text={option.text} /></p>)}{question.statements?.map((statement, i) => <p key={i}>{i + 1}. <MathText text={statement.text} /></p>)}{question.pairs?.map((pair, i) => <p key={i}>{question.matchingNumbers?.[i] ?? String.fromCharCode(65 + i)}. <MathText text={pair.premise} /> → {question.matchingChoiceLabels?.[question.choices?.indexOf(pair.match) ?? -1] && `${question.matchingChoiceLabels[question.choices!.indexOf(pair.match)]}. `}<MathText text={pair.match} /></p>)}{question.rubric?.map((criterion, i) => <p key={i}><MathText text={criterion.criteria} /> ({criterion.points} poin rubrik)</p>)}{question.accepted.length > 1 && <p>Variasi: <MathText text={question.accepted.join(' / ')} /></p>}</div></details>
          <div className="my-2 flex flex-wrap items-center gap-2 text-xs text-slate-500"><span>{item.readingStatus === 'unreadable' ? 'Bacaan tidak pasti' : item.readingStatus === 'blank' ? 'Terbaca kosong' : `Keyakinan bacaan AI ${Math.round(item.confidence * 100)}%`}</span>{item.pageNumbers.map((n) => <button key={n} className="font-semibold text-indigo-700 underline" onClick={() => setSelectedPage(n - 1)}>Halaman {n}</button>)}</div>
          {isChoiceQuestion(question) && <GradingChoiceEditor question={question} disabled={busy} onApply={updateChoiceDefinition} />}
          {pendingDefinition && <p role="status" className="mt-2 rounded-lg bg-indigo-50 p-2 text-xs text-indigo-800">Format/kunci berubah. Simpan tinjauan terlebih dahulu, lalu tinjau kembali skor butir ini.</p>}
          <GradingAnswerInput question={question} value={matchingViews.get(question.id)?.toDisplayAnswer(item.answer) ?? item.answer} disabled={busy} blank={!item.answer && (item.confirmedBlank === true || item.readingStatus === 'blank' && item.method !== 'teacher')} onChange={(value, blank = false) => changeAnswer(question.id, value, blank)} />
          {(question.explanation || sourceExplanations.get(question.id)) && <details open={viewMode === 'quick'} className="mt-2 rounded-lg border border-indigo-100 bg-indigo-50/40 p-2 text-sm text-slate-700"><summary className="cursor-pointer text-xs font-semibold text-indigo-900">Pembahasan naskah{!question.explanation ? ' saat ini' : ''}</summary><div className="mt-2 whitespace-pre-wrap"><MathText text={question.explanation || sourceExplanations.get(question.id)} /></div></details>}
          {item.aiExplanation && <div className="mt-2 rounded-lg bg-blue-50 p-2 text-sm text-slate-800"><p className="mb-1 text-xs font-semibold text-blue-900">Pembahasan AI · tinjau kesesuaiannya dengan kunci</p><div className="whitespace-pre-wrap"><MathText text={item.aiExplanation} /></div></div>}
          <button type="button" aria-label={`Pembahasan AI soal ${gradingQuestionNumberLabel(question)}`} className={`${button} mt-2`} disabled={busy || !question.expected.trim() && !question.rubric?.length} onClick={() => void explainQuestion(question.id)}>{item.aiExplanation ? 'Perbarui pembahasan AI' : 'Buat pembahasan AI'}</button>
          <div className="mt-2 flex flex-wrap items-center gap-2"><button type="button" aria-label={`Evaluasi soal nomor ${question.number} ${QUESTION_TYPE_LABELS[question.type]}`} className={`${button} !border-indigo-300 !text-indigo-800`} disabled={busy} onClick={() => void evaluateSelection({ questionIds: [question.id] }, `soal nomor ${question.number}`, question.id)}>{evaluationScope === question.id ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}{evaluationScope === question.id ? 'Mengevaluasi…' : 'Evaluasi soal ini'}</button><span className="text-xs text-slate-500">Menilai jawaban pada kartu; transkripsi tetap dipertahankan.</span></div>
          <p className="mt-2 whitespace-pre-wrap text-xs leading-relaxed text-slate-500"><MathText text={item.feedback} /></p>
          {item.suggestedScore !== null && <p className="mt-1 text-xs font-semibold text-amber-700">Usulan AI: {item.suggestedScore} / {question.maxScore} · verifikasi dengan rubrik.</p>}
          <div className="mt-2 flex flex-wrap items-end gap-2"><label className="block text-xs font-semibold text-slate-600">Skor (0–{question.maxScore})<input aria-label={`Skor ${QUESTION_TYPE_LABELS[question.type]} nomor ${question.number}`} className={`${field} mt-1 max-w-32`} type="number" min={0} max={question.maxScore} step="0.01" value={item.score ?? ''} disabled={busy} onChange={(event) => {
            const score = event.target.value === '' ? null : Number(event.target.value);
            if (score === null || Number.isFinite(score) && score >= 0 && score <= question.maxScore) updateItem(question.id, { score, reviewed: false, method: 'teacher' });
          }} /></label><label className="mb-2 flex items-center gap-2 text-xs font-semibold text-slate-700"><input type="checkbox" checked={item.reviewed} disabled={busy || item.score === null || pendingDefinition} onChange={(event) => updateItem(question.id, { reviewed: event.target.checked })} /> Sudah saya tinjau</label></div>
          <label className="mt-2 block text-xs text-slate-600">Catatan guru<input className={`${field} mt-1`} maxLength={2000} value={item.note} disabled={busy} placeholder="Alasan koreksi atau umpan balik untuk siswa" onChange={(event) => updateItem(question.id, { note: event.target.value })} /></label>
          {item.originalAnswer !== item.answer && <p className="mt-2 whitespace-pre-wrap text-xs text-slate-400">Bacaan awal AI: {displayAnswer(question, item.originalAnswer) || '(kosong)'}</p>}
        </article>; })}
        </section>)}
        <footer aria-label="Tindakan akhir pemeriksaan" className="no-print rounded-2xl border border-slate-200 bg-white p-3">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-900">{final ? 'Nilai akhir sudah disahkan' : 'Simpan atau sahkan hasil pemeriksaan'}</p>
            <p className="text-sm font-bold text-indigo-900">{incompleteQuick ? `Nilai belum lengkap · ${totals.unresolved} butir belum dinilai` : `${final ? 'Nilai akhir' : 'Nilai sementara'}: ${totals.provisionalGrade} / 100`}</p>
          </div>
          <p className="mb-2 text-xs text-slate-500">{totals.unreviewed || totals.unresolved ? `${totals.unreviewed} butir belum ditinjau · ${totals.unresolved} butir belum memiliki skor.` : !record.studentName.trim() ? 'Lengkapi nama siswa sebelum mengesahkan nilai akhir.' : final ? 'Hasil pemeriksaan telah tersimpan sebagai nilai final.' : 'Seluruh butir sudah ditinjau dan memiliki skor. Nilai siap disahkan.'}</p>
          <div className="flex flex-wrap gap-2">{reviewActions}</div>
        </footer>
      </section>}
    </ResizableGradingPanels>}

    {record && totals && <section className="rounded-2xl border border-slate-200 bg-white p-3">
      <div className="no-print mb-2 flex flex-wrap items-center justify-between gap-2"><h2 className="font-bold text-slate-900">Laporan pemeriksaan</h2><div className="flex gap-2"><button className={button} onClick={studentCsv}><FileDown size={15} /> CSV siswa</button><button className={button} onClick={() => printElementDirectly('printable-grading-report', `Pemeriksaan ${record.studentName || 'Siswa'}`)}><Printer size={15} /> Cetak / PDF</button></div></div>
      <div id="printable-grading-report" className="overflow-x-auto bg-white p-2 text-black">
        <h2 className="text-center text-lg font-bold">HASIL PEMERIKSAAN LEMBAR JAWABAN</h2><p className="mb-4 text-center text-sm">{record.examTitle} · {record.subject}</p>
        <div className="mb-4 grid grid-cols-2 gap-1 text-sm"><p>Nama: {record.studentName || 'Belum diisi'}</p><p>Kelas: {record.className || record.grade}</p><p>Nomor peserta: {record.studentNumber || '—'}</p><p>Status: <strong>{final ? 'FINAL · disahkan guru' : 'DRAF · belum disahkan'}</strong></p><p>{final ? 'Nilai akhir' : 'Nilai sementara'}: <strong>{incompleteQuick ? 'Belum lengkap' : `${totals.provisionalGrade} / 100`}</strong></p><p>Poin: {totals.earned} / {totals.possible}</p></div>
        <p className="mb-3 text-xs">Bobot bagian: {totals.sections.map((s) => `${QUESTION_TYPE_LABELS[s.type]} ${s.weight}`).join(' · ')}. Bobot aktif dinormalisasi ke 100%; jika seluruh bobot nol, nilai berdasarkan total poin. {totals.unresolved > 0 && `${totals.unresolved} butir belum memiliki skor.`}</p>
        <table className="w-full border-collapse text-left text-xs"><thead><tr>{['No / jenis', 'Jawaban siswa', 'Skor', 'Tinjauan / catatan'].map((label) => <th key={label} className="border border-black p-2">{label}</th>)}</tr></thead><tbody>{record.questions.map((q) => { const item = record.items.find((i) => i.questionId === q.id)!; return <tr key={q.id} className="break-inside-avoid"><td className="border border-black p-2 align-top">{gradingQuestionNumberLabel(displayQuestion(q))}. {QUESTION_TYPE_LABELS[q.type]}</td><td className="whitespace-pre-wrap border border-black p-2 align-top"><MathText text={displayAnswer(q, item.answer) || (item.readingStatus === 'blank' && item.method !== 'teacher' || item.confirmedBlank ? '(kosong)' : '(belum terbaca)')} /></td><td className="border border-black p-2 align-top">{item.score ?? 'Belum dinilai'} / {q.maxScore}</td><td className="whitespace-pre-wrap border border-black p-2 align-top">{item.reviewed ? 'Ditinjau' : 'Belum ditinjau'}{item.note && <><br /><MathText text={item.note} /></>}</td></tr>; })}</tbody></table>
        <p className="mt-3 text-xs">Pemeriksaan dibuat {dateText(record.createdAt)}. Terakhir disimpan {dateText(record.updatedAt)}. Bacaan dan usulan AI memerlukan verifikasi guru.</p>
      </div>
    </section>}

    <section className="rounded-2xl border border-slate-200 bg-white p-3">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-bold text-slate-900">Riwayat & rekap naskah ini</h2><p className="text-xs text-slate-500">{history.length} hasil tersimpan{hasMore ? ' ditampilkan' : ''} · draf tetap dipisahkan dari nilai final</p></div><div className="flex gap-2"><button className={button} title="Muat ulang riwayat" disabled={busy} onClick={() => void run('loading', () => refreshHistory())}><RefreshCw size={15} /></button><button className={button} disabled={!history.length || busy} onClick={() => downloadCsv([['Nama', 'Nomor peserta', 'Kelas', 'Status', 'Nilai 0–100', 'Poin', 'Poin maksimal', 'Belum ditinjau', 'Belum dinilai', 'Diperbarui'], ...history.map((r) => [r.studentName, r.studentNumber, r.className, r.status === 'final' ? 'Final' : 'Draf / sementara', r.totals.unresolved ? 'Belum lengkap' : r.totals.provisionalGrade, r.totals.earned, r.totals.possible, r.totals.unreviewed, r.totals.unresolved, r.updatedAt])], 'Rekap_Pemeriksaan.csv')}><FileDown size={15} /> CSV rekap{hasMore ? ' (yang dimuat)' : ''}</button></div></div>
      {!history.length ? <p className="rounded-xl bg-slate-50 p-4 text-sm text-slate-500">Belum ada hasil pemeriksaan untuk naskah ini.</p> : <div className="overflow-x-auto"><table className="w-full text-left text-xs"><thead className="border-b text-slate-500"><tr>{['Siswa', 'Kelas', 'Nilai', 'Status', 'Tindakan'].map((label) => <th key={label} className="px-2 py-2">{label}</th>)}</tr></thead><tbody>{history.map((entry) => <tr key={entry.id} className={`border-b border-slate-100 ${entry.id === record?.id ? 'bg-indigo-50/50' : ''}`}><td className="px-2 py-2 font-semibold">{entry.studentName || 'Nama belum diisi'}<span className="block font-normal text-slate-400">{entry.studentNumber}</span></td><td className="px-2 py-2">{entry.className || '—'}</td><td className="px-2 py-2 font-bold">{entry.totals.provisionalGrade}</td><td className="px-2 py-2"><span className={entry.status === 'final' ? 'text-emerald-700' : 'text-amber-700'}>{entry.status === 'final' ? 'Final' : 'Draf'}</span>{entry.totals.unresolved > 0 && <span className="block text-amber-700">{entry.totals.unresolved} butir belum dinilai</span>}<span className="block text-slate-400">{dateText(entry.updatedAt)}</span></td><td className="px-2 py-2"><div className="flex gap-2"><button className="font-semibold text-indigo-700 disabled:opacity-50" disabled={busy} onClick={() => void openRecord(entry.id)}>Buka</button><button title={`Hapus hasil ${entry.studentName || 'siswa'}`} className="p-1 text-red-500 disabled:opacity-50" disabled={busy} onClick={() => {
        if (!window.confirm(`Hapus hasil dan gambar lembar jawaban ${entry.studentName || 'siswa ini'}? Tindakan ini tidak dapat dibatalkan.`)) return;
        void run('deleting', async () => { await parseApiResponse(await fetch(`/api/grading-records/${entry.id}?version=${entry.version}`, { method: 'DELETE' })); setHistory((current) => current.filter((r) => r.id !== entry.id)); if (record?.id === entry.id) { setRecord(null); setDirty(false); } });
      }}><Trash2 size={14} /></button></div></td></tr>)}</tbody></table></div>}
      {hasMore && <button className={`${button} mt-3`} disabled={busy} onClick={() => void run('loading', () => refreshHistory(history.length))}>Muat 100 hasil berikutnya</button>}
    </section>
  </div>;
}
