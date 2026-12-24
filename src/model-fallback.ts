/**
 * One model client for the free providers, over their OpenAI-compatible
 * endpoints, in one fixed fallback order:
 *
 *   1. OpenRouter   https://openrouter.ai/api/v1  (models ending :free or the
 *                   openrouter/free router), key OPENROUTER_API_KEY
 *   2. Groq         https://api.groq.com/openai/v1, key GROQ_API_KEY
 *   3. Gemini       https://generativelanguage.googleapis.com/v1beta/openai/,
 *                   key GEMINI_API_KEY
 *   4. Cloudflare   https://api.cloudflare.com/client/v4/accounts/<account id>/ai/v1,
 *                   keys CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID
 *   5. Pollinations Classic API https://text.pollinations.ai/openai, no key
 *                   (KEYLESS), only the anonymous model openai-fast (Nemotron
 *                   3.5 Lightning), tools allowed. A weak last resort for small
 *                   text tasks only; never for code edits or money decisions.
 *
 * Rules:
 *  - Keys are read only from the given env object, by exact variable name. No
 *    alias, no file read and no ambient process.env here.
 *  - A missing key marks that provider OFF with its env name. No request is
 *    made. Never printed: every detail, log line, row and table is scrubbed.
 *  - A 429 or 5xx backs off once and moves to the next provider. No provider is
 *    retried; every provider is called at most once per call.
 *  - Every provider failure is logged loudly with provider, model, status and
 *    PT time, and recorded as FAILED. A failure is never recorded as an empty
 *    success.
 *
 * Live reads recorded for Pollinations at 2026-12-23 14:17 PT (02:17 PM PST):
 * GET https://text.pollinations.ai/models returned the one anonymous model
 * openai-fast (Nemotron 3.5 Lightning); POST with model openai returned HTTP
 * 200 and the answer ok; POST with model openai-large returned HTTP 404.
 *
 * Pure: built-ins only (Intl, JSON, fetch). No Node module import.
 */
import { formatPtTime, isPtTime } from './api-routes.js';

export type ModelProviderId = 'openrouter' | 'groq' | 'gemini' | 'cloudflare' | 'pollinations';
export type ModelTask = 'small-text' | 'code-edit' | 'money-decision';
export type ModelProviderStatus = 'READY' | 'OFF' | 'FAILED' | 'KEYLESS';
export type ModelAttemptStatus = 'READY' | 'OFF' | 'FAILED' | 'SKIPPED';

/** The fixed fallback order. Do not reorder. */
export const MODEL_PROVIDER_ORDER: readonly ModelProviderId[] = [
  'openrouter',
  'groq',
  'gemini',
  'cloudflare',
  'pollinations',
];

/** The exact env names, in the order the five providers use them. */
export const MODEL_ENV_NAMES = [
  'OPENROUTER_API_KEY',
  'GROQ_API_KEY',
  'GEMINI_API_KEY',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_ACCOUNT_ID',
] as const;

export type ModelEnvName = (typeof MODEL_ENV_NAMES)[number];

export const OPENROUTER_BASE_URL = 'https://openrouter.ai/api/v1';
export const OPENROUTER_ENDPOINT = `${OPENROUTER_BASE_URL}/chat/completions`;
export const OPENROUTER_ROUTER_MODEL = 'openrouter/free';
export const OPENROUTER_DEFAULT_MODEL = OPENROUTER_ROUTER_MODEL;

export const GROQ_BASE_URL = 'https://api.groq.com/openai/v1';
export const GROQ_ENDPOINT = `${GROQ_BASE_URL}/chat/completions`;
export const GROQ_DEFAULT_MODEL = 'llama-3.3-70b-versatile';

export const GEMINI_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/openai/';
export const GEMINI_ENDPOINT = `${GEMINI_BASE_URL}chat/completions`;
export const GEMINI_DEFAULT_MODEL = 'gemini-2.0-flash';

export const CLOUDFLARE_AI_BASE_URL = 'https://api.cloudflare.com/client/v4/accounts';
export const CLOUDFLARE_ENDPOINT_TEMPLATE =
  'https://api.cloudflare.com/client/v4/accounts/<account id>/ai/v1/chat/completions';
export const CLOUDFLARE_DEFAULT_MODEL = '@cf/meta/llama-3.1-8b-instruct';

export const POLLINATIONS_ENDPOINT = 'https://text.pollinations.ai/openai';
export const POLLINATIONS_MODEL = 'openai-fast';
export const POLLINATIONS_MODEL_LABEL = 'Nemotron 3.5 Lightning';
export const POLLINATIONS_LIVE_READ_AT_PT = '2026-12-23 02:17 PM PST';
export const POLLINATIONS_LIVE_READ_NOTE =
  'GET https://text.pollinations.ai/models returned the one anonymous model openai-fast (Nemotron 3.5 Lightning); POST model openai returned HTTP 200 and the answer ok; POST model openai-large returned HTTP 404';
export const KEYLESS_POLLINATIONS_NOTE =
  'KEYLESS weak last resort only for small text tasks, never for code edits or money decisions';

