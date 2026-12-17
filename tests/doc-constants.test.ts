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
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

const GATE = fileURLToPath(new URL('../scripts/doc-constants-check.mjs', import.meta.url));
const DOCS_GATE = fileURLToPath(new URL('../scripts/docs-check.mjs', import.meta.url));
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

function commandDoc(block: string): string {
  const dir = docsRepository(resolutionPage('| M-1 | `docs/AUDIT-CANONICAL-537f581.md:244` | Open | Owner |'));
  writeFileSync(join(dir, 'docs', 'PHONE-COMPLETE-STEPS.md'), `# Phone complete steps\n\n${block}\n`);
  return dir;
}

test('a fenced command with a trailing backslash fails the docs gate and names the line', () => {
  const dir = commandDoc('```bash\ncd "$HOME/aave-keeper-base" && keeper logs live \\\n```');
  const { status, output } = runDocs(dir);

  assert.equal(status, 1, 'a backslash continuation in a phone command must fail, not warn');
  assert.match(output, /docs\/PHONE-COMPLETE-STEPS\.md:4: line ends with a backslash continuation/);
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
  assert.match(fromGate.output, /docs\/PHONE-COMPLETE-STEPS\.md:4: heredoc `<<` in a phone command/);
  assert.match(fromGate.output, /docs\/PHONE-COMPLETE-STEPS\.md:5: `!` in a phone command/);
  assert.equal(fromGate.output.includes('PHONE-COMPLETE-STEPS.md:9'), false, 'a text output block is not a command');
  const fromDocs = runDocs(dir);
  assert.equal(fromDocs.status, 1, 'the docs gate calls the phone command check');
  assert.match(fromDocs.output, /docs\/PHONE-COMPLETE-STEPS\.md:4: heredoc `<<`/);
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
  const shortfall = '124841237569625439';
  const etherscan = `https://etherscan.io/address/${owner}`;
  const dry = 'cd "$HOME/aave-keeper-base" && git pull --ff-only && DRY_RUN=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh';
  const live = 'cd "$HOME/aave-keeper-base" && git pull --ff-only && LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com bash deploy/termux/finish-mainnet.sh';

  for (const needle of [
    owner,
    operator,
    shortfall,
    '16:20:50 UTC',
    etherscan,
    'href="PHONE-COMPLETE-STEPS.md"',
    'href="READINESS.md"',
  ]) {
    assert.ok(page.includes(needle), `docs/phone-finish.html must contain ${needle}`);
  }
  assert.match(page, /The live command prints the current number/i, 'the funding step must say the live command prints the current shortfall');
  assert.ok(page.includes(`<code class="command" id="cmd-step1">${dry}</code>`), 'step 1 must carry the exact dry-run finish command on one line');
  assert.ok(page.includes(`<code class="command" id="cmd-step2">${live}</code>`), 'step 2 must carry the exact live finish command on one line');
  assert.ok(page.includes(`<code class="command" id="cmd-step4">${live}</code>`), 'step 4 must carry the exact live finish command on one line');

  const expectedTitles = [
    'Fund the owner to at least 0.125 ETH plus gas',
    'Load the operator key for 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f',
    'Have the owner keystore password ready',
    'Have the relay keeper token ready',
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
    const command = commandBlock[1] ?? '';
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
  const urls = [...page.matchAll(/https?:\/\/[^\s"'<>]+/g)].map((match) => match[0]);
  for (const url of urls) {
    assert.ok(
      url === etherscan || url === 'https://ethereum-rpc.publicnode.com',
      `docs/phone-finish.html must not load or link another external URL: ${url}`,
    );
  }
});

test('docs/TEST-RED-PROOFS.md header count matches the proof rows; update the header number when adding a row', () => {
  const lines = readFileSync(join(ROOT, 'docs', 'TEST-RED-PROOFS.md'), 'utf8').split('\n');
  const header = lines.find((line) => /^[A-Za-z-]+ guard proofs, recorded on /.test(line));
  assert.ok(header !== undefined, 'docs/TEST-RED-PROOFS.md has no guard proofs header line');
  const match = /^([A-Za-z-]+) guard proofs, recorded on /.exec(header);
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
