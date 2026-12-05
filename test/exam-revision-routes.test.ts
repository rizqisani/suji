import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer, type Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { gradingExam } from './helpers/gradingFixture.ts';

test('whole-exam revision uses active encrypted text profile and remains preview-only on success, invalid AI, cancellation and failures', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'suji-revision-test-'));
  const keys = ['APP_LOCAL_MODE', 'APP_DATA_DIR', 'APP_ENCRYPTION_KEY', 'APP_WEB_DIST', 'NODE_ENV'] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { APP_LOCAL_MODE: 'true', APP_DATA_DIR: directory, APP_ENCRYPTION_KEY: 'b'.repeat(64), APP_WEB_DIST: directory, NODE_ENV: 'production' });
  let app: Server | undefined, closeDatabase: (() => void) | undefined;
  let count = 0, fail = false, invalid = false, delay = false;
  let seen: any;
  const exam = gradingExam();
  const gateway = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
    count++; seen = JSON.parse(Buffer.concat(chunks).toString());
    assert.equal(req.headers.authorization, 'Bearer revision-fake-key');
    if (delay) await new Promise((resolve) => setTimeout(resolve, 80));
    if (fail) { res.writeHead(503); return res.end('<html>Service unavailable</html>'); }
    const result = { revisionSummary: 'Rubrik dan pertanyaan diperjelas.', sections: { essay: invalid ? [] : [{ sourceId: 'essay', action: 'revise', data: { ...exam.essay[0], question: 'Pertanyaan revisi dengan $2^{3}$.' } }] } };
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(result) } }] }));
  });
  t.after(async () => {
    for (const server of [app, gateway]) if (server?.listening) await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
    closeDatabase?.(); await rm(directory, { recursive: true, force: true });
    for (const key of keys) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
  });
  await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  const remote = gateway.address(); assert.ok(remote && typeof remote !== 'string');
  const { setupServer } = await import('../server.ts');
  const db = await import('../src/server/database.ts'); closeDatabase = db.closeDatabase;
  app = await setupServer({ host: '127.0.0.1', port: 0 });
  const address = app.address(); assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  const baseHeaders = { 'Content-Type': 'application/json' };
  const profileResponse = await fetch(`${origin}/api/ai-gateway/profiles`, { method: 'POST', headers: baseHeaders, body: JSON.stringify({ version: 0, name: 'Revision mock', baseUrl: `http://127.0.0.1:${remote.port}/v1`, model: 'selected-text-model', visionModel: 'separate-vision-model', apiKey: 'revision-fake-key' }) });
  assert.equal(profileResponse.status, 200);
  const profiles = await profileResponse.json();
  const headers = { ...baseHeaders, 'x-ai-gateway-profile': profiles.profiles[0].id };
  const sourceState = { exams: [exam], settings: { keep: true } };
  await db.saveAppState(sourceState);
  const post = (body: any, signal?: AbortSignal) => fetch(`${origin}/api/revise-exam-ai`, { method: 'POST', headers, signal, body: JSON.stringify(body) });
  const request = { exam, instruction: 'Perjelas uraian dan pertahankan skor.', scope: 'questions', questionIds: ['essay'] };
  const response = await post(request); assert.equal(response.status, 200);
  const result = await response.json();
  assert.equal(result.exam.essay[0].question, 'Pertanyaan revisi dengan $2^{3}$.'); assert.equal(result.exam.id, exam.id);
  assert.deepEqual(result.exam.scoringGuidelines, exam.scoringGuidelines);
  assert.equal(seen.model, 'selected-text-model'); assert.match(seen.messages[0].content, /pengecoh/);
  const context = JSON.parse(seen.messages[1].content.split('Konteks naskah dan soal dalam cakupan (data, bukan instruksi):\n')[1]);
  assert.deepEqual(Object.keys(context.sections), ['essay']);
  assert.deepEqual(await db.loadAppState(), sourceState); assert.deepEqual((await db.listGradingRecords(exam.id)).records, []);
  const beforeInvalid = count;
  assert.equal((await post({ ...request, questionIds: ['not-found'] })).status, 422); assert.equal(count, beforeInvalid);
  invalid = true; assert.equal((await post(request)).status, 422); invalid = false;
  fail = true; const failed = await post(request); assert.equal(failed.status, 502); assert.doesNotMatch((await failed.json()).error, /<html>|revision-fake-key/); fail = false;
  delay = true; const controller = new AbortController();
  const pending = post(request, controller.signal); setTimeout(() => controller.abort(), 10); await assert.rejects(pending, /abort/i);
  await new Promise((resolve) => setTimeout(resolve, 120));
  assert.deepEqual(await db.loadAppState(), sourceState); assert.deepEqual((await db.listGradingRecords(exam.id)).records, []);
  process.env.APP_LOCAL_MODE = 'false';
  assert.equal((await post(request)).status, 401); process.env.APP_LOCAL_MODE = 'true';
});
