// PURPOSE: Test file that checks model fallback.test for aave-keeper-base.
/**
 * The free model fallback router: five providers over OpenAI-compatible
 * endpoints in the fixed order OpenRouter -> Groq -> Gemini -> Cloudflare ->
 * Pollinations (keyless last), exact env names, OFF on a missing key, one
 * backoff then the next provider on 429/5xx, a loud failure log with provider,
 * model, status and PT time, and no key value printed.
 *
 * Offline: fake env values and a stub fetch only. No real key is read.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { isPtTime } from '../src/api-routes.js';
import {
  CLOUDFLARE_AI_BASE_URL,
  CLOUDFLARE_DEFAULT_MODEL,
  CLOUDFLARE_ENDPOINT_TEMPLATE,
  GEMINI_BASE_URL,
  GEMINI_DEFAULT_MODEL,
  GEMINI_ENDPOINT,
  GROQ_BASE_URL,
  GROQ_DEFAULT_MODEL,
  GROQ_ENDPOINT,
  KEYLESS_POLLINATIONS_NOTE,
  MODEL_BACKOFF_MS,
  MODEL_ENV_NAMES,
  MODEL_MAX_BACKOFF_MS,
  MODEL_PROBE_PROMPT,
  MODEL_PROVIDERS,
  MODEL_PROVIDER_ORDER,
  OPENROUTER_BASE_URL,
  OPENROUTER_DEFAULT_MODEL,
  OPENROUTER_ENDPOINT,
  OPENROUTER_ROUTER_MODEL,
  POLLINATIONS_ENDPOINT,
  POLLINATIONS_LIVE_READ_AT_PT,
  POLLINATIONS_LIVE_READ_NOTE,
  POLLINATIONS_MODEL,
  POLLINATIONS_MODEL_LABEL,
  callModel,
  collectModelStatuses,
  formatModelFailureLine,
  formatModelStatusTable,
  missingModelEnvNames,
  modelCallViolations,
  modelEndpointFor,
  modelForProvider,
  modelProviderSummary,
  modelProviderViolations,
  openRouterModelAllowed,
  parseModelReply,
  probeModelProvider,
  readModelEnv,
  scrubModelValues,
  type ModelAttempt,
  type ModelCallResult,
  type ModelProviderRow,
} from '../src/model-fallback.js';
import { fallbackProviders, draftPatch } from '../cloud-brain/src/gemini.js';

const OR_KEY = ['test', 'openrouter', 'sentinel'].join('-');
const GROQ_KEY = ['test', 'groq', 'sentinel'].join('-');
const GEM_KEY = ['test', 'gemini', 'sentinel'].join('-');
const CF_TOKEN = ['test', 'cloudflare', 'token'].join('-');
const CF_ACCOUNT = ['test', 'cloudflare', 'account'].join('-');
const SENTINELS = {
  OPENROUTER_API_KEY: OR_KEY,
  GROQ_API_KEY: GROQ_KEY,
  GEMINI_API_KEY: GEM_KEY,
  CLOUDFLARE_API_TOKEN: CF_TOKEN,
  CLOUDFLARE_ACCOUNT_ID: CF_ACCOUNT,
};
const NOW = () => new Date('2026-12-24T09:30:00.000Z');
const NOW_PT = '2026-12-24 01:30:00 PST';

interface Call {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

function fakeFetch(handler: (call: Call) => Response | Promise<Response>): {
  calls: Call[];
  fetchImpl: typeof fetch;
} {
  const calls: Call[] = [];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const headers: Record<string, string> = {};
    for (const [name, value] of new Headers(init?.headers).entries()) headers[name] = value;
    const call: Call = {
      url,
      method: init?.method ?? 'GET',
      headers,
      body: typeof init?.body === 'string' ? init.body : '',
    };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { calls, fetchImpl };
}

const json = (body: unknown, status = 200): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const chatOk = (content = 'ok'): Response => json({ choices: [{ message: { content } }] });

test('the registry has five providers in fixed order, exact env names and OpenAI-compatible endpoints', () => {
  assert.deepEqual([...MODEL_PROVIDER_ORDER], ['openrouter', 'groq', 'gemini', 'cloudflare', 'pollinations']);
  assert.deepEqual(MODEL_PROVIDERS.map((def) => def.id), [...MODEL_PROVIDER_ORDER]);
  assert.deepEqual([...MODEL_ENV_NAMES], [
    'OPENROUTER_API_KEY',
    'GROQ_API_KEY',
    'GEMINI_API_KEY',
    'CLOUDFLARE_API_TOKEN',
    'CLOUDFLARE_ACCOUNT_ID',
  ]);
  assert.equal(OPENROUTER_BASE_URL, 'https://openrouter.ai/api/v1');
  assert.equal(OPENROUTER_ENDPOINT, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(GROQ_BASE_URL, 'https://api.groq.com/openai/v1');
  assert.equal(GROQ_ENDPOINT, 'https://api.groq.com/openai/v1/chat/completions');
  assert.equal(GEMINI_BASE_URL, 'https://generativelanguage.googleapis.com/v1beta/openai/');
  assert.equal(GEMINI_ENDPOINT, 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions');
  assert.equal(CLOUDFLARE_AI_BASE_URL, 'https://api.cloudflare.com/client/v4/accounts');
  assert.equal(CLOUDFLARE_ENDPOINT_TEMPLATE, 'https://api.cloudflare.com/client/v4/accounts/<account id>/ai/v1/chat/completions');
  assert.equal(POLLINATIONS_ENDPOINT, 'https://text.pollinations.ai/openai');
  assert.equal(OPENROUTER_DEFAULT_MODEL, 'openrouter/free');
  assert.equal(OPENROUTER_ROUTER_MODEL, 'openrouter/free');
  assert.equal(GROQ_DEFAULT_MODEL, 'llama-3.3-70b-versatile');
  assert.equal(GEMINI_DEFAULT_MODEL, 'gemini-2.0-flash');
  assert.equal(CLOUDFLARE_DEFAULT_MODEL, '@cf/meta/llama-3.1-8b-instruct');
  assert.equal(POLLINATIONS_MODEL, 'openai-fast');
  assert.equal(POLLINATIONS_MODEL_LABEL, 'Nemotron 3.5 Lightning');
  assert.equal(POLLINATIONS_LIVE_READ_AT_PT, '2026-12-23 02:17 PM PST');
  assert.match(POLLINATIONS_LIVE_READ_NOTE, /openai-fast/);
  assert.match(POLLINATIONS_LIVE_READ_NOTE, /HTTP 404/);
  assert.match(KEYLESS_POLLINATIONS_NOTE, /KEYLESS/);
  assert.match(KEYLESS_POLLINATIONS_NOTE, /never for code edits or money decisions/);
  assert.equal(MODEL_BACKOFF_MS, 250);
  assert.equal(MODEL_MAX_BACKOFF_MS, 2_000);
  assert.match(MODEL_PROBE_PROMPT, /READY/);
  const poll = MODEL_PROVIDERS.find((def) => def.id === 'pollinations');
  assert.equal(poll?.keyless, true);
  assert.deepEqual(poll?.keyEnvNames, []);
  assert.equal(MODEL_PROVIDERS.find((def) => def.id === 'openrouter')?.keyEnvNames[0], 'OPENROUTER_API_KEY');
  assert.deepEqual(MODEL_PROVIDERS.find((def) => def.id === 'cloudflare')?.keyEnvNames, [
    'CLOUDFLARE_API_TOKEN',
    'CLOUDFLARE_ACCOUNT_ID',
  ]);
  assert.equal(openRouterModelAllowed('openrouter/free'), true);
  assert.equal(openRouterModelAllowed('google/gemini-2.0-flash-exp:free'), true);
  assert.equal(openRouterModelAllowed('openai/gpt-4o'), false);
  assert.equal(modelForProvider('openrouter'), 'openrouter/free');
  assert.equal(modelForProvider('groq', 'custom-model'), 'custom-model');
  assert.equal(
    modelEndpointFor('cloudflare', SENTINELS),
    `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/ai/v1/chat/completions`,
  );
  assert.equal(parseModelReply({ choices: [{ message: { content: ' READY ' } }] }), 'READY');
  assert.equal(parseModelReply({ choices: [] }), undefined);
  assert.equal(parseModelReply({ error: { message: 'nope' } }), undefined);
});

test('keys are read only from env by exact name; wrong spellings count as missing', () => {
  assert.equal(readModelEnv({ GROQ_API_KEY: GROQ_KEY }, 'GROQ_API_KEY'), GROQ_KEY);
  assert.equal(readModelEnv({ GROQ_KEY }, 'GROQ_API_KEY'), undefined);
  assert.equal(readModelEnv({ OPENROUTER_API_KEY: '   ' }, 'OPENROUTER_API_KEY'), undefined);
  assert.equal(readModelEnv(null, 'OPENROUTER_API_KEY'), undefined);
  assert.deepEqual(missingModelEnvNames('openrouter', {}), ['OPENROUTER_API_KEY']);
  assert.deepEqual(missingModelEnvNames('cloudflare', { CLOUDFLARE_API_TOKEN: CF_TOKEN }), [
    'CLOUDFLARE_ACCOUNT_ID',
  ]);
  const wrong = {
    OPENROUTER_KEY: OR_KEY,
    GROQ_KEY,
    GEMINI_KEY: GEM_KEY,
    CLOUDFLARE_TOKEN: CF_TOKEN,
    CLOUDFLARE_ACC_ID: CF_ACCOUNT,
  };
  assert.deepEqual(missingModelEnvNames('openrouter', wrong), ['OPENROUTER_API_KEY']);
  assert.deepEqual(missingModelEnvNames('groq', wrong), ['GROQ_API_KEY']);
  assert.deepEqual(missingModelEnvNames('gemini', wrong), ['GEMINI_API_KEY']);
  const scrub = scrubModelValues(
    `a ${OR_KEY} b Authorization: Bearer ${GROQ_KEY} ?api_key=abc&x=1 x-api-key: ${CF_TOKEN} c ${CF_ACCOUNT}`,
    SENTINELS,
  );
  for (const value of Object.values(SENTINELS)) assert.equal(scrub.includes(value), false);
  assert.match(scrub, /Bearer \*\*\*/);
  assert.match(scrub, /api_key=\*\*\*/);
  assert.equal(scrubModelValues('plain text', {}), 'plain text');
});

