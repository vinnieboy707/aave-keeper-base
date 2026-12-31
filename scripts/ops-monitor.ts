// PURPOSE: Operator script that runs ops monitor for aave-keeper-base.
/**
 * Monitoring over the mirror.
 *
 *   npm run ops:monitor              deterministic findings, no AI
 *   npm run ops:monitor -- --ai      findings + AI proposals (needs AI_API_KEY/AI_MODEL)
 *
 * The monitor never changes a limit and never edits a file. Findings are facts
 * computed from the mirror; proposals are stored as `proposed` and require
 * `npm run ops:apply -- --id N --confirm` before they can affect the keeper.
 *
 * The AI sees the findings, the snapshot and the bounded knob list. It does not
 * see a key, cannot run SQL, and every answer is validated against the allowlist
 * before it is stored — an unknown knob or a money limit fails the whole answer.
 */
import pg from 'pg';
import { loadConfig, loadDotEnv } from '../src/config.js';
import { databaseSsl, databaseTarget, databaseUrl, statementTimeout } from '../src/dburl.js';
import { findings, parseProposals, proposalPrompt, unmonitoredTables, type Snapshot } from '../src/ops.js';
import { loadPolicy } from '../src/policy.js';
import { TUNABLES, type Tunable } from '../src/tuning.js';

const { Client } = pg;

interface SnapshotRow {
  day: string;
  repaid_usd_today: string;
  gas_usd_today: string;
  consecutive_failures: number;
  race_losses: number;
  halted: boolean;
}

interface CountRow {
  executed7d: string;
  unverified7d: string;
  candidates24h: string;
  skips24h: string;
}

interface TopSkipRow {
  rule: string;
  n: number;
}

