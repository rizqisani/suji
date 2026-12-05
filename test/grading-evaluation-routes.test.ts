import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer, type Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import type { GradingRecord } from '../src/types/grading.ts';
import { gradingExam, extractedFixture } from './helpers/gradingFixture.ts';

test('scoped evaluation persists only the selected results, uses current text, validates scope and protects concurrent reviews', async (t) => {
  const prefix = path.join(os.tmpdir(), 'suji-evaluation-test-');
  const directory = await mkdtemp(prefix);
  const envKeys = ['APP_LOCAL_MODE', 'APP_DATA_DIR', 'APP_ENCRYPTION_KEY', 'APP_WEB_DIST', 'NODE_ENV'] as const;
  const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { APP_LOCAL_MODE: 'true', APP_DATA_DIR: directory, APP_ENCRYPTION_KEY: 'f'.repeat(64), APP_WEB_DIST: directory, NODE_ENV: 'production' });
  let appServer: Server | undefined, closeDatabase: (() => void) | undefined;
  let calls = 0, failure = 0, badScore = false, receivedModel = '';
  let receivedTargets: any[] = [];
  let beforeReply: (() => Promise<void>) | undefined;
  const gateway = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString()); calls++; receivedModel = body.model;
    if (failure) { res.writeHead(failure, { 'Content-Type': 'text/html' }); res.end('<!DOCTYPE html><html>524: timeout</html>'); return; }
    let result: unknown;
    if (body.messages[0].content.includes('mengevaluasi ulang jawaban siswa')) {
      const text = body.messages[1].content;
      assert.equal(typeof text, 'string');
      receivedTargets = JSON.parse(text.slice(text.indexOf('\n') + 1));
      if (beforeReply) await beforeReply();
      result = { answers: receivedTargets.map((target) => ({ questionId: target.question.id, suggestedScore: badScore ? 999 : 4, feedback: 'Kriteria faktor benar; penjelasan masih perlu dilengkapi.' })) };
    } else result = extractedFixture();
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
  });
  t.after(async () => {
    for (const server of [appServer, gateway]) if (server?.listening) await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
    closeDatabase?.();
    assert.ok(path.resolve(directory).startsWith(path.resolve(prefix)));
    await rm(directory, { recursive: true, force: true });
    for (const key of envKeys) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
  });
  await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  const gatewayAddress = gateway.address(); assert.ok(gatewayAddress && typeof gatewayAddress !== 'string');
  const { setupServer } = await import('../server.ts');
  ({ closeDatabase } = await import('../src/server/database.ts'));
  appServer = await setupServer({ host: '127.0.0.1', port: 0 });
  const address = appServer.address(); assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  const headers = { 'Content-Type': 'application/json', 'x-ai-gateway-config': JSON.stringify({ baseUrl: `http://127.0.0.1:${gatewayAddress.port}/v1`, model: 'test-text', visionModel: 'test-vision', apiKey: 'test-only' }) };
  const exam = gradingExam(); exam.essay.push({ ...structuredClone(exam.essay[0]), id: 'essay-two', number: 7 });
  const png = await sharp({ create: { width: 64, height: 96, channels: 3, background: 'white' } }).png().toBuffer();
  const pages = [{ name: 'scan-uji.png', dataUrl: 'data:image/png;base64,' + png.toString('base64') }];
  const created = await fetch(`${origin}/api/grade-answer-sheet`, { method: 'POST', headers, body: JSON.stringify({ exam, pages, manual: true, studentName: 'Siswa Uji Evaluasi' }) });
  assert.equal(created.status, 200);
  const initial = (await created.json()).record as GradingRecord;
  const id = initial.id;
  const load = async () => (await (await fetch(`${origin}/api/grading-records/${id}`)).json()).record as GradingRecord;
  const put = async (record: GradingRecord, finalize = false) => fetch(`${origin}/api/grading-records/${id}`, { method: 'PUT', headers, body: JSON.stringify({ ...record, finalize }) });
  const evaluate = (body: unknown, withGateway = true) => fetch(`${origin}/api/grading-records/${id}/evaluate`, { method: 'POST', headers: withGateway ? headers : { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const seed = { ...initial, items: initial.items.map((item, index) => ({ ...item, answer: index === 1 ? 'A, B' : index >= 5 ? `Jawaban uraian ${index + 1} yang dikoreksi guru: faktor satu dan dirinya sendiri.` : initial.questions[index].expected, score: initial.questions[index].maxScore, reviewed: true, note: index === 5 ? '' : `Catatan guru ${index + 1}` })) };
  const seeded = await put(seed, true); assert.equal(seeded.status, 200);
  let current = (await seeded.json()).record as GradingRecord;
  assert.equal(current.status, 'final'); assert.equal(calls, 0);
  const essayId = current.questions[5].id;
  const firstResponse = await evaluate({ version: current.version, questionIds: [essayId] });
  assert.equal(firstResponse.status, 200);
  const first = (await firstResponse.json()).record as GradingRecord;
  assert.equal(receivedModel, 'test-text'); assert.equal(receivedTargets.length, 1);
  assert.equal(receivedTargets[0].answer, seed.items[5].answer); assert.deepEqual(receivedTargets[0].question.rubric, current.questions[5].rubric);
  assert.equal(first.status, 'draft'); assert.equal(first.items[5].score, 4); assert.equal(first.items[5].suggestedScore, 4);
  assert.equal(first.items[5].reviewed, false); assert.equal(first.items[5].answerEditedByTeacher, true);
  for (const index of [0, 1, 2, 3, 4, 6]) assert.deepEqual(first.items[index], current.items[index]);
  assert.deepEqual(first.pages, current.pages); assert.deepEqual(first.questions, current.questions);
  closeDatabase(); assert.deepEqual(await load(), first);
  current = first;

  const sectionResponse = await evaluate({ version: current.version, section: 'essay' });
  assert.equal(sectionResponse.status, 200);
  const section = (await sectionResponse.json()).record as GradingRecord;
  assert.equal(receivedTargets.length, 2);
  assert.deepEqual(receivedTargets.map((target) => target.question.id), current.questions.filter((q) => q.type === 'essay').map((q) => q.id));
  for (const index of [0, 1, 2, 3, 4]) assert.deepEqual(section.items[index], current.items[index]);
  current = section;

  const beforeInvalidCalls = calls;
  for (const selection of [{}, { questionIds: [] }, { questionIds: ['unknown'] }, { questionIds: [essayId, essayId] }, { section: 'other' }, { section: 'essay', questionIds: [essayId] }]) assert.equal((await evaluate({ version: current.version, ...selection })).status, 400);
  assert.equal((await evaluate({ version: 1, questionIds: [essayId] })).status, 409);
  assert.equal(calls, beforeInvalidCalls); assert.deepEqual(await load(), current);
  const objective = await evaluate({ version: current.version, questionIds: [current.questions[1].id] }, false);
  assert.equal(objective.status, 200);
  const rescored = (await objective.json()).record as GradingRecord;
  assert.equal(rescored.items[1].score, 1); assert.equal(calls, beforeInvalidCalls);
  for (const index of [0, 2, 3, 4, 5, 6]) assert.deepEqual(rescored.items[index], current.items[index]);
  current = rescored;

  badScore = true;
  assert.equal((await evaluate({ version: current.version, section: 'essay' })).status, 502);
  assert.deepEqual(await load(), current); badScore = false;
  failure = 524;
  const timedOut = await evaluate({ version: current.version, questionIds: [essayId] });
  assert.equal(timedOut.status, 502); assert.match((await timedOut.json()).error, /524.*Batas waktu/);
  assert.deepEqual(await load(), current); failure = 0;

  let release!: () => void, arrived!: () => void;
  const reachedGateway = new Promise<void>((resolve) => { arrived = resolve; });
  const waitForRelease = new Promise<void>((resolve) => { release = resolve; });
  beforeReply = async () => { arrived(); await waitForRelease; };
  const pending = evaluate({ version: current.version, questionIds: [essayId] });
  await reachedGateway;
  const concurrent = structuredClone(current); concurrent.items[0].note = 'Catatan baru dari sesi lain';
  const changed = await put(concurrent); assert.equal(changed.status, 200);
  const savedConcurrent = (await changed.json()).record as GradingRecord;
  release(); assert.equal((await pending).status, 409); beforeReply = undefined;
  assert.deepEqual(await load(), savedConcurrent);
  const reread = await fetch(`${origin}/api/grading-records/${id}/reread`, { method: 'POST', headers, body: JSON.stringify({ version: savedConcurrent.version }) });
  assert.equal(reread.status, 200);
  assert.equal((await reread.json()).record.items[5].answer, seed.items[5].answer);
});
