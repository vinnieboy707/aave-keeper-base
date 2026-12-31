// PURPOSE: Operator script that runs red check for aave-keeper-base.
/**
 * Failing must be an option: run a test that is deliberately wrong and require
 * the runner to report it as a failure. If it exits 0, verification is broken
 * and this script fails the build.
 */
import { spawnSync } from 'node:child_process';

const result = spawnSync('node', ['--import', 'tsx', '--test', 'tests-red/failing.test.ts'], {
  encoding: 'utf8',
  env: { ...process.env, NODE_NO_WARNINGS: '1' },
});

const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;

if (result.status === 0) {
  console.error('RED CHECK FAILED: the deliberately broken test passed, so failures are not being detected.');
  process.exit(1);
}

if (!output.includes('deliberate failure')) {
  console.error('RED CHECK FAILED: the test failed, but not on the expected assertion.');
  console.error(output.slice(0, 2000));
  process.exit(1);
}

const failing = (output.match(/(?:#|ℹ) fail (\d+)/) ?? [])[1] ?? '1';
console.log(`red check OK: deliberately broken test reported as failing (exit ${result.status}, ${failing} failed)`);
