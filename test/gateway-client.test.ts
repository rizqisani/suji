import assert from 'node:assert/strict';
import { test } from 'node:test';
import { initializeGatewayProfiles } from '../src/utils/gatewayProfiles.ts';
import { fetchWithAiGateway, loadAiGatewayConfig, STORAGE_KEY_AI_GATEWAY } from '../src/utils/apiHelper.ts';

test('failed migration retains the old key; successful migration stores only profile metadata and sends opaque IDs', async () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const originalFetch = globalThis.fetch;
  const values = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (key: string) => values.get(key) ?? null, setItem: (key: string, value: string) => values.set(key, value), removeItem: (key: string) => values.delete(key) } });
  const legacy = { baseUrl: 'https://gateway.example/v1', model: 'model-A', apiKey: 'fake-legacy-key-must-be-preserved' };
  const profiles = { version: 1, activeId: 'opaque-id', profiles: [{ id: 'opaque-id', name: 'API utama', baseUrl: legacy.baseUrl, model: legacy.model, keySuffix: 'ved', updatedAt: new Date().toISOString() }] };
  try {
    values.set(STORAGE_KEY_AI_GATEWAY, JSON.stringify(legacy));
    globalThis.fetch = async () => new Response(JSON.stringify({ error: 'Service unavailable' }), { status: 503 });
    await assert.rejects(initializeGatewayProfiles(loadAiGatewayConfig()));
    assert.equal(JSON.parse(values.get(STORAGE_KEY_AI_GATEWAY)!).apiKey, legacy.apiKey);
    globalThis.fetch = async (_input, init) => {
      assert.equal(JSON.parse(init!.body as string).config.apiKey, legacy.apiKey);
      return Response.json({ success: true, ...profiles });
    };
    await initializeGatewayProfiles(loadAiGatewayConfig());
    assert.ok(!values.get(STORAGE_KEY_AI_GATEWAY)!.includes(legacy.apiKey));
    assert.equal(loadAiGatewayConfig()?.profileId, 'opaque-id');
    globalThis.fetch = async (_input, init) => {
      const headers = new Headers(init?.headers);
      assert.equal(headers.get('x-ai-gateway-profile'), 'opaque-id');
      assert.equal(headers.has('x-ai-gateway-config'), false);
      return Response.json({ success: true });
    };
    await fetchWithAiGateway('/api/generate-exam', { method: 'POST' });
    values.clear();
    globalThis.fetch = async () => Response.json({ success: true, ...profiles });
    await initializeGatewayProfiles(null);
    assert.equal(loadAiGatewayConfig()?.profileId, 'opaque-id');
    assert.equal(loadAiGatewayConfig()?.apiKey, '');
  } finally {
    globalThis.fetch = originalFetch;
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else Reflect.deleteProperty(globalThis, 'localStorage');
  }
});
