// PURPOSE: Connected-integration registry and keyless read client (m377).
/**
 * Connected-integration registry and keyless read client (m377).
 *
 * One manifest for every integration connected to the agent account and every
 * paid provider the keeper names. It records status, exact env names, money
 * impact, where it is implemented and what still needs Chenzo.
 *
 * Rules:
 *  - Env names are read by exact name only. No value is ever returned in a
 *    status report, logged, or put in an error message.
 *  - A missing key is refused loudly with the exact env name. A failed read is
 *    FAILED with its reason, never zero or empty.
 *  - Reads only. Nothing here signs, sends, writes a chain or spends money.
 */
import { formatPtTime } from './api-routes.js';
import { budgetedFetch } from './rate-budget.js';

export type IntegrationStatus =
  | 'CONNECTED_AND_USED'
  | 'CONNECTED_NEW_CLIENT'
  | 'CONNECTED_NEEDS_KEY'
  | 'CONNECTED_AGENT_ONLY'
  | 'DEAD_REFUSED'
  | 'NOT_CONNECTED';

export interface IntegrationDef {
  readonly id: string;
  readonly name: string;
  /** Exact env names the keeper reads for this integration; empty when agent-only or dead. */
  readonly envNames: readonly string[];
  readonly status: IntegrationStatus;
  readonly docUrl: string;
  readonly docFile: string;
  readonly capability: string;
  readonly moneyImpact: string;
  readonly implementedIn: string;
  readonly needsChenzo: string;
}

