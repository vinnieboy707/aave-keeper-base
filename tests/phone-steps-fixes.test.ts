// PURPOSE: Test file that checks phone steps fixes.test for aave-keeper-base.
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
import { readdirSync, readFileSync } from 'node:fs';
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

const ONBOARDING = 'docs/onboarding.html';
const ONBOARDING_SECRET_NAMES = [
  'ETHERSCAN_API_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'SUPABASE_ACCESS_TOKEN',
  'KEEPER_WEBHOOK_URL',
  'KEEPER_WEBHOOK_TOKEN',
  'KEEPER_TOKEN',
  'CLOUDFLARE_API_TOKEN',
  'CLOUDFLARE_ACC_ID',
  'GEMINI_API_KEY',
  'BRAIN_TOKEN',
  'ONEINCH_API',
  'UNISWAP_API_KEY',
  'ARB_ONE_RPC',
  'SOL_RPC',
  'NODECLOUD_STAT_API',
  'NODECLOUD_KEYS_API',
  'NODECORE_API',
  'OPERATER_OF_KEEPER_PRIVATE_KEY',
  'RELAY_TOKEN',
];

function decodeEntities(text: string): string {
  return text
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
}

interface OnboardingCard {
  id: string;
  body: string;
}

function onboardingCards(html: string): OnboardingCard[] {
  return [...html.matchAll(/<article class="card" data-card="([^"]+)"[^>]*>([\s\S]*?)<\/article>/g)].map((match) => ({
    id: match[1] ?? '',
    body: match[2] ?? '',
  }));
}

function onboardingCommands(html: string): Array<{ id: string; text: string }> {
  return [...html.matchAll(/<code class="command" id="([^"]+)">([\s\S]*?)<\/code>/g)].map((match) => ({
    id: match[1] ?? '',
    text: decodeEntities(match[2] ?? ''),
  }));
}

/** Proves the HTML tag stream is balanced, ignoring script/style bodies and comments. */
function assertBalancedHtml(html: string): void {
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, '');
  const flattened = withoutComments
    .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '<script></script>')
    .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '<style></style>');
  const voidTags = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'param', 'source', 'track', 'wbr']);
  const stack: string[] = [];
  for (const match of flattened.matchAll(/<\/?([a-zA-Z][a-zA-Z0-9-]*)(?:\s[^<>]*?)?\/?>/g)) {
    const whole = match[0];
    const name = (match[1] ?? '').toLowerCase();
    if (name === '!doctype' || whole.endsWith('/>') || voidTags.has(name)) continue;
    if (whole.startsWith('</')) {
      const open = stack.pop();
      assert.equal(open, name, `onboarding HTML closes </${name}> but the open tag was <${open ?? 'none'}>`);
    } else {
      stack.push(name);
    }
  }
  assert.deepEqual(stack, [], `onboarding HTML has unclosed tags: ${stack.join(', ')}`);
}

test('docs/onboarding.html parses and names the owner page title', () => {
  const html = read(ONBOARDING);
  assert.match(html, /^<!doctype html>/i, 'the page must start with a doctype');
  assert.match(html, /<html lang="en">[\s\S]*<\/html>\s*$/, 'the page must close its html element');
  assert.match(html, /<title>Owner onboarding: the tasks only you can do<\/title>/, 'the page title must be the owner onboarding title');
  assert.match(html, /<h1>Owner onboarding: the tasks only you can do<\/h1>/, 'the page must show the owner onboarding heading');
  assertBalancedHtml(html);
});

