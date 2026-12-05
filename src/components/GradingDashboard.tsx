import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BarChart3, FileDown, Loader2, Printer, RefreshCw } from 'lucide-react';
import type { DashboardRecord, GradingDashboardData, GradingDashboardExam, DashboardFilters, DashboardMetadataField } from '../types/gradingDashboard.ts';
import { QUESTION_TYPE_LABELS } from '../types/grading.ts';
import { parseApiResponse } from '../utils/apiHelper.ts';
import { dashboardCsv, dashboardMetrics, dashboardStatus, isFinalDashboardGrade, questionDashboardMetrics, filterDashboardRecords, latestDashboardAttempts, managementDashboardGroups, managementDashboardCsv, DASHBOARD_GROUP_LABELS, type DashboardGrouping, type DashboardManagementGroup } from '../utils/gradingDashboard.ts';
import { GradingManagementSummary, ManagementGroupTable } from './GradingManagementSummary.tsx';
import { gradingCsvCell } from '../utils/grading.ts';
import { printElementDirectly } from '../utils/printPdf.ts';
import { MathText } from './MathText.tsx';

const button = 'inline-flex min-h-8 items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40';
const field = 'mt-1 block min-h-9 w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900';
const number = (value: number | null) => value === null ? '—' : value.toLocaleString('id-ID', { maximumFractionDigits: 2 });
const date = (value: string) => new Date(value).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', dateStyle: 'medium', timeStyle: 'short' });
function download(text: string, name: string) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function StudentTable({ records, threshold, onOpen, opening, showAssessment }: { records: DashboardRecord[]; threshold: number | null; onOpen?: (r: DashboardRecord) => void; opening?: string; showAssessment?: boolean }) {
  return <div className="max-w-full overflow-x-auto print:overflow-visible"><table className="w-full min-w-[780px] text-left text-sm print:min-w-0 print:text-[10px]">
    <thead className="border-b bg-slate-50 text-xs text-slate-600"><tr>{['Nama siswa / nomor peserta', 'Kelas', ...(showAssessment ? ['Naskah / mapel'] : []), 'Status', 'Nilai', 'Ketuntasan', 'Tinjauan', ...(onOpen ? ['Detail'] : [])].map((text) => <th key={text} className="px-3 py-2">{text}</th>)}</tr></thead>
    <tbody>{records.map((r) => <tr key={r.id} className="border-b border-slate-100 align-top">
      <td className="px-3 py-2"><span className="font-semibold text-slate-900">{r.studentName || 'Nama belum diisi'}</span><span className="block text-xs text-slate-500">{r.studentNumber || 'Nomor belum diisi'} · Acuan {r.referenceVersion.slice(0, 8)}</span></td>
      <td className="px-3 py-2">{r.className || 'Belum diisi'}</td>
      {showAssessment && <td className="max-w-[230px] px-3 py-2 text-xs"><p className="font-semibold">{r.examTitle}</p><p className="mt-1 text-slate-500">{r.subject || 'Mapel belum tercatat'} · {r.teacherName || 'Guru belum tercatat'}</p></td>}
      <td className="px-3 py-2"><span className={`rounded px-2 py-1 text-xs font-semibold ${isFinalDashboardGrade(r) ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800'}`}>{dashboardStatus(r)}</span></td>
      <td className="px-3 py-2 tabular-nums">{r.totals.unresolved ? <span className="text-xs text-amber-800">Belum lengkap</span> : <><strong>{number(r.totals.provisionalGrade)}</strong>{!isFinalDashboardGrade(r) && <span className="block text-xs text-slate-500">Sementara</span>}</>}</td>
      <td className="px-3 py-2">{!isFinalDashboardGrade(r) || threshold === null ? '—' : <span className={r.totals.provisionalGrade >= threshold ? 'text-emerald-800' : 'text-rose-700'}>{r.totals.provisionalGrade >= threshold ? 'Tuntas' : 'Belum tuntas'}</span>}</td>
      <td className="px-3 py-2 text-xs text-slate-600">{r.totals.unresolved ? `${r.totals.unresolved} belum dinilai` : 'Skor lengkap'}<span className="block">{r.totals.unreviewed} belum ditinjau</span></td>
      {onOpen && <td className="px-3 py-2"><button className={button} disabled={Boolean(opening)} onClick={() => onOpen(r)}>{opening === r.id ? 'Membuka…' : 'Buka hasil'}</button></td>}
    </tr>)}</tbody>
  </table></div>;
}

