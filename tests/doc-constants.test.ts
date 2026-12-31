// PURPOSE: Test file that checks doc constants.test for aave-keeper-base.
/**
 * The doc-constant guard, proven both ways on fixtures.
 *
 * The rule: a number a page states and the number the code enforces are one fact.
 * A page that said 2,500 USD while policy.json enforced 5,000,000 was read by an
 * operator as a cap that did not exist, and no gate noticed.
 *
 * Three fixtures, each a real repository in a temporary directory:
 *
 *   1. a drifted pair must exit 1 and name the page, the claim and both values;
 *   2. a matching pair must exit 0, so the rule is not just "always fail";
 *   3. a claim the page no longer states must exit 1, because a register row that
 *      matches nothing is coverage that has silently gone away.
 *
 * The last test runs the same guard on this repository, which is the only proof
 * that the shipped register is true today.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { formatEther } from 'viem';
import {
  FINISH_CONTRACT,
  FINISH_MAX_SEND_WEI,
  FINISH_OPERATOR,
  FINISH_OWNER,
  FINISH_TARGET_WEI,
  FINISH_TRANSFER_GAS,
  planFunding,
} from '../src/finish-plan.mjs';
import { FINISH_WEBHOOK_URL } from '../src/phone-finish.js';
import { signerFloorWei } from '../src/phone-command.js';
import {
  keeperAuthorisedRow,
  keeperFundedRow,
  ownerSeparatedRow,
  signerIsOperatorRow,
  signerKeyRow,
} from '../src/readiness.js';

const GATE = fileURLToPath(new URL('../scripts/doc-constants-check.mjs', import.meta.url));
const DOCS_GATE = fileURLToPath(new URL('../scripts/docs-check.mjs', import.meta.url));
const INDEX_GATE = fileURLToPath(new URL('../scripts/index-check.mjs', import.meta.url));
const STATUS_GATE = fileURLToPath(new URL('../scripts/status.mjs', import.meta.url));
const COMMAND_GATE = fileURLToPath(new URL('../scripts/command-line-check.mjs', import.meta.url));
const ROOT = fileURLToPath(new URL('..', import.meta.url));

/** A repository with one page, one policy file and one claim about each other. */
function repository(documented: string, enforced: number, page = 'docs/CLAIM.md'): string {
  const dir = mkdtempSync(join(tmpdir(), 'doc-constants-'));
  mkdirSync(join(dir, 'docs'), { recursive: true });
  mkdirSync(join(dir, 'data'), { recursive: true });
  writeFileSync(join(dir, 'docs', 'CLAIM.md'), `# Claim\n\nThe cap is \`${documented}\` USD.\n`);
  writeFileSync(join(dir, 'policy.json'), `${JSON.stringify({ maxCapUsd: enforced }, null, 2)}\n`);
  writeFileSync(
    join(dir, 'data', 'doc-claims.json'),
    `${JSON.stringify(
      {
        version: 1,
        claims: [
          {
            doc: page,
            claim: 'the cap',
            pattern: 'The cap is `([^`]*)` USD',
            source: 'policy:maxCapUsd',
          },
        ],
      },
      null,
      2,
    )}\n`,
  );
  return dir;
}

function run(cwd: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [GATE], { cwd, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

test('a documented number that drifted from the policy fails the gate', () => {
  const { status, output } = run(repository('2500', 5_000_000));

  assert.equal(status, 1, 'a drifted pair must fail, not warn');
  assert.match(output, /1 doc constant violation/);
  assert.match(output, /docs\/CLAIM\.md: claim "the cap" says 2500; policy:maxCapUsd says 5000000/);
});

test('the same number on both sides passes', () => {
  const { status, output } = run(repository('5000000', 5_000_000));

  assert.equal(status, 0, output);
  assert.match(output, /constants OK: 1 claims in 1 documents/);
});

test('a claim the page no longer states fails the gate', () => {
  const dir = repository('5000000', 5_000_000);
  writeFileSync(join(dir, 'docs', 'CLAIM.md'), '# Claim\n\nThe cap is gone.\n');
  const { status, output } = run(dir);

  assert.equal(status, 1, 'a pattern that matches nothing is lost coverage');
  assert.match(output, /claim "the cap" is not found/);
});

test('this repository passes its own doc-constant guard', () => {
  const { status, output } = run(ROOT);
  assert.equal(status, 0, output);
});

function policyDocument(omitRollbackFor?: number): string {
  const steps = [
    {
      number: 0,
      line: '0. Run the preflight check — reads only.',
      rollback: '   Rollback: none; this step is read-only.',
    },
    {
      number: 1,
      line: '1. Deploy the contract — sends one transaction.',
      rollback: '   Rollback: pause the contract and revoke the operator.',
    },
  ];
  const lines = ['# Policy', '', '## Deploying the flash liquidator', '', '### Steps', ''];
  for (const step of steps) {
    lines.push(step.line);
    if (step.number !== omitRollbackFor) lines.push(step.rollback);
  }
  return `${lines.join('\n')}\n`;
}

const KEEPER_COMMANDS = ['status', 'start', 'stop', 'live', 'rotate-operator', 'allow-paths', 'save-owner-keystore', 'logs'];
const commandList = (): string => KEEPER_COMMANDS.map((command) => `\`keeper ${command}\``).join(' ');

/** A minimal repository for the docs gate, with one closed and one open finding. */
function docsRepository(resolution: string): string {
  const dir = mkdtempSync(join(tmpdir(), 'docs-check-'));
  mkdirSync(join(dir, 'docs'), { recursive: true });
  mkdirSync(join(dir, 'src'), { recursive: true });
  writeFileSync(join(dir, 'README.md'), '# Readme\n');
  writeFileSync(join(dir, 'package.json'), '{"scripts":{}}\n');
  writeFileSync(
    join(dir, 'src', 'phone-command.ts'),
    `export type KeeperSubcommand =\n${KEEPER_COMMANDS.map((command) => `  | '${command}'`).join('\n')};\n`,
  );
  writeFileSync(join(dir, 'docs', 'INDEX.md'), '# Index\n\n[AUDIT-RESOLUTION.md](AUDIT-RESOLUTION.md) [POLICY.md](POLICY.md)\n');
  writeFileSync(join(dir, 'docs', 'POLICY.md'), policyDocument());
  writeFileSync(
    join(dir, 'docs', 'RUNBOOK.md'),
    `# Runbook\n\n\`deploy/termux/install-autostart.sh\` \`deploy/termux/keeper-supervisor.sh\` \`deploy/termux/install-boot.sh\` \`src/keeper-repair.ts\`\n\n${commandList()}\n`,
  );
  writeFileSync(join(dir, 'docs', 'CHANGELOG.md'), `# Changelog\n\n${commandList()}\n`);
  writeFileSync(
    join(dir, 'docs', 'AUDIT-CANONICAL-537f581.md'),
    [
      '# Canonical audit',
      '',
      '| ID | Severity | Finding | Pinned by |',
      '| --- | --- | --- | --- |',
      '| H-1 | High, **closed** | The closed finding | `testA` |',
      '| M-1 | Medium | The open finding | `testB` |',
      '',
    ].join('\n'),
  );
  writeFileSync(
    join(dir, 'docs', 'AUDIT-FIVE-PROPERTIES.md'),
    [
      '# Five properties',
      '',
      '| # | Severity | Risk | Fix |',
      '| --- | --- | --- | --- |',
      '| F2 | High | The open risk | Deploy |',
      '',
    ].join('\n'),
  );
  writeFileSync(join(dir, 'docs', 'AUDIT-RESOLUTION.md'), resolution);
  return dir;
}

