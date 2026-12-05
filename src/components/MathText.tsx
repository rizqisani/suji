import React, { memo } from 'react';
import { renderFormula, splitMathText } from '../utils/mathText';

export const MathText = memo(function MathText({ text }: { text?: string | null }) {
  return <>{splitMathText(text || '').map((part, index) => {
    if (part.type === 'text') return <React.Fragment key={index}>{part.value}</React.Fragment>;
    try {
      const html = renderFormula(part.value, part.display);
      return <span key={index} className={part.display ? 'math-formula math-display' : 'math-formula'} dangerouslySetInnerHTML={{ __html: html }} />;
    } catch {
      return <span key={index} className="math-error" title="Rumus belum valid. Periksa penulisan dan kurungnya.">{part.source}</span>;
    }
  })}</>;
});
