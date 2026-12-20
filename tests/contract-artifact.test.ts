/**
 * The pretest step that makes `npm test` true on a clean clone.
 *
 * `contracts/build` is compiler output and `.gitignore` holds it, and two test
 * files read it: `tests/chains.test.ts` spawns `scripts/deploy.ts`, and
 * `tests/spec-check.test.ts` reads both ABIs at import. So `npm test` alone used
 * to fail on a fresh clone with ENOENT, and the report called it a test failure.
 * The fix is `scripts/ensure-contract-artifact.mjs`, run by the `pretest` hook: it
 * builds the artifact when it is missing and does nothing when it is there.
 *
 * Each case below uses a temporary root and a stub build, so both paths run here
 * without a compiler and without touching this tree:
 *
 *   - artifact absent, build works       → exit 0, the artifact exists
 *   - artifact present, build would fail → exit 0, the build never ran
 *   - build exits non-zero               → exit 1, one line naming the file and the command
 *   - build exits 0 and writes nothing   → exit 1, same line: a lying build cannot pass
 *   - one artifact missing of three      → exit 1, and only that file is named
 *
 * The last case runs the real step on this tree and requires exit 0.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, describe, it } from 'node:test';
import { ARTIFACT_PATH, ROUTER_ARTIFACT_PATH } from '../src/spec.js';

const GUARD = 'scripts/ensure-contract-artifact.mjs';
const BUILD = 'npm run compile:contract';
const FLASH_ABI = ARTIFACT_PATH;
const FLASH_BIN = ARTIFACT_PATH.replace(/\.abi$/, '.bin');
const ROUTER_ABI = ROUTER_ARTIFACT_PATH;
const ROUTER_BIN = ROUTER_ARTIFACT_PATH.replace(/\.abi$/, '.bin');
const ARTIFACTS = [FLASH_ABI, FLASH_BIN, ROUTER_ABI, ROUTER_BIN];
const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { scripts?: Record<string, string> };

const roots: string[] = [];
after(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

/** A temporary root: the fixture the guard runs against. */
function fixture(): string {
  const root = mkdtempSync(join(tmpdir(), 'artifact-guard-'));
  roots.push(root);
  return root;
}

/** Write a stub build into the fixture and return the command that runs it. */
function stub(root: string, body: string): string {
  writeFileSync(join(root, 'build.mjs'), body);
  return `"${process.execPath}" build.mjs`;
}

/** Write one of the artifacts, as a compile would. */
function writeArtifact(root: string, file: string, content = '[]'): void {
  mkdirSync(join(root, 'contracts', 'build'), { recursive: true });
  writeFileSync(join(root, file), content);
}

function runGuard(root: string, build: string): { status: number | null; output: string } {
  const result = spawnSync(process.execPath, [resolve(GUARD), '--root', root, '--build', build], {
    encoding: 'utf8',
  });
  return { status: result.status, output: `${result.stdout ?? ''}${result.stderr ?? ''}` };
}

/** The build writes all three artifacts, as `solcjs` does. */
const GOOD_BUILD = `
import { mkdirSync, writeFileSync } from 'node:fs';
mkdirSync('contracts/build', { recursive: true });
for (const file of ${JSON.stringify(ARTIFACTS)}) writeFileSync(file, '[]');
`;