/** Every connected integration plus the two payment providers that are not connected. */
export const INTEGRATIONS: readonly IntegrationDef[] = [
  {
    id: 'github',
    name: 'GitHub',
    envNames: ['GITHUB_TOKEN'],
    status: 'CONNECTED_NEW_CLIENT',
    docUrl: 'https://docs.github.com/en/rest',
    docFile: 'docs/integrations/github.md',
    capability: 'Read repository files, commits and workflow state through the REST API for audit trails and docs checks.',
    moneyImpact: 'None directly. Prevents stale docs and stale code facts from steering a money decision.',
    implementedIn: 'src/integrations.ts (githubReadFile)',
    needsChenzo: 'Nothing for read-only use. A write, push or workflow change stays his decision.',
  },
  {
    id: 'gitlab',
    name: 'GitLab',
    envNames: [],
    status: 'CONNECTED_AGENT_ONLY',
    docUrl: 'https://docs.gitlab.com/api/',
    docFile: 'docs/integrations/gitlab.md',
    capability: 'Agent-side read of GitLab projects, issues and pipelines. No keeper env name exists.',
    moneyImpact: 'None. Not on the money path.',
    implementedIn: 'docs/INTEGRATIONS.md (agent tool only; no runtime code)',
    needsChenzo: 'A decision to add a GitLab key and a concrete repo to watch before any code is written.',
  },
  {
    id: 'gmail',
    name: 'Gmail',
    envNames: [],
    status: 'CONNECTED_AGENT_ONLY',
    docUrl: 'https://developers.google.com/workspace/gmail/api/guides',
    docFile: 'docs/integrations/gmail.md',
    capability: 'Agent-side read of keeper, alert and exchange mail. No keeper env name exists; alerts use ntfy, Telegram or webhook.',
    moneyImpact: 'None directly. A missed alert can cost a missed attempt.',
    implementedIn: 'docs/INTEGRATIONS.md (agent tool only; alerts live in src/alerts.ts)',
    needsChenzo: 'A decision to route alerts through Gmail and an OAuth client id and secret before any code is written.',
  },
  {
    id: 'google-calendar',
    name: 'Google Calendar',
    envNames: [],
    status: 'CONNECTED_AGENT_ONLY',
    docUrl: 'https://developers.google.com/workspace/calendar/api/guides/overview',
    docFile: 'docs/integrations/google-calendar.md',
    capability: 'Agent-side read of schedules and deadlines. The keeper uses local schedules in schedules/.',
    moneyImpact: 'None. Scheduling already runs from repo files.',
    implementedIn: 'docs/INTEGRATIONS.md (agent tool only; schedules in schedules/2027-schedule.md)',
    needsChenzo: 'A decision to sync schedules before any OAuth key or code is added.',
  },
  {
    id: 'google-docs',
    name: 'Google Docs',
    envNames: [],
    status: 'CONNECTED_AGENT_ONLY',
    docUrl: 'https://developers.google.com/workspace/docs/api/reference/rest',
    docFile: 'docs/integrations/google-docs.md',
    capability: 'Agent-side read of shared documents for requirements and archives.',
    moneyImpact: 'None. Requirements still come from Chenzo and the repo docs canon.',
    implementedIn: 'docs/INTEGRATIONS.md (agent tool only)',
    needsChenzo: 'Nothing for read-only use; a write stays his decision.',
  },
  {
    id: 'google-drive',
    name: 'Google Drive',
    envNames: [],
    status: 'CONNECTED_AGENT_ONLY',
    docUrl: 'https://developers.google.com/workspace/drive/api/guides/about-sdk',
    docFile: 'docs/integrations/google-drive.md',
    capability: 'Agent-side read of the shared document archive (working account googledrive_monont-penner).',
    moneyImpact: 'None. Documents are requirements and records, not money inputs.',
    implementedIn: 'docs/INTEGRATIONS.md (agent tool only)',
    needsChenzo: 'Owner reconnect if the working account changes; no runtime key is planned.',
  },
  {
    id: 'google-analytics',
    name: 'Google Analytics',
    envNames: [],
    status: 'CONNECTED_AGENT_ONLY',
    docUrl: 'https://developers.google.com/analytics/devguides/reporting/data/v1',
    docFile: 'docs/integrations/google-analytics.md',
    capability: 'Agent-side read of the site analytics for docs-site and status page traffic.',
    moneyImpact: 'None. Traffic does not price a trade.',
    implementedIn: 'docs/INTEGRATIONS.md (agent tool only)',
    needsChenzo: 'A GA property id and key decision before any code is added.',
  },
  {
    id: 'google-super',
    name: 'Google Super',
    envNames: [],
    status: 'CONNECTED_AGENT_ONLY',
    docUrl: 'https://developers.google.com/workspace',
    docFile: 'docs/integrations/google-super.md',
    capability: 'Agent-side Google Workspace umbrella. No public product page named Google Super exists; the Workspace docs page was read instead.',
    moneyImpact: 'None.',
    implementedIn: 'docs/INTEGRATIONS.md (agent tool only)',
    needsChenzo: 'Name the exact Workspace capability he wants before any code is written.',
  },
  {
    id: 'alchemy',
    name: 'Alchemy',
    envNames: ['ALCHEMY_API_KEY'],
    status: 'DEAD_REFUSED',
    docUrl: 'https://www.alchemy.com/docs',
    docFile: 'docs/integrations/alchemy.md',
    capability: 'RPC endpoint and enhanced APIs. The key was refused in the 2026-12-23 live test; public RPC hosts need no key.',
    moneyImpact: 'None while refused. RPC failover already uses public hosts.',
    implementedIn: 'src/api-routes.ts (dead row); src/chains.ts public RPC hosts',
    needsChenzo: 'A fresh live test of a new Alchemy key before the dead flag can change.',
  },
  {
    id: 'etherscan',
    name: 'Etherscan V2',
    envNames: ['ETHERSCAN_API_KEY'],
    status: 'CONNECTED_AND_USED',
    docUrl: 'https://docs.etherscan.io/etherscan-v2',
    docFile: 'docs/integrations/etherscan.md',
    capability: 'Source verification, transaction and log lookup, history scan fallback with one key across chains.',
    moneyImpact: 'Read-only proof of transactions, source and logs. Never gates a live send.',
    implementedIn: 'src/api-clients.ts (etherscanV2, etherscanSource, etherscanTxList, etherscanLogs); scripts/verify-contract.ts',
    needsChenzo: 'Nothing for reads on the free tier; Base 8453 source verification is paid-tier only.',
  },
  {
    id: 'gemini',
    name: 'Gemini',
    envNames: ['GEMINI_API_KEY'],
    status: 'CONNECTED_NEEDS_KEY',
    docUrl: 'https://ai.google.dev/gemini-api/docs',
    docFile: 'docs/integrations/gemini.md',
    capability: 'Model fallback third provider and Cloud Brain draft. Read-only text; never chooses size, destination or send.',
    moneyImpact: 'None for liquidation decisions. Optional draft text only.',
    implementedIn: 'src/model-fallback.ts; src/api-routes.ts; cloud-brain/src/gemini.ts; refusal helper requireEnvName in src/integrations.ts',
    needsChenzo: 'Save GEMINI_API_KEY in project Secrets if he wants the provider ON; the 2026-12-23 live test said the Google key is refused.',
  },
  {
    id: 'supabase',
    name: 'Supabase',
    envNames: ['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY'],
    status: 'CONNECTED_NEEDS_KEY',
    docUrl: 'https://supabase.com/docs/guides/api',
    docFile: 'docs/integrations/supabase.md',
    capability: 'Shared PostgREST ledger, memory and council trade approval rows in the keeper schema.',
    moneyImpact: 'The live council approval gate reads a Supabase trade row; missing config refuses every live send with S3_COUNCIL_CONFIG.',
    implementedIn: 'src/supabase.ts (loud refusal in supabaseConfig); src/integrations.ts (requireEnvName refusal); cloud-brain memory',
    needsChenzo: 'Save SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in project Secrets, then pass a council trade proposal. No write without his word.',
  },
  {
    id: 'uniswap-api',
    name: 'Uniswap API',
    envNames: ['UNISWAP_API_KEY'],
    status: 'CONNECTED_NEEDS_KEY',
    docUrl: 'https://developers.uniswap.org/docs/api/overview',
    docFile: 'docs/integrations/uniswap-api.md',
    capability: 'Read-only quote route in Cloud Brain (/api/quote/uniswap). Keeper swaps use the on-chain Uniswap V3 Quoter and router, not this API.',
    moneyImpact: 'Quote comparison only until a same-block quote beats the on-chain path; no execution code builds a swap from it.',
    implementedIn: 'cloud-brain/src/providers.ts (/api/quote/uniswap); src/integrations.ts (requireEnvName refusal)',
    needsChenzo: 'Save UNISWAP_API_KEY in project Secrets, then compare a same-block quote against the on-chain Quoter.',
  },
  {
    id: 'anthropic',
    name: 'Anthropic Administrator',
    envNames: [],
    status: 'CONNECTED_AGENT_ONLY',
    docUrl: 'https://docs.anthropic.com/en/api/administration-api',
    docFile: 'docs/integrations/anthropic.md',
    capability: 'Agent-side admin API for organization members, keys and usage. No keeper runtime code or env name.',
    moneyImpact: 'None. Never used in a money decision.',
    implementedIn: 'docs/INTEGRATIONS.md (agent tool only)',
    needsChenzo: 'A decision to add an Anthropic admin key; none is needed for keeper work.',
  },
  {
    id: 'stripe',
    name: 'Stripe',
    envNames: [],
    status: 'NOT_CONNECTED',
    docUrl: 'https://docs.stripe.com/api',
    docFile: 'docs/integrations/stripe.md',
    capability: 'Payment acceptance and payouts to a bank. Not connected; no key or account in the integration list.',
    moneyImpact: 'Possible cash-out path for proven profit, not a trade input.',
    implementedIn: 'docs/INTEGRATIONS.md (not connected; manual cash-out steps only)',
    needsChenzo: 'Connect Stripe and decide on a payout account before any code is written.',
  },
  {
    id: 'paypal',
    name: 'PayPal',
    envNames: [],
    status: 'NOT_CONNECTED',
    docUrl: 'https://developer.paypal.com/api/rest/',
    docFile: 'docs/integrations/paypal.md',
    capability: 'Payment acceptance and payouts to a bank. Not connected; no key or account in the integration list.',
    moneyImpact: 'Possible cash-out path for proven profit, not a trade input.',
    implementedIn: 'docs/INTEGRATIONS.md (not connected; manual cash-out steps only)',
    needsChenzo: 'Connect PayPal and decide on a payout account before any code is written.',
  },
];

