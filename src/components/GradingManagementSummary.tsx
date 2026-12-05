import React from 'react';
import type { DashboardManagementGroup, DashboardGrouping } from '../utils/gradingDashboard.ts';
import { DASHBOARD_GROUP_LABELS, dashboardStatus, isFinalDashboardGrade } from '../utils/gradingDashboard.ts';
import type { DashboardRecord } from '../types/gradingDashboard.ts';

const number = (n: number | null) => n === null ? '—' : n.toLocaleString('id-ID', { maximumFractionDigits: 2 });
const button = 'inline-flex min-h-8 items-center justify-center rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40';
export function ManagementGroupTable({ groups, thresholdValid, onDrill }: { groups: DashboardManagementGroup[]; thresholdValid: boolean; onDrill?: (group: DashboardManagementGroup) => void }) {
  return <div className="max-w-full overflow-x-auto print:overflow-visible"><table className="w-full min-w-[820px] text-left text-xs print:min-w-0">
    <thead className="border-b bg-slate-50 text-slate-600"><tr>{['Kelompok', 'Naskah', 'Hasil / final', 'Rata-rata final', 'Ketuntasan final', 'Belum final', 'Tindak lanjut', ...(onDrill ? ['Detail'] : [])].map((h) => <th key={h} className="px-3 py-2">{h}</th>)}</tr></thead>
    <tbody>{groups.map((g) => <tr key={g.id} className="border-b border-slate-100 align-top"><td className="max-w-sm px-3 py-2"><p className="font-semibold">{g.label}</p><p className="mt-1 text-[11px] text-slate-500">{g.context}</p></td><td className="px-3 py-2">{g.exams}</td><td className="px-3 py-2">{g.metrics.count} / {g.metrics.final}</td><td className="px-3 py-2 font-semibold">{number(g.metrics.average)}</td><td className="px-3 py-2">{thresholdValid && g.metrics.final ? `${g.metrics.passed}/${g.metrics.final} (${number(g.metrics.passed / g.metrics.final * 100)}%)` : '—'}</td><td className="px-3 py-2">{g.metrics.pending}</td><td className="px-3 py-2">{thresholdValid ? g.followUp : '—'}</td>{onDrill && <td className="px-3 py-2"><button className={button} onClick={() => onDrill(g)}>Lihat kelompok</button></td>}</tr>)}</tbody>
  </table></div>;
}
export function GradingManagementSummary({ records, groups, grouping, onGrouping, expanded, onExpand, threshold, thresholdValid, onDrill, onExport, onOpen, opening }: {
  records: DashboardRecord[]; groups: DashboardManagementGroup[]; grouping: DashboardGrouping; onGrouping: (grouping: DashboardGrouping) => void;
  expanded: boolean; onExpand: () => void; threshold: number; thresholdValid: boolean; onDrill: (group: DashboardManagementGroup) => void; onExport: () => void;
  onOpen: (record: DashboardRecord) => void; opening: string;
}) {
  const coverage = [
    ['Naskah', new Set(records.map((r) => r.examId)).size],
    ['Kelas tercatat', new Set(records.filter((r) => r.className.trim()).map((r) => JSON.stringify([r.schoolName, r.academicYear, r.className]))).size],
    ['Mata pelajaran', new Set(records.filter((r) => r.subject).map((r) => r.subject)).size],
    ['Guru tercatat', new Set(records.filter((r) => r.teacherName).map((r) => JSON.stringify([r.schoolName, r.teacherName]))).size],
  ];
  const priorities = records.filter((r) => !isFinalDashboardGrade(r) || thresholdValid && r.totals.provisionalGrade < threshold)
    .sort((a, b) => b.totals.unresolved - a.totals.unresolved || b.totals.unreviewed - a.totals.unreviewed || a.totals.provisionalGrade - b.totals.provisionalGrade || a.studentName.localeCompare(b.studentName, 'id'));
  const missing = records.filter((r) => !r.schoolName || !r.academicYear || !r.teacherName || !r.subject).length;
  return <>
    <section className="min-w-0 overflow-hidden rounded-xl border border-slate-200 bg-white">
      <div className="space-y-2 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="font-bold text-slate-900">Ringkasan manajemen</h2><p className="mt-1 text-xs text-slate-500">Rata-rata deskriptif dari hasil final tercatat; bukan nilai rapor atau peringkat mutu guru.</p></div><button className={button} disabled={!groups.length || !thresholdValid} onClick={onExport}>Unduh ringkasan CSV</button></div>
        <div className="flex flex-wrap items-center gap-2 text-xs"><span className="font-semibold text-slate-600">Sudut pandang:</span>{([['Manajemen sekolah / wakakur', 'subject'], ['Wali kelas', 'className'], ['Guru / mapel', 'examId']] as const).map(([label, group]) => <button key={group} className={`${button} ${grouping === group ? '!border-indigo-600 !bg-indigo-50 !text-indigo-900' : ''}`} aria-pressed={grouping === group} onClick={() => onGrouping(group)}>{label}</button>)}<label className="flex items-center gap-1 text-slate-600">Kelompokkan<select aria-label="Pengelompokan manajemen" value={grouping} onChange={(e) => onGrouping(e.target.value as DashboardGrouping)} className="min-h-8 rounded border border-slate-300 p-1">{Object.entries(DASHBOARD_GROUP_LABELS).map(([key, text]) => <option key={key} value={key}>{text}</option>)}</select></label></div>
        <div className="flex flex-wrap gap-2 text-xs">{coverage.map(([label, n]) => <span key={label} className="rounded bg-indigo-50 px-2 py-1 text-indigo-900"><strong>{n}</strong> {label}</span>)}</div>
        {!!missing && <p className="text-xs text-slate-500">{missing} hasil belum memiliki sebagian metadata sekolah/guru/tahun ajaran. Data kosong ditampilkan sebagai “Belum tercatat”; identitas hasil lama tidak ditebak dari naskah terbaru.</p>}
      </div>
      {groups.length ? <ManagementGroupTable groups={expanded ? groups : groups.slice(0, 10)} thresholdValid={thresholdValid} onDrill={onDrill} /> : <p className="p-3 text-sm text-slate-500">Tidak ada kelompok sesuai filter.</p>}
      {groups.length > 10 && <div className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs text-slate-500"><span>{expanded ? groups.length : 10} dari {groups.length} kelompok. CSV dan cetak mencakup semuanya.</span><button className={button} onClick={onExpand}>{expanded ? 'Ringkas daftar kelompok' : 'Tampilkan semua kelompok'}</button></div>}
    </section>
    <section className="rounded-xl border border-slate-200 bg-white p-3"><h2 className="font-bold text-slate-900">Prioritas tindak lanjut</h2><p className="mt-1 text-xs text-slate-500">{priorities.length} hasil perlu penyelesaian tinjauan{thresholdValid ? ` atau belum mencapai batas rekap ${number(threshold)}` : ''}. Urutan berdasarkan jawaban belum dinilai dan tinjauan yang tertunda.</p>
      {priorities.length ? <div className="mt-2 grid gap-2 md:grid-cols-2">{priorities.slice(0, 8).map((r) => <div key={r.id} className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-slate-200 p-2"><div className="min-w-0 text-xs"><p className="truncate font-semibold text-slate-900" title={r.studentName}>{r.studentName || 'Nama belum diisi'} · {r.className || 'Kelas belum diisi'}</p><p className="truncate text-slate-500" title={r.examTitle}>{r.subject || 'Mapel belum tercatat'} · {r.examTitle}</p><p className="mt-1 text-amber-800">{isFinalDashboardGrade(r) ? `Nilai final ${number(r.totals.provisionalGrade)}` : `${dashboardStatus(r)} · ${r.totals.unresolved} belum dinilai · ${r.totals.unreviewed} belum ditinjau`}</p></div><button className={`${button} shrink-0`} disabled={Boolean(opening)} onClick={() => onOpen(r)}>Tinjau</button></div>)}</div> : <p className="mt-2 text-sm text-emerald-800">Tidak ada hasil yang perlu ditindaklanjuti pada filter ini.</p>}
      {priorities.length > 8 && <p className="mt-2 text-xs text-slate-500">Menampilkan 8 prioritas pertama. Seluruh hasil tersedia pada daftar siswa di bawah.</p>}
    </section>
  </>;
}
