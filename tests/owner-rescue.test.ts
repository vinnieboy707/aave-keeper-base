// PURPOSE: Test file that checks owner rescue.test for aave-keeper-base.
/**
 * The owner rescue script's guards, one test each.
 *
 * Proves that only the owner can call the script, that the recipient cannot be
 * redirected away from the cold owner, and that a confirmed rescue sends
 * `rescueToken(token, cold owner, full balance)` and leaves the tokens in the
 * cold owner's balance.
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
  encodeAbiParameters,
  getAddress,
  parseTransaction,
  toFunctionSelector,
  type Address,
  type Hex,
} from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { keyRefusals } from '../src/allow-paths.js';
import { chainEntry } from '../src/chains.js';
import {
  planRescue,
  RESCUE_ABI,
  RESCUE_OWNER,
  rescueCall,
  rescueReadbackRefusal,
  resolveRescueDestination,
} from '../src/owner-rescue.js';

const OWNER_KEY = `0x${'11'.repeat(32)}` as const;
const OPERATOR_KEY = `0x${'22'.repeat(32)}` as const;
const OWNER = privateKeyToAccount(OWNER_KEY).address;
const OPERATOR = privateKeyToAccount(OPERATOR_KEY).address;
const STRANGER = '0x000000000000000000000000000000000000dEaD' as Address;
const WETH = '0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2' as Address;
const USDC = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48' as Address;
const DAI = '0x6B175474E89094C44Da98b954EedeAC495271d0F' as Address;
const TOKENS = [WETH, USDC, DAI] as const;
const SYMBOLS = new Map<string, string>([
  [WETH.toLowerCase(), 'WETH'],
  [USDC.toLowerCase(), 'USDC'],
  [DAI.toLowerCase(), 'DAI'],
]);
const DECIMALS = new Map<string, number>([
  [WETH.toLowerCase(), 18],
  [USDC.toLowerCase(), 6],
  [DAI.toLowerCase(), 18],
]);
const CONTRACT = chainEntry(1).flashLiquidator;
const COLD_OWNER = getAddress(RESCUE_OWNER.toLowerCase());

describe('the destination is locked to the cold owner', () => {
  it('defaults to the cold owner and accepts only the cold owner', () => {
    assert.deepEqual(resolveRescueDestination({ raw: undefined }), { ok: true, address: COLD_OWNER });
    assert.deepEqual(resolveRescueDestination({ raw: COLD_OWNER }), { ok: true, address: COLD_OWNER });
    assert.deepEqual(resolveRescueDestination({ raw: COLD_OWNER.toLowerCase() }), { ok: true, address: COLD_OWNER });
  });

  it('refuses a redirect to another address before any signature', () => {
    for (const raw of [STRANGER, OPERATOR, '0x0000000000000000000000000000000000000000']) {
      const refusal = resolveRescueDestination({ raw });
      assert.equal(refusal.ok, false, `${raw} must not be accepted as a rescue recipient`);
      if (!refusal.ok) {
        assert.match(refusal.error, /not the cold owner/);
        assert.match(refusal.error, /Nothing was signed/);
      }
    }
    const invalid = resolveRescueDestination({ raw: 'not-an-address' });
    assert.equal(invalid.ok, false);
    if (!invalid.ok) assert.match(invalid.error, /is not an address/);
  });

  it('builds rescueToken only for the cold owner and refuses a zero amount', () => {
    const call = rescueCall({ token: WETH, amount: 123_456n });
    assert.equal(call.to, COLD_OWNER);
    const decoded = decodeFunctionData({ abi: RESCUE_ABI, data: call.data });
    assert.equal(decoded.functionName, 'rescueToken');
    assert.deepEqual(decoded.args, [WETH, COLD_OWNER, 123_456n]);
    assert.throws(() => rescueCall({ token: WETH, amount: 0n }), /amount is zero/);
  });

  it('plans one call per non-zero token, all to the cold owner', () => {
    const plan = planRescue({
      balances: [
        { token: WETH, symbol: 'WETH', decimals: 18, amount: 1_000n },
        { token: USDC, symbol: 'USDC', decimals: 6, amount: 2_000n },
        { token: DAI, symbol: 'DAI', decimals: 18, amount: 0n },
      ],
    });
    assert.equal(plan.calls.length, 2);
    assert.equal(plan.skipped.length, 1);
    assert.equal(plan.skipped[0]?.token, DAI);
    for (const call of plan.calls) {
      assert.equal(call.to, COLD_OWNER);
      const decoded = decodeFunctionData({ abi: RESCUE_ABI, data: call.data });
      assert.equal(decoded.functionName, 'rescueToken');
      assert.equal((decoded.args as readonly [Address, Address, bigint])[1], COLD_OWNER);
    }
  });
});

describe('the rescue read back proves where the tokens went', () => {
  it('accepts zero contract balance and the full gain at the cold owner', () => {
    assert.equal(
      rescueReadbackRefusal({
        label: 'WETH',
        contractBalanceAfter: 0n,
        ownerBalanceBefore: 5n,
        ownerBalanceAfter: 105n,
        amount: 100n,
      }),
      undefined,
    );
  });

  it('refuses tokens left in the contract or a short owner gain', () => {
    assert.match(
      rescueReadbackRefusal({
        label: 'WETH',
        contractBalanceAfter: 1n,
        ownerBalanceBefore: 5n,
        ownerBalanceAfter: 105n,
        amount: 100n,
      }) ?? '',
      /remain in the contract/,
    );
    assert.match(
      rescueReadbackRefusal({
        label: 'USDC',
        contractBalanceAfter: 0n,
        ownerBalanceBefore: 5n,
        ownerBalanceAfter: 104n,
        amount: 100n,
      }) ?? '',
      /not by the rescued/,
    );
  });
});

describe('only the owner key may call the rescue script', () => {
  it('refuses a non-owner key and names rescueToken as owner-only', () => {
    const refusals = keyRefusals({
      signer: OPERATOR,
      onChainOwner: OWNER,
      configuredOwner: OWNER,
      source: 'OWNER_KEY',
      action: 'rescueToken',
    });
    assert.equal(refusals.length, 2);
    assert.match(refusals[0] ?? '', /refusing to sign: the key \(OWNER_KEY\) controls/);
    assert.match(refusals[0] ?? '', /rescueToken is owner-only/);
  });

  it('names only owner sources and never reads an operator key', () => {
    const script = readFileSync('scripts/rescue-tokens.ts', 'utf8');
    for (const forbidden of ['process.env.PRIVATE_KEY', 'process.env.DEPLOY_KEY', 'resolveSigner(']) {
      assert.equal(script.includes(forbidden), false, `scripts/rescue-tokens.ts contains ${forbidden}`);
    }
    assert.match(script, /resolveOwnerSigner\(/);
    for (const line of script.split('\n')) {
      if (!line.includes('console.log')) continue;
      assert.equal(/privateKey\b/.test(line), false, `a log line prints a private key: ${line.trim()}`);
    }
  });
});

interface RescueMockOptions {
  ownerKey?: Hex;
  contractBalances?: Record<string, bigint>;
  env?: Record<string, string>;
}

interface ObservedRescue {
  token: Address;
  to: Address;
  amount: bigint;
}

async function runRescue(args: readonly string[], options: RescueMockOptions = {}): Promise<{
  status: number | null;
  stdout: string;
  stderr: string;
  rawTransactions: Hex[];
  observed: ObservedRescue[];
  state: { contractBalances: Map<string, bigint>; ownerBalances: Map<string, bigint> };
  audit: string;
}> {
  const gas = 100_000n;
  const gasPrice = 1_000_000_000n;
  const baseFee = gasPrice;
  const tip = 1n;
  const balance = 1_000_000_000_000_000_000n;
  const hex = (value: bigint): string => `0x${value.toString(16)}`;
  const ownerSelector = toFunctionSelector('owner()');
  const reservesSelector = toFunctionSelector('getReservesList()');
  const symbolSelector = toFunctionSelector('symbol()');
  const decimalsSelector = toFunctionSelector('decimals()');
  const balanceOfSelector = toFunctionSelector('balanceOf(address)');
  const oracleSelector = toFunctionSelector('getAssetPrice(address)');
  const oracle = chainEntry(1).oracle;
  const word = (address: string): string => address.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  const txHash = `0x${'ab'.repeat(32)}`;
  const blockHash = `0x${'cd'.repeat(32)}`;
  const calls: { method: string }[] = [];
  const rawTransactions: Hex[] = [];
  const observed: ObservedRescue[] = [];
  const state = {
    contractBalances: new Map<string, bigint>(
      Object.entries(options.contractBalances ?? { [WETH]: 1_000n, [USDC]: 2_500_000n, [DAI]: 0n }).map(([key, value]) => [
        getAddress(key.toLowerCase()).toLowerCase(),
        value,
      ]),
    ),
    ownerBalances: new Map<string, bigint>(),
  };
  const server = createServer((request, response) => {
    let body = '';
    request.on('data', (chunk: Buffer) => {
      body += chunk.toString();
    });
    request.on('end', () => {
      const call = JSON.parse(body) as { id: number; method: string; params?: unknown[] };
      calls.push({ method: call.method });
      const params = call.params ?? [];
      const marker = (byte: string): string => `0x${byte.repeat(32)}`;
      let result: unknown;
      switch (call.method) {
        case 'eth_chainId':
          result = '0x1';
          break;
        case 'eth_getCode': {
          const address = String(params[0]).toLowerCase();
          result =
            address === String(CONTRACT).toLowerCase() ||
            TOKENS.some((token) => token.toLowerCase() === address)
              ? '0x6000'
              : '0x';
          break;
        }
        case 'eth_call': {
          const request = params[0] as { to?: string; data?: string } | undefined;
          const to = String(request?.to ?? '').toLowerCase();
          const data = String(request?.data ?? '');
          if (to === oracle.toLowerCase() && data.startsWith(oracleSelector)) {
            result = encodeAbiParameters([{ type: 'uint256' }], [3000n * 100_000_000n]);
          } else if (data.startsWith(ownerSelector)) {
            result = `0x${word(OWNER)}`;
          } else if (data.startsWith(reservesSelector)) {
            result = encodeAbiParameters([{ type: 'address[]' }], [[...TOKENS]]);
          } else if (data.startsWith(symbolSelector)) {
            result = encodeAbiParameters([{ type: 'string' }], [SYMBOLS.get(to) ?? 'TOKEN']);
          } else if (data.startsWith(decimalsSelector)) {
            result = encodeAbiParameters([{ type: 'uint8' }], [DECIMALS.get(to) ?? 18]);
          } else if (data.startsWith(balanceOfSelector)) {
            const holder = `0x${data.slice(-40)}`.toLowerCase();
            const amount =
              holder === COLD_OWNER.toLowerCase()
                ? (state.ownerBalances.get(to) ?? 0n)
                : holder === String(CONTRACT).toLowerCase()
                  ? (state.contractBalances.get(to) ?? 0n)
                  : 0n;
            result = encodeAbiParameters([{ type: 'uint256' }], [amount]);
          }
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
          const decoded = decodeFunctionData({ abi: RESCUE_ABI, data: parsed.data ?? '0x' });
          if (decoded.functionName === 'rescueToken') {
            const [token, to, amount] = decoded.args as readonly [Address, Address, bigint];
            observed.push({ token, to, amount });
            const tokenKey = getAddress(token.toLowerCase()).toLowerCase();
            state.contractBalances.set(tokenKey, (state.contractBalances.get(tokenKey) ?? 0n) - amount);
            state.ownerBalances.set(tokenKey, (state.ownerBalances.get(tokenKey) ?? 0n) + amount);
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
            from: OWNER,
            to: CONTRACT,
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
  const root = mkdtempSync(join(tmpdir(), 'rescue-tokens-'));
  try {
    const childEnv: NodeJS.ProcessEnv = {
      ...process.env,
      DRY_RUN: 'false',
      CHAIN_ID: '1',
      RPC_URL: `http://127.0.0.1:${port}`,
      OWNER_KEY: options.ownerKey ?? OWNER_KEY,
      OWNER_ADDRESS: OWNER,
      AUDIT_LOG: join(root, 'audit.jsonl'),
      OWNER_GAS_CEILING_USD: '1000',
      HOME: root,
      XDG_CONFIG_HOME: root,
      ...options.env,
    };
    delete childEnv.PRIVATE_KEY;
    delete childEnv.OPERATER_OF_KEEPER_PRIVATE_KEY;
    delete childEnv.KEYSTORE_FILE;
    const child = spawn(process.execPath, ['--import', 'tsx', resolve('scripts/rescue-tokens.ts'), ...args], {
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
    return { status, stdout, stderr, rawTransactions, observed, state, audit };
  } finally {
    server.close();
    rmSync(root, { recursive: true, force: true });
  }
}

describe('the real rescue script refuses a third party and a redirect', () => {
  it('refuses an operator key before estimating or sending anything', async () => {
    const run = await runRescue(['--confirm'], { ownerKey: OPERATOR_KEY });
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stderr, /refusing to sign: the key \(OWNER_KEY\) controls/);
    assert.match(run.stderr, /rescueToken is owner-only/);
    assert.equal(run.rawTransactions.length, 0, 'a third party must not send a rescue');
    assert.equal(run.observed.length, 0);
  });

  it('refuses --to another address with the owner key', async () => {
    const run = await runRescue(['--to', STRANGER, '--confirm']);
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stderr, /not the cold owner/);
    assert.match(run.stderr, /Nothing was signed/);
    assert.equal(run.rawTransactions.length, 0, 'a redirect must not send a rescue');
    assert.equal(run.observed.length, 0);
    assert.equal(run.state.ownerBalances.size, 0, 'no recipient balance may move');
  });
});

describe('a confirmed rescue sends full balances to the cold owner', () => {
  it('calls rescueToken(token, cold owner, balance) for each non-zero reserve only', async () => {
    const run = await runRescue(['--confirm']);
    assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
    assert.equal(run.rawTransactions.length, 2, 'only WETH and USDC have a non-zero balance');
    assert.deepEqual(
      run.observed.map((call) => [call.token.toLowerCase(), call.to, call.amount]),
      [
        [WETH.toLowerCase(), COLD_OWNER, 1_000n],
        [USDC.toLowerCase(), COLD_OWNER, 2_500_000n],
      ],
    );
    for (const call of run.observed) assert.equal(call.to, COLD_OWNER);
    assert.equal(run.state.contractBalances.get(WETH.toLowerCase()), 0n);
    assert.equal(run.state.contractBalances.get(USDC.toLowerCase()), 0n);
    assert.equal(run.state.contractBalances.get(DAI.toLowerCase()), 0n);
    assert.equal(run.state.ownerBalances.get(WETH.toLowerCase()), 1_000n);
    assert.equal(run.state.ownerBalances.get(USDC.toLowerCase()), 2_500_000n);
    assert.match(run.stdout, /readback WETH: contract 0, cold owner \+1000/);
    assert.match(run.stdout, /readback USDC: contract 0, cold owner \+2500000/);
  });

  it('sends nothing on a dry run by default', async () => {
    const run = await runRescue([]);
    assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
    assert.equal(run.rawTransactions.length, 0);
    assert.match(run.stdout, /dry run: nothing signed/);
  });

  it('refuses a rescue above the owner spend ceiling and writes a refusal audit row (F8, F9)', async () => {
    const run = await runRescue(['--confirm'], { env: { OWNER_GAS_CEILING_USD: '0.000001' } });
    assert.equal(run.status, 1, run.stdout);
    assert.match(run.stderr, /above the OWNER_GAS_CEILING_USD ceiling/);
    assert.equal(run.rawTransactions.length, 0, 'a call above the spend ceiling must not send');
    const rows = run.audit
      .trim()
      .split('\n')
      .filter((line) => line !== '')
      .map((line) => JSON.parse(line) as { event?: string; script?: string });
    assert.equal(rows[0]?.event, 'refusal');
    assert.equal(rows[0]?.script, 'rescue-tokens');
  });
});
