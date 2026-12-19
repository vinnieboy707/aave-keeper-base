import assert from 'node:assert/strict';
import test from 'node:test';
import { assertPatchAllowed, draftPatch, parseDraftFiles, PROTECTED_PATHS } from '../src/gemini.js';
import { BrainRefusal } from '../src/memory.js';
import { callTool } from '../src/tools.js';
import { BrainEngine } from '../src/brain.js';
import { MemoryStorage, fakeFetch, jsonResponse } from './helpers.js';

test('missing GEMINI_API_KEY is a loud refusal and makes no network call', async () => {
  const { fetchImpl, calls } = fakeFetch(() => jsonResponse({}));
  await assert.rejects(
    () => draftPatch({}, { prompt: 'fix it' }, fetchImpl),
    (err: unknown) => {
      assert.ok(err instanceof BrainRefusal);
      assert.equal(err.status, 503);
      assert.equal(err.code, 'GEMINI_API_KEY_MISSING');
      assert.match(err.message, /GEMINI_API_KEY/);
      assert.match(err.message, /REFUSED/);
      return true;
    },
  );
  assert.equal(calls.length, 0);
});

test('Gemini is called first with the key in a header, not the URL', async () => {
  const { fetchImpl, calls } = fakeFetch((call) => {
    if (call.url.includes('generativelanguage')) {
      assert.equal(call.headers['x-goog-api-key'], 'test-gemini-key');
      assert.equal(call.url.includes('test-gemini-key'), false);
      return jsonResponse({ candidates: [{ content: { parts: [{ text: '<<<FILE cloud-brain/x.ts>>>\nexport const a = 1;\n<<<END FILE>>>' }] } }] });
    }
    return jsonResponse({}, 500);
  });
  const draft = await draftPatch({ GEMINI_API_KEY: 'test-gemini-key' }, { prompt: 'fix' }, fetchImpl, () => new Date('2026-12-19T00:00:00Z'));
  assert.equal(draft.provider, 'gemini');
  assert.equal(draft.model, 'gemini-2.0-flash');
  assert.deepEqual(parseDraftFiles(draft.text), { 'cloud-brain/x.ts': 'export const a = 1;\n' });
  assert.equal(calls.length, 1);
});

test('fallback chain moves to OpenRouter when Gemini fails; all-fail refusal is loud', async () => {
  const { fetchImpl } = fakeFetch((call) => {
    if (call.url.includes('generativelanguage')) return new Response('quota', { status: 429 });
    if (call.url.includes('openrouter')) return jsonResponse({ choices: [{ message: { content: '<<<FILE a.ts>>>\nok\n<<<END FILE>>>' } }] });
    return new Response('no', { status: 404 });
  });
  const ok = await draftPatch({ GEMINI_API_KEY: 'k1', OPENROUTER_API_KEY: 'k2' }, { prompt: 'fix' }, fetchImpl);
  assert.equal(ok.provider, 'openrouter');

  const failing = fakeFetch(() => new Response('down', { status: 503 })).fetchImpl;
  await assert.rejects(
    () => draftPatch({ GEMINI_API_KEY: 'k1', OPENROUTER_API_KEY: 'k2' }, { prompt: 'fix' }, failing),
    /REFUSED: every fallback model failed/,
  );
});

test('unsafe paths and money paths are refused before a patch can apply', () => {
  assert.throws(() => parseDraftFiles('<<<FILE ../escape.ts>>>\nx\n<<<END FILE>>>'), /REFUSED: model proposed unsafe path/);
  assert.throws(() => parseDraftFiles('<<<FILE /etc/passwd>>>\nx\n<<<END FILE>>>'), /REFUSED: model proposed unsafe path/);
  for (const path of ['contracts/FlashLiquidator.sol', 'src/payout.ts', 'src/signer.ts', 'policy.json']) {
    assert.ok(PROTECTED_PATHS.includes(path) || PROTECTED_PATHS.some((p) => path.startsWith(p)));
    assert.throws(() => assertPatchAllowed({ [path]: 'changed' }), (err: unknown) => err instanceof BrainRefusal && err.code === 'MONEY_PATH_REFUSED');
  }
  assert.throws(() => assertPatchAllowed({}), /REFUSED: model draft contained no/);
  assert.doesNotThrow(() => assertPatchAllowed({ 'cloud-brain/src/status.ts': 'ok' }));
});

test('MCP draft_patch with no key returns an isError result with GEMINI_API_KEY_MISSING', async () => {
  const storage = new MemoryStorage();
  const env = { BRAIN_TOKEN: 't' };
  const engine = new BrainEngine(storage, env);
  const { fetchImpl } = fakeFetch(() => jsonResponse({}));
  await assert.rejects(
    () => callTool('draft_patch', { prompt: 'fix the failing test' }, { engine, env, fetchImpl }),
    (err: unknown) => err instanceof BrainRefusal && err.code === 'GEMINI_API_KEY_MISSING',
  );
  const state = await engine.load();
  assert.equal(state.rateLimit.status, 'refused');
  assert.match(state.rateLimit.message, /GEMINI_API_KEY/);
});