test('healthy calls try OpenRouter first and each later provider only when the earlier keys are missing', async () => {
  for (const provider of ['openrouter', 'groq', 'gemini', 'cloudflare'] as const) {
    const env: Record<string, string> = {};
    const names = MODEL_PROVIDERS.find((def) => def.id === provider)?.keyEnvNames ?? [];
    for (const name of names) env[name] = SENTINELS[name];
    const { calls, fetchImpl } = fakeFetch((call) => {
      assert.equal(call.method, 'POST');
      assert.equal(call.headers.authorization, `Bearer ${provider === 'cloudflare' ? CF_TOKEN : SENTINELS[names[0] as keyof typeof SENTINELS]}`);
      assert.equal(call.body.includes('"messages"'), true);
      return chatOk('READY');
    });
    const logs: string[] = [];
    const result = await callModel(env, { prompt: MODEL_PROBE_PROMPT, task: 'code-edit' }, {
      fetchImpl,
      now: NOW,
      sleep: async () => undefined,
      logError: (line) => logs.push(line),
    });
    assert.equal(result.ok, true, provider);
    assert.equal(result.provider, provider);
    assert.equal(result.text, 'READY');
    assert.equal(calls.length, 1, `${provider} needs one request`);
    const expectedUrl =
      provider === 'openrouter'
        ? OPENROUTER_ENDPOINT
        : provider === 'groq'
          ? GROQ_ENDPOINT
          : provider === 'gemini'
            ? GEMINI_ENDPOINT
            : `https://api.cloudflare.com/client/v4/accounts/${CF_ACCOUNT}/ai/v1/chat/completions`;
    assert.equal(calls[0]?.url, expectedUrl);
    assert.equal(calls[0]?.url.includes(provider === 'cloudflare' ? CF_ACCOUNT : SENTINELS[names[0] as keyof typeof SENTINELS]), provider === 'cloudflare', 'no key value in the URL');
    assert.equal(logs.length, 0);
    assert.equal(result.atPt, NOW_PT);
    assert.deepEqual(modelCallViolations(result, { env, logs }), []);
  }
});

