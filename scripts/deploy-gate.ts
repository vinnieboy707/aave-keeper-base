// PURPOSE: Operator script that runs deploy gate for aave-keeper-base.
/**
 * The one deploy process gate.
 *
 *   CHAIN_ID=1 npm run deploy:gate
 *
 * Starts five agents on every run and requires all five passes:
 *
 *   124e55c4 verify            `npm run verify` exits 0
 *   e1d2386b real-state-proof  read-only RPC chain id and block, with UTC and PT read time
 *   bd229a74 completed-stage   a public.completed_stages row from state/deploy-gate-stage.json
 *   c0b40c0e rollback-line     exact rollback command for every deploy path in docs/ROLLBACK.md
 *   76c1c65c deploy-process    the workflow and deploy script use this one gate
 *
 * It prints one PASS or FAIL line per agent with value, source and read time,
 * then exits 0 only when every rule passes. It reads no chain or deploy key,
 * signs nothing, sends no transaction and changes no chain state. It makes one
 * read-only PostgREST GET to public.completed_stages to prove the stage row is
 * real, using SUPABASE_URL and a Supabase key from the environment, the user
 * secrets file or .env. A missing stage file, unreadable JSON, a row id that is
 * not in public.completed_stages, or a proof older than 30 minutes fails closed
 * with the exact next step. A failed agent or read is printed as FAILED and
 * exits non-zero, never as a pass.
 */
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import {
  DEPLOY_GATE_AGENTS,
  DEPLOY_GATE_PATHS,
  evaluateDeployGate,
  type AgentPass,
  type CompletedStageRow,
  type DeployGateAgentRole,
  type RealStateProof,
} from '../src/deploy-gate.js';
import { chainEntry, deployEntryRefusal } from '../src/chains.js';
import { parseRollbackRows } from '../src/rollback-lines.mjs';
import { spawnSync as postureSpawn } from 'node:child_process';

const DEFAULT_CHAIN_ID = 1;
const DEFAULT_STAGE_FILE = 'state/deploy-gate-stage.json';
const STAGE_SUPABASE_URL_NAMES = ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'] as const;
const STAGE_SUPABASE_KEY_NAMES = [
  'SUPABASE_SECRET_KEY',
  'SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_SERVICE_KEY',
  'SUPABASE_KEY',
] as const;
const STAGE_READ_TIMEOUT_MS = 10_000;
const STAGE_NEXT_STEP =
  'write one fresh public.completed_stages row as JSON to state/deploy-gate-stage.json (SQL: SELECT row_to_json(s) FROM public.completed_stages s WHERE id = <id>;), or set DEPLOY_GATE_STAGE_JSON to that row JSON, then rerun npm run deploy:gate. Never use an empty or guessed row.';
const STAGE_READ_NEXT_STEP =
  'check SUPABASE_URL and the Supabase key in the environment, ~/.config/aave-keeper/secrets.env or .env, then rerun npm run deploy:gate.';

const postureEnv = { ...process.env };
delete postureEnv.CHAIN_ID;
const postureGuard = postureSpawn('node', ['scripts/posture.mjs', '--refuse-lower', '--projected', '--action', 'deploy'], { encoding: 'utf8', env: postureEnv });
if (postureGuard.status !== 0) {
  console.error(postureGuard.stderr || postureGuard.stdout || 'REFUSED deploy: posture guard failed');
  process.exit(1);
}

function agentFor(role: DeployGateAgentRole): { id: string; role: DeployGateAgentRole } {
  const found = DEPLOY_GATE_AGENTS.find((agent) => agent.role === role);
  if (found === undefined) throw new Error(`deploy gate: no agent is defined for role ${role}`);
  return { id: found.id, role: found.role };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function formatPt(date: Date): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Los_Angeles',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
    timeZoneName: 'short',
  }).formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes): string => parts.find((part) => part.type === type)?.value ?? '';
  const zone = value('timeZoneName') === 'PDT' ? 'PDT' : 'PST';
  return `${value('year')}-${value('month')}-${value('day')} ${value('hour')}:${value('minute')}:${value('second')} ${zone}`;
}

function requestedChainId(): number {
  const raw = process.env.CHAIN_ID?.trim();
  if (raw === undefined || raw === '') return DEFAULT_CHAIN_ID;
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    throw new Error(`deploy gate: CHAIN_ID is "${raw}", which is not a chain id`);
  }
  return parsed;
}

