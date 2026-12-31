// PURPOSE: End-to-end money proof gates: S3 council vote check and S6 owner balance.
/**
 * End-to-end money proof gates: S3 council vote check and S6 owner balance
 * before and after read. A failed read is FAILED. Profit counts only when the
 * owner balance delta covers the expected net after gas.
 */
export type ReadResult<T> = { ok: true; value: T; source: string; readAt: string } | { ok: false; reason: string };
export interface CouncilVote { voter: string; choice: 'yes' | 'no' | 'abstain'; } 
export interface CouncilProposal { proposalId: string; actionRef: string; eligibleVoters: number; quorum: number; votes: CouncilVote[]; }
export interface OwnerBalanceProof { owner: string; beforeWei: string; afterWei: string; gasUsd: string; expectedNetUsd: string; ethUsd: string; source: string; readAtPt: string; }

const usd = (raw: string): number | undefined => (/^\d+(?:\.\d{1,6})?$/.test(raw.trim()) ? Number(raw) : undefined);

/** S3: yes votes must reach quorum, no vote must pass, and the action must be bound to a tx or plan ref. */
export function checkCouncilVote(proposal: CouncilProposal): { ok: true; yes: number; no: number; quorum: number } | { ok: false; code: string; reason: string } {
  if (proposal.actionRef.trim() === '') return { ok: false, code: 'S3_NO_ACTION_REF', reason: 'council vote needs the actionRef it authorizes' };
  if (!Number.isInteger(proposal.quorum) || proposal.quorum < 1 || proposal.quorum > proposal.eligibleVoters) return { ok: false, code: 'S3_BAD_QUORUM', reason: 'quorum must be between 1 and eligible voters' };
  const seen = new Set<string>();
  let yes = 0; let no = 0;
  for (const vote of proposal.votes) {
    if (seen.has(vote.voter)) return { ok: false, code: 'S3_DOUBLE_VOTE', reason: `voter ${vote.voter} voted twice` };
    seen.add(vote.voter);
    if (vote.choice === 'yes') yes += 1;
    if (vote.choice === 'no') no += 1;
  }
  if (no > 0) return { ok: false, code: 'S3_NO_VOTE', reason: 'a no vote blocks the proposal' };
  if (yes < proposal.quorum) return { ok: false, code: 'S3_NO_QUORUM', reason: `yes ${yes} is below quorum ${proposal.quorum}` };
  return { ok: true, yes, no, quorum: proposal.quorum };
}

/** Reads the owner balance twice. Either failed read stays FAILED, never zero. */
export async function readOwnerBalanceBeforeAndAfter(input: { owner: string; read: (when: 'before' | 'after') => Promise<ReadResult<string>> }): Promise<{ ok: true; beforeWei: string; afterWei: string; source: string; readAtPt: string } | { ok: false; reason: string }> {
  if (input.owner.trim() === '') return { ok: false, reason: 'FAILED S6: owner address is required' };
  const before = await input.read('before');
  if (!before.ok) return { ok: false, reason: `FAILED S6 before read: ${before.reason}` };
  const after = await input.read('after');
  if (!after.ok) return { ok: false, reason: `FAILED S6 after read: ${after.reason}` };
  if (!/^\d+$/.test(before.value) || !/^\d+$/.test(after.value)) return { ok: false, reason: 'FAILED S6: balance is not an integer wei amount' };
  if (before.source.trim() === '' || before.readAt.trim() === '' || after.source.trim() === '' || after.readAt.trim() === '') return { ok: false, reason: 'FAILED S6: each balance read needs source and read time' };
  return { ok: true, beforeWei: before.value, afterWei: after.value, source: `${before.source}; ${after.source}`, readAtPt: after.readAt };
}

/** S6: proves the owner gained the expected net after gas. Gas is subtracted from the delta. */
export function proveOwnerProfit(proof: OwnerBalanceProof): { ok: true; deltaUsd: string; netAfterGasUsd: string; counted: true; source: string; readAtPt: string } | { ok: false; reason: string } {
  const gas = usd(proof.gasUsd); const expected = usd(proof.expectedNetUsd); const eth = usd(proof.ethUsd);
  if (gas === undefined || expected === undefined || eth === undefined) return { ok: false, reason: 'FAILED S6: gas, expected net and ETH price must be known numbers' };
  if (proof.owner.trim() === '' || proof.source.trim() === '' || proof.readAtPt.trim() === '') return { ok: false, reason: 'FAILED S6: owner, source and Pacific read time are required' };
  if (!/^\d+$/.test(proof.beforeWei) || !/^\d+$/.test(proof.afterWei)) return { ok: false, reason: 'FAILED S6: balances must be integer wei' };
  const deltaWei = BigInt(proof.afterWei) - BigInt(proof.beforeWei);
  const deltaUsd = (Number(deltaWei) / 1e18) * eth;
  const netAfterGas = deltaUsd - gas;
  if (netAfterGas < expected - 1e-9) return { ok: false, reason: `FAILED S6: owner delta ${deltaUsd.toFixed(6)} minus gas ${gas} is below expected ${expected}` };
  return { ok: true, deltaUsd: deltaUsd.toFixed(6), netAfterGasUsd: netAfterGas.toFixed(6), counted: true, source: proof.source, readAtPt: proof.readAtPt };
}
