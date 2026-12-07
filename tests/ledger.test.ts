import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  appendLedger,
  assertBalanced,
  custodyBalance,
  doubleEntry,
  ledgerBalances,
  verifyLedger,
  type Posting,
} from '../src/ledger.js';

const TX = `0x${'ab'.repeat(32)}`;

function ledgerFile(): string {
  return join(mkdtempSync(join(tmpdir(), 'ledger-test-')), 'ledger.jsonl');
}

const profit = (amount: bigint): Posting[] =>
  doubleEntry({ debit: 'keeper:USDC', credit: 'income:liquidation', currency: 'USDC', amount });

const gas = (amount: bigint): Posting[] =>
  doubleEntry({ debit: 'expense:gas', credit: 'keeper:ETH', currency: 'ETH', amount });

test('a single posting is not double entry and is refused', () => {
  assert.throws(
    () => assertBalanced([{ account: 'keeper:USDC', currency: 'USDC', side: 'debit', amount: '1' }]),
    /at least two postings/,
  );
});

test('debits that do not equal credits are refused, and the currency is named', () => {
  assert.throws(
    () =>
      assertBalanced([
        { account: 'keeper:USDC', currency: 'USDC', side: 'debit', amount: '100' },
        { account: 'income:liquidation', currency: 'USDC', side: 'credit', amount: '99' },
      ]),
    /unbalanced in USDC: debits 100 != credits 99/,
  );
});

test('a currency balances on its own: equal totals across currencies is not balance', () => {
  assert.throws(
    () =>
      assertBalanced([
        { account: 'keeper:USDC', currency: 'USDC', side: 'debit', amount: '5' },
        { account: 'expense:gas', currency: 'ETH', side: 'credit', amount: '5' },
      ]),
    /unbalanced in USDC/,
  );
});

test('a zero posting is refused: it records a movement that moved nothing', () => {
  assert.throws(
    () =>
      assertBalanced([
        { account: 'keeper:USDC', currency: 'USDC', side: 'debit', amount: '0' },
        { account: 'income:liquidation', currency: 'USDC', side: 'credit', amount: '0' },
      ]),
    /is zero/,
  );
});

test('an unbalanced transaction is refused before anything is written', () => {
  const file = ledgerFile();
  assert.throws(
    () =>
      appendLedger(
        {
          kind: 'intent',
          id: 'tx-1',
          action: 'liquidation',
          postings: [
            { account: 'keeper:USDC', currency: 'USDC', side: 'debit', amount: '10' },
            { account: 'income:liquidation', currency: 'USDC', side: 'credit', amount: '9' },
          ],
        },
        file,
      ),
    /unbalanced in USDC/,
  );
  assert.equal(verifyLedger(file).lines, 0, 'a refused transaction must leave no line to clean up');
});

test('only a confirmed outcome posts, and the balances net to the movement', () => {
  const file = ledgerFile();
  appendLedger({ kind: 'intent', id: 'tx-1', action: 'liquidation', postings: [...profit(100n), ...gas(5n)] }, file);
  assert.equal(custodyBalance('USDC', file), 0n, 'an intent is a proposal, not a fact');

  appendLedger(
    { kind: 'outcome', id: 'tx-1', action: 'liquidation', status: 'posted', txHash: TX, postings: [...profit(100n), ...gas(5n)] },
    file,
  );

  assert.equal(custodyBalance('USDC', file), 100n);
  assert.equal(custodyBalance('ETH', file), -5n, 'gas leaves the keeper wallet');
  assert.equal(ledgerBalances(file).get('income:liquidation|USDC'), -100n);
  const check = verifyLedger(file);
  assert.equal(check.ok, true, check.ok ? '' : check.reason);
});

test('an outcome with no intent is refused: the record cannot be written after the fact', () => {
  const file = ledgerFile();
  assert.throws(
    () =>
      appendLedger(
        { kind: 'outcome', id: 'ghost', action: 'liquidation', status: 'posted', txHash: TX, postings: profit(1n) },
        file,
      ),
    /has no intent/,
  );
});

test('one movement is confirmed once', () => {
  const file = ledgerFile();
  appendLedger({ kind: 'intent', id: 'tx-1', action: 'liquidation', postings: profit(10n) }, file);
  appendLedger({ kind: 'outcome', id: 'tx-1', action: 'liquidation', status: 'posted', txHash: TX, postings: profit(10n) }, file);
  assert.throws(
    () =>
      appendLedger({ kind: 'outcome', id: 'tx-1', action: 'liquidation', status: 'posted', txHash: TX, postings: profit(10n) }, file),
    /second outcome/,
  );
});