function makeReport(
  role: DeployGateAgentRole,
  pass: boolean,
  value: string,
  source: string,
  at: Date,
): AgentPass {
  const agent = agentFor(role);
  return {
    id: agent.id,
    role: agent.role,
    pass,
    value,
    source,
    readUtc: at.toISOString(),
    readPt: formatPt(at),
  };
}

interface VerifyResult {
  exitCode?: number;
  report: AgentPass;
}

function runVerifyAgent(): Promise<VerifyResult> {
  return new Promise<VerifyResult>((resolve) => {
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    // The gate's CHAIN_ID and stage proof belong to the deploy check, not to the
    // test suite: tests/prepared.test.ts builds its wallet from the default chain
    // and must not inherit the deploy chain. Remove them from the verify child.
    const verifyEnv: NodeJS.ProcessEnv = { ...process.env };
    delete verifyEnv.CHAIN_ID;
    delete verifyEnv.DEPLOY_GATE_STAGE_JSON;
    delete verifyEnv.DEPLOY_GATE_STAGE_FILE;
    const child = spawn(npm, ['run', 'verify'], {
      env: verifyEnv,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let tail = '';
    const collect = (chunk: Buffer): void => {
      tail += chunk.toString();
      if (tail.length > 4000) tail = tail.slice(-4000);
    };
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', (error: Error) => {
      console.error(`deploy-gate: npm run verify could not start: ${error.message}`);
      resolve({
        report: makeReport('verify', false, `npm run verify could not start: ${error.message}`, 'npm run verify', new Date()),
      });
    });
    child.on('close', (code) => {
      const at = new Date();
      const exitCode = code === null ? undefined : code;
      if (exitCode !== 0) {
        const lastLine = tail.trim().split('\n').slice(-8).join('\n');
        if (lastLine !== '') console.error(`deploy-gate: npm run verify failed (exit ${String(exitCode)}):\n${lastLine}`);
      }
      resolve({
        exitCode,
        report: makeReport(
          'verify',
          exitCode === 0,
          exitCode === undefined ? 'npm run verify exited with no status' : `npm run verify exit ${String(exitCode)}`,
          'npm run verify',
          at,
        ),
      });
    });
  });
}

async function rpcRead(url: string, method: string, id: number): Promise<unknown> {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id, method, params: [] }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`HTTP ${String(response.status)}`);
  const payload = (await response.json()) as { result?: unknown; error?: { message?: string } };
  if (payload.error !== undefined) throw new Error(`RPC error: ${payload.error.message ?? 'unknown'}`);
  return payload.result;
}

interface ProofResult {
  proof?: RealStateProof;
  report: AgentPass;
}

async function runProofAgent(chainId: number, rpcUrl: string): Promise<ProofResult> {
  const hosts: string[] = [];
  for (const raw of rpcUrl.split(',')) {
    const url = raw.trim();
    if (url === '') continue;
    let host = 'invalid-url';
    try {
      host = new URL(url).host;
    } catch (error) {
      console.error(`deploy-gate: RPC URL is invalid (${messageOf(error)}); skipping`);
      continue;
    }
    hosts.push(host);
    try {
      const chainResult = await rpcRead(url, 'eth_chainId', 1);
      const blockResult = await rpcRead(url, 'eth_blockNumber', 2);
      if (typeof chainResult !== 'string' || typeof blockResult !== 'string') {
        throw new Error('RPC returned a non-string chain id or block number');
      }
      const answeredChainId = Number(BigInt(chainResult));
      const block = Number(BigInt(blockResult));
      const at = new Date();
      if (answeredChainId !== chainId) {
        console.error(`deploy-gate: RPC ${host} answered chain ${String(answeredChainId)}, expected ${String(chainId)}`);
        continue;
      }
      if (!Number.isSafeInteger(block) || block <= 0) {
        throw new Error(`RPC returned an invalid block number ${blockResult}`);
      }
      const proof: RealStateProof = {
        ok: true,
        chainId: answeredChainId,
        block,
        source: `read-only RPC ${host} (eth_chainId and eth_blockNumber)`,
        value: `chain_id=${String(answeredChainId)} block=${String(block)}`,
        readUtc: at.toISOString(),
        readPt: formatPt(at),
      };
      return {
        proof,
        report: makeReport('real-state-proof', true, proof.value ?? '', proof.source ?? '', at),
      };
    } catch (error) {
      console.error(`deploy-gate: RPC ${host} read failed: ${messageOf(error)}`);
    }
  }
  const at = new Date();
  const hostsText = hosts.length === 0 ? 'no RPC host' : hosts.join(',');
  return {
    proof: {
      ok: false,
      source: `read-only RPC ${hostsText}`,
      value: 'FAILED no RPC host answered eth_chainId and eth_blockNumber',
      readUtc: at.toISOString(),
      readPt: formatPt(at),
    },
    report: makeReport(
      'real-state-proof',
      false,
      `FAILED no RPC host answered on chain ${String(chainId)} (${hostsText})`,
      `read-only RPC ${hostsText}`,
      at,
    ),
  };
}

