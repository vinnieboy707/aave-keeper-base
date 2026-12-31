// PURPOSE: Test file that checks send mainnet gas.test for aave-keeper-base.
/**
 * Guard proofs for the one-time mainnet gas transfer from the operator wallet
 * to the cold owner wallet.
 *
 * Every guard fails when removed: the wrong chain, the wrong recipient, the
 * wrong amount, the over-cap total, a missing --confirm, DRY_RUN=true and a
 * short operator balance. The script tests run against a local JSON-RPC fake
 * and never touch the network or the real operator key.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import { parseTransaction, type Address, type Hex } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import {
  MAINNET_GAS_AMOUNT_WEI,
  MAINNET_GAS_CHAIN_ID,
  MAINNET_GAS_MAX_TOTAL_WEI,
  MAINNET_GAS_OPERATOR,
  MAINNET_GAS_OWNER,
  mainnetGasTransferRefusals,
} from '../src/mainnet-gas.js';

const TEST_KEY = `0x${'22'.repeat(32)}` as const;
const STRANGER = '0x000000000000000000000000000000000000dEaD' as Address;
const GAS = 21_000n;
const LOW_FEE = 1_000_000_000n;
const HIGH_FEE = 30_000_000_000n;

const valid = {
  chainId: MAINNET_GAS_CHAIN_ID,
  rpcChainId: MAINNET_GAS_CHAIN_ID,
  recipient: MAINNET_GAS_OWNER,
  valueWei: MAINNET_GAS_AMOUNT_WEI,
  gas: GAS,
  maxFeePerGas: LOW_FEE,
  balanceWei: 10n ** 18n,
};

describe('send-mainnet-gas hard guards', () => {
  it('pins chain 1, the owner recipient, the amount and the 0.001 ETH total cap', () => {
    assert.equal(MAINNET_GAS_CHAIN_ID, 1);
    assert.equal(MAINNET_GAS_OPERATOR, '0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f');
    assert.equal(MAINNET_GAS_OWNER, '0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a');
    assert.equal(MAINNET_GAS_AMOUNT_WEI, 800_000_000_000_000n);
    assert.equal(MAINNET_GAS_MAX_TOTAL_WEI, 1_000_000_000_000_000n);
    assert.deepEqual(mainnetGasTransferRefusals(valid), []);
  });

  it('refuses any chain except chain 1 on the config and on the RPC', () => {
    const config = mainnetGasTransferRefusals({ ...valid, chainId: 8453 }).join(' ');
    assert.match(config, /runs on chain 1 only; CHAIN_ID is 8453/);
    assert.match(config, /Nothing was signed/);
    const rpc = mainnetGasTransferRefusals({ ...valid, rpcChainId: 8453 }).join(' ');
    assert.match(rpc, /the RPC reports chain 8453, expected chain 1 \(ethereum\)/);
    assert.match(rpc, /Nothing was signed/);
  });

  it('refuses any recipient except the owner address', () => {
    const refusal = mainnetGasTransferRefusals({ ...valid, recipient: STRANGER }).join(' ');
    assert.match(refusal, /recipient 0x000000000000000000000000000000000000dEaD is not the owner address 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a/);
    assert.match(refusal, /Nothing was signed/);
  });

  it('refuses any value except the fixed 0.0008 ETH and any total over the 0.001 ETH cap', () => {
    const wrongAmount = mainnetGasTransferRefusals({ ...valid, valueWei: MAINNET_GAS_AMOUNT_WEI + 1n }).join(' ');
    assert.match(wrongAmount, /value must be the fixed amount 0\.0008 ETH/);
    const overCap = mainnetGasTransferRefusals({ ...valid, maxFeePerGas: HIGH_FEE }).join(' ');
    assert.match(overCap, /total cost .* is above the 0\.001 ETH total cost cap/);
    assert.match(overCap, /Nothing was signed/);
  });

  it('refuses an operator balance below value plus estimated fee', () => {
    const short = mainnetGasTransferRefusals({ ...valid, balanceWei: 1n }).join(' ');
    assert.match(short, /the operator holds 1 wei, but value plus estimated gas needs/);
    assert.match(short, /Fund the operator first/);
  });
});

interface MockResult {
  status: number | null;
  stdout: string;
  stderr: string;
  output: string;
  rawTransactions: Hex[];
}

async function runSend(
  args: readonly string[],
  options: {
    rpcChainId?: number;
    baseFee?: bigint;
    key?: string | null;
    secretsKey?: string;
    env?: Record<string, string>;
    operatorBalance?: bigint;
  } = {},
): Promise<MockResult> {
  const gas = GAS;
  const baseFee = options.baseFee ?? LOW_FEE;
  const tip = 1n;
  const balance = options.operatorBalance ?? 10n ** 18n;
  const hex = (value: bigint): string => `0x${value.toString(16)}`;
  const txHash = `0x${'ab'.repeat(32)}`;
  const blockHash = `0x${'cd'.repeat(32)}`;
  const marker = (byte: string): string => `0x${byte.repeat(32)}`;
  const rawTransactions: Hex[] = [];
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on('end', () => {
      const call = JSON.parse(body) as { id: number; method: string; params?: unknown[] };
      const params = call.params ?? [];
      let result: unknown;
      switch (call.method) {
        case 'eth_chainId':
          result = hex(BigInt(options.rpcChainId ?? 1));
          break;
        case 'eth_getBalance':
          result = hex(balance);
          break;
        case 'eth_getTransactionCount':
          result = '0x0';
          break;
        case 'eth_estimateGas':
          result = hex(gas);
          break;
        case 'eth_gasPrice':
          result = hex(baseFee);
          break;
        case 'eth_maxPriorityFeePerGas':
          result = hex(tip);
          break;
        case 'eth_getBlockByNumber':
          result = {
            number: '0x2',
            hash: blockHash,
            parentHash: marker('11'),
            nonce: '0x0000000000000000',
            sha3Uncles: marker('33'),
            logsBloom: `0x${'00'.repeat(256)}`,
            transactionsRoot: marker('44'),
            stateRoot: marker('55'),
            receiptsRoot: marker('66'),
            miner: `0x${'00'.repeat(20)}`,
            difficulty: '0x0',
            totalDifficulty: '0x0',
            extraData: '0x',
            size: '0x0',
            gasLimit: '0x1c9c380',
            gasUsed: '0x0',
            timestamp: '0x1',
            transactions: [],
            uncles: [],
            baseFeePerGas: hex(baseFee),
            mixHash: marker('77'),
          };
          break;
        case 'eth_sendRawTransaction':
          rawTransactions.push(String(params[0]) as Hex);
          result = txHash;
          break;
        case 'eth_getTransactionReceipt':
          result = {
            transactionHash: txHash,
            transactionIndex: '0x0',
            blockHash,
            blockNumber: '0x2',
            from: privateKeyToAccount(TEST_KEY).address,
            to: MAINNET_GAS_OWNER,
            cumulativeGasUsed: hex(gas),
            gasUsed: hex(gas),
            effectiveGasPrice: hex(baseFee),
            contractAddress: null,
            logs: [],
            logsBloom: `0x${'00'.repeat(256)}`,
            status: '0x1',
            type: '0x2',
          };
          break;
        case 'eth_blockNumber':
          result = '0x2';
          break;
        default:
          break;
      }
      response.setHeader('content-type', 'application/json');
      response.end(
        JSON.stringify(
          result === undefined
            ? { jsonrpc: '2.0', id: call.id, error: { code: -32601, message: `mock has no ${call.method}` } }
            : { jsonrpc: '2.0', id: call.id, result },
        ),
      );
    });
  });
  await new Promise<void>((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const port = (server.address() as AddressInfo).port;
  const root = mkdtempSync(join(tmpdir(), 'send-mainnet-gas-'));
  try {
    if (options.secretsKey !== undefined) {
      mkdirSync(join(root, '.config', 'aave-keeper'), { recursive: true, mode: 0o700 });
      const file = join(root, '.config', 'aave-keeper', 'secrets.env');
      writeFileSync(file, `OPERATER_OF_KEEPER_PRIVATE_KEY=${options.secretsKey}\n`, { mode: 0o600 });
      chmodSync(file, 0o600);
    }
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      CHAIN_ID: '1',
      RPC_URL: `http://127.0.0.1:${port}`,
      DRY_RUN: 'false',
      AUDIT_LOG: join(root, 'audit.jsonl'),
      HOME: root,
      XDG_CONFIG_HOME: '',
      ...options.env,
    };
    delete env.PRIVATE_KEY;
    delete env.DEPLOY_KEY;
    delete env.BASE_RPC_URL;
    delete env.RPC_URLS;
    delete env.WS_RPC_URL;
    delete env.BASE_WS_RPC_URL;
    delete env.FLASH_LIQUIDATOR;
    delete env.OPERATER_OF_KEEPER_PRIVATE_KEY;
    if (options.key !== null) env.OPERATER_OF_KEEPER_PRIVATE_KEY = options.key ?? TEST_KEY;
    const child = spawn(process.execPath, ['--import', 'tsx', resolve('scripts/send-mainnet-gas.ts'), ...args], {
      cwd: process.cwd(),
      env,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString();
    });
    const status = await new Promise<number | null>((resolveClose) => child.on('close', resolveClose));
    return { status, stdout, stderr, output: `${stdout}${stderr}`, rawTransactions };
  } finally {
    server.close();
    rmSync(root, { recursive: true, force: true });
  }
}

describe('send-mainnet-gas never sends on a broken guard', () => {
  it('refuses CHAIN_ID other than 1 before any RPC call and sends nothing', async () => {
    const run = await runSend(['--confirm'], { env: { CHAIN_ID: '8453', DRY_RUN: 'false' } });
    assert.equal(run.status, 1, run.output);
    assert.match(run.stderr, /requires CHAIN_ID=1; got 8453/);
    assert.equal(run.rawTransactions.length, 0);
    assert.equal(run.output.includes(TEST_KEY.slice(2)), false, 'the key must never be printed');
  });

  it('refuses an RPC that answers as another chain and sends nothing', async () => {
    const run = await runSend(['--confirm'], { rpcChainId: 8453 });
    assert.equal(run.status, 1, run.output);
    assert.match(run.stderr, /the RPC reports chain 8453, expected chain 1/);
    assert.equal(run.rawTransactions.length, 0);
  });

  it('refuses a total cost above the 0.001 ETH cap and sends nothing', async () => {
    const run = await runSend(['--confirm'], { baseFee: HIGH_FEE });
    assert.equal(run.status, 1, run.output);
    assert.match(run.stderr, /above the 0\.001 ETH total cost cap/);
    assert.equal(run.rawTransactions.length, 0);
  });

  it('sends nothing without --confirm, even with DRY_RUN=false and a key', async () => {
    const run = await runSend([]);
    assert.equal(run.status, 0, run.output);
    assert.equal(run.rawTransactions.length, 0, 'missing --confirm must never send');
    assert.match(run.stdout, /dry run: nothing signed\. Re-run with --confirm/);
    assert.match(run.stdout, /nonce\s+: 0/);
    assert.match(run.stdout, /gas price\s+: max/);
    assert.match(run.stdout, /value\s+: 0\.0008 ETH/);
    assert.match(run.stdout, /estimated fee:/);
    assert.match(run.stdout, /operator before:/);
    assert.match(run.stdout, /owner before\s+:/);
    assert.match(run.stdout, /operator after :/);
    assert.match(run.stdout, /owner after    :/);
    assert.equal(run.output.includes(TEST_KEY.slice(2)), false, 'the key must never be printed');
  });

  it('sends nothing with DRY_RUN=true even when --confirm is given', async () => {
    const run = await runSend(['--confirm'], { env: { DRY_RUN: 'true' } });
    assert.equal(run.status, 0, run.output);
    assert.equal(run.rawTransactions.length, 0, 'DRY_RUN=true must never send');
    assert.match(run.stdout, /dry run: nothing signed/);
  });

  it('reads the operator key from $HOME/.config/aave-keeper/secrets.env when the env is unset', async () => {
    const run = await runSend([], { key: null, secretsKey: TEST_KEY });
    assert.equal(run.status, 0, run.output);
    assert.equal(run.rawTransactions.length, 0);
    assert.match(run.stdout, new RegExp(privateKeyToAccount(TEST_KEY).address));
    assert.equal(run.output.includes(TEST_KEY.slice(2)), false, 'the key must never be printed');
  });

  it('sends exactly 0.0008 ETH to the owner with --confirm, DRY_RUN=false and a good chain', async () => {
    const run = await runSend(['--confirm']);
    assert.equal(run.status, 0, run.output);
    assert.equal(run.rawTransactions.length, 1, 'exactly one transaction must be sent');
    const parsed = parseTransaction(run.rawTransactions[0] as Hex);
    assert.equal(parsed.to?.toLowerCase(), MAINNET_GAS_OWNER.toLowerCase());
    assert.equal(parsed.value, MAINNET_GAS_AMOUNT_WEI);
    assert.equal(parsed.chainId, 1);
    assert.match(run.stdout, /sent 0xabababab/);
    assert.match(run.stdout, /operator after :/);
    assert.match(run.stdout, /owner after    :/);
    assert.equal(run.output.includes(TEST_KEY.slice(2)), false, 'the key must never be printed');
  });
});
