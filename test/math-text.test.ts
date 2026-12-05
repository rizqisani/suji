import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Document, Paragraph, Packer } from 'docx';
import { renderToStaticMarkup } from 'react-dom/server';
import React from 'react';
import { unzipSync, strFromU8 } from 'fflate';
import { splitMathText, splitMathLines, insertMathTemplate, MATH_TEMPLATES, renderFormula } from '../src/utils/mathText.ts';
import { MathText } from '../src/components/MathText.tsx';
import { mathTextRuns } from '../src/renderer/mathDocx.ts';
import { SAMPLE_EXAMS } from '../src/data/defaultPresets.ts';
import { createDocumentByDocType } from '../src/renderer/documentFactory.ts';

test('mixed prose and all four delimiters preserve the original content', () => {
  const source = String.raw`Akar $\sqrt{25}$, \(x^{2}\), $$\frac{a}{b}$$ dan \[\log_{2}8\].`;
  const parts = splitMathText(source);
  assert.equal(parts.filter((part) => part.type === 'math').length, 4);
  assert.equal(parts.map((part) => part.type === 'math' ? part.source : part.value).join(''), source);
  assert.deepEqual(parts.filter((part) => part.type === 'math').map((part) => part.display), [false, false, true, true]);
});

test('ordinary prose, currency, escaped and incomplete delimiters stay intact', () => {
  for (const source of ['Harga $100 dan $200', String.raw`Harga \$10`, '$$x$', '$x', 'Akar √25 dan x², Rp 5.000', 'Teks <script>alert(1)</script>']) {
    assert.deepEqual(splitMathText(source), [{ type: 'text', value: source }]);
  }
});

test('multiline display math is not split into separate Word paragraphs', () => {
  assert.deepEqual(splitMathLines('Awal\n$$x^2\n+ y^2$$\nAkhir'), ['Awal', '$$x^2\n+ y^2$$', 'Akhir']);
});

test('templates wrap selected prose and nest within existing formulas', () => {
  const wrapped = insertMathTemplate('Nilai 25 adalah', 6, 8, '\\sqrt{#}');
  assert.equal(wrapped.value, 'Nilai $\\sqrt{25}$ adalah');
  assert.equal(wrapped.value.slice(wrapped.selectionStart, wrapped.selectionEnd), '25');
  const nested = insertMathTemplate('$x^{2}$', 1, 2, '\\sqrt{#}');
  assert.equal(nested.value, '$\\sqrt{x}^{2}$');
  const inserted = insertMathTemplate('', 0, 0, '\\pi');
  assert.equal(inserted.value, '$\\pi$');
  for (const template of MATH_TEMPLATES) assert.doesNotThrow(() => renderFormula(template.formula.replace('#', 'x')));
});

test('typeset math is safe, accessible and invalid formulas remain visible', () => {
  const html = renderToStaticMarkup(React.createElement(MathText, { text: 'Soal <img src=x onerror=alert(1)> $\\sqrt{25}$ dan $\\invalid{x}$' }));
  assert.match(html, /class="katex"/);
  assert.match(html, /<math/);
  assert.match(html, /&lt;img/);
  assert.doesNotMatch(html, /<img/);
  assert.match(html, /math-error/);
  const unsafe = renderFormula(String.raw`\href{javascript:alert(1)}{x}`);
  assert.doesNotMatch(unsafe, /href=/);
});

test('Word exports editable radicals, fractions, powers, logarithms and Greek symbols', async () => {
  const source = String.raw`Hitung $\sqrt[3]{x^{2}} + \frac{a}{b} + \log_{2}8 + \pi$.`;
  const doc = new Document({ sections: [{ children: [new Paragraph({ children: mathTextRuns({ text: source, size: 22 }) })] }] });
  const files = unzipSync(await Packer.toBuffer(doc));
  const xml = strFromU8(files['word/document.xml']);
  for (const tag of ['m:oMath', 'm:rad', 'm:sSup', 'm:f', 'm:sSub']) assert.ok(xml.includes(`<${tag}>`), tag);
  assert.ok(xml.includes('π'));
  assert.ok(!xml.includes('\\sqrt'));
});

test('unsupported or malformed Word formulas retain their complete source', async () => {
  const source = String.raw`$\begin{matrix}1&2\end{matrix}$ et $\sqrt{$`;
  const doc = new Document({ sections: [{ children: [new Paragraph({ children: mathTextRuns({ text: source }) })] }] });
  const xml = strFromU8(unzipSync(await Packer.toBuffer(doc))['word/document.xml']);
  assert.match(xml, /\\begin\{matrix\}1&amp;2\\end\{matrix\}/);
  assert.ok(xml.includes('$\\sqrt{$'));
  assert.ok(!xml.includes('<m:oMath>'));
});

test('exam and supporting Word documents carry equations through the real export flow', async () => {
  const exam = structuredClone(SAMPLE_EXAMS[0]);
  const formula = String.raw`$\sqrt{x^{2}} + \frac{1}{2} + \log_{2}{8}$`;
  for (const section of [exam.multipleChoice, exam.complexMultipleChoice, exam.shortAnswer, exam.essay]) {
    for (const question of section) Object.assign(question, { question: formula, explanation: formula, indicator: formula, materialScope: formula });
  }
  for (const question of exam.multipleChoice) for (const option of question.options) option.text = formula;
  for (const question of exam.shortAnswer) question.correctAnswer = formula;
  for (const question of exam.essay) Object.assign(question, { expectedAnswer: formula, scoringRubric: [{ criteria: formula, points: 5 }] });
  for (const question of exam.matching) Object.assign(question, { instruction: formula, pairs: [{ premise: formula, match: formula }] });
  exam.scoringGuidelines.formula = formula;
  for (const type of ['naskah', 'kunci', 'kisi-kisi', 'rubrik', 'kartu-soal'] as const) {
    const document = await createDocumentByDocType(exam, type);
    const xml = strFromU8(unzipSync(await Packer.toBuffer(document))['word/document.xml']);
    assert.ok(xml.includes('<m:rad>'), `${type}: radical`);
    assert.ok(xml.includes('<m:f>'), `${type}: fraction`);
    assert.ok(xml.includes('<m:sSup>'), `${type}: exponent`);
    assert.ok(!xml.includes('\\sqrt'), `${type}: no raw supported LaTeX`);
  }
});