test('a missing key marks its provider OFF with the env name and makes no request', async () => {
  const { calls, fetchImpl } = fakeFetch(() => chatOk('READY'));
  const rows = await collectModelStatuses({}, { fetchImpl, now: NOW, sleep: async () => undefined, logError: () => undefined });
  assert.equal(calls.length, 1, 'only the keyless Pollinations probe runs');
  for (const row of rows) {
    if (row.keyless) {
      assert.equal(row.status, 'KEYLESS');
      assert.equal(row.httpStatus, 200);
      continue;
    }
    assert.equal(row.status, 'OFF', row.id);
    assert.equal(row.readAtPt, NOW_PT);
    assert.equal(row.httpStatus, null);
    assert.match(row.detail, /key missing/);
    for (const name of row.envNames) assert.ok(row.detail.includes(name), `${row.id} detail names ${name}`);
  }
  const table = formatModelStatusTable(rows, { env: {}, now: NOW() });
  assert.match(table, /READY 0, OFF 4, FAILED 0, KEYLESS 1/);
  assert.ok(table.includes('KEYLESS'));
  assert.ok(table.includes('No key value was printed.'));
  assert.deepEqual(modelProviderViolations(rows, { env: {}, output: table }), []);
  assert.deepEqual(modelProviderSummary(rows), { total: 5, ready: 0, off: 4, failed: 0, keyless: 1 });

  const call = await callModel({}, { prompt: 'hi', task: 'code-edit' }, {
    fetchImpl: ((async () => {
      throw new Error('no keyed provider may run without a key');
    }) as typeof fetch),
    now: NOW,
    sleep: async () => undefined,
    logError: () => undefined,
  });
  assert.equal(call.ok, false);
  assert.equal(call.text, '');
  assert.deepEqual(
    call.attempts.map((attempt) => attempt.status),
    ['OFF', 'OFF', 'OFF', 'OFF', 'SKIPPED'],
  );
  for (const attempt of call.attempts) assert.equal(isPtTime(attempt.readAtPt), true);
});