interface StageResult {
  stage?: CompletedStageRow;
  report: AgentPass;
}

function isPlaceholder(value: string): boolean {
  return /^<.*>$/.test(value) || /^your[-_ ]/i.test(value) || /^(changeme|todo|xxx+)$/i.test(value);
}

function firstSet(env: NodeJS.ProcessEnv, names: readonly string[]): string | undefined {
  for (const name of names) {
    const value = env[name]?.trim();
    if (value !== undefined && value !== '') return value;
  }
  return undefined;
}

/** Same KEY=VALUE layers as check:queue-floor: real env, user secrets file, then .env. */
function loadStageEnv(env: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const merged: NodeJS.ProcessEnv = { ...env };
  const xdg = env.XDG_CONFIG_HOME?.trim();
  const base = xdg !== undefined && xdg !== '' ? xdg : join(homedir(), '.config');
  const files = [join(base, 'aave-keeper', 'secrets.env'), join(process.cwd(), '.env')];
  for (const file of files) {
    if (!existsSync(file)) continue;
    let text = '';
    try {
      text = readFileSync(file, 'utf8');
    } catch (error) {
      throw new Error(`cannot read ${file}: ${messageOf(error)}`);
    }
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (trimmed === '' || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 1) continue;
      const name = trimmed.slice(0, eq).trim();
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue;
      let value = trimmed.slice(eq + 1).trim();
      if (
        value.length >= 2 &&
        ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'")))
      ) {
        value = value.slice(1, -1);
      }
      const existing = merged[name]?.trim();
      if (existing !== undefined && existing !== '') continue;
      if (value === '' || isPlaceholder(value)) continue;
      merged[name] = value;
    }
  }
  return merged;
}

function redactKey(text: string, key: string): string {
  return key === '' ? text : text.split(key).join('[redacted]');
}

type LiveStageRead =
  | { ok: true; row: Record<string, unknown> }
  | { ok: false; message: string };

