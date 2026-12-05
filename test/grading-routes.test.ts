import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer, type Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import type { GradingRecord } from '../src/types/grading.ts';
import { gradingExam, extractedFixture } from './helpers/gradingFixture.ts';

test('vision API, persistent records, review validation and optimistic edits work end to end', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'suji-grading-test-'));
  const keys = ['APP_LOCAL_MODE', 'APP_DATA_DIR', 'APP_ENCRYPTION_KEY', 'APP_WEB_DIST', 'NODE_ENV'] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { APP_LOCAL_MODE: 'true', APP_DATA_DIR: directory, APP_ENCRYPTION_KEY: 'c'.repeat(64), APP_WEB_DIST: directory, NODE_ENV: 'production' });
  let appServer: Server | undefined;
  let closeDatabase: (() => void) | undefined;
  let receivedMessages: any[] = [];
  let calls = 0;
  let receivedModel = '';
  let gatewayFailure = 0;
  let modelResult: unknown = extractedFixture();
  const gateway = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString());
    calls++;
    receivedModel = body.model;
    receivedMessages = body.messages;
    if (gatewayFailure) {
      res.writeHead(gatewayFailure, { 'Content-Type': 'text/html' });
      res.end('<!DOCTYPE html><html><head><title>524: A timeout occurred</title></head><body>Proxy details</body></html>');
      return;
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(modelResult) } }] }));
  });
  t.after(async () => {
    for (const server of [appServer, gateway]) if (server?.listening) await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
    closeDatabase?.();
    await rm(directory, { recursive: true, force: true });
    for (const key of keys) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
  });
  await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  const gatewayAddress = gateway.address(); assert.ok(gatewayAddress && typeof gatewayAddress !== 'string');
  const { setupServer } = await import('../server.ts');
  ({ closeDatabase } = await import('../src/server/database.ts'));
  appServer = await setupServer({ host: '127.0.0.1', port: 0 });
  const address = appServer.address(); assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  const headers = { 'Content-Type': 'application/json', 'x-ai-gateway-config': JSON.stringify({ baseUrl: `http://127.0.0.1:${gatewayAddress.port}/v1`, model: 'test-vision', apiKey: 'test-only' }) };
  const exam = gradingExam();
  const png = await sharp({ create: { width: 64, height: 96, channels: 3, background: 'white' } }).png().toBuffer();
  const pages = [1, 2].map((index) => ({ id: `page-${index}`, name: `Halaman ${index}`, width: 9999, height: 9999, dataUrl: `data:image/png;base64,${png.toString('base64')}` }));
  const post = (body: unknown) => fetch(`${origin}/api/grade-answer-sheet`, { method: 'POST', headers, body: JSON.stringify(body) });

  assert.equal((await post({ exam, pages: [] })).status, 400);
  assert.equal((await post({ exam, pages: [{ dataUrl: 'data:image/svg+xml;base64,PHN2Zz4=' }] })).status, 400);
  assert.equal((await post({ exam, pages: [{ ...pages[0], dataUrl: pages[0].dataUrl.replace('image/png', 'image/jpeg') }] })).status, 400);
  assert.equal(calls, 0);

  const textOnlyHeaders = { ...headers, 'x-ai-gateway-config': JSON.stringify({ baseUrl: `http://127.0.0.1:${gatewayAddress.port}/v1`, model: 'openai-gpt-oss-120b', apiKey: 'test-only' }) };
  const unsupported = await fetch(`${origin}/api/grade-answer-sheet`, { method: 'POST', headers: textOnlyHeaders, body: JSON.stringify({ exam, pages }) });
  assert.equal(unsupported.status, 502);
  assert.match((await unsupported.json()).error, /hanya memproses teks/);
  assert.equal(calls, 0);
  const visionRejected = await fetch(`${origin}/api/ai-gateway/test-vision`, { method: 'POST', headers, body: JSON.stringify({ config: JSON.parse(textOnlyHeaders['x-ai-gateway-config']) }) });
  assert.equal(visionRejected.status, 400);
  assert.equal(calls, 0);
  const manual = await post({ exam, pages, manual: true });
  const manualRecord = (await manual.json()).record as GradingRecord;
  assert.ok(manualRecord.items.every((item) => item.score === null));
  assert.equal(calls, 0);
  await fetch(`${origin}/api/grading-records/${manualRecord.id}?version=1`, { method: 'DELETE' });

  gatewayFailure = 524;
  const callsBeforeTimeout = calls;
  const timedOut = await post({ exam, pages });
  assert.equal(timedOut.status, 502);
  const timeoutError = (await timedOut.json()).error;
  assert.match(timeoutError, /AI Gateway \(524\).*Batas waktu/);
  assert.doesNotMatch(timeoutError, /DOCTYPE|<html|Proxy details/);
  assert.equal(calls, callsBeforeTimeout + 1); // No automatic duplicate paid requests.
  assert.equal((await (await fetch(`${origin}/api/grading-records?examId=${exam.id}`)).json()).records.length, 0);
  const timedOutVision = await fetch(`${origin}/api/ai-gateway/test-vision`, { method: 'POST', headers, body: JSON.stringify({ config: JSON.parse(headers['x-ai-gateway-config']) }) });
  assert.match((await timedOutVision.json()).error, /524.*Batas waktu/);
  const timedOutConnection = await fetch(`${origin}/api/ai-gateway/test-connection`, { method: 'POST', headers, body: JSON.stringify({ config: JSON.parse(headers['x-ai-gateway-config']) }) });
  assert.match((await timedOutConnection.json()).error, /524.*Batas waktu/);
  gatewayFailure = 0;

  const separateVision = await fetch(`${origin}/api/grade-answer-sheet`, { method: 'POST', headers: { ...headers, 'x-ai-gateway-config': JSON.stringify({ baseUrl: `http://127.0.0.1:${gatewayAddress.port}/v1`, model: 'openai-gpt-oss-120b', visionModel: 'test-vision', apiKey: 'test-only' }) }, body: JSON.stringify({ exam, pages }) });
  assert.equal(separateVision.status, 200);
  assert.equal(receivedModel, 'test-vision');
  const separateRecord = (await separateVision.json()).record as GradingRecord;
  await fetch(`${origin}/api/grading-records/${separateRecord.id}?version=1`, { method: 'DELETE' });

  const response = await post({ exam, pages });
  assert.equal(response.status, 200, await response.clone().text());
  const { record } = await response.json() as { record: GradingRecord };
  assert.equal(record.status, 'draft');
  assert.equal(record.items.length, 6);
  assert.equal(record.items[5].score, 5);
  assert.equal(record.pages[0].width, 64); // Trust decoded bytes, not supplied metadata.
  assert.equal(record.pages[0].height, 96);
  assert.equal(receivedMessages[1].content.filter((part: any) => part.type === 'image_url').length, 2);
  assert.ok(receivedMessages[1].content.some((part: any) => part.text?.includes('multipleChoice:pg')));
  assert.ok(receivedMessages[0].content.includes('Jangan mengisi jawaban berdasarkan kunci'));
  closeDatabase();
  assert.equal((await (await fetch(`${origin}/api/grading-records/${record.id}`)).json()).record.studentName, 'Siswa Uji');
  const history = await (await fetch(`${origin}/api/grading-records?examId=${exam.id}`)).json();
  assert.equal(history.records.length, 1);
  assert.equal(history.records[0].pages, undefined);
  assert.equal(history.records[0].totals.unreviewed, 6);

  const put = (body: unknown) => fetch(`${origin}/api/grading-records/${record.id}`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  assert.equal((await put({ ...record, finalize: true })).status, 400);
  const reviewed = record.items.map((item) => ({ ...item, reviewed: true }));
  const badScore = structuredClone(reviewed); badScore[0].score = 999;
  assert.equal((await put({ ...record, items: badScore, finalize: true })).status, 400);
  assert.equal((await put({ ...record, studentName: '', items: reviewed, finalize: true })).status, 400);
  const finalized = await put({ ...record, studentName: 'Diperbaiki guru', items: reviewed, finalize: true });
  assert.equal(finalized.status, 200);
  const saved = (await finalized.json()).record as GradingRecord;
  assert.equal(saved.status, 'final');
  assert.equal(saved.version, 2);
  assert.equal(saved.totals.unreviewed, 0);
  assert.equal(saved.studentName, 'Diperbaiki guru');
  gatewayFailure = 524;
  const failedReread = await fetch(`${origin}/api/grading-records/${record.id}/reread`, { method: 'POST', headers, body: JSON.stringify({ version: saved.version }) });
  assert.equal(failedReread.status, 502);
  assert.match((await failedReread.json()).error, /524.*Batas waktu/);
  closeDatabase();
  const unchanged = (await (await fetch(`${origin}/api/grading-records/${record.id}`)).json()).record;
  assert.deepEqual(unchanged, saved); // A failed reread cannot overwrite teacher work or scans.
  gatewayFailure = 0;
  assert.equal((await put({ ...record, items: reviewed })).status, 409);
  assert.equal((await fetch(`${origin}/api/grading-records/${record.id}?version=1`, { method: 'DELETE' })).status, 409);

  const rereadStart = (await (await post({ exam, pages })).json()).record as GradingRecord;
  const editedItems = rereadStart.items.map((item, i) => i === 0 ? { ...item, answer: 'B', score: 0, reviewed: true } : i === 4 ? { ...item, answer: '', score: 0, confirmedBlank: true } : item);
  const corrected = await fetch(`${origin}/api/grading-records/${rereadStart.id}`, { method: 'PUT', headers, body: JSON.stringify({ ...rereadStart, items: editedItems }) });
  assert.equal(corrected.status, 200);
  const changedRaw = extractedFixture(); changedRaw.answers[1].answer = 'B'; modelResult = changedRaw;
  const reread = await fetch(`${origin}/api/grading-records/${rereadStart.id}/reread`, { method: 'POST', headers, body: JSON.stringify({ version: 2 }) });
  assert.equal(reread.status, 200);
  const rereadRecord = (await reread.json()).record as GradingRecord;
  assert.equal(rereadRecord.items[0].answer, 'B');
  assert.equal(rereadRecord.items[0].reviewed, true);
  assert.equal(rereadRecord.items[1].answer, 'B');
  assert.equal(rereadRecord.items[1].score, 0);
  assert.equal(rereadRecord.items[4].answer, '');
  assert.equal(rereadRecord.items[4].score, 0);
  assert.equal(rereadRecord.items[4].confirmedBlank, true);
  await fetch(`${origin}/api/grading-records/${rereadStart.id}?version=3`, { method: 'DELETE' });

  // Persisted legacy card: correcting the format/key must survive reload and
  // be scored by the server, not merely change the controls in the browser.
  const legacyExam = gradingExam();
  legacyExam.multipleChoice[0].options = ['A', 'B', 'C', 'D'].map((key) => ({ key, text: `Opsi ${key}` }));
  legacyExam.multipleChoice[0].correctAnswer = 'C';
  legacyExam.complexMultipleChoice = []; legacyExam.matching = []; legacyExam.shortAnswer = []; legacyExam.essay = [];
  const legacy = (await (await post({ exam: legacyExam, pages, manual: true, studentName: 'Siswa Uji Lama' })).json()).record as GradingRecord;
  const legacyPut = (body: unknown) => fetch(`${origin}/api/grading-records/${legacy.id}`, { method: 'PUT', headers, body: JSON.stringify(body) });
  const questionEdits = [{ questionId: legacy.questions[0].id, format: 'pgk_multi_select', expected: 'B,C' }];
  const marks = [{ ...legacy.items[0], answer: 'B, C', score: 0, reviewed: true }];
  assert.equal((await legacyPut({ ...legacy, items: marks, questionEdits, finalize: true })).status, 400);
  const repairedResponse = await legacyPut({ ...legacy, items: marks, questionEdits });
  assert.equal(repairedResponse.status, 200);
  const repaired = (await repairedResponse.json()).record as GradingRecord;
  assert.equal(repaired.questions[0].type, 'complexMultipleChoice');
  assert.equal(repaired.questions[0].choiceFormat, 'pgk_multi_select');
  assert.equal(repaired.questions[0].expected, 'B, C');
  assert.equal(repaired.questions[0].gradingWeightType, 'multipleChoice');
  assert.equal(repaired.items[0].answer, 'B, C');
  assert.equal(repaired.items[0].score, 2);
  assert.equal(repaired.items[0].reviewed, false);
  assert.equal(repaired.totals.provisionalGrade, 100);
  closeDatabase();
  const reloaded = (await (await fetch(`${origin}/api/grading-records/${legacy.id}`)).json()).record as GradingRecord;
  assert.equal(reloaded.questions[0].expected, 'B, C');
  assert.equal(reloaded.items[0].score, 2);
  const invalidEdit = await legacyPut({ ...repaired, questionEdits: [{ ...questionEdits[0], expected: 'Z' }] });
  assert.equal(invalidEdit.status, 400);
  const finalRepair = await legacyPut({ ...repaired, items: [{ ...repaired.items[0], reviewed: true }], finalize: true });
  assert.equal(finalRepair.status, 200);
  assert.equal((await finalRepair.json()).record.status, 'final');
  await fetch(`${origin}/api/grading-records/${legacy.id}?version=3`, { method: 'DELETE' });

  // Every generator path must persist the same rubric and refuse a key without distractors.
  const generatedMulti = { ...gradingExam().complexMultipleChoice[0], correctAnswersArray: ['A', 'C'], explanation: 'A dan C adalah bilangan prima.' };
  const generationCases = [
    { route: '/api/generate-single-question', body: { type: 'complexMultipleChoice', subVariant: 'multi_select', topic: 'Bilangan prima' }, single: true },
    { route: '/api/generate-exam', body: { pgkStyle: 'multi_select' }, single: false },
    { route: '/api/generate-from-text', body: { rawText: 'Bilangan prima hanya memiliki dua faktor, yaitu satu dan dirinya sendiri.', pgkStyle: 'multi_select' }, single: false },
    { route: '/api/edit-question-ai', body: { questionType: 'complexMultipleChoice', questionData: generatedMulti, instruction: 'Perbaiki pembahasan' }, single: true },
  ];
  for (const scenario of generationCases) {
    modelResult = scenario.single ? generatedMulti : { complexMultipleChoice: [generatedMulti] };
    const generatedResponse = await fetch(`${origin}${scenario.route}`, { method: 'POST', headers, body: JSON.stringify(scenario.body) });
    assert.equal(generatedResponse.status, 200, `${scenario.route}: ${await generatedResponse.clone().text()}`);
    const data = (await generatedResponse.json()).data;
    const question = scenario.single ? data : data.complexMultipleChoice[0];
    assert.equal(question.multiSelectScoring, 'per_correct_capped', scenario.route);
    assert.equal(question.score, 2, scenario.route);
    assert.ok(receivedMessages[0].content.includes('minimal satu opsi pengecoh'));
    const invalid = { ...generatedMulti, correctAnswer: ['A', 'B', 'C'], correctAnswersArray: ['A', 'B', 'C'] };
    modelResult = scenario.single ? invalid : { complexMultipleChoice: [invalid] };
    const refused = await fetch(`${origin}${scenario.route}`, { method: 'POST', headers, body: JSON.stringify(scenario.body) });
    assert.equal(refused.status, 500, scenario.route);
    assert.match((await refused.json()).error, /pengecoh/);
  }
  const partialExam = gradingExam(); partialExam.complexMultipleChoice[0].multiSelectScoring = 'exact_match';
  const partialResponse = await post({ exam: partialExam, pages, manual: true, multiSelectScoring: 'per_correct_capped' });
  assert.equal(partialResponse.status, 200);
  const partial = (await partialResponse.json()).record as GradingRecord;
  assert.equal(partial.questions[1].multiSelectScoring, 'per_correct_capped');
  assert.equal(partial.questions[1].maxScore, 2);
  closeDatabase();
  assert.equal((await (await fetch(`${origin}/api/grading-records/${partial.id}`)).json()).record.questions[1].multiSelectScoring, 'per_correct_capped');
  assert.equal((await post({ exam, pages, manual: true, multiSelectScoring: 'invented-rule' })).status, 400);
  await fetch(`${origin}/api/grading-records/${partial.id}?version=1`, { method: 'DELETE' });

  modelResult = { answers: [] };
  const missing = await post({ exam, pages });
  assert.equal(missing.status, 200);
  const missingRecord = (await missing.json()).record as GradingRecord;
  assert.ok(missingRecord.items.every((item) => item.score === null && item.needsReview));
  assert.equal(missingRecord.totals.unresolved, 6);
  assert.equal((await fetch(`${origin}/api/grading-records/${missingRecord.id}?version=1`, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(`${origin}/api/grading-records/${record.id}?version=2`, { method: 'DELETE' })).status, 200);
  assert.equal((await fetch(`${origin}/api/grading-records/${record.id}`)).status, 404);
  assert.equal((await (await fetch(`${origin}/api/grading-records?examId=${exam.id}`)).json()).records.length, 0);
});
