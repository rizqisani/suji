import React, { useEffect, useRef, useState } from 'react';
import type { GradedAnswer, GradingQuestion } from '../types/grading';
import { QUESTION_TYPE_LABELS } from '../types/grading';
import { gradingQuestionNumberLabel } from '../utils/grading';
import { formatMatchingAnswer } from '../utils/gradingMatching';
import { needsQuickReview, quickCheckProgress } from '../utils/quickCheck';
import { MathText } from './MathText';

function AnswerCell({ value, label, disabled, placeholder, onChange, onMove, onDetail, inputRef }: {
  value: string; label: string; disabled: boolean; placeholder: string; onChange: (value: string) => void;
  onMove: (offset: number) => void; onDetail: () => void; inputRef: (node: HTMLInputElement | null) => void;
}) {
  const [draft, setDraft] = useState(value);
  const editing = useRef(false);
  useEffect(() => { if (!editing.current) setDraft(value); }, [value]);
  return <input ref={inputRef} aria-label={label} value={draft} disabled={disabled} maxLength={12000} placeholder={placeholder}
    className="min-h-9 w-full min-w-36 rounded-md border border-slate-300 bg-white px-2 py-1 text-sm text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500"
    onFocus={(event) => { editing.current = true; event.currentTarget.select(); }}
    onChange={(event) => { setDraft(event.target.value); onChange(event.target.value); }}
    onBlur={() => { editing.current = false; setDraft(value); }}
    onKeyDown={(event) => {
      if (event.key === 'Enter' && event.altKey) { event.preventDefault(); event.currentTarget.blur(); onDetail(); }
      else if (['Enter', 'ArrowDown', 'ArrowUp'].includes(event.key)) { event.preventDefault(); event.currentTarget.blur(); onMove(event.key === 'ArrowUp' ? -1 : 1); }
    }} />;
}

