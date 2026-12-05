import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createServer, request as httpRequest, type Server } from 'node:http';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

test('encrypted API profiles migrate, switch, test, update without exposing keys, and survive reopening', async (t) => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'suji-gateway-profiles-'));
  const keys = ['APP_LOCAL_MODE', 'APP_DATA_DIR', 'APP_ENCRYPTION_KEY', 'APP_WEB_DIST', 'NODE_ENV'] as const;
  const previous = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  Object.assign(process.env, { APP_LOCAL_MODE: 'true', APP_DATA_DIR: directory, APP_ENCRYPTION_KEY: 'b'.repeat(64), APP_WEB_DIST: directory, NODE_ENV: 'production' });
  let app: Server | undefined;
  let closeDatabase: (() => void) | undefined;
  const requests: any[] = [];
  let failure = false;
  let content = 'OK';
  const gateway = createServer(async (req, res) => {
    const chunks: Buffer[] = []; for await (const chunk of req) chunks.push(Buffer.from(chunk));
    requests.push({ body: JSON.parse(Buffer.concat(chunks).toString()), authorization: req.headers.authorization });
    res.setHeader('Content-Type', 'application/json');
    if (failure) { res.statusCode = 401; return res.end(JSON.stringify({ error: { message: 'bad-key-secret-BBB is invalid' } })); }
    res.end(JSON.stringify({ choices: [{ message: { content } }] }));
  });
  t.after(async () => {
    for (const server of [app, gateway]) if (server?.listening) await new Promise<void>((resolve) => { server.close(() => resolve()); server.closeAllConnections(); });
    closeDatabase?.(); await rm(directory, { recursive: true, force: true });
    for (const key of keys) { if (previous[key] === undefined) delete process.env[key]; else process.env[key] = previous[key]; }
  });
  await new Promise<void>((resolve) => gateway.listen(0, '127.0.0.1', resolve));
  const gatewayAddress = gateway.address(); assert.ok(gatewayAddress && typeof gatewayAddress !== 'string');
  const baseUrl = `http://127.0.0.1:${gatewayAddress.port}/v1`;
  const db = await import('../src/server/database.ts'); closeDatabase = db.closeDatabase;
  await db.initializeDatabase();
  const legacy = { baseUrl, model: 'model-A', visionModel: 'vision-A', apiKey: 'old-key-secret-AAA' };
  await db.saveAppState({ exams: [{ id: 'retained-exam' }], aiGatewayConfig: legacy });
  const { setupServer } = await import('../server.ts');
  app = await setupServer({ host: '127.0.0.1', port: 0 });
  const address = app.address(); assert.ok(address && typeof address !== 'string');
  const origin = `http://127.0.0.1:${address.port}`;
  const request = async (route = '', method = 'GET', data?: any, headers = {}) => {
    const response = await fetch(`${origin}/api/ai-gateway/profiles${route}`, { method, headers: { 'Content-Type': 'application/json', ...headers }, body: data ? JSON.stringify(data) : undefined });
    const result = await response.json();
    assert.ok(!JSON.stringify(result).includes('old-key-secret-AAA'));
    assert.ok(!JSON.stringify(result).includes('bad-key-secret-BBB'));
    return { status: response.status, ...result };
  };
  let state = await request();
  assert.equal(state.profiles.length, 1); assert.equal(state.profiles[0].apiKey, undefined);
  const firstId = state.activeId;
  assert.equal(state.profiles[0].keySuffix, 'AAA');
  const appState = await (await fetch(`${origin}/api/app-state`)).json();
  assert.deepEqual(appState.state, { exams: [{ id: 'retained-exam' }], aiGatewayConfig: null });
  state = await request('/import', 'POST', { config: legacy }); assert.equal(state.profiles.length, 1);
  state = await request('', 'POST', { name: 'Gateway B', baseUrl, model: 'model-B', apiKey: 'bad-key-secret-BBB', version: state.version, activate: true });
  assert.equal(state.status, 200); assert.equal(state.profiles.length, 2);
  const secondId = state.activeId;
  // Testing a saved profile sends its secret only to its own endpoint and does not change the active profile.
  const testConnection = async (config: any) => fetch(`${origin}/api/ai-gateway/test-connection`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ config }) });
  const firstConfig = { ...legacy, apiKey: '', profileId: firstId };
  assert.equal((await testConnection(firstConfig)).status, 200);
  assert.equal(requests.at(-1).authorization, 'Bearer old-key-secret-AAA');
  assert.equal(requests.at(-1).body.model, 'model-A'); assert.equal((await request()).activeId, secondId);
  const beforeRedirect = requests.length;
  assert.equal((await testConnection({ ...firstConfig, baseUrl: baseUrl + '/other' })).status, 400);
  assert.equal(requests.length, beforeRedirect);
  content = '{"answers":[]}';
  const { gradingExam } = await import('./helpers/gradingFixture.ts');
  const sharp = (await import('sharp')).default;
  const png = await sharp({ create: { width: 64, height: 96, channels: 3, background: 'white' } }).png().toBuffer();
  const graded = await fetch(`${origin}/api/grade-answer-sheet`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-ai-gateway-profile': firstId }, body: JSON.stringify({ exam: gradingExam(), pages: [{ id: 'page', name: 'test.png', dataUrl: `data:image/png;base64,${png.toString('base64')}` }] }) });
  assert.equal(graded.status, 200); assert.equal(requests.at(-1).authorization, 'Bearer old-key-secret-AAA'); assert.equal(requests.at(-1).body.model, 'vision-A');
  content = 'OK';
  state = await request('', 'POST', { id: secondId, name: 'Gateway B renamed', baseUrl, model: 'model-B2', apiKey: '', version: state.version });
  assert.equal(state.status, 200);
  assert.equal((await db.loadGatewayVault()).profiles.find((p) => p.id === secondId)!.apiKey, 'bad-key-secret-BBB');
  const conflict = await request('', 'POST', { id: secondId, name: 'Outdated update', baseUrl, model: 'x', apiKey: 'must-not-overwrite', version: state.version - 1 });
  assert.equal(conflict.status, 409);
  failure = true;
  const badTest = await testConnection({ profileId: secondId, baseUrl, model: 'model-B2', apiKey: '' });
  assert.equal(badTest.status, 502); const message = await badTest.text(); assert.match(message, /401|ditolak|valid/i); assert.ok(!message.includes('bad-key-secret-BBB'));
  failure = false;
  state = await request('/active', 'POST', { id: firstId, version: state.version });
  assert.equal(state.activeId, firstId);
  // Requests carry only an opaque profile ID; the server resolves the secret.
  await fetch(`${origin}/api/ai-gateway/test-connection`, { method: 'POST', headers: { 'Content-Type': 'application/json', 'x-ai-gateway-profile': firstId }, body: JSON.stringify({ config: firstConfig }) });
  assert.equal(requests.at(-1).authorization, 'Bearer old-key-secret-AAA');
  assert.equal((await request('', 'GET', undefined, { Origin: 'https://foreign.example' })).status, 403);
  const foreignHostStatus = await new Promise<number | undefined>((resolve, reject) => {
    const request = httpRequest(`${origin}/api/ai-gateway/profiles`, { headers: { Host: 'foreign.example' } }, (response) => { response.resume(); resolve(response.statusCode); });
    request.on('error', reject); request.end();
  });
  assert.equal(foreignHostStatus, 403);
  const raw = (await readFile(path.join(directory, 'suji.sqlite'))).toString('latin1');
  const wal = (await readFile(path.join(directory, 'suji.sqlite-wal'))).toString('latin1');
  for (const secret of ['old-key-secret-AAA', 'bad-key-secret-BBB']) { assert.ok(!raw.includes(secret)); assert.ok(!wal.includes(secret)); }
  db.closeDatabase();
  state = await request(); assert.equal(state.profiles.length, 2); assert.equal(state.activeId, firstId);
  assert.equal((await db.loadGatewayVault()).profiles[0].apiKey, legacy.apiKey);
  state = await request(`/${secondId}`, 'DELETE', { version: state.version }); assert.equal(state.profiles.length, 1); assert.equal(state.activeId, firstId);
  state = await request('/active', 'POST', { id: null, version: state.version }); assert.equal(state.activeId, null); assert.equal(state.profiles.length, 1);
});