function runDocs(cwd: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [DOCS_GATE], { cwd, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

function runCommands(cwd: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [COMMAND_GATE], { cwd, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

const resolutionPage = (rows: string): string => [
  '# Audit resolution',
  '',
  '| ID | Source line | Status | Fix or owner needed |',
  '| --- | --- | --- | --- |',
  rows,
  '',
].join('\n');

test('a closed finding listed as open fails the docs gate', () => {
  const { status, output } = runDocs(
    docsRepository(resolutionPage('| H-1 | `docs/AUDIT-CANONICAL-537f581.md:243` | Open | Owner |')),
  );

  assert.equal(status, 1, 'a closed finding on the page must fail, not warn');
  assert.match(output, /docs\/AUDIT-RESOLUTION\.md:5: finding H-1 is already closed/);
});

test('a finding marked closed in the resolution page cannot also be listed open', () => {
  const page = [
    '# Audit resolution',
    '',
    '## Closed findings',
    '',
    '| ID | Source line | Closed by |',
    '| --- | --- | --- |',
    '| P-B | `docs/AUDIT-FIVE-PROPERTIES.md:42` | Closed by test |',
    '',
    '## Five properties audit',
    '',
    '| ID | Source line | Status | Fix or owner needed |',
    '| --- | --- | --- | --- |',
    '| P-B | `docs/AUDIT-FIVE-PROPERTIES.md:42` | Open | None |',
    '',
  ].join('\n');
  const { status, output } = runDocs(docsRepository(page));

  assert.equal(status, 1, 'a finding marked closed and listed open must fail, not warn');
  assert.match(output, /docs\/AUDIT-RESOLUTION\.md:13: finding P-B is marked closed and must not be listed as open/);
});

test('a resolution page with only open findings passes the docs gate', () => {
  const { status, output } = runDocs(
    docsRepository(
      resolutionPage(
        [
          '| M-1 | `docs/AUDIT-CANONICAL-537f581.md:244` | Open | Owner |',
          '| F2 | `docs/AUDIT-FIVE-PROPERTIES.md:70` | Open | Deploy |',
        ].join('\n'),
      ),
    ),
  );

  assert.equal(status, 0, output);
  assert.match(output, /docs OK/);
});

test('a runbook that omits a phone persistence file fails the docs gate', () => {
  const dir = docsRepository(resolutionPage('| M-1 | `docs/AUDIT-CANONICAL-537f581.md:244` | Open | Owner |'));
  writeFileSync(join(dir, 'docs', 'RUNBOOK.md'), '# Runbook\n\n`deploy/termux/install-autostart.sh`\n');
  const { status, output } = runDocs(dir);

  assert.equal(status, 1, 'a missing runbook file name must fail, not warn');
  assert.match(output, /docs\/RUNBOOK\.md:1: does not name deploy\/termux\/keeper-supervisor\.sh/);
});

test('a deploy step with a missing rollback line fails the docs gate', () => {
  const dir = docsRepository(resolutionPage('| M-1 | `docs/AUDIT-CANONICAL-537f581.md:244` | Open | Owner |'));
  const green = runDocs(dir);
  assert.equal(green.status, 0, green.output);

  writeFileSync(join(dir, 'docs', 'POLICY.md'), policyDocument(1));
  const { status, output } = runDocs(dir);
  assert.equal(status, 1, 'a deploy step without a rollback line must fail, not warn');
  assert.match(output, /docs\/POLICY\.md:9: deploy step 1 has no Rollback: line/);
});

test('a keeper command missing from the runbook or changelog fails the docs gate', () => {
  const resolution = resolutionPage('| M-1 | `docs/AUDIT-CANONICAL-537f581.md:244` | Open | Owner |');
  const missingRunbook = docsRepository(resolution);
  const runbookPath = join(missingRunbook, 'docs', 'RUNBOOK.md');
  writeFileSync(runbookPath, readFileSync(runbookPath, 'utf8').replace('`keeper logs`', ''));
  const fromRunbook = runDocs(missingRunbook);
  assert.equal(fromRunbook.status, 1, 'a command missing from the runbook must fail');
  assert.match(fromRunbook.output, /docs\/RUNBOOK\.md:1: does not document `keeper logs`/);

  const missingChangelog = docsRepository(resolution);
  const changelogPath = join(missingChangelog, 'docs', 'CHANGELOG.md');
  writeFileSync(changelogPath, readFileSync(changelogPath, 'utf8').replace('`keeper live`', ''));
  const fromChangelog = runDocs(missingChangelog);
  assert.equal(fromChangelog.status, 1, 'a command missing from the changelog must fail');
  assert.match(fromChangelog.output, /docs\/CHANGELOG\.md:1: does not document `keeper live`/);
});

test('an npm script missing from the runbook fails the docs gate', () => {
  const dir = docsRepository(resolutionPage('| M-1 | `docs/AUDIT-CANONICAL-537f581.md:244` | Open | Owner |'));
  const packagePath = join(dir, 'package.json');
  const manifest = JSON.parse(readFileSync(packagePath, 'utf8')) as { scripts: Record<string, string> };
  manifest.scripts['probe:missing-from-runbook'] = 'node -e "process.exit(1)"';
  writeFileSync(packagePath, `${JSON.stringify(manifest)}\n`);
  const { status, output } = runDocs(dir);

  assert.equal(status, 1, 'an npm script missing from the runbook must fail, not warn');
  assert.match(output, /docs\/RUNBOOK\.md:1: does not name npm script `probe:missing-from-runbook`/);
});

test('this repository passes its own docs gate', () => {
  const { status, output } = runDocs(ROOT);
  assert.equal(status, 0, output);
});

/** A minimal repository for the INDEX coverage gate: one audit doc and one profit doc, both listed. */
function indexRepository(
  index = '# Index\n\n[AUDIT.md](AUDIT.md) [audit/a.md](audit/a.md) [profit/p.md](profit/p.md)\n',
): string {
  const dir = mkdtempSync(join(tmpdir(), 'index-check-'));
  mkdirSync(join(dir, 'docs', 'audit'), { recursive: true });
  mkdirSync(join(dir, 'docs', 'profit'), { recursive: true });
  writeFileSync(join(dir, 'docs', 'AUDIT.md'), '# Audit\n');
  writeFileSync(join(dir, 'docs', 'audit', 'a.md'), '# Audit a\n');
  writeFileSync(join(dir, 'docs', 'profit', 'p.md'), '# Profit p\n');
  writeFileSync(join(dir, 'docs', 'INDEX.md'), index);
  return dir;
}

function runIndex(cwd: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [INDEX_GATE], { cwd, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

test('an INDEX entry pointing at a missing file fails the index check', () => {
  const dir = indexRepository('# Index\n\n[AUDIT.md](AUDIT.md) [audit/a.md](audit/a.md) [profit/p.md](profit/p.md) [missing.md](missing.md)\n');
  const { status, output } = runIndex(dir);

  assert.equal(status, 1, 'a missing INDEX target must fail, not warn');
  assert.match(output, /docs\/INDEX\.md:3: entry "missing\.md" points at a file that does not exist \(docs\/missing\.md\)/);
});

test('an audit or profit doc missing from INDEX fails the index check', () => {
  const dir = indexRepository();
  writeFileSync(join(dir, 'docs', 'audit', 'unlisted.md'), '# Unlisted audit\n');
  writeFileSync(join(dir, 'docs', 'profit', 'unlisted.md'), '# Unlisted profit\n');
  const { status, output } = runIndex(dir);

  assert.equal(status, 1, 'an unlisted audit or profit doc must fail, not warn');
  assert.match(output, /docs\/audit\/unlisted\.md is not listed in docs\/INDEX\.md/);
  assert.match(output, /docs\/profit\/unlisted\.md is not listed in docs\/INDEX\.md/);
});

test('a complete INDEX passes the index check, and this repository passes its own', () => {
  const fixture = runIndex(indexRepository());
  assert.equal(fixture.status, 0, fixture.output);
  assert.match(fixture.output, /docs index OK: 3 entry\(ies\) resolve, 2 audit\/profit doc\(s\) listed/);
  const { status, output } = runIndex(ROOT);
  assert.equal(status, 0, output);
});

test('a top-level doc missing from INDEX fails the index check, then passes when listed', () => {
  const dir = indexRepository();
  writeFileSync(join(dir, 'docs', 'EXTRA.md'), '# Extra\n');
  const red = runIndex(dir);
  assert.equal(red.status, 1, 'an unlisted top-level doc must fail, not warn');
  assert.match(red.output, /docs\/EXTRA\.md is not listed in docs\/INDEX\.md/);
  writeFileSync(
    join(dir, 'docs', 'INDEX.md'),
    '# Index\n\n[AUDIT.md](AUDIT.md) [audit/a.md](audit/a.md) [profit/p.md](profit/p.md) [EXTRA.md](EXTRA.md)\n',
  );
  const green = runIndex(dir);
  assert.equal(green.status, 0, green.output);
});

function runStatus(args: string[]): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [STATUS_GATE, ...args], { cwd: ROOT, encoding: 'utf8' });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

test('the status page matches its script, and a changed copy fails the status check', () => {
  const dir = mkdtempSync(join(tmpdir(), 'status-page-'));
  const copy = join(dir, 'STATUS.md');
  writeFileSync(copy, readFileSync(join(ROOT, 'docs', 'STATUS.md'), 'utf8'));
  const same = runStatus(['--check', '--file', copy]);
  assert.equal(same.status, 0, same.output);
  assert.match(same.output, /status page OK/);

  writeFileSync(copy, `${readFileSync(copy, 'utf8')}stale line\n`);
  const changed = runStatus(['--check', '--file', copy]);
  assert.equal(changed.status, 1, 'a changed STATUS.md must fail the status check');
  assert.match(changed.output, /status page check failed: .* differs from what scripts\/status\.mjs writes at line \d+/);

  const repo = runStatus(['--check']);
  assert.equal(repo.status, 0, repo.output);
  assert.match(repo.output, /status page OK: docs\/STATUS\.md matches scripts\/status\.mjs/);
});

test('the status page has the three headline lines and the one-line finish command, and its script reads no env or network', () => {
  const page = readFileSync(join(ROOT, 'docs', 'STATUS.md'), 'utf8');
  for (const expected of [
    '## Do this first',
    '## The three headline lines',
    '1. **Ready:**',
    '2. **Blocked:**',
    '3. **Your next step:**',
    '## 1. What is ready now',
    '## 2. What is blocked, and who or what unblocks it',
    '## 3. The next thing you must do yourself',
    'LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh',
  ]) {
    assert.ok(page.includes(expected), `docs/STATUS.md must contain ${expected}`);
  }
  assert.ok(page.includes('no money has moved yet'), 'docs/STATUS.md must say plainly that no money has moved yet');
  assert.ok(page.includes('`0` of `97` tracked accounts are at or below'), 'docs/STATUS.md must say plainly that 0 of 97 accounts are at or below health 1.00');
  assert.ok(page.includes('`0` at or below health 1.00'), 'docs/STATUS.md must state the 0 below health 1.00 watch count');
  assert.equal(/[\u2014\u2013]/.test(page), false, 'the status page prose must not use em or en dashes');
  assert.equal(/\b(?:process\.env|fetch\s*\()/.test(readFileSync(join(ROOT, 'scripts', 'status.mjs'), 'utf8')), false, 'scripts/status.mjs must not read env or network');
});

test('the status page leads with Do this first and one single-line finish command', () => {
  const page = readFileSync(join(ROOT, 'docs', 'STATUS.md'), 'utf8');
  const first = page.indexOf('## Do this first');
  const headlines = page.indexOf('## The three headline lines');
  assert.ok(first >= 0, 'docs/STATUS.md must have a Do this first section');
  assert.ok(headlines >= 0, 'docs/STATUS.md must have the headline lines section');
  assert.ok(first < headlines, 'Do this first must come before the headline lines');
  const section = page.slice(first, headlines);
  assert.ok(section.includes('0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f'), 'Do this first must name the live operator address');
  assert.match(section, /loads the live\s+operator key for `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` as the keeper signer/);
  const blocks = [...section.matchAll(/```bash\n([^\n]*)\n```/g)];
  assert.equal(blocks.length, 1, 'Do this first must hold exactly one bash command block');
  const command = blocks[0]?.[1] ?? '';
  assert.ok(command.length > 0, 'Do this first must hold a bash command');
  assert.equal(command.includes('\n'), false, 'the finish command must be on one line');
  assert.equal(command.includes('\\'), false, 'the finish command must have no backslash continuation');
  assert.equal(command.includes('<<'), false, 'the finish command must have no heredoc');
  assert.equal(
    command,
    'cd "$HOME/aave-keeper-base" && git pull --ff-only && LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh && npm run keeper:alive',
  );
  assert.equal((page.match(/^```/gm) ?? []).length, 2, 'the status page must hold exactly one fenced code block');
});

test('the status check is wired as npm run check:status in the verify chain and named in the runbook', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts['status:page'], 'node scripts/status.mjs');
  assert.equal(pkg.scripts['check:status'], 'node scripts/status.mjs --check');
  assert.match(pkg.scripts.verify ?? '', /npm run check:index && npm run check:status &&/);
  const runbook = readFileSync(join(ROOT, 'docs', 'RUNBOOK.md'), 'utf8');
  assert.ok(runbook.includes('npm run check:status'));
  assert.ok(runbook.includes('npm run status:page'));
});

function commandDoc(block: string): string {
  const dir = docsRepository(resolutionPage('| M-1 | `docs/AUDIT-CANONICAL-537f581.md:244` | Open | Owner |'));
  writeFileSync(join(dir, 'docs', 'PHONE-COMPLETE-STEPS.md'), `# Phone complete steps\n\nMachine: BOTH (same command on either)\n${block}\n`);
  return dir;
}

test('a fenced command with a trailing backslash fails the docs gate and names the line', () => {
  const dir = commandDoc('```bash\ncd "$HOME/aave-keeper-base" && keeper logs live \\\n```');
  const { status, output } = runDocs(dir);

  assert.equal(status, 1, 'a backslash continuation in a phone command must fail, not warn');
  assert.match(output, /docs\/PHONE-COMPLETE-STEPS\.md:5: line ends with a backslash continuation/);
});

test('a heredoc or a ! in a phone command fails the command gate; text blocks are ignored', () => {
  const dir = commandDoc(
    [
      '```bash',
      'cat <<EOF > /tmp/notes',
      'cd "$HOME/aave-keeper-base" && keeper live!',
      '```',
      '',
      '```text',
      '! << output is not a command',
      '```',
    ].join('\n'),
  );
  const fromGate = runCommands(dir);
  assert.equal(fromGate.status, 1, 'a heredoc and a ! must fail the command gate');
  assert.match(fromGate.output, /docs\/PHONE-COMPLETE-STEPS\.md:5: heredoc `<<` in a phone command/);
  assert.match(fromGate.output, /docs\/PHONE-COMPLETE-STEPS\.md:6: `!` in a phone command/);
  assert.equal(fromGate.output.includes('PHONE-COMPLETE-STEPS.md:9'), false, 'a text output block is not a command');
  const fromDocs = runDocs(dir);
  assert.equal(fromDocs.status, 1, 'the docs gate calls the phone command check');
  assert.match(fromDocs.output, /docs\/PHONE-COMPLETE-STEPS\.md:5: heredoc `<<`/);
});

test('single-line fenced commands pass the command gate and text blocks do not count', () => {
  const dir = commandDoc(
    [
      '```bash',
      'cd "$HOME/aave-keeper-base" && keeper status',
      '```',
      '',
      '```text',
      '! << output is not a command',
      '```',
    ].join('\n'),
  );
  const { status, output } = runCommands(dir);
  assert.equal(status, 0, output);
  assert.match(output, /phone commands OK: 1 command block\(s\)/);
});

test('this repository has no backslash continuation, heredoc or ! in a fenced command', () => {
  const { status, output } = runCommands(ROOT);
  assert.equal(status, 0, output);
  assert.match(output, /phone commands OK/);
});

test('npm run verify and the docs gate both run the phone command check', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  assert.match(pkg.scripts.verify ?? '', /npm run check:commands/);
  assert.equal(pkg.scripts['check:commands'], 'node scripts/command-line-check.mjs');
  const docsGate = readFileSync(join(ROOT, 'scripts', 'docs-check.mjs'), 'utf8');
  assert.match(docsGate, /checkCommandLines\(docFiles\(ROOT\), ROOT\)/);
});

const PROOF_ONES = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];
const PROOF_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function proofNumberWord(value: number): string {
  if (value === 100) return 'one hundred';
  if (value > 100 && value < 200) return `one hundred ${proofNumberWord(value - 100)}`;
  if (value < 20) return PROOF_ONES[value] ?? String(value);
  const tens = Math.floor(value / 10);
  const ones = value % 10;
  if (tens > 9) return String(value);
  return ones === 0 ? (PROOF_TENS[tens] ?? String(value)) : `${PROOF_TENS[tens]}-${PROOF_ONES[ones]}`;
}

test('docs/phone-finish.html has four ordered steps, real links, one-line commands and no network calls', () => {
  const pagePath = join(ROOT, 'docs', 'phone-finish.html');
  const page = readFileSync(pagePath, 'utf8');
  const stepsDoc = readFileSync(join(ROOT, 'docs', 'PHONE-COMPLETE-STEPS.md'), 'utf8');

  assert.match(
    stepsDoc,
    /\]\(phone-finish\.html\)/,
    'docs/PHONE-COMPLETE-STEPS.md must link to phone-finish.html',
  );

  const owner = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a';
  const operator = '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f';
  const etherscan = `https://etherscan.io/address/${owner}`;
  const dry = 'cd "$HOME/aave-keeper-base" && git pull --ff-only && DRY_RUN=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh';
  const live = 'cd "$HOME/aave-keeper-base" && git pull --ff-only && LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh && npm run keeper:alive';

  for (const needle of [
    owner,
    operator,
    FINISH_CONTRACT,
    '23:08:47 UTC',
    etherscan,
    'href="PHONE-COMPLETE-STEPS.md"',
    'href="READINESS.md"',
  ]) {
    assert.ok(page.includes(needle), `docs/phone-finish.html must contain ${needle}`);
  }
  assert.match(page, /Readiness and <code>keeper live<\/code> need only the 0\.005 ETH floor/, 'the page must state the 0.005 ETH readiness floor');
  assert.ok(page.includes(`<code class="command" id="cmd-finish-dry">${dry}</code>`), 'the one-paste section must carry the exact dry-run finish command on one line');
  assert.ok(page.includes(`<code class="command" id="cmd-finish-live">${live}</code>`), 'the one-paste section must carry the exact live finish command on one line');
  assert.ok(page.includes('<code class="command" id="cmd-step4">cd "$HOME/aave-keeper-base" && keeper live</code>'), 'step 4 must carry the exact keeper live command on one line');

  const expectedTitles = [
    'Load the operator key for 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
    'Fund the operator to 0.005 ETH from owner 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a',
    'Set KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN',
    'Start the keeper in live mode',
  ];
  const stepBlocks = [...page.matchAll(/<section class="step" data-step="(\d+)"[\s\S]*?<\/section>/g)];
  assert.deepEqual(
    stepBlocks.map((match) => match[1]),
    ['1', '2', '3', '4'],
    'docs/phone-finish.html must have four step sections in order',
  );
  stepBlocks.forEach((match, index) => {
    const block = match[0];
    assert.ok(block.includes(`<h2>${expectedTitles[index]}</h2>`), `step ${index + 1} must have its plain-words title`);
    assert.match(block, /<div class="status"/, `step ${index + 1} must have a status box`);
    assert.match(block, /<details>\s*<summary>How<\/summary>/, `step ${index + 1} must have an expandable How section`);
    const copyTarget = /<button type="button" class="copy" data-copy="([^"]+)"/.exec(block);
    assert.ok(copyTarget !== null, `step ${index + 1} must have a copy button`);
    const id = copyTarget[1] ?? '';
    const commandBlock = new RegExp(`<code class="command" id="${id}">([\\s\\S]*?)<\\/code>`).exec(block);
    assert.ok(commandBlock !== null, `step ${index + 1} copy button must point to a command block`);
    const command = (commandBlock[1] ?? '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
    assert.equal(command.includes('\n'), false, `step ${index + 1} command must be one line`);
    assert.equal(command.includes('\r'), false, `step ${index + 1} command must not have CR`);
    assert.equal(/\\\s*$/.test(command), false, `step ${index + 1} command must not end with a backslash`);
    assert.equal(command.includes('<<'), false, `step ${index + 1} command must not use a heredoc`);
    assert.equal(command.includes('!'), false, `step ${index + 1} command must not contain !`);
    assert.match(command, /^cd "\$HOME\/aave-keeper-base" && /, `step ${index + 1} command must start with cd`);
  });

  assert.equal(page.includes('<pre'), false, 'docs/phone-finish.html must not have multi-line pre command blocks');
  assert.equal(/<script[^>]*\bsrc=/.test(page), false, 'docs/phone-finish.html must not load external scripts');
  assert.equal(/<link[^>]*\bhref=/.test(page), false, 'docs/phone-finish.html must not load external stylesheets');
  assert.equal(/<img\b/i.test(page), false, 'docs/phone-finish.html must not load images');
  assert.equal(/\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|EventSource)\s*\(/.test(page), false, 'docs/phone-finish.html must make no network calls');
  assert.equal(/localStorage|sessionStorage|document\.cookie|google-analytics|gtag\(/i.test(page), false, 'docs/phone-finish.html must not track the reader');
  const allowedUrls = new Set([
    `https://etherscan.io/address/${owner}`,
    `https://etherscan.io/address/${operator}`,
    `https://etherscan.io/address/${FINISH_CONTRACT}`,
    'https://ethereum-rpc.publicnode.com',
    FINISH_WEBHOOK_URL,
  ]);
  const urls = [...page.matchAll(/https?:\/\/[^\s"'<>\\]+/g)].map((match) => match[0]);
  for (const url of urls) {
    assert.ok(
      allowedUrls.has(url),
      `docs/phone-finish.html must not load or link another external URL: ${url}`,
    );
  }
});

test('phone finish docs and page match the readiness and finish code constants', () => {
  const page = readFileSync(join(ROOT, 'docs', 'phone-finish.html'), 'utf8');
  const doc = readFileSync(join(ROOT, 'docs', 'PHONE-COMPLETE-STEPS.md'), 'utf8');
  const floorWei = signerFloorWei(undefined);
  assert.equal(floorWei, 5_000_000_000_000_000n, 'the default MIN_SIGNER_ETH floor must be 0.005 ETH');
  assert.equal(formatEther(floorWei), '0.005');

  for (const text of [doc, page]) {
    for (const needle of [
      FINISH_OWNER,
      FINISH_OPERATOR,
      FINISH_CONTRACT,
      FINISH_WEBHOOK_URL,
      `owner-keystore.json`,
      '.config/aave-keeper/secrets.env',
      '0.005 ETH',
      `${FINISH_TARGET_WEI}`,
      `${FINISH_TRANSFER_GAS}`,
    ]) {
      assert.ok(text.includes(needle), `the phone finish docs must contain ${needle}`);
    }
    assert.equal(text.includes('0.125 ETH'), false, 'the phone finish docs must not name the old 0.125 ETH finish target');
  }
  assert.match(doc, /reads `~\/\.config\/aave-keeper\/secrets\.env` before it\s+prompts/);
  assert.ok(
    doc.includes('finish: using saved operator key for 0x7e0E...350f') &&
      doc.includes('finish: using saved relay token') &&
      doc.includes('finish: using saved relay webhook URL'),
    'the phone finish docs must show the three saved-value output lines',
  );
  assert.ok(
    doc.includes('finish: saved relay webhook URL is not valid') &&
      doc.includes('finish: saved operator key is not valid') &&
      doc.includes('export DEPLOY_KEY=...'),
    'the phone finish docs must state the not-valid replacement and exported DEPLOY_KEY cleanup',
  );
  assert.match(doc, /RESET_KEYS=1 LIVE=1 RPC_URL=https:\/\/ethereum-rpc\.publicnode\.com bash deploy\/termux\/finish-mainnet\.sh/);
  assert.match(page, /first reads <code>~\/\.config\/aave-keeper\/secrets\.env<\/code> and reuses a saved operator key/);
  assert.ok(page.includes('RESET_KEYS=1'), 'the phone finish page must name RESET_KEYS=1');

  const finishSource = readFileSync(join(ROOT, 'src', 'phone-finish.ts'), 'utf8');
  const runStart = finishSource.indexOf('export async function runFinishMainnet');
  const runSource = finishSource.slice(runStart);
  const operatorPrompt = runSource.indexOf('Operator private key (hidden; paste or type, then Enter): ');
  const tokenPrompt = runSource.indexOf('Relay keeper token (hidden; paste or type, then Enter): ');
  const ownerPrompt = runSource.indexOf('await readOwnerKeyForSend(deps, secrets)');
  assert.ok(operatorPrompt >= 0 && tokenPrompt > operatorPrompt, 'the finish command must ask for the operator key before the relay token');
  assert.ok(ownerPrompt > tokenPrompt, 'the finish command must ask for the owner key after the operator key and relay token');
  assert.ok(finishSource.includes('Owner keystore password (hidden): '), 'the owner keystore password prompt must exist');
  assert.ok(finishSource.includes('Owner private key (hidden; paste or type, then Enter): '), 'the hidden owner key fallback prompt must exist');

  const titles = [
    `Load the operator key for ${FINISH_OPERATOR}`,
    `Fund the operator to 0.005 ETH from owner ${FINISH_OWNER}`,
    'Set KEEPER_WEBHOOK_URL and KEEPER_WEBHOOK_TOKEN',
    'Start the keeper in live mode',
  ];
  const docCommands: string[] = [];
  for (let n = 1; n <= 4; n += 1) {
    const step = new RegExp(`## Step ${n} — ([^\\n]+)\\n([\\s\\S]*?)(?=\\n## |$)`).exec(doc);
    assert.ok(step !== null, `docs/PHONE-COMPLETE-STEPS.md must have Step ${n}`);
    assert.equal(step?.[1], titles[n - 1], `Step ${n} title must match the page title`);
    const commandMatch = /```bash\n([^\n]+)\n```/.exec(step?.[2] ?? '');
    const command = commandMatch?.[1] ?? '';
    assert.ok(command.length > 0, `Step ${n} must carry one bash command`);
    assert.equal(command.includes('\n'), false, `Step ${n} command must be one line`);
    assert.equal(command.includes('<<'), false, `Step ${n} command must not use a heredoc`);
    assert.equal(command.includes('!'), false, `Step ${n} command must not contain !`);
    assert.equal(/\\\s*$/.test(command), false, `Step ${n} command must not continue with a backslash`);
    assert.match(command, /^cd "\$HOME\/aave-keeper-base" && /, `Step ${n} command must start with cd`);
    docCommands.push(command);
  }
  assert.equal(docCommands[3], 'cd "$HOME/aave-keeper-base" && keeper live');

  const pageSteps = [...page.matchAll(/<section class="step" data-step="(\d+)"[\s\S]*?<\/section>/g)];
  assert.deepEqual(pageSteps.map((match) => match[1]), ['1', '2', '3', '4'], 'the page must keep the four steps in order');
  pageSteps.forEach((match, index) => {
    const block = match[0];
    const n = index + 1;
    assert.ok(block.includes(`<h2>${titles[index]}</h2>`), `page step ${n} must have the Step ${n} title`);
    const copyTarget = /<button type="button" class="copy" data-copy="([^"]+)"/.exec(block);
    const id = copyTarget?.[1] ?? '';
    const commandBlock = new RegExp(`<code class="command" id="${id}">([\\s\\S]*?)<\\/code>`).exec(block);
    const command = (commandBlock?.[1] ?? '')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>');
    assert.equal(command, docCommands[index], `page step ${n} must carry the exact Step ${n} doc command`);
  });

  const statusBlock = /## Read-only status command[\s\S]*?```text\n([\s\S]*?)\n```/.exec(doc)?.[1] ?? '';
  assert.ok(statusBlock.length > 0, 'docs/PHONE-COMPLETE-STEPS.md must have a status sample block');
  const targetMatch = /^owner funding target\s*: 0 wei = 0 wei send \+ 0 wei gas \(operator holds (\d+) wei, at or above the (\d+) wei target \(0\.005 ETH\); no funding transaction is sent\)/m.exec(statusBlock);
  assert.ok(targetMatch !== null, 'the status sample must carry the exact no-send funding line');
  const [sampleOperatorHolds, sampleTarget] = (targetMatch?.slice(1) ?? []).map((value) => BigInt(value));
  const operatorBalanceMatch = /^operator balance\s*: (\d+) wei/m.exec(statusBlock);
  const ownerBalanceMatch = /^owner balance\s*: (\d+) wei/m.exec(statusBlock);
  assert.ok(operatorBalanceMatch !== null && ownerBalanceMatch !== null, 'the status sample must carry both balances');
  const operatorHolds = BigInt(operatorBalanceMatch?.[1] ?? '0');
  const ownerHolds = BigInt(ownerBalanceMatch?.[1] ?? '0');
  assert.equal(sampleOperatorHolds, operatorHolds, 'the funding line must name the operator balance from the sample');
  const statusPlan = planFunding({
    ownerBalanceWei: ownerHolds,
    operatorBalanceWei: operatorHolds,
    gasPriceWei: 1n,
  });
  assert.equal(sampleTarget, FINISH_TARGET_WEI, 'the status sample target must be FINISH_TARGET_WEI');
  assert.equal(statusPlan.sendWei, 0n, 'the status sample operator is already funded');
  assert.equal(statusPlan.gasWei, 0n, 'no gas is needed when no send happens');
  assert.equal(statusPlan.requiredOwnerWei, 0n, 'the status sample owner needs must match planFunding');
  const shortMatch = /^owner shortfall\s*: (\d+) wei \(owner holds (\d+) wei; needs (\d+) wei\)/m.exec(statusBlock);
  assert.ok(shortMatch !== null, 'the status sample must carry the exact shortfall line');
  assert.equal(BigInt(shortMatch?.[1] ?? '0'), statusPlan.shortfallWei, 'the status shortfall must equal planFunding');
  assert.equal(BigInt(shortMatch?.[2] ?? '0'), ownerHolds);
  assert.equal(BigInt(shortMatch?.[3] ?? '0'), 0n);

  const fundedRow = keeperFundedRow({
    balanceWei: operatorHolds,
    requiredWei: floorWei,
    address: FINISH_OPERATOR,
    chainName: 'Ethereum',
  });
  assert.equal(fundedRow.ok, true, 'the operator balance must be above the 0.005 ETH readiness floor');
  const expectedRows = [
    signerKeyRow({ hasPrivateKey: false }).name,
    fundedRow.name,
    signerIsOperatorRow(undefined, FINISH_OPERATOR).name,
    keeperAuthorisedRow(undefined, FINISH_OWNER, FINISH_OPERATOR).name,
    ownerSeparatedRow(undefined, FINISH_OWNER).name,
  ];
  assert.ok(
    statusBlock.includes(`failing rows: ${expectedRows.join(', ')}`),
    `the status sample failing rows must match the readiness row names: ${expectedRows.join(', ')}`,
  );
  assert.ok(doc.includes(expectedRows.join(', ')), 'the doc snapshot must list the same five failing rows');
  assert.ok(page.includes(expectedRows.join(', ')), 'the page status box must list the same five failing rows');
  assert.ok(page.includes('FAIL 39/40'), 'the page status box must show the current live readiness count');
  assert.equal(page.includes('FAIL 35/40 at 23:08:47 UTC on 2026-12-18'), false, 'the page status box must not keep the 2026-12-18 readiness snapshot');

  const dryBlock = /### What you should see today[\s\S]*?```text\n([\s\S]*?)\n```/.exec(doc)?.[1] ?? '';
  assert.ok(dryBlock.length > 0, 'docs/PHONE-COMPLETE-STEPS.md must have a dry-run sample block');
  const dryOwner = /^finish: owner balance (\d+) wei/m.exec(dryBlock);
  const dryOperator = /^finish: operator balance (\d+) wei/m.exec(dryBlock);
  const dryNeedsMatch = /^finish: owner needs 0 wei = 0 wei send \+ 0 wei gas \(operator already holds (\d+) wei, at or above the (\d+) wei target; nothing will be sent\)/m.exec(dryBlock);
  assert.ok(dryOwner !== null && dryOperator !== null && dryNeedsMatch !== null, 'the dry-run sample must carry the exact no-send arithmetic lines');
  const dryOwnerHolds = BigInt(dryOwner?.[1] ?? '0');
  const dryOperatorHolds = BigInt(dryOperator?.[1] ?? '0');
  const dryNeedsOperatorHolds = BigInt(dryNeedsMatch?.[1] ?? '0');
  const dryTarget = BigInt(dryNeedsMatch?.[2] ?? '0');
  assert.equal(dryNeedsOperatorHolds, dryOperatorHolds, 'the dry-run owner needs line must name the operator balance');
  const dryPlan = planFunding({ ownerBalanceWei: dryOwnerHolds, operatorBalanceWei: dryOperatorHolds, gasPriceWei: 1n });
  assert.equal(dryTarget, FINISH_TARGET_WEI);
  assert.equal(dryPlan.sendWei, 0n);
  assert.equal(dryPlan.gasWei, 0n);
  assert.equal(dryPlan.requiredOwnerWei, 0n);
  assert.equal(dryPlan.shortfallWei, 0n);
  const drySend = /^finish: funding plan: send (\d+) wei from owner to operator \(at most (\d+) wei\)/m.exec(dryBlock);
  assert.ok(drySend !== null, 'the dry-run sample must carry the funding plan line');
  assert.equal(BigInt(drySend?.[1] ?? '0'), 0n);
  assert.equal(BigInt(drySend?.[2] ?? '0'), FINISH_MAX_SEND_WEI);
  assert.equal(dryBlock.includes('finish: STOP —'), false, 'the dry-run sample must show the funded-operator stop, not a shortfall STOP');
  assert.ok(dryBlock.includes('finish: mode DRY RUN (no key prompt, no secret file write, no transaction send)'));
  assert.ok(dryBlock.includes('finish: DRY_RUN=1 — no key prompt, no secret file write, no transaction send; the dry keeper writes only its own lock, heartbeat, state and log files.'));
  assert.ok(dryBlock.includes('finish: step 4 — readiness: run preflight, print each row, require PASS 40/40, then keeper start in DRY RUN, keeper:alive and the finish report.'));
  assert.ok(dryBlock.includes('finish: readiness check refused: readiness is FAIL 35/40 (policy a9214d25a13e) (failed: signer key, keeper funded, signer is the contract operator, keeper authorised, owner separated from keeper). The keeper was not started.'));
  assert.equal(dryBlock.includes('finish: keeper start — OK'), false, 'the keyless dry sample must stop at the readiness gate and start no keeper');

  for (const value of [
    dryPlan.targetWei,
    dryPlan.gasWei,
    dryPlan.requiredOwnerWei,
    dryPlan.shortfallWei,
    dryPlan.sendWei,
    dryOwnerHolds,
    dryOperatorHolds,
  ]) {
    assert.ok(page.includes(`${value}`), `docs/phone-finish.html must state the exact sample number ${value}`);
  }
});

test('every relative link in docs/onboarding.html resolves to a real file', () => {
  const html = readFileSync(join(ROOT, 'docs', 'onboarding.html'), 'utf8');
  const missing: string[] = [];
  for (const match of html.matchAll(/href="([^"]+)"/g)) {
    const href = match[1] ?? '';
    if (href === '' || href.startsWith('#') || href.startsWith('http://') || href.startsWith('https://') || href.startsWith('mailto:')) continue;
    const target = href.split('#')[0] ?? '';
    if (target === '') continue;
    if (!existsSync(join(ROOT, 'docs', target))) missing.push(href);
  }
  assert.deepEqual(missing, [], `docs/onboarding.html has relative links to missing files: ${missing.join(', ')}`);
});

test('every docs/audit path named in a test file exists', () => {
  const missing: string[] = [];
  for (const name of readdirSync(join(ROOT, 'tests')).sort()) {
    if (!name.endsWith('.test.ts')) continue;
    const text = readFileSync(join(ROOT, 'tests', name), 'utf8');
    for (const match of text.matchAll(/docs\/audit\/[A-Za-z0-9_.-]+\.md/g)) {
      const path = match[0];
      if (!existsSync(join(ROOT, path))) missing.push(`${name}: ${path}`);
    }
  }
  assert.deepEqual(missing, [], `tests name audit docs that do not exist: ${missing.join(', ')}`);
});

test('maker-sky research doc keeps the corrected dusty-vault, take, auth, S4, S6 and S11 wording', () => {
  const flat = readFileSync(join(ROOT, 'docs', 'research', 'maker-sky-liquidations-2026-12-19.md'), 'utf8').replace(/\s+/g, ' ');
  assert.ok(flat.includes('`dart = art` and liquidates the whole vault instead of reverting'), 'bark must say a dusty leftover vault is liquidated whole, not that it reverts');
  assert.equal(flat.includes('leave a dusty vault or start a dusty auction'), false, 'bark must not say a dusty leftover vault reverts');
  assert.ok(flat.includes('blocked only when the remaining `tab` is at or below `chost`'), 'take must say a partial buy is blocked only at or below chost');
  assert.equal(flat.includes('`take` reverts if the remaining `tab` is below `chost`'), false, 'take must not say it always reverts below chost');
  assert.ok(flat.includes('S7 confirms that `bark` has no `auth` modifier'), 'bark auth must be attributed to S7 dog.sol');
  assert.equal(flat.includes('S8 confirms that `bark`, `take` and `redo`'), false, 'bark auth must not be attributed to S8 clip.sol');
  assert.ok(flat.includes('never names `clip`'), 'the S4 guide must say it never names clip');
  assert.equal(flat.includes('per ilk for `clip` or `flip`'), false, 'S4 must not be said to name clip');
  assert.ok(flat.includes("S6's own worked example is 100 DAI to 113 DAI"), 'the S6 example must be 100 DAI to 113 DAI');
  assert.equal(flat.includes('1,000 DAI debt targets 1,130 DAI (S1 and S2, read 2026-12-19; S6'), false, 'the 1,000 DAI example must not be attributed to S6');
  assert.ok(flat.includes('58 chunks through <https://rpc.mevblocker.io>'), 'the re-scan must record 58 chunks through mevblocker');
  assert.equal(flat.includes('7 of the 100 chunks failed and were re-read'), false, 'the unreproduced 7-of-100 chunk claim must stay removed');
});

test('maker-sky research doc keeps the true debt values from the m167 audit table', () => {
  const text = readFileSync(join(ROOT, 'docs', 'research', 'maker-sky-liquidations-2026-12-19.md'), 'utf8');
  const rows: Array<[string, string, string]> = [
    ['ETH-A', '150,105,227', '106,533,866'],
    ['ETH-B', '1,212,444', '813,185'],
    ['ETH-C', '177,700,706', '136,030,599'],
    ['WBTC-A', '579,026', '370,155'],
    ['WBTC-C', '950,566', '653,232'],
    ['WSTETH-A', '3,872,541', '2,811,851'],
    ['WSTETH-B', '2,063,488', '1,558,473'],
    ['LSEV2-SKY-A', '81,104,134', '66,536,873'],
    ['ALLOCATOR-SPARK-A', '2,183,090,745', '2,088,461,570'],
    ['RWA002-A', '25,374,838', '18,686,893'],
    ['RWA004-A', '1,468,187', '1,311,693'],
    ['RWA005-A', '2,792,008', '2,455,787'],
  ];
  for (const [ilk, trueDebt, artOnly] of rows) {
    const line = text.split('\n').find((entry) => entry.startsWith(`| ${ilk} |`));
    assert.ok(line !== undefined, `the debt table must keep the ${ilk} row`);
    assert.ok(line.includes(`| ${trueDebt} |`), `${ilk} must show true debt ${trueDebt} DAI, not Art alone`);
    assert.equal(line.includes(`| ${artOnly} |`), false, `${ilk} must not show Art ${artOnly} as debt`);
  }
});

test('docs/TEST-RED-PROOFS.md header count matches the proof rows; update the header number when adding a row', () => {
  const lines = readFileSync(join(ROOT, 'docs', 'TEST-RED-PROOFS.md'), 'utf8').split('\n');
  const proofCountPattern = /^([A-Za-z0-9]+(?:[- ][A-Za-z0-9]+){0,3}) guard proofs, recorded on /;
  const header = lines.find((line) => proofCountPattern.test(line));
  assert.ok(header !== undefined, 'docs/TEST-RED-PROOFS.md has no guard proofs header line');
  const match = proofCountPattern.exec(header);
  const stated = match?.[1];
  assert.ok(stated !== undefined, `header must start with the proof count: ${header}`);
  const rows = lines.filter(
    (line) => line.startsWith('| ') && !line.startsWith('| Guard |') && !line.startsWith('| ---'),
  );
  const expected = proofNumberWord(rows.length);
  assert.equal(
    stated.toLowerCase(),
    expected,
    `docs/TEST-RED-PROOFS.md header says ${stated} guard proofs but the table has ${rows.length} rows; update the header number to ${expected}`,
  );
});

test('UniversalExecutor deploy docs and script header name npm run universal:deploy, not the FlashLiquidator plan command', () => {
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8')) as { scripts: Record<string, string> };
  assert.equal(pkg.scripts['universal:deploy'], 'tsx scripts/universal-deploy.ts');
  assert.equal(pkg.scripts['deploy:universal'], 'tsx scripts/deploy-universal.ts');

  const executor = readFileSync(join(ROOT, 'docs', 'UNIVERSAL-EXECUTOR.md'), 'utf8');
  assert.ok(executor.includes('CHAIN_ID=1 npm run universal:deploy\n'), 'UNIVERSAL-EXECUTOR.md must give the preflight command npm run universal:deploy');
  assert.ok(executor.includes('CHAIN_ID=1 npm run universal:deploy -- --confirm'), 'UNIVERSAL-EXECUTOR.md must give the confirm deploy command npm run universal:deploy -- --confirm');
  assert.equal(executor.includes('npm run deploy:universal'), false, 'UNIVERSAL-EXECUTOR.md must not tell the owner to run deploy:universal, which is the FlashLiquidator prepare-only plan');

  const runbook = readFileSync(join(ROOT, 'docs', 'RUNBOOK.md'), 'utf8');
  const start = runbook.indexOf('## Universal executor deploy and verify');
  const end = runbook.indexOf('## Posture and swallowed errors', start);
  assert.ok(start >= 0 && end > start, 'RUNBOOK.md must have the Universal executor deploy and verify section');
  const section = runbook.slice(start, end);
  assert.ok(section.includes('CHAIN_ID=1 npm run universal:deploy\n'), 'the runbook must name npm run universal:deploy');
  assert.ok(section.includes('CHAIN_ID=1 npm run universal:deploy -- --confirm'), 'the runbook must name npm run universal:deploy -- --confirm');
  assert.equal(section.includes('npm run deploy:universal -- --confirm'), false, 'the runbook UniversalExecutor section must not give the deploy:universal confirm command');
  assert.ok(section.includes('`npm run deploy:universal`; see [UNIVERSAL-DEPLOY-PLAN.md]'), 'the runbook UniversalExecutor section must name deploy:universal only as the separate FlashLiquidator plan');

  const page = readFileSync(join(ROOT, 'docs', 'onboarding.html'), 'utf8');
  const cardStart = page.indexOf('data-card="deploy-universal"');
  assert.ok(cardStart >= 0, 'docs/onboarding.html must have the deploy-universal card');
  const card = page.slice(cardStart, page.indexOf('</article>', cardStart));
  assert.ok(card.includes('npm run universal:deploy -- --confirm'), 'the deploy-universal card must use npm run universal:deploy -- --confirm');
  assert.equal(card.includes('npm run deploy:universal'), false, 'the deploy-universal card must not use deploy:universal');

  const header = readFileSync(join(ROOT, 'scripts', 'universal-deploy.ts'), 'utf8');
  assert.ok(header.includes('CHAIN_ID=1 npm run universal:deploy\n'), 'scripts/universal-deploy.ts header must name npm run universal:deploy');
  assert.equal(header.includes('npm run deploy:universal'), false, 'scripts/universal-deploy.ts header must not name deploy:universal');
});

test('UNIVERSAL-CONTRACT.md source size and test counts match the files', () => {
  const doc = readFileSync(join(ROOT, 'docs', 'UNIVERSAL-CONTRACT.md'), 'utf8');
  const source = readFileSync(join(ROOT, 'contracts', 'FlashLiquidator.sol'), 'utf8');
  const lines = source.endsWith('\n') ? source.split('\n').length - 1 : source.split('\n').length;
  const bytes = Buffer.byteLength(source);
  assert.ok(
    doc.includes(`(${lines.toLocaleString('en-US')} lines, ${bytes.toLocaleString('en-US')} bytes)`),
    `UNIVERSAL-CONTRACT.md must state the current size of contracts/FlashLiquidator.sol: ${lines} lines, ${bytes} bytes`,
  );

  const solidity = readFileSync(join(ROOT, 'contracts', 'test', 'UniversalLiquidation.t.sol'), 'utf8');
  const solidityTests = (solidity.match(/function\s+(?:test|invariant)[A-Za-z0-9_]*\s*\(/g) ?? []).length;
  assert.ok(
    doc.includes(`\`contracts/test/UniversalLiquidation.t.sol\`: ${solidityTests} unit tests`),
    `UNIVERSAL-CONTRACT.md must state the current UniversalLiquidation.t.sol test count: ${solidityTests}`,
  );

  const chains = readFileSync(join(ROOT, 'tests', 'chains-config.test.ts'), 'utf8');
  const chainsTests = (chains.match(/^\s*(?:it|test)\(/gm) ?? []).length;
  assert.ok(
    doc.includes(`\`scripts/chains-config-check.ts\` (\`npm run check:chains\`): ${chainsTests} tests in`),
    `UNIVERSAL-CONTRACT.md must state the current chains-config test count: ${chainsTests}`,
  );
});

test('UNIVERSAL-DEPLOY-PLAN.md step 1 lists only real FlashLiquidator calls and never the old wrong names', () => {
  const plan = readFileSync(join(ROOT, 'docs', 'UNIVERSAL-DEPLOY-PLAN.md'), 'utf8');
  const contract = readFileSync(join(ROOT, 'contracts', 'FlashLiquidator.sol'), 'utf8');
  const start = plan.indexOf('## Step 1');
  const end = plan.indexOf('### Values per chain', start);
  assert.ok(start >= 0 && end > start, 'UNIVERSAL-DEPLOY-PLAN.md must have the Step 1 call table');
  const section = plan.slice(start, end);
  const calls = [...section.matchAll(/^\| (?:\d+[a-z]?|—) \| `([A-Za-z0-9_]+)\(/gm)].map((match) => match[1] ?? '');
  assert.ok(calls.length >= 8, `the plan Step 1 table must list the setup calls; found ${calls.join(', ')}`);
  for (const name of calls) {
    assert.ok(new RegExp(`function\\s+${name}\\s*\\(`).test(contract), `UNIVERSAL-DEPLOY-PLAN.md names ${name}, which is not a function in contracts/FlashLiquidator.sol`);
  }
  for (const wrong of ['setLender', 'setAllowedCall', 'transferOwnership']) {
    assert.equal(calls.includes(wrong), false, `UNIVERSAL-DEPLOY-PLAN.md must not list the wrong call ${wrong}`);
  }
  assert.ok(plan.includes('**Names (m247 check):**'), 'UNIVERSAL-DEPLOY-PLAN.md must keep the m247 name check note');
});

test('check-runbook-sources fails on a blank source, a wrong time and a missing Source column; a valid table passes', () => {
  const gate = join(ROOT, 'scripts', 'check-runbook-sources.mjs');
  const run = (file: string): { status: number | null; output: string } => {
    const result = spawnSync(process.execPath, [gate, file], { cwd: ROOT, encoding: 'utf8' });
    return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
  };
  const dir = mkdtempSync(join(tmpdir(), 'runbook-sources-'));
  const write = (name: string, text: string): string => {
    const file = join(dir, name);
    writeFileSync(file, text);
    return file;
  };
  const header = '| Value | Source | Read time (America/Los_Angeles) |\n| --- | --- | --- |\n';
  const good = write('good.md', `# Runbook\n\n${header}| Floor | \`src/finish-plan.mjs:20\` | 2026-12-22 05:00:00 PST |\n`);
  const blankSource = write('blank-source.md', `# Runbook\n\n${header}| Floor |  | 2026-12-22 05:00:00 PST |\n`);
  const badTime = write('bad-time.md', `# Runbook\n\n${header}| Floor | \`src/finish-plan.mjs:20\` | 2026-12-22 05:00:00 UTC |\n`);
  const noSourceColumn = write('no-source.md', '# Runbook\n\n| Value | Read time (America/Los_Angeles) |\n| --- | --- |\n| Floor | 2026-12-22 05:00:00 PST |\n');

  const ok = run(good);
  assert.equal(ok.status, 0, ok.output);
  assert.match(ok.output, /runbook source check OK/);

  const blank = run(blankSource);
  assert.equal(blank.status, 1, 'a row with no source must fail, not warn');
  assert.match(blank.output, /row has no source/);

  const time = run(badTime);
  assert.equal(time.status, 1, 'a read time without PST or PDT must fail, not warn');
  assert.match(time.output, /is not California time/);

  const column = run(noSourceColumn);
  assert.equal(column.status, 1, 'a table with no Source column must fail, not warn');
  assert.match(column.output, /table header has no Source column/);

  const missing = run(join(dir, 'does-not-exist.md'));
  assert.equal(missing.status, 1, 'a missing target file must fail, not warn');
  assert.match(missing.output, /is missing/);
});