async function main(): Promise<void> {
  loadDotEnv();
  const url = databaseUrl();
  const useAi = process.argv.includes('--ai');
  const cfg = loadConfig();
  const policy = loadPolicy();

  const client = new Client({ connectionString: url, ssl: databaseSsl(), statement_timeout: statementTimeout() });
  await client.connect();
  try {
    const exists = await client.query("select 1 from information_schema.schemata where schema_name = 'keeper'");
    if (exists.rows.length === 0) {
      throw new Error('the keeper schema is missing; run `npm run db:migrate -- --confirm` first');
    }

    const tableRows = await client.query(
      "select table_name from information_schema.tables where table_schema = 'keeper' and table_type = 'BASE TABLE' order by table_name",
    );
    const tables = (tableRows.rows as { table_name: string }[]).map((row) => row.table_name);

    const cursor = await client.query('select updated_at from keeper.ingest_cursor where id = 1');
    const lastAudit = await client.query('select max(ts) as ts from keeper.audit_lines');
    const snapshotRow = await client.query(
      'select day::text as day, repaid_usd_today, gas_usd_today, consecutive_failures, race_losses, halted from keeper.policy_snapshots order by id desc limit 1',
    );
    const countsRow = await client.query(`select
      (select count(*) from keeper.executions where ts > now() - interval '7 days') as "executed7d",
      (select count(*) from keeper.executions where ts > now() - interval '7 days' and payout_verified is false) as "unverified7d",
      (select count(*) from keeper.audit_lines where event->>'event' = 'candidate' and ts > now() - interval '24 hours') as "candidates24h",
      (select count(*) from keeper.audit_lines where event->>'event' = 'skip' and ts > now() - interval '24 hours') as "skips24h"`);
    const topRow = await client.query(`select event->>'rule' as rule, count(*)::int as n
      from keeper.audit_lines
      where event->>'event' = 'skip' and ts > now() - interval '24 hours' and event->>'rule' is not null
      group by 1 order by 2 desc limit 1`);

    const raw = snapshotRow.rows[0] as SnapshotRow | undefined;
    const snapshot: Snapshot | undefined =
      raw === undefined
        ? undefined
        : {
            day: raw.day,
            repaidUsdToday: Number(raw.repaid_usd_today),
            gasUsdToday: Number(raw.gas_usd_today),
            consecutiveFailures: raw.consecutive_failures,
            raceLosses: raw.race_losses,
            halted: raw.halted,
          };

    const cursorAt = cursor.rows[0] as { updated_at: Date } | undefined;
    const lastTs = lastAudit.rows[0] as { ts: Date | null } | undefined;
    const counts = countsRow.rows[0] as CountRow | undefined;
    const top = topRow.rows[0] as TopSkipRow | undefined;

    const list = findings({
      now: Date.now(),
      cursorUpdatedAt: cursorAt === undefined ? undefined : cursorAt.updated_at.toISOString(),
      lastAuditTs: lastTs?.ts == null ? undefined : lastTs.ts.toISOString(),
      snapshot,
      maxDailyGasUsd: policy.maxDailyGasUsd,
      unmonitoredTables: unmonitoredTables(tables),
      counts: {
        executed7d: Number(counts?.executed7d ?? 0),
        unverified7d: Number(counts?.unverified7d ?? 0),
        candidates24h: Number(counts?.candidates24h ?? 0),
        skips24h: Number(counts?.skips24h ?? 0),
        topSkipRule: top === undefined ? undefined : { rule: top.rule, count: top.n },
      },
    });

    for (const finding of list) {
      await client.query(
        `insert into keeper.findings (code, severity, subject, detail)
         values ($1, $2, $3, $4::jsonb)
         on conflict (code, subject) where status = 'open'
         do update set observed_at = now(), severity = excluded.severity, detail = excluded.detail`,
        [finding.code, finding.severity, finding.subject, JSON.stringify(finding.detail)],
      );
      console.log(`${finding.severity.toUpperCase().padEnd(8)} ${finding.code} [${finding.subject}] ${JSON.stringify(finding.detail)}`);
    }
    console.log(`ops:monitor ${databaseTarget(url)}: ${list.length} finding(s), ${list.length === 0 ? 'nothing to do' : 'stored'}`);

    if (!useAi) return;

    const key = process.env.AI_API_KEY?.trim();
    const model = process.env.AI_MODEL?.trim();
    if (key === undefined || key === '' || model === undefined || model === '') {
      throw new Error('--ai requires AI_API_KEY and AI_MODEL (Settings -> Project settings -> Secrets)');
    }
    const base = (process.env.AI_BASE_URL ?? 'https://api.openai.com/v1').trim().replace(/\/$/, '');

    const current: Record<Tunable, number> = {
      POLL_MS: cfg.pollMs,
      SWEEP_MS: cfg.sweepMs,
      HOT_HEALTH_FACTOR: cfg.hotHealthFactor,
      HOT_MAX: cfg.hotMax,
      ARM_TTL_MS: cfg.armTtlMs,
    };
    const tunables = (Object.keys(TUNABLES) as Tunable[]).map((knob) => ({
      knob,
      current: current[knob],
      min: TUNABLES[knob].min,
      max: TUNABLES[knob].max,
      what: TUNABLES[knob].what,
    }));

    const response = await fetch(`${base}/chat/completions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${key}` },
      body: JSON.stringify({
        model,
        temperature: 0,
        messages: proposalPrompt({ findings: list, tunables, snapshot }),
      }),
      signal: AbortSignal.timeout(45_000),
    });
    if (!response.ok) throw new Error(`the AI endpoint answered ${response.status}; no proposal was stored`);

    const body = (await response.json()) as { choices?: { message?: { content?: unknown } }[] };
    const content = body.choices?.[0]?.message?.content;
    if (typeof content !== 'string') throw new Error('the AI answer has no message content');

    const proposals = parseProposals(content);
    for (const proposal of proposals) {
      await client.query(
        `insert into keeper.adjustments (source, knob, from_value, to_value, rationale)
         values ('ai', $1, $2, $3, $4)`,
        [proposal.knob, current[proposal.knob as Tunable], proposal.value, proposal.rationale],
      );
      console.log(`PROPOSED ${proposal.knob} ${current[proposal.knob as Tunable]} -> ${proposal.value}: ${proposal.rationale}`);
    }
    console.log(`ops:monitor: ${proposals.length} proposal(s) stored; apply with \`npm run ops:apply -- --id N --confirm\``);
  } finally {
    await client.end();
  }
}

main().catch((err: unknown) => {
  console.error('ops:monitor refused:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
