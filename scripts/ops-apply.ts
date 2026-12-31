// PURPOSE: Operator script that runs ops apply for aave-keeper-base.
/**
 * Applies one proposed adjustment, after a human confirms it.
 *
 *   npm run ops:apply -- --id 12            prints what would change, writes nothing
 *   npm run ops:apply -- --id 12 --confirm  writes state/tuning.json and marks it applied
 *
 * This is the only path from a proposal to an effect. It re-validates the value
 * against the bound instead of trusting the row, merges into the existing tuning
 * file, writes it atomically with mode 600, marks the row applied, and appends a
 * line to the hash-chained audit log. A money parameter has no name here, so a
 * proposal for one could never be applied even if it reached the table.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import pg from 'pg';
import { loadConfig, loadDotEnv } from '../src/config.js';
import { databaseSsl, databaseTarget, databaseUrl, statementTimeout } from '../src/dburl.js';
import { appendAudit } from '../src/policy.js';
import { TUNABLES, applyTuning, checkTuning, isTunable, type Tunable } from '../src/tuning.js';

const { Client } = pg;

interface AdjustmentRow {
  id: string;
  source: string;
  knob: string;
  from_value: string;
  to_value: string;
  rationale: string;
  status: string;
}

function arg(name: string): string | undefined {
  const index = process.argv.indexOf(name);
  return index === -1 ? undefined : process.argv[index + 1];
}

async function main(): Promise<void> {
  loadDotEnv();
  const id = arg('--id');
  if (id === undefined || !/^\d+$/.test(id)) throw new Error('--id <number> is required (see keeper.adjustments)');
  const confirm = process.argv.includes('--confirm');

  const url = databaseUrl();
  const cfg = loadConfig();
  const tuningFile = process.env.TUNING_FILE?.trim() || 'state/tuning.json';

  const client = new Client({ connectionString: url, ssl: databaseSsl(), statement_timeout: statementTimeout() });
  await client.connect();
  try {
    const result = await client.query('select id, source, knob, from_value, to_value, rationale, status from keeper.adjustments where id = $1', [id]);
    const row = result.rows[0] as AdjustmentRow | undefined;
    if (row === undefined) throw new Error(`adjustment ${id} does not exist`);
    if (row.status !== 'proposed') throw new Error(`adjustment ${id} is ${row.status}, not proposed`);

    if (!isTunable(row.knob)) {
      throw new Error(`adjustment ${id} names ${row.knob}, which is not an adjustable knob; money parameters are never adjustable`);
    }
    const spec = TUNABLES[row.knob];
    const verdict = checkTuning(row.knob, Number(row.to_value));
    if (!verdict.ok || verdict.value === undefined) throw new Error(`adjustment ${id} is not applicable: ${verdict.reason ?? 'invalid'}`);

    const current: Record<Tunable, number> = {
      POLL_MS: cfg.pollMs,
      SWEEP_MS: cfg.sweepMs,
      HOT_HEALTH_FACTOR: cfg.hotHealthFactor,
      HOT_MAX: cfg.hotMax,
      ARM_TTL_MS: cfg.armTtlMs,
    };

    const existing: unknown = existsSync(tuningFile) ? JSON.parse(readFileSync(tuningFile, 'utf8')) : {};
    if (existing === null || typeof existing !== 'object' || Array.isArray(existing)) {
      throw new Error(`${tuningFile} is not a JSON object; fix it before applying anything`);
    }
    const merged = { ...(existing as Record<string, unknown>), [row.knob]: verdict.value };
    const validated = applyTuning(current, merged);

    console.log(`ops:apply ${databaseTarget(url)} adjustment ${id} (${row.source})`);
    console.log(`  ${row.knob}: ${row.from_value} -> ${verdict.value} (allowed ${spec.min}..${spec.max})`);
    console.log(`  rationale: ${row.rationale}`);
    console.log(`  file     : ${tuningFile} (${validated.applied.length} knob(s) after merge)`);
    if (!confirm) {
      console.log('dry run: nothing was written. Re-run with `--confirm`.');
      return;
    }

    mkdirSync(dirname(tuningFile), { recursive: true });
    const tmp = `${tuningFile}.tmp`;
    writeFileSync(tmp, `${JSON.stringify(merged, null, 2)}\n`, { mode: 0o600 });
    renameSync(tmp, tuningFile);

    await client.query("update keeper.adjustments set status = 'applied', applied_at = now(), applied_by = $2 where id = $1", [
      id,
      process.env.USER ?? process.env.LOGNAME ?? 'operator',
    ]);
    appendAudit({
      event: 'tuning',
      adjustment: Number(id),
      source: row.source,
      knob: row.knob,
      from: Number(row.from_value),
      to: verdict.value,
      rationale: row.rationale,
    });

    console.log('applied. Restart the keeper to load it; the start line records the tuning in force.');
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error('ops:apply refused:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
