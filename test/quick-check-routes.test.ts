import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer, type Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import type { GradingRecord } from '../src/types/grading.ts';
import { gradingExam, extractedFixture } from './helpers/gradingFixture.ts';

test('quick scan, deferred evaluation and on-demand discussion preserve scores, reviews and optimistic concurrency', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'suji-quick-test-'));
  const envKeys = ['APP_LOCAL_MODE', 'APP_DATA_DIR', 'APP_ENCRYPTION_KEY', 'APP_WEB_DIST', 'NODE_ENV'] as const;
  const previous = Object.fromEntries(envKeys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { APP_LOCAL_MODE: 'true', APP_DATA_DIR: directory, APP_ENCRYPTION_KEY: '9'.repeat(64), APP_WEB_DIST: directory, NODE_ENV: 'production' });
  let app: Server | undefined, closeDatabase: (() => void) | undefined;
  let badDiscussion = false, failure = false, beforeReply: (() => Promise<void>) | undefined;
  const calls: any[] = [];
  const gateway = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString()); calls.push(body);
    if (failure) { res.writeHead(503); return res.end('<html>Unavailable</html>'); }
    const system = body.messages[0].content;
    let result: unknown;
    if (system.includes('Buat pembahasan satu soal')) {
      if (beforeReply) { const action = beforeReply; beforeReply = undefined; await action(); }
      result = badDiscussion ? { explanation: '' } : { explanation: 'Kunci A bernilai empat. Dua ditambah dua sama dengan empat. Cocokkan dengan jawaban siswa.' };
    } else if (system.includes('mengevaluasi ulang jawaban siswa')) {
      const data = body.messages[1].content;
      const targets = JSON.parse(data.slice(data.indexOf('\n') + 1));
      result = { answers: targets.map((target: any) => ({ questionId: target.question.id, suggestedScore: 4, feedback: 'Sesuai sebagian kriteria faktor prima.' })) };
    } else result = extractedFixture();
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
  });
  t.after(async () => {
    for (const server of [app, gateway]) if (server?.listening) await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
    closeDatabase?.(); await rm(directory, { recursive: true, force: true });
    for (const key of envKeys) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
  });
  await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  const remote = gateway.address(); assert.ok(remote && typeof remote !== 'string');
  const { setupServer } = await import('../server.ts');
  const db = await import('../src/server/database.ts'); closeDatabase = db.closeDatabase;
  app = await setupServer({ host: '127.0.0.1', port: 0 });
  const address = app.address(); assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  const headers = { 'Content-Type': 'application/json', 'x-ai-gateway-config': JSON.stringify({ baseUrl: `http://127.0.0.1:${remote.port}/v1`, model: 'test-text', visionModel: 'test-vision', apiKey: 'test-only' }) };
  const png = await sharp({ create: { width: 64, height: 96, channels: 3, background: 'white' } }).png().toBuffer();
  const exam = gradingExam(); exam.multipleChoice[0].explanation = 'Pembahasan naskah yang harus tetap tersedia.';
  const pages = [1, 2].map((number) => ({ name: `test-${number}.png`, dataUrl: 'data:image/png;base64,' + png.toString('base64') }));
  const post = (route: string, data: unknown) => fetch(`${origin}${route}`, { method: 'POST', headers, body: JSON.stringify(data) });
  const created = await post('/api/grade-answer-sheet', { exam, pages, checkMode: 'quick' }); assert.equal(created.status, 200);
  let current = (await created.json()).record as GradingRecord;
  const id = current.id;
  const load = async () => (await (await fetch(`${origin}/api/grading-records/${id}`)).json()).record as GradingRecord;
  const put = (record: GradingRecord, finalize = false) => fetch(`${origin}/api/grading-records/${id}`, { method: 'PUT', headers, body: JSON.stringify({ ...record, finalize }) });
  const discuss = (record: GradingRecord, questionId = record.questions[0].id) => post(`/api/grading-records/${id}/explanation`, { version: record.version, questionId });
  assert.equal(current.checkMode, 'quick'); assert.equal(current.items[5].score, null); assert.equal(current.items[5].answer, extractedFixture().answers[5].answer);
  assert.equal(current.questions[0].explanation, exam.multipleChoice[0].explanation);
  const scanCall = calls.at(-1); assert.equal(scanCall.model, 'test-vision'); assert.match(scanCall.messages[0].content, /HANYA menyalin/);
  const scanContext = scanCall.messages[1].content[0].text;
  const metadata = JSON.parse(scanContext.slice(scanContext.indexOf('\n') + 1, scanContext.indexOf('\nBerikut')));
  for (const q of metadata) for (const key of ['expected', 'accepted', 'rubric', 'explanation', 'pairs']) assert.equal(key in q, false);
  assert.equal((await post('/api/grade-answer-sheet', { exam, pages, checkMode: 'unknown' })).status, 400);
  const full = await post('/api/grade-answer-sheet', { exam, pages, checkMode: 'complete' });
  assert.equal((await full.json()).record.items[5].score, 5);
  const reread = await post(`/api/grading-records/${id}/reread`, { version: current.version }); assert.equal(reread.status, 200);
  current = (await reread.json()).record; assert.equal(current.items[5].score, null); assert.match(calls.at(-1).messages[0].content, /HANYA menyalin/);
  assert.equal((await put({ ...current, studentName: 'Siswa Quick', items: current.items.map((i) => ({ ...i, reviewed: i.score !== null })) }, true)).status, 400);
  const before = structuredClone(current);
  const explained = await discuss(current); assert.equal(explained.status, 200);
  current = (await explained.json()).record;
  assert.equal(calls.at(-1).model, 'test-text'); assert.match(current.items[0].aiExplanation!, /Kunci A/);
  assert.equal(current.status, before.status); assert.deepEqual(current.totals, before.totals);
  for (let index = 0; index < current.items.length; index++) {
    const { aiExplanation, ...actual } = current.items[index]; assert.deepEqual(actual, before.items[index]);
  }
  const count = calls.length;
  assert.equal((await discuss(current, 'invalid-id')).status, 400);
  assert.equal((await discuss({ ...current, version: current.version - 1 })).status, 409);
  assert.equal(calls.length, count);
  badDiscussion = true; assert.equal((await discuss(current)).status, 502); badDiscussion = false;
  assert.deepEqual(await load(), current);
  failure = true; assert.equal((await discuss(current)).status, 502); failure = false;
  assert.deepEqual(await load(), current);
  current.items[0] = { ...current.items[0], answer: 'B', score: 0 };
  const saved = await put(current); assert.equal(saved.status, 200); current = (await saved.json()).record;
  assert.equal(current.items[0].aiExplanation, undefined); assert.equal(current.items[0].answer, 'B'); assert.equal(current.items[0].needsReview, true);
  const evaluated = await post(`/api/grading-records/${id}/evaluate`, { version: current.version, questionIds: [current.questions[5].id] }); assert.equal(evaluated.status, 200);
  current = (await evaluated.json()).record; assert.equal(current.items[5].score, 4); assert.equal(current.items[5].reviewed, false); assert.equal(current.checkMode, 'quick');
  const finalized = await put({ ...current, studentName: 'Siswa Quick', items: current.items.map((i) => ({ ...i, reviewed: true })) }, true); assert.equal(finalized.status, 200);
  current = (await finalized.json()).record; assert.equal(current.status, 'final');
  const finalExplanation = await discuss(current); assert.equal(finalExplanation.status, 200);
  current = (await finalExplanation.json()).record; assert.equal(current.status, 'final'); assert.ok(current.items.every((i) => i.reviewed));
  beforeReply = async () => { const latest = await load(); latest.items[0].note = 'Concurrent teacher edit'; assert.equal(await db.saveGradingRecord({ ...latest, version: latest.version + 1 }, latest.version), true); };
  assert.equal((await discuss(current)).status, 409); assert.equal((await load()).items[0].note, 'Concurrent teacher edit');
});