test('an outcome without the transaction hash is refused', () => {
  const file = ledgerFile();
  appendLedger({ kind: 'intent', id: 'tx-1', action: 'liquidation', postings: profit(10n) }, file);
  assert.throws(
    () => appendLedger({ kind: 'outcome', id: 'tx-1', action: 'liquidation', status: 'posted', postings: profit(10n) }, file),
    /transaction hash/,
  );
});

test('an unconfirmed outcome posts nothing and must give a reason', () => {
  const file = ledgerFile();
  appendLedger({ kind: 'intent', id: 'tx-1', action: 'liquidation', postings: profit(10n) }, file);
  assert.throws(
    () => appendLedger({ kind: 'outcome', id: 'tx-1', action: 'liquidation', status: 'unconfirmed', txHash: TX }, file),
    /must say why/,
  );
  appendLedger(
    { kind: 'outcome', id: 'tx-1', action: 'liquidation', status: 'unconfirmed', txHash: TX, reason: 'receipt unavailable' },
    file,
  );
  assert.equal(custodyBalance('USDC', file), 0n);
  assert.equal(verifyLedger(file).ok, true);
});

test('a void closes a proposal and posts nothing', () => {
  const file = ledgerFile();
  appendLedger({ kind: 'intent', id: 'tx-1', action: 'liquidation', postings: profit(10n) }, file);
  appendLedger({ kind: 'void', id: 'tx-1', action: 'liquidation', reason: 'simulation reverted' }, file);
  assert.equal(custodyBalance('USDC', file), 0n);
  assert.equal(verifyLedger(file).ok, true);
});

test('editing a written line breaks the chain', () => {
  const file = ledgerFile();
  appendLedger({ kind: 'intent', id: 'tx-1', action: 'liquidation', postings: profit(10n) }, file);
  appendLedger({ kind: 'outcome', id: 'tx-1', action: 'liquidation', status: 'posted', txHash: TX, postings: profit(10n) }, file);

  const lines = readFileSync(file, 'utf8').split('\n').filter((line) => line !== '');
  const second = JSON.parse(lines[1] ?? '{}') as { postings?: Posting[] };
  if (second.postings?.[0] !== undefined) second.postings[0].amount = '999';
  writeFileSync(file, `${lines[0] ?? ''}\n${JSON.stringify(second)}\n`);

  const check = verifyLedger(file);
  assert.equal(check.ok, false);
  if (!check.ok) assert.match(check.reason ?? '', /modified after it was written/);
});

test('deleting the first line breaks the chain', () => {
  const file = ledgerFile();
  appendLedger({ kind: 'intent', id: 'tx-1', action: 'liquidation', postings: profit(10n) }, file);
  appendLedger({ kind: 'void', id: 'tx-1', action: 'liquidation', reason: 'not broadcast' }, file);

  const lines = readFileSync(file, 'utf8').split('\n').filter((line) => line !== '');
  writeFileSync(file, `${lines[1] ?? ''}\n`);

  const check = verifyLedger(file);
  assert.equal(check.ok, false);
  if (!check.ok) assert.match(check.reason ?? '', /expected 1/);
});

test('an id is unique: a second intent for the same movement is refused', () => {
  const file = ledgerFile();
  appendLedger({ kind: 'intent', id: 'tx-1', action: 'liquidation', postings: profit(10n) }, file);
  assert.throws(
    () => appendLedger({ kind: 'intent', id: 'tx-1', action: 'liquidation', postings: profit(10n) }, file),
    /already exists/,
  );
});

test('an opening entry needs a counterparty, so it cannot be a bare number', () => {
  const file = ledgerFile();
  appendLedger(
    {
      kind: 'opening',
      id: 'opening-1',
      action: 'opening',
      postings: doubleEntry({ debit: 'keeper:ETH', credit: 'equity:opening', currency: 'ETH', amount: 10n ** 18n }),
    },
    file,
  );
  assert.equal(custodyBalance('ETH', file), 10n ** 18n);
  assert.equal(ledgerBalances(file).get('equity:opening|ETH'), -(10n ** 18n));
});
