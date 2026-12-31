// PURPOSE: Test file that checks ledger.test for aave-keeper-base.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { encodeFunctionResult, toFunctionSelector, type Address } from 'viem';
import { chainEntry, ETHEREUM_CHAIN_ID } from '../src/chains.js';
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
const OWNER = '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a' as Address;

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

test('ledger:open takes the chain from config and resolves the mainnet contract from the chain table', async () => {
  const mainnet = chainEntry(ETHEREUM_CHAIN_ID);
  const ownerWord = `0x${OWNER.slice(2).toLowerCase().padStart(64, '0')}`;
  const ownerSelector = toFunctionSelector('function owner() view returns (address)');
  const reservesSelector = toFunctionSelector('function getReservesList() view returns (address[])');
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on('end', () => {
      const call = JSON.parse(body) as { id: number; method: string; params?: unknown[] };
      const respond = (payload: unknown): void => {
        response.setHeader('content-type', 'application/json');
        response.end(JSON.stringify(payload));
      };
      if (call.method === 'eth_call') {
        const tx = (call.params?.[0] ?? {}) as { data?: string; to?: string };
        const selector = (tx.data ?? '').slice(0, 10);
        if (selector === ownerSelector && (tx.to ?? '').toLowerCase() === mainnet.flashLiquidator.toLowerCase()) {
          respond({ jsonrpc: '2.0', id: call.id, result: ownerWord });
          return;
        }
        if (selector === reservesSelector && (tx.to ?? '').toLowerCase() === mainnet.pool.toLowerCase()) {
          const empty = encodeFunctionResult({
            abi: [{ type: 'function', name: 'getReservesList', inputs: [], outputs: [{ type: 'address[]' }], stateMutability: 'view' }],
            functionName: 'getReservesList',
            result: [],
          });
          respond({ jsonrpc: '2.0', id: call.id, result: empty });
          return;
        }
        respond({ jsonrpc: '2.0', id: call.id, error: { code: -32601, message: `mock eth_call has no result for ${selector}` } });
        return;
      }
      const results: Record<string, string> = {
        eth_chainId: '0x1',
        eth_blockNumber: '0x64',
        eth_getBalance: '0xde0b6b3a7640000',
      };
      const result = results[call.method];
      respond(
        result === undefined
          ? { jsonrpc: '2.0', id: call.id, error: { code: -32601, message: `mock has no ${call.method}` } }
          : { jsonrpc: '2.0', id: call.id, result },
      );
    });
  });
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const port = (server.address() as AddressInfo).port;
  const key = `0x${'0'.repeat(63)}1` as const;
  // Deployment and owner names in the live environment must not change this
  // test: the child uses its own fake keeper key and must resolve its roles
  // from the fixture, not from a real OPERATOR_ADDRESS or owner key.
  const baseEnv: NodeJS.ProcessEnv = { ...process.env };
  for (const name of [
    'OPERATOR_ADDRESS',
    'OWNER_ADDRESS',
    'DEPLOYER_ADDRESS',
    'DEPLOY_KEY',
    'KEYSTORE_FILE',
    'KEYSTORE_PASSWORD',
    'KEYSTORE_PASSWORD_FILE',
    'OWNER_KEY',
    'OWNER_KEYSTORE_FILE',
    'OWNER_KEYSTORE_PASSWORD',
    'OWNER_KEYSTORE_PASSWORD_FILE',
  ]) {
    delete baseEnv[name];
  }
  const run = (cwd: string, extraEnv: Record<string, string>): Promise<{ status: number | null; stdout: string; stderr: string }> => {
    const tsxLoader = pathToFileURL(resolve('node_modules/tsx/dist/loader.mjs')).href;
    const child = spawn(process.execPath, ['--import', tsxLoader, resolve('scripts/ledger-open.ts')], {
      cwd,
      env: {
        ...baseEnv,
        HOME: cwd,
        XDG_CONFIG_HOME: join(cwd, 'xdg'),
        DRY_RUN: 'true',
        PRIVATE_KEY: key,
        BASE_WS_RPC_URL: '',
        WS_RPC_URL: '',
        ...extraEnv,
      },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    return new Promise((resolveRun) => child.on('close', (status) => resolveRun({ status, stdout, stderr })));
  };
  const goodRoot = mkdtempSync(join(tmpdir(), 'ledger-open-mainnet-'));
  const badRoot = mkdtempSync(join(tmpdir(), 'ledger-open-mismatch-'));
  try {
    const url = `http://127.0.0.1:${port}`;
    const opened = await run(goodRoot, {
      CHAIN_ID: '1',
      FLASH_LIQUIDATOR: mainnet.flashLiquidator,
      RPC_URL: url,
      BASE_RPC_URL: '',
    });
    assert.equal(opened.status, 0, opened.stdout + opened.stderr);
    assert.match(opened.stdout, /opened the books at block 100/);
    assert.match(opened.stdout, new RegExp(`profit wallet \\(contract owner\\): ${OWNER}`));
    assert.match(readFileSync(join(goodRoot, 'state/ledger.jsonl'), 'utf8'), /"kind":"opening"/);

    const mismatch = await run(badRoot, {
      CHAIN_ID: '8453',
      FLASH_LIQUIDATOR: mainnet.flashLiquidator,
      RPC_URL: '',
      BASE_RPC_URL: url,
    });
    assert.equal(mismatch.status, 1, mismatch.stdout + mismatch.stderr);
    const text = mismatch.stdout + mismatch.stderr;
    assert.match(text, /FLASH_LIQUIDATOR 0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa is the FlashLiquidator on ethereum \(chain 1\), but this process is configured for chain 8453/);
    assert.match(text, /Set FLASH_LIQUIDATOR to 0x112099031934f552A4e97c25E7F1746b02e89d91 on base, or run with CHAIN_ID=1\./);
  } finally {
    server.close();
    rmSync(goodRoot, { recursive: true, force: true });
    rmSync(badRoot, { recursive: true, force: true });
  }
});
