/**
 * Phone steps audit fixes (2026-12-19).
 *
 * Pins the fixes for docs/audit/phone-steps-audit-2026-12-19.md: the
 * `bash deploy/termux/install.sh` prerequisite before any `keeper` command in
 * every phone doc, the pointer to the tracked docs/PHONE-COMPLETE-STEPS.md,
 * the truthful gate:100 description and its Foundry prerequisite, the corrected
 * RUNBOOK lines, and the 0.005 ETH OPEN-WORK R-MAIN-1 target.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { FINISH_TARGET_ETH, FINISH_TARGET_WEI } from '../src/finish-plan.mjs';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');

const PHONE_DOCS = [
  'docs/PHONE-COMPLETE-STEPS.md',
  'docs/RUNBOOK.md',
  'docs/MAINNET-DEPLOY.md',
  'docs/TERMUX.md',
  'docs/phone-finish.html',
];

test('every phone doc runs bash deploy/termux/install.sh before any keeper command', () => {
  for (const file of PHONE_DOCS) {
    const text = read(file);
    const installIndex = text.indexOf('bash deploy/termux/install.sh');
    assert.ok(installIndex >= 0, `${file} must name bash deploy/termux/install.sh`);
    const firstKeeper = /\bkeeper (?:status|live|logs|start|stop|help|guide)\b/.exec(text);
    assert.ok(firstKeeper !== null, `${file} must name a keeper command`);
    assert.ok(
      installIndex < (firstKeeper?.index ?? -1),
      `${file}: bash deploy/termux/install.sh must come before the first keeper command (${firstKeeper?.[0] ?? ''})`,
    );
  }
});

test('phone docs point at the tracked docs/PHONE-COMPLETE-STEPS.md so no file is missing', () => {
  const tracked = read('docs/PHONE-COMPLETE-STEPS.md');
  assert.match(tracked, /^# Phone complete steps/m, 'the tracked phone guide must exist at docs/PHONE-COMPLETE-STEPS.md');
  assert.ok(
    tracked.includes('`docs/PHONE-COMPLETE-STEPS.md`'),
    'docs/PHONE-COMPLETE-STEPS.md must name its own tracked path',
  );
  for (const file of PHONE_DOCS) {
    const text = read(file);
    assert.ok(text.includes('PHONE-COMPLETE-STEPS.md'), `${file} must point at the tracked PHONE-COMPLETE-STEPS.md guide`);
  }
  const audit = read('docs/audit/phone-steps-audit-2026-12-19.md');
  assert.ok(audit.includes('docs/PHONE-COMPLETE-STEPS.md'), 'the audit fix record must point at the tracked guide');
});

test('gate:100 docs are honest about writes and signer reads and name the Foundry prerequisite', () => {
  const phone = read('docs/PHONE-COMPLETE-STEPS.md');
  const phoneGate = /## 100\/100 gate command[\s\S]*?(?=\n## |$)/.exec(phone)?.[0] ?? '';
  const runbook = read('docs/RUNBOOK.md');
  const runbookGate =
    runbook
      .split('\n')
      .find((line) => line.includes('`npm run gate:100`')) ?? '';
  assert.ok(phoneGate.length > 0, 'docs/PHONE-COMPLETE-STEPS.md must keep the 100/100 gate section');
  assert.ok(runbookGate.length > 0, 'docs/RUNBOOK.md must keep the npm run gate:100 description');
  for (const [file, text] of [
    ['docs/PHONE-COMPLETE-STEPS.md', phoneGate],
    ['docs/RUNBOOK.md', runbookGate],
  ] as const) {
    assert.equal(
      /reads no key and writes no file/.test(text),
      false,
      `${file} must not claim gate:100 reads no key and writes no file`,
    );
    assert.equal(
      /read-only 100\/100 gate/.test(text),
      false,
      `${file} must not call gate:100 read-only`,
    );
    assert.match(text, /writes build and test artifacts/, `${file} must say full verify writes build and test artifacts`);
    assert.match(text, /loaded signer in memory/, `${file} must say preflight may read a loaded signer in memory`);
    assert.match(text, /first error line/, `${file} must say a verify failure prints its first error line`);
    assert.match(text, /Foundry/, `${file} must name the Foundry prerequisite before gate:100`);
  }
});

test('RUNBOOK fixes from the phone steps audit', () => {
  const runbook = read('docs/RUNBOOK.md');
  assert.ok(
    runbook.includes('RPC_URL=https://ethereum-rpc.publicnode.com DRY_RUN=1 npm run finish:mainnet'),
    'RUNBOOK must show the finish:mainnet dry-run command with RPC_URL',
  );
  assert.ok(
    runbook.includes('RPC_URL=https://ethereum-rpc.publicnode.com LIVE=1 npm run finish:mainnet'),
    'RUNBOOK must show the finish:mainnet live command with RPC_URL',
  );
  assert.ok(runbook.includes('needs `RPC_URL`'), 'RUNBOOK must say finish:mainnet needs RPC_URL');
  assert.equal(runbook.includes('Nothing has run on chain 1 yet.'), false, 'RUNBOOK must not say nothing has run on chain 1');
  assert.ok(
    runbook.includes('The keeper has not sent a liquidation transaction on chain 1 yet.'),
    'RUNBOOK must say the keeper has not sent a liquidation transaction on chain 1 yet',
  );
  assert.equal(runbook.includes('Three files in `deploy/termux/`'), false, 'RUNBOOK must not count three files when the table lists four');
  assert.ok(runbook.includes('Four files in `deploy/termux/`'), 'RUNBOOK must say four files in deploy/termux/');
  assert.ok(
    runbook.includes('runs `keeper live` when `state/keeper-mode` is `live`, otherwise `keeper start`'),
    'RUNBOOK must describe the supervisor live restart mode',
  );
  const rehearsal = /## First-send rehearsal \(local mainnet fork\)[\s\S]*?(?=\n## |$)/.exec(runbook)?.[0] ?? '';
  assert.ok(rehearsal.includes('PHONE-COMPLETE-STEPS.md'), 'the rehearsal section must point at the tracked phone guide');
  assert.ok(rehearsal.includes('Step 1'), 'the rehearsal section must say it runs after Step 1');
  assert.ok(rehearsal.includes('PASS 40/40'), 'the rehearsal section must require readiness PASS 40/40');
  assert.ok(rehearsal.includes('Foundry') && rehearsal.includes('anvil'), 'the rehearsal section must name Foundry anvil');
});

test('OPEN-WORK R-MAIN-1 names the 0.005 ETH target, not the stale 0.118 or 0.125 ETH', () => {
  const work = JSON.parse(read('OPEN-WORK.json')) as {
    items: Array<{ id: string; title?: string; next?: string }>;
  };
  const item = work.items.find((entry) => entry.id === 'ready-chenzo-r-main-1-fund-the-operator-to-cover');
  assert.ok(item !== undefined, 'OPEN-WORK.json must keep the R-MAIN-1 item');
  const text = `${item.title ?? ''}\n${item.next ?? ''}`;
  assert.equal(FINISH_TARGET_WEI, 5_000_000_000_000_000n, 'the shared finish target must stay 0.005 ETH in wei');
  assert.equal(FINISH_TARGET_ETH, '0.005', 'the shared finish target must stay 0.005 ETH');
  assert.ok(text.includes(`${FINISH_TARGET_ETH} ETH`), 'R-MAIN-1 must name the 0.005 ETH target');
  assert.ok(text.includes(`${FINISH_TARGET_WEI} wei`), 'R-MAIN-1 must name the exact 5000000000000000 wei target');
  assert.equal(/0\.118|0\.125/.test(text), false, 'R-MAIN-1 must not keep the stale 0.118 or 0.125 ETH numbers');
});