test('429 and 5xx back off once, move to the next provider, never retry and log loudly with PT time', async () => {
  const env = { OPENROUTER_API_KEY: OR_KEY, GROQ_API_KEY: GROQ_KEY, GEMINI_API_KEY: GEM_KEY };
  const { calls, fetchImpl } = fakeFetch((call) => {
    if (call.url === OPENROUTER_ENDPOINT) return new Response(`429 slow ${OR_KEY}`, { status: 429 });
    if (call.url === GROQ_ENDPOINT) return new Response(`503 down ${GROQ_KEY}`, { status: 503 });
    if (call.url === GEMINI_ENDPOINT) return chatOk('gemini answer');
    throw new Error(`unexpected ${call.url}`);
  });
  const sleeps: number[] = [];
  const logs: string[] = [];
  const result = await callModel(env, { prompt: 'say ok', task: 'code-edit' }, {
    fetchImpl,
    now: NOW,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    logError: (line) => logs.push(line),
  });
  assert.equal(result.ok, true);
  assert.equal(result.provider, 'gemini');
  assert.equal(calls.length, 3, 'three providers, one attempt each');
  assert.deepEqual(sleeps, [MODEL_BACKOFF_MS, MODEL_BACKOFF_MS]);
  assert.equal(logs.length, 2);
  assert.ok(logs[0]?.includes('provider=openrouter'));
  assert.ok(logs[0]?.includes('model=openrouter/free'));
  assert.ok(logs[0]?.includes('status=HTTP 429'));
  assert.ok(logs[0]?.includes(NOW_PT));
  assert.ok(logs[1]?.includes('provider=groq'));
  assert.ok(logs[1]?.includes(`model=${GROQ_DEFAULT_MODEL}`));
  assert.ok(logs[1]?.includes('status=HTTP 503'));
  assert.ok(logs[1]?.includes(NOW_PT));
  for (const line of logs) for (const value of Object.values(SENTINELS)) assert.equal(line.includes(value), false);
  assert.equal(JSON.stringify(result).includes(OR_KEY), false);
  assert.deepEqual(modelCallViolations(result, { env, logs }), []);
  const openAttempt = result.attempts.find((attempt) => attempt.provider === 'openrouter');
  const groqAttempt = result.attempts.find((attempt) => attempt.provider === 'groq');
  assert.equal(openAttempt?.backoffMs, MODEL_BACKOFF_MS);
  assert.equal(openAttempt?.httpStatus, 429);
  assert.equal(openAttempt?.detail.includes(OR_KEY), false);
  assert.equal(groqAttempt?.backoffMs, MODEL_BACKOFF_MS);
  assert.equal(groqAttempt?.httpStatus, 503);
});