test('every onboarding card has a device badge, why it matters, a done-when line and a tick box', () => {
  const html = read(ONBOARDING);
  const cards = onboardingCards(html);
  assert.ok(cards.length >= 20, `the onboarding page must hold the owner cards; found ${cards.length}`);
  const ids = new Set<string>();
  for (const card of cards) {
    assert.ok(card.id.length > 0, 'every card must have a data-card id');
    assert.equal(ids.has(card.id), false, `duplicate onboarding card id ${card.id}`);
    ids.add(card.id);
    const badge = /<span class="badge device-badge" data-device="(PHONE|LAPTOP|WEB)">\1<\/span>/.exec(card.body);
    assert.ok(badge !== null, `${card.id} must have one device badge labelled PHONE, LAPTOP or WEB`);
    assert.match(card.body, /<h3>[^<]+<\/h3>/, `${card.id} must have a short title`);
    assert.match(card.body, /<p class="why">[\s\S]*<strong>Why:<\/strong>[\s\S]*<\/p>/, `${card.id} must say why it matters`);
    assert.match(card.body, /<p class="unlocks">[\s\S]*<strong>What it unlocks:<\/strong>[\s\S]*<\/p>/, `${card.id} must say what it unlocks`);
    assert.match(card.body, /<p class="done-when"><strong>Done when:<\/strong>[\s\S]*<\/p>/, `${card.id} must have a done-when line`);
    assert.match(card.body, new RegExp(`<input type="checkbox" data-tick="${card.id}">`), `${card.id} must have its own tick box`);
  }
  const ticks = [...html.matchAll(/data-tick="([^"]+)"/g)].map((match) => match[1] ?? '');
  assert.equal(ticks.length, cards.length, 'every tick box must belong to exactly one card');
  for (const id of ticks) assert.ok(ids.has(id), `tick box ${id} has no matching card`);
});

test('the onboarding page holds exactly 25 owner cards: the 24 m272 cards plus the Solana SOL_RPC card', () => {
  const cards = onboardingCards(read(ONBOARDING));
  assert.equal(cards.length, 25, `docs/onboarding.html must hold exactly 25 owner cards; found ${cards.length}`);
  assert.ok(cards.some((card) => card.id === 'sol-rpc'), 'the Solana SOL_RPC card (m273) must stay on the page');
});

test('every onboarding command is one line, has no heredoc, no device label inside it and a copy button', () => {
  const html = read(ONBOARDING);
  const cards = onboardingCards(html);
  const commands = onboardingCommands(html);
  assert.ok(commands.length >= 8, `the onboarding page must include the copy-paste commands; found ${commands.length}`);
  const commandIds = new Set<string>();
  for (const command of commands) {
    assert.equal(commandIds.has(command.id), false, `duplicate onboarding command id ${command.id}`);
    commandIds.add(command.id);
    assert.ok(command.text.length > 0, `${command.id} must not be empty`);
    assert.equal(command.text.includes('\n'), false, `${command.id} must be a single line`);
    assert.equal(command.text.includes('\r'), false, `${command.id} must be a single line`);
    assert.equal(command.text.includes('<<'), false, `${command.id} must not use a heredoc`);
    assert.equal(/\\\s*$/.test(command.text), false, `${command.id} must not end with a line continuation`);
    assert.equal(/\b(PHONE|LAPTOP|WEB)\b/.test(command.text), false, `${command.id} must not carry a device label inside the command`);
    assert.match(command.text, /^cd "\$HOME\/aave-keeper-base" && /, `${command.id} must start from the project folder on one line`);
    assert.match(html, new RegExp(`<button type="button" class="copy" data-copy="${command.id}"`), `${command.id} must have a copy button`);
    const card = cards.find((entry) => entry.body.includes(`id="${command.id}"`));
    assert.ok(card !== undefined, `${command.id} must sit inside a card`);
  }
  const copyTargets = [...html.matchAll(/data-copy="([^"]+)"/g)].map((match) => match[1] ?? '');
  for (const target of copyTargets) assert.ok(commandIds.has(target), `copy button points at missing command ${target}`);
});

test('the onboarding page names every owner secret exactly and holds no secret value', () => {
  const html = read(ONBOARDING);
  for (const name of ONBOARDING_SECRET_NAMES) {
    assert.ok(new RegExp(`\\b${name}\\b`).test(html), `docs/onboarding.html must name the secret ${name} exactly`);
  }
  assert.equal(/(?<![0-9a-fA-F])0x[0-9a-fA-F]{64}(?![0-9a-fA-F])/.test(html), false, 'docs/onboarding.html must not hold a 64-hex private key or secret value');
  assert.equal(/(PRIVATE_KEY|KEEPER_WEBHOOK_TOKEN|SUPABASE_SERVICE_ROLE_KEY|RELAY_TOKEN|BRAIN_TOKEN|GEMINI_API_KEY)=\S/.test(html), false, 'docs/onboarding.html must not put a value after a secret name');
});

