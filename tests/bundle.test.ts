// PURPOSE: Test file that checks bundle.test for aave-keeper-base.
/**
 * The bundle send path's guards, one test each.
 *
 * Every test here fails when its rule is removed: the wrong-block reuse, the bid
 * ceiling, the floor after the bid, the second submission on a claimed nonce, a
 * relay that fails without blocking the other, and the operator rule.
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { Address, Hex } from 'viem';
import {
  BUNDLE_MAX_BID_WEI,
  BUNDLE_PROFIT_SHARE_BPS,
  NonceBook,
  bundleBid,
  bundleBody,
  bundleCostWei,
  bundleGas,
  bundleWindow,
  paymentTx,
  postBundleRelay,
  resolveFeeRecipient,
  submitBundle,
  type RelayFetch,
} from '../src/bundle.js';

const SIGNED = `0x${'ab'.repeat(64)}` as Hex;
const FEE_RECIPIENT = '0x95222290DD7278Aa3Ddd389Cc1E1d165CC4BAfe5' as Address;

describe('a payload is valid for one block only', () => {
  it('refuses a payload reused for the block after the one it was priced for', () => {
    const ok = bundleWindow({ signedBlock: 100, targetBlock: 101, signedAt: 1_000, now: 1_100, ttlMs: 1_200 });
    assert.equal(ok.ok, true);
    const refused = bundleWindow({ signedBlock: 100, targetBlock: 102, signedAt: 1_000, now: 1_100, ttlMs: 1_200 });
    assert.equal(refused.ok, false);
    if (!refused.ok) {
      assert.equal(refused.rule, 'wrong-block');
      assert.match(refused.reason, /priced against block 100/);
      assert.match(refused.reason, /valid for 101/);
    }
  });

  it('refuses a payload past its TTL, and one dated in the future', () => {
    const old = bundleWindow({ signedBlock: 100, targetBlock: 101, signedAt: 1_000, now: 2_500, ttlMs: 1_200 });
    assert.equal(old.ok, false);
    if (!old.ok) assert.equal(old.rule, 'expired');
    const future = bundleWindow({ signedBlock: 100, targetBlock: 101, signedAt: 2_000, now: 1_000, ttlMs: 1_200 });
    assert.equal(future.ok, false);
  });
});

describe('the gas is measured per route, never a flat 2.5M', () => {
  it('uses the estimate padded by 20%, and the 650,000 floor under it', () => {
    const sized = bundleGas({ estimate: 1_000_000n });
    assert.equal(sized.ok, true);
    if (sized.ok) assert.equal(sized.gas, 1_200_000n);
    const floored = bundleGas({ estimate: 400_000n });
    assert.equal(floored.ok, true);
    if (floored.ok) assert.equal(floored.gas, 650_000n, 'max(480,000, 650,000)');
  });

  it('refuses a padded number, and an estimate above the measured bound', () => {
    const none = bundleGas({ estimate: undefined });
    assert.equal(none.ok, false);
    if (!none.ok) assert.equal(none.rule, 'gas-unestimated');
    const zero = bundleGas({ estimate: 0n });
    assert.equal(zero.ok, false);
    const above = bundleGas({ estimate: 2_600_000n, measuredBound: 2_500_000n });
    assert.equal(above.ok, false);
    if (!above.ok) assert.equal(above.rule, 'gas-above-bound');
  });
});

describe('the bid is 15% of the net, capped, and leaves the floor', () => {
  it('refuses a $50,000 event, because 15% of it is 2.5 ETH', () => {
    // 15% of 50,000 USD = 7,500 USD = 2.5 ETH at 3,000 USD per ETH, which is
    // 2,500 times the 0.001 ETH ceiling. The answer is a refusal, not a clamp.
    const bid = bundleBid({ netProfitUsd: 50_000, ethUsd: 3_000, floorUsd: 50 });
    assert.equal(bid.ok, false);
  });

  it('refuses a bid above the 0.001 ETH ceiling', () => {
    const refusal = bundleBid({ netProfitUsd: 50_000, ethUsd: 3_000, floorUsd: 50 });
    assert.equal(refusal.ok, false);
    if (!refusal.ok) {
      assert.equal(refusal.rule, 'bid-above-ceiling');
      assert.match(refusal.reason, /above the 1000000000000000 wei ceiling/);
    }
  });

  it('pays the share when it fits under the ceiling', () => {
    // 0.001 ETH is 3 USD at 3,000: 15% of 20 USD is 3 USD, exactly the ceiling.
    const bid = bundleBid({ netProfitUsd: 20, ethUsd: 3_000, floorUsd: 1 });
    assert.equal(bid.ok, true);
    if (bid.ok) {
      assert.equal(bid.bidWei, BUNDLE_MAX_BID_WEI);
      assert.equal(bid.shareBps, BUNDLE_PROFIT_SHARE_BPS);
      assert.equal(bid.netAfterBidUsd, 17);
    }
  });

  it('refuses when the profit after the bid is under the floor', () => {
    const refusal = bundleBid({ netProfitUsd: 20, ethUsd: 3_000, floorUsd: 17.5 });
    assert.equal(refusal.ok, false);
    if (!refusal.ok) assert.equal(refusal.rule, 'below-floor');
  });

  it('refuses a bid on something that is not a profit', () => {
    const refusal = bundleBid({ netProfitUsd: 0, ethUsd: 3_000, floorUsd: 0 });
    assert.equal(refusal.ok, false);
    if (!refusal.ok) assert.equal(refusal.rule, 'no-profit');
  });

  it('F7: refuses a non-finite or negative floor instead of passing the floor check', () => {
    for (const floorUsd of [Number.NaN, -1, Number.POSITIVE_INFINITY]) {
      const refusal = bundleBid({ netProfitUsd: 20, ethUsd: 3_000, floorUsd });
      assert.equal(refusal.ok, false, `floorUsd ${String(floorUsd)} must be refused`);
      if (!refusal.ok) {
        assert.equal(refusal.rule, 'below-floor');
        assert.match(refusal.reason, /finite, non-negative/);
      }
    }
  });
});

describe('one nonce, one submission', () => {
  it('refuses the second attempt on a nonce the first already took', () => {
    const book = new NonceBook();
    assert.equal(book.claim(7, 1_000, 101), true);
    assert.equal(book.claim(7, 1_001, 101), false, 'the second attempt is refused');
    assert.deepEqual(book.holder(7), { at: 1_000, block: 101 });
    assert.equal(book.size, 1);
    book.release(7);
    assert.equal(book.claim(7, 1_002, 102), true, 'released only when nothing landed');
  });

  it('releases a claim after its target block passes', () => {
    const book = new NonceBook();
    assert.equal(book.claim(7, 1_000, 101), true);
    assert.deepEqual(book.expire(100), [], 'the target block has not passed');
    assert.equal(book.holder(7)?.block, 101);
    assert.deepEqual(book.expire(101), [7], 'the target block is mined, so the claim is released');
    assert.equal(book.holder(7), undefined);
    assert.equal(book.claim(7, 1_002, 102), true, 'the nonce can be claimed again');
  });

  it('the keeper releases expired bundle nonces on the head and before a new claim', () => {
    const source = readFileSync('src/keeper.ts', 'utf8');
    assert.match(source, /bundleNonces\.expire\(Number\(head\)\)/);
    assert.match(source, /bundleNonces\.expire\(Number\(parent\.number\)\)/);
  });
});

describe('a relay that fails does not block the other', () => {
  it('records FAILED for one relay and accepted for the other', async () => {
    const errors: string[] = [];
    const answers = await submitBundle({
      relays: ['flashbots', 'titan'],
      body: '{}',
      post: async (relay) => {
        if (relay === 'flashbots') throw new Error('the relay refused the connection');
        return { result: { bundleHash: '0x1' } };
      },
      now: () => 1_000,
      onError: (relay, message) => errors.push(`${relay}: ${message}`),
    });
    const flashbots = answers.find((answer) => answer.relay === 'flashbots');
    const titan = answers.find((answer) => answer.relay === 'titan');
    assert.equal(flashbots?.status, 'FAILED');
    assert.match(flashbots?.error ?? '', /refused the connection/);
    assert.equal(titan?.status, 'accepted');
    assert.equal(errors.length, 1);
  });

  it('records a relay error answer as refused, with the relay text', async () => {
    const answers = await submitBundle({
      relays: ['flashbots'],
      body: '{}',
      post: async () => ({ error: { message: 'bundle must pay the coinbase' } }),
      now: () => 1_000,
    });
    assert.equal(answers[0]?.status, 'refused');
    assert.match(answers[0]?.error ?? '', /pay the coinbase/);
  });

  it('throws on a relay HTTP error instead of treating it as accepted', async () => {
    const fetchImpl: RelayFetch = async () => ({
      ok: false,
      status: 503,
      text: async () => '{"error":"busy"}',
    });
    await assert.rejects(
      postBundleRelay('https://relay.flashbots.net', '{}', { fetchImpl }),
      /relay https:\/\/relay\.flashbots\.net answered HTTP 503/,
      'a non-2xx answer must be loud, not swallowed as accepted',
    );
  });

  it('passes a timeout signal to the relay call', async () => {
    let signal: AbortSignal | undefined;
    const fetchImpl: RelayFetch = async (_url, init) => {
      signal = init.signal;
      return { ok: true, status: 200, text: async () => '{}' };
    };
    await postBundleRelay('https://relay.flashbots.net', '{}', { fetchImpl, timeoutMs: 15 });
    assert.ok(signal, 'the relay call must carry a timeout signal');
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(signal.aborted, true, 'the timeout must abort a slow relay');
  });

  it('sends to every relay in one round, and both bodies target the same block', async () => {
    const seen: { relay: string; body: string }[] = [];
    await submitBundle({
      relays: ['flashbots', 'titan'],
      body: bundleBody({ txs: [SIGNED], targetBlock: 101 }),
      post: async (relay, body) => {
        seen.push({ relay, body });
        return { result: null };
      },
      now: () => 0,
    });
    assert.equal(seen.length, 2);
    assert.ok(seen.every((row) => row.body.includes('"blockNumber":"0x65"')));
    assert.ok(seen.every((row) => row.body.includes('"method":"eth_sendBundle"')));
  });
});

describe('the payment goes to the fee recipient, not a tip', () => {
  it('builds a transfer with the bid as its value and no calldata', () => {
    const tx = paymentTx({
      feeRecipient: FEE_RECIPIENT,
      bidWei: 1_000_000_000_000_000n,
      gas: 21_000n,
      maxFeePerGas: 20_000_000_000n,
      maxPriorityFeePerGas: 0n,
      nonce: 8,
      chainId: 1,
    });
    assert.equal(tx.to, FEE_RECIPIENT);
    assert.equal(tx.value, 1_000_000_000_000_000n);
    assert.equal(tx.maxPriorityFeePerGas, 0n, 'no tip: the payment is the transfer');
    assert.equal(tx.chainId, 1);
  });
});

describe('the bundle cost covers the builder payment and its gas', () => {
  it('adds the payment value and both transactions\' gas at the max fee', () => {
    const maxFeePerGas = 20_000_000_000n;
    const gasBid = 650_000n;
    const bidWei = 1_000_000_000_000_000n;
    const full = bundleCostWei({ bidWei, gasBid, maxFeePerGas });
    assert.equal(full, bidWei + (gasBid + 21_000n) * maxFeePerGas);
    assert.ok(full > gasBid * maxFeePerGas, 'execution gas alone is not the full bundle cost');
  });
});

describe('the builder payment address is checked before signing', () => {
  it('accepts a checksummed builder address and refuses zero', () => {
    const ok = resolveFeeRecipient({ miner: FEE_RECIPIENT.toLowerCase() });
    assert.equal(ok.ok, true);
    if (ok.ok) assert.equal(ok.address, FEE_RECIPIENT);

    const zero = resolveFeeRecipient({ miner: '0x0000000000000000000000000000000000000000' });
    assert.equal(zero.ok, false);
    if (!zero.ok) {
      assert.match(zero.reason, /zero address/);
      assert.match(zero.reason, /burn the bid/);
    }
  });

  it('refuses a malformed builder address', () => {
    for (const bad of ['0x1234', 'not-an-address', '', `0x${'zz'.repeat(20)}`]) {
      const refused = resolveFeeRecipient({ miner: bad });
      assert.equal(refused.ok, false, `"${bad}" must be refused`);
      if (!refused.ok) assert.match(refused.reason, /not an address/);
    }
  });

  it('the keeper validates the fee recipient before the payment is signed', () => {
    const source = readFileSync('src/keeper.ts', 'utf8');
    const checkAt = source.indexOf('resolveFeeRecipient({ miner: parent.miner })');
    assert.ok(checkAt >= 0, 'the keeper must validate parent.miner');
    const signAt = source.indexOf('wallet.account.signTransaction(');
    assert.ok(signAt > checkAt, 'the fee recipient check must run before any signature');
    const postAt = source.indexOf('guardedSubmit({');
    assert.ok(postAt > checkAt, 'the fee recipient check must run before any relay post');
    assert.match(source, /feeRecipient: payTo/);
    assert.doesNotMatch(source, /feeRecipient: parent\.miner/);
  });
});

describe('the bundle path cannot sign', () => {
  it('holds no signer, no key and no send in the bundle module', () => {
    const source = readFileSync('src/bundle.ts', 'utf8');
    for (const forbidden of ['privateKey', 'signTransaction', 'createWalletClient', 'sendTransaction']) {
      assert.equal(source.includes(forbidden), false, `src/bundle.ts contains ${forbidden}`);
    }
  });
});


describe('a timed-out relay does not block the other relay', () => {
  it('records FAILED for the timed-out relay and accepted for the other', async () => {
    const errors: string[] = [];
    const stalled: RelayFetch = async (_url, init) => {
      await new Promise<never>((_resolve, reject) => {
        init.signal.addEventListener('abort', () => reject(init.signal.reason ?? new Error('aborted')));
      });
      return { ok: true, status: 200, text: async () => '{}' };
    };
    const answers = await submitBundle({
      relays: ['https://relay.flashbots.net', 'https://rpc.titanbuilder.xyz'],
      body: '{}',
      post: (relay) =>
        relay.includes('flashbots')
          ? postBundleRelay(relay, '{}', { fetchImpl: stalled, timeoutMs: 15 })
          : Promise.resolve({ result: { bundleHash: '0x1' } }),
      now: () => 1_000,
      onError: (relay, message) => errors.push(`${relay}: ${message}`),
    });
    const flashbots = answers.find((answer) => answer.relay.includes('flashbots'));
    const titan = answers.find((answer) => answer.relay.includes('titan'));
    assert.equal(flashbots?.status, 'FAILED');
    assert.equal(titan?.status, 'accepted');
    assert.equal(errors.length, 1);
    assert.match(errors[0] ?? '', /flashbots/);
  });
});
