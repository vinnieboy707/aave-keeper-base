// PURPOSE: Test file that checks past auto heal.test for aave-keeper-base.
import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  PAST_AUTO_HEAL_CODES,
  ptDate,
  reportPastAutoHeal,
  slug,
  type PastAutoHealAlert,
} from '../src/past-auto-heal.js';

function tempDir(): string {
  return mkdtempSync(join(tmpdir(), 'past-auto-heal-'));
}

const AT = Date.parse('2026-12-25T20:10:00Z');

test('a Chenzo-side fault writes one loud ledger row and one priority-5 alert and no lender draft', async () => {
  const dir = tempDir();
  try {
    const alerts: PastAutoHealAlert[] = [];
    const ledgerPath = join(dir, 'ledger.jsonl');
    const draftDir = join(dir, 'drafts');
    const result = await reportPastAutoHeal(
      {
        name: 'restart keeper death loop',
        rule: 'restart_keeper',
        code: 'death_loop',
        message: 'the keeper restarted 3 times in 10 minutes with the same dead pid',
        evidence: { restarts: 3, windowMs: 600_000, pid: 4242 },
        side: 'chenzo',
        at: AT,
      },
      {
        ledgerPath,
        draftDir,
        now: () => AT,
        sendAlert: async (event) => {
          alerts.push(event);
        },
      },
    );
    assert.equal(result.reported, true);
    assert.equal(result.alertOk, true);
    assert.equal(result.draftPath, undefined);
    assert.equal(alerts.length, 1);
    assert.equal(alerts[0]?.level, 'error');
    assert.equal(alerts[0]?.priority, 5);
    assert.match(alerts[0]?.message ?? '', /^PAST AUTO-HEAL: restart keeper death loop code=death_loop rule=restart_keeper/);
    assert.equal(alerts[0]?.meta?.source, 'past-auto-heal');
    assert.equal(alerts[0]?.meta?.name, 'restart keeper death loop');
    const lines = readFileSync(ledgerPath, 'utf8').trim().split('\n');
    assert.equal(lines.length, 1);
    const row = JSON.parse(lines[0] ?? '{}') as { name: string; code: string; line: string; atPt: string };
    assert.equal(row.name, 'restart keeper death loop');
    assert.equal(row.code, 'death_loop');
    assert.match(row.line, /^PAST AUTO-HEAL: /);
    assert.equal(row.atPt, '2026-12-25 12:10:00 PST');
    assert.equal(existsSync(draftDir), false, 'a Chenzo-side fault writes no lender draft');
    assert.ok(PAST_AUTO_HEAL_CODES.includes('death_loop'));
    assert.ok(PAST_AUTO_HEAL_CODES.includes('fallback_bounce'));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a lender-side fault writes a ready-to-send draft marked NOT SENT and never calls the lender', async () => {
  const dir = tempDir();
  try {
    let alertCount = 0;
    const ledgerPath = join(dir, 'ledger.jsonl');
    const draftDir = join(dir, 'drafts');
    const result = await reportPastAutoHeal(
      {
        name: 'Morpho Blue flash fee',
        rule: 'switch_rpc',
        code: 'death_loop',
        message: 'the vendor page states no fee and the fallback bounced back to the failed host',
        evidence: { providerId: 3, url: 'https://docs.morpho.org/learn/concepts/flashloans/', readAtPt: '2026-12-24 05:06:44 PST' },
        side: 'lender',
        recipient: 'Morpho docs team',
        at: AT,
      },
      {
        ledgerPath,
        draftDir,
        now: () => AT,
        sendAlert: async () => {
          alertCount += 1;
        },
      },
    );
    assert.equal(result.reported, true);
    assert.equal(result.alertOk, true);
    assert.equal(alertCount, 1);
    assert.ok(result.draftPath !== undefined);
    assert.equal(result.draftPath, join(draftDir, `morpho-blue-flash-fee-${ptDate(AT)}.md`));
    assert.equal(ptDate(AT), '2026-12-25');
    const draft = readFileSync(result.draftPath ?? '', 'utf8');
    assert.match(draft, /DRAFT — NOT SENT\. Needs Chenzo's yes before any send\./);
    assert.match(draft, /To: Morpho docs team/);
    assert.match(draft, /No transaction was sent and no funds moved\./);
    assert.match(draft, /exact flash-loan fee formula/);
    assert.equal(readFileSync(ledgerPath, 'utf8').trim().split('\n').length, 1);
    assert.equal(slug('Morpho Blue flash fee'), 'morpho-blue-flash-fee');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a failed alert still keeps the ledger and the draft and reports alertOk false with the reason', async () => {
  const dir = tempDir();
  try {
    const ledgerPath = join(dir, 'ledger.jsonl');
    const draftDir = join(dir, 'drafts');
    const result = await reportPastAutoHeal(
      {
        name: 'Euler V2 flash fee',
        rule: 'restart_keeper',
        code: 'death_loop',
        message: 'ntfy is down and the restart loop stopped',
        evidence: { restarts: 4 },
        side: 'lender',
        at: AT,
      },
      {
        ledgerPath,
        draftDir,
        now: () => AT,
        sendAlert: async () => {
          throw new Error('ntfy rejected the message: HTTP 503');
        },
      },
    );
    assert.equal(result.reported, true);
    assert.equal(result.alertOk, false);
    assert.match(result.alertError ?? '', /HTTP 503/);
    assert.equal(readFileSync(ledgerPath, 'utf8').trim().split('\n').length, 1);
    assert.ok(result.draftPath !== undefined);
    assert.equal(existsSync(result.draftPath ?? ''), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('an empty name or rule is refused loudly and writes nothing', async () => {
  const dir = tempDir();
  try {
    const ledgerPath = join(dir, 'ledger.jsonl');
    await assert.rejects(
      reportPastAutoHeal(
        {
          name: '   ',
          rule: 'restart_keeper',
          code: 'death_loop',
          message: 'x',
          evidence: {},
          side: 'chenzo',
        },
        { ledgerPath, draftDir: join(dir, 'drafts'), sendAlert: async () => undefined },
      ),
      /name is required/,
    );
    assert.equal(existsSync(ledgerPath), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('a secret-like evidence value is redacted in the line, ledger and alert', async () => {
  const dir = tempDir();
  try {
    const secret = 'sk_test_supersecretvalue123456';
    const rawUrl = `https://eth.drpc.org/v2/abcdefghijklmnopqrstuvwxyz123456?api_key=${secret}`;
    let seen = '';
    const result = await reportPastAutoHeal(
      {
        name: 'redaction check',
        rule: 'switch_rpc',
        code: 'fallback_bounce',
        message: `a call failed on ${rawUrl}`,
        evidence: { detail: `endpoint ${rawUrl}` },
        side: 'chenzo',
        at: AT,
      },
      {
        ledgerPath: join(dir, 'ledger.jsonl'),
        draftDir: join(dir, 'drafts'),
        now: () => AT,
        sendAlert: async (event) => {
          seen = event.message;
        },
      },
    );
    assert.equal(result.line.includes(secret), false);
    assert.equal(seen.includes(secret), false);
    const raw = readFileSync(join(dir, 'ledger.jsonl'), 'utf8');
    assert.equal(raw.includes(secret), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
