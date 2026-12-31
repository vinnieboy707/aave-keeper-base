// PURPOSE: 16-mcp-entry.test.ts — covers cloud-brain/src/mcp.ts exports: PROTOCOL_VERSION,.
/**
 * 16-mcp-entry.test.ts — covers cloud-brain/src/mcp.ts exports: PROTOCOL_VERSION,
 * SERVER_INFO and handleMcp (non-POST refusal and initialize handshake).
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { BrainEngine } from '../src/brain.js';
import { PROTOCOL_VERSION, SERVER_INFO, handleMcp } from '../src/mcp.js';
import type { Env } from '../src/types.js';
import { MemoryStorage, fakeFetch } from './helpers.js';

function ctx() {
  const env: Env = { BRAIN_TOKEN: 't' };
  const engine = new BrainEngine(new MemoryStorage(), env);
  const { fetchImpl } = fakeFetch(() => new Response('unused', { status: 500 }));
  return { engine, env, fetchImpl };
}

test('MCP protocol version and server info are pinned', () => {
  assert.equal(PROTOCOL_VERSION, '2025-03-26');
  assert.deepEqual(SERVER_INFO, { name: 'honeycomb-cloud-brain', version: '1.0.0' });
});

test('handleMcp refuses a non-POST request with 405 and Allow: POST', async () => {
  const response = await handleMcp(new Request('https://x/mcp', { method: 'GET' }), ctx());
  assert.equal(response.status, 405);
  assert.equal(response.headers.get('Allow'), 'POST');
  const body = (await response.json()) as { error?: string; message?: string };
  assert.equal(body.error, 'METHOD_NOT_ALLOWED');
  assert.match(body.message ?? '', /REFUSED: \/mcp accepts POST only/);
});

test('handleMcp answers initialize with the pinned protocol version and server info', async () => {
  const request = new Request('https://x/mcp', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }),
  });
  const response = await handleMcp(request, ctx());
  assert.equal(response.status, 200);
  const body = (await response.json()) as { result?: { protocolVersion?: string; serverInfo?: { name?: string } } };
  assert.equal(body.result?.protocolVersion, PROTOCOL_VERSION);
  assert.equal(body.result?.serverInfo?.name, SERVER_INFO.name);
});
