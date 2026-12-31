// PURPOSE: Test file that checks send proof.test for aave-keeper-base.
/**
 * m277 the send proof record: every send must write chain, route, tx hash, gas
 * paid, flash fee paid, swap fees paid, before and after token balances read
 * from chain at the block before and after, and net in USD.
 *
 * Rules proven here:
 *   1. a send record without its before and after balance reads is refused;
 *   2. a zero or any number written where a read failed is refused;
 *   3. a refused or reverted send carries the real reason and a net below zero;
 *   4. a send path that cannot write the proof fails the check;
 *   5. the writer validates before appending and the ledger reader is loud.
 */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  SEND_PATHS,
  SEND_PROOF_LEDGER_PATH,
  SEND_PROOF_VERSION,
  checkSendPathsWriteProof,
  defineSendPath,
  readSendProofs,
  validateSendProof,
  verifySendProofLedger,
  writeSendProof,
  type SendProofRecord,
} from '../src/send-proof.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const read = (file: string): string => readFileSync(join(ROOT, file), 'utf8');
const TX = `0x${'ab'.repeat(32)}`;

function tempFile(): { dir: string; file: string; cleanup: () => void } {
  const dir = mkdtempSync(join(tmpdir(), 'send-proof-'));
  return { dir, file: join(dir, 'send-proofs.jsonl'), cleanup: () => rmSync(dir, { recursive: true, force: true }) };
}

function sentRecord(overrides: Partial<SendProofRecord> = {}): SendProofRecord {
  return {
    version: SEND_PROOF_VERSION,
    id: 'send-1',
    chain: 'base',
    route: 'base:WETH/USDC uniswap-v3->slipstream',
    outcome: 'sent',
    txHash: TX,
    gasPaid: { ok: true, value: '2100000000000000', usd: 0.0021, source: 'receipt gasUsed * effectiveGasPrice' },
    flashFeePaid: { ok: true, value: '250000', usd: 0.25, source: 'Aave FLASHLOAN_PREMIUM_TOTAL 5 bps' },
    swapFeesPaid: { ok: true, value: '0', usd: 0.3, source: 'quoted both legs' },
    balances: [
      {
        token: 'USDC',
        before: { ok: true, block: '73600700', amount: '1000000', source: 'balanceOf at block 73600700' },
        after: { ok: true, block: '73600701', amount: '1000500', source: 'balanceOf at block 73600701' },
      },
    ],
    netUsd: 0.0479,
    readAtUtc: '2026-12-22T12:00:00.000Z',
    readAtLosAngeles: '2026-12-22 04:00:00 PST',
    ...overrides,
  };
}

function refusedRecord(): SendProofRecord {
  return sentRecord({
    id: 'send-2',
    outcome: 'refused',
    txHash: null,
    netUsd: -0.01,
    reason: 'profit floor refused the route before any signature',
    balances: [
      {
        token: 'USDC',
        before: { ok: true, block: '73600700', amount: '1000000', source: 'balanceOf at block 73600700' },
        after: { ok: false, block: '73600700', reason: 'no transaction was sent; the balance did not move' },
      },
    ],
  });
}

test('writes a complete sent proof to the shared ledger and verifies it', () => {
  const tmp = tempFile();
  try {
    assert.equal(SEND_PROOF_LEDGER_PATH, 'state/send-proofs.jsonl');
    const record = sentRecord();
    const check = validateSendProof(record);
    assert.equal(check.ok, true);
    const written = writeSendProof(record, tmp.file);
    assert.equal(written.id, 'send-1');
    assert.deepEqual(readSendProofs(tmp.file), [record]);
    const verified = verifySendProofLedger(tmp.file);
    assert.deepEqual(verified, { ok: true, records: 1, errors: [] });
    assert.equal(readFileSync(tmp.file, 'utf8').trim().split('\n').length, 1);
    assert.deepEqual(verifySendProofLedger(join(tmp.dir, 'missing.jsonl')), { ok: true, records: 0, errors: [] });
    assert.deepEqual(readSendProofs(join(tmp.dir, 'missing.jsonl')), []);
  } finally {
    tmp.cleanup();
  }
});

