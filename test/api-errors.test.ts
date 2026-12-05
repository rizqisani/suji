import assert from 'node:assert/strict';
import { test } from 'node:test';
import { gatewayErrorMessage, readableApiError } from '../src/utils/apiErrors.ts';
import { parseApiResponse } from '../src/utils/apiHelper.ts';

const html = '<!DOCTYPE html><!--[if IE 7]><html><head><title>ciora.id | 524: A timeout occurred</title></head><body>Proxy details</body></html>';

test('524 proxy pages become actionable errors without exposing HTML or API keys', () => {
  const message = gatewayErrorMessage(524, html);
  assert.match(message, /524.*Batas waktu/);
  assert.match(message, /halaman scan atau butir soal/);
  assert.doesNotMatch(message, /<!DOCTYPE|<html|Proxy details/);
  assert.equal(readableApiError(`AI Gateway (524): ${html}`, 502), message);
  assert.equal(readableApiError(`AI Gateway (524): ${message}`, 502), message);
  assert.doesNotMatch(gatewayErrorMessage(401, 'Invalid key secret-test', 'secret-test'), /secret-test/);
  assert.match(gatewayErrorMessage(400, 'Model does not support images'), /support images/);
  assert.doesNotMatch(gatewayErrorMessage(502, html), /<|>/);
});

test('client handles direct 524 HTML and legacy errors wrapped in JSON', async () => {
  for (const response of [new Response(html, { status: 524 }), new Response(JSON.stringify({ success: false, error: `AI Gateway (524): ${html}` }), { status: 502 }), new Response(JSON.stringify({ success: false, error: html }), { status: 502 })]) {
    await assert.rejects(parseApiResponse(response), (error: Error) => !/<html|DOCTYPE|Proxy details/.test(error.message) && /524|502/.test(error.message));
  }
  await assert.rejects(parseApiResponse(new Response(JSON.stringify({ error: 'Konflik versi. Muat ulang hasil.' }), { status: 409 })), /Konflik versi/);
  assert.deepEqual(await parseApiResponse(new Response('{"success":true,"record":{"id":"valid"}}')), { success: true, record: { id: 'valid' } });
});
