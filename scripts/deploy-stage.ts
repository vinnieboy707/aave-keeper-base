/**
 * Writes state/deploy-gate-stage.json from a real public.completed_stages row.
 *
 *   npm run deploy:stage -- --latest
 *   npm run deploy:stage -- --id 1543
 *
 * Read-only against Supabase: it makes one GET to public.completed_stages and
 * writes the row JSON the deploy gate checks (`npm run deploy:gate`). It never
 * inserts, edits or invents a completed_stages row. A row that does not exist,
 * a failed read, a missing Supabase name or a row older than 30 minutes exits 1
 * and says why; nothing is written on any refusal. The Supabase key comes from
 * the same names as the gate, is never printed and is scrubbed from errors.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { MAX_COMPLETED_STAGE_AGE_MS, type CompletedStageRow } from '../src/deploy-gate.js';
import { redactSecrets } from '../src/logger.js';
import { loadEnvLayers } from '../src/secrets.js';

const URL_NAMES = ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'] as const;
const KEY_NAMES = [
  'SUPABASE_SECRET_KEY',
  'SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_KEY',
  'SUPABASE_KEY',
] as const;
const DEFAULT_STAGE_FILE = 'state/deploy-gate-stage.json';
const READ_TIMEOUT_MS = 10_000;

function firstSet(names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = process.env[name]?.trim();
    if (value !== undefined && value !== '') return value;
  }
  return undefined;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function scrub(text: string, key: string): string {
  return key === '' ? redactSecrets(text) : redactSecrets(text.split(key).join('[redacted]'));
}

/** `--latest` (default) or `--id <id>`; any other argument is refused. */
function requestedRow(): { latest: boolean; id?: string } {
  const args = process.argv.slice(2);
  if (args.length === 0 || (args.length === 1 && args[0] === '--latest')) return { latest: true };
  if (args.length === 2 && args[0] === '--id' && args[1] !== undefined && args[1].trim() !== '') {
    return { latest: false, id: args[1].trim() };
  }
  throw new Error('usage: npm run deploy:stage -- --latest | --id <completed_stages id>');
}

async function main(): Promise<void> {
  const request = requestedRow();
  // Same layers as the keeper and the deploy gate: environment, then the
  // phone's ~/.config/aave-keeper/secrets.env, then .env, then .env.example.
  loadEnvLayers();
  const rawUrl = firstSet(URL_NAMES);
  const key = firstSet(KEY_NAMES);
  if (rawUrl === undefined || key === undefined) {
    const missing = [
      rawUrl === undefined ? URL_NAMES.join(' or ') : '',
      key === undefined ? `a Supabase key (${KEY_NAMES.join(' or ')})` : '',
    ]
      .filter((item) => item !== '')
      .join(' and ');
    throw new Error(
      `missing ${missing}; set it in the environment or ~/.config/aave-keeper/secrets.env, then rerun npm run deploy:stage. No row was written.`,
    );
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    // strict: the message below names the bad URL without printing its value
    throw new Error('SUPABASE_URL is not a URL; no value was printed and no read was made. No row was written.');
  }
  const local = parsedUrl.protocol === 'http:' && (parsedUrl.hostname === '127.0.0.1' || parsedUrl.hostname === 'localhost');
  if (parsedUrl.protocol !== 'https:' && !local) {
    throw new Error('SUPABASE_URL must be https (http is allowed only for localhost tests); no read was made. No row was written.');
  }
  const filter = request.latest ? 'order=id.desc&limit=1' : `id=eq.${encodeURIComponent(request.id ?? '')}`;
  const query = `completed_stages?select=id,stage,piece,repo,evidence,source,completed_at&${filter}`;
  let response: Response;
  let body = '';
  try {
    response = await fetch(`${parsedUrl.origin}/rest/v1/${query}`, {
      method: 'GET',
      headers: {
        apikey: key,
        authorization: `Bearer ${key}`,
        accept: 'application/json',
        'accept-profile': 'public',
      },
      signal: AbortSignal.timeout(READ_TIMEOUT_MS),
    });
    body = await response.text();
  } catch (error) {
    throw new Error(`public.completed_stages read failed: ${scrub(messageOf(error), key)}; no row was written.`);
  }
  if (response.status < 200 || response.status >= 300) {
    const clipped = body.length > 300 ? `${body.slice(0, 300)}...` : body;
    throw new Error(
      `public.completed_stages read refused http ${String(response.status)}: ${scrub(clipped, key).trim()}; no row was written.`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body) as unknown;
  } catch {
    // strict: the error below names the invalid response; no value is printed
    throw new Error('public.completed_stages returned invalid JSON; no row was written.');
  }
  if (!Array.isArray(parsed)) {
    throw new Error('public.completed_stages returned a non-array JSON value; no row was written.');
  }
  const rowValue: unknown = parsed[0];
  if (parsed.length === 0 || typeof rowValue !== 'object' || rowValue === null || Array.isArray(rowValue)) {
    throw new Error(
      request.latest
        ? 'public.completed_stages has no row to write; record the stage row first. No row was written.'
        : `public.completed_stages id=${request.id ?? ''} does not exist; record the stage row first. No row was written.`,
    );
  }
  const live = rowValue as Record<string, unknown>;
  const row: CompletedStageRow = {
    id: live.id as CompletedStageRow['id'],
    stage: String(live.stage ?? ''),
    piece: String(live.piece ?? ''),
    repo: live.repo === null || live.repo === undefined ? undefined : String(live.repo),
    evidence: String(live.evidence ?? ''),
    source: String(live.source ?? ''),
    completed_at: String(live.completed_at ?? ''),
  };
  if (row.id === undefined || row.id === null || String(row.id).trim() === '') {
    throw new Error('public.completed_stages row has no id; no row was written.');
  }
  for (const field of ['stage', 'piece', 'evidence', 'source', 'completed_at'] as const) {
    if (String(row[field] ?? '').trim() === '') {
      throw new Error(`public.completed_stages id=${String(row.id)} is missing ${field}; no row was written.`);
    }
  }
  const completedMs = Date.parse(row.completed_at ?? '');
  if (!Number.isFinite(completedMs)) {
    throw new Error(`public.completed_stages id=${String(row.id)} completed_at "${row.completed_at ?? ''}" is not a date; no row was written.`);
  }
  const ageMs = Date.now() - completedMs;
  if (ageMs > MAX_COMPLETED_STAGE_AGE_MS) {
    throw new Error(
      `public.completed_stages id=${String(row.id)} is stale: completed_at ${row.completed_at ?? ''} is ` +
        `${String(Math.round(ageMs / 1000))} seconds old (max ${String(Math.round(MAX_COMPLETED_STAGE_AGE_MS / 1000))}). ` +
        'Record a fresh stage row. No row was written.',
    );
  }
  if (ageMs < -60_000) {
    throw new Error(`public.completed_stages id=${String(row.id)} completed_at ${row.completed_at ?? ''} is in the future; no row was written.`);
  }
  const file = process.env.DEPLOY_GATE_STAGE_FILE?.trim() || DEFAULT_STAGE_FILE;
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 });
  writeFileSync(file, `${JSON.stringify(row, null, 2)}\n`, { mode: 0o600 });
  console.log(
    `deploy stage OK: id=${String(row.id)} stage=${row.stage} piece=${row.piece} completed_at=${row.completed_at} ` +
      `age ${String(Math.round(ageMs / 1000))}s -> ${file}`,
  );
}

main().catch((error: unknown) => {
  console.error(`deploy stage FAILED: ${redactSecrets(messageOf(error))}`);
  process.exitCode = 1;
});