test('a 4xx does not back off; a 401, a thrown fetch and an empty reply are FAILED with a reason', async () => {
  const env = { GROQ_API_KEY: GROQ_KEY, GEMINI_API_KEY: GEM_KEY };
  const { calls, fetchImpl } = fakeFetch((call) =>
    call.url === GROQ_ENDPOINT ? new Response(`401 bad ${GROQ_KEY}`, { status: 401 }) : chatOk('ok'),
  );
  const sleeps: number[] = [];
  const logs: string[] = [];
  const result = await callModel(env, { prompt: 'hi' }, {
    fetchImpl,
    now: NOW,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    logError: (line) => logs.push(line),
  });
  assert.equal(result.ok, true);
  assert.equal(result.provider, 'gemini');
  assert.equal(calls.length, 2);
  assert.equal(sleeps.length, 0);
  const groq = result.attempts.find((attempt) => attempt.provider === 'groq');
  assert.equal(groq?.status, 'FAILED');
  assert.equal(groq?.httpStatus, 401);
  assert.equal(groq?.backoffMs, null);
  assert.ok(logs[0]?.includes('status=HTTP 401'));

  const thrownLogs: string[] = [];
  const thrown = await callModel({ OPENROUTER_API_KEY: OR_KEY }, { prompt: 'hi' }, {
    fetchImpl: ((async () => {
      throw new Error(`connect failed at https://example.invalid/?api_key=${OR_KEY}`);
    }) as typeof fetch),
    now: NOW,
    sleep: async () => undefined,
    logError: (line) => thrownLogs.push(line),
  });
  assert.equal(thrown.ok, false);
  assert.equal(thrown.text, '');
  const attempt = thrown.attempts.find((entry) => entry.provider === 'openrouter');
  assert.equal(attempt?.status, 'FAILED');
  assert.match(attempt?.detail ?? '', /request failed/);
  assert.equal(attempt?.detail.includes(OR_KEY), false);
  assert.equal(thrownLogs.join('\n').includes(OR_KEY), false);
  assert.deepEqual(modelCallViolations(thrown, { env: { OPENROUTER_API_KEY: OR_KEY }, logs: thrownLogs }), []);

  const emptyBody = fakeFetch(() => json({ choices: [{ message: { content: '   ' } }] }));
  const empty = await callModel({ OPENROUTER_API_KEY: OR_KEY }, { prompt: 'hi' }, {
    fetchImpl: emptyBody.fetchImpl,
    now: NOW,
    sleep: async () => undefined,
    logError: () => undefined,
  });
  assert.equal(empty.ok, false);
  assert.equal(empty.text, '');
  const emptyAttempt = empty.attempts.find((entry) => entry.provider === 'openrouter');
  assert.equal(emptyAttempt?.status, 'FAILED');
  assert.match(emptyAttempt?.detail ?? '', /never recorded as empty/);
  assert.match(emptyAttempt?.statusLabel ?? '', /empty reply/);
});

test('OpenRouter refuses a non-free model loudly and makes no request for it', async () => {
  const { calls, fetchImpl } = fakeFetch(() => chatOk('never'));
  const logs: string[] = [];
  const result = await callModel(
    { OPENROUTER_API_KEY: OR_KEY },
    { prompt: 'hi', task: 'code-edit', model: 'openai/gpt-4o' },
    { fetchImpl, now: NOW, sleep: async () => undefined, logError: (line) => logs.push(line) },
  );
  assert.equal(calls.length, 0, 'no request is made for a non-free OpenRouter model');
  const open = result.attempts.find((attempt) => attempt.provider === 'openrouter');
  assert.equal(open?.status, 'FAILED');
  assert.equal(open?.statusLabel, 'model refused');
  assert.match(open?.detail ?? '', /:free/);
  assert.equal(logs.length, 1);
  assert.ok(logs[0]?.includes('provider=openrouter'));
  assert.ok(logs[0]?.includes('status=model refused'));
  assert.ok(logs[0]?.includes(NOW_PT));
  assert.equal(result.ok, false);
});