export const MODEL_BACKOFF_MS = 250;
export const MODEL_MAX_BACKOFF_MS = 2_000;
export const MODEL_PROBE_PROMPT = 'Reply with the single word READY.';

export interface ModelProviderDefinition {
  readonly id: ModelProviderId;
  readonly label: string;
  readonly keyEnvNames: readonly ModelEnvName[];
  readonly keyless: boolean;
  readonly defaultModel: string;
  /** The OpenAI-compatible base or endpoint shown in status output. Never holds an env value. */
  readonly endpoint: string;
}

export const MODEL_PROVIDERS: readonly ModelProviderDefinition[] = [
  {
    id: 'openrouter',
    label: 'OpenRouter',
    keyEnvNames: ['OPENROUTER_API_KEY'],
    keyless: false,
    defaultModel: OPENROUTER_DEFAULT_MODEL,
    endpoint: OPENROUTER_BASE_URL,
  },
  {
    id: 'groq',
    label: 'Groq',
    keyEnvNames: ['GROQ_API_KEY'],
    keyless: false,
    defaultModel: GROQ_DEFAULT_MODEL,
    endpoint: GROQ_BASE_URL,
  },
  {
    id: 'gemini',
    label: 'Google Gemini',
    keyEnvNames: ['GEMINI_API_KEY'],
    keyless: false,
    defaultModel: GEMINI_DEFAULT_MODEL,
    endpoint: GEMINI_BASE_URL,
  },
  {
    id: 'cloudflare',
    label: 'Cloudflare Workers AI',
    keyEnvNames: ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'],
    keyless: false,
    defaultModel: CLOUDFLARE_DEFAULT_MODEL,
    endpoint: 'https://api.cloudflare.com/client/v4/accounts/<account id>/ai/v1',
  },
  {
    id: 'pollinations',
    label: 'Pollinations Classic API',
    keyEnvNames: [],
    keyless: true,
    defaultModel: POLLINATIONS_MODEL,
    endpoint: POLLINATIONS_ENDPOINT,
  },
];

export interface ModelMessage {
  readonly role: 'system' | 'user' | 'assistant';
  readonly content: string;
}

export interface ModelRequest {
  /** The user prompt. */
  readonly prompt: string;
  /** Optional system message placed before the user prompt. */
  readonly system?: string;
  /** Defaults to code-edit, so the keyless provider is never used by accident. */
  readonly task?: ModelTask;
  /** Optional model override. OpenRouter accepts only :free or openrouter/free. */
  readonly model?: string;
  readonly maxTokens?: number;
  readonly temperature?: number;
  /** Tools are allowed, including on the keyless Pollinations provider. */
  readonly tools?: readonly Record<string, unknown>[];
}

export interface ModelCallDeps {
  fetchImpl?: typeof fetch;
  now?: () => Date;
  sleep?: (ms: number) => Promise<void>;
  logError?: (line: string) => void;
  timeoutMs?: number;
  backoffMs?: number;
  maxBackoffMs?: number;
}

export interface ModelAttempt {
  readonly provider: ModelProviderId;
  readonly label: string;
  readonly keyless: boolean;
  readonly model: string;
  readonly status: ModelAttemptStatus;
  /** Short status word for the loud log line, e.g. HTTP 429 or model refused. */
  readonly statusLabel: string;
  readonly httpStatus: number | null;
  /** Backoff waited before the next provider, for a 429 or 5xx; otherwise null. */
  readonly backoffMs: number | null;
  /** Scrubbed reason. Never carries a key value or an unmasked auth header. */
  readonly detail: string;
  /** The loud log line for a FAILED attempt; null for any other status. */
  readonly logLine: string | null;
  readonly readAtUtc: string;
  readonly readAtPt: string;
}

export interface ModelCallResult {
  readonly ok: boolean;
  readonly provider: ModelProviderId | null;
  readonly model: string | null;
  /** Reply text on success; empty string only when ok is false. */
  readonly text: string;
  readonly attempts: readonly ModelAttempt[];
  readonly atUtc: string;
  readonly atPt: string;
}

export interface ModelProviderRow {
  readonly id: ModelProviderId;
  readonly label: string;
  readonly keyless: boolean;
  readonly envNames: readonly ModelEnvName[];
  readonly model: string;
  readonly endpoint: string;
  readonly status: ModelProviderStatus;
  readonly statusLabel?: string;
  readonly httpStatus: number | null;
  readonly detail: string;
  readonly logLine: string | null;
  readonly readAtUtc: string;
  readonly readAtPt: string;
  readonly readSource: string;
  readonly liveReadAtPt?: string;
}

export interface ModelProviderSummary {
  total: number;
  ready: number;
  off: number;
  failed: number;
  keyless: number;
}

function recordOf(value: unknown): Record<string, unknown> | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Read one env value by exact name. Blank or non-string is undefined. */
export function readModelEnv(env: object | null | undefined, name: ModelEnvName): string | undefined {
  if (env === null || env === undefined) return undefined;
  const record = env as Record<string, unknown>;
  const value = record[name];
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed === '' ? undefined : trimmed;
}

