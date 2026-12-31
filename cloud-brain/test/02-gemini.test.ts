// PURPOSE: 02 gemini.test module or file in aave-keeper-base.
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertPatchAllowed, draftPatch, parseDraftFiles, PROTECTED_PATHS } from '../src/gemini.js';
import { BrainRefusal } from '../src/memory.js';
import { callTool, summarize } from '../src/tools.js';
import { BrainEngine } from '../src/brain.js';
import { processRpcMessage } from '../src/mcp.js';
import { readRepoFile } from '../src/github.js';
import { renderStatusHtml } from '../src/status.js';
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

test('Gemini is called over the OpenAI-compatible endpoint with the key in a header, not the URL', async () => {
  const { fetchImpl, calls } = fakeFetch((call) => {
    if (call.url.includes('generativelanguage')) {
      assert.equal(call.url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
      assert.equal(call.headers.authorization, 'Bearer test-gemini-key');
      assert.equal(call.url.includes('test-gemini-key'), false);
      return jsonResponse({ choices: [{ message: { content: '<<<FILE cloud-brain/x.ts>>>\nexport const a = 1;\n<<<END FILE>>>' } }] });
    }
    return jsonResponse({}, 500);
  });
  const draft = await draftPatch({ GEMINI_API_KEY: 'test-gemini-key' }, { prompt: 'fix' }, fetchImpl, () => new Date('2026-12-19T00:00:00Z'));
  assert.equal(draft.provider, 'gemini');
  assert.equal(draft.model, 'gemini-2.0-flash');
  assert.deepEqual(parseDraftFiles(draft.text), { 'cloud-brain/x.ts': 'export const a = 1;\n' });
  assert.equal(calls.length, 1);
});

test('fallback chain tries OpenRouter first when its key is set, then Groq, Cloudflare and Gemini, and all-fail refusal is loud', async () => {
  const first = fakeFetch((call) => {
    if (call.url.includes('openrouter')) return jsonResponse({ choices: [{ message: { content: '<<<FILE a.ts>>>\nok\n<<<END FILE>>>' } }] });
    return new Response('quota', { status: 429 });
  });
  const ok = await draftPatch({ GEMINI_API_KEY: 'k1', OPENROUTER_API_KEY: 'k2' }, { prompt: 'fix' }, first.fetchImpl);
  assert.equal(ok.provider, 'openrouter', 'the live-tested OpenRouter key is tried first');
  assert.equal(first.calls.length, 1, 'a working OpenRouter key needs no second call');
  assert.equal(first.calls[0]?.headers.authorization, 'Bearer k2');

  const second = fakeFetch((call) => {
    if (call.url.includes('openrouter')) return new Response('quota', { status: 429 });
    if (call.url.includes('generativelanguage')) return jsonResponse({ choices: [{ message: { content: '<<<FILE a.ts>>>\nok\n<<<END FILE>>>' } }] });
    return new Response('no', { status: 404 });
  });
  const fallback = await draftPatch({ GEMINI_API_KEY: 'k1', OPENROUTER_API_KEY: 'k2' }, { prompt: 'fix' }, second.fetchImpl);
  assert.equal(fallback.provider, 'gemini', 'Gemini still answers when OpenRouter fails');
  assert.equal(second.calls.length, 2);
  assert.equal(second.calls[1]?.url, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');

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

test('upstream Gemini/OpenRouter error text is redacted: no key and no full URL', async () => {
  const geminiKey = 'gemini-sentinel-key-12345';
  const openrouterKey = 'openrouter-sentinel-key-67890';
  const leak = `upstream failed at https://generativelanguage.googleapis.com/v1beta/models/gemini:generateContent?key=${geminiKey} echo ${geminiKey} and https://openrouter.ai/api/v1/chat?token=${openrouterKey} echo ${openrouterKey}`;
  const { fetchImpl } = fakeFetch(() => new Response(leak, { status: 500 }));
  await assert.rejects(
    () => draftPatch({ GEMINI_API_KEY: geminiKey, OPENROUTER_API_KEY: openrouterKey }, { prompt: 'fix' }, fetchImpl),
    (err: unknown) => {
      assert.ok(err instanceof BrainRefusal);
      assert.match(err.message, /HTTP 500/);
      for (const bad of [geminiKey, openrouterKey, 'https://', '/v1beta/models', '?key=', '?token=']) {
        assert.equal(err.message.includes(bad), false, `error leaked ${bad}`);
      }
      assert.match(err.message, /generativelanguage\.googleapis\.com/);
      return true;
    },
  );
});

test('draft_patch failure stores redacted error; MCP, /api/status and status HTML leak no key or full URL', async () => {
  const key = 'gemini-sentinel-key-12345';
  const leak = `upstream https://generativelanguage.googleapis.com/v1beta/models/gemini:generateContent?key=${key} rejected ${key}`;
  const storage = new MemoryStorage();
  const env = { BRAIN_TOKEN: 't', GEMINI_API_KEY: key };
  const engine = new BrainEngine(storage, env);
  const { fetchImpl } = fakeFetch(() => new Response(leak, { status: 500 }));
  const rpc = await processRpcMessage(
    { jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'draft_patch', arguments: { prompt: 'fix the failing test' } } },
    { engine, env, fetchImpl },
  );
  assert.ok(rpc);
  const result = rpc!.result as { isError?: boolean; content: Array<{ text: string }> };
  assert.equal(result.isError, true);
  for (const bad of [key, 'https://', '/v1beta/models', '?key=']) {
    assert.equal(result.content[0].text.includes(bad), false, `MCP error leaked ${bad}`);
  }
  const state = await engine.load();
  assert.equal(state.rateLimit.status, 'refused');
  assert.match(state.rateLimit.message, /HTTP 500/);
  for (const bad of [key, 'https://', '/v1beta/models', '?key=']) {
    assert.equal(state.rateLimit.message.includes(bad), false, `stored rateLimit leaked ${bad}`);
  }
  const view = await engine.statusView();
  const api = JSON.stringify(summarize(view));
  const html = renderStatusHtml(view);
  for (const bad of [key, 'https://', '/v1beta/models', '?key=']) {
    assert.equal(api.includes(bad), false, `/api/status leaked ${bad}`);
    assert.equal(html.includes(bad), false, 'status HTML leaked');
  }
});

test('GitHub upstream error text is redacted: no token and no full URL', async () => {
  const token = 'github-sentinel-token-123456';
  const leak = `Bad credentials for https://api.github.com/repos/x/y?access_token=${token} token ${token}`;
  const { fetchImpl } = fakeFetch(() => new Response(leak, { status: 401 }));
  const r = await readRepoFile({ GITHUB_TOKEN: token }, { path: 'README.md' }, fetchImpl);
  assert.equal(r.ok, false);
  if (!r.ok) {
    assert.match(r.error, /HTTP 401/);
    for (const bad of [token, 'https://', '/repos/x/y', 'access_token']) {
      assert.equal(r.error.includes(bad), false, `GitHub error leaked ${bad}`);
    }
  }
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