export interface EnvNameStatus {
  readonly name: string;
  readonly present: boolean;
}

/** Read one env name by exact name. Blank or non-string is absent. The value is never returned here. */
export function envNamePresent(env: object | null | undefined, name: string): boolean {
  if (env === null || env === undefined) return false;
  const value = (env as Record<string, unknown>)[name];
  return typeof value === 'string' && value.trim() !== '';
}

/** Report PRESENT or ABSENT for each name, in given order. Never includes a value. */
export function envNameStatus(env: object | null | undefined, names: readonly string[]): EnvNameStatus[] {
  return names.map((name) => ({ name, present: envNamePresent(env, name) }));
}

/**
 * Read one required env name or refuse loudly with the exact name. The refused
 * error never contains the value because the value was never read.
 */
export function requireEnvName(
  env: object | null | undefined,
  name: string,
  purpose: string,
): string {
  const value = env === null || env === undefined ? undefined : (env as Record<string, unknown>)[name];
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(
      `INTEGRATION_REFUSED: ${name} is not set; ${purpose}. Set ${name} in Settings -> Project settings -> Secrets.`,
    );
  }
  return value.trim();
}

export interface GithubReadInput {
  readonly env: object | null | undefined;
  readonly owner: string;
  readonly repo: string;
  readonly path: string;
  readonly ref?: string;
  readonly fetchImpl?: typeof fetch;
  readonly now?: () => Date;
  readonly timeoutMs?: number;
}