/**
 * Mask every model env value plus the common auth and keyed-URL shapes. This is
 * the only scrub for details, log lines, rows and the status table.
 */
export function scrubModelValues(text: string, env: object | null | undefined): string {
  let out = String(text);
  const values = MODEL_ENV_NAMES.map((name) => readModelEnv(env, name)).filter(
    (value): value is string => value !== undefined,
  );
  const unique = [...new Set(values)].sort((a, b) => b.length - a.length);
  for (const value of unique) out = out.split(value).join('***');
  out = out.replace(/([?&](?:api_key|apikey|key|token|access_token|secret)=)[^&\s"'<>|]+/gi, '$1***');
  out = out.replace(/((?:Authorization|x-api-key|X-CMC_PRO_API_KEY|x-goog-api-key)\s*[:=]\s*(?:Bearer\s+|Apikey\s+)?)[^\s"',;|]+/gi, '$1***');
  out = out.replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{4,}/g, 'Bearer ***');
  return out;
}

/** The model a provider uses: the requested model or its default. */
export function modelForProvider(id: ModelProviderId, requested?: string): string {
  const def = MODEL_PROVIDERS.find((entry) => entry.id === id);
  if (def === undefined) throw new Error(`unknown model provider: ${String(id)}`);
  const trimmed = requested?.trim();
  return trimmed === undefined || trimmed === '' ? def.defaultModel : trimmed;
}

/** OpenRouter allows only models ending :free plus the openrouter/free router. */
export function openRouterModelAllowed(model: string): boolean {
  return model === OPENROUTER_ROUTER_MODEL || model.endsWith(':free');
}

/** The env names a provider needs but the env object does not set. */
export function missingModelEnvNames(
  id: ModelProviderId,
  env: object | null | undefined,
): ModelEnvName[] {
  const def = MODEL_PROVIDERS.find((entry) => entry.id === id);
  if (def === undefined) throw new Error(`unknown model provider: ${String(id)}`);
  return def.keyEnvNames.filter((name) => readModelEnv(env, name) === undefined);
}

/** The request URL for one provider. The Cloudflare account id is in the path. */
export function modelEndpointFor(id: ModelProviderId, env: object | null | undefined): string {
  if (id === 'openrouter') return OPENROUTER_ENDPOINT;
  if (id === 'groq') return GROQ_ENDPOINT;
  if (id === 'gemini') return GEMINI_ENDPOINT;
  if (id === 'pollinations') return POLLINATIONS_ENDPOINT;
  const accountId = readModelEnv(env, 'CLOUDFLARE_ACCOUNT_ID') ?? '';
  return `${CLOUDFLARE_AI_BASE_URL}/${encodeURIComponent(accountId)}/ai/v1/chat/completions`;
}

/** `choices[0].message.content` from an OpenAI-compatible reply body. */
export function parseModelReply(body: unknown): string | undefined {
  const choices = recordOf(body)?.choices;
  if (!Array.isArray(choices) || choices.length === 0) return undefined;
  const first = recordOf(choices[0]);
  const content = recordOf(first?.message)?.content;
  return typeof content === 'string' && content.trim() !== '' ? content.trim() : undefined;
}

function defaultSleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function backoffFor(response: Response, base: number, max: number): number {
  const raw = response.headers.get('retry-after');
  if (raw !== null && /^\d+(?:\.\d+)?$/.test(raw.trim())) {
    const ms = Math.round(Number(raw.trim()) * 1000);
    if (Number.isFinite(ms) && ms > 0) return Math.max(1, Math.min(ms, max));
  }
  return Math.max(1, Math.min(base, max));
}

function attemptAt(
  def: ModelProviderDefinition,
  model: string,
  now: () => Date,
  fields: {
    status: ModelAttemptStatus;
    statusLabel: string;
    httpStatus?: number | null;
    backoffMs?: number | null;
    detail: string;
    logLine?: string | null;
  },
): ModelAttempt {
  const at = now();
  return {
    provider: def.id,
    label: def.label,
    keyless: def.keyless,
    model,
    status: fields.status,
    statusLabel: fields.statusLabel,
    httpStatus: fields.httpStatus ?? null,
    backoffMs: fields.backoffMs ?? null,
    detail: fields.detail,
    logLine: fields.logLine ?? null,
    readAtUtc: at.toISOString(),
    readAtPt: formatPtTime(at),
  };
}

/** The one loud failure line: provider, model, status and PT time. */
export function formatModelFailureLine(attempt: ModelAttempt, env: object | null | undefined): string {
  return scrubModelValues(
    `MODEL PROVIDER FAILED: provider=${attempt.provider} model=${attempt.model} status=${attempt.statusLabel} at ${attempt.readAtPt} PT: ${attempt.detail}`,
    env,
  );
}

function missingWords(missing: readonly ModelEnvName[]): string {
  return `${missing.join(' and ')} ${missing.length > 1 ? 'are' : 'is'} not set (key missing); no request made`;
}

function offAttempt(
  def: ModelProviderDefinition,
  model: string,
  missing: readonly ModelEnvName[],
  now: () => Date,
): ModelAttempt {
  return attemptAt(def, model, now, {
    status: 'OFF',
    statusLabel: 'key missing',
    detail: missingWords(missing),
  });
}

function skippedKeylessAttempt(
  def: ModelProviderDefinition,
  model: string,
  task: ModelTask,
  now: () => Date,
): ModelAttempt {
  return attemptAt(def, model, now, {
    status: 'SKIPPED',
    statusLabel: 'skipped',
    detail: `${KEYLESS_POLLINATIONS_NOTE}; skipped for task ${task}`,
  });
}

function failAttempt(
  def: ModelProviderDefinition,
  model: string,
  env: object | null | undefined,
  now: () => Date,
  logError: (line: string) => void,
  fields: {
    statusLabel: string;
    httpStatus?: number | null;
    backoffMs?: number | null;
    detail: string;
  },
): ModelAttempt {
  const draft = attemptAt(def, model, now, {
    status: 'FAILED',
    statusLabel: fields.statusLabel,
    httpStatus: fields.httpStatus ?? null,
    backoffMs: fields.backoffMs ?? null,
    detail: scrubModelValues(fields.detail, env),
  });
  const logLine = formatModelFailureLine(draft, env);
  logError(logLine);
  return { ...draft, logLine };
}

interface ProviderCallOutcome {
  readonly attempt: ModelAttempt;
  readonly text?: string;
}

interface ProviderKeys {
  readonly ok: boolean;
  readonly token?: string;
  readonly accountId?: string;
}

function keysFor(def: ModelProviderDefinition, env: object | null | undefined): ProviderKeys {
  if (def.keyless) return { ok: true };
  if (def.id === 'cloudflare') {
    const token = readModelEnv(env, 'CLOUDFLARE_API_TOKEN');
    const accountId = readModelEnv(env, 'CLOUDFLARE_ACCOUNT_ID');
    if (token === undefined || accountId === undefined) return { ok: false };
    return { ok: true, token, accountId };
  }
  const name = def.keyEnvNames[0];
  const token = name === undefined ? undefined : readModelEnv(env, name);
  return token === undefined ? { ok: false } : { ok: true, token };
}

function buildMessages(request: ModelRequest): ModelMessage[] {
  const messages: ModelMessage[] = [];
  if (request.system !== undefined && request.system.trim() !== '') {
    messages.push({ role: 'system', content: request.system });
  }
  messages.push({ role: 'user', content: request.prompt });
  return messages;
}

function buildBody(model: string, request: ModelRequest): string {
  const body: Record<string, unknown> = {
    model,
    messages: buildMessages(request),
  };
  if (request.maxTokens !== undefined) body.max_tokens = request.maxTokens;
  if (request.temperature !== undefined) body.temperature = request.temperature;
  if (request.tools !== undefined && request.tools.length > 0) body.tools = request.tools;
  return JSON.stringify(body);
}

async function callProvider(
  def: ModelProviderDefinition,
  model: string,
  keys: ProviderKeys,
  request: ModelRequest,
  env: object | null | undefined,
  deps: ModelCallDeps,
): Promise<ProviderCallOutcome> {
  const now = deps.now ?? (() => new Date());
  const doFetch = deps.fetchImpl ?? fetch;
  const timeoutMs = Math.max(100, deps.timeoutMs ?? 15_000);
  const baseBackoff = Math.max(1, deps.backoffMs ?? MODEL_BACKOFF_MS);
  const maxBackoff = Math.max(baseBackoff, deps.maxBackoffMs ?? MODEL_MAX_BACKOFF_MS);
  const logError = deps.logError ?? ((line: string) => console.error(line));
  const sleep = deps.sleep ?? defaultSleep;
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
  if (keys.token !== undefined) headers.Authorization = `Bearer ${keys.token}`;
  const url = modelEndpointFor(def.id, env);
  let response: Response;
  try {
    response = await doFetch(url, {
      method: 'POST',
      headers,
      body: buildBody(model, request),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    // strict: a thrown fetch is a named FAILED attempt with the reason and a loud log line
    const timedOut =
      error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    const said = scrubModelValues(error instanceof Error ? error.message : String(error), env)
      .split('\n')[0]
      ?.slice(0, 200);
    const attempt = failAttempt(def, model, env, now, logError, {
      statusLabel: timedOut ? 'no answer (timeout)' : 'network error',
      detail: timedOut
        ? `no answer within ${timeoutMs} ms`
        : `request failed: ${said === undefined || said === '' ? 'unknown error' : said}`,
    });
    return { attempt };
  }
  let text: string;
  try {
    text = await response.text();
  } catch {
    // strict: an unreadable body is a named FAILED attempt, never an empty success
    const attempt = failAttempt(def, model, env, now, logError, {
      statusLabel: `HTTP ${response.status} (body unreadable)`,
      httpStatus: response.status,
      detail: `HTTP ${response.status}; the body could not be read`,
    });
    return { attempt };
  }
  const clean = scrubModelValues(text, env).split('\n')[0]?.slice(0, 200) ?? '';
  if (!response.ok) {
    const retryable = response.status === 429 || response.status >= 500;
    const backoffMs = retryable ? backoffFor(response, baseBackoff, maxBackoff) : null;
    const attempt = failAttempt(def, model, env, now, logError, {
      statusLabel: `HTTP ${response.status}`,
      httpStatus: response.status,
      backoffMs,
      detail: `HTTP ${response.status}${clean === '' ? '' : `: ${clean}`}`,
    });
    if (backoffMs !== null) await sleep(backoffMs);
    return { attempt };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    // strict: an unparseable body is a named FAILED attempt, never an empty success
    const attempt = failAttempt(def, model, env, now, logError, {
      statusLabel: `HTTP ${response.status} (not JSON)`,
      httpStatus: response.status,
      detail: `HTTP ${response.status}; the body was not JSON: ${clean.slice(0, 120)}`,
    });
    return { attempt };
  }
  const reply = parseModelReply(parsed);
  if (reply === undefined) {
    const attempt = failAttempt(def, model, env, now, logError, {
      statusLabel: `HTTP ${response.status} (empty reply)`,
      httpStatus: response.status,
      detail: `HTTP ${response.status}; the body carries no model reply (never recorded as empty)`,
    });
    return { attempt };
  }
  const attempt = attemptAt(def, model, now, {
    status: 'READY',
    statusLabel: `HTTP ${response.status}`,
    httpStatus: response.status,
    detail: `model ${scrubModelValues(model, env)} replied: ${scrubModelValues(reply, env).slice(0, 60)}`,
  });
  return { attempt, text: reply };
}

/**
 * Call the first provider that answers, in the fixed order. Missing keys are
 * OFF with the env name; 429/5xx backs off once and moves on; every provider is
 * called at most once; every failure is logged and recorded. Pollinations runs
 * only when task is small-text.
 */
export async function callModel(
  env: object | null | undefined,
  request: ModelRequest,
  deps: ModelCallDeps = {},
): Promise<ModelCallResult> {
  const now = deps.now ?? (() => new Date());
  const logError = deps.logError ?? ((line: string) => console.error(line));
  const task: ModelTask = request.task ?? 'code-edit';
  const attempts: ModelAttempt[] = [];
  for (const def of MODEL_PROVIDERS) {
    const model = modelForProvider(def.id, request.model);
    if (def.id === 'pollinations' && task !== 'small-text') {
      attempts.push(skippedKeylessAttempt(def, model, task, now));
      continue;
    }
    const keys = keysFor(def, env);
    if (!keys.ok) {
      attempts.push(offAttempt(def, model, missingModelEnvNames(def.id, env), now));
      continue;
    }
    if (def.id === 'openrouter' && !openRouterModelAllowed(model)) {
      attempts.push(
        failAttempt(def, model, env, now, logError, {
          statusLabel: 'model refused',
          detail: `OpenRouter allows only models ending :free or the ${OPENROUTER_ROUTER_MODEL} router; ${model} is refused`,
        }),
      );
      continue;
    }
    const outcome = await callProvider(def, model, keys, request, env, deps);
    attempts.push(outcome.attempt);
    if (outcome.attempt.status === 'READY' && outcome.text !== undefined) {
      const at = now();
      return {
        ok: true,
        provider: def.id,
        model,
        text: outcome.text,
        attempts,
        atUtc: at.toISOString(),
        atPt: formatPtTime(at),
      };
    }
  }
  const at = now();
  return {
    ok: false,
    provider: null,
    model: null,
    text: '',
    attempts,
    atUtc: at.toISOString(),
    atPt: formatPtTime(at),
  };
}

function rowAt(
  def: ModelProviderDefinition,
  fields: Omit<ModelProviderRow, 'id' | 'label' | 'keyless' | 'envNames' | 'endpoint'>,
): ModelProviderRow {
  return {
    id: def.id,
    label: def.label,
    keyless: def.keyless,
    envNames: def.keyEnvNames,
    endpoint: def.endpoint,
    ...fields,
  };
}

/** Probe one provider and return its READY, OFF, FAILED or KEYLESS row. */
export async function probeModelProvider(
  id: ModelProviderId,
  env: object | null | undefined,
  deps: ModelCallDeps = {},
): Promise<ModelProviderRow> {
  const def = MODEL_PROVIDERS.find((entry) => entry.id === id);
  if (def === undefined) throw new Error(`unknown model provider: ${String(id)}`);
  const now = deps.now ?? (() => new Date());
  const logError = deps.logError ?? ((line: string) => console.error(line));
  const model = def.defaultModel;
  const keys = keysFor(def, env);
  if (!keys.ok) {
    const missing = missingModelEnvNames(def.id, env);
    const at = now();
    return rowAt(def, {
      model,
      status: 'OFF',
      statusLabel: 'key missing',
      httpStatus: null,
      detail: missingWords(missing),
      logLine: null,
      readAtUtc: at.toISOString(),
      readAtPt: formatPtTime(at),
      readSource: 'key presence check',
    });
  }
  const request: ModelRequest = {
    prompt: MODEL_PROBE_PROMPT,
    task: def.keyless ? 'small-text' : 'code-edit',
    model,
    maxTokens: 8,
  };
  const outcome = await callProvider(def, model, keys, request, env, { ...deps, logError });
  const at = now();
  if (outcome.attempt.status === 'READY') {
    if (def.keyless) {
      return rowAt(def, {
        model,
        status: 'KEYLESS',
        statusLabel: 'HTTP 200',
        httpStatus: outcome.attempt.httpStatus,
        detail: `${KEYLESS_POLLINATIONS_NOTE}; ${outcome.attempt.detail}`,
        logLine: null,
        readAtUtc: at.toISOString(),
        readAtPt: formatPtTime(at),
        readSource: 'live probe',
        liveReadAtPt: POLLINATIONS_LIVE_READ_AT_PT,
      });
    }
    return rowAt(def, {
      model,
      status: 'READY',
      statusLabel: outcome.attempt.statusLabel,
      httpStatus: outcome.attempt.httpStatus,
      detail: outcome.attempt.detail,
      logLine: null,
      readAtUtc: at.toISOString(),
      readAtPt: formatPtTime(at),
      readSource: 'live probe',
    });
  }
  return rowAt(def, {
    model,
    status: 'FAILED',
    statusLabel: outcome.attempt.statusLabel,
    httpStatus: outcome.attempt.httpStatus,
    detail: outcome.attempt.detail,
    logLine: outcome.attempt.logLine,
    readAtUtc: outcome.attempt.readAtUtc,
    readAtPt: outcome.attempt.readAtPt,
    readSource: 'live probe',
  });
}

/** Every provider in fixed order, each with READY, OFF, FAILED or KEYLESS and a PT read time. */
export async function collectModelStatuses(
  env: object | null | undefined,
  deps: ModelCallDeps = {},
): Promise<ModelProviderRow[]> {
  const rows: ModelProviderRow[] = [];
  for (const id of MODEL_PROVIDER_ORDER) rows.push(await probeModelProvider(id, env, deps));
  return rows;
}

export function modelProviderSummary(rows: readonly ModelProviderRow[]): ModelProviderSummary {
  return {
    total: rows.length,
    ready: rows.filter((row) => row.status === 'READY').length,
    off: rows.filter((row) => row.status === 'OFF').length,
    failed: rows.filter((row) => row.status === 'FAILED').length,
    keyless: rows.filter((row) => row.status === 'KEYLESS').length,
  };
}

function tableCell(value: unknown, env: object | null | undefined): string {
  return scrubModelValues(String(value ?? ''), env)
    .replace(/\|/g, '\\|')
    .replace(/\s+/g, ' ')
    .trim();
}

/** The printable status table. The whole text is scrubbed with env. */
export function formatModelStatusTable(
  rows: readonly ModelProviderRow[],
  options: { env?: object | null; now?: Date } = {},
): string {
  const env = options.env;
  const summary = modelProviderSummary(rows);
  const stamp = options.now ?? new Date();
  const lines = [
    `Model providers at ${formatPtTime(stamp)} — READY ${summary.ready}, OFF ${summary.off}, FAILED ${summary.failed}, KEYLESS ${summary.keyless}`,
    '| Provider | Env names | Status | Last read (PT) | Model | Endpoint | Detail |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map((row) => {
      const envText = row.keyless ? 'none (KEYLESS)' : row.envNames.join(', ');
      const cells = [row.label, envText, row.status, row.readAtPt, row.model, row.endpoint, row.detail].map(
        (cell) => tableCell(cell, env),
      );
      return `| ${cells.join(' | ')} |`;
    }),
    `KEYLESS = no key at all. Pollinations Classic API is a weak last resort for small text tasks only; never for code edits or money decisions. Live read ${POLLINATIONS_LIVE_READ_AT_PT}.`,
    'No key value was printed.',
  ];
  return scrubModelValues(lines.join('\n'), env);
}

function rowKeyValuesLeaked(
  rows: readonly ModelProviderRow[],
  env: object | null | undefined,
  output: string,
): string[] {
  const problems: string[] = [];
  const serialized = JSON.stringify(rows);
  for (const name of MODEL_ENV_NAMES) {
    const value = readModelEnv(env, name);
    if (value === undefined) continue;
    if (serialized.includes(value)) problems.push(`key value for ${name} is printed in the model provider rows`);
    if (output !== '' && output.includes(value)) {
      problems.push(`key value for ${name} is printed in the model provider table`);
    }
  }
  if (/([?&](?:api_key|apikey|key|token|secret)=)(?!\*\*\*)[^&\s|"'<>]+/i.test(output)) {
    problems.push('the model provider table carries an unmasked keyed URL parameter');
  }
  if (/(Authorization\s*:\s*(?:Bearer|Apikey)\s+)(?!\*\*\*)[^\s|"',;]+/i.test(output)) {
    problems.push('the model provider table carries an unmasked Authorization header');
  }
  return problems;
}

/**
 * The status predicate. It fails when a provider is missing or reordered, when a
 * keyless provider is not marked KEYLESS/openai-fast, when a missing key is
 * reported READY, when a key that is set is reported OFF, when a FAILED row has
 * no reason or no loud log line, or when a key value is printed.
 */
export function modelProviderViolations(
  rows: readonly ModelProviderRow[],
  options: { env?: object | null; output?: string } = {},
): string[] {
  const problems: string[] = [];
  const env = options.env;
  const output = options.output ?? '';
  const byId = new Map<string, ModelProviderRow>();
  for (const row of rows) {
    if (byId.has(row.id)) problems.push(`model provider row ${row.id} appears more than once`);
    byId.set(row.id, row);
    if (!MODEL_PROVIDER_ORDER.includes(row.id)) {
      problems.push(`unknown model provider row ${String(row.id)} is in the table`);
    }
  }
  const seenOrder = rows.map((row) => row.id);
  if (JSON.stringify(seenOrder) !== JSON.stringify([...MODEL_PROVIDER_ORDER])) {
    problems.push(
      `model provider order is ${JSON.stringify(seenOrder)}, expected ${JSON.stringify([...MODEL_PROVIDER_ORDER])}`,
    );
  }
  for (const def of MODEL_PROVIDERS) {
    const row = byId.get(def.id);
    if (row === undefined) {
      problems.push(`model provider ${def.label} (${def.id}) is missing from the status table`);
      continue;
    }
    const allowedStatuses: readonly string[] = def.keyless
      ? ['KEYLESS', 'FAILED']
      : ['READY', 'OFF', 'FAILED'];
    if (!allowedStatuses.includes(row.status)) {
      problems.push(
        `model provider ${def.label} (${def.id}) has status ${String(row.status)}; expected ${allowedStatuses.join(', ')}`,
      );
    }
    if (!isPtTime(row.readAtPt)) {
      problems.push(`model provider ${def.label} (${def.id}) has no valid PT read time (${JSON.stringify(row.readAtPt)})`);
    }
    if (row.envNames.length !== def.keyEnvNames.length || row.envNames.some((name, i) => name !== def.keyEnvNames[i])) {
      problems.push(`model provider ${def.label} (${def.id}) env names drifted from ${JSON.stringify(def.keyEnvNames)}`);
    }
    if (row.model !== def.defaultModel) {
      problems.push(`model provider ${def.label} (${def.id}) model is ${row.model}, expected ${def.defaultModel}`);
    }
    if (row.keyless) {
      if (row.status === 'KEYLESS') {
        if (row.model !== POLLINATIONS_MODEL) {
          problems.push(`KEYLESS provider ${def.label} must use ${POLLINATIONS_MODEL}, got ${row.model}`);
        }
        if (row.httpStatus === null || row.httpStatus < 200 || row.httpStatus >= 300) {
          problems.push(`KEYLESS provider ${def.label} is KEYLESS without a 2xx HTTP status`);
        }
        if (!row.detail.includes('small text')) {
          problems.push(`KEYLESS provider ${def.label} does not say it is for small text tasks only`);
        }
      }
      if (row.status === 'FAILED' && (row.logLine === null || row.logLine.trim() === '')) {
        problems.push(`keyless provider ${def.label} is FAILED without a loud log line`);
      }
      continue;
    }
    const missing = missingModelEnvNames(def.id, env);
    const keyPresent = missing.length === 0;
    if (!keyPresent && row.status !== 'OFF') {
      problems.push(
        `model provider ${def.label} (${def.id}) is reported ${row.status} when its key is missing (${missing.join(', ')}); a missing key must be OFF`,
      );
    }
    if (keyPresent && row.status === 'OFF') {
      problems.push(`model provider ${def.label} (${def.id}) is reported OFF when its key is set`);
    }
    if (row.status === 'OFF') {
      if (row.httpStatus !== null) problems.push(`model provider ${def.label} (${def.id}) is OFF after an HTTP request`);
      if (!row.detail.includes('not set') || !row.detail.includes('key missing')) {
        problems.push(`model provider ${def.label} (${def.id}) is OFF without naming the missing key`);
      }
      for (const name of missing) {
        if (!row.detail.includes(name)) {
          problems.push(`model provider ${def.label} (${def.id}) is OFF without naming ${name}`);
        }
      }
    }
    if (row.status === 'READY') {
      if (row.detail.trim() === '') problems.push(`model provider ${def.label} (${def.id}) is READY with no detail`);
      if (row.httpStatus === null || row.httpStatus < 200 || row.httpStatus >= 300) {
        problems.push(`model provider ${def.label} (${def.id}) is READY without a 2xx HTTP status`);
      }
    }
    if (row.status === 'FAILED') {
      if (row.detail.trim() === '') problems.push(`model provider ${def.label} (${def.id}) is FAILED with no reason`);
      const logLine = row.logLine ?? '';
      if (
        !logLine.includes(`provider=${def.id}`) ||
        !logLine.includes(`model=${row.model}`) ||
        !logLine.includes('status=') ||
        !logLine.includes(' PT:')
      ) {
        problems.push(
          `model provider ${def.label} (${def.id}) is FAILED without a loud log line carrying provider, model, status and PT time`,
        );
      }
    }
  }
  for (const problem of rowKeyValuesLeaked(rows, env, output)) problems.push(problem);
  for (const row of rows) {
    if (row.logLine !== null && row.logLine !== '') {
      for (const name of MODEL_ENV_NAMES) {
        const value = readModelEnv(env, name);
        if (value !== undefined && row.logLine.includes(value)) {
          problems.push(`key value for ${name} is printed in a model provider log line`);
        }
      }
    }
  }
  return problems;
}

/**
 * The call predicate. It fails when a success carries no text, when a failure
 * has no FAILED attempt, when a FAILED attempt has no reason or no loud log
 * line, when a 429/5xx did not back off, when a provider repeats (retry loop),
 * or when a key value is printed in the result or the logs.
 */
export function modelCallViolations(
  result: ModelCallResult,
  options: { env?: object | null; logs?: readonly string[]; output?: string } = {},
): string[] {
  const problems: string[] = [];
  const env = options.env;
  const logs = options.logs ?? [];
  const output = options.output ?? '';
  const seen = new Set<string>();
  let lastIndex = -1;
  for (const attempt of result.attempts) {
    const index = MODEL_PROVIDER_ORDER.indexOf(attempt.provider);
    if (index < 0) {
      problems.push(`unknown model provider ${String(attempt.provider)} in the call attempts`);
      continue;
    }
    if (seen.has(attempt.provider)) {
      problems.push(`model provider ${attempt.provider} appears more than once; a retry loop is refused`);
    }
    seen.add(attempt.provider);
    if (index <= lastIndex) {
      problems.push(`model provider ${attempt.provider} is out of the fixed fallback order`);
    }
    lastIndex = Math.max(lastIndex, index);
    if (!isPtTime(attempt.readAtPt)) {
      problems.push(`model attempt ${attempt.provider} has no valid PT read time (${JSON.stringify(attempt.readAtPt)})`);
    }
    if (attempt.status === 'FAILED') {
      if (attempt.detail.trim() === '') {
        problems.push(`model provider ${attempt.provider} failed with an empty reason (error swallowed)`);
      }
      const logLine = attempt.logLine ?? '';
      const hasLog =
        logLine !== '' &&
        logLine.includes(`provider=${attempt.provider}`) &&
        logLine.includes(`model=${attempt.model}`) &&
        logLine.includes(`status=${attempt.statusLabel}`) &&
        logLine.includes(attempt.readAtPt) &&
        logs.includes(logLine);
      if (!hasLog) {
        problems.push(
          `model provider ${attempt.provider} failed without a loud log line carrying provider, model, status and PT time`,
        );
      }
      if (attempt.httpStatus === 429 || (attempt.httpStatus !== null && attempt.httpStatus >= 500)) {
        if (attempt.backoffMs === null || attempt.backoffMs <= 0) {
          problems.push(`model provider ${attempt.provider} HTTP ${attempt.httpStatus} failed without a backoff`);
        }
      }
    }
    if (attempt.status === 'READY' && attempt.httpStatus !== null) {
      if (attempt.httpStatus < 200 || attempt.httpStatus >= 300) {
        problems.push(`model provider ${attempt.provider} is READY with HTTP ${attempt.httpStatus}`);
      }
    }
  }
  if (result.ok) {
    if (result.provider === null || result.model === null) {
      problems.push('model call reports ok without a provider and model');
    } else {
      if (result.text.trim() === '') problems.push('model call reports ok with empty text (never recorded as empty)');
      const good = result.attempts.find(
        (attempt) =>
          attempt.provider === result.provider && attempt.status === 'READY' && attempt.model === result.model,
      );
      if (good === undefined) problems.push('model call reports ok without a matching READY attempt');
    }
  } else {
    if (result.text !== '') problems.push('model call reports failed but carries text');
    const ready = result.attempts.some((attempt) => attempt.status === 'READY');
    if (ready) problems.push('model call reports failed after a READY attempt');
  }
  const serialized = JSON.stringify(result);
  const joinedLogs = logs.join('\n');
  for (const name of MODEL_ENV_NAMES) {
    const value = readModelEnv(env, name);
    if (value === undefined) continue;
    if (serialized.includes(value)) problems.push(`key value for ${name} is printed in the model call result`);
    if (joinedLogs.includes(value)) problems.push(`key value for ${name} is printed in the model failure logs`);
    if (output !== '' && output.includes(value)) problems.push(`key value for ${name} is printed in the output`);
  }
  if (/(Authorization\s*:\s*(?:Bearer|Apikey)\s+)(?!\*\*\*)[^\s|"',;]+/i.test(output)) {
    problems.push('the model output carries an unmasked Authorization header');
  }
  return problems;
}