test('the keyless Pollinations provider is the last resort for small text only, openai-fast, tools allowed, 404 loud', async () => {
  const tools = [{ type: 'function', function: { name: 'noop', parameters: { type: 'object' } } }];
  const { calls, fetchImpl } = fakeFetch(() => chatOk('small answer'));
  const logs: string[] = [];
  const result = await callModel({}, { prompt: 'say hi', task: 'small-text', tools }, {
    fetchImpl,
    now: NOW,
    sleep: async () => undefined,
    logError: (line) => logs.push(line),
  });
  assert.equal(result.ok, true);
  assert.equal(result.provider, 'pollinations');
  assert.equal(calls.length, 1);
  assert.equal(calls[0]?.url, POLLINATIONS_ENDPOINT);
  assert.equal(calls[0]?.headers.authorization, undefined);
  assert.ok(calls[0]?.body.includes('"model":"openai-fast"'));
  assert.ok(calls[0]?.body.includes('"tools"'));
  assert.equal(logs.length, 0);
  assert.deepEqual(modelCallViolations(result, { env: {}, logs }), []);

  for (const task of ['code-edit', 'money-decision'] as const) {
    const forbidden = fakeFetch(() => chatOk('never'));
    const denied = await callModel({}, { prompt: 'edit code', task }, {
      fetchImpl: forbidden.fetchImpl,
      now: NOW,
      sleep: async () => undefined,
      logError: () => undefined,
    });
    assert.equal(forbidden.calls.length, 0, `Pollinations never runs for ${task}`);
    assert.equal(denied.ok, false);
    const skipped = denied.attempts.find((attempt) => attempt.provider === 'pollinations');
    assert.equal(skipped?.status, 'SKIPPED');
    assert.ok(skipped?.detail.includes(task));
    assert.ok(skipped?.detail.includes('never for code edits or money decisions'));
  }

  const logs404: string[] = [];
  const notFound = fakeFetch((call) => {
    assert.ok(call.body.includes('"model":"openai-large"'));
    return new Response('model not found', { status: 404 });
  });
  const result404 = await callModel({}, { prompt: 'say hi', task: 'small-text', model: 'openai-large' }, {
    fetchImpl: notFound.fetchImpl,
    now: NOW,
    sleep: async () => undefined,
    logError: (line) => logs404.push(line),
  });
  assert.equal(result404.ok, false);
  assert.equal(logs404.length, 1);
  assert.ok(logs404[0]?.includes('provider=pollinations'));
  assert.ok(logs404[0]?.includes('model=openai-large'));
  assert.ok(logs404[0]?.includes('status=HTTP 404'));
  assert.ok(logs404[0]?.includes(NOW_PT));
  const attempt = result404.attempts.find((entry) => entry.provider === 'pollinations');
  assert.equal(attempt?.status, 'FAILED');
  assert.equal(attempt?.httpStatus, 404);
  assert.deepEqual(modelCallViolations(result404, { env: {}, logs: logs404 }), []);
});

test('status rows carry READY, OFF, FAILED and KEYLESS with PT times and never print a key', async () => {
  const healthy = fakeFetch(() => chatOk('READY'));
  const rows = await collectModelStatuses(SENTINELS, {
    fetchImpl: healthy.fetchImpl,
    now: NOW,
    sleep: async () => undefined,
    logError: () => undefined,
  });
  assert.equal(healthy.calls.length, 5);
  assert.deepEqual(
    rows.map((row) => row.status),
    ['READY', 'READY', 'READY', 'READY', 'KEYLESS'],
  );
  const keyless = rows.find((row) => row.id === 'pollinations');
  assert.equal(keyless?.keyless, true);
  assert.equal(keyless?.liveReadAtPt, POLLINATIONS_LIVE_READ_AT_PT);
  assert.ok(keyless?.detail.includes('small text'));
  for (const row of rows) assert.equal(row.readAtPt, NOW_PT);
  const table = formatModelStatusTable(rows, { env: SENTINELS, now: NOW() });
  assert.match(table, /READY 4, OFF 0, FAILED 0, KEYLESS 1/);
  for (const value of Object.values(SENTINELS)) {
    assert.equal(table.includes(value), false);
    assert.equal(JSON.stringify(rows).includes(value), false);
  }
  assert.deepEqual(modelProviderViolations(rows, { env: SENTINELS, output: table }), []);

  const echo = fakeFetch(
    () => new Response(`500 fail ${Object.values(SENTINELS).join(' ')} Authorization: Bearer ${OR_KEY}`, { status: 500 }),
  );
  const logs: string[] = [];
  const failed = await collectModelStatuses(SENTINELS, {
    fetchImpl: echo.fetchImpl,
    now: NOW,
    sleep: async () => undefined,
    logError: (line) => logs.push(line),
  });
  for (const row of failed) {
    assert.equal(row.status, 'FAILED', row.id);
    assert.ok(row.logLine !== null);
    assert.ok(row.logLine.includes(`provider=${row.id}`));
    assert.ok(row.logLine.includes(`model=${row.model}`));
    assert.ok(row.logLine.includes('status=HTTP 500'));
    assert.ok(row.logLine.includes(NOW_PT));
  }
  const failedTable = formatModelStatusTable(failed, { env: SENTINELS, now: NOW() });
  assert.match(failedTable, /FAILED 5/);
  for (const value of Object.values(SENTINELS)) {
    assert.equal(failedTable.includes(value), false);
    assert.equal(JSON.stringify(failed).includes(value), false);
    assert.equal(logs.join('\n').includes(value), false);
  }
  assert.deepEqual(modelProviderViolations(failed, { env: SENTINELS, output: failedTable }), []);

  const one = await probeModelProvider('groq', { GROQ_API_KEY: GROQ_KEY }, {
    fetchImpl: ((async () => chatOk('READY')) as typeof fetch),
    now: NOW,
  });
  assert.equal(one.status, 'READY');
  assert.equal(one.id, 'groq');
  const line = formatModelFailureLine(
    {
      provider: 'pollinations',
      label: 'Pollinations Classic API',
      keyless: true,
      model: POLLINATIONS_MODEL,
      status: 'FAILED',
      statusLabel: 'HTTP 404',
      httpStatus: 404,
      backoffMs: null,
      detail: 'HTTP 404',
      logLine: null,
      readAtUtc: '2026-12-24T09:30:00.000Z',
      readAtPt: NOW_PT,
    } satisfies ModelAttempt,
    {},
  );
  assert.ok(line.includes('provider=pollinations'));
  assert.ok(line.includes('model=openai-fast'));
  assert.ok(line.includes('status=HTTP 404'));
  assert.ok(line.includes(NOW_PT));
});