test('fails a send record with no before or after balance read', () => {
  const noBefore = sentRecord();
  delete (noBefore.balances[0] as { before?: unknown }).before;
  const beforeCheck = validateSendProof(noBefore);
  assert.equal(beforeCheck.ok, false);
  assert.ok(beforeCheck.ok === false && beforeCheck.errors.some((e) => /balances\[0\]\.before is missing/.test(e)));

  const noAfter = sentRecord();
  const afterEntry = noAfter.balances[0] as { after?: unknown };
  afterEntry.after = undefined;
  const afterCheck = validateSendProof(noAfter);
  assert.equal(afterCheck.ok, false);
  assert.ok(afterCheck.ok === false && afterCheck.errors.some((e) => /balances\[0\]\.after is missing/.test(e)));

  const noBalances = validateSendProof(sentRecord({ balances: [] }));
  assert.equal(noBalances.ok, false);
  assert.ok(noBalances.ok === false && noBalances.errors.some((e) => /no token balance reads/.test(e)));

  const noBlock = sentRecord();
  noBlock.balances[0]!.after = { ok: true, block: '', amount: '1', source: 'balanceOf' };
  const blockCheck = validateSendProof(noBlock);
  assert.equal(blockCheck.ok, false);
  assert.ok(blockCheck.ok === false && blockCheck.errors.some((e) => /balances\[0\]\.after has no block or slot/.test(e)));
});

test('fails a record that writes zero where a read failed, and accepts a named failure instead', () => {
  const zeroBalance = sentRecord();
  zeroBalance.balances[0] = {
    token: 'USDC',
    before: { ok: true, block: '1', amount: '5', source: 'balanceOf' },
    after: { ok: false, block: '2', amount: '0', reason: 'RPC timeout' } as never,
  };
  const zeroBalanceCheck = validateSendProof(zeroBalance);
  assert.equal(zeroBalanceCheck.ok, false);
  assert.ok(zeroBalanceCheck.ok === false && zeroBalanceCheck.errors.some((e) => /writes zero in "amount" where the read failed/.test(e)));

  const zeroGas = sentRecord();
  zeroGas.gasPaid = { ok: false, value: '0', usd: 0, reason: 'receipt not available' } as never;
  const zeroGasCheck = validateSendProof(zeroGas);
  assert.equal(zeroGasCheck.ok, false);
  assert.ok(zeroGasCheck.ok === false && zeroGasCheck.errors.some((e) => /gasPaid writes zero in "value"/.test(e)));

  const zeroFlash = sentRecord();
  zeroFlash.flashFeePaid = { ok: false, usd: 0, reason: 'fee read failed' } as never;
  const zeroFlashCheck = validateSendProof(zeroFlash);
  assert.equal(zeroFlashCheck.ok, false);
  assert.ok(zeroFlashCheck.ok === false && zeroFlashCheck.errors.some((e) => /flashFeePaid writes zero in "usd"/.test(e)));

  const namedFailure = sentRecord({
    gasPaid: { ok: false, reason: 'receipt not available; gas is unknown, not zero' },
  });
  assert.equal(validateSendProof(namedFailure).ok, true);

  // A real measured zero is allowed only with ok:true and its source.
  const measuredZero = sentRecord({
    flashFeePaid: { ok: true, value: '0', usd: 0, source: 'Balancer collector returned 0 bps' },
  });
  assert.equal(validateSendProof(measuredZero).ok, true);
});