test('the onboarding page saves ticks in localStorage and shows a progress count', () => {
  const html = read(ONBOARDING);
  assert.match(html, /id="progress-count"[^>]*>0 of \d+ done<\/span>/, 'the page must show a progress count at the top');
  assert.ok(html.includes('localStorage'), 'the page must save tick state in localStorage');
  assert.ok(html.includes('aave-keeper-owner-onboarding-v1'), 'the page must use one named localStorage key');
  assert.ok(html.includes('data-tick'), 'the page script must read the card tick boxes');
  assert.ok(html.includes('button.copy'), 'the page script must wire the copy buttons');
});

interface InventoryGap {
  rank: number;
  id: string;
  status: string;
  chenzoOnly: boolean;
  name: string;
  gapOrFix: string;
}

const INVENTORY = 'data/codebase-inventory-2026-12-21.json';
/** Extra rows the m278 record names blocked on Chenzo: the RouteExecutor cluster and the eight fork tests. */
const EXTRA_CHENZO_BLOCKED_IDS = [
  'workflows-0486',
  'modules-0367',
  'vocabulary-0794',
  'documentation-0059',
  'documentation-0060',
  'modules-0270',
  'modules-0381',
  'modules-0382',
  'modules-0409',
  'modules-0454',
  'tests-0725',
  'tests-0726',
  'tests-0727',
  'tests-0728',
  'tests-0729',
  'tests-0730',
  'tests-0731',
  'tests-0732',
] as const;

interface AuditSnapshotRow {
  rank: number;
  id: string;
  status: string;
  chenzoOnly: boolean;
  cards: string[];
}

interface AuditSnapshot {
  source: string;
  open: number;
  total: number;
  blocked: number;
  ownerTasks: number;
  rows: AuditSnapshotRow[];
}

function onboardingSnapshot(html: string): AuditSnapshot {
  const match = /<script type="application\/json" id="audit-snapshot">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(match !== null, `docs/onboarding.html must embed the audit snapshot from ${INVENTORY}`);
  return JSON.parse(match[1] ?? '{}') as AuditSnapshot;
}

function cardGapIds(html: string): Map<string, string[]> {
  const map = new Map<string, string[]>();
  for (const match of html.matchAll(/<article class="card" data-card="([^"]+)"[^>]*data-gaps="([^"]+)"[^>]*>/g)) {
    const cardId = match[1] ?? '';
    for (const id of (match[2] ?? '').split(/\s+/).filter((entry) => entry.length > 0)) {
      map.set(id, [...(map.get(id) ?? []), cardId]);
    }
  }
  return map;
}