test('the predicates fail when a provider error is swallowed or a missing key is reported READY', async () => {
  const { fetchImpl } = fakeFetch(() => chatOk('READY'));
  const rows = await collectModelStatuses({}, { fetchImpl, now: NOW, sleep: async () => undefined, logError: () => undefined });
  const fakeReady: ModelProviderRow[] = rows.map((row) =>
    row.id === 'groq' ? { ...row, status: 'READY' as const, detail: 'ready', httpStatus: 200 } : row,
  );
  assert.ok(
    modelProviderViolations(fakeReady, { env: {} }).some((problem) => problem.includes('groq') && problem.includes('missing')),
  );
  const fakeOffSet = await collectModelStatuses(SENTINELS, { fetchImpl, now: NOW, sleep: async () => undefined, logError: () => undefined });
  const oneOff = fakeOffSet.map((row) =>
    row.id === 'openrouter'
      ? { ...row, status: 'OFF' as const, detail: 'OPENROUTER_API_KEY is not set (key missing); no request made', httpStatus: null }
      : row,
  );
  assert.ok(modelProviderViolations(oneOff, { env: SENTINELS }).some((problem) => problem.includes('OFF when its key is set')));
  const keylessOff = rows.map((row) => (row.id === 'pollinations' ? { ...row, status: 'OFF' as const } : row));
  assert.ok(modelProviderViolations(keylessOff, { env: {} }).some((problem) => problem.includes('Pollinations')));
  const keylessReady = rows.map((row) => (row.id === 'pollinations' ? { ...row, status: 'READY' as const } : row));
  assert.ok(modelProviderViolations(keylessReady, { env: {} }).some((problem) => problem.includes('Pollinations')));
  const leakedTable = `${formatModelStatusTable(SENTINELS ? fakeOffSet : rows, { env: SENTINELS, now: NOW() })}\n${OR_KEY}`;
  assert.ok(
    modelProviderViolations(fakeOffSet, { env: SENTINELS, output: leakedTable }).some(
      (problem) => problem.includes('OPENROUTER_API_KEY') && problem.includes('printed'),
    ),
  );

  const badAttempt: ModelAttempt = {
    provider: 'groq',
    label: 'Groq',
    keyless: false,
    model: GROQ_DEFAULT_MODEL,
    status: 'FAILED',
    statusLabel: 'HTTP 500',
    httpStatus: 500,
    backoffMs: null,
    detail: '',
    logLine: null,
    readAtUtc: '2026-12-24T09:30:00.000Z',
    readAtPt: NOW_PT,
  };
  const swallowed: ModelCallResult = {
    ok: false,
    provider: null,
    model: null,
    text: '',
    attempts: [badAttempt],
    atUtc: '2026-12-24T09:30:00.000Z',
    atPt: NOW_PT,
  };
  const problems = modelCallViolations(swallowed, { env: {} });
  assert.ok(problems.some((problem) => problem.includes('error swallowed')));
  assert.ok(problems.some((problem) => problem.includes('without a loud log line')));
  assert.ok(problems.some((problem) => problem.includes('without a backoff')));
  const emptyOk: ModelCallResult = {
    ok: true,
    provider: 'groq',
    model: GROQ_DEFAULT_MODEL,
    text: '',
    attempts: [{ ...badAttempt, status: 'READY', statusLabel: 'HTTP 200', httpStatus: 200, model: GROQ_DEFAULT_MODEL }],
    atUtc: '2026-12-24T09:30:00.000Z',
    atPt: NOW_PT,
  };
  assert.ok(modelCallViolations(emptyOk, { env: {} }).some((problem) => problem.includes('empty text')));
  const retryLoop: ModelCallResult = {
    ...swallowed,
    attempts: [badAttempt, { ...badAttempt, statusLabel: 'HTTP 500', detail: 'again', logLine: 'x' }],
  };
  assert.ok(modelCallViolations(retryLoop, { env: {} }).some((problem) => problem.includes('retry loop')));
});

