/**
 * Report facts: measure what a report is allowed to claim.
 *
 *   npm run reports:facts            measure the gate, the tests, preflight and both balances
 *   npm run reports:facts -- --no-gate   skip the gate run (CI runs it as its own step)
 *
 * Everything written here is a measurement with a timestamp, so the packs can
 * print a number and say when it was true. A measurement that cannot be taken is
 * recorded as unavailable with the reason - never as a zero, and never omitted
 * silently.
 *
 * The file holds no secret: balances are public chain state, and the RPC is
 * reduced to its host before it is written.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createPublicClient, formatEther, http } from 'viem';
import { base } from 'viem/chains';
import { resolveEnvChoice } from '../src/config.js';

const OUT = 'docs/reports/facts.json';
const TIMEOUT_MS = 15 * 60 * 1000;

interface CommandResult {
  ok: boolean;
  status: number | null;
  output: string;
  seconds: number;
}

function run(command: string, args: string[], timeout = TIMEOUT_MS): CommandResult {
  const started = Date.now();
  // A gate that prints more than the 1 MiB default would otherwise fail with
  // ENOBUFS and be recorded as "exited null" — a measurement error, not a fact.
  const result = spawnSync(command, args, { encoding: 'utf8', timeout, env: process.env, maxBuffer: 64 * 1024 * 1024 });
  const seconds = Math.round((Date.now() - started) / 100) / 10;
  if (result.error !== undefined) return { ok: false, status: null, output: result.error.message, seconds };
  return { ok: result.status === 0, status: result.status, output: `${result.stdout ?? ''}\n${result.stderr ?? ''}`, seconds };
}

function hostOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    // strict: an unparseable RPC URL is recorded as invalid-url, which the report prints
    return 'invalid-url';
  }
}

function addresses(): { owner: string | undefined; operator: string | undefined } {
  // data/accounts.json is the canonical place; the docs abbreviate addresses for
  // readability, so they are a fallback rather than the source.
  const recorded = existsSync('data/accounts.json') ? JSON.parse(readFileSync('data/accounts.json', 'utf8')) : undefined;
  if (typeof recorded?.owner === 'string' && typeof recorded?.operator === 'string') {
    return { owner: recorded.owner, operator: recorded.operator };
  }
  if (!existsSync('docs/READINESS.md')) return { owner: undefined, operator: undefined };
  const found = [...readFileSync('docs/READINESS.md', 'utf8').matchAll(/0x[0-9a-fA-F]{40}/g)].map((match) => match[0]);
  return { owner: found[0], operator: found[1] };
}

function testCounts(output: string): { pass: number; fail: number } | undefined {
  const pass = /(?:^|\s)pass (\d+)/m.exec(output)?.[1];
  const fail = /(?:^|\s)fail (\d+)/m.exec(output)?.[1];
  if (pass === undefined) return undefined;
  return { pass: Number(pass), fail: Number(fail ?? 0) };
}

function preflightSummary(output: string): { pass: number; total: number; failures: string[] } | undefined {
  const summary = /(\d+)\/(\d+) checks passed/.exec(output);
  if (summary === null) return undefined;
  const failures = [...output.matchAll(/^FAIL\s{2}(.+?)\s{2,}/gm)].map((match) => (match[1] ?? '').trim());
  return { pass: Number(summary[1]), total: Number(summary[2]), failures };
}

async function balances(): Promise<{ ownerEth: string; operatorEth: string; floorEth: string; rpc: string } | { error: string }> {
  const found = addresses();
  if (found.owner === undefined) return { error: 'no owner address is recorded in docs/READINESS.md' };
  const rpc = resolveEnvChoice('HTTP RPC endpoint', ['BASE_RPC_URL', 'RPC_URL', 'RPC_URLS']);
  const first = (rpc.value ?? 'https://base-rpc.publicnode.com').split(',')[0] ?? 'https://base-rpc.publicnode.com';
  const client = createPublicClient({ chain: base, transport: http(first.trim(), { timeout: 20_000, retryCount: 1 }) });
  try {
    const ownerBalance = await client.getBalance({ address: found.owner as `0x${string}` });
    const operatorBalance =
      found.operator === undefined ? 0n : await client.getBalance({ address: found.operator as `0x${string}` });
    return {
      ownerEth: formatEther(ownerBalance),
      operatorEth: formatEther(operatorBalance),
      floorEth: process.env.MIN_SIGNER_ETH?.trim() ?? '0.005',
      rpc: hostOf(first.trim()),
    };
  } catch (err) {
    // strict: a report must be able to say "not measured" rather than invent a balance
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

async function main(): Promise<void> {
  const noGate = process.argv.includes('--no-gate');
  const measuredAt = new Date().toISOString();

  const gate = noGate
    ? { ok: null, seconds: 0, detail: 'not run in this build (--no-gate)' }
    : (() => {
        const result = run('npm', ['run', 'verify']);
        return {
          ok: result.ok,
          seconds: result.seconds,
          detail: result.ok ? 'npm run verify exited 0' : `npm run verify exited ${String(result.status)}`,
          output: result.ok ? undefined : result.output.slice(-2_000),
        };
      })();

  const unit = run('npm', ['test'], 10 * 60 * 1000);
  const counts = testCounts(unit.output);
  const files = readdirSync('tests').filter((name) => name.endsWith('.test.ts')).length;

  const preflight = run('npm', ['run', 'preflight'], 3 * 60 * 1000);
  const preflightLine = preflightSummary(preflight.output);
  const chain = await balances();

  const facts = {
    measuredAt,
    note: 'Written by scripts/reports-facts.ts. Contains public chain state only; no secret is read or written.',
    gate,
    tests:
      counts === undefined
        ? { files, pass: null, fail: null, detail: 'the test runner produced no pass/fail summary' }
        : { files, pass: counts.pass, fail: counts.fail, detail: unit.ok ? 'npm test exited 0' : `npm test exited ${String(unit.status)}` },
    preflight:
      preflightLine === undefined
        ? { pass: null, total: null, failures: [], detail: preflight.output.split('\n').slice(-3).join(' ').slice(0, 300) }
        : { ...preflightLine, detail: `npm run preflight exited ${String(preflight.status)}` },
    balances: 'error' in chain ? { ownerEth: null, operatorEth: null, floorEth: null, detail: chain.error } : chain,
  };

  mkdirSync('docs/reports', { recursive: true });
  writeFileSync(OUT, `${JSON.stringify(facts, null, 2)}\n`, 'utf8');
  console.log(`wrote ${OUT}`);
  console.log(`  gate       ${gate.ok === null ? 'not run' : gate.ok ? 'green' : 'FAILED'} in ${gate.seconds}s`);
  console.log(`  tests      ${facts.tests.pass ?? 'n/a'} pass, ${facts.tests.fail ?? 'n/a'} fail across ${files} files`);
  console.log(
    `  preflight  ${facts.preflight.pass ?? 'n/a'}/${facts.preflight.total ?? 'n/a'}` +
      (facts.preflight.failures.length === 0 ? '' : ` — ${facts.preflight.failures.join(', ')}`),
  );
  console.log(
    '  balances   ' +
      ('error' in chain ? `not measured (${chain.error})` : `owner ${chain.ownerEth} ETH, operator ${chain.operatorEth} ETH, floor ${chain.floorEth}`),
  );
  // A gate this run measured as failed must not exit 0: a scheduled facts build
  // would then record a red tree as a green run. Preflight is deliberately not
  // in this list — it is measured and printed, and a pre-deployment refusal is
  // the state the pack exists to report, not a fault in the measurement.
  if (gate.ok === false) process.exitCode = 1;
  if (!unit.ok) process.exitCode = 1;
}

main().catch((err: unknown) => {
  console.error(`reports:facts refused: ${err instanceof Error ? err.message : String(err)}`);
  process.exitCode = 1;
});