export type GithubReadResult =
  | {
      ok: true;
      source: string;
      path: string;
      sha: string;
      content: string;
      readAtUtc: string;
      readAtLosAngeles: string;
    }
  | {
      ok: false;
      source: string;
      reason: string;
      readAtUtc: string;
      readAtLosAngeles: string;
    };

function scrubToken(text: string, token: string): string {
  if (token === '') return text;
  return text.split(token).join('***');
}

/**
 * Read one text file from a GitHub repository with GITHUB_TOKEN (present in
 * project Secrets). Read-only GET to the contents API. Any HTTP, network or
 * decode failure is FAILED with its reason; the token is scrubbed from every
 * error line. A missing token throws a loud INTEGRATION_REFUSED error before
 * any request is made.
 */
export async function githubReadFile(input: GithubReadInput): Promise<GithubReadResult> {
  const token = requireEnvName(input.env, 'GITHUB_TOKEN', 'GitHub read-only file read');
  const owner = input.owner.trim();
  const repo = input.repo.trim();
  const path = input.path.replace(/^\/+/, '');
  if (owner === '' || repo === '' || path === '') {
    throw new Error('INTEGRATION_REFUSED: GitHub read needs owner, repo and path');
  }
  const ref = input.ref?.trim();
  const query = ref === undefined || ref === '' ? '' : `?ref=${encodeURIComponent(ref)}`;
  const source = `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/contents/${path.split('/').map(encodeURIComponent).join('/')}${query}`;
  const now = input.now ?? (() => new Date());
  const stamp = now();
  const clock = { readAtUtc: stamp.toISOString(), readAtLosAngeles: formatPtTime(stamp) };
  const doFetch = input.fetchImpl ?? ((url: string, init?: RequestInit) => budgetedFetch('github-api', url, init));
  const timeoutMs = Math.max(100, input.timeoutMs ?? 10_000);
  let response: Response;
  try {
    response = await doFetch(source, {
      method: 'GET',
      headers: {
        authorization: `Bearer ${token}`,
        accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      source,
      reason: `GitHub request failed: ${scrubToken(raw, token).split('\n')[0]?.slice(0, 200) ?? ''}`,
      ...clock,
    };
  }
  let text: string;
  try {
    text = await response.text();
  } catch (error) {
    const raw = error instanceof Error ? error.message : String(error);
    return { ok: false, source, reason: `GitHub HTTP ${response.status}; body unreadable: ${scrubToken(raw, token).slice(0, 120)}`, ...clock };
  }
  if (!response.ok) {
    const clean = scrubToken(text, token).split('\n')[0]?.slice(0, 200) ?? '';
    return { ok: false, source, reason: `GitHub HTTP ${response.status}: ${clean}`, ...clock };
  }
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    return { ok: false, source, reason: 'GitHub returned a body that is not JSON', ...clock };
  }
  const record = typeof body === 'object' && body !== null && !Array.isArray(body) ? (body as Record<string, unknown>) : undefined;
  const sha = typeof record?.sha === 'string' ? record.sha : '';
  const encoded = typeof record?.content === 'string' ? record.content : '';
  const encoding = typeof record?.encoding === 'string' ? record.encoding : '';
  if (sha === '' || encoded === '' || encoding !== 'base64') {
    return { ok: false, source, reason: 'GitHub response carries no base64 file content (a directory or a non-file path)', ...clock };
  }
  const content = Buffer.from(encoded.replace(/\n/g, ''), 'base64').toString('utf8');
  return { ok: true, source, path, sha, content, ...clock };
}

export interface IntegrationKeyReport {
  readonly id: string;
  readonly name: string;
  readonly status: IntegrationStatus;
  readonly envNames: readonly EnvNameStatus[];
  readonly missingRequired: readonly string[];
}

/** Status of every integration with env names present or absent by name only. No value is included. */
export function integrationKeyReport(env: object | null | undefined): IntegrationKeyReport[] {
  return INTEGRATIONS.map((entry) => {
    const envNames = envNameStatus(env, entry.envNames);
    return {
      id: entry.id,
      name: entry.name,
      status: entry.status,
      envNames,
      missingRequired: envNames.filter((item) => !item.present).map((item) => item.name),
    };
  });
}
