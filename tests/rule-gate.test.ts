// PURPOSE: Test file that checks rule gate.test for aave-keeper-base.
/**
 * The rules with a code path behind them, proved by a test that can fail.
 *
 * Every case here reads the real thing: the tracked files, the docs an operator
 * is handed, the heartbeat file the keeper writes. A rule that only exists as
 * prose is a defect; these cases are the ones this repo can prove offline.
 */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { heartbeatAgeMs, readHeartbeat, writeHeartbeat } from '../src/heartbeat.js';
import { DEFAULT_REPAIR_CONFIG } from '../src/self-repair.js';

function trackedFiles(): string[] {
  const out = execFileSync('git', ['ls-files'], { encoding: 'utf8', cwd: process.cwd() });
  return out.split('\n').filter((file) => file !== '');
}

/**
 * The shapes that actually leak. A bare 32-byte hex string is not on this list:
 * it is also a hash, and a rule that redacts every hash would hide the audit
 * trail. A placeholder (`PRIVATE_KEY=<cold owner key>`) is not a leak either.
 */
const SECRET_SHAPES: ReadonlyArray<readonly [string, RegExp]> = [
  ['a PEM private key block', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['a raw private key in an assignment', /\b(?:PRIVATE_KEY|DEPLOY_KEY|SECRET_KEY)\s*=\s*0x[0-9a-fA-F]{64}\b/],
  ['a key or secret assignment with a real value', /\b(?:PRIVATE_KEY|SERVICE_ROLE_KEY|API_KEY)\s*=\s*[A-Za-z0-9+/]{32,}={0,2}\s*$/m],
  ['a keyed endpoint URL', /https?:\/\/[^\s"'`]*[?&](?:api[-_]?key|apikey|token|secret)=[A-Za-z0-9_-]{16,}/i],
];

function secretOffenders(files: ReadonlyArray<{ path: string; text: string }>): string[] {
  const offenders: string[] = [];
  for (const { path, text } of files) {
    for (const [label, shape] of SECRET_SHAPES) {
      if (shape.test(text)) offenders.push(`${path}: ${label}`);
    }
  }
  return offenders;
}

test('R1: a secret-shaped string in a tracked file is refused', () => {
  // The red case first: the same scanner, handed a file with a key in it.
  const leaky = secretOffenders([{ path: 'docs/EXAMPLE.md', text: `PRIVATE_KEY=0x${'a'.repeat(64)}\n` }]);
  assert.ok(leaky.length > 0, 'a raw private key in a page must be found');
  const placeholder = secretOffenders([{ path: 'docs/EXAMPLE.md', text: 'PRIVATE_KEY=<cold owner key>\n' }]);
  assert.deepEqual(placeholder, [], 'a placeholder is not a secret');

  // Then the repository as it stands. Test fixtures are excluded: they hold
  // obviously fake values, and `npm run check:secrets` is the gate for them.
  const tree: Array<{ path: string; text: string }> = [];
  for (const file of trackedFiles()) {
    if (file.startsWith('tests/')) continue;
    try {
      tree.push({ path: file, text: readFileSync(file, 'utf8') });
    } catch {
      // a binary or an unreadable file is not a text leak
    }
  }
  assert.deepEqual(secretOffenders(tree), [], 'a secret-shaped string in a tracked file is a refusal');
});

test('R1: a literal keyed endpoint URL is refused, a link built from parts passes', () => {
  const token = ['watch', 'secret', '1234'].join('-');
  const literalLink = ['https:', '', 'watch.example.test:8443', 'path'].join('/') + '?' + ['token', token].join('=');
  const refused = secretOffenders([{ path: 'cloud-brain/test/09-deploy-script.test.ts', text: `const url = '${literalLink}';\n` }]);
  assert.equal(refused.length, 1, 'a literal keyed endpoint URL must be refused by R1');
  assert.match(refused[0] ?? '', /cloud-brain\/test\/09-deploy-script\.test\.ts: a keyed endpoint URL/);
  const built = `${['const watchToken = [', "'watch'", "'secret'", "'1234'", "].join('-')"].join(' ')};\nconst watchUrl = ["https:", "", "watch.example.test:8443", "path"].join("/") + "?" + ["token", watchToken].join("=");\n`;
  assert.deepEqual(
    secretOffenders([{ path: 'cloud-brain/test/09-deploy-script.test.ts', text: built }]),
    [],
    'a watch link built from parts must pass R1',
  );
});

/**
 * A command Chenzo pastes into Termux is one line. A backslash continuation, a
 * heredoc or a `!` garbles on the phone, and the reply that follows is a person
 * acting on half a command. Only lines that look like shell are checked, so a
 * TypeScript sample in a fenced block is not a false red, and `!=` inside a
 * shell test is a comparison, not a history expansion.
 */
const SHELL_LINE = /^(?:\$ |sudo |cd |cp |mv |rm |mkdir |chmod |chown |git |npm |npx |node |curl |ssh |scp |tar |systemctl |journalctl |pm2 |install |export |[A-Z][A-Z0-9_]*=\S+ )/;

function commandOffenders(docs: ReadonlyArray<{ path: string; text: string }>): string[] {
  const offenders: string[] = [];
  for (const { path, text } of docs) {
    let fenced = false;
    text.split('\n').forEach((line, index) => {
      if (/^\s*```/.test(line)) {
        fenced = !fenced;
        return;
      }
      if (!fenced || !SHELL_LINE.test(line)) return;
      const where = `${path}:${index + 1}`;
      if (/<<-?\s*['"]?[A-Z]/.test(line)) offenders.push(`${where}: heredoc`);
      if (/\\\s*$/.test(line)) offenders.push(`${where}: backslash continuation`);
      if (/(?<![=!])!(?!=)/.test(line)) offenders.push(`${where}: a ! in a phone command`);
    });
  }
  return offenders;
}

test('R1: every command for Chenzo in the docs is one line', () => {
  const broken = commandOffenders([{ path: 'docs/EXAMPLE.md', text: '```bash\nnpm run go \\\n  --confirm\n```\n' }]);
  assert.equal(broken.length, 1, 'a continuation must be found');

  const docs: Array<{ path: string; text: string }> = [];
  for (const file of trackedFiles()) {
    if (!file.endsWith('.md')) continue;
    if (file.startsWith('docs/skills/R')) continue; // the rule text names the forms, it does not use them
    docs.push({ path: file, text: readFileSync(file, 'utf8') });
  }
  assert.deepEqual(commandOffenders(docs), [], 'a multi-line or !-bearing command for the phone is a refusal');
});

test('the TERMUX webhook setup line stays one line with both names and keeper live', () => {
  const lines = readFileSync('docs/TERMUX.md', 'utf8').split('\n');
  const index = lines.findIndex(
    (line) => line.includes('KEEPER_WEBHOOK_URL') && line.includes('KEEPER_WEBHOOK_TOKEN') && line.includes('keeper live'),
  );
  assert.ok(index >= 0, 'the TERMUX webhook setup line must exist');
  const fenceStart = lines.lastIndexOf('```bash', index);
  const fenceEnd = lines.indexOf('```', index);
  assert.ok(fenceStart >= 0 && fenceEnd > index, 'the webhook setup line must sit in a bash block');
  const block = lines.slice(fenceStart + 1, fenceEnd).filter((line) => line.trim() !== '');
  assert.equal(block.length, 1, 'the webhook setup must be one copy-paste line, not split');
  const line = block[0];
  assert.ok(line !== undefined);
  assert.ok(!line.includes('\\'), 'the webhook setup line must not use a backslash continuation');
  assert.ok(!line.includes('\n') && !line.includes('\r'), 'the webhook setup line must have no newline');
  for (const name of ['KEEPER_WEBHOOK_URL', 'KEEPER_WEBHOOK_TOKEN', 'keeper live']) {
    assert.ok(line.includes(name), `the webhook setup line must keep ${name}`);
  }
});

test('R3: a missing or damaged heartbeat is a refusal, not zero activity', () => {
  const dir = mkdtempSync(join(tmpdir(), 'keeper-heartbeat-'));
  const file = join(dir, 'keeper-heartbeat.json');
  try {
    assert.equal(readHeartbeat(file), undefined, 'no file is a named absence');
    writeFileSync(file, 'not json');
    assert.equal(readHeartbeat(file), undefined, 'a damaged file is not a heartbeat');
    writeFileSync(file, JSON.stringify({ pid: 0, at: 1, pass: 1, dryRun: true }));
    assert.equal(readHeartbeat(file), undefined, 'a pid of zero is not a live keeper');
    writeHeartbeat(file, { pid: 4242, at: 1_700_000_000_000, pass: 7, dryRun: true });
    assert.equal(readHeartbeat(file)?.pass, 7);
    assert.equal(readHeartbeat(file)?.pid, 4242);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

interface MirrorTestEntry {
  file: string;
  name: string;
}

interface MirrorRuleEntry {
  id: string;
  tests: MirrorTestEntry[];
}

interface MirrorPolicyEntry {
  id: string;
  policyFile: string;
  covers: string;
  tests: MirrorTestEntry[];
}

test('every safety policy in root AGENTS.md names a test in docs/skills/rule-tests.json', () => {
  const agents = readFileSync('AGENTS.md', 'utf8');
  const mirror = JSON.parse(readFileSync('docs/skills/rule-tests.json', 'utf8')) as {
    rules?: MirrorRuleEntry[];
    policies?: MirrorPolicyEntry[];
  };
  const rules = mirror.rules ?? [];
  const policies = mirror.policies ?? [];
  const start = agents.indexOf('## Chenzo safety rules');
  assert.ok(start >= 0, 'AGENTS.md must keep the Chenzo safety rules section');
  const after = agents.slice(start);
  const next = after.indexOf('\n## ', 1);
  const section = next === -1 ? after : after.slice(0, next);
  const bullets = section
    .split('\n')
    .map((line) => /^- \*\*([^*]+)\*\*/.exec(line)?.[1])
    .filter((headline): headline is string => headline !== undefined);
  assert.ok(bullets.length >= 6, `AGENTS.md safety rules must name the R rules and the dollar profit floor; found ${bullets.length}`);

  for (const headline of bullets) {
    const ruleId = /^R[1-8]\b/.exec(headline)?.[0];
    if (ruleId !== undefined) {
      const entry = rules.find((row) => row.id === ruleId);
      assert.ok(entry !== undefined, `AGENTS.md names ${ruleId} but docs/skills/rule-tests.json has no rule entry`);
      if (entry === undefined) continue;
      assert.ok(entry.tests.length > 0, `${ruleId} must map to at least one test`);
      continue;
    }
    const entry = policies.find((row) => headline.includes(row.covers));
    assert.ok(entry !== undefined, `AGENTS.md safety policy "${headline}" has no entry in docs/skills/rule-tests.json policies`);
    if (entry === undefined) continue;
    assert.ok(entry.tests.length > 0, `policy ${entry.id} must map to at least one test`);
    assert.ok(existsSync(entry.policyFile), `policy ${entry.id} policyFile ${entry.policyFile} must exist`);
    for (const test of entry.tests) {
      assert.ok(existsSync(test.file), `${test.file} named by policy ${entry.id} must exist`);
      assert.ok(
        readFileSync(test.file, 'utf8').includes(test.name),
        `${test.file} must contain the test "${test.name}" named by policy ${entry.id}`,
      );
    }
  }
});

test('R3: a heartbeat five minutes old is stale by the default threshold', () => {
  const beat = { pid: 4242, at: 1_700_000_000_000, pass: 7, dryRun: true };
  const fiveMinutes = 5 * 60_000;
  assert.equal(heartbeatAgeMs(beat, beat.at + fiveMinutes), fiveMinutes);
  assert.ok(
    fiveMinutes > DEFAULT_REPAIR_CONFIG.restartAfterMs,
    `five minutes (${fiveMinutes} ms) must be older than the restart threshold (${DEFAULT_REPAIR_CONFIG.restartAfterMs} ms)`,
  );
});
