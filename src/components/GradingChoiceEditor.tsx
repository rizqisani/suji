import React, { useEffect, useState } from 'react';
import type { GradingQuestion } from '../types/grading';
import { CHOICE_FORMATS, type ChoiceFormatId } from '../utils/choiceFormats';
import { applyChoiceDefinition, getChoiceFormat } from '../utils/gradingChoice';
import { optionAnswerTokens } from '../utils/gradingAnswers';
import { MathText } from './MathText';
import type { MultiSelectScoring } from '../types/exam';

export function GradingChoiceEditor({ question, disabled, onApply }: { question: GradingQuestion; disabled: boolean; onApply: (question: GradingQuestion) => void }) {
  const [draft, setDraft] = useState(question);
  const [error, setError] = useState('');
  useEffect(() => { setDraft(question); setError(''); }, [question]);
  const format = getChoiceFormat(draft);
  const multi = format === 'pgk_multi_select';
  const field = 'mt-1 w-full rounded-lg border border-slate-300 bg-white px-2 py-2 text-xs text-slate-900';
  return <details className="mt-2 rounded-lg border border-indigo-200 bg-indigo-50/40 p-2 text-xs text-slate-700">
    <summary className="cursor-pointer font-bold text-indigo-800">Perbaiki format soal dan kunci</summary>
    <p className="mt-2 leading-relaxed">Pilih format yang sesuai dengan soal generator. Perubahan berlaku untuk hasil pemeriksaan ini dan menghitung ulang skor. Tanda siswa tetap dicatat; kunci tidak diambil dari jawaban siswa.</p>
    <fieldset disabled={disabled} className="mt-2 space-y-2">
      <label className="block font-semibold">Format penilaian
        <select aria-label={`Format penilaian nomor ${question.number}`} className={field} value={format} onChange={(event) => {
          try { setDraft(applyChoiceDefinition(draft, { questionId: draft.id, format: event.target.value as ChoiceFormatId })); setError(''); }
          catch (e) { setError((e as Error).message); }
        }}>{CHOICE_FORMATS.map((entry) => <option key={entry.id} value={entry.id}>{entry.label}</option>)}</select>
      </label>
      {multi && <label className="block font-semibold">Rubrik PG kompleks multi-pilih<select aria-label={`Rubrik nomor ${question.number}`} className={field} value={draft.multiSelectScoring || 'exact_match'} onChange={(event) => setDraft({ ...draft, multiSelectScoring: event.target.value as MultiSelectScoring })}>
        <option value="per_correct_capped">1 poin per pilihan benar; kelebihan pilihan = 0</option><option value="exact_match">Skor penuh hanya jika semua tepat</option>
      </select><span className="mt-1 block font-normal">Pada rubrik poin per pilihan benar, skor maksimum mengikuti jumlah kunci. Satu benar dan satu salah tetap mendapat 1 poin selama tidak melebihi batas pilihan.</span></label>}
      {format === 'pgk_custom' && <div className="grid grid-cols-2 gap-2">{(['positive', 'negative', 'positiveLabel', 'negativeLabel'] as const).map((key) => <label key={key}>{({ positive: 'Kode positif', negative: 'Kode negatif', positiveLabel: 'Label positif', negativeLabel: 'Label negatif' })[key]}<input aria-label={`${key} nomor ${question.number}`} className={field} maxLength={key.endsWith('Label') ? 100 : 40} value={draft.statementLabels?.[key] || ''} onChange={(event) => setDraft({ ...draft, statementLabels: { ...draft.statementLabels!, [key]: event.target.value } })} /></label>)}</div>}
      <div className="font-semibold">Kunci jawaban guru {multi ? '(boleh lebih dari satu)' : ''}</div>
      {draft.options?.map((option) => {
        const selected = optionAnswerTokens(draft, draft.expected);
        return <label key={option.key} className="flex items-start gap-2 rounded border border-indigo-100 bg-white p-2"><input type={multi ? 'checkbox' : 'radio'} name={`grading-key-${question.id}`} checked={selected.includes(option.key)} onChange={() => {
          const next = new Set(selected); if (next.has(option.key)) next.delete(option.key); else next.add(option.key);
          setDraft({ ...draft, expected: multi ? draft.options!.filter((item) => next.has(item.key)).map((item) => item.key).join(', ') : option.key });
        }} /><span><strong>{option.key}.</strong> <MathText text={option.text} /></span></label>;
      })}
      {draft.statements?.map((statement, i) => <label key={i} className="block rounded border border-indigo-100 bg-white p-2"><span>{i + 1}. <MathText text={statement.text} /></span><select aria-label={`Kunci pernyataan ${i + 1} nomor ${question.number}`} className={field} value={statement.correct ? 'positive' : 'negative'} onChange={(event) => setDraft({ ...draft, statements: draft.statements!.map((item, index) => index === i ? { ...item, correct: event.target.value === 'positive' } : item) })}><option value="positive">{draft.statementLabels?.positiveLabel || draft.statementLabels?.positive}</option><option value="negative">{draft.statementLabels?.negativeLabel || draft.statementLabels?.negative}</option></select></label>)}
      {error && <p role="alert" className="text-red-700">{error}</p>}
      <button type="button" className="rounded-lg bg-indigo-700 px-3 py-2 font-semibold text-white disabled:opacity-50" onClick={() => {
        try {
          const next = applyChoiceDefinition(question, { questionId: question.id, format, expected: draft.expected, statementAnswers: draft.statements?.map((statement) => statement.correct), labels: draft.statementLabels, multiSelectScoring: draft.multiSelectScoring });
          onApply(next); setError('');
        } catch (e) { setError((e as Error).message); }
      }}>Terapkan format dan kunci</button>
      <p className="leading-relaxed text-slate-500">Setelah menerapkan, klik Simpan tinjauan, lalu tinjau ulang butir yang berubah. Bobot bagian tetap mengikuti pemeriksaan semula. Kunci naskah di Bank Soal tidak diubah.</p>
    </fieldset>
  </details>;
}
