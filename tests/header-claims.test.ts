import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

/** Source files that had no header at the audit date. Tracked, not hidden: the guard fails on any new one. */
const HEADERLESS_BASELINE = new Set([
  'src/abi.ts', 'src/borrowers.ts', 'src/chain.ts', 'src/config.ts', 'src/decisions.ts', 'src/execute.ts',
  'src/fatal.ts', 'src/flash.ts', 'src/hot-list.ts', 'src/index.ts', 'src/keeper.ts', 'src/logger.ts',
  'src/market.ts', 'src/oracle-feed.ts', 'src/outcomes.ts', 'src/policy.ts',
]);

function sourceFiles(): string[] {
  return [
    ...readdirSync('src').filter((name) => name.endsWith('.ts')).map((name) => `src/${name}`),
    ...readdirSync('cloud-brain/src').filter((name) => name.endsWith('.ts')).map((name) => `cloud-brain/src/${name}`),
  ];
}

function headerOf(source: string): string | undefined {
  return /^\s*(\/\*\*[\s\S]*?\*\/|\/\/[^\n]*)/.exec(source)?.[1];
}

describe('source header claims', () => {
  it('every source file has a header, or is on the tracked headerless baseline', () => {
    const missing = sourceFiles().filter((file) => headerOf(readFileSync(file, 'utf8')) === undefined && !HEADERLESS_BASELINE.has(file));
    assert.deepEqual(missing, [], 'new source files must start with a header that names what the file does');
  });

  it('every repo path named in a header exists', () => {
    const broken: string[] = [];
    for (const file of sourceFiles()) {
      const header = headerOf(readFileSync(file, 'utf8'));
      if (header === undefined) continue;
      for (const match of header.matchAll(/\b((?:src|scripts|contracts|cloud-brain|docs|spec|db|data)\/[\w./-]+\.(?:ts|mjs|js|sol|json|sql|md))\b/g)) {
        const path = match[1] ?? '';
        if (!existsSync(path)) broken.push(`${file}: ${path}`);
      }
    }
    assert.deepEqual(broken, [], 'a header that cites a missing file overstates the implementation');
  });

  it('the headerless baseline has no stale entries', () => {
    const stale = [...HEADERLESS_BASELINE].filter((file) => !sourceFiles().includes(file) || headerOf(readFileSync(file, 'utf8')) !== undefined);
    assert.deepEqual(stale, [], 'remove a file from HEADERLESS_BASELINE once it has a header');
  });
});
