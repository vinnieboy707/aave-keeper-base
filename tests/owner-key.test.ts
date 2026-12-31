// PURPOSE: Test file that checks owner key.test for aave-keeper-base.
/**
 * The owner key rule: an owner-only action uses a key that can do it, and never
 * an operator key.
 *
 * The bug this covers: at 23:40 on a phone, the allowlist step read `PRIVATE_KEY`
 * (the old operator), signed nothing, and refused at the owner check. The refusal
 * was right; the fallback was the bug.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { describe, it } from 'node:test';
import { privateKeyToAccount } from 'viem/accounts';
import type { Address } from 'viem';
import { NEVER_OWNER_SOURCES, ownerSignerPlan, resolveOwnerSigner } from '../src/signer.js';
import { keyRefusals } from '../src/allow-paths.js';

const OWNER_KEY = `0x${'11'.repeat(32)}` as const;
const OPERATOR_KEY = `0x${'22'.repeat(32)}` as const;
const OWNER = privateKeyToAccount(OWNER_KEY).address;
const OPERATOR = privateKeyToAccount(OPERATOR_KEY).address;
const STRANGER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as Address;

describe('an owner-only step never uses an operator key', () => {
  it('finds no owner key when only PRIVATE_KEY and the keeper keystore are set, so it must prompt', () => {
    assert.equal(ownerSignerPlan({ PRIVATE_KEY: OPERATOR_KEY }), undefined);
    assert.equal(ownerSignerPlan({ PRIVATE_KEY: OPERATOR_KEY, KEYSTORE_FILE: '/tmp/ks.json' }), undefined);
    assert.equal(resolveOwnerSigner({ PRIVATE_KEY: OPERATOR_KEY }), undefined);
  });

  it('never reads DEPLOY_KEY or the deploy keystore either', () => {
    assert.equal(ownerSignerPlan({ DEPLOY_KEY: OPERATOR_KEY }), undefined);
    assert.equal(ownerSignerPlan({ DEPLOY_KEYSTORE_FILE: '/tmp/ks.json' }), undefined);
    assert.equal(resolveOwnerSigner({ DEPLOY_KEY: OPERATOR_KEY }), undefined);
    assert.deepEqual([...NEVER_OWNER_SOURCES], ['PRIVATE_KEY', 'DEPLOY_KEY', 'KEYSTORE_FILE', 'DEPLOY_KEYSTORE_FILE']);
  });

  it('uses OWNER_KEY when it is set, and says so', () => {
    const owner = resolveOwnerSigner({ OWNER_KEY, PRIVATE_KEY: OPERATOR_KEY });
    assert.equal(owner?.source, 'OWNER_KEY');
    assert.equal(owner?.address, OWNER);
  });

  it('refuses two owner sources instead of choosing one', () => {
    assert.throws(
      () => ownerSignerPlan({ OWNER_KEY, OWNER_KEYSTORE_FILE: '/tmp/ks.json' }),
      /two owner key sources is ambiguous/,
    );
    // A keystore that is otherwise valid must still be refused, so the rule is
    // the ambiguity and not the missing password.
    assert.throws(
      () =>
        ownerSignerPlan({
          OWNER_KEY,
          OWNER_KEYSTORE_FILE: '/tmp/ks.json',
          OWNER_KEYSTORE_PASSWORD: 'x',
        }),
      /two owner key sources is ambiguous/,
    );
  });

  it('refuses an owner keystore with no password', () => {
    assert.throws(() => ownerSignerPlan({ OWNER_KEYSTORE_FILE: '/tmp/ks.json' }), /no password is:/);
  });
});

describe('the key is checked against owner() before signing', () => {
  it('refuses a key that is not the contract owner, and names the source', () => {
    const refusals = keyRefusals({
      signer: OPERATOR,
      onChainOwner: STRANGER,
      configuredOwner: undefined,
      source: 'the hidden prompt',
    });
    assert.equal(refusals.length, 1);
    assert.match(refusals[0] ?? '', /refusing to sign: the key \(the hidden prompt\) controls/);
    assert.match(refusals[0] ?? '', new RegExp(`but the contract owner is ${STRANGER}`));
    assert.match(refusals[0] ?? '', /setPathAllowed is owner-only/);
  });

  it('refuses a key that disagrees with OWNER_ADDRESS', () => {
    const refusals = keyRefusals({ signer: OPERATOR, onChainOwner: OPERATOR, configuredOwner: OWNER, source: 'OWNER_KEY' });
    assert.equal(refusals.length, 1);
    assert.match(refusals[0] ?? '', /OWNER_ADDRESS/);
  });

  it('accepts the owner and prints the source, never the key', () => {
    assert.deepEqual(
      keyRefusals({ signer: OWNER, onChainOwner: OWNER, configuredOwner: OWNER, source: 'OWNER_KEY' }),
      [],
    );
    const script = readFileSync('scripts/allow-paths.ts', 'utf8');
    assert.match(script, /\(from \$\{source\}\)/, 'the signer line prints where the key came from');
    for (const line of script.split('\n')) {
      if (!line.includes('console.log')) continue;
      assert.equal(/privateKey\b/.test(line), false, `a log line prints a private key: ${line.trim()}`);
    }
  });
});

describe('no owner-only script reads an operator key', () => {
  it('the allowlist step names only owner sources', () => {
    const script = readFileSync('scripts/allow-paths.ts', 'utf8');
    for (const forbidden of ['process.env.PRIVATE_KEY', 'process.env.DEPLOY_KEY', 'resolveSigner(']) {
      assert.equal(script.includes(forbidden), false, `scripts/allow-paths.ts contains ${forbidden}`);
    }
    assert.match(script, /resolveOwnerSigner\(/);
  });

  it('every script that calls an owner-only function imports the owner resolver', () => {
    const files = readdirSync('scripts').filter((name) => name.endsWith('.ts'));
    // `deploy.ts` passes the owner to the constructor and prints the follow-up owner
    // calls in its post-deploy message; it signs with the deployer key, never the
    // owner key. `deploy-universal.ts` prints the plan only and signs nothing.
    const planOnly = new Set(['deploy.ts', 'deploy-universal.ts']);
    const ownerOnly = files.filter((name) => {
      if (planOnly.has(name)) return false;
      const source = readFileSync(`scripts/${name}`, 'utf8');
      return /setPathAllowed|transferOwnership|setOperator\(|setMinProfitBps|rescueToken/.test(source);
    });
    assert.deepEqual(
      ownerOnly.sort(),
      ['allow-paths.ts', 'rescue-tokens.ts', 'set-min-profit-bps.ts', 'set-operator.ts'],
      'this list is the owner-only surface; a new entry needs the same rule',
    );
    for (const name of ownerOnly) {
      const source = readFileSync(`scripts/${name}`, 'utf8');
      assert.match(source, /resolveOwnerSigner\(/, `${name} must use the owner resolver`);
      assert.equal(source.includes('process.env.PRIVATE_KEY'), false, `${name} must not read PRIVATE_KEY`);
    }
  });
});