async function readLiveStageRow(id: string): Promise<LiveStageRead> {
  let env: NodeJS.ProcessEnv;
  try {
    env = loadStageEnv();
  } catch (error) {
    return { ok: false, message: `cannot read the Supabase environment: ${messageOf(error)}` };
  }
  const rawUrl = firstSet(env, STAGE_SUPABASE_URL_NAMES);
  const key = firstSet(env, STAGE_SUPABASE_KEY_NAMES);
  if (rawUrl === undefined || key === undefined) {
    const missing = [
      rawUrl === undefined ? STAGE_SUPABASE_URL_NAMES.join(' or ') : '',
      key === undefined ? `a Supabase key (${STAGE_SUPABASE_KEY_NAMES.join(' or ')})` : '',
    ]
      .filter((item) => item !== '')
      .join(' and ');
    return {
      ok: false,
      message: `cannot verify completed_stages id=${id}: missing ${missing}; set it in the environment, ~/.config/aave-keeper/secrets.env, or .env, then rerun npm run deploy:gate.`,
    };
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(rawUrl);
  } catch {
    return {
      ok: false,
      message: `cannot verify completed_stages row: SUPABASE_URL is not a URL; no value was printed and no read was made; ${STAGE_READ_NEXT_STEP}`,
    };
  }
  const local = parsedUrl.protocol === 'http:' && (parsedUrl.hostname === '127.0.0.1' || parsedUrl.hostname === 'localhost');
  if (parsedUrl.protocol !== 'https:' && !local) {
    return {
      ok: false,
      message: `cannot verify completed_stages row: SUPABASE_URL must be https (http is allowed only for localhost tests); ${STAGE_READ_NEXT_STEP}`,
    };
  }
  const query = `completed_stages?select=id,stage,piece,repo,evidence,source,completed_at&id=eq.${encodeURIComponent(id)}`;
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
      signal: AbortSignal.timeout(STAGE_READ_TIMEOUT_MS),
    });
    body = await response.text();
  } catch (error) {
    return {
      ok: false,
      message: `cannot verify completed_stages id=${id}: public.completed_stages read failed: ${redactKey(messageOf(error), key)}; ${STAGE_READ_NEXT_STEP}`,
    };
  }
  if (response.status < 200 || response.status >= 300) {
    const clipped = body.length > 300 ? `${body.slice(0, 300)}...` : body;
    return {
      ok: false,
      message: `cannot verify completed_stages id=${id}: public.completed_stages read refused http ${String(response.status)}: ${redactKey(clipped, key).trim()}; ${STAGE_READ_NEXT_STEP}`,
    };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(body) as unknown;
  } catch {
    return {
      ok: false,
      message: `cannot verify completed_stages id=${id}: public.completed_stages returned invalid JSON; ${STAGE_READ_NEXT_STEP}`,
    };
  }
  if (!Array.isArray(parsed)) {
    return {
      ok: false,
      message: `cannot verify completed_stages id=${id}: public.completed_stages returned a non-array JSON value; ${STAGE_READ_NEXT_STEP}`,
    };
  }
  if (parsed.length === 0) {
    return {
      ok: false,
      message: `FAILED completed_stages id=${id} does not exist in public.completed_stages; record the row first, then rerun npm run deploy:gate`,
    };
  }
  const row = parsed[0];
  if (typeof row !== 'object' || row === null || Array.isArray(row)) {
    return {
      ok: false,
      message: `cannot verify completed_stages id=${id}: public.completed_stages returned a non-object row; ${STAGE_READ_NEXT_STEP}`,
    };
  }
  return { ok: true, row: row as Record<string, unknown> };
}

function stageMismatch(local: CompletedStageRow, live: Record<string, unknown>): string | undefined {
  if (String(local.id).trim() !== String(live.id).trim()) {
    return `id ${String(local.id)} does not match the live row id ${String(live.id)}`;
  }
  for (const field of ['stage', 'piece', 'source', 'evidence'] as const) {
    if (String(local[field] ?? '').trim() !== String(live[field] ?? '').trim()) {
      return `${field} does not match the live public.completed_stages row`;
    }
  }
  if (nonEmptyString(local.repo) || nonEmptyString(live.repo)) {
    if (String(local.repo ?? '').trim() !== String(live.repo ?? '').trim()) {
      return 'repo does not match the live public.completed_stages row';
    }
  }
  const localCompleted = Date.parse(String(local.completed_at ?? ''));
  const liveCompleted = Date.parse(String(live.completed_at ?? ''));
  if (!Number.isFinite(localCompleted) || !Number.isFinite(liveCompleted) || localCompleted !== liveCompleted) {
    return 'completed_at does not match the live public.completed_stages row';
  }
  return undefined;
}

function nonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

