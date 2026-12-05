import katex from 'katex';

export type MathTextPart =
  | { type: 'text'; value: string }
  | { type: 'math'; value: string; source: string; display: boolean };

function isEscaped(text: string, index: number): boolean {
  let count = 0;
  while (index > 0 && text[--index] === '\\') count++;
  return count % 2 === 1;
}

/** Only explicit delimiters are interpreted; ordinary prose stays untouched. */
export function splitMathText(text: string): MathTextPart[] {
  const parts: MathTextPart[] = [];
  const delimiters = [['$$', '$$', true], ['\\[', '\\]', true], ['\\(', '\\)', false], ['$', '$', false]] as const;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    if (isEscaped(text, i)) continue;
    const delimiter = delimiters.find(([open]) => text.startsWith(open, i));
    if (!delimiter) continue;
    const [open, close, display] = delimiter;
    let end = i + open.length;
    while ((end = text.indexOf(close, end)) !== -1) {
      if (!isEscaped(text, end) && !(close === '$' && /[0-9$]/.test(text[end + 1] || ''))) break;
      end += close.length;
    }
    if (end < 0) { i += open.length - 1; continue; }
    const value = text.slice(i + open.length, end);
    if (!value.trim() || (open === '$' && value.includes('\n'))) continue;
    if (i > start) parts.push({ type: 'text', value: text.slice(start, i) });
    parts.push({ type: 'math', value, source: text.slice(i, end + close.length), display });
    i = end + close.length - 1;
    start = i + 1;
  }
  if (start < text.length) parts.push({ type: 'text', value: text.slice(start) });
  return parts;
}

/** Break prose into paragraphs without cutting a multiline equation in half. */
export function splitMathLines(text: string): string[] {
  const lines = [''];
  for (const part of splitMathText(text.replace(/\r\n/g, '\n'))) {
    if (part.type === 'math') { lines[lines.length - 1] += part.source; continue; }
    const fragments = part.value.split(/\n+/);
    lines[lines.length - 1] += fragments[0];
    lines.push(...fragments.slice(1));
  }
  return lines;
}

export function containsMathText(value: unknown): boolean {
  if (typeof value === 'string') return splitMathText(value).some((part) => part.type === 'math');
  if (Array.isArray(value)) return value.some(containsMathText);
  if (value && typeof value === 'object') return Object.values(value).some(containsMathText);
  return false;
}

export function renderFormula(value: string, display = false, output: 'htmlAndMathml' | 'mathml' = 'htmlAndMathml'): string {
  return katex.renderToString(value, {
    displayMode: display,
    output,
    throwOnError: true,
    trust: false,
    strict: 'ignore',
    maxExpand: 200,
    maxSize: 20,
  });
}

export const MATH_TEMPLATES = [
  { label: '√ Akar', formula: '\\sqrt{#}' },
  { label: 'ⁿ√ Akar n', formula: '\\sqrt[3]{#}' },
  { label: 'xⁿ Pangkat', formula: '#^{2}' },
  { label: 'xₙ Indeks', formula: '#_{1}' },
  { label: 'a/b Pecahan', formula: '\\frac{#}{2}' },
  { label: 'log', formula: '\\log_{2}{#}' },
  { label: 'ln', formula: '\\ln{#}' },
  { label: 'sin', formula: '\\sin{#}' },
  { label: 'cos', formula: '\\cos{#}' },
  { label: 'tan', formula: '\\tan{#}' },
  { label: 'Σ Jumlah', formula: '\\sum_{i=1}^{n}{#}' },
  { label: '∫ Integral', formula: '\\int_{0}^{1}{#}\\,dx' },
  { label: 'lim', formula: '\\lim_{x\\to 0}{#}' },
  ...['\\pi', '\\theta', '\\alpha', '\\beta', '\\Delta', '\\infty', '\\pm', '\\times', '\\div', '\\leq', '\\geq', '\\neq', '\\approx', '\\in', '\\cup', '\\cap', '{}^{\\circ}'].map((formula, i) => ({
    label: ['π', 'θ', 'α', 'β', 'Δ', '∞', '±', '×', '÷', '≤', '≥', '≠', '≈', '∈', '∪', '∩', '°'][i], formula,
  })),
];

/** Wrap the selection as math, or insert directly inside an existing formula. */
export function insertMathTemplate(text: string, start: number, end: number, template: string) {
  const selected = text.slice(start, end);
  const formula = template.replace('#', selected || 'x');
  let offset = 0;
  const insideMath = splitMathText(text).some((part) => {
    const partStart = offset;
    offset += part.type === 'math' ? part.source.length : part.value.length;
    const delimiterLength = part.type === 'math' && part.source.startsWith('$') && !part.display ? 1 : 2;
    return part.type === 'math' && start >= partStart + delimiterLength && end <= offset - delimiterLength;
  });
  const inserted = insideMath ? formula : `$${formula}$`;
  const placeholder = template.indexOf('#');
  const selectionStart = start + (insideMath ? 0 : 1) + (placeholder >= 0 ? placeholder : formula.length);
  return {
    value: text.slice(0, start) + inserted + text.slice(end),
    selectionStart,
    selectionEnd: selectionStart + (placeholder >= 0 ? (selected || 'x').length : 0),
  };
}
