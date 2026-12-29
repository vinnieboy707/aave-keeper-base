/**
 * Guard for the private submission path and configurable builder tip (2026-12-29).
 *
 * The test fails if private submission is on by default, if the builder tip is
 * non-zero by default, if Protect or bundle modes lose their endpoint or body,
 * if the tip is not a share of profit, or if a missing payment silently drops
 * the configured tip.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { Hex } from 'viem';
import {
  DEFAULT_BUILDER_TIP_SHARE_BPS,
  MAX_BUILDER_TIP_SHARE_BPS,
  planPrivateSubmission,
  privateSubmissionConfigFromEnv,
} from '../src/private-submission.js';
import { MAINNET_WRITE_URL } from '../src/write-path.js';
import { BUNDLE_RELAYS } from '../src/bundle.js';

describe('private submission defaults and environment', () => {
  it('is disabled by default and the builder tip is zero by default', () => {
    const cfg = privateSubmissionConfigFromEnv({});
    assert.equal(cfg.enabled, false);
    assert.equal(cfg.mode, 'protect');
    assert.equal(cfg.builderTipShareBps, 0);
    assert.equal(DEFAULT_BUILDER_TIP_SHARE_BPS, 0);
    const plan = planPrivateSubmission({
      cfg,
      targetBlock: 100,
      signedLiquidationTxs: ['0x01' as Hex],
      netProfitUsd: 100,
      ethUsd: 3_000,
      floorUsd: 10,
    });
    assert.equal(plan.ok, false);
    if (!plan.ok) assert.equal(plan.rule, 'private-submission-off');
  });

  it('rejects an unknown mode or a tip share outside the allowed range', () => {
    assert.throws(
      () => privateSubmissionConfigFromEnv({ PRIVATE_SUBMISSION: 'true', PRIVATE_SUBMISSION_MODE: 'public' }),
      /PRIVATE_SUBMISSION_MODE/,
    );
    assert.throws(
      () => privateSubmissionConfigFromEnv({ BUILDER_TIP_SHARE_BPS: '-1' }),
      /BUILDER_TIP_SHARE_BPS/,
    );
    assert.throws(
      () => privateSubmissionConfigFromEnv({ BUILDER_TIP_SHARE_BPS: String(MAX_BUILDER_TIP_SHARE_BPS + 1) }),
      /BUILDER_TIP_SHARE_BPS/,
    );
  });

  it('documents both env names in .env.example and data/env-canon.json', () => {
    const example = readFileSync('.env.example', 'utf8');
    const canon = readFileSync('data/env-canon.json', 'utf8');
    assert.match(example, /PRIVATE_SUBMISSION/);
    assert.match(example, /BUILDER_TIP_SHARE_BPS/);
    assert.match(canon, /"PRIVATE_SUBMISSION"/);
    assert.match(canon, /"BUILDER_TIP_SHARE_BPS"/);
  });
});

describe('the two private submission modes', () => {
  it('plans Flashbots Protect with the exact fixed write URL', () => {
    const cfg = privateSubmissionConfigFromEnv({ PRIVATE_SUBMISSION: 'true' });
    const plan = planPrivateSubmission({
      cfg,
      targetBlock: 77,
      signedLiquidationTxs: ['0x01' as Hex],
      netProfitUsd: 100,
      ethUsd: 3_000,
      floorUsd: 10,
    });
    assert.equal(plan.ok, true);
    if (plan.ok) {
      assert.equal(plan.mode, 'protect');
      if (plan.mode === 'protect') {
        assert.equal(plan.endpoint, MAINNET_WRITE_URL);
        assert.equal(plan.builderTipWei, 0n);
        assert.equal(plan.tipEnabled, false);
      }
    }
  });

  it('plans a builder bundle with a tip as a configured share of profit', () => {
    const cfg = privateSubmissionConfigFromEnv({
      PRIVATE_SUBMISSION: 'true',
      PRIVATE_SUBMISSION_MODE: 'bundle',
      BUILDER_TIP_SHARE_BPS: '1500',
    });
    assert.equal(cfg.enabled, true);
    assert.equal(cfg.mode, 'bundle');
    assert.equal(cfg.builderTipShareBps, 1500);
    const plan = planPrivateSubmission({
      cfg,
      targetBlock: 0x7b,
      signedLiquidationTxs: ['0x01' as Hex],
      signedPaymentTx: '0x02' as Hex,
      netProfitUsd: 10,
      ethUsd: 3_000,
      floorUsd: 1,
    });
    assert.equal(plan.ok, true);
    if (plan.ok && plan.mode === 'bundle') {
      assert.equal(plan.tipEnabled, true);
      assert.equal(plan.builderTipWei, 500_000_000_000_000n, '15% of $10 at $3000 ETH is 0.0005 ETH');
      assert.deepEqual(plan.txs, ['0x01', '0x02']);
      assert.deepEqual(plan.relays, [...BUNDLE_RELAYS]);
      const body = JSON.parse(plan.body) as {
        method: string;
        params: [{ txs: string[]; blockNumber: string }];
      };
      assert.equal(body.method, 'eth_sendBundle');
      assert.equal(body.params[0].blockNumber, '0x7b');
      assert.deepEqual(body.params[0].txs, ['0x01', '0x02']);
    } else {
      assert.fail('bundle plan was not a bundle');
    }
  });

  it('leaves the tip off when the share is not configured and refuses a missing payment when it is', () => {
    const off = privateSubmissionConfigFromEnv({
      PRIVATE_SUBMISSION: 'true',
      PRIVATE_SUBMISSION_MODE: 'bundle',
    });
    assert.equal(off.builderTipShareBps, 0);
    const noTip = planPrivateSubmission({
      cfg: off,
      targetBlock: 10,
      signedLiquidationTxs: ['0x01' as Hex],
      netProfitUsd: 10,
      ethUsd: 3_000,
      floorUsd: 1,
    });
    assert.equal(noTip.ok, true);
    if (noTip.ok && noTip.mode === 'bundle') {
      assert.equal(noTip.tipEnabled, false);
      assert.equal(noTip.builderTipWei, 0n);
      assert.deepEqual(noTip.txs, ['0x01']);
    }

    const on = privateSubmissionConfigFromEnv({
      PRIVATE_SUBMISSION: 'true',
      PRIVATE_SUBMISSION_MODE: 'bundle',
      BUILDER_TIP_SHARE_BPS: '1000',
    });
    const missing = planPrivateSubmission({
      cfg: on,
      targetBlock: 10,
      signedLiquidationTxs: ['0x01' as Hex],
      netProfitUsd: 10,
      ethUsd: 3_000,
      floorUsd: 1,
    });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.rule, 'builder-payment-missing');

    const overCap = planPrivateSubmission({
      cfg: on,
      targetBlock: 10,
      signedLiquidationTxs: ['0x01' as Hex],
      signedPaymentTx: '0x02' as Hex,
      netProfitUsd: 100_000,
      ethUsd: 3_000,
      floorUsd: 1,
    });
    assert.equal(overCap.ok, false);
    if (!overCap.ok) assert.match(overCap.rule, /bid-above-ceiling/);
  });

  it('cannot sign or send on its own', () => {
    const source = readFileSync('src/private-submission.ts', 'utf8');
    for (const forbidden of ['privateKey', 'signTransaction', 'sendRawTransaction', 'createWalletClient', 'fetch(']) {
      assert.equal(source.includes(forbidden), false, `src/private-submission.ts must not contain ${forbidden}`);
    }
  });
});