async function runStageAgent(): Promise<StageResult> {
  const at = new Date();
  const rawJson = process.env.DEPLOY_GATE_STAGE_JSON?.trim();
  const filePath = process.env.DEPLOY_GATE_STAGE_FILE?.trim() || DEFAULT_STAGE_FILE;
  let text = '';
  let source = '';
  if (rawJson !== undefined && rawJson !== '') {
    text = rawJson;
    source = 'env DEPLOY_GATE_STAGE_JSON (completed_stages row)';
  } else {
    source = `file ${filePath} (completed_stages row)`;
    if (!existsSync(filePath)) {
      const value = `FAILED completed_stages row is missing: ${STAGE_NEXT_STEP} (looked for ${filePath})`;
      console.error(`deploy-gate: ${value}`);
      return { report: makeReport('completed-stage', false, value, source, at) };
    }
    try {
      text = readFileSync(filePath, 'utf8');
    } catch (error) {
      const value = `FAILED cannot read ${filePath}: ${messageOf(error)}; ${STAGE_NEXT_STEP}`;
      console.error(`deploy-gate: ${value}`);
      return { report: makeReport('completed-stage', false, value, source, at) };
    }
  }
  let stage: CompletedStageRow;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      throw new Error('completed_stages row is not a JSON object');
    }
    stage = parsed as CompletedStageRow;
  } catch (error) {
    const value = `FAILED completed_stages row is not valid JSON: ${messageOf(error)}; ${STAGE_NEXT_STEP}`;
    console.error(`deploy-gate: ${value}`);
    return { report: makeReport('completed-stage', false, value, source, at) };
  }
  if (stage.id === undefined || stage.id === null || String(stage.id).trim() === '') {
    const value = `FAILED completed_stages row has no id; ${STAGE_NEXT_STEP}`;
    console.error(`deploy-gate: ${value}`);
    return { report: makeReport('completed-stage', false, value, source, at) };
  }
  const id = String(stage.id).trim();
  const live = await readLiveStageRow(id);
  if (!live.ok) {
    const value = `${live.message.startsWith('FAILED') ? '' : 'FAILED '}${live.message}`;
    console.error(`deploy-gate: ${value}`);
    return { report: makeReport('completed-stage', false, value, source, at) };
  }
  const mismatch = stageMismatch(stage, live.row);
  if (mismatch !== undefined) {
    const value = `FAILED completed_stages id=${id} in ${source} ${mismatch}; ${STAGE_NEXT_STEP}`;
    console.error(`deploy-gate: ${value}`);
    return { report: makeReport('completed-stage', false, value, source, at) };
  }
  const completedAt = String(live.row.completed_at ?? stage.completed_at ?? '');
  const verified: CompletedStageRow = {
    id: live.row.id as CompletedStageRow['id'],
    stage: String(live.row.stage ?? ''),
    piece: String(live.row.piece ?? ''),
    repo: live.row.repo === null || live.row.repo === undefined ? undefined : String(live.row.repo),
    evidence: String(live.row.evidence ?? ''),
    source: String(live.row.source ?? ''),
    completed_at: completedAt,
  };
  const value = `completed_stages id=${String(verified.id)} stage=${String(verified.stage)} piece=${String(verified.piece)} verified in public.completed_stages`;
  return {
    stage: verified,
    report: makeReport('completed-stage', true, value, `${source}, public.completed_stages read-only GET`, at),
  };
}

interface RollbackResult {
  doc?: string;
  report: AgentPass;
}

function runRollbackAgent(): RollbackResult {
  const at = new Date();
  const file = 'docs/ROLLBACK.md';
  let doc = '';
  try {
    doc = readFileSync(file, 'utf8');
  } catch (error) {
    const value = `FAILED cannot read ${file}: ${messageOf(error)}`;
    console.error(`deploy-gate: ${value}`);
    return { report: makeReport('rollback-line', false, value, file, at) };
  }
  const rows = parseRollbackRows(doc);
  const missing = DEPLOY_GATE_PATHS.filter((path) => {
    const row = rows.get(path);
    return row === undefined || row.command === undefined || row.command.trim() === '';
  });
  const ok = missing.length === 0;
  const value = ok
    ? `rollback commands present for ${DEPLOY_GATE_PATHS.join(', ')}`
    : `FAILED rollback line missing for ${missing.join(', ')}`;
  if (!ok) console.error(`deploy-gate: ${value}`);
  return { doc, report: makeReport('rollback-line', ok, value, file, at) };
}

