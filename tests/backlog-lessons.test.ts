import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { decodeLiquidationProtocolFeeBps } from '../src/liquidation-math.js';

const ROOT = process.cwd();

function bodyOf(source: string, functionName: string): string {
  const marker = `function ${functionName}(`;
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `${functionName} must exist`);
  const open = source.indexOf('{', start);
  assert.ok(open >= 0, `${functionName} must have a body`);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(start, i + 1);
    }
  }
  throw new Error(`${functionName} body did not close`);
}

function signatureOf(source: string, functionName: string): string {
  const start = source.indexOf(`function ${functionName}(`);
  assert.ok(start >= 0, `${functionName} must exist`);
  return source.slice(start, source.indexOf('{', start));
}

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...sourceFiles(full));
    else if (entry.name.endsWith('.ts') || entry.name.endsWith('.sol')) out.push(full);
  }
  return out;
}

describe('backlog and link contract rules', () => {
  it('every admin setter in the contracts is owner-gated and emits an event', () => {
    const cases: { file: string; fn: string; event: string; modifier?: RegExp }[] = [
      { file: 'contracts/FlashLiquidator.sol', fn: 'setAllowedPool', event: 'AllowedPoolChanged' },
      { file: 'contracts/FlashLiquidator.sol', fn: 'setAllowedV4Pool', event: 'AllowedV4PoolChanged' },
      { file: 'contracts/FlashLiquidator.sol', fn: 'setV2Fee', event: 'V2FeeChanged' },
      { file: 'contracts/UniversalExecutor.sol', fn: 'setV2Fee', event: 'V2FeeChanged', modifier: /onlyOwner/ },
      { file: 'contracts/UniversalExecutor.sol', fn: 'setMaxLoan', event: 'MaxLoanChanged', modifier: /onlyOwner/ },
    ];
    for (const item of cases) {
      const source = readFileSync(join(ROOT, item.file), 'utf8');
      assert.match(source, new RegExp(`event ${item.event}\\(`), `${item.file} must declare event ${item.event}`);
      const body = bodyOf(source, item.fn);
      assert.ok(body.includes(`emit ${item.event}(`), `${item.fn} must emit ${item.event}`);
      const guarded = item.modifier !== undefined
        ? item.modifier.test(signatureOf(source, item.fn))
        : body.includes('msg.sender != owner');
      assert.ok(guarded, `${item.fn} must be owner-gated`);
    }
  });

  it('no contract or source file uses tx.origin or selfdestruct', () => {
    const files = [...sourceFiles(join(ROOT, 'src')), ...sourceFiles(join(ROOT, 'contracts'))]
      .filter((file) => !file.includes(`${join('contracts', 'build')}`) && !file.includes(`${join('contracts', 'test')}`));
    const bad: string[] = [];
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      if (/\btx\.origin\b/.test(text)) bad.push(`${file}: tx.origin`);
      if (/\bselfdestruct\s*\(/.test(text)) bad.push(`${file}: selfdestruct`);
    }
    assert.deepEqual(bad, []);
  });

  it('does not depend on the removed PriceOracleSentinel (Aave V3.7)', () => {
    assert.equal(decodeLiquidationProtocolFeeBps(2000n << 152n), 2000, 'the Aave V3.7 config decoder from src/liquidation-math.ts is live');
    const files = [...sourceFiles(join(ROOT, 'src')), ...sourceFiles(join(ROOT, 'contracts'))]
      .filter((file) => !file.includes(`${join('contracts', 'build')}`) && !file.includes(`${join('contracts', 'test')}`));
    const hits = files.filter((file) => /PriceOracleSentinel/.test(readFileSync(file, 'utf8')));
    assert.deepEqual(hits, []);
  });
});
