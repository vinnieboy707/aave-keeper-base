// PURPOSE: Operator script that runs model fallback check for aave-keeper-base.
/**
 * Offline check for the free model fallback router. No real key and no network
 * are used: every scenario runs with fake env values and a stub fetch.
 *
 * It fails when:
 *  - a missing key is reported READY (or a provider is OFF while its key is set);
 *  - a provider error is swallowed: no FAILED attempt, empty reason, no loud log
 *    line with provider, model, status and PT time, or an empty-body success;
 *  - a 429 or 5xx does not back off once, or a provider is called twice;
 *  - the fixed order OpenRouter -> Groq -> Gemini -> Cloudflare -> Pollinations
 *    drifts, or an endpoint or exact env name drifts;
 *  - an OpenRouter model is not :free or openrouter/free;
 *  - the keyless Pollinations provider is not marked KEYLESS, is not limited to
 *    openai-fast and small text tasks, or its 404 is not logged loudly;
 *  - any key value is printed in a row, log line, table or result;
 *  - the wiring is missing: package scripts, the verify chain, the Cloud Brain
 *    fallback writer, .env.example or the runbook.
 *
 *   npm run check:model-fallback
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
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
import { isPtTime } from '../src/api-routes.js';

const ROOT = process.cwd();
const failures: string[] = [];
const fail = (message: string): void => {
  failures.push(message);
};

function read(rel: string): string {
  const path = join(ROOT, rel);
  if (!existsSync(path)) {
    fail(`${rel} is missing`);
    return '';
  }
  return readFileSync(path, 'utf8');
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function chatOk(content = 'ok'): Response {
  return jsonResponse({ choices: [{ message: { content } }] });
}

// Fake values built from parts, so no tracked file holds a key-shaped literal.
const SENTINELS = {
  OPENROUTER_API_KEY: ['m327', 'openrouter', 'sentinel', 'value'].join('-'),
  GROQ_API_KEY: ['m327', 'groq', 'sentinel', 'value'].join('-'),
  GEMINI_API_KEY: ['m327', 'gemini', 'sentinel', 'value'].join('-'),
  CLOUDFLARE_API_TOKEN: ['m327', 'cloudflare', 'token', 'sentinel'].join('-'),
  CLOUDFLARE_ACCOUNT_ID: ['m327', 'cloudflare', 'account', 'sentinel'].join('-'),
} as const;

const ALL_ENV: Record<string, string> = { ...SENTINELS };
const FIXED_NOW = () => new Date('2026-12-24T09:30:00.000Z');
const FIXED_PT = '2026-12-24 01:30:00 PST';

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

function headerOf(init: RequestInit | undefined, name: string): string | undefined {
  if (init?.headers === undefined) return undefined;
  const headers = new Headers(init.headers);
  return headers.get(name) ?? undefined;
}

// ---------------------------------------------------------------------------
// 1. Registry, exact env names, endpoints and model rules
// ---------------------------------------------------------------------------
{
  if (MODEL_PROVIDERS.length !== 5) fail(`registry has ${MODEL_PROVIDERS.length} providers, expected 5`);
  const ids = MODEL_PROVIDERS.map((def) => def.id);
  if (JSON.stringify(ids) !== JSON.stringify([...MODEL_PROVIDER_ORDER])) {
    fail(`MODEL_PROVIDER_ORDER ${JSON.stringify(MODEL_PROVIDER_ORDER)} differs from registry order ${JSON.stringify(ids)}`);
  }
  const expectedOrder = ['openrouter', 'groq', 'gemini', 'cloudflare', 'pollinations'];
  if (JSON.stringify([...MODEL_PROVIDER_ORDER]) !== JSON.stringify(expectedOrder)) {
    fail(`fallback order is ${JSON.stringify(MODEL_PROVIDER_ORDER)}, expected ${JSON.stringify(expectedOrder)}`);
  }
  const expectedEnv = ['OPENROUTER_API_KEY', 'GROQ_API_KEY', 'GEMINI_API_KEY', 'CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'];
  if (JSON.stringify([...MODEL_ENV_NAMES]) !== JSON.stringify(expectedEnv)) {
    fail(`env names are ${JSON.stringify(MODEL_ENV_NAMES)}, expected ${JSON.stringify(expectedEnv)}`);
  }
  if (OPENROUTER_BASE_URL !== 'https://openrouter.ai/api/v1') fail('OpenRouter base URL drifted');
  if (GROQ_BASE_URL !== 'https://api.groq.com/openai/v1') fail('Groq base URL drifted');
  if (GEMINI_BASE_URL !== 'https://generativelanguage.googleapis.com/v1beta/openai/') fail('Gemini OpenAI-compatible base URL drifted');
  if (CLOUDFLARE_AI_BASE_URL !== 'https://api.cloudflare.com/client/v4/accounts') fail('Cloudflare Workers AI base URL drifted');
  if (POLLINATIONS_ENDPOINT !== 'https://text.pollinations.ai/openai') fail('Pollinations Classic API endpoint drifted');
  if (OPENROUTER_ENDPOINT !== 'https://openrouter.ai/api/v1/chat/completions') fail('OpenRouter chat endpoint drifted');
  if (GROQ_ENDPOINT !== 'https://api.groq.com/openai/v1/chat/completions') fail('Groq chat endpoint drifted');
  if (GEMINI_ENDPOINT !== 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions') fail('Gemini chat endpoint drifted');
  if (CLOUDFLARE_ENDPOINT_TEMPLATE !== 'https://api.cloudflare.com/client/v4/accounts/<account id>/ai/v1/chat/completions') {
    fail('Cloudflare endpoint template drifted');
  }
  if (CLOUDFLARE_DEFAULT_MODEL !== '@cf/meta/llama-3.1-8b-instruct') fail('Cloudflare default model drifted');
  if (OPENROUTER_ROUTER_MODEL !== 'openrouter/free') fail('OpenRouter router model must be openrouter/free');
  if (OPENROUTER_DEFAULT_MODEL !== 'openrouter/free') fail('OpenRouter default model must be openrouter/free');
  if (GROQ_DEFAULT_MODEL !== 'llama-3.3-70b-versatile') fail('Groq default model drifted');
  if (GEMINI_DEFAULT_MODEL !== 'gemini-2.0-flash') fail('Gemini default model drifted');
  if (POLLINATIONS_MODEL !== 'openai-fast') fail('Pollinations anonymous model must be openai-fast');
  if (POLLINATIONS_MODEL_LABEL !== 'Nemotron 3.5 Lightning') fail('Pollinations model label drifted');
  if (POLLINATIONS_LIVE_READ_AT_PT !== '2026-12-23 02:17 PM PST') fail('Pollinations live read time drifted');
  if (!POLLINATIONS_LIVE_READ_NOTE.includes('HTTP 404')) fail('Pollinations live read note must name HTTP 404');
  if (MODEL_BACKOFF_MS !== 250) fail('model backoff drifted from 250 ms');
  if (MODEL_MAX_BACKOFF_MS !== 2000) fail('model max backoff drifted from 2000 ms');
  if (!MODEL_PROBE_PROMPT.includes('READY')) fail('model probe prompt drifted');
  const pollinations = MODEL_PROVIDERS.find((def) => def.id === 'pollinations');
  if (pollinations?.keyless !== true) fail('Pollinations must be keyless');
  if (pollinations?.keyEnvNames.length !== 0) fail('Pollinations must read no env name');
  if (!KEYLESS_POLLINATIONS_NOTE.includes('never for code edits or money decisions')) {
    fail('KEYLESS note must forbid code edits and money decisions');
  }
  for (const id of ['openrouter', 'groq', 'gemini', 'cloudflare'] as const) {
    const def = MODEL_PROVIDERS.find((entry) => entry.id === id);
    if (def?.keyless !== false) fail(`${id} must be keyed`);
  }
  if (openRouterModelAllowed('openrouter/free') !== true) fail('openRouterModelAllowed must accept openrouter/free');
  if (openRouterModelAllowed('google/gemini-2.0-flash-exp:free') !== true) fail('openRouterModelAllowed must accept a :free model');
  if (openRouterModelAllowed('openai/gpt-4o') !== false) fail('openRouterModelAllowed must refuse a paid model');
  if (parseModelReply({ choices: [{ message: { content: ' READY ' } }] }) !== 'READY') fail('parseModelReply must trim content');
  if (parseModelReply({ choices: [] }) !== undefined) fail('parseModelReply must refuse an empty choice list');
  if (readModelEnv({ GROQ_KEY: SENTINELS.GROQ_API_KEY }, 'GROQ_API_KEY') !== undefined) fail('readModelEnv must ignore wrong spellings');
  if (missingModelEnvNames('cloudflare', { CLOUDFLARE_API_TOKEN: 't' }).join(',') !== 'CLOUDFLARE_ACCOUNT_ID') {
    fail('missingModelEnvNames must name CLOUDFLARE_ACCOUNT_ID when only the token is set');
  }
  if (modelEndpointFor('cloudflare', ALL_ENV) !== `https://api.cloudflare.com/client/v4/accounts/${SENTINELS.CLOUDFLARE_ACCOUNT_ID}/ai/v1/chat/completions`) {
    fail('modelEndpointFor must place the Cloudflare account id in the endpoint path');
  }
  if (modelForProvider('openrouter') !== 'openrouter/free') fail('modelForProvider must default OpenRouter to openrouter/free');
  const scrub = scrubModelValues(`Authorization: Bearer ${SENTINELS.GROQ_API_KEY} ?api_key=abc ${SENTINELS.CLOUDFLARE_ACCOUNT_ID}`, ALL_ENV);
  for (const value of Object.values(SENTINELS)) {
    if (scrub.includes(value)) fail('scrubModelValues leaked an env value');
  }
  if (!scrub.includes('Bearer ***')) fail('scrubModelValues must mask the Bearer header');
  if (!isPtTime(FIXED_PT)) fail('fixed PT time is not valid');
}

// ---------------------------------------------------------------------------
// 2. Healthy fallback: first key set answers, one request, right endpoint
// ---------------------------------------------------------------------------
{
  for (const [index, expectedProvider] of MODEL_PROVIDER_ORDER.entries()) {
    if (expectedProvider === 'pollinations') continue;
    const env: Record<string, string> = {};
    const names = MODEL_PROVIDERS[index]?.keyEnvNames ?? [];
    for (const name of names) env[name] = SENTINELS[name];
    const callsSeen: string[] = [];
    const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      callsSeen.push(url);
      const tokenName = expectedProvider === 'cloudflare' ? 'CLOUDFLARE_API_TOKEN' : (names[0] as keyof typeof SENTINELS);
      if (headerOf(init, 'authorization') !== `Bearer ${SENTINELS[tokenName]}`) {
        fail(`${expectedProvider} probe did not send its Bearer header`);
      }
      for (const value of Object.values(SENTINELS)) {
        if (url.includes(value) && expectedProvider !== 'cloudflare') fail('a key value was put in a request URL');
      }
      return chatOk('READY');
    }) as typeof fetch;
    const logs: string[] = [];
    const result = await callModel(env, { prompt: MODEL_PROBE_PROMPT, task: 'code-edit' }, {
      fetchImpl,
      now: FIXED_NOW,
      sleep: async () => undefined,
      logError: (line) => logs.push(line),
    });
    if (!result.ok) fail(`provider ${expectedProvider} with its key set did not answer READY`);
    if (result.provider !== expectedProvider) fail(`provider ${expectedProvider} was not chosen; got ${String(result.provider)}`);
    if (callsSeen.length !== 1) fail(`provider ${expectedProvider} with only its key set made ${callsSeen.length} request(s); expected 1`);
    if (logs.length !== 0) fail(`a healthy provider ${expectedProvider} logged ${logs.length} failure line(s)`);
    const problems = modelCallViolations(result, { env, logs });
    for (const problem of problems) fail(problem);
    if (!result.atPt.includes('2026-12-24 01:30:00 PST')) fail('call result lost its PT read time');
  }
  const table = formatModelStatusTable([], { env: ALL_ENV, now: FIXED_NOW() });
  if (!table.includes('2026-12-24 01:30:00 PST')) fail('status table lost its PT read time');
  if (!table.includes('No key value was printed.')) fail('status table lost the no-key line');
}

// ---------------------------------------------------------------------------
// 3. Missing keys are OFF, wrong spellings are ignored, no request is made
// ---------------------------------------------------------------------------
{
  let calls = 0;
  const fetchImpl = (async () => {
    calls += 1;
    return chatOk('READY');
  }) as typeof fetch;
  const rows = await collectModelStatuses({}, { fetchImpl, now: FIXED_NOW });
  // Pollinations is keyless: the one live probe is allowed; no keyed provider may run.
  if (calls !== 1) fail(`collectModelStatuses({}) made ${calls} request(s); expected only the one keyless probe`);
  for (const row of rows) {
    if (row.keyless) {
      if (row.status !== 'KEYLESS') fail(`keyless Pollinations must be KEYLESS, got ${row.status}`);
      continue;
    }
    if (row.status !== 'OFF') fail(`provider ${row.id} is ${row.status} without its key; expected OFF`);
    if (!row.detail.includes('not set') || !row.detail.includes('key missing')) {
      fail(`provider ${row.id} OFF detail does not name the missing key`);
    }
    for (const name of row.envNames) {
      if (!row.detail.includes(name)) fail(`provider ${row.id} OFF detail does not name ${name}`);
    }
    if (row.readAtPt !== FIXED_PT) fail(`provider ${row.id} OFF row lost its PT read time`);
  }
  const table = formatModelStatusTable(rows, { env: {}, now: FIXED_NOW() });
  if (!table.includes('READY 0, OFF 4, FAILED 0, KEYLESS 1')) fail('missing-key table summary is wrong');
  for (const problem of modelProviderViolations(rows, { env: {}, output: table })) fail(problem);

  const wrong = {
    OPENROUTER_KEY: SENTINELS.OPENROUTER_API_KEY,
    GROQ_KEY: SENTINELS.GROQ_API_KEY,
    GEMINI_KEY: SENTINELS.GEMINI_API_KEY,
    CLOUDFLARE_TOKEN: SENTINELS.CLOUDFLARE_API_TOKEN,
    CLOUDFLARE_ACC_ID: SENTINELS.CLOUDFLARE_ACCOUNT_ID,
  };
  const wrongRows = await collectModelStatuses(wrong, { fetchImpl, now: FIXED_NOW });
  for (const row of wrongRows.filter((entry) => !entry.keyless)) {
    if (row.status !== 'OFF') fail(`provider ${row.id} accepted a wrong-spelling key name (${row.status})`);
  }
  // Self-test: the predicate catches a missing key reported READY.
  const fakeReady: ModelProviderRow[] = wrongRows.map((row) =>
    row.id === 'groq' ? { ...row, status: 'READY' as const, detail: 'reported ready', httpStatus: 200 } : row,
  );
  if (!modelProviderViolations(fakeReady, { env: wrong }).some((problem) => problem.includes('groq') && problem.includes('missing'))) {
    fail('modelProviderViolations did not fail when a missing key is reported READY');
  }
  const fakeKeylessOff = randomRows(wrongRows, 'pollinations', { status: 'OFF' as const });
  if (!modelProviderViolations(fakeKeylessOff, { env: wrong }).some((problem) => problem.includes('Pollinations'))) {
    fail('modelProviderViolations did not fail when the keyless provider is marked OFF');
  }
  const fakeKeySetOff = randomRows(wrongRows, 'groq', { status: 'OFF' as const, detail: 'GROQ_API_KEY is not set (key missing); no request made' });
  if (!modelProviderViolations(fakeKeySetOff, { env: SENTINELS }).some((problem) => problem.includes('groq') && problem.includes('OFF when its key is set'))) {
    fail('modelProviderViolations did not fail when a key that is set is reported OFF');
  }
}

function randomRows(
  rows: readonly ModelProviderRow[],
  id: string,
  patch: Partial<ModelProviderRow>,
): ModelProviderRow[] {
  return rows.map((row) => (row.id === id ? { ...row, ...patch } : row));
}

// ---------------------------------------------------------------------------
// 4. 429 and 5xx back off once and move on; no retry loop; loud logs
// ---------------------------------------------------------------------------
{
  const env = { OPENROUTER_API_KEY: SENTINELS.OPENROUTER_API_KEY, GROQ_API_KEY: SENTINELS.GROQ_API_KEY, GEMINI_API_KEY: SENTINELS.GEMINI_API_KEY };
  const callsSeen: string[] = [];
  const sleeps: number[] = [];
  const logs: string[] = [];
  const fetchImpl = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    callsSeen.push(url);
    if (url === OPENROUTER_ENDPOINT) return new Response(`429 slow down ${SENTINELS.OPENROUTER_API_KEY}`, { status: 429 });
    if (url === GROQ_ENDPOINT) return new Response(`503 down ${SENTINELS.GROQ_API_KEY}`, { status: 503 });
    if (url === GEMINI_ENDPOINT) return chatOk('gemini answer');
    fail(`unexpected provider call to ${url}`);
    return chatOk('unexpected');
  }) as typeof fetch;
  const result = await callModel(env, { prompt: 'say ok', task: 'code-edit' }, {
    fetchImpl,
    now: FIXED_NOW,
    sleep: async (ms) => {
      sleeps.push(ms);
    },
    logError: (line) => logs.push(line),
  });
  if (!result.ok || result.provider !== 'gemini') fail('429 then 503 did not move to Gemini (third provider)');
  if (callsSeen.length !== 3) fail(`429/503 run made ${callsSeen.length} request(s); expected 3 (one per provider, no retry)`);
  if (sleeps.length !== 2) fail(`429 and 503 must each back off once; got ${sleeps.length} sleep(s)`);
  if (sleeps.some((ms) => ms !== MODEL_BACKOFF_MS)) fail(`backoff was ${JSON.stringify(sleeps)}, expected ${MODEL_BACKOFF_MS} ms each`);
  if (logs.length !== 2) fail(`429 and 503 must log two loud failure lines; got ${logs.length}`);
  for (const line of logs) {
    if (!line.startsWith('MODEL PROVIDER FAILED:')) fail('failure log line does not start loudly');
    if (!line.includes('provider=') || !line.includes('model=') || !line.includes('status=HTTP ') || !line.includes(' PT:')) {
      fail('failure log line is missing provider, model, status or PT time');
    }
    if (!line.includes(FIXED_PT)) fail('failure log line is missing the PT read time');
  }
  if (!logs.some((line) => line.includes('provider=openrouter') && line.includes('status=HTTP 429'))) {
    fail('OpenRouter 429 was not logged with provider and HTTP status');
  }
  if (!logs.some((line) => line.includes('provider=groq') && line.includes('status=HTTP 503'))) {
    fail('Groq 503 was not logged with provider and HTTP status');
  }
  for (const value of Object.values(SENTINELS)) {
    if (logs.join('\n').includes(value) || JSON.stringify(result).includes(value)) {
      fail('a sentinel key value was printed in a failure log or result');
    }
  }
  for (const problem of modelCallViolations(result, { env, logs })) fail(problem);

  // 401 moves on with no backoff and no retry.
  const calls401: string[] = [];
  const sleeps401: number[] = [];
  const fetch401 = (async (input: string | URL | Request) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    calls401.push(url);
    return new Response(`401 bad key ${SENTINELS.GROQ_API_KEY}`, { status: 401 });
  }) as typeof fetch;
  const result401 = await callModel(
    { GROQ_API_KEY: SENTINELS.GROQ_API_KEY, GEMINI_API_KEY: SENTINELS.GEMINI_API_KEY },
    { prompt: 'say ok', task: 'code-edit' },
    { fetchImpl: fetch401, now: FIXED_NOW, sleep: async (ms) => { sleeps401.push(ms); }, logError: () => undefined },
  );
  if (calls401.length !== 2) fail(`401 run made ${calls401.length} request(s); expected 2`);
  if (sleeps401.length !== 0) fail('a 401 must not back off');
  if (result401.ok) fail('a 401 run must not report success');

  // Network failure is a named FAILED attempt with a log line, never empty.
  const logsNet: string[] = [];
  const fetchThrow = (async () => {
    throw new Error(`connect failed for ${SENTINELS.OPENROUTER_API_KEY}`);
  }) as typeof fetch;
  const resultNet = await callModel({ OPENROUTER_API_KEY: SENTINELS.OPENROUTER_API_KEY }, { prompt: 'hi' }, {
    fetchImpl: fetchThrow,
    now: FIXED_NOW,
    sleep: async () => undefined,
    logError: (line) => logsNet.push(line),
  });
  if (resultNet.ok) fail('a thrown fetch must not report success');
  if (resultNet.text !== '') fail('a failed call must carry empty text');
  const netAttempt = resultNet.attempts.find((attempt) => attempt.provider === 'openrouter');
  if (netAttempt?.status !== 'FAILED' || netAttempt.logLine === null) fail('a thrown fetch must be a FAILED attempt with a log line');
  if (logsNet.length !== 1) fail(`a thrown fetch must log one loud line; got ${logsNet.length}`);
  if (logsNet.join('\n').includes(SENTINELS.OPENROUTER_API_KEY)) fail('a thrown fetch log leaked the key');
  for (const problem of modelCallViolations(resultNet, { env: { OPENROUTER_API_KEY: SENTINELS.OPENROUTER_API_KEY }, logs: logsNet })) {
    fail(problem);
  }
}

// ---------------------------------------------------------------------------
// 5. Swallowed error self-test: the call predicate fails on each bad shape
// ---------------------------------------------------------------------------
{
  const healthy = await callModel(
    { OPENROUTER_API_KEY: SENTINELS.OPENROUTER_API_KEY },
    { prompt: 'hi' },
    { fetchImpl: ((async () => chatOk('READY')) as typeof fetch), now: FIXED_NOW, sleep: async () => undefined, logError: () => undefined },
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
    readAtPt: FIXED_PT,
  };
  const swallowed: ModelCallResult = {
    ok: false,
    provider: null,
    model: null,
    text: '',
    attempts: [badAttempt],
    atUtc: '2026-12-24T09:30:00.000Z',
    atPt: FIXED_PT,
  };
  const swallowedProblems = modelCallViolations(swallowed, { env: {} });
  if (!swallowedProblems.some((problem) => problem.includes('error swallowed'))) {
    fail('modelCallViolations did not fail on an empty failure reason');
  }
  if (!swallowedProblems.some((problem) => problem.includes('without a loud log line'))) {
    fail('modelCallViolations did not fail when a failure has no loud log line');
  }
  if (!swallowedProblems.some((problem) => problem.includes('without a backoff'))) {
    fail('modelCallViolations did not fail when a 500 has no backoff');
  }
  const emptyOk: ModelCallResult = { ...healthy, text: '', attempts: healthy.attempts.map((a) => ({ ...a, detail: '' })) };
  if (!modelCallViolations(emptyOk, { env: {}, logs: [] }).some((problem) => problem.includes('empty text'))) {
    fail('modelCallViolations did not fail when ok is reported with empty text');
  }
  const retryLoop: ModelCallResult = {
    ...swallowed,
    attempts: [badAttempt, { ...badAttempt, statusLabel: 'HTTP 500', detail: 'again', logLine: 'x' }],
  };
  if (!modelCallViolations(retryLoop, { env: {}, logs: [] }).some((problem) => problem.includes('retry loop'))) {
    fail('modelCallViolations did not fail when a provider is called twice');
  }
}

// ---------------------------------------------------------------------------
// 6. Pollinations: keyless last, small text only, openai-fast, tools, 404 loud
// ---------------------------------------------------------------------------
{
  const calls: Call[] = [];
  const tools = [{ type: 'function', function: { name: 'noop', parameters: { type: 'object' } } }];
  const fetchImpl = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const call: Call = {
      url,
      method: init?.method ?? 'GET',
      headers: {},
      body: typeof init?.body === 'string' ? init.body : '',
    };
    calls.push(call);
    return chatOk('small answer');
  }) as typeof fetch;
  const logs: string[] = [];
  const result = await callModel({}, { prompt: 'say hi', task: 'small-text', tools }, {
    fetchImpl,
    now: FIXED_NOW,
    sleep: async () => undefined,
    logError: (line) => logs.push(line),
  });
  if (!result.ok || result.provider !== 'pollinations') fail('keyless Pollinations must answer last for a small text task');
  if (calls.length !== 1) fail(`small text with no keys made ${calls.length} request(s); expected 1`);
  if (calls[0]?.url !== POLLINATIONS_ENDPOINT) fail('Pollinations call did not use the Classic API endpoint');
  if (calls[0]?.body.includes('"model":"openai-fast"') !== true) fail('Pollinations call did not use openai-fast by default');
  if (calls[0]?.body.includes('"tools"') !== true) fail('Pollinations call must allow tools');
  if ((calls[0]?.headers.authorization ?? '') !== '') fail('Pollinations must send no Authorization header');
  const offBefore = result.attempts.slice(0, 4).map((attempt) => attempt.status);
  if (JSON.stringify(offBefore) !== JSON.stringify(['OFF', 'OFF', 'OFF', 'OFF'])) {
    fail('the four keyed providers before Pollinations must be OFF when no key is set');
  }
  if (result.attempts[4]?.status !== 'READY' || result.attempts[4]?.keyless !== true) {
    fail('the Pollinations attempt must be the last one and keyless');
  }
  for (const problem of modelCallViolations(result, { env: {}, logs })) fail(problem);

  for (const task of ['code-edit', 'money-decision'] as const) {
    let taskCalls = 0;
    const taskResult = await callModel({}, { prompt: 'edit code', task }, {
      fetchImpl: (async () => {
        taskCalls += 1;
        return chatOk('never');
      }) as typeof fetch,
      now: FIXED_NOW,
      sleep: async () => undefined,
      logError: () => undefined,
    });
    if (taskCalls !== 0) fail(`Pollinations was called for task ${task}; it must never be used for that`);
    if (taskResult.ok) fail(`task ${task} reported success with no keyed provider`);
    const skipped = taskResult.attempts.find((attempt) => attempt.provider === 'pollinations');
    if (skipped?.status !== 'SKIPPED') fail(`Pollinations attempt for task ${task} must be SKIPPED`);
    if (!(skipped?.detail ?? '').includes(task)) fail(`Pollinations skip detail must name task ${task}`);
    if (taskResult.text !== '') fail(`task ${task} failure must not carry text`);
  }

  // A Pollinations 404 for another model is logged loudly like any failure.
  const log404: string[] = [];
  const fetch404 = (async (_input: string | URL | Request, init?: RequestInit) => {
    const body = typeof init?.body === 'string' ? init.body : '';
    if (!body.includes('"model":"openai-large"')) fail('the 404 probe did not ask for openai-large');
    return new Response('Model openai-large not found', { status: 404 });
  }) as typeof fetch;
  const result404 = await callModel({}, { prompt: 'say hi', task: 'small-text', model: 'openai-large' }, {
    fetchImpl: fetch404,
    now: FIXED_NOW,
    sleep: async () => undefined,
    logError: (line) => log404.push(line),
  });
  if (result404.ok) fail('a Pollinations 404 must not report success');
  if (log404.length !== 1) fail(`a Pollinations 404 must log one loud line; got ${log404.length}`);
  const line404 = log404[0] ?? '';
  if (
    !line404.includes('provider=pollinations') ||
    !line404.includes('model=openai-large') ||
    !line404.includes('status=HTTP 404') ||
    !line404.includes(FIXED_PT)
  ) {
    fail('the Pollinations 404 log line must carry provider, model, HTTP 404 and PT time');
  }
  const poll404 = result404.attempts.find((attempt) => attempt.provider === 'pollinations');
  if (poll404?.status !== 'FAILED' || poll404.httpStatus !== 404) fail('the Pollinations 404 attempt must be FAILED with HTTP 404');
  for (const problem of modelCallViolations(result404, { env: {}, logs: log404 })) fail(problem);
}

// ---------------------------------------------------------------------------
// 7. Status probes: READY, OFF, FAILED and KEYLESS with PT times; no key print
// ---------------------------------------------------------------------------
{
  const healthyFetch = fakeFetch((call) => {
    for (const value of Object.values(SENTINELS)) {
      if (call.url.includes(value) && !call.url.includes('/accounts/')) fail('a sentinel key value was put in a request URL');
    }
    return chatOk('READY');
  });
  const rows = await collectModelStatuses(ALL_ENV, {
    fetchImpl: healthyFetch.fetchImpl,
    now: FIXED_NOW,
    sleep: async () => undefined,
    logError: () => undefined,
  });
  if (healthyFetch.calls.length !== 5) fail(`all keys set made ${healthyFetch.calls.length} probes, expected 5`);
  const statuses = rows.map((row) => row.status);
  if (JSON.stringify(statuses) !== JSON.stringify(['READY', 'READY', 'READY', 'READY', 'KEYLESS'])) {
    fail(`all-healthy statuses are ${JSON.stringify(statuses)}, expected 4 READY and KEYLESS`);
  }
  const keylessRow = rows.find((row) => row.id === 'pollinations');
  if (keylessRow?.liveReadAtPt !== POLLINATIONS_LIVE_READ_AT_PT) fail('KEYLESS row lost the recorded live read PT time');
  if (!(keylessRow?.detail ?? '').includes('small text')) fail('KEYLESS row does not name the small-text limit');
  for (const row of rows) {
    if (row.readAtPt !== FIXED_PT) fail(`row ${row.id} lost its PT read time`);
    if (!row.endpoint.startsWith('https://')) fail(`row ${row.id} endpoint is not https`);
  }
  const table = formatModelStatusTable(rows, { env: ALL_ENV, now: FIXED_NOW() });
  if (!table.includes('READY 4, OFF 0, FAILED 0, KEYLESS 1')) fail('all-healthy table summary is wrong');
  for (const value of Object.values(SENTINELS)) {
    if (table.includes(value)) fail('a sentinel key value is printed in the healthy status table');
    if (JSON.stringify(rows).includes(value)) fail('a sentinel key value is printed in the healthy status rows');
  }
  for (const problem of modelProviderViolations(rows, { env: ALL_ENV, output: table })) fail(problem);
  const summary = modelProviderSummary(rows);
  if (summary.total !== 5 || summary.ready !== 4 || summary.off !== 0 || summary.failed !== 0 || summary.keyless !== 1) {
    fail(`modelProviderSummary returned ${JSON.stringify(summary)}`);
  }

  // Echoing failure: 401 with every key echoed back must never print a value.
  const failingFetch = fakeFetch(
    () => new Response(`401 rejected ${Object.values(SENTINELS).join(' ')} Authorization: Bearer ${SENTINELS.GROQ_API_KEY}`, { status: 401 }),
  );
  const failLogs: string[] = [];
  const failedRows = await collectModelStatuses(ALL_ENV, {
    fetchImpl: failingFetch.fetchImpl,
    now: FIXED_NOW,
    sleep: async () => undefined,
    logError: (line) => failLogs.push(line),
  });
  for (const row of failedRows) {
    if (row.status !== 'FAILED') fail(`row ${row.id} is ${row.status} when every provider answers 401; expected FAILED`);
    if (row.logLine === null || !row.logLine.includes(`provider=${row.id}`)) fail(`row ${row.id} FAILED without a loud log line`);
  }
  const failedTable = formatModelStatusTable(failedRows, { env: ALL_ENV, now: FIXED_NOW() });
  for (const value of Object.values(SENTINELS)) {
    if (failedTable.includes(value)) fail('a sentinel key value is printed in the failed status table');
    if (JSON.stringify(failedRows).includes(value)) fail('a sentinel key value is printed in the failed status rows');
    if (failLogs.join('\n').includes(value)) fail('a sentinel key value is printed in a failure log line');
  }
  if (!failedTable.includes('FAILED 5')) fail('failed table summary does not report 5 FAILED');
  for (const problem of modelProviderViolations(failedRows, { env: ALL_ENV, output: failedTable })) fail(problem);

  const one = await probeModelProvider('groq', { GROQ_API_KEY: SENTINELS.GROQ_API_KEY }, {
    fetchImpl: ((async () => chatOk('READY')) as typeof fetch),
    now: FIXED_NOW,
  });
  if (one.status !== 'READY' || one.id !== 'groq') fail('probeModelProvider did not return READY for Groq with its key');
  const failLineAttempt: ModelAttempt = {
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
    readAtPt: FIXED_PT,
  };
  const formatted = formatModelFailureLine(failLineAttempt, {});
  if (!formatted.includes('provider=pollinations') || !formatted.includes('model=openai-fast') || !formatted.includes('status=HTTP 404') || !formatted.includes(FIXED_PT)) {
    fail('formatModelFailureLine lost provider, model, status or PT time');
  }
}

// ---------------------------------------------------------------------------
// 8. Static wiring checks
// ---------------------------------------------------------------------------
{
  const shared = read('src/model-fallback.ts');
  const sharedCode = shared.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/[^\n]*/g, '$1');
  if (/from\s+'(?:node:)?(?:fs|child_process|http|https|net)'/.test(sharedCode) || /\bprocess\.env\b/.test(sharedCode)) {
    fail('src/model-fallback.ts must be pure: no file/network module import and no ambient process.env');
  }
  if (/\b(?:readFileSync|existsSync|readFile)\s*\(/.test(sharedCode)) {
    fail('src/model-fallback.ts must not read files or key files');
  }
  const envNames = [
    ...new Set(shared.match(/(?<![A-Za-z0-9_-])[A-Z][A-Z0-9_]*_(?:API_KEY|TOKEN|ACCOUNT_ID|ID)\b/g) ?? []),
  ].sort();
  const expectedNames = [...MODEL_ENV_NAMES].sort();
  for (const name of expectedNames) {
    if (!envNames.includes(name)) fail(`src/model-fallback.ts does not name exact env ${name}`);
  }

  const pkgText = read('package.json');
  let pkgScripts: Record<string, string> = {};
  try {
    pkgScripts = (JSON.parse(pkgText) as { scripts?: Record<string, string> }).scripts ?? {};
  } catch {
    fail('package.json is not valid JSON');
  }
  if (pkgScripts['model:status'] === undefined) fail('package.json has no model:status script');
  if (pkgScripts['check:model-fallback'] === undefined) fail('package.json has no check:model-fallback script');
  if (!String(pkgScripts.verify ?? '').includes('npm run check:model-fallback')) {
    fail('package.json verify chain does not run npm run check:model-fallback');
  }

  const gemini = read('cloud-brain/src/gemini.ts');
  if (gemini !== '') {
    if (!gemini.includes("from '../../src/model-fallback.js'")) {
      fail('cloud-brain/src/gemini.ts must use the one model client src/model-fallback.ts');
    }
    if (!gemini.includes('callModel(')) fail('cloud-brain/src/gemini.ts must call the shared model client');
    if (!gemini.includes('code-edit')) fail('cloud-brain/src/gemini.ts must mark the fallback writer as a code edit');
    if (!/OPENROUTER_API_KEY[\s\S]{0,160}out\.push\('openrouter'\)[\s\S]{0,200}GEMINI_API_KEY[\s\S]{0,120}out\.push\('gemini'\)/.test(gemini)) {
      fail('cloud-brain/src/gemini.ts must keep OpenRouter before Gemini');
    }
    if (!gemini.includes('GROQ_API_KEY')) fail('cloud-brain/src/gemini.ts does not wire GROQ_API_KEY');
    if (!gemini.includes('CLOUDFLARE_ACCOUNT_ID')) fail('cloud-brain/src/gemini.ts does not wire CLOUDFLARE_ACCOUNT_ID');
  } else {
    fail('cloud-brain/src/gemini.ts is missing');
  }

  const envExample = read('.env.example');
  for (const name of MODEL_ENV_NAMES) {
    if (!new RegExp(name).test(envExample)) fail(`.env.example is missing the exact env name ${name}`);
  }
  const runbook = read('docs/RUNBOOK.md');
  for (const token of ['npm run model:status', 'npm run check:model-fallback', ...MODEL_ENV_NAMES.filter((name) => name !== 'CLOUDFLARE_ACCOUNT_ID'), 'Cloudflare account id name', 'POLLINATIONS', 'KEYLESS']) {
    if (!runbook.includes(token)) fail(`docs/RUNBOOK.md does not name ${token}`);
  }
  if (runbook.includes('CLOUDFLARE_ACCOUNT_ID')) fail('docs/RUNBOOK.md must point to docs/KEYS.md for the Cloudflare account id name, not repeat the literal');
  const keys = read('docs/KEYS.md');
  for (const name of MODEL_ENV_NAMES) {
    if (!keys.includes(name)) fail(`docs/KEYS.md does not name ${name}`);
  }
}

if (failures.length > 0) {
  console.error(`model fallback check FAILED: ${failures.length} problem(s)`);
  for (const problem of failures) console.error(`  - FAILED: ${problem}`);
  process.exit(1);
}

console.log(
  'model fallback check OK: 5 providers in fixed order OpenRouter -> Groq -> Gemini -> Cloudflare -> Pollinations KEYLESS, exact env names, OFF on missing key, one backoff then next on 429/5xx, loud failure logs with PT time, no retry loop, no key value printed, Cloud Brain wired',
);
