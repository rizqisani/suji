import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer, type Server } from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import sharp from 'sharp';
import { gradingExam } from './helpers/gradingFixture.ts';

test('both scan modes persist identity immediately and rereading fills only missing identity fields', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'suji-identity-test-'));
  const keys = ['APP_LOCAL_MODE', 'APP_DATA_DIR', 'APP_ENCRYPTION_KEY', 'APP_WEB_DIST', 'NODE_ENV'] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { APP_LOCAL_MODE: 'true', APP_DATA_DIR: directory, APP_ENCRYPTION_KEY: 'a'.repeat(64), APP_WEB_DIST: directory, NODE_ENV: 'production' });
  let app: Server | undefined, closeDatabase: (() => void) | undefined;
  let modelResult: any = { identitas: { nama: 'Siswa Hasil Scan', nomor_peserta: '00017/PSAS', kelas: 'VII A' }, answers: [] };
  const prompts: string[] = [];
  const gateway = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = JSON.parse(Buffer.concat(chunks).toString()); prompts.push(body.messages[0].content);
    res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify(modelResult) } }] }));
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
  const headers = { 'Content-Type': 'application/json', 'x-ai-gateway-config': JSON.stringify({ baseUrl: `http://127.0.0.1:${remote.port}/v1`, model: 'test-vision', apiKey: 'fake-only' }) };
  const png = await sharp({ create: { width: 64, height: 96, channels: 3, background: 'white' } }).png().toBuffer();
  const payload = { exam: gradingExam(), pages: [{ name: 'test.png', dataUrl: 'data:image/png;base64,' + png.toString('base64') }] };
  const create = async (body: any) => {
    const response = await fetch(`${origin}/api/grade-answer-sheet`, { method: 'POST', headers, body: JSON.stringify({ ...payload, ...body }) }); assert.equal(response.status, 200); return (await response.json()).record;
  };
  const reread = async (record: any) => {
    const response = await fetch(`${origin}/api/grading-records/${record.id}/reread`, { method: 'POST', headers, body: JSON.stringify({ version: record.version }) }); assert.equal(response.status, 200); return (await response.json()).record;
  };
  const identity = (record: any) => ({ studentName: record.studentName, studentNumber: record.studentNumber, className: record.className });
  const expected = { studentName: 'Siswa Hasil Scan', studentNumber: '00017/PSAS', className: 'VII A' };
  for (const checkMode of ['quick', 'complete']) {
    const record = await create({ checkMode }); assert.deepEqual(identity(record), expected);
    assert.match(prompts.at(-1)!, /IDENTITAS SISWA/); assert.match(prompts.at(-1)!, /nol di depan/);
    db.closeDatabase(); assert.deepEqual(identity(await db.loadGradingRecord(record.id)), expected);
  }
  const overridden = await create({ studentName: 'Nama dari Guru', studentNumber: '00002', className: 'IX B' });
  assert.deepEqual(identity(overridden), { studentName: 'Nama dari Guru', studentNumber: '00002', className: 'IX B' });
  let manual = await create({ manual: true, checkMode: 'quick', studentName: 'Nama dari Guru' });
  assert.deepEqual(identity(manual), { studentName: 'Nama dari Guru', studentNumber: '', className: '' });
  const oldItems = structuredClone(manual.items);
  manual = await reread(manual);
  assert.deepEqual(identity(manual), { ...expected, studentName: 'Nama dari Guru' });
  assert.deepEqual(manual.items.map((item: any) => item.score), oldItems.map((item: any) => item.score));
  modelResult = { studentName: 'Nama AI berbeda', studentNumber: '99999', className: 'X C', answers: [] };
  const preserved = await reread(manual);
  assert.deepEqual(identity(preserved), identity(manual));
  let blank = await create({ manual: true });
  modelResult = { studentName: 'Tidak terbaca', studentNumber: '?', className: '', answers: [] };
  blank = await reread(blank); assert.deepEqual(identity(blank), { studentName: '', studentNumber: '', className: '' });
  modelResult = { ...expected, multipleStudents: true, answers: [] };
  const multiple = await create({ checkMode: 'quick' });
  assert.deepEqual(identity(multiple), { studentName: '', studentNumber: '', className: '' });
  assert.ok(multiple.warnings.some((message: string) => message.includes('lebih dari satu siswa')));
});