test('the Cloud Brain fallback writer uses the shared model client in fixed order and marks code edits', async () => {
  assert.deepEqual(
    fallbackProviders({ GEMINI_API_KEY: 'g', OPENROUTER_API_KEY: 'o' }),
    ['openrouter', 'gemini'],
  );
  assert.deepEqual(fallbackProviders({ GEMINI_API_KEY: 'g' }), ['gemini']);
  assert.deepEqual(fallbackProviders({ OPENROUTER_API_KEY: 'o' }), ['openrouter']);
  assert.deepEqual(fallbackProviders({ GROQ_API_KEY: 'q' }), ['groq']);
  assert.deepEqual(fallbackProviders({ CLOUDFLARE_API_TOKEN: 't', CLOUDFLARE_ACCOUNT_ID: 'a' }), ['cloudflare']);
  assert.deepEqual(fallbackProviders({}), []);

  const gemini = readFileSync('cloud-brain/src/gemini.ts', 'utf8');
  assert.ok(gemini.includes("from '../../src/model-fallback.js'"));
  assert.ok(gemini.includes('callModel('));
  assert.ok(gemini.includes("task: 'code-edit'"));
  assert.ok(gemini.includes('GROQ_API_KEY'));
  assert.ok(gemini.includes('CLOUDFLARE_ACCOUNT_ID'));

  const { calls, fetchImpl } = fakeFetch((call) => {
    assert.equal(call.url, GROQ_ENDPOINT);
    assert.equal(call.headers.authorization, `Bearer ${GROQ_KEY}`);
    assert.equal(call.method, 'POST');
    return chatOk('<<<FILE cloud-brain/x.ts>>>\nexport const a = 1;\n<<<END FILE>>>');
  });
  const draft = await draftPatch(
    { GROQ_API_KEY: GROQ_KEY },
    { prompt: 'fix' },
    fetchImpl,
    NOW,
  );
  assert.equal(draft.provider, 'groq');
  assert.equal(draft.model, GROQ_DEFAULT_MODEL);
  assert.equal(calls.length, 1);
  assert.equal(draft.text.includes('export const a = 1;'), true);
  assert.equal(draft.readAt, '2026-12-24T09:30:00.000Z');
});

test('the wiring is present: package scripts, verify chain, .env.example, runbook and keys doc', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts?: Record<string, string> };
  assert.ok(pkg.scripts?.['model:status']);
  assert.ok(pkg.scripts?.['check:model-fallback']);
  assert.ok(String(pkg.scripts?.verify ?? '').includes('npm run check:model-fallback'));
  const envExample = readFileSync('.env.example', 'utf8');
  for (const name of MODEL_ENV_NAMES) assert.ok(envExample.includes(name), `.env.example names ${name}`);
  const runbook = readFileSync('docs/RUNBOOK.md', 'utf8');
  for (const token of ['npm run model:status', 'npm run check:model-fallback', 'KEYLESS', 'Cloudflare account id name', ...MODEL_ENV_NAMES.filter((name) => name !== 'CLOUDFLARE_ACCOUNT_ID')]) {
    assert.ok(runbook.includes(token), `RUNBOOK names ${token}`);
  }
  assert.equal(runbook.includes('CLOUDFLARE_ACCOUNT_ID'), false, 'RUNBOOK points to docs/KEYS.md for the Cloudflare account id name');
  const keys = readFileSync('docs/KEYS.md', 'utf8');
  for (const name of MODEL_ENV_NAMES) assert.ok(keys.includes(name), `KEYS names ${name}`);
});
