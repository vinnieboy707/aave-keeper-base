// PURPOSE: Test file that checks complete check.test for aave-keeper-base.
/**
 * m353 completeness check: a done claim fails while it lists an open item that
 * needs no Chenzo key, money, signature or decision and no live fact outside
 * reach. The tests prove the matcher accepts doable work only with a gate, the
 * status sources fail on a fake doable row, the scratch CLI exits 1 then 0, and
 * a weakened matcher fails its canary.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { redactSecrets } from '../src/logger.js';
import {
  claimsComplete,
  GATE_CODES,
  gateFor,
  gateWeakened,
  noneLike,
  parseHandoff,
  remainingProblems,
  RULE_SINCE,
  RULE_TEXT,
  STRICT_CHECK_SINCE,
  strictProofProblems,
  validateAuditDoc,
  validateCompleteness,
  validateRoot,
  type CompletenessInput,
} from '../scripts/complete-check.js';

const auditFile = (name: string): string => ['docs', 'audit', name].join('/');

const CLEAN: CompletenessInput = {
  agents: `# AGENTS\n\n${RULE_TEXT}\n`,
  block: `<!-- block -->\n${RULE_TEXT}\n`,
  openWorkText: JSON.stringify({ version: 1, items: [{ id: 'm1', state: 'done', next: 'none', proof: 'x' }] }),
  handoffEntries: [],
  changelog: '# Changelog\n\n## m1 - did a thing\n\n- all tests pass.\n',
  auditDocs: [],
};

function fixtureRoot(): string {
  const dir = mkdtempSync(join(tmpdir(), 'complete-check-'));
  mkdirSync(join(dir, '.agents'), { recursive: true });
  mkdirSync(join(dir, 'docs/audit'), { recursive: true });
  mkdirSync(join(dir, 'handoff/log'), { recursive: true });
  writeFileSync(join(dir, 'AGENTS.md'), `# AGENTS\n\n${RULE_TEXT}\n`);
  writeFileSync(join(dir, '.agents/AGENTS-BLOCK.md'), `<!-- block -->\n${RULE_TEXT}\n`);
  writeFileSync(join(dir, 'OPEN-WORK.json'), JSON.stringify({ version: 1, items: [{ id: 'm1', state: 'done', next: 'none', proof: 'x' }] }));
  writeFileSync(join(dir, 'docs/CHANGELOG.md'), '# Changelog\n\n## m1 - complete\n\n- done; next: Chenzo signs the owner call.\n');
  writeFileSync(join(dir, 'docs', 'audit', 'clean.md'), '# Clean report\n\n## Remaining\n\n| # | Item | Needs |\n| --- | --- | --- |\n| 1 | Deploy | chenzo-signature |\n');
  return dir;
}

function runCli(root: string): { status: number | null; stdout: string; stderr: string } {
  return spawnSync(process.execPath, ['--import', 'tsx', 'scripts/complete-check.ts', '--root', root], { encoding: 'utf8' });
}

describe('m353 completion rule text and gate', () => {
  it('the rule text is in the root AGENTS.md, the handoff kit block and the real tree passes', () => {
    assert.equal(redactSecrets('m353 clean'), 'm353 clean', 'the shared redactor leaves clean text unchanged');
    for (const file of ['AGENTS.md', '.agents/AGENTS-BLOCK.md']) {
      assert.ok(readFileSync(file, 'utf8').includes(RULE_TEXT), `${file} must hold the exact rule text`);
    }
    const summary = validateRoot(process.cwd());
    assert.deepEqual(summary.problems, [], summary.problems.join('\n'));
  });

  it('accepts only the five gates and rejects doable work as a gate', () => {
    assert.deepEqual(remainingProblems('canary', 'none', gateFor), [], 'a none-like remaining item passes');
    assert.equal(remainingProblems('canary', 'Fix the docs and add a test', gateFor).length, 1, 'a doable item is refused');
    assert.deepEqual(validateAuditDoc('clean.md', '# Clean report\n', gateFor).problems, [], 'a non-completion report is not scanned');
    assert.equal(gateFor('Fix the docs and add a test for the new flag'), null);
    assert.equal(gateFor('push the amended commit to main and run verify'), null);
    assert.equal(gateFor("needs Chenzo's key for the owner call"), 'chenzo-key');
    assert.equal(gateFor('needs money to fund the deployer'), 'chenzo-money');
    assert.equal(gateFor('needs the cold owner signature'), 'chenzo-signature');
    assert.equal(gateFor('needs Chenzo decision on the route'), 'chenzo-decision');
    assert.equal(gateFor('needs a live fact outside reach'), 'live-fact');
    assert.equal(gateWeakened(gateFor), undefined);
    assert.deepEqual(GATE_CODES, ['chenzo-key', 'chenzo-money', 'chenzo-signature', 'chenzo-decision', 'live-fact']);
    assert.equal(noneLike('none'), true);
    assert.equal(noneLike('No code action remains; Chenzo saves the keys.'), true);
    assert.equal(noneLike('Fix the docs'), false);
  });

  it('a weakened matcher fails the embedded canary, never passes by accident', () => {
    const errors = gateWeakened(() => 'chenzo-decision');
    assert.ok(errors !== undefined && errors.includes('accepted the canary'), `expected a canary failure, got ${String(errors)}`);
    const summary = validateCompleteness(CLEAN, () => 'chenzo-decision');
    assert.ok(summary.problems.length > 0);
    assert.match(summary.problems[0] ?? '', /complete-check weakened/);
    assert.ok(gateWeakened(() => null) !== undefined, 'a matcher that refuses every gate must fail its canary');
  });
});

describe('m353 completion claims with an open doable item fail', () => {
  it('a done OPEN-WORK row with a doable next item fails and a gated one passes', () => {
    const bad = JSON.parse(CLEAN.openWorkText ?? '{}') as { items: Array<Record<string, unknown>> };
    bad.items[0] = { id: 'm-fake', state: 'done', next: 'Fix the docs and add a test', proof: 'x' };
    const result = validateCompleteness({ ...CLEAN, openWorkText: JSON.stringify(bad) });
    assert.equal(result.problems.length, 1, result.problems.join('\n'));
    assert.match(result.problems[0] ?? '', /OPEN-WORK\.json item m-fake \(done\) next: open item can be done now/);
    assert.match(result.problems[0] ?? '', /Fix the docs/);

    bad.items[0] = { id: 'm-fake', state: 'done', next: "needs Chenzo's key for the owner call", proof: 'x' };
    assert.deepEqual(validateCompleteness({ ...CLEAN, openWorkText: JSON.stringify(bad) }).problems, []);

    bad.items[0] = {
      id: 'm-fake',
      state: 'done',
      next: 'none',
      proof: 'x',
      remaining: [{ item: 'Deploy', needs: 'chenzo-money' }, { item: 'Write docs', needs: 'none' }],
    };
    assert.match(
      validateCompleteness({ ...CLEAN, openWorkText: JSON.stringify(bad) }).problems.join('\n'),
      /says needs none|not closed|has needs "none"/,
    );
  });

  it('a new handoff done entry with a doable next fails; old entries are legacy history', () => {
    const entry = (at: string, next: string): string =>
      `## ${at} · agent: freebuff · device: freebuff-cloud · item: m-fake · branch: b\n\n- did: fake\n- next: ${next}\n- done: closed with proof\n`;
    assert.deepEqual(parseHandoff(entry('2026-12-25T14:00:00Z', 'none'))?.next, 'none');
    const bad = { file: 'new.md', text: entry('2026-12-25T14:00:00Z', 'Fix the docs and add a test') };
    const rejected = validateCompleteness({ ...CLEAN, handoffEntries: [bad] });
    assert.equal(rejected.problems.length, 1, rejected.problems.join('\n'));
    assert.match(rejected.problems[0] ?? '', /handoff\/log\/new\.md \(done, next\): open item can be done now/);

    const gated = validateCompleteness({ ...CLEAN, handoffEntries: [{ file: 'new.md', text: entry('2026-12-25T14:00:00Z', 'Chenzo signs the owner call') }] });
    assert.deepEqual(gated.problems, []);

    const closed = JSON.stringify({ version: 1, items: [{ id: 'm-fake', state: 'done', next: 'None; the optional follow-up is closed without action' }] });
    const superseded = validateCompleteness({
      ...CLEAN,
      openWorkText: closed,
      handoffEntries: [{ file: 'new.md', text: entry('2026-12-25T14:00:00Z', 'Optional follow-up: Fix the docs and add a test') }],
    });
    assert.deepEqual(superseded.problems, [], 'a later none-like OPEN-WORK close supersedes old handoff next text');
    const stillOpen = validateCompleteness({
      ...CLEAN,
      openWorkText: JSON.stringify({ version: 1, items: [{ id: 'm-fake', state: 'done', next: 'Chenzo signs the owner call' }] }),
      handoffEntries: [{ file: 'new.md', text: entry('2026-12-25T14:00:00Z', 'Fix the docs and add a test') }],
    });
    assert.equal(stillOpen.problems.length, 1, 'a gated OPEN-WORK next does not supersede doable handoff text');

    const legacy = validateCompleteness({ ...CLEAN, handoffEntries: [{ file: 'old.md', text: entry('2026-12-19T16:00:00Z', 'Fix the docs') }] });
    assert.deepEqual(legacy.problems, []);
    assert.equal(legacy.handoffLegacy, 1);
    assert.ok(Date.parse(RULE_SINCE) > Date.parse('2026-12-19T16:00:00Z'));
  });

  it('a CHANGELOG section that claims done and lists a doable remaining item fails', () => {
    const bad = '# Changelog\n\n## m1 - task complete\n\n- done with proof.\n- Remaining: fix the docs and add a test.\n';
    assert.equal(claimsComplete(bad), true);
    const result = validateCompleteness({ ...CLEAN, changelog: bad });
    assert.equal(result.problems.length, 1, result.problems.join('\n'));
    assert.match(result.problems[0] ?? '', /docs\/CHANGELOG\.md section "m1 - task complete": open item can be done now/);

    const honest = '# Changelog\n\n## m1 - task complete\n\n- done with proof.\n- Remaining: Chenzo signs the owner call.\n';
    assert.deepEqual(validateCompleteness({ ...CLEAN, changelog: honest }).problems, []);

    const notDone = '# Changelog\n\n## m1 - OPEN, not done\n\n- Remaining: fix the docs.\n';
    assert.equal(claimsComplete(notDone), false);
    assert.deepEqual(validateCompleteness({ ...CLEAN, changelog: notDone }).problems, []);
  });

  it('a completion audit report fails on an ungated open row and checks the Needs column', () => {
    const row = '| 1 | Write docs | chenzo-key |\n| 2 | Fix the tests | none |\n';
    const doc = (table: string): string => `# m1 complete audit\n\n## Remaining items\n\n| # | Item | Needs |\n| --- | --- | --- |\n${table}`;
    const bad = validateCompleteness({ ...CLEAN, auditDocs: [{ file: auditFile('m1-complete.md'), text: doc(row) }] });
    assert.equal(bad.problems.length, 1, bad.problems.join('\n'));
    assert.match(bad.problems[0] ?? '', /remaining item says needs none|not closed/);

    const ungated = doc('| 1 | Fix the docs and add a test | needs follow-up |\n');
    assert.match(validateCompleteness({ ...CLEAN, auditDocs: [{ file: auditFile('m1-complete.md'), text: ungated }] }).problems.join('\n'), /needs a gate in the Needs column/);

    const good = doc('| 1 | Deploy | chenzo-signature |\n| 2 | Verify source | chenzo-key |\n');
    assert.deepEqual(validateCompleteness({ ...CLEAN, auditDocs: [{ file: auditFile('m1-complete.md'), text: good }] }).problems, []);

    const old = '# m352 contract notes\n\n## Still open\n\n| # | Item | Why | What Chenzo must do |\n| --- | --- | --- | --- |\n| 1 | Deploy | no key here | Sign and send |\n';
    assert.deepEqual(validateCompleteness({ ...CLEAN, auditDocs: [{ file: auditFile('m352-contract-completeness.md'), text: old }] }).problems, []);
  });

  it('a scratch fixture with a fake complete row exits 1 with the reason, then exits 0 after removal', () => {
    const dir = fixtureRoot();
    try {
      const file = join(dir, 'OPEN-WORK.json');
      const withFake = {
        version: 1,
        items: [
          { id: 'm1', state: 'done', next: 'none', proof: 'x' },
          { id: 'm-fake', state: 'done', next: 'Fix the docs and add a test', proof: 'fake complete row' },
        ],
      };
      writeFileSync(file, JSON.stringify(withFake));
      const red = runCli(dir);
      assert.equal(red.status, 1, red.stdout);
      assert.match(red.stderr, /complete FAILED: 1 problem/);
      assert.match(red.stderr, /m-fake \(done\) next: open item can be done now/);
      assert.match(red.stderr, /Fix the docs and add a test/);

      writeFileSync(file, JSON.stringify({ version: 1, items: [{ id: 'm1', state: 'done', next: 'none', proof: 'x' }] }));
      const green = runCli(dir);
      assert.equal(green.status, 0, green.stderr);
      assert.match(green.stdout, /complete OK:/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('a copy of the check with a weakened gate matcher fails on a clean fixture', () => {
    const dir = fixtureRoot();
    const copy = join(dir, 'weakened-complete-check.ts');
    try {
      const source = readFileSync('scripts/complete-check.ts', 'utf8');
      const marker = 'export function gateFor(text: string): Gate | null {\n';
      assert.ok(source.includes(marker), 'the gateFor marker must exist to build the weakened copy');
      const weakened = source.replace(marker, `${marker}  void text;\n  return 'chenzo-decision';\n`);
      // Keep the original module path for nothing: the script imports only node built-ins.
      writeFileSync(copy, weakened);
      copyFileSync(join(dir, 'AGENTS.md'), join(dir, 'AGENTS.copy.md'));
      const run = spawnSync(process.execPath, ['--import', 'tsx', copy, '--root', dir], { encoding: 'utf8' });
      assert.equal(run.status, 1, run.stdout);
      assert.match(run.stderr, /complete-check weakened: gate matcher accepted the canary/);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('strict complete proof rule', () => {
  const fullProof =
    'npm run verify exit 0: all tests passed (3,386), strict lint clean, strict TypeScript clean, strict Python clean';
  const closedAt = '2027-01-01T01:00:00Z';

  it('accepts the full proof and names each missing clause', () => {
    assert.deepEqual(strictProofProblems(fullProof), []);
    const missing = strictProofProblems('npm run verify exit 0').join('\n');
    for (const clause of ['every test passed', 'strict lint', 'strict TypeScript', 'strict Python']) {
      assert.match(missing, new RegExp(clause));
    }
    assert.match(strictProofProblems(undefined).join('\n'), /proof is empty/);
    assert.ok(Date.parse(closedAt) >= Date.parse(STRICT_CHECK_SINCE));
  });

  it('refuses a done OPEN-WORK row closed after the cutoff with a weak proof, and accepts the full proof', () => {
    const row = (closed: string, proof: string): string =>
      JSON.stringify({ version: 1, items: [{ id: 'm1', state: 'done', next: 'none', closed, proof }] });
    const bad = validateCompleteness({ ...CLEAN, openWorkText: row(closedAt, 'done; it runs') });
    assert.ok(bad.problems.some((line) => /OPEN-WORK\.json item m1 \(done\) proof \(strict complete rule\): proof does not show exit 0/.test(line)), bad.problems.join('\n'));
    const good = validateCompleteness({ ...CLEAN, openWorkText: row(closedAt, fullProof) });
    assert.deepEqual(good.problems, []);
    const legacy = validateCompleteness({ ...CLEAN, openWorkText: row('2026-12-31T23:59:59Z', 'x') });
    assert.deepEqual(legacy.problems, [], 'rows closed before the strict cutoff are legacy history');
  });
});