export default function GradingDashboard({ onOpenRecord, onStartGrading }: {
  onOpenRecord: (record: DashboardRecord, signal: AbortSignal) => Promise<void>; onStartGrading: () => void;
}) {
  const [catalog, setCatalog] = useState<GradingDashboardExam[]>([]);
  const [selected, setSelected] = useState('*'), [refresh, setRefresh] = useState(0);
  const [data, setData] = useState<GradingDashboardData | null>(null);
  const [catalogBusy, setCatalogBusy] = useState(true), [busy, setBusy] = useState(false), [error, setError] = useState('');
  const [filters, setFilters] = useState<DashboardFilters>({}), [versionFilter, setVersionFilter] = useState('all');
  const [latestOnly, setLatestOnly] = useState(false), [grouping, setGrouping] = useState<DashboardGrouping>('subject'), [expandedGroups, setExpandedGroups] = useState(false);
  const [statusFilter, setStatusFilter] = useState('all'), [search, setSearch] = useState(''), [sort, setSort] = useState('name');
  const [thresholdText, setThresholdText] = useState('75'), [page, setPage] = useState(0), [opening, setOpening] = useState('');
  const openController = useRef<AbortController | null>(null);
  useEffect(() => () => openController.current?.abort(), []);
  const thresholdValid = thresholdText.trim() !== '' && Number.isFinite(Number(thresholdText)) && Number(thresholdText) >= 0 && Number(thresholdText) <= 100;
  const threshold = thresholdValid ? Number(thresholdText) : 75;
  useEffect(() => {
    const controller = new AbortController(); setCatalogBusy(true); setError('');
    fetch('/api/grading-dashboard/exams', { signal: controller.signal }).then(parseApiResponse<{ exams: GradingDashboardExam[] }>).then(({ exams }) => {
      if (controller.signal.aborted) return;
      setCatalog(exams); setSelected((current) => current === '*' || exams.some((e) => e.id === current) ? current : '*');
    }).catch((e) => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setCatalogBusy(false); });
    return () => controller.abort();
  }, [refresh]);
  useEffect(() => {
    const controller = new AbortController(); setData(null);
    if (!selected) { setBusy(false); return; }
    setBusy(true); setError('');
    fetch(`/api/grading-dashboard?${selected === '*' ? 'scope=all' : `examId=${encodeURIComponent(selected)}`}`, { signal: controller.signal }).then(parseApiResponse<GradingDashboardData>).then((result) => { if (!controller.signal.aborted) { setData(result); setVersionFilter((current) => current === 'all' || result.versions.some((v) => v.id === current) ? current : 'all'); } })
      .catch((e) => { if (!controller.signal.aborted) setError(e.message); }).finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [selected, refresh]);
  useEffect(() => { setVersionFilter('all'); }, [selected, filters, latestOnly]);
  useEffect(() => { setPage(0); }, [selected, filters, versionFilter, statusFilter, search, sort, latestOnly]);
  const baseRecords = useMemo(() => {
    const rows = filterDashboardRecords(data?.records || [], filters);
    return latestOnly ? latestDashboardAttempts(rows) : rows;
  }, [data, filters, latestOnly]);
  const records = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('id');
    const rows = baseRecords.filter((r) => (versionFilter === 'all' || r.referenceVersion === versionFilter) && (statusFilter === 'all' || (statusFilter === 'final' ? isFinalDashboardGrade(r) : !isFinalDashboardGrade(r))) && (!query || `${r.studentName} ${r.studentNumber}`.toLocaleLowerCase('id').includes(query)));
    return rows.sort((a, b) => (sort === 'grade' ? (isFinalDashboardGrade(b) ? b.totals.provisionalGrade : -1) - (isFinalDashboardGrade(a) ? a.totals.provisionalGrade : -1) : sort === 'low' ? (isFinalDashboardGrade(a) ? a.totals.provisionalGrade : 101) - (isFinalDashboardGrade(b) ? b.totals.provisionalGrade : 101) : sort === 'review' ? (b.totals.unresolved + b.totals.unreviewed) - (a.totals.unresolved + a.totals.unreviewed) : 0) || a.studentName.localeCompare(b.studentName, 'id') || a.studentNumber.localeCompare(b.studentNumber, 'id') || a.id.localeCompare(b.id));
  }, [baseRecords, versionFilter, statusFilter, search, sort]);
  const metrics = dashboardMetrics(records, threshold);
  const version = data?.versions.find((v) => v.id === versionFilter) || (data?.versions.length === 1 ? data.versions[0] : null);
  const analysis = version ? questionDashboardMetrics(version.questions, records.filter((r) => r.referenceVersion === version.id)) : [];
  const pages = Math.ceil(records.length / 25), safePage = Math.min(page, Math.max(0, pages - 1));
  const title = selected === '*' ? 'Semua data penilaian' : catalog.find((e) => e.id === selected)?.title || 'Rekap penilaian';
  const groups = managementDashboardGroups(records, grouping, threshold);
  const datesValid = !filters.startDate || !filters.endDate || filters.startDate <= filters.endDate;
  const metadataLabels: Record<DashboardMetadataField | 'className', string> = { className: 'Kelas', subject: 'Mata pelajaran', grade: 'Jenjang/kelas acuan', schoolName: 'Sekolah', teacherName: 'Guru', academicYear: 'Tahun ajaran', semester: 'Semester', examType: 'Jenis ujian' };
  const metadataFilter = (key: keyof typeof metadataLabels) => {
    const options = [...new Set([...(data?.records.map((r) => r[key].trim()) || []), ...(filters[key] !== undefined ? [filters[key]!] : [])])].sort((a, b) => a.localeCompare(b, 'id'));
    return <label key={key} className="text-xs font-semibold text-slate-600">{metadataLabels[key]}<select aria-label={`${metadataLabels[key]} rekap`} className={field} value={filters[key] === undefined ? '*' : JSON.stringify(filters[key])} onChange={(e) => setFilters((current) => ({ ...current, [key]: e.target.value === '*' ? undefined : JSON.parse(e.target.value) }))}><option value="*">Semua {metadataLabels[key].toLowerCase()}</option>{options.map((value) => <option key={value} value={JSON.stringify(value)}>{value || `${metadataLabels[key]} belum tercatat`}</option>)}</select></label>;
  };
  const filterCaption = Object.entries(metadataLabels).filter(([key]) => filters[key as keyof typeof metadataLabels] !== undefined).map(([key, label]) => `${label}: ${filters[key as keyof typeof metadataLabels] || 'Belum tercatat'}`).join(' · ');
  function drill(group: DashboardManagementGroup) {
    if (group.examId) setSelected(group.examId);
    setFilters((current) => ({ ...current, ...group.filters })); setVersionFilter('all'); setPage(0);
  }
  function resetFilters() { setSelected('*'); setFilters({}); setVersionFilter('all'); setStatusFilter('all'); setSearch(''); setSort('name'); setLatestOnly(false); }
  const loaded = Boolean(data && data.examId === (selected === '*' ? null : selected) && catalog.length && !busy && !catalogBusy && !error && datesValid);
  async function openRecord(record: DashboardRecord) {
    const controller = new AbortController(); openController.current = controller;
    setOpening(record.id); setError('');
    try { await onOpenRecord(record, controller.signal); } catch (e) { if (!controller.signal.aborted) setError(e instanceof Error ? e.message : 'Hasil pemeriksaan tidak dapat dibuka.'); }
    finally { if (!controller.signal.aborted) setOpening(''); }
  }
  function exportAnalysis() {
    const rows = [['Versi acuan', 'Nomor', 'Jenis', 'Soal', 'Skor maksimum', 'Jumlah hasil final', 'Rata-rata skor final', 'Persentase skor final', 'Skor penuh', 'Skor nol', 'Belum dinilai', 'Belum ditinjau'], ...analysis.map((a) => [version!.id.slice(0, 8), a.question.number, QUESTION_TYPE_LABELS[a.question.type], a.question.text, a.question.maxScore, a.finalCount, a.average ?? '', a.percent ?? '', a.full, a.zero, a.pending, a.unreviewed])];
    download('\uFEFF' + rows.map((r) => r.map(gradingCsvCell).join(',')).join('\r\n'), 'Analisis_Soal.csv');
  }
  const analysisTable = <div className="max-w-full overflow-x-auto print:overflow-visible"><table className="w-full min-w-[800px] text-left text-xs print:min-w-0"><thead className="border-b bg-slate-50"><tr>{['Soal', 'Hasil final', 'Rata-rata skor', '% skor maks.', 'Penuh / nol', 'Belum dinilai', 'Belum ditinjau'].map((t) => <th key={t} className="px-3 py-2">{t}</th>)}</tr></thead><tbody>{analysis.map((a) => <tr key={a.question.id} className="border-b align-top"><td className="max-w-sm px-3 py-2"><p className="font-semibold">No. {a.question.number} · {QUESTION_TYPE_LABELS[a.question.type]}</p><details className="no-print mt-1 text-slate-500"><summary className="cursor-pointer">Lihat soal</summary><MathText text={a.question.text} /></details></td><td className="px-3 py-2">{a.finalCount}</td><td className="px-3 py-2">{number(a.average)} / {number(a.question.maxScore)}</td><td className="px-3 py-2"><span className={a.percent !== null && a.percent < 50 ? 'font-semibold text-rose-700' : ''}>{number(a.percent)}{a.percent !== null ? '%' : ''}</span></td><td className="px-3 py-2">{a.full} / {a.zero}</td><td className="px-3 py-2">{a.pending}</td><td className="px-3 py-2">{a.unreviewed}</td></tr>)}</tbody></table></div>;
  return <div className="min-w-0 space-y-3">
    <header className="flex flex-wrap items-start justify-between gap-2"><div><p className="text-xs font-bold uppercase tracking-widest text-indigo-600">Penilaian siswa</p><h1 className="mt-1 text-2xl font-bold text-slate-900">Rekap Penilaian</h1><p className="mt-1 text-sm text-slate-600">Dashboard lintas naskah untuk manajemen sekolah, wali kelas, wakakur, dan guru.</p></div><div className="flex flex-wrap gap-2"><button className={button} disabled={busy || catalogBusy} onClick={() => setRefresh((n) => n + 1)}><RefreshCw size={15} />Muat ulang</button><button className={button} onClick={onStartGrading}>Pemeriksaan jawaban</button></div></header>
    {error && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-800">{error}</p>}
    {(busy || catalogBusy) && <p role="status" className="flex items-center gap-2 p-3 text-sm text-indigo-800"><Loader2 size={18} className="animate-spin" />Memuat seluruh hasil tersimpan…</p>}
    {!catalogBusy && !catalog.length && !error && <section className="rounded-xl border border-slate-200 bg-white p-8 text-center"><BarChart3 className="mx-auto mb-3 text-indigo-600" size={32} /><h2 className="font-bold">Belum ada hasil pemeriksaan</h2><p className="mt-1 text-sm text-slate-600">Simpan hasil pemeriksaan pertama. Draf maupun nilai final akan muncul di halaman ini.</p><button className={`${button} mt-3`} onClick={onStartGrading}>Mulai pemeriksaan jawaban</button></section>}
    {catalog.length > 0 && <section className="rounded-xl border border-slate-200 bg-white p-3">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        <label className="text-xs font-semibold text-slate-600 sm:col-span-2">Cakupan / naskah<select aria-label="Naskah rekap" className={field} value={selected} onChange={(e) => setSelected(e.target.value)}><option value="*">Semua data · seluruh naskah ({catalog.reduce((sum, exam) => sum + exam.records, 0)} hasil)</option>{catalog.map((exam) => <option key={exam.id} value={exam.id}>{exam.title} · {exam.records} hasil</option>)}</select></label>
        {metadataFilter('className')}{metadataFilter('subject')}
        <label className="text-xs font-semibold text-slate-600">Status<select aria-label="Status rekap" className={field} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}><option value="all">Semua hasil</option><option value="final">Nilai final</option><option value="pending">Belum final</option></select></label>
        <label className="text-xs font-semibold text-slate-600">Versi kunci / rubrik<select aria-label="Versi acuan rekap" className={field} value={versionFilter} onChange={(e) => setVersionFilter(e.target.value)}><option value="all">Semua versi acuan</option>{data?.versions.map((v, i) => <option key={v.id} value={v.id}>{selected === '*' ? v.examTitle + ' · ' : ''}Acuan {i + 1} · {v.id.slice(0, 8)} · {v.records} hasil</option>)}</select></label>
        <label className="text-xs font-semibold text-slate-600">Cari siswa<input aria-label="Cari siswa dalam rekap" className={field} value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nama atau nomor peserta" /></label>
        <label className="text-xs font-semibold text-slate-600">Batas ketuntasan rekap<input aria-label="Batas ketuntasan rekap" type="number" min={0} max={100} step="any" className={field} value={thresholdText} onChange={(e) => setThresholdText(e.target.value)} /></label>
      </div>
      <details className="mt-3 rounded-lg border border-slate-200 p-2"><summary className="cursor-pointer text-xs font-semibold text-indigo-800">Filter manajemen lanjutan</summary><div className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {(['schoolName', 'teacherName', 'academicYear', 'semester', 'grade', 'examType'] as const).map(metadataFilter)}
        <label className="text-xs font-semibold text-slate-600">Pemeriksaan mulai<input aria-label="Tanggal mulai pemeriksaan" type="date" className={field} value={filters.startDate || ''} onChange={(e) => setFilters((f) => ({ ...f, startDate: e.target.value || undefined }))} /></label>
        <label className="text-xs font-semibold text-slate-600">Pemeriksaan sampai<input aria-label="Tanggal akhir pemeriksaan" type="date" className={field} value={filters.endDate || ''} onChange={(e) => setFilters((f) => ({ ...f, endDate: e.target.value || undefined }))} /></label>
      </div><p className="mt-2 text-xs text-slate-500">Periode memakai tanggal awal pemeriksaan dalam WIB. Sekolah, guru, tahun ajaran, dan semester mengikuti data yang tersimpan pada hasil tersebut.</p></details>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs"><label className="flex items-center gap-2 text-slate-700"><input type="checkbox" checked={latestOnly} onChange={(e) => setLatestOnly(e.target.checked)} />Hanya pemeriksaan terakhir per peserta per naskah</label><label className="flex items-center gap-2 text-slate-600">Urutan<select aria-label="Urutan rekap" className="min-h-8 rounded border border-slate-300 p-1" value={sort} onChange={(e) => setSort(e.target.value)}><option value="name">Nama siswa</option><option value="grade">Nilai final tertinggi</option><option value="low">Nilai final terendah</option><option value="review">Perlu tinjauan terlebih dahulu</option></select></label><button className={button} onClick={resetFilters}>Reset filter · semua data</button></div>
      <p className="mt-2 text-xs text-slate-500">Satu baris mewakili satu pemeriksaan. Pilihan terakhir memakai nomor peserta, kelas, sekolah dan tahun ajaran; jika identitas tersebut belum lengkap, hasil tetap terpisah. Batas awal 75 hanya untuk klasifikasi rekap, tidak mengubah nilai.</p>
      {!thresholdValid && <p role="alert" className="mt-1 text-xs text-red-700">Isi batas ketuntasan antara 0 dan 100.</p>}
      {!datesValid && <p role="alert" className="mt-1 text-xs text-red-700">Tanggal akhir tidak boleh mendahului tanggal mulai.</p>}
      {!!filterCaption && <p className="mt-2 rounded bg-indigo-50 p-2 text-xs text-indigo-900">Filter aktif: {filterCaption}</p>}
    </section>}
    {loaded && <>
      <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">{[
        ['Hasil pemeriksaan', String(metrics.count), `${metrics.incomplete} belum lengkap`], ['Nilai final', String(metrics.final), `${metrics.pending} belum final`], ['Rata-rata final', number(metrics.average), `Median ${number(metrics.median)} · min–maks ${number(metrics.min)}–${number(metrics.max)}`], ['Ketuntasan final', thresholdValid ? `${metrics.passed} / ${metrics.final}` : '—', thresholdValid && metrics.final ? `${number(metrics.passed / metrics.final * 100)}% mencapai batas ${number(threshold)}` : 'Menunggu nilai final'],
      ].map(([label, value, caption]) => <section key={label} className="rounded-xl border border-slate-200 bg-white p-3"><h2 className="text-xs font-semibold text-slate-500">{label}</h2><p className="mt-1 text-2xl font-bold tabular-nums text-indigo-950">{value}</p><p className="mt-1 text-xs text-slate-500">{caption}</p></section>)}</div>
      <GradingManagementSummary records={records} groups={groups} grouping={grouping} onGrouping={(value) => { setGrouping(value); setExpandedGroups(false); }} expanded={expandedGroups} onExpand={() => setExpandedGroups((value) => !value)} threshold={threshold} thresholdValid={thresholdValid} onDrill={drill} onExport={() => download(managementDashboardCsv(groups, threshold), 'Ringkasan_Manajemen.csv')} onOpen={(record) => void openRecord(record)} opening={opening} />
      <div className="grid gap-3 lg:grid-cols-[1fr_1.3fr]"><section className="rounded-xl border border-slate-200 bg-white p-3"><h2 className="font-bold text-slate-900">Sebaran nilai final</h2>{metrics.final ? <ul className="mt-3 space-y-2">{metrics.distribution.map((b) => <li key={b.label} className="flex items-center gap-2 text-xs"><span className="w-12 shrink-0 tabular-nums">{b.label}</span><div className="h-5 flex-1 overflow-hidden rounded bg-slate-100"><div className="h-full rounded bg-indigo-500" style={{ width: `${b.count / Math.max(1, ...metrics.distribution.map((d) => d.count)) * 100}%` }} /></div><span className="w-8 text-right font-semibold">{b.count}</span></li>)}</ul> : <p className="mt-3 text-sm text-slate-500">Belum ada nilai final pada filter ini.</p>}</section>
        <section className="rounded-xl border border-slate-200 bg-white p-3"><h2 className="font-bold text-slate-900">Antrean tinjauan</h2><p className="mt-2 text-sm text-slate-600"><strong>{metrics.unresolved}</strong> jawaban belum dinilai · <strong>{metrics.unreviewed}</strong> butir belum ditinjau.</p><p className="mt-2 text-sm text-slate-500">Rata-rata, sebaran, dan ketuntasan memakai nilai final lengkap. Draf serta hasil yang belum lengkap tidak dihitung sebagai nilai nol.</p><button className={`${button} mt-3`} onClick={() => { setStatusFilter('pending'); setSort('review'); }}>Lihat hasil yang perlu ditinjau</button>{data!.versions.length > 1 && <p className="mt-3 rounded bg-amber-50 p-2 text-xs text-amber-900">Terdapat {data!.versions.length} versi acuan. Pilih satu versi untuk membandingkan hasil dengan kunci, rubrik, dan bobot yang sama.</p>}</section></div>
      <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white"><div className="flex flex-wrap items-center justify-between gap-2 p-3"><div><h2 className="font-bold">Daftar hasil siswa</h2><p className="mt-1 text-xs text-slate-500">{records.length} hasil sesuai filter. Ekspor mencakup seluruh hasil yang difilter.</p></div><div className="flex flex-wrap gap-2"><button className={button} disabled={!records.length || !thresholdValid} onClick={() => download(dashboardCsv(records, threshold), 'Rekap_Penilaian.csv')}><FileDown size={15} />Unduh rekap CSV</button><button className={button} disabled={!records.length || !thresholdValid} onClick={() => printElementDirectly('grading-dashboard-report', 'Rekap Penilaian')}><Printer size={15} />Cetak / PDF rekap</button></div></div>
        {records.length ? <StudentTable records={records.slice(safePage * 25, safePage * 25 + 25)} threshold={thresholdValid ? threshold : null} showAssessment={selected === '*'} onOpen={(r) => void openRecord(r)} opening={opening} /> : <p className="p-5 text-sm text-slate-500">Tidak ada hasil sesuai filter.</p>}
        {pages > 1 && <div className="flex items-center justify-end gap-2 p-3 text-xs"><button className={button} disabled={!safePage} onClick={() => setPage((n) => n - 1)}>Sebelumnya</button><span>Halaman {safePage + 1} / {pages}</span><button className={button} disabled={safePage >= pages - 1} onClick={() => setPage((n) => n + 1)}>Berikutnya</button></div>}
      </section>
      <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white"><div className="flex flex-wrap items-center justify-between gap-2 p-3"><div><h2 className="font-bold">Analisis per soal</h2><p className="mt-1 text-xs text-slate-500">Rata-rata dan skor penuh/nol memakai hasil final. Antrean belum dinilai/ditinjau mencakup semua hasil sesuai filter.</p></div><button className={button} disabled={!analysis.length} onClick={exportAnalysis}><FileDown size={15} />Unduh analisis CSV</button></div>{version ? analysisTable : <p className="px-3 pb-4 text-sm text-amber-800">Pilih satu versi acuan di atas untuk menampilkan analisis per soal yang sebanding.</p>}</section>
      <div id="grading-dashboard-report" className="hidden print:block">
        <h1 className="text-xl font-bold">Rekap Penilaian</h1><h2 className="font-bold">{title}</h2>
        <p className="text-xs">{filterCaption || 'Semua metadata'} · Status: {statusFilter === 'all' ? 'Semua' : statusFilter === 'final' ? 'Final' : 'Belum final'} · Acuan: {versionFilter === 'all' ? 'Semua' : versionFilter.slice(0, 8)} · Pencarian: {search || '—'} · Batas: {threshold}</p>
        <p className="text-xs">Periode pemeriksaan WIB: {filters.startDate || 'Awal data'} sampai {filters.endDate || 'Akhir data'} · {latestOnly ? 'Hanya pemeriksaan terakhir per peserta/naskah beridentitas lengkap; identitas belum lengkap tetap terpisah' : 'Semua pemeriksaan, termasuk pemeriksaan ulang'}</p>
        <p className="my-2 text-xs">{records.length} hasil ? {metrics.final} final ? rata-rata hasil final {number(metrics.average)} · tuntas {metrics.passed}/{metrics.final}. Rata-rata lintas ujian bersifat deskriptif, bukan nilai rapor. Dicetak {date(new Date().toISOString())} WIB.</p>
        <h2 className="mt-3 font-bold">Ringkasan manajemen per {DASHBOARD_GROUP_LABELS[grouping].toLowerCase()}</h2><ManagementGroupTable groups={groups} thresholdValid={thresholdValid} />
        <h2 className="mt-4 font-bold">Daftar hasil siswa</h2><StudentTable records={records} threshold={threshold} showAssessment={selected === '*'} />
        {version && <><h2 className="mt-4 font-bold">Analisis per soal ? {version.examTitle} · acuan {version.id.slice(0, 8)}</h2><p className="text-xs">Rata-rata dari hasil final; antrean tinjauan mencakup hasil sesuai filter.</p>{analysisTable}</>}
      </div>
    </>}
  </div>;
}
