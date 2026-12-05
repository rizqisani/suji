import React, { useId, useRef, useState } from 'react';
import { MathText } from './MathText';
import { insertMathTemplate, MATH_TEMPLATES, splitMathText } from '../utils/mathText';

type MathInputProps = Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'value'> & {
  value: string;
  singleLine?: boolean;
};

/** A plain-text field with optional formula templates and a live typeset preview. */
export function MathInput({ value, onChange, className = '', singleLine, rows, ...props }: MathInputProps) {
  const input = useRef<HTMLTextAreaElement>(null);
  const [expanded, setExpanded] = useState(false);
  const toolbarId = useId();
  const hasMath = splitMathText(value).some((part) => part.type === 'math');

  const insert = (template: string) => {
    const element = input.current;
    if (!element) return;
    const next = insertMathTemplate(value, element.selectionStart, element.selectionEnd, template);
    // Dispatch a real input event so React onChange receives the actual textarea.
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
    setter.call(element, next.value);
    element.dispatchEvent(new Event('input', { bubbles: true }));
    requestAnimationFrame(() => {
      element.focus();
      element.setSelectionRange(next.selectionStart, next.selectionEnd);
    });
  };

  return <div className={`math-input min-w-0 ${className}`}>
    <textarea {...props} ref={input} value={value} onChange={onChange} rows={rows || (singleLine ? 1 : 2)}
      aria-label={props['aria-label'] || props.placeholder || 'Teks soal atau rumus matematika'}
      className="no-print block w-full min-w-0 resize-y bg-transparent outline-none font-inherit" />
    <div className="no-print font-sans text-[11px] font-normal not-italic text-slate-600">
      <button type="button" disabled={props.disabled || props.readOnly} aria-expanded={expanded} aria-controls={toolbarId}
        onClick={() => setExpanded(!expanded)} className="mt-1 rounded px-1.5 py-0.5 text-indigo-700 hover:bg-indigo-50 focus-visible:outline-2">
        ∑ Rumus {expanded ? '▴' : '▾'}
      </button>
      {expanded && <div id={toolbarId} className="mt-1 space-y-1.5 rounded border border-indigo-100 bg-indigo-50/50 p-2">
        <div className="flex flex-wrap gap-1" role="group" aria-label="Sisipkan notasi matematika">
          {MATH_TEMPLATES.map(({ label, formula }) => <button key={label} type="button" title={`Sisipkan ${label}`}
            onMouseDown={(event) => event.preventDefault()} onClick={() => insert(formula)}
            className="rounded border border-indigo-200 bg-white px-2 py-1 text-indigo-900 hover:bg-indigo-100 focus-visible:outline-2">{label}</button>)}
        </div>
        <p>Pilih teks lalu klik notasi, atau ketik rumus di antara $...$. Contoh: {'$\\sqrt{25}$'}, {'$x^{2}$'}, {'$\\log_{2}{8}$'}. Gunakan $$...$$ untuk rumus terpisah.</p>
      </div>}
    </div>
    <div className={hasMath || expanded ? 'math-preview mt-1 border-t border-slate-200 pt-1 whitespace-pre-wrap font-serif text-sm font-normal not-italic text-black' : 'math-preview hidden print:block whitespace-pre-wrap'}>
      <span className="no-print block font-sans text-[10px] text-slate-500">Pratinjau</span>
      <MathText text={value} />
    </div>
  </div>;
}
