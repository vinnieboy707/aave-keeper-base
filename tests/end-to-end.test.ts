// PURPOSE: Test file that checks end to end.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { checkCouncilVote, proveOwnerProfit, readOwnerBalanceBeforeAndAfter } from '../src/end-to-end.js';

const WEI = 10n ** 18n;
describe('S3 council vote', () => {
  it('passes with quorum and no no-vote, and refuses short quorum, a no vote, a double vote or no action ref', () => {
    const base = { proposalId: 'p1', actionRef: 'tx:0xabc', eligibleVoters: 5, quorum: 2, votes: [{ voter: 'a', choice: 'yes' as const }, { voter: 'b', choice: 'yes' as const }] };
    assert.equal(checkCouncilVote(base).ok, true);
    assert.equal(checkCouncilVote({ ...base, votes: [{ voter: 'a', choice: 'yes' }] }).ok, false);
    assert.equal(checkCouncilVote({ ...base, votes: [...base.votes, { voter: 'c', choice: 'no' }] }).ok, false);
    assert.equal(checkCouncilVote({ ...base, votes: [{ voter: 'a', choice: 'yes' }, { voter: 'a', choice: 'yes' }] }).ok, false);
    assert.equal(checkCouncilVote({ ...base, actionRef: '' }).ok, false);
  });
});

describe('S6 owner balance before and after', () => {
  const ok = (when: 'before' | 'after') => Promise.resolve({ ok: true as const, value: (when === 'before' ? 10n : 11n) * WEI + '', source: 'rpc balanceOf', readAt: '2026-12-21 12:55 PT' });

  it('reads before and after and proves the owner gained expected net after gas', async () => {
    const read = await readOwnerBalanceBeforeAndAfter({ owner: '0xowner', read: ok });
    assert.equal(read.ok, true);
    if (!read.ok) return;
    assert.equal(read.afterWei, String(11n * WEI));
    const proof = proveOwnerProfit({ owner: '0xowner', beforeWei: read.beforeWei, afterWei: read.afterWei, gasUsd: '0.20', expectedNetUsd: '10.00', ethUsd: '3000', source: read.source, readAtPt: read.readAtPt });
    assert.equal(proof.ok, true);
    if (!proof.ok) return;
    assert.equal(proof.counted, true);
    assert.equal(proof.deltaUsd, '3000.000000');
  });

  it('reports a failed read as FAILED and never zero; refuses a delta below expected after gas', async () => {
    const failed = await readOwnerBalanceBeforeAndAfter({ owner: '0xowner', read: async (w) => w === 'before' ? { ok: true, value: String(WEI), source: 'rpc', readAt: 'PT' } : { ok: false, reason: 'FAILED rpc timeout' } });
    assert.equal(failed.ok, false);
    assert.match(failed.ok ? '' : failed.reason, /FAILED S6 after read: FAILED rpc timeout/);
    const proof = proveOwnerProfit({ owner: '0xowner', beforeWei: String(10n * WEI), afterWei: String(10n * WEI), gasUsd: '0.20', expectedNetUsd: '0.01', ethUsd: '3000', source: 'rpc', readAtPt: '2026-12-21 12:55 PT' });
    assert.equal(proof.ok, false);
    assert.match(proof.ok ? '' : proof.reason, /below expected/);
  });
});
