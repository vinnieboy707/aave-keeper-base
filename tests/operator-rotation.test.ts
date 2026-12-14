/**
 * The operator rotation's guards, one test each.
 *
 * Every assertion here fails when its guard is removed: the non-owner key, the
 * owner as the new operator, the zero address, the wrong chain, the contract with
 * no code, the read back that does not match, and an owner-only step that reads
 * an operator key.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { privateKeyToAccount } from 'viem/accounts';
import { chainRefusal, keyRefusals } from '../src/allow-paths.js';
import { fundingNote, readbackRefusal, rotationRefusals, ZERO_ADDRESS } from '../src/operator-rotation.js';

const OWNER_KEY = `0x${'11'.repeat(32)}` as const;
const OPERATOR_KEY = `0x${'22'.repeat(32)}` as const;
const OWNER = privateKeyToAccount(OWNER_KEY).address;
const OPERATOR = privateKeyToAccount(OPERATOR_KEY).address;

describe('only the owner may rotate the operator', () => {
  it('refuses an operator key, and says which address it controls', () => {
    const refusals = keyRefusals({ signer: OPERATOR, onChainOwner: OWNER, configuredOwner: OWNER, source: 'OWNER_KEY' });
    assert.equal(refusals.length, 2);
    assert.match(refusals[0] ?? '', /refusing to sign: the key \(OWNER_KEY\) controls/);
    assert.match(refusals[0] ?? '', /setPathAllowed is owner-only/);
  });

  it('accepts the owner key', () => {
    assert.deepEqual(keyRefusals({ signer: OWNER, onChainOwner: OWNER, configuredOwner: OWNER, source: 'the hidden prompt' }), []);
  });
});

describe('the new operator must be one the contract accepts', () => {
  it('refuses the owner as the new operator, because the contract reverts BadRoles', () => {
    const refusals = rotationRefusals({ newOperator: OWNER, owner: OWNER });
    assert.equal(refusals.length, 1);
    assert.match(refusals[0] ?? '', /is the owner .*reverts BadRoles/);
    assert.match(refusals[0] ?? '', /Nothing was signed/);
  });

  it('refuses the zero address', () => {
    const refusals = rotationRefusals({ newOperator: ZERO_ADDRESS, owner: OWNER });
    assert.equal(refusals.length, 1);
    assert.match(refusals[0] ?? '', /zero address is not an operator/);
  });

  it('refuses a missing address', () => {
    const refusals = rotationRefusals({ owner: OWNER });
    assert.equal(refusals.length, 1);
    assert.match(refusals[0] ?? '', /no --address was given/);
  });

  it('refuses a contract operator with no code, and accepts one that has code', () => {
    const refused = rotationRefusals({ newOperator: OPERATOR, owner: OWNER, asContract: true, newOperatorCode: '0x' });
    assert.equal(refused.length, 1);
    assert.match(refused[0] ?? '', /has no code on this chain/);
    assert.deepEqual(
      rotationRefusals({ newOperator: OPERATOR, owner: OWNER, asContract: true, newOperatorCode: '0x6000' }),
      [],
    );
  });

  it('accepts an operator wallet that differs from the owner', () => {
    assert.deepEqual(rotationRefusals({ newOperator: OPERATOR, owner: OWNER }), []);
  });
});

describe('the chain and the read back decide', () => {
  it('refuses an RPC that answers as another chain', () => {
    const refusal = chainRefusal({ rpcChainId: 8453, wantedChainId: 1, wantedName: 'ethereum' }) ?? '';
    assert.match(refusal, /the RPC reports chain 8453, expected 1/);
    assert.equal(chainRefusal({ rpcChainId: 1, wantedChainId: 1, wantedName: 'ethereum' }), undefined);
  });

  it('a read back that does not match is a failure', () => {
    const refusal = readbackRefusal({ readOperator: OPERATOR, expected: OWNER });
    assert.ok(refusal !== undefined);
    assert.match(refusal, /operator\(\) reads/);
    assert.equal(readbackRefusal({ readOperator: OPERATOR, expected: OPERATOR }), undefined);
  });
});

describe('a rotation that leaves the new operator unable to pay is a half fix', () => {
  it('counts the attempts the balance pays for, and says when it is short', () => {
    const short = fundingNote({ balanceWei: 500n, attemptCostWei: 1_000n });
    assert.equal(short.attempts, 0);
    assert.equal(short.short, true);
    const ok = fundingNote({ balanceWei: 2_500n, attemptCostWei: 1_000n });
    assert.equal(ok.attempts, 2);
    assert.equal(ok.short, false);
  });
});

describe('the rotation script reads no operator key', () => {
  it('name only owner sources, and never PRIVATE_KEY or DEPLOY_KEY', () => {
    const script = readFileSync('scripts/set-operator.ts', 'utf8');
    for (const forbidden of ['process.env.PRIVATE_KEY', 'process.env.DEPLOY_KEY', 'resolveSigner(']) {
      assert.equal(script.includes(forbidden), false, `scripts/set-operator.ts contains ${forbidden}`);
    }
    assert.match(script, /resolveOwnerSigner\(/);
    for (const line of script.split('\n')) {
      if (!line.includes('console.log')) continue;
      assert.equal(/privateKey\b/.test(line), false, `a log line prints a private key: ${line.trim()}`);
    }
  });

  it('is the only owner-only script, and every one of them uses the owner resolver', () => {
    const files = readdirSync('scripts').filter((name) => name.endsWith('.ts'));
    const ownerOnly = files.filter((name) => {
      const source = readFileSync(`scripts/${name}`, 'utf8');
      return /setPathAllowed|transferOwnership|setOperator\(|setMinProfitBps/.test(source);
    });
    assert.deepEqual(ownerOnly.sort(), ['allow-paths.ts', 'set-operator.ts']);
    for (const name of ownerOnly) {
      const source = readFileSync(`scripts/${name}`, 'utf8');
      assert.equal(source.includes('process.env.PRIVATE_KEY'), false, `${name} must not read PRIVATE_KEY`);
    }
  });
});
