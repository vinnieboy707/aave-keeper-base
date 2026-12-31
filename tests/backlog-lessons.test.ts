// PURPOSE: Test file that checks backlog lessons.test for aave-keeper-base.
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

  it('m376: health read failure has its own error and liquidateRoute reads health once', () => {
    const source = readFileSync(join(ROOT, 'contracts/FlashLiquidator.sol'), 'utf8');
    assert.match(source, /error HealthReadFailed\(\);/);
    const requireBody = bodyOf(source, '_requireLiquidatable');
    assert.match(requireBody, /if \(!ok \|\| data\.length < 192\) revert HealthReadFailed\(\);/);
    assert.ok(!requireBody.includes('BorrowerHealthy(user, 0)'), 'a failed health read must not look like a healthy borrower');
    const routeBody = bodyOf(source, 'liquidateRoute');
    assert.ok(!routeBody.includes('_requireLiquidatable('), 'liquidateRoute must not duplicate _liquidateRoute health read');
  });

  it('m376: operator cannot be owner, bribe uses call, and UniversalExecutor closes its loan binding', () => {
    const flash = readFileSync(join(ROOT, 'contracts/FlashLiquidator.sol'), 'utf8');
    assert.match(bodyOf(flash, 'setOperator'), /if \(operator_ == owner\) revert BadRoles\(\);/);
    const settle = flash.slice(flash.indexOf('function _settleLiquidationPlan'), flash.indexOf('function _settleLiquidationPlan') + 6000);
    assert.match(settle, /_setPendingBribe\(bribe\);/);
    assert.ok(!settle.includes('.transfer(bribe)'));
    const pay = bodyOf(flash, '_payPendingBribe');
    assert.match(pay, /\(bool paid,\) = payable\(block\.coinbase\)\.call\{value: bribe\}\(""\);/);
    assert.match(pay, /if \(!paid\) revert BribeFailed\(\);/);
    assert.ok(!pay.includes('.transfer(bribe)'));
    const uni = readFileSync(join(ROOT, 'contracts/UniversalExecutor.sol'), 'utf8');
    assert.match(bodyOf(uni, 'setOperator'), /if \(operator_ == owner\) revert BadRoles\(\);/);
    const exec = bodyOf(uni, 'executePlan');
    assert.match(exec, /if \(pending != bytes32\(0\) \|\| _activeProvider != address\(0\)\) revert NotPending\(\);/);
    const settleU = bodyOf(uni, '_settle');
    assert.match(settleU, /_runLegs\(plan, seized\) \+ unspent/);
    assert.match(settleU, /profitFloorBps/);
  });

  it('m376: C2 bubbles the last Aave reason, C5 uses transient flash slot, C6 names treasury profit', () => {
    const flash = readFileSync(join(ROOT, 'contracts/FlashLiquidator.sol'), 'utf8');
    const attempt = bodyOf(flash, '_attemptLiquidation');
    assert.match(attempt, /catch \(bytes memory reason\)/);
    assert.match(attempt, /revert\(add\(reason, 0x20\), mload\(reason\)\)/);
    assert.ok(!flash.includes('bytes32 internal _pendingFlash;'), 'pending flash binding must not occupy a storage slot');
    assert.match(flash, /function _setPendingFlash\(bytes32 value\) internal/);
    assert.match(bodyOf(flash, '_setPendingFlash'), /tstore\(3, value\)/);
    assert.match(bodyOf(flash, '_pendingFlashHash'), /tload\(3\)/);
    assert.match(flash, /pays profit only\n \*      to the immutable cold owner/);
    const ownerDoc = flash.slice(flash.indexOf('@notice Cold key'), flash.indexOf('address public immutable owner'));
    assert.match(ownerDoc, /receives all profit/);
  });

  it('does not depend on the removed PriceOracleSentinel (Aave V3.7)', () => {
    assert.equal(decodeLiquidationProtocolFeeBps(2000n << 152n), 2000, 'the Aave V3.7 config decoder from src/liquidation-math.ts is live');
    const files = [...sourceFiles(join(ROOT, 'src')), ...sourceFiles(join(ROOT, 'contracts'))]
      .filter((file) => !file.includes(`${join('contracts', 'build')}`) && !file.includes(`${join('contracts', 'test')}`));
    const hits = files.filter((file) => /PriceOracleSentinel/.test(readFileSync(file, 'utf8')));
    assert.deepEqual(hits, []);
  });
});