describe('the pretest step', () => {
  it('wires the guard into npm test, before the suite and without a skip', () => {
    const scripts = pkg.scripts ?? {};
    assert.equal(scripts.pretest, `node ${GUARD}`, 'npm test must run the guard first');
    assert.match(scripts.test ?? '', /node --import tsx --test tests\/\*\.test\.ts/);
    for (const [name, value] of Object.entries(scripts)) {
      assert.doesNotMatch(value, /--test-skip|--test-only|\.skip\(/, `${name} skips a test`);
    }
  });

  it('guards exactly the artifacts the suite reads', () => {
    // `src/spec.ts` names the two ABIs; `scripts/deploy.ts` reads the same ABI and
    // the `.bin`. A reader that adds a fourth file must add it here too, or this
    // test fails.
    const text = readFileSync(GUARD, 'utf8');
    for (const file of ARTIFACTS) assert.ok(text.includes(file), `${GUARD} does not guard ${file}`);
    const deploy = readFileSync('scripts/deploy.ts', 'utf8');
    assert.ok(deploy.includes('${ARTIFACT}.bin'), 'deploy.ts reads the FlashLiquidator bytecode');
    assert.ok(deploy.includes('${ROUTE_ARTIFACT}.bin'), 'deploy.ts reads the RouteExecutor bytecode');
  });

  it('builds the artifact when it is missing', () => {
    const root = fixture();
    const { status, output } = runGuard(root, stub(root, GOOD_BUILD));
    assert.equal(status, 0, output);
    for (const file of ARTIFACTS) assert.ok(existsSync(join(root, file)), `${file} was not built`);
    assert.match(output, /pretest: built the contract artifact with `npm run compile:contract`/);
  });

  it('does not compile when the artifact is there, so a warm clone stays fast', () => {
    const root = fixture();
    for (const file of ARTIFACTS) writeArtifact(root, file);
    // A build that would fail proves it never ran; the marker proves it never started.
    const build = stub(root, `import { writeFileSync } from 'node:fs'; writeFileSync('build-ran', ''); process.exit(1);`);
    const { status, output } = runGuard(root, build);
    assert.equal(status, 0, output);
    assert.equal(output, '', 'a warm tree prints nothing');
    assert.equal(existsSync(join(root, 'build-ran')), false, 'the build ran on a warm tree');
  });

  it('fails with one line naming the artifact and the command when the build fails', () => {
    const root = fixture();
    const build = stub(root, `console.error('solcjs: command not found'); process.exit(3);`);
    const { status, output } = runGuard(root, build);
    assert.equal(status, 1, 'a missing artifact after a failed build must exit non-zero');
    const lines = output.split('\n').filter((line) => line.startsWith('pretest:'));
    assert.equal(lines.length, 1, `expected one clear line, got:\n${output}`);
    for (const file of ARTIFACTS) assert.ok(lines[0]?.includes(file), `the line does not name ${file}`);
    assert.ok(lines[0]?.includes(BUILD), 'the line does not name the command that makes it');
    assert.ok(lines[0]?.includes('not a pass'), 'the line does not say this is not a pass');
    // The build's own message stays visible: it is what says "no solc".
    assert.match(output, /solcjs: command not found/);
  });

  it('fails when the build exits 0 and writes nothing: a lying build cannot pass', () => {
    const root = fixture();
    const { status, output } = runGuard(root, stub(root, 'process.exit(0);'));
    assert.equal(status, 1, 'exit 0 without the artifact must not read as a pass');
    assert.match(output, /pretest: .*(is|are) not there: `npm run compile:contract` exited 0/);
    assert.ok(output.includes(FLASH_ABI), 'the line does not name the missing artifact');
  });

  it('names only the artifact that is missing', () => {
    const root = fixture();
    writeArtifact(root, FLASH_ABI);
    writeArtifact(root, FLASH_BIN);
    const { status, output } = runGuard(root, stub(root, 'process.exit(0);'));
    assert.equal(status, 1, output);
    assert.ok(output.includes(ROUTER_ABI), 'the line does not name the missing artifact');
    assert.equal(output.includes(FLASH_ABI), false, 'the line names an artifact that is there');
  });

  it('exits 0 on this tree', () => {
    // The real invocation, with no flags: it builds only if the artifact is absent.
    const result = spawnSync(process.execPath, [GUARD], { encoding: 'utf8' });
    assert.equal(result.status, 0, `${result.stdout ?? ''}${result.stderr ?? ''}`);
  });
});