test('refused and reverted sends carry the real reason and a net below zero', () => {
  const refused = refusedRecord();
  assert.equal(validateSendProof(refused).ok, true);

  const refusedZeroNet = validateSendProof({ ...refused, netUsd: 0 });
  assert.equal(refusedZeroNet.ok, false);
  assert.ok(refusedZeroNet.ok === false && refusedZeroNet.errors.some((e) => /net below zero/.test(e)));

  const refusedNoReason = refusedRecord();
  delete refusedNoReason.reason;
  const reasonCheck = validateSendProof(refusedNoReason);
  assert.equal(reasonCheck.ok, false);
  assert.ok(reasonCheck.ok === false && reasonCheck.errors.some((e) => /real reason/.test(e)));

  const refusedWithHash = validateSendProof({ ...refused, txHash: TX });
  assert.equal(refusedWithHash.ok, false);
  assert.ok(refusedWithHash.ok === false && refusedWithHash.errors.some((e) => /txHash must be null/.test(e)));

  const reverted = sentRecord({ outcome: 'reverted', netUsd: -0.75, reason: 'execution reverted: NotProfitable' });
  assert.equal(validateSendProof(reverted).ok, true);

  const revertedNoHash = sentRecord({ outcome: 'reverted', txHash: null, netUsd: -0.75, reason: 'reverted' });
  const hashCheck = validateSendProof(revertedNoHash);
  assert.equal(hashCheck.ok, false);
  assert.ok(hashCheck.ok === false && hashCheck.errors.some((e) => /transaction hash/.test(e)));

  const revertedPositive = validateSendProof({ ...reverted, netUsd: 0.5 });
  assert.equal(revertedPositive.ok, false);
  assert.ok(revertedPositive.ok === false && revertedPositive.errors.some((e) => /net below zero/.test(e)));
});

test('writeSendProof refuses an invalid record and writes nothing', () => {
  const tmp = tempFile();
  try {
    const invalid = sentRecord({ balances: [] });
    assert.throws(() => writeSendProof(invalid, tmp.file), /refusing to write an invalid send proof record/);
    assert.equal(existsSync(tmp.file), false, 'an invalid record must not create the ledger');
  } finally {
    tmp.cleanup();
  }
});

test('a send path that cannot write the proof fails the check', () => {
  assert.deepEqual(checkSendPathsWriteProof(SEND_PATHS), []);
  assert.ok(SEND_PATHS.length >= 2);
  assert.ok(SEND_PATHS.some((path) => path.id === 'liquidation-send'));
  for (const path of SEND_PATHS) {
    assert.equal(typeof path.writeProof, 'function');
  }

  const broken = [{ ...SEND_PATHS[0]!, writeProof: undefined }];
  const errors = checkSendPathsWriteProof(broken);
  assert.equal(errors.length, 1);
  assert.match(errors[0] ?? '', /send path liquidation-send cannot write the proof record/);

  assert.throws(
    () => defineSendPath({ id: 'new-send-path', description: 'no writer', writeProof: undefined as never }),
    /send path new-send-path cannot write the proof record/,
  );
  const defined = defineSendPath(SEND_PATHS[0]!);
  assert.equal(defined.id, 'liquidation-send');
});

test('readSendProofs and verifySendProofLedger report a corrupt or invalid line loudly', () => {
  const tmp = tempFile();
  try {
    writeSendProof(sentRecord(), tmp.file);
    writeFileSync(tmp.file, `${readFileSync(tmp.file, 'utf8')}not json\n`);
    const broken = verifySendProofLedger(tmp.file);
    assert.equal(broken.ok, false);
    assert.equal(broken.records, 1);
    assert.ok(broken.errors.some((e) => /line 2 is not JSON/.test(e)));
    assert.throws(() => readSendProofs(tmp.file), /line 2 is not JSON/);

    const invalid = sentRecord({ id: 'send-3', outcome: 'refused', txHash: null, netUsd: 1, reason: 'refused' });
    writeFileSync(tmp.file, `${JSON.stringify(invalid)}\n`);
    const invalidCheck = verifySendProofLedger(tmp.file);
    assert.equal(invalidCheck.ok, false);
    assert.ok(invalidCheck.errors.some((e) => /net below zero/.test(e)));
    assert.throws(() => readSendProofs(tmp.file), /line 1 is invalid/);
  } finally {
    tmp.cleanup();
  }
});

test('send proof docs and changelog name the record rules', () => {
  assert.equal(existsSync(join(ROOT, 'docs/SEND-PROOF.md')), true);
  const doc = read('docs/SEND-PROOF.md');
  assert.ok(doc.includes('before and after'));
  assert.ok(doc.includes('net below zero'));
  assert.ok(doc.includes('refused or reverted'));
  assert.ok(doc.includes('state/send-proofs.jsonl'));
  assert.ok(read('docs/INDEX.md').includes('SEND-PROOF.md'));
  assert.ok(read('CHANGELOG.md').includes('send proof'));
});