interface Props {
  questions: GradingQuestion[]; items: GradedAnswer[]; allQuestions: GradingQuestion[];
  busy: boolean; selectedId: string | null; pendingDefinitionIds: Set<string>;
  onAnswer: (id: string, answer: string) => void; onReviewed: (id: string, reviewed: boolean) => void;
  onDetail: (id: string) => void; onNextAttention: () => void;
}
export function QuickCheckTable({ questions, allQuestions, items, busy, selectedId, pendingDefinitionIds, onAnswer, onReviewed, onDetail, onNextAttention }: Props) {
  const inputs = useRef(new Map<string, HTMLInputElement>());
  const byId = new Map(items.map((item) => [item.questionId, item]));
  const progress = quickCheckProgress(allQuestions, items);
  const queue = questions.some((q) => byId.get(q.id) && needsQuickReview(byId.get(q.id)!));
  return <section aria-label="Tabel Quick Check" className="min-w-0 space-y-2 rounded-xl border border-indigo-200 bg-white p-3">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-indigo-950">Quick Check</h3>
      <button type="button" disabled={busy || !queue} onClick={onNextAttention} className="min-h-8 rounded-lg border border-amber-300 bg-amber-50 px-2 py-1 text-xs font-semibold text-amber-900 disabled:opacity-50">Berikutnya yang perlu diperiksa</button></div>
    <div className="grid gap-2 text-xs sm:grid-cols-2">
      <p className="rounded-lg bg-indigo-50 p-2 text-indigo-900"><strong>Poin objektif: {progress.objectiveEarned} / {progress.objectivePossible}</strong><span className="block">{progress.objectivePending} butir objektif belum dinilai</span></p>
      <p className="rounded-lg bg-slate-50 p-2 text-slate-700"><strong>Uraian: {progress.essayTotal - progress.essayPending} / {progress.essayTotal} sudah dinilai</strong><span className="block">{progress.essayPending ? 'Evaluasi uraian melalui detail soal atau bagian.' : 'Seluruh skor uraian telah tersedia.'}</span></p>
    </div>
    <p className="text-xs leading-relaxed text-slate-500">Ketik koreksi langsung. Enter / ↑ / ↓ berpindah baris; Alt+Enter membuka detail. Bacaan tidak pasti tidak otomatis menjadi nol. Kunci dan rubrik tetap mengikuti naskah.</p>
    <div className="max-w-full overflow-x-auto rounded-lg border border-slate-200">
      <table className="w-full text-left text-xs"><thead className="bg-slate-50 text-slate-600"><tr>{['No / jenis', 'Jawaban siswa', 'Kunci', 'Skor', 'Bacaan / penilaian', 'Tinjau', 'Detail'].map((heading) => <th key={heading} className="whitespace-nowrap px-2 py-2 font-semibold">{heading}</th>)}</tr></thead>
        <tbody>{questions.map((q, index) => {
          const item = byId.get(q.id); if (!item) return null;
          const label = gradingQuestionNumberLabel(q);
          const answer = formatMatchingAnswer(q, item.answer);
          const needsScan = item.readingStatus === 'unreadable' && item.method !== 'teacher' || item.confidence < 0.85 && item.method !== 'teacher';
          const status = item.reviewed ? 'Sudah ditinjau' : needsScan ? 'Periksa scan' : item.score === null ? 'Belum dinilai' : item.needsReview ? 'Perlu ditinjau' : 'Terbaca jelas';
          const placeholder = q.matchingNumbers ? `${q.matchingNumbers[0]}=a; …` : q.options?.length ? 'A, B, …' : q.statements?.length ? 'Kode pernyataan' : 'Jawaban / buka detail';
          return <tr key={q.id} className={`border-t border-slate-100 ${selectedId === q.id ? 'bg-indigo-50' : item.reviewed ? 'bg-emerald-50/30' : 'bg-white'}`}>
            <td className="px-2 py-2 align-top"><button type="button" disabled={busy} className="font-bold text-indigo-700 underline" onClick={() => onDetail(q.id)}>{label}</button><span className="block whitespace-nowrap text-[10px] text-slate-500">{QUESTION_TYPE_LABELS[q.type]}</span></td>
            <td className="min-w-44 px-2 py-2 align-top"><AnswerCell value={answer} label={`Jawaban cepat nomor ${label}`} placeholder={placeholder} disabled={busy}
              inputRef={(node) => { if (node) inputs.current.set(q.id, node); else inputs.current.delete(q.id); }}
              onChange={(value) => onAnswer(q.id, value)} onDetail={() => onDetail(q.id)}
              onMove={(offset) => { const next = questions[index + offset]; if (next) inputs.current.get(next.id)?.focus(); }} /></td>
            <td className="max-w-40 px-2 py-2 align-top"><div className="line-clamp-2 break-words" title={formatMatchingAnswer(q, q.expected)}><MathText text={formatMatchingAnswer(q, q.expected) || 'Belum ada kunci'} /></div></td>
            <td className="whitespace-nowrap px-2 py-2 align-top font-bold text-slate-800">{item.score ?? '—'} / {q.maxScore}</td>
            <td className={`px-2 py-2 align-top ${item.reviewed ? 'text-emerald-700' : needsQuickReview(item) ? 'text-amber-800' : 'text-slate-600'}`}>{status}<span className="block text-[10px] text-slate-400">{item.method === 'teacher' ? 'Koreksi guru' : `Keyakinan AI ${Math.round(item.confidence * 100)}%`}</span></td>
            <td className="px-2 py-2 align-top"><input type="checkbox" aria-label={`Tinjau nomor ${label}`} checked={item.reviewed} disabled={busy || item.score === null || pendingDefinitionIds.has(q.id)} onChange={(event) => onReviewed(q.id, event.target.checked)} /></td>
            <td className="px-2 py-2 align-top"><button type="button" disabled={busy} className="min-h-8 rounded-md border border-slate-200 px-2 py-1 font-semibold text-indigo-700" aria-label={`Detail soal ${label}`} onClick={() => onDetail(q.id)}>Detail</button></td>
          </tr>;
        })}</tbody></table>
    </div>
    {!questions.length && <p className="p-2 text-xs text-slate-500">Tidak ada soal yang cocok dengan filter.</p>}
  </section>;
}
