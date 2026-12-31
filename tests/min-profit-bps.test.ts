// PURPOSE: Test file that checks min profit bps.test for aave-keeper-base.
/**
 * The owner step that lowers the contract profit floor to 1 bps.
 *
 * 1 bps is the lowest value that keeps the on-chain positive-profit guard;
 * setMinProfitBps(0) is accepted by the contract but disables that guard.
 * The script must refuse any sender that is not the cold owner, any chain but
 * 1, any contract but the checksummed mainnet FlashLiquidator, and must check
 * the readback after a receipt. No test sends a live transaction.
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, it } from 'node:test';
import {
  decodeFunctionData,
  encodeFunctionData,
  parseTransaction,
  toFunctionSelector,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { keyRefusals } from '../src/allow-paths.js';
import { chainEntry } from '../src/chains.js';
import {
  COLD_OWNER,
  floorChangeRefusals,
  floorReadbackRefusal,
  MIN_PROFIT_BPS_ABI,
  MIN_PROFIT_BPS_CONTRACT,
  setMinProfitBpsCall,
  TARGET_MIN_PROFIT_BPS,
} from '../src/min-profit-bps.js';

const OWNER_KEY = `0x${'11'.repeat(32)}` as const;
const OPERATOR_KEY = `0x${'22'.repeat(32)}` as const;
const OWNER = privateKeyToAccount(OWNER_KEY).address;
const OPERATOR = privateKeyToAccount(OPERATOR_KEY).address;

describe('setMinProfitBps(1) is the safe target', () => {
  it('builds exactly setMinProfitBps(1)', () => {
    const call = setMinProfitBpsCall();
    assert.equal(call.bps, TARGET_MIN_PROFIT_BPS);
    assert.equal(call.bps, 1);
    const decoded = decodeFunctionData({ abi: MIN_PROFIT_BPS_ABI, data: call.data });
    assert.equal(decoded.functionName, 'setMinProfitBps');
    assert.deepEqual(decoded.args, [1n]);
  });

  it('refuses zero, because 0 disables the on-chain positive-profit guard', () => {
    assert.throws(() => setMinProfitBpsCall({ bps: 0 }), /0 disables the on-chain positive-profit guard/);
  });

  it('refuses every value other than 1 bps', () => {
    for (const bps of [2, 10, 10_000, 10_001, -1, 1.5, Number.NaN]) {
      assert.throws(() => setMinProfitBpsCall({ bps }), /only lowers the floor to 1 bps|planned target is 1 bps/);
    }
  });
});

describe('the chain, contract and owner are checked before signing', () => {
  const base = {
    chainId: 1,
    rpcChainId: 1,
    contract: MIN_PROFIT_BPS_CONTRACT,
    onChainOwner: COLD_OWNER,
    currentBps: 10n,
  };

  it('accepts chain 1, the checksummed mainnet contract, the cold owner and a 10 bps floor', () => {
    assert.deepEqual(floorChangeRefusals(base), []);
  });

  it('refuses any chain id other than 1', () => {
    assert.match(floorChangeRefusals({ ...base, chainId: 8453 }).join(' '), /runs on chain 1, not chain 8453/);
    assert.match(floorChangeRefusals({ ...base, rpcChainId: 8453 }).join(' '), /RPC reports chain 8453, expected 1/);
  });

  it('refuses a wrong contract address or a bad checksum', () => {
    const wrong = '0xb157626af1AFC4438222895540Fad665D97C807d';
    assert.match(floorChangeRefusals({ ...base, contract: wrong }).join(' '), /is not mainnet FlashLiquidator/);
    assert.match(
      floorChangeRefusals({ ...base, contract: MIN_PROFIT_BPS_CONTRACT.toLowerCase() }).join(' '),
      /does not have a valid checksum/,
    );
  });

  it('refuses an owner that is not the cold owner', () => {
    assert.match(floorChangeRefusals({ ...base, onChainOwner: OPERATOR }).join(' '), /not the cold owner/);
  });

  it('refuses an out-of-range current floor', () => {
    assert.match(floorChangeRefusals({ ...base, currentBps: 10_001n }).join(' '), /above the contract maximum/);
  });

  it('accepts a readback of 1 and rejects 10 or 0', () => {
    assert.equal(floorReadbackRefusal({ readBps: 1n }), undefined);
    assert.match(floorReadbackRefusal({ readBps: 10n }) ?? '', /reads 10 after the receipt, expected 1/);
    assert.match(floorReadbackRefusal({ readBps: 0n }) ?? '', /reads 0 after the receipt, expected 1/);
  });
});

interface FloorMockOptions {
  ownerKey?: Hex;
  rpcChainId?: number;
  onChainOwner?: string;
  currentBps?: bigint;
  badReadback?: boolean;
}

async function runFloorChange(
  args: readonly string[],
  options: FloorMockOptions & { env?: Record<string, string> } = {},
): Promise<{
  status: number | null;
  stdout: string;
  stderr: string;
  rawTransactions: Hex[];
  sentBps: bigint[];
  audit: string;
}> {
  const gas = 50_000n;
  const gasPrice = 1_000_000_000n;
  const baseFee = gasPrice;
  const tip = 1n;
  const balance = 1_000_000_000_000_000_000n;
  const hex = (value: bigint): string => `0x${value.toString(16)}`;
  const ownerSelector = toFunctionSelector('owner()');
  const floorSelector = toFunctionSelector('minProfitBps()');
  const oracleSelector = toFunctionSelector('getAssetPrice(address)');
  const oracle = chainEntry(1).oracle;
  const word = (address: string): string => address.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const uint = (value: bigint): string => `0x${value.toString(16).padStart(64, '0')}`;
  const txHash = `0x${'ab'.repeat(32)}`;
  const blockHash = `0x${'cd'.repeat(32)}`;
  const rawTransactions: Hex[] = [];
  const sentBps: bigint[] = [];
  let floorBps = options.currentBps ?? 10n;
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on('end', () => {
      const call = JSON.parse(body) as { id: number; method: string; params?: unknown[] };
      const params = call.params ?? [];
      const marker = (byte: string): string => `0x${byte.repeat(32)}`;
      let result: unknown;
      switch (call.method) {
        case 'eth_chainId':
          result = hex(BigInt(options.rpcChainId ?? 1));
          break;
        case 'eth_getCode':
          result = String(params[0]).toLowerCase() === MIN_PROFIT_BPS_CONTRACT.toLowerCase() ? '0x6000' : '0x';
          break;
        case 'eth_call': {
          const request = params[0] as { to?: string; data?: string } | undefined;
          const data = String(request?.data ?? '');
          if (String(request?.to ?? '').toLowerCase() === oracle.toLowerCase() && data.startsWith(oracleSelector)) {
            result = uint(3000n * 100_000_000n);
          } else if (data.startsWith(ownerSelector)) result = `0x${word(options.onChainOwner ?? COLD_OWNER)}`;
          else if (data.startsWith(floorSelector)) result = uint(floorBps);
          break;
        }
        case 'eth_estimateGas':
          result = hex(gas);
          break;
        case 'eth_gasPrice':
          result = hex(gasPrice);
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
        case 'eth_getBalance':
          result = hex(balance);
          break;
        case 'eth_getTransactionCount':
          result = '0x0';
          break;
        case 'eth_sendRawTransaction': {
          const raw = String(params[0]) as Hex;
          rawTransactions.push(raw);
          const parsed = parseTransaction(raw);
          if (parsed.data !== undefined) {
            const decoded = decodeFunctionData({ abi: MIN_PROFIT_BPS_ABI, data: parsed.data });
            if (decoded.functionName === 'setMinProfitBps') {
              sentBps.push(decoded.args[0] as bigint);
              if (!options.badReadback) floorBps = decoded.args[0] as bigint;
            }
          }
          result = txHash;
          break;
        }
        case 'eth_getTransactionReceipt':
          result = {
            transactionHash: txHash,
            transactionIndex: '0x0',
            blockHash,
            blockNumber: '0x2',
            from: COLD_OWNER,
            to: MIN_PROFIT_BPS_CONTRACT,
            cumulativeGasUsed: hex(gas),
            gasUsed: hex(gas),
            effectiveGasPrice: hex(gasPrice),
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
  const root = mkdtempSync(join(tmpdir(), 'set-min-profit-bps-'));
  try {
    const childEnv: NodeJS.ProcessEnv = {
      ...process.env,
      CHAIN_ID: '1',
      RPC_URL: `http://127.0.0.1:${port}`,
      OWNER_KEY: options.ownerKey ?? OWNER_KEY,
      OWNER_ADDRESS: '',
      DRY_RUN: 'true',
      AUDIT_LOG: join(root, 'audit.jsonl'),
      OWNER_GAS_CEILING_USD: '1000',
      HOME: root,
      XDG_CONFIG_HOME: root,
      ...options.env,
    };
    delete childEnv.PRIVATE_KEY;
    delete childEnv.OPERATER_OF_KEEPER_PRIVATE_KEY;
    delete childEnv.KEYSTORE_FILE;
    const child = spawn(process.execPath, ['--import', 'tsx', resolve('scripts/set-min-profit-bps.ts'), ...args], {
      cwd: process.cwd(),
      env: childEnv,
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
    const auditPath = join(root, 'audit.jsonl');
    const audit = existsSync(auditPath) ? readFileSync(auditPath, 'utf8') : '';
    return { status, stdout, stderr, rawTransactions, sentBps, audit };
  } finally {
    server.close();
    rmSync(root, { recursive: true, force: true });
  }
}

describe('the owner script refuses everything that is not the cold owner on chain 1', () => {
  it('refuses CHAIN_ID other than 1 before any RPC call', async () => {
    const run = await runFloorChange(['--confirm'], { env: { CHAIN_ID: '8453' } });
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stderr, /requires CHAIN_ID=1; got 8453/);
    assert.equal(run.rawTransactions.length, 0);
  });

  it('refuses an RPC answering as another chain', async () => {
    const run = await runFloorChange(['--confirm'], { rpcChainId: 8453 });
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stderr, /RPC reports chain 8453, expected 1/);
    assert.equal(run.rawTransactions.length, 0);
  });

  it('refuses a wrong contract and a bad checksum', async () => {
    const wrong = await runFloorChange(['--confirm'], {
      env: { FLASH_LIQUIDATOR: '0xb157626af1AFC4438222895540Fad665D97C807d' },
    });
    assert.equal(wrong.status, 1, wrong.stdout);
    assert.match(wrong.stderr, /is the FlashLiquidator on base|is not mainnet FlashLiquidator|is not 0xeD36/);
    assert.equal(wrong.rawTransactions.length, 0);

    const badChecksum = await runFloorChange(['--confirm'], {
      env: { FLASH_LIQUIDATOR: MIN_PROFIT_BPS_CONTRACT.toLowerCase() },
    });
    assert.equal(badChecksum.status, 1, badChecksum.stdout);
    assert.match(badChecksum.stderr, /checksum/);
    assert.equal(badChecksum.rawTransactions.length, 0);
  });

  it('refuses a non-cold sender key even if it is the contract owner', async () => {
    const run = await runFloorChange(['--confirm'], { onChainOwner: OWNER });
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stderr, /not the cold owner|owner is .*not the cold owner/);
    assert.equal(run.rawTransactions.length, 0);
  });

  it('refuses a non-cold signer when the contract owner is the cold owner', async () => {
    const run = await runFloorChange(['--confirm'], { ownerKey: OPERATOR_KEY });
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stderr, /refusing to sign: the key \(OWNER_KEY\) controls/);
    assert.match(run.stderr, /setMinProfitBps is owner-only/);
    assert.equal(run.rawTransactions.length, 0);
  });

  it('writes a refusal audit row for chain and key refusals (F9)', async () => {
    const wrongKey = await runFloorChange(['--confirm'], { ownerKey: OPERATOR_KEY });
    assert.equal(wrongKey.status, 1, wrongKey.stdout);
    assert.equal(wrongKey.rawTransactions.length, 0);
    const keyRows = wrongKey.audit
      .trim()
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as { event?: string; script?: string; error?: string });
    assert.equal(keyRows[0]?.event, 'refusal');
    assert.equal(keyRows[0]?.script, 'set-min-profit-bps');
    assert.match(keyRows[0]?.error ?? '', /owner-only/);

    const wrongChain = await runFloorChange(['--confirm'], { env: { CHAIN_ID: '8453' } });
    assert.equal(wrongChain.status, 1);
    const chainRows = wrongChain.audit
      .trim()
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as { event?: string; script?: string; error?: string });
    assert.equal(chainRows[0]?.event, 'refusal');
    assert.equal(chainRows[0]?.script, 'set-min-profit-bps');
    assert.match(chainRows[0]?.error ?? '', /requires CHAIN_ID=1/);
  });

  it('names only owner sources and never reads an operator key', () => {
    const script = readFileSync('scripts/set-min-profit-bps.ts', 'utf8');
    for (const forbidden of ['process.env.PRIVATE_KEY', 'process.env.DEPLOY_KEY', 'resolveSigner(']) {
      assert.equal(script.includes(forbidden), false, `scripts/set-min-profit-bps.ts contains ${forbidden}`);
    }
    assert.match(script, /resolveOwnerSigner\(/);
    for (const line of script.split('\n')) {
      if (!line.includes('console.log')) continue;
      assert.equal(/privateKey\b/.test(line), false, `a log line prints a private key: ${line.trim()}`);
    }
  });

  it('names setMinProfitBps as owner-only when the key is not the cold owner', () => {
    const refusals = keyRefusals({
      signer: OPERATOR,
      onChainOwner: COLD_OWNER,
      configuredOwner: undefined,
      source: 'OWNER_KEY',
      action: 'setMinProfitBps',
    });
    assert.equal(refusals.length, 1);
    assert.match(refusals[0] ?? '', /setMinProfitBps is owner-only/);
  });

  it('runs with DRY_RUN=false and no operator key when OWNER_KEY is supplied', async () => {
    const run = await runFloorChange(['--dry-run'], { env: { DRY_RUN: 'false' } });
    assert.equal(run.status, 1, run.stdout);
    assert.doesNotMatch(run.stderr, /DRY_RUN=false requires PRIVATE_KEY/);
    assert.match(run.stderr, /not the cold owner|owner-only/);
  });

  it('keeps the owner-only script list and action name in the guard tests', () => {
    // The allowlist test scans for setMinProfitBps and expects this script.
    assert.equal(
      encodeFunctionData({
        abi: MIN_PROFIT_BPS_ABI,
        functionName: 'setMinProfitBps',
        args: [BigInt(TARGET_MIN_PROFIT_BPS)],
      }),
      setMinProfitBpsCall().data,
    );
  });
});
