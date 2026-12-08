import assert from 'node:assert/strict';
import { test } from 'node:test';
import { printElementDirectly, downloadPrintableHtml } from '../src/utils/printPdf.ts';

test('print iframe and HTML download escape hostile titles without changing report content', async () => {
  let html = '';
  let blob: Blob | undefined;
  const originalDocument = globalThis.document;
  const originalTimer = globalThis.setTimeout;
  const originalCreateUrl = URL.createObjectURL;
  const title = '</title><script>window.pwned=1</script>&"';
  const frame = { style: {}, contentWindow: { document: { open() {}, write(value: string) { html = value; }, close() {} } } };
  globalThis.document = {
    getElementById: () => ({ outerHTML: '<main>Report</main>' }),
    querySelectorAll: () => [],
    createElement: (tag: string) => tag === 'iframe' ? frame : { click() {} },
    body: { appendChild() {} },
  } as any;
  globalThis.setTimeout = (() => 0) as any;
  URL.createObjectURL = (value) => { blob = value as Blob; return 'blob:test'; };
  try {
    printElementDirectly('report', title);
    assert.ok(html.includes('<title>&lt;/title&gt;&lt;script&gt;'));
    assert.ok(!html.includes('<script>window.pwned'));
    assert.ok(html.includes('<main>Report</main>'));
    downloadPrintableHtml('report', title);
    const downloaded = await blob!.text();
    assert.ok(downloaded.includes('<title>&lt;/title&gt;&lt;script&gt;'));
    assert.ok(!downloaded.includes('<script>window.pwned'));
  } finally {
    globalThis.document = originalDocument;
    globalThis.setTimeout = originalTimer;
    URL.createObjectURL = originalCreateUrl;
  }
});