test('the onboarding page audit snapshot matches the inventory and every Chenzo-blocked row has a card', () => {
  const html = read(ONBOARDING);
  const inventory = JSON.parse(read(INVENTORY)) as { gaps: InventoryGap[] };
  const open = inventory.gaps.filter((gap) => gap.status !== 'CLOSED');
  const snapshot = onboardingSnapshot(html);
  const cards = onboardingCards(html);
  const byGap = cardGapIds(html);

  assert.equal(snapshot.source, INVENTORY, 'the snapshot must name the inventory file it came from');
  assert.equal(snapshot.open, open.length, 'the page open gap count must equal the inventory file');
  assert.equal(snapshot.total, inventory.gaps.length, 'the page total gap count must equal the inventory file');
  assert.equal(snapshot.ownerTasks, cards.length, 'the page owner task count must equal the number of cards');
  assert.deepEqual(
    snapshot.rows.map((row) => row.id),
    open.map((gap) => gap.id),
    'the audit snapshot rows must list every open gap in rank order',
  );
  for (const row of snapshot.rows) {
    const gap = open.find((entry) => entry.id === row.id);
    assert.ok(gap !== undefined, `snapshot row ${row.id} is not an open gap`);
    assert.equal(row.rank, gap.rank, `${row.id} rank drifted`);
    assert.equal(row.status, gap.status, `${row.id} status drifted`);
    assert.equal(row.chenzoOnly, gap.chenzoOnly, `${row.id} Chenzo-only flag drifted`);
    assert.deepEqual(row.cards, byGap.get(row.id) ?? [], `${row.id} card list drifted from the cards`);
  }
  for (const gap of open) {
    if (gap.chenzoOnly) {
      assert.ok(
        (byGap.get(gap.id) ?? []).length > 0,
        `Chenzo-only inventory row ${gap.id} (rank ${gap.rank}) has no card on the onboarding page`,
      );
    }
  }
  for (const id of EXTRA_CHENZO_BLOCKED_IDS) {
    const gap = open.find((entry) => entry.id === id);
    assert.ok(gap !== undefined, `blocked row ${id} must still be open in the inventory`);
    assert.ok((byGap.get(id) ?? []).length > 0, `blocked row ${id} has no card on the onboarding page`);
  }
  const openIds = new Set(open.map((gap) => gap.id));
  for (const id of byGap.keys()) {
    assert.ok(openIds.has(id), `card data-gaps names ${id}, which is not an open inventory gap`);
  }
  const expectedBlocked = open.filter((gap) => gap.chenzoOnly).length + EXTRA_CHENZO_BLOCKED_IDS.length;
  assert.equal(snapshot.blocked, expectedBlocked, 'the page blocked row count must equal the Chenzo-only rows plus the named blocked rows');
  assert.match(
    html,
    new RegExp(`id="audit-counts"[^>]*>${open.length} of ${inventory.gaps.length}<`),
    'the page must show the open gap count as "N of M" from the audit',
  );
  assert.match(html, new RegExp(`id="audit-blocked"[^>]*>${expectedBlocked}<`), 'the page must show the blocked row count');
  assert.match(html, new RegExp(`id="owner-task-count"[^>]*>${cards.length}<`), 'the page must show the number of owner tasks on the page');
  assert.match(html, new RegExp(`id="progress-count"[^>]*>0 of ${cards.length} done<`), 'the progress counter must start at zero of the owner task count');
});

function repoSourceCorpus(): string {
  const roots = ['src', 'scripts', 'cloud-brain', 'deploy', 'contracts', '.github'];
  const skip = new Set(['node_modules', 'build', 'out', 'cache', '.git', 'state', 'logs']);
  const parts: string[] = [read('.env.example')];
  const walk = (dir: string): void => {
    for (const entry of readdirSync(join(ROOT, dir), { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) walk(rel);
      else if (/\.(ts|mjs|js|cjs|json|toml|sol|ya?ml|md|example)$/.test(entry.name)) {
        parts.push(readFileSync(join(ROOT, rel), 'utf8'));
      }
    }
  };
  for (const root of roots) walk(root);
  return parts.join('\n');
}

const OWNER_SECRET_DOCUMENT_LABELS = new Set(['OPERATER_OF_KEEPER_PRIVATE_KEY']);

test('every secret name on an onboarding card is a name the repo reads, and aliases are named', () => {
  const html = read(ONBOARDING);
  const cards = onboardingCards(html);
  const corpus = repoSourceCorpus();
  const failures: string[] = [];
  for (const card of cards) {
    const body = decodeEntities(card.body);
    for (const match of body.matchAll(/\b[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+\b/g)) {
      const name = match[0];
      if (OWNER_SECRET_DOCUMENT_LABELS.has(name)) continue;
      if (!corpus.includes(name)) failures.push(`${card.id}: ${name}`);
    }
  }
  assert.deepEqual(
    failures,
    [],
    `onboarding cards name secret-like names the repo never reads: ${failures.join(', ')}`,
  );
  assert.ok(
    /OPERATER_OF_KEEPER_PRIVATE_KEY<\/code> \(not a repo env name/.test(html),
    'the page must say the owner-list label OPERATER_OF_KEEPER_PRIVATE_KEY is not a repo env name',
  );
  for (const [a, b] of [
    ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'],
    ['SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEY'],
    ['KEEPER_WEBHOOK_TOKEN', 'KEEPER_TOKEN'],
    ['FORK_RPC_URL', 'FORK_RPC_URL_BASE'],
  ] as const) {
    assert.ok(html.includes(a) && html.includes(b), `the page must name both ${a} and its alias ${b}`);
  }
  assert.ok(html.includes('PRIVATE_KEY'), 'the page must name PRIVATE_KEY, the repo env name for the raw keeper key');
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
