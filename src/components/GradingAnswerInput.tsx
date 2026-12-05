import React from 'react';
import type { GradingQuestion } from '../types/grading';
import { normalizeGradingAnswer, optionAnswerTokens } from '../utils/gradingAnswers';
import { MathText } from './MathText';
import { getChoiceFormat, gradingMultiSelectRubric } from '../utils/gradingChoice';
import { formatMatchingAnswer } from '../utils/gradingMatching';

interface Props {
  question: GradingQuestion;
  value: string;
  disabled?: boolean;
  blank: boolean;
  onChange: (answer: string, blank?: boolean) => void;
}
const field = 'mt-1 w-full rounded-lg border border-slate-300 bg-white min-h-8 px-2.5 py-1.5 text-sm text-slate-900';
const romans = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII', 'XIII', 'XIV', 'XV', 'XVI', 'XVII', 'XVIII', 'XIX', 'XX'];

export function GradingAnswerInput({ question, value, disabled, blank, onChange }: Props) {
  const answerText = formatMatchingAnswer(question, value);
  const compactAnswer = answerText.length <= 80 && !answerText.includes('\n');
  const textEditor = <label className="block text-xs font-semibold text-slate-600">Jawaban siswa (dapat diperbaiki)<textarea className={field} rows={question.type === 'essay' ? 4 : 2} maxLength={12000} value={formatMatchingAnswer(question, value)} disabled={disabled}
    placeholder={question.options?.length ? 'Contoh: A, C atau A dan C' : question.statements?.length ? 'Kode jawaban sesuai urutan pernyataan' : question.type === 'matching' ? question.matchingNumbers ? `Contoh: ${question.matchingNumbers[0]}=a; ${question.matchingNumbers[1] ?? question.matchingNumbers[0]}=b` : 'Contoh: A=II; B=I' : 'Salin jawaban yang terlihat pada scan'} onChange={(event) => onChange(event.target.value)} /></label>;
  const structured = Boolean(question.options?.length || question.statements?.length || question.pairs?.length);
  const multi = getChoiceFormat(question) === 'pgk_multi_select';
  const tokens = optionAnswerTokens(question, value);
  const validOptions = new Set(tokens).size === tokens.length && tokens.every((key) => question.options?.some((option) => option.key === key));
  return <div className="mt-1.5 space-y-1.5">
    {question.options?.length ? <fieldset disabled={disabled} className="space-y-1.5">
      <legend className="text-xs font-semibold text-slate-700">Jawaban siswa · tandai semua opsi yang dipilih siswa</legend>
      <p className="text-xs text-slate-500">{multi ? `Kunci acuan: ${question.expected || 'belum tersedia'}. Satu atau beberapa pilihan siswa dapat dicatat.` : `Kunci acuan: ${question.expected || 'belum tersedia'}. Format saat ini satu-jawaban; beberapa tanda siswa tetap dapat dicatat dan diberi skor 0. Gunakan Perbaiki format soal dan kunci bila seharusnya PG kompleks.`}</p>
      {multi && <p className="rounded-lg bg-indigo-50 p-2 text-xs text-indigo-900">{gradingMultiSelectRubric(question)}</p>}
      {question.options.map((option) => <label key={option.key} className="flex items-start gap-2 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-800">
        <input className="mt-1 shrink-0" type="checkbox" name={`student-answer-${question.id}`} checked={tokens.includes(option.key)}
          onChange={() => {
            const keys = new Set(tokens.filter((key) => question.options!.some((candidate) => candidate.key === key)));
            if (keys.has(option.key)) keys.delete(option.key); else keys.add(option.key);
            onChange(question.options!.filter((candidate) => keys.has(candidate.key)).map((candidate) => candidate.key).join(', '));
          }} />
        <span><strong>{option.key}.</strong> <MathText text={option.text} /></span>
      </label>)}
      {value && !validOptions && <p role="status" className="rounded-lg bg-amber-50 p-2 text-xs text-amber-800">Bacaan: {value}. Bacaan memuat opsi tidak valid atau duplikat; cocokkan dengan scan.</p>}
      <button type="button" onClick={() => onChange('')} className="text-xs font-semibold text-indigo-700">Hapus pilihan</button>
    </fieldset> : question.statements?.length ? <fieldset disabled={disabled} className="space-y-1.5">
      <legend className="text-xs font-semibold text-slate-700">Jawaban siswa per pernyataan</legend>
      {question.statements.map((statement, index) => {
        const values = value ? normalizeGradingAnswer(question, value).split(/[,;\n]+/).map((v) => v.trim()) : [];
        return <label key={index} className="block rounded-lg border border-slate-200 p-2 text-sm text-slate-800"><span>{index + 1}. <MathText text={statement.text} /></span>
          <select aria-label={`Jawaban pernyataan ${index + 1}`} className={field} value={values[index] || '?'} onChange={(event) => { const next = question.statements!.map((_, i) => values[i] || '?'); next[index] = event.target.value; onChange(next.join(', ')); }}>
            <option value="?">Belum terbaca / belum dipilih</option><option value={question.statementLabels!.positive}>{question.statementLabels!.positiveLabel || question.statementLabels!.positive}</option><option value={question.statementLabels!.negative}>{question.statementLabels!.negativeLabel || question.statementLabels!.negative}</option><option value="-">Dikosongkan siswa</option>
          </select></label>;
      })}
    </fieldset> : question.pairs?.length ? <fieldset disabled={disabled} className="space-y-1.5">
      <legend className="text-xs font-semibold text-slate-700">Jodohkan nomor dengan pilihan jawaban siswa</legend>
      <p className="text-xs text-slate-500">Pilih huruf yang ditulis siswa untuk setiap nomor. Label dan urutan pilihan mengikuti naskah acuan.</p>
      <div className="grid gap-2 lg:grid-cols-[minmax(0,42fr)_minmax(0,58fr)]">
      <div className="min-w-0 space-y-1.5">
      {question.pairs.map((pair, index) => {
        const letter = String.fromCharCode(65 + index);
        const pairs = normalizeGradingAnswer(question, value).split(/[,;\n]+/).map((part) => /^([A-Z])\s*[=:–-]\s*([IVX]+|\d+)$/i.exec(part.trim())).filter(Boolean);
        const current = pairs.find((entry) => entry![1].toUpperCase() === letter)?.[2]?.toUpperCase();
        const selected = current && /^\d+$/.test(current) ? current : current ? String(romans.indexOf(current) + 1) : '';
        return <div key={letter} className="min-w-0 rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm text-slate-800">
          <div className="flex items-start justify-between gap-2"><span className="min-w-0 break-words"><strong>{question.matchingNumbers?.[index] ?? letter}.</strong> <MathText text={pair.premise} /></span>
          <div className="flex shrink-0 items-center gap-2"><span aria-hidden="true" className="pt-2 text-slate-400">→</span>
          <select aria-label={`Jawaban pasangan ${question.matchingNumbers?.[index] ?? letter}`} disabled={disabled} className="min-h-10 rounded-lg border border-indigo-200 bg-indigo-50 px-2 py-1 text-sm font-semibold text-indigo-900" value={selected} onChange={(event) => { const next = new Map(pairs.map((entry) => [entry![1].toUpperCase(), entry![2].toUpperCase()])); if (event.target.value) next.set(letter, event.target.value); else next.delete(letter); onChange([...next].sort().map(([premise, target]) => `${premise}=${target}`).join('; ')); }}>
            <option value="">—</option>{question.choices?.map((_, i) => <option key={i} value={String(i + 1)}>{question.matchingChoiceLabels?.[i] || romans[i] || i + 1}</option>)}
          </select></div></div>
          <p className="mt-1.5 break-words text-xs leading-relaxed text-slate-600">{selected ? <><strong>{question.matchingChoiceLabels?.[Number(selected) - 1] || romans[Number(selected) - 1] || selected}.</strong> <MathText text={question.choices?.[Number(selected) - 1] || ''} /></> : 'Belum dipilih / kosong'}</p>
        </div>;
      })}
      </div>
      <div className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-2">
        <p className="mb-1.5 text-xs font-semibold text-slate-700">Pilihan jawaban pada naskah</p>
        <div className="space-y-2">{question.choices?.map((choice, index) => <div key={index} className="flex gap-2 text-sm text-slate-800"><strong className="shrink-0 text-indigo-800">{question.matchingChoiceLabels?.[index] || romans[index] || index + 1}.</strong><span className="min-w-0 break-words"><MathText text={choice} /></span></div>)}</div>
      </div>
      </div>
      <p className="text-xs text-slate-500">Pasangan yang tidak diisi tidak mendapat poin. Pastikan seluruh pasangan telah diperiksa sebelum memberi skor.</p>
    </fieldset> : textEditor}
    <div className="flex flex-wrap items-start gap-x-3 gap-y-1.5">
      <div className="min-w-0 flex-1 space-y-1.5">
        {structured && <details className="text-xs text-slate-600"><summary className="cursor-pointer font-semibold">Sunting teks bacaan secara langsung</summary><div className="mt-1.5">{textEditor}</div></details>}
        <label className="flex items-start gap-2 text-xs text-slate-600"><input className="mt-0.5 shrink-0" type="checkbox" checked={blank} disabled={disabled} onChange={(event) => onChange('', event.target.checked)} /> Jawaban nomor ini benar-benar kosong pada scan</label>
      </div>
      {question.type !== 'essay' && answerText && <p className={`ml-auto whitespace-pre-wrap break-words text-right text-2xl font-semibold leading-relaxed text-slate-900 ${compactAnswer ? 'min-w-10 max-w-[45%]' : 'w-full'}`}><MathText text={answerText} /></p>}
    </div>
  </div>;
}
