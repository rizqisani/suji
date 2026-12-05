import {
  Math as DocxMath, MathFraction, MathRadical, MathRun, MathSubScript,
  MathSuperScript, MathSubSuperScript, type MathComponent, type IRunOptions,
  type ParagraphChild, TextRun,
} from 'docx';
import { DOMParser } from '@xmldom/xmldom';
import { renderFormula, splitMathText } from '../utils/mathText.ts';

// KaTeX's public MathML output is shared by browser and Node exports.
function convertMathNode(node: any): MathComponent[] {
  if (node.nodeType === 3) return node.nodeValue ? [new MathRun(node.nodeValue)] : [];
  if (node.nodeType !== 1) return [];
  const elements = Array.from(node.childNodes as ArrayLike<any>).filter((child: any) => child.nodeType === 1);
  const children = () => Array.from(node.childNodes as ArrayLike<any>).flatMap(convertMathNode);
  const at = (index: number) => elements[index] ? convertMathNode(elements[index]) : [];
  switch (node.localName) {
    case 'math': case 'mrow': case 'mstyle': case 'mpadded': return children();
    case 'semantics': return at(0); // Exclude the TeX annotation (a duplicate of the formula).
    case 'mi': case 'mn': case 'mo': return [new MathRun({ text: node.textContent || '', style: node.getAttribute('mathvariant') === 'normal' ? 'plain' : undefined })];
    case 'mtext': return [new MathRun({ text: node.textContent || '', normalText: true })];
    case 'mspace': return [new MathRun(' ')];
    case 'mfrac': return [new MathFraction({ numerator: at(0), denominator: at(1), type: /^0(px|em|pt)?$/.test(node.getAttribute('linethickness') || '') ? 'noBar' : undefined })];
    case 'msqrt': return [new MathRadical({ children: children() })];
    case 'mroot': return [new MathRadical({ children: at(0), degree: at(1) })];
    case 'msup': return [new MathSuperScript({ children: at(0), superScript: at(1) })];
    case 'msub': return [new MathSubScript({ children: at(0), subScript: at(1) })];
    case 'mover': case 'munder':
      if (node.getAttribute('accent') === 'true' || node.getAttribute('accentunder') === 'true') throw new Error('Aksen belum didukung');
      return node.localName === 'mover'
        ? [new MathSuperScript({ children: at(0), superScript: at(1) })]
        : [new MathSubScript({ children: at(0), subScript: at(1) })];
    case 'msubsup': case 'munderover': return [new MathSubSuperScript({ children: at(0), subScript: at(1), superScript: at(2) })];
    default: throw new Error(`Notasi MathML belum didukung di Word: ${node.localName}`);
  }
}

/** Editable Office equations for standard algebra; keep unsupported source intact. */
export function mathTextRuns(options: IRunOptions): ParagraphChild[] {
  if (typeof options.text !== 'string') return [new TextRun(options)];
  const { text, ...format } = options;
  return splitMathText(text).flatMap((part): ParagraphChild[] => {
    if (part.type === 'text') return [new TextRun({ ...format, text: part.value })];
    try {
      const markup = renderFormula(part.value, part.display, 'mathml');
      const root = new DOMParser().parseFromString(markup, 'application/xml').documentElement;
      const math = root?.localName === 'math' ? root : root?.getElementsByTagName('math')[0];
      if (!math) throw new Error('MathML tidak ditemukan');
      return [new DocxMath({ children: convertMathNode(math) })];
    } catch {
      return [new TextRun({ ...format, text: part.source })];
    }
  });
}