function runProcessAgent(): AgentPass {
  const at = new Date();
  const workflowFile = '.github/workflows/deploy.yml';
  const deployFile = 'scripts/deploy.ts';
  const pkgFile = 'package.json';
  const problems: string[] = [];
  let workflow = '';
  let deploy = '';
  let pkgText = '';
  try {
    workflow = readFileSync(workflowFile, 'utf8');
  } catch (error) {
    console.error(`deploy-gate: cannot read ${workflowFile}: ${messageOf(error)}`);
    problems.push(`cannot read ${workflowFile}: ${messageOf(error)}`);
  }
  try {
    deploy = readFileSync(deployFile, 'utf8');
  } catch (error) {
    console.error(`deploy-gate: cannot read ${deployFile}: ${messageOf(error)}`);
    problems.push(`cannot read ${deployFile}: ${messageOf(error)}`);
  }
  try {
    pkgText = readFileSync(pkgFile, 'utf8');
  } catch (error) {
    console.error(`deploy-gate: cannot read ${pkgFile}: ${messageOf(error)}`);
    problems.push(`cannot read ${pkgFile}: ${messageOf(error)}`);
  }
  if (workflow !== '') {
    if (!workflow.includes('npm run deploy:gate')) problems.push(`${workflowFile} does not run npm run deploy:gate`);
    if (!workflow.includes('npm run deploy:contract')) problems.push(`${workflowFile} does not run npm run deploy:contract`);
  }
  if (deploy !== '') {
    if (!deploy.includes('npm run deploy:gate')) {
      problems.push(`${deployFile} --confirm does not run npm run deploy:gate`);
    }
  }
  if (pkgText !== '') {
    try {
      const pkg = JSON.parse(pkgText) as { scripts?: Record<string, string> };
      if (pkg.scripts?.['deploy:gate'] !== 'tsx scripts/deploy-gate.ts') {
        problems.push(`${pkgFile} deploy:gate script is not tsx scripts/deploy-gate.ts`);
      }
    } catch (error) {
      console.error(`deploy-gate: ${pkgFile} is not valid JSON: ${messageOf(error)}`);
      problems.push(`${pkgFile} is not valid JSON: ${messageOf(error)}`);
    }
  }
  const ok = problems.length === 0;
  const value = ok
    ? 'one deploy process: workflow and deploy.ts --confirm call npm run deploy:gate'
    : `FAILED ${problems.join('; ')}`;
  if (!ok) console.error(`deploy-gate: ${value}`);
  return makeReport('deploy-process', ok, value, `${workflowFile}, ${deployFile}, ${pkgFile}`, at);
}

async function main(): Promise<void> {
  const chainId = requestedChainId();
  const entry = chainEntry(chainId);
  const entryRefusal = deployEntryRefusal(entry);
  if (entryRefusal !== undefined) throw new Error(`deploy gate: ${entryRefusal}`);

  const rpcUrl = process.env.RPC_URL?.trim() || entry.rpcUrl;
  console.log('deploy gate: read-only five-agent check — no sends, no chain writes, no deploy key; reads one public.completed_stages row.');

  const verifyPromise = runVerifyAgent();
  const stagePromise = runStageAgent();
  const rollbackResult = runRollbackAgent();
  const processReport = runProcessAgent();
  const verify = await verifyPromise;
  const stageResult = await stagePromise;
  // Read the chain proof after verify finishes: a long verify must not age the
  // proof out before the gate decides, while the proof still shows the live
  // chain state at decision time.
  const proof = await runProofAgent(chainId, rpcUrl);
  const reports: AgentPass[] = [
    verify.report,
    proof.report,
    stageResult.report,
    rollbackResult.report,
    processReport,
  ];

  const result = evaluateDeployGate({
    expectedChainId: chainId,
    verifyExitCode: verify.exitCode,
    realStateProof: proof.proof,
    completedStage: stageResult.stage,
    rollbackDoc: rollbackResult.doc,
    rollbackPaths: DEPLOY_GATE_PATHS,
    agentPasses: reports,
  });

  for (const report of reports) {
    console.log(
      `${report.pass ? 'PASS' : 'FAIL'}  agent ${report.id} ${report.role}: ${report.value} — source ${report.source} — read ${report.readUtc} / ${report.readPt}`,
    );
  }
  if (!result.ok) {
    console.error(`\ndeploy gate FAILED: ${String(result.problems.length)} problem(s):`);
    for (const problem of result.problems) console.error(`- ${problem}`);
    process.exitCode = 1;
    return;
  }
  const stageId = stageResult.stage?.id === undefined ? 'unknown' : String(stageResult.stage.id);
  console.log(
    `deploy gate OK: verify exit 0, real-state proof chain ${String(proof.proof?.chainId)} block ${String(proof.proof?.block)}, completed_stages id ${stageId} verified in public.completed_stages, rollback lines for ${DEPLOY_GATE_PATHS.join(' and ')}, ${String(reports.length)} of 5 agent passes.`,
  );
}

main().catch((error: unknown) => {
  console.error(`deploy gate FAILED: ${messageOf(error)}`);
  process.exitCode = 1;
});
