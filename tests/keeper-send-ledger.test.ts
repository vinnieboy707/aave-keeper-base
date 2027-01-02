// PURPOSE: Test file that checks keeper send ledger.test for aave-keeper-base.
/**
 * The keeper send path end to end, with fakes only: no network, no key, no send.
 *
 * `runKeeper` runs one pass against a scripted chain client, a fake transaction
 * sender and a fake Supabase endpoint. The tests prove that the real send path
 * writes `public.fee_ledger` rows for a confirmed success, writes nothing for a
 * failed or reverted send, raises a loud failure when the Supabase URL or key is
 * missing, and that a retry of the same transaction hash leaves one row per kind.
 *
 * The row must carry the configured chain (chain 1 writes `ethereum`, not a
 * hardcoded `base`), the transaction hash, the true fee amounts and the real send
 * time. A zero row or a silent pass fails here.
 */
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import {
  decodeFunctionData,
  encodeAbiParameters,
  encodeEventTopics,
  encodeFunctionResult,
  parseAbi,
  zeroAddress,
  type Address,
  type Hex,
} from 'viem';
import { flashLiquidatorAbi } from '../src/abi.js';
import { chainEntry } from '../src/chains.js';
import { Poke } from '../src/hot-list.js';
import type { KeeperClient, KeeperWallet } from '../src/chain.js';
import type { Config } from '../src/config.js';
import type { LiquidateParams } from '../src/prepared.js';
import { readPayoutRows } from '../src/payout-report.js';
import type { AttemptFeeLedgerRow, PublicFeeLedgerRow } from '../src/roll.js';
import { realClient, realWallet, withOverrides } from './helpers/chain-double.js';

const REPO = process.cwd();
const ENTRY = chainEntry(1);
const WETH = ENTRY.weth;
const CBETH = '0x00000000000000000000000000000000000000c1' as Address;
const USER = '0x00000000000000000000000000000000000000aa' as Address;
const USER_B = '0x00000000000000000000000000000000000000ab' as Address;
const OWNER = '0x00000000000000000000000000000000000000bb' as Address;
const OPERATOR = '0x00000000000000000000000000000000000000cc' as Address;
const SWAP_POOL = '0x00000000000000000000000000000000000000dd' as Address;
const BALANCER_VAULT = '0xBA12222222228d8Ba445958a75a0704d566BF2C8' as Address;
const TX_HASH = `0x${'ab'.repeat(32)}` as Hex;
const ALERT_URL = 'https://alerts.example.test/hook';
const RELAY_URL = 'https://relay.example.test/hook';
const SUPABASE_URL = 'https://project.example.test';

const multicall3Abi = parseAbi([
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) payable returns ((bool success, bytes returnData)[] returnData)',
]);
const innerAbi = parseAbi([
  'function getAssetPrice(address asset) view returns (uint256)',
  'function getReserveConfigurationData(address asset) view returns (uint256 decimals, uint256 ltv, uint256 liquidationThreshold, uint256 liquidationBonus, uint256 reserveFactor, bool usageAsCollateralEnabled, bool borrowingEnabled, bool stableBorrowRateEnabled, bool isActive, bool isFrozen)',
  'function getUserReserveData(address asset, address user) view returns (uint256 currentATokenBalance, uint256 currentStableDebt, uint256 currentVariableDebt, uint256 principalStableDebt, uint256 scaledVariableDebt, uint256 stableBorrowRate, uint256 liquidityRate, uint40 stableRateLastUpdated, bool usageAsCollateralEnabled)',
  'function symbol() view returns (string)',
  'function getUserAccountData(address user) view returns (uint256 totalCollateralBase, uint256 totalDebtBase, uint256 availableBorrowsBase, uint256 currentLiquidationThreshold, uint256 ltv, uint256 healthFactor)',
]);

const respond = (status: number, body = ''): Response => new Response(body, { status });

/** Header names are case-insensitive; the fake reads the lowercase name it sets. */
function headerRecord(headers: unknown): Record<string, string> {
  if (headers === undefined || headers === null) return {};
  if (headers instanceof Headers) return Object.fromEntries(headers.entries());
  if (Array.isArray(headers)) {
    const out: Record<string, string> = {};
    for (const entry of headers) {
      if (Array.isArray(entry) && entry.length >= 2) out[String(entry[0])] = String(entry[1]);
    }
    return out;
  }
  if (typeof headers === 'object') {
    const out: Record<string, string> = {};
    for (const [key, value] of Object.entries(headers)) out[key] = String(value);
    return out;
  }
  return {};
}

interface AlertBody {
  level: string;
  message: string;
  meta?: Record<string, unknown>;
  text: string;
}

type FeeLedgerWriteRow = PublicFeeLedgerRow | AttemptFeeLedgerRow;

interface FeeWrite {
  headers: Record<string, string>;
  rows: FeeLedgerWriteRow[];
}

let runKeeper: typeof import('../src/keeper.js').runKeeper;
let loadConfig: typeof import('../src/config.js').loadConfig;
let baseCfg: Config;
let workDir = '';
const savedEnv = new Map<string, string | undefined>();
const savedCwd = process.cwd();
const realFetch = globalThis.fetch;
const realConsole = { log: console.log, warn: console.warn, error: console.error };

let feeWrites: FeeWrite[] = [];
let feeTable = new Map<string, FeeLedgerWriteRow>();
let rejectFeeWrites = false;
let alerts: AlertBody[] = [];
let relayEvents: Record<string, unknown>[] = [];
let unexpectedFetch: string[] = [];
let errorLines: string[] = [];

function setEnv(name: string, value: string | undefined): void {
  if (!savedEnv.has(name)) savedEnv.set(name, process.env[name]);
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}

const fakeFetch: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  const headers = headerRecord(init?.headers);
  const body = typeof init?.body === 'string' ? init.body : '';

  if (url === `${SUPABASE_URL}/rest/v1/fee_ledger`) {
    const rows = JSON.parse(body) as FeeLedgerWriteRow[];
    if (rejectFeeWrites) return respond(500, 'fee ledger refused by fake');
    feeWrites.push({ headers, rows });
    const ignoreDuplicates = (headers.prefer ?? '').includes('resolution=ignore-duplicates');
    for (const row of rows) {
      const key = `${row.tx_hash}|${row.kind}`;
      if (ignoreDuplicates && feeTable.has(key)) continue;
      if (!feeTable.has(key)) feeTable.set(key, row);
    }
    return respond(201);
  }
  if (url === `${SUPABASE_URL}/rest/v1/project_events`) {
    // The keeper logs fill/revert events through the same Supabase pair.
    return respond(201);
  }
  if (url === ALERT_URL) {
    alerts.push(JSON.parse(body) as AlertBody);
    return respond(200);
  }
  if (url === RELAY_URL) {
    relayEvents.push(JSON.parse(body) as Record<string, unknown>);
    return respond(200);
  }
  if (url === `${SUPABASE_URL}/rest/v1/project_events`) {
    return respond(201);
  }
  unexpectedFetch.push(url);
  return respond(500, 'unexpected fetch in a fake-only test');
};

type ReceiptMode = 'success' | 'revert';

interface ScenarioOptions {
  receipt: ReceiptMode;
  sendFails?: boolean;
  txHash?: Hex;
  supabase?: 'set' | 'missing-url' | 'missing-key';
  ownerReadFails?: boolean;
  balanceReadFails?: boolean;
  /** Records every readContract call with the block number it was pinned to. */
  readCalls?: { functionName: string; blockNumber?: bigint; args?: readonly unknown[] }[];
  operatorBalanceWei?: bigint;
  chainId?: number;
  l1FeeWei?: bigint;
  secondUser?: Address;
  /** Makes every account read fail while this returns true. */
  failAccountReads?: () => boolean;
  /** Refuses every fee-ledger insert with HTTP 500, to prove the keeper keeps its decision. */
  feeWriteFails?: boolean;
  /** Contract minProfitBps read; defaults to the live 500 bps fixture. */
  minProfitBps?: bigint;
  /** Contract owner() read; defaults to the owner the configured address pins. */
  contractOwner?: Address;
  /** Owner balance credit for a confirmed profit; defaults to the full profit. */
  ownerDelta?: (profit: bigint) => bigint;
}

interface ScriptedState {
  params?: LiquidateParams;
  payoutProfit: bigint;
  ownerBalance: bigint;
  liquidated: boolean;
  txHash: Hex;
  liquidatedByUser?: Map<Address, boolean>;
  hashToParams?: Map<Hex, LiquidateParams>;
  nextHash?: number;
  bReceiptReturned?: boolean;
  bBalanceRead?: boolean;
  resolveBBalanceRead?: () => void;
  bBalanceReadPromise?: Promise<void>;
  writes?: { user: Address; hash: Hex }[];
  abort?: () => void;
}

interface Scenario {
  client: KeeperClient;
  wallet: KeeperWallet;
  writes: unknown[];
}

function scriptedClient(options: ScenarioOptions, state: ScriptedState): Scenario {
  const twoUser = options.secondUser;
  const contractOwner = options.contractOwner ?? OWNER;
  if (twoUser !== undefined) {
    state.liquidatedByUser ??= new Map();
    state.hashToParams ??= new Map();
    state.nextHash ??= 1;
    state.writes ??= [];
    state.bBalanceReadPromise ??= new Promise<void>((resolve) => {
      state.resolveBBalanceRead = resolve;
    });
  }
  const liquidatedFor = (user: Address): boolean =>
    twoUser === undefined
      ? state.liquidated
      : (state.liquidatedByUser?.get(user.toLowerCase() as Address) ?? false);
  const reserveConfig = (_asset: Address) =>
    [18n, 0n, 8000n, 10800n, 0n, false, false, false, true, false] as const;
  const reservePosition = (asset: Address, user: Address) => {
    const liquidated = liquidatedFor(user);
    return asset.toLowerCase() === WETH.toLowerCase()
      ? [0n, 0n, liquidated ? 0n : 100n * 10n ** 18n, 0n, 0n, 0n, 0n, 0, true] as const
      : [liquidated ? 1075n * 10n ** 17n : 160n * 10n ** 18n, 0n, 0n, 0n, 0n, 0n, 0n, 0, true] as const;
  };
  const priceOf = (asset: Address): bigint =>
    asset.toLowerCase() === WETH.toLowerCase() ? 3_000n * 100_000_000n : 2_500n * 100_000_000n;
  const account = (user: Address) =>
    liquidatedFor(user)
      ? [0n, 0n, 0n, 0n, 0n, 10n * 10n ** 18n] as const
      : [400_000n * 100_000_000n, 300_000n * 100_000_000n, 0n, 0n, 0n, 900_000_000_000_000_000n] as const;

  const client = {
    getBlockNumber: async () => 100n,
    getChainId: async () => options.chainId ?? 1,
    getCode: async () => '0x60016000',
    getTransactionCount: async () => 0,
    getGasPrice: async () => 1_000_000_000n,
    getBlock: async () => ({ number: 100n, baseFeePerGas: 1_000_000_000n }),
    getBalance: async () => {
      if (options.balanceReadFails === true) throw new Error('balance rpc down');
      return options.operatorBalanceWei ?? 10n * 10n ** 18n;
    },
    getFeeHistory: async () => ({
      oldestBlock: 81n,
      baseFeePerGas: Array.from({ length: 21 }, () => 1_000_000_000n),
      gasUsedRatio: Array.from({ length: 20 }, () => 0.5),
      reward: Array.from({ length: 20 }, () => [0n]),
    }),
    getLogs: async () =>
      twoUser === undefined
        ? [{ args: { onBehalfOf: USER } }]
        : [{ args: { onBehalfOf: USER } }, { args: { onBehalfOf: twoUser } }],
    multicall: async () => [],
    call: async (input: { data: Hex }) => {
      if (!input.data.startsWith('0x82ad56cb')) return { data: '0x' as Hex };
      const decoded = decodeFunctionData({ abi: multicall3Abi, data: input.data });
      if (decoded.functionName !== 'aggregate3') throw new Error(`unexpected aggregate call ${decoded.functionName}`);
      const rows = decoded.args[0].map((row) => {
        try {
          const inner = decodeFunctionData({ abi: innerAbi, data: row.callData });
          if (inner.functionName === 'getAssetPrice') {
            return {
              success: true,
              returnData: encodeFunctionResult({
                abi: innerAbi,
                functionName: 'getAssetPrice',
                result: priceOf(inner.args[0]),
              }),
            };
          }
          if (inner.functionName === 'getReserveConfigurationData') {
            return {
              success: true,
              returnData: encodeFunctionResult({
                abi: innerAbi,
                functionName: 'getReserveConfigurationData',
                result: reserveConfig(inner.args[0]),
              }),
            };
          }
          if (inner.functionName === 'getUserReserveData') {
            return {
              success: true,
              returnData: encodeFunctionResult({
                abi: innerAbi,
                functionName: 'getUserReserveData',
                result: reservePosition(inner.args[0], inner.args[1]),
              }),
            };
          }
          if (inner.functionName === 'symbol') {
            const symbol = row.target.toLowerCase() === WETH.toLowerCase() ? 'WETH' : 'cbETH';
            return {
              success: true,
              returnData: encodeFunctionResult({ abi: innerAbi, functionName: 'symbol', result: symbol }),
            };
          }
          if (inner.functionName === 'getUserAccountData') {
            if (options.failAccountReads?.() === true) throw new Error('account read down');
            return {
              success: true,
              returnData: encodeFunctionResult({ abi: innerAbi, functionName: 'getUserAccountData', result: account(inner.args[0]) }),
            };
          }
          throw new Error('unexpected inner call');
        } catch {
          return { success: false, returnData: '0x' as Hex };
        }
      });
      return { data: encodeFunctionResult({ abi: multicall3Abi, functionName: 'aggregate3', result: rows }) };
    },
    readContract: async (args: {
      address: Address;
      functionName: string;
      args?: readonly unknown[];
      blockNumber?: bigint;
    }) => {
      const fn = args.functionName;
      if (options.readCalls !== undefined) {
        options.readCalls.push({
          functionName: fn,
          ...(args.blockNumber === undefined ? {} : { blockNumber: args.blockNumber }),
          ...(args.args === undefined ? {} : { args: args.args }),
        });
      }
      if (fn === 'getReservesList') return [WETH, CBETH];
      if (fn === 'getUserAccountData') return account(args.args?.[0] as Address);
      if (fn === 'symbol') {
        return args.address.toLowerCase() === WETH.toLowerCase() ? 'WETH' : 'cbETH';
      }
      if (fn === 'getPool') return SWAP_POOL;
      if (fn === 'liquidity') return 10n ** 18n;
      if (fn === 'operator') return OPERATOR;
      if (fn === 'allowedPath') return true;
      if (fn === 'minProfitBps') return options.minProfitBps ?? 500n;
      // Aave Pool configuration word: liquidation protocol fee 1000 bps at bit 152.
      if (fn === 'getConfiguration') return 1000n << 152n;
      if (fn === 'getProtocolFeesCollector') return zeroAddress;
      if (fn === 'getL1Fee') return options.l1FeeWei ?? 0n;
      if (fn === 'owner') {
        if (options.ownerReadFails === true) throw new Error('owner rpc down');
        return contractOwner;
      }
      if (fn === 'decimals') return 18;
      if (fn === 'balanceOf') {
        const holder = (args.args?.[0] as Address | undefined)?.toLowerCase();
        if (holder === contractOwner.toLowerCase()) {
          if (twoUser !== undefined && state.bReceiptReturned === true && state.bBalanceRead !== true) {
            state.bBalanceRead = true;
            state.resolveBBalanceRead?.();
          }
          return state.ownerBalance;
        }
        if (holder === OPERATOR.toLowerCase()) return 0n;
        if (holder === SWAP_POOL.toLowerCase() || holder === BALANCER_VAULT.toLowerCase()) {
          return 1_000_000n * 10n ** 18n;
        }
        throw new Error(`unscripted balance holder ${String(holder)}`);
      }
      throw new Error(`unscripted read ${fn}`);
    },
    simulateContract: async (input: {
      address: Address;
      args: readonly [readonly [Address, Address, Address, bigint, Hex, bigint]];
    }) => {
      // `liquidate` takes one tuple argument; the parsed ABI leaves its components
      // unnamed, so viem passes it as the six values in ABI order.
      const [collateralAsset, debtAsset, user, debtToCover, swapPath, deadline] = input.args[0];
      state.params = { collateralAsset, debtAsset, user, debtToCover, swapPath, deadline };
      return { request: { to: input.address, data: '0x' as Hex } };
    },
    waitForTransactionReceipt: async (input?: { hash?: Hex }) => {
      if (options.receipt === 'revert') {
        return {
          status: 'revert',
          blockNumber: 101n,
          gasUsed: 400_000n,
          effectiveGasPrice: 1_000_000_000n,
          logs: [],
        };
      }
      const params =
        twoUser === undefined
          ? state.params
          : state.hashToParams?.get(input?.hash ?? ('0x' as Hex));
      if (params === undefined) throw new Error('success receipt without a simulated liquidation');
      const debtCovered = params.debtToCover;
      const flashFee = (debtCovered * 2n) / 10_000n;
      const profit = (debtCovered * 500n) / 10_000n;
      const collateralSeized = (debtCovered * 10_500n) / 10_000n;
      if (twoUser === undefined) {
        state.payoutProfit = profit;
        state.ownerBalance += options.ownerDelta === undefined ? profit : options.ownerDelta(profit);
        state.liquidated = true;
      } else {
        if (params.user.toLowerCase() === twoUser.toLowerCase()) {
          state.bReceiptReturned = true;
          state.ownerBalance += profit;
        } else {
          await state.bBalanceReadPromise;
        }
        state.liquidatedByUser?.set(params.user.toLowerCase() as Address, true);
      }
      const topics = encodeEventTopics({
        abi: flashLiquidatorAbi,
        eventName: 'Liquidated',
        args: { user: params.user, debtAsset: params.debtAsset, collateralAsset: params.collateralAsset },
      });
      const data = encodeAbiParameters(
        [{ type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }, { type: 'uint256' }],
        [debtCovered, collateralSeized, flashFee, profit],
      );
      return {
        status: 'success',
        blockNumber: 101n,
        gasUsed: 400_000n,
        effectiveGasPrice: 1_000_000_000n,
        logs: [{ address: ENTRY.flashLiquidator, data, topics: [...topics] }],
      };
    },
  };

  const writes: unknown[] = [];
  const wallet = {
    account: { address: OPERATOR },
    writeContract: async (request: unknown) => {
      writes.push(request);
      if (options.sendFails === true) throw new Error('rpc rejected the transaction');
      if (twoUser === undefined) return state.txHash;
      const params = state.params;
      if (params === undefined) throw new Error('write without a simulated liquidation');
      const hash = `0x${(state.nextHash ?? 1).toString(16).padStart(64, '0')}` as Hex;
      state.nextHash = (state.nextHash ?? 1) + 1;
      state.hashToParams?.set(hash, params);
      state.liquidatedByUser?.set(params.user.toLowerCase() as Address, true);
      state.writes?.push({ user: params.user, hash });
      if ((state.writes?.length ?? 0) === 2) state.abort?.();
      return hash;
    },
  };
  return {
    client: withOverrides(realClient(), client),
    wallet: withOverrides(realWallet(), wallet),
    writes,
  };
}

function resetScenario(options: ScenarioOptions): void {
  for (const file of [
    'logs/audit.jsonl',
    'state/policy-state.json',
    'state/directions.json',
    'state/roll.json',
    'state/ledger.jsonl',
    'state/keeper-heartbeat.json',
    'state/swap-paths.json',
    'state/watch-check.json',
    'state/attempts.jsonl',
    'state/payout-ledger.jsonl',
  ]) {
    rmSync(join(workDir, file), { force: true });
  }
  feeWrites = [];
  feeTable = new Map();
  rejectFeeWrites = options.feeWriteFails === true;
  alerts = [];
  relayEvents = [];
  unexpectedFetch = [];
  errorLines = [];
  if (options.supabase === 'missing-url') {
    setEnv('SUPABASE_URL', undefined);
    setEnv('SUPABASE_SERVICE_KEY', undefined);
    setEnv('SUPABASE_SECRET_KEY', undefined);
    setEnv('SERVICE_ROLE_KEY', undefined);
    setEnv('SUPABASE_SERVICE_ROLE_KEY', undefined);
    setEnv('SUPABASE_KEY', undefined);
  } else if (options.supabase === 'missing-key') {
    setEnv('SUPABASE_URL', SUPABASE_URL);
    setEnv('SUPABASE_SERVICE_KEY', undefined);
    setEnv('SUPABASE_SECRET_KEY', undefined);
    setEnv('SERVICE_ROLE_KEY', undefined);
    setEnv('SUPABASE_SERVICE_ROLE_KEY', undefined);
    setEnv('SUPABASE_KEY', undefined);
  } else {
    setEnv('SUPABASE_URL', SUPABASE_URL);
    setEnv('SUPABASE_SERVICE_KEY', 'fake-service-key');
    setEnv('SUPABASE_SECRET_KEY', undefined);
    setEnv('SERVICE_ROLE_KEY', undefined);
    setEnv('SUPABASE_SERVICE_ROLE_KEY', undefined);
    setEnv('SUPABASE_KEY', undefined);
  }
}

async function waitFor(predicate: () => boolean, label: string, timeoutMs = 2_000): Promise<void> {
  const start = Date.now();
  while (!predicate()) {
    if (Date.now() - start > timeoutMs) throw new Error(`timed out waiting for ${label}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  await new Promise((resolve) => setTimeout(resolve, 10));
}

function auditEvents(): Record<string, unknown>[] {
  try {
    return readFileSync(join(workDir, 'logs/audit.jsonl'), 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as Record<string, unknown>);
  } catch {
    return [];
  }
}

before(async () => {
  workDir = mkdtempSync(join(tmpdir(), 'keeper-send-ledger-'));
  mkdirSync(join(workDir, 'state'), { recursive: true });
  mkdirSync(join(workDir, 'logs'), { recursive: true });
  mkdirSync(join(workDir, 'config'), { recursive: true });
  const rateConfig = readFileSync(join(REPO, 'config/rate-budget.json'), 'utf8').replace(
    'cgahfflzotplqsanetbb.supabase.co',
    'project.example.test',
  );
  writeFileSync(join(workDir, 'config/rate-budget.json'), rateConfig);
  copyFileSync(join(REPO, 'config/scout-targets.json'), join(workDir, 'config/scout-targets.json'));
  const policy = JSON.parse(readFileSync(join(REPO, 'policy.json'), 'utf8')) as Record<string, unknown>;
  policy.blockSanctionedBorrowers = false;
  policy.cooldownMs = 0;
  policy.maxGasUsd = 1_000;
  writeFileSync(join(workDir, 'policy.json'), `${JSON.stringify(policy, null, 2)}\n`);

  setEnv('HOME', workDir);
  setEnv('XDG_CONFIG_HOME', workDir);
  setEnv('POLICY_FILE', join(workDir, 'policy.json'));
  setEnv('POLICY_STATE_FILE', join(workDir, 'state/policy-state.json'));
  setEnv('AUDIT_LOG', join(workDir, 'logs/audit.jsonl'));
  setEnv('DIRECTION_STATE_FILE', join(workDir, 'state/directions.json'));
  setEnv('ROLL_STATE_FILE', join(workDir, 'state/roll.json'));
  setEnv('KEEPER_HEARTBEAT_FILE', join(workDir, 'state/keeper-heartbeat.json'));
  setEnv('WATCH_CHECK_FILE', join(workDir, 'state/watch-check.json'));
  setEnv('ATTEMPTS_LOG', join(workDir, 'state/attempts.jsonl'));
  setEnv('SWAP_PAUSE_FILE', join(workDir, 'state/swap-pause.json'));
  setEnv('KILL_SWITCH_FILE', join(workDir, 'STOP'));
  setEnv('ALERT_WEBHOOK_URL', ALERT_URL);
  setEnv('KEEPER_WEBHOOK_URL', RELAY_URL);
  setEnv('KEEPER_WEBHOOK_TOKEN', 'fake-webhook-token');
  setEnv('TELEGRAM_BOT_TOKEN', undefined);
  setEnv('TELEGRAM_CHAT_ID', undefined);
  setEnv('ALERT_NTFY_URL', undefined);
  setEnv('ALERT_NTFY_TOPIC', undefined);
  setEnv('COINMARKETCAP_API_KEY', undefined);
  setEnv('CRYPTOCOMPARE_API_KEY', undefined);
  setEnv('SUPABASE_URL', SUPABASE_URL);
  setEnv('SUPABASE_SERVICE_KEY', 'fake-service-key');
  setEnv('SUPABASE_SERVICE_ROLE_KEY', undefined);
  setEnv('SERVICE_ROLE_KEY', undefined);
  setEnv('SUPABASE_KEY', undefined);
  setEnv('SUPABASE_SECRET_KEY', undefined);
  setEnv('NEXT_PUBLIC_SUPABASE_URL', undefined);
  setEnv('PRIVATE_KEY', undefined);
  setEnv('DRY_RUN', 'true');
  setEnv('BASE_RPC_URL', undefined);
  setEnv('ETHEREUM_RPC_URL', undefined);
  setEnv('RPC_URL', undefined);

  process.chdir(workDir);
  if (!process.argv.includes('--confirm')) process.argv.push('--confirm');
  loadConfig = (await import('../src/config.js')).loadConfig;
  runKeeper = (await import('../src/keeper.js')).runKeeper;

  const base = loadConfig();
  // loadConfig fills unset variables from the user secret layer; keep the local
  // ntfy channel out of this test so its fake fetch sees only the fake channels.
  delete process.env.ALERT_NTFY_URL;
  delete process.env.ALERT_NTFY_TOPIC;
  baseCfg = {
    ...base,
    chainId: 1,
    rpcUrls: [ENTRY.rpcUrl.split(',')[0] ?? ENTRY.rpcUrl],
    wsRpcUrl: undefined,
    poolAddress: ENTRY.pool,
    dataProvider: ENTRY.dataProvider,
    oracle: ENTRY.oracle,
    flashLiquidator: ENTRY.flashLiquidator,
    flashLiquidatorCodeHash: undefined,
    flashLiquidatorSource: 'test chain entry',
    swapRouter: ENTRY.swapRouter,
    swapFactory: ENTRY.swapFactory,
    weth: ENTRY.weth,
    dryRun: false,
    ownerAddress: OWNER,
    profitFloorFromEnv: false,
    profitFloorBps: 500,
    priorityFeeGwei: 1,
    gasLimit: 500_000n,
    slippageBps: 30,
    closeFactorBps: 5_000n,
    scanBlocks: 10n,
    maxBorrowers: 100,
    sweepMs: 60_000,
    refreshMs: 600_000,
    hotMax: 16,
    armedSends: false,
    bundleSend: false,
    // These legacy normal-send scenarios exercise the under-threshold path.
    // The m341 bundle gate above $1,000 is tested in tests/m341-decisions.test.ts.
    bundleAboveNetUsd: 1_000_000,
    tuning: [],
  };

  globalThis.fetch = fakeFetch;
  console.log = () => undefined;
  console.warn = () => undefined;
  console.error = (...args: unknown[]) => {
    errorLines.push(args.map((part) => String(part)).join(' '));
  };
});

after(() => {
  globalThis.fetch = realFetch;
  console.log = realConsole.log;
  console.warn = realConsole.warn;
  console.error = realConsole.error;
  process.chdir(savedCwd);
  for (const [name, value] of savedEnv) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  rmSync(workDir, { recursive: true, force: true });
});

test('F2: a live keeper refuses to start when the contract profit floor is zero', async () => {
  const options: ScenarioOptions = { receipt: 'success', minProfitBps: 0n };
  resetScenario(options);
  const scenario = scriptedClient(options, { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH });
  await assert.rejects(
    runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true }),
    /profit floor .*zero|zero.*profit floor|minProfitBps/i,
  );
});

test('F2: the keeper startup and refresh refuse a zero chain floor instead of adopting it', () => {
  const keeper = readFileSync(join(REPO, 'src/keeper.ts'), 'utf8');
  const refusals = [...keeper.matchAll(/liveProfitFloorRefusal\(/g)];
  assert.ok(refusals.length >= 2, 'startup and refresh both call the zero-floor refusal');
});

test('a confirmed send writes the fee ledger once with true chain, hash, amounts and send time', async () => {
  const options: ScenarioOptions = { receipt: 'success' };
  resetScenario(options);
  const state = { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH };
  const scenario = scriptedClient(options, state);
  const beforeRun = Date.now();
  await runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true });
  await waitFor(() => feeWrites.length > 0, 'the fee-ledger write');
  const afterRun = Date.now();

  assert.equal(scenario.writes.length, 1, 'the keeper sent exactly one transaction');
  assert.equal(feeWrites.length, 1, 'one confirmed trade makes exactly one fee-ledger write');
  assert.equal(unexpectedFetch.length, 0, `no real network fetch: ${unexpectedFetch.join(',')}`);
  assert.equal(feeWrites[0]?.headers['content-profile'], 'public');
  assert.equal(feeWrites[0]?.headers.prefer, 'resolution=ignore-duplicates,return=minimal');
  assert.deepEqual(feeWrites[0]?.rows.map((row) => row.kind).sort(), ['flash_loan_fee', 'gas']);
  assert.equal(feeTable.size, 2, 'one gas row and one flash-loan-fee row for the transaction');

  const sent = auditEvents().find((event) => event.event === 'sent');
  const watch = JSON.parse(readFileSync(join(workDir, 'state/watch-check.json'), 'utf8')) as {
    block: { value: number; readAt: string };
    prices: { value: Record<string, string>; readAt: string };
    gas: { value: { gasPriceWei: string; ethUsd: number }; readAt: string };
    health: { value: Record<string, number>; readAt: string };
    debt: { value: Record<string, number>; readAt: string };
    net: { value: number; readAt: string };
    readiness: { value: { status: string; checked: number; liquidatable: number }; readAt: string };
    checkedAt: string;
  };
  for (const field of [watch.block, watch.prices, watch.gas, watch.health, watch.debt, watch.net, watch.readiness]) {
    assert.match(field.readAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/, 'every watch field carries a UTC read time');
    assert.ok(Date.parse(field.readAt) <= Date.parse(watch.checkedAt), 'no watch read time is after the check time');
  }
  assert.ok(watch.readiness.value.checked >= 1, 'the sweep report records the accounts checked');
  assert.ok(watch.health.value[USER] !== undefined, 'the health map carries the read account');
  assert.ok(watch.debt.value[USER] !== undefined, 'the debt map carries the read account');

  const attemptsFile = join(workDir, 'state/attempts.jsonl');
  const attempts = readFileSync(attemptsFile, 'utf8')
    .trim()
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as { path: string; id: string; outcome: string });
  assert.ok(attempts.some((entry) => entry.path === 'simulated' && entry.id === TX_HASH), 'the live simulated send writes an attempt record');

  const trade = auditEvents().find((event) => event.event === 'trade');
  assert.ok(sent !== undefined && typeof sent.ts === 'string', 'the sent audit line carries the send time');
  assert.ok(trade !== undefined && trade.status === 'success', 'the confirmed trade is in the audit chain');
  assert.equal(sent.txHash, TX_HASH);
  assert.equal(trade.txHash, TX_HASH);

  const gasRow = feeTable.get(`${TX_HASH}|gas`);
  const flashRow = feeTable.get(`${TX_HASH}|flash_loan_fee`);
  assert.ok(gasRow !== undefined && flashRow !== undefined);
  for (const row of [gasRow, flashRow]) {
    assert.equal(row.project, 'block_recovery');
    assert.equal(row.chain, 'ethereum', 'the row carries the configured chain, not a hardcoded base');
    assert.equal(row.tx_hash, TX_HASH);
    assert.equal(row.trade_hash, TX_HASH);
    assert.equal(row.native_symbol, 'USD');
    assert.equal(row.usd_at_time, row.native_amount);
    assert.equal(row.ts, sent.ts, 'the row time is the real send time from the send path');
    const ts = Date.parse(row.ts);
    assert.ok(ts >= beforeRun && ts <= afterRun, 'the row time lies inside the run window');
    assert.equal(row.detail.size_usd, trade.debtUsd8);
    assert.equal(row.detail.gas_usd, String(BigInt(String(trade.gasCostWei)) * BigInt(String(trade.ethUsd8)) / 10n ** 18n));
    assert.equal(row.detail.route, trade.route);
  }
  assert.equal(gasRow.native_amount, '1.20000000', '400k gas at 1 gwei and ETH $3000 is $1.20');
  assert.equal(flashRow.native_amount, '60.00000000', '2 bps of $300000 debt is $60.00');
  assert.equal(flashRow.detail.flash_fee_usd, '6000000000');
  assert.equal(trade.profitRaw, '5000000000000000000');
  assert.equal(trade.flashFeeRaw, '20000000000000000');
  assert.equal(trade.ethUsd8, '300000000000');
});

test('a Base send with a nonzero L1 fee charges it to the daily budget and the outcome ledger', async () => {
  const run = async (l1FeeWei: bigint) => {
    const options: ScenarioOptions = { receipt: 'success', chainId: 8453, l1FeeWei };
    resetScenario(options);
    const scenario = scriptedClient(options, { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH });
    await runKeeper({ ...baseCfg, chainId: 8453 }, scenario.client, scenario.wallet, { once: true });
    await waitFor(() => auditEvents().some((event) => event.event === 'trade'), 'the trade audit line');
    const state = JSON.parse(readFileSync(join(workDir, 'state/policy-state.json'), 'utf8')) as { gasUsdToday: number };
    const ledger = readFileSync(join(workDir, 'state/ledger.jsonl'), 'utf8')
      .split('\n')
      .filter((line) => line.trim() !== '')
      .map((line) => JSON.parse(line) as { kind: string; postings?: { account: string; amount: string }[] });
    const outcome = ledger.find((entry) => entry.kind === 'outcome');
    const gasPosting = outcome?.postings?.find((posting) => posting.account === 'expense:gas');
    return { gasUsdToday: state.gasUsdToday, gasWei: BigInt(gasPosting?.amount ?? '0') };
  };

  const zero = await run(0n);
  const measured = await run(1_000_000_000_000n);
  const l1Usd = (1_000_000_000_000 / 1e18) * 3000;
  assert.ok(
    Math.abs(measured.gasUsdToday - zero.gasUsdToday - l1Usd) < 1e-9,
    `the daily budget must grow by the L1 fee ${l1Usd}: ${zero.gasUsdToday} -> ${measured.gasUsdToday}`,
  );
  assert.equal(
    measured.gasWei - zero.gasWei,
    1_000_000_000_000n,
    'the outcome ledger gas posting must include the L1 fee wei',
  );
});

test('an overlapping send cannot use another user\'s profit to pass the payout check', async () => {
  const controller = new AbortController();
  const state: ScriptedState = {
    payoutProfit: 0n,
    ownerBalance: 0n,
    liquidated: false,
    txHash: TX_HASH,
    abort: () => controller.abort(),
  };
  const options: ScenarioOptions = { receipt: 'success', secondUser: USER_B };
  resetScenario(options);
  const scenario = scriptedClient(options, state);
  const cfg = {
    ...baseCfg,
    pollMs: 10,
    sweepMs: 0,
    refreshMs: 600_000,
    hotHealthFactor: 0,
    armedSends: false,
    bundleSend: false,
  };
  await runKeeper(cfg, scenario.client, scenario.wallet, { once: false, signal: controller.signal });
  await waitFor(() => auditEvents().filter((event) => event.event === 'payout').length >= 2, 'both payout audit lines');
  const payouts = auditEvents().filter((event) => event.event === 'payout');
  const userA = payouts.find((event) => event.user === USER);
  const userB = payouts.find((event) => event.user === USER_B);
  assert.ok(userA !== undefined && userB !== undefined, 'both users have a payout audit line');
  assert.equal(userB.verified, true, 'the second user\'s own profit verifies');
  assert.equal(userA.verified, false, 'the first user cannot use the second user\'s profit');
  assert.ok(Array.isArray(userA.failed) && userA.failed.includes('paidToOwner'), 'the first user fails paidToOwner');
  assert.equal(scenario.writes.length, 2, 'two sends overlapped');
});

test('a reverted send writes one below-floor attempt row and no confirmed fee row', async () => {
  const options: ScenarioOptions = { receipt: 'revert' };
  resetScenario(options);
  const beforeRun = Date.now();
  const scenario = scriptedClient(options, { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH });
  await runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true });
  const afterRun = Date.now();
  await waitFor(() => auditEvents().some((event) => event.event === 'trade'), 'the trade audit line');

  assert.equal(scenario.writes.length, 1, 'the reverted transaction was sent once');
  assert.equal(feeWrites.length, 1, 'a reverted send writes exactly one attempt row');
  assert.equal(unexpectedFetch.length, 0, `no real network fetch: ${unexpectedFetch.join(',')}`);
  const rows = feeWrites.flatMap((write) => write.rows);
  assert.equal(rows.length, 1, 'one attempt row, paired with no gas or flash-loan-fee row');
  const row = rows[0];
  assert.ok(row !== undefined && row.kind === 'other', 'the reverted attempt is written as kind other');
  const attempt = row as AttemptFeeLedgerRow;
  assert.equal(attempt.project, 'block_recovery');
  assert.equal(attempt.chain, 'ethereum', 'the attempt row carries the configured chain');
  assert.equal(attempt.tx_hash, TX_HASH);
  assert.equal(attempt.price_source, 'attempt_record');
  assert.equal(attempt.detail.outcome, 'FAILED');
  assert.equal(attempt.detail.profitable, false);
  assert.equal(attempt.detail.reason, 'reverted in block 101');
  assert.equal(attempt.detail.route, `${USER}:${WETH}:${CBETH}`.toLowerCase());
  assert.equal(attempt.detail.size_usd, '30000000000000');
  assert.equal(attempt.detail.gas_usd, '120000000', '400k gas at 1 gwei and ETH $3000 is $1.20');
  assert.equal(attempt.detail.l1_fee_usd, '0');
  // The scripted quote carries no flash-fee bps, so no flash fee is expected on this attempt row.
  assert.equal(attempt.detail.flash_fee_usd, '0', 'a quote with no flash-fee bps carries no flash fee');
  assert.equal(attempt.detail.net_usd, '-120000000', 'the reverted attempt net is minus the gas it burned');
  assert.equal(attempt.detail.floor_usd, '0', 'm321: the extra floor above zero is removed');
  const ts = Date.parse(attempt.ts);
  assert.ok(ts >= beforeRun && ts <= afterRun, 'the row time lies inside the run window');
  assert.equal(feeTable.size, 1, 'the local fake table holds only the attempt row');
  const trade = auditEvents().find((event) => event.event === 'trade');
  assert.ok(trade !== undefined && trade.status === 'revert', 'the revert is recorded as a revert');
  assert.equal(errorLines.some((line) => line.includes('fee ledger')), false, 'no fee-ledger failure for a revert');
});

test('a failed transaction send writes one refusal attempt row and no confirmed trade', async () => {
  const options: ScenarioOptions = { receipt: 'success', sendFails: true };
  resetScenario(options);
  const scenario = scriptedClient(options, { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH });
  await runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true });

  assert.equal(scenario.writes.length, 1, 'the send was attempted once');
  assert.equal(feeWrites.length, 1, 'a send that never broadcast writes one refusal attempt row');
  const rows = feeWrites.flatMap((write) => write.rows);
  assert.equal(rows.length, 1);
  const attempt = rows[0] as AttemptFeeLedgerRow;
  assert.equal(attempt.kind, 'other');
  assert.equal(attempt.chain, 'ethereum');
  assert.equal(attempt.detail.outcome, 'FAILED');
  assert.equal(attempt.detail.profitable, false);
  assert.match(attempt.detail.reason, /^refused \(send_failed\): rpc rejected the transaction/);
  assert.equal(attempt.detail.route, `${USER}:${WETH}:${CBETH}`.toLowerCase());
  assert.equal(attempt.detail.size_usd, '30000000000000');
  assert.equal(attempt.detail.net_usd, '0');
  assert.equal(auditEvents().some((event) => event.event === 'trade'), false, 'no confirmed trade was recorded');
});

test('a confirmed send with SUPABASE_URL missing raises a loud failure and writes no zero row', async () => {
  const options: ScenarioOptions = { receipt: 'success', supabase: 'missing-url' };
  resetScenario(options);
  const scenario = scriptedClient(options, { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH });
  await runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true });
  await waitFor(() => errorLines.some((line) => line.includes('fee ledger write FAILED')), 'the loud failure');

  assert.equal(feeWrites.length, 0, 'no row may be posted when Supabase is unconfigured');
  assert.equal(feeTable.size, 0, 'no zero row is written');
  assert.ok(
    errorLines.some((line) => line.includes(`fee ledger write FAILED for ${TX_HASH}`) && line.includes('SUPABASE_URL is not set')),
    `an error line must name the missing URL and the hash; got: ${errorLines.join(' | ')}`,
  );
  assert.ok(alerts.length > 0, 'a loud alert must be raised, not a silent pass');
  const alert = alerts.find((entry) => entry.message === 'fee ledger write failed');
  assert.ok(alert !== undefined, `an alert must say the fee ledger write failed; got: ${JSON.stringify(alerts)}`);
  assert.equal(alert.level, 'error');
  assert.equal(alert.meta?.hash, TX_HASH);
  assert.match(String(alert.meta?.error), /SUPABASE_URL is not set/);
});

test('a confirmed send with the Supabase service key missing raises a loud failure and writes no zero row', async () => {
  const options: ScenarioOptions = { receipt: 'success', supabase: 'missing-key' };
  resetScenario(options);
  const scenario = scriptedClient(options, { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH });
  await runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true });
  await waitFor(() => errorLines.some((line) => line.includes('fee ledger write FAILED')), 'the loud failure');

  assert.equal(feeWrites.length, 0, 'no row may be posted without a service key');
  assert.equal(feeTable.size, 0);
  assert.ok(
    errorLines.some((line) => line.includes(`fee ledger write FAILED for ${TX_HASH}`) && line.includes('no Supabase key')),
    `an error line must name the missing key and the hash; got: ${errorLines.join(' | ')}`,
  );
  assert.ok(alerts.length > 0, 'a loud alert must be raised, not a silent pass');
  const alert = alerts.find((entry) => entry.message === 'fee ledger write failed');
  assert.ok(alert !== undefined, `an alert must say the fee ledger write failed; got: ${JSON.stringify(alerts)}`);
  assert.equal(alert.level, 'error');
  assert.equal(alert.meta?.hash, TX_HASH);
  assert.match(String(alert.meta?.error), /no Supabase key/);
});

test('an unreadable contract owner refuses the send loudly and writes one refusal attempt row', async () => {
  const options: ScenarioOptions = { receipt: 'success', ownerReadFails: true };
  resetScenario(options);
  const beforeRun = Date.now();
  const scenario = scriptedClient(options, { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH });
  await runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true });
  const afterRun = Date.now();
  await waitFor(
    () => relayEvents.some((row) => row.event === 'balance_problem' && String(row.text).includes('contract owner')),
    'the contract owner balance_problem phone event',
  );

  assert.equal(scenario.writes.length, 0, 'no transaction is signed when the payout target is unread');
  assert.equal(feeWrites.length, 1, 'the refusal writes one attempt row');
  assert.equal(unexpectedFetch.length, 0, `no real network fetch: ${unexpectedFetch.join(',')}`);
  const rows = feeWrites.flatMap((write) => write.rows);
  assert.equal(rows.length, 1);
  const attempt = rows[0] as AttemptFeeLedgerRow;
  assert.equal(attempt.kind, 'other');
  assert.equal(attempt.chain, 'ethereum', 'the refusal row carries the configured chain');
  assert.ok(attempt.tx_hash.startsWith('refused:payee:'), 'the refusal row id names the rule and the user');
  assert.equal(attempt.price_source, 'attempt_record');
  assert.equal(attempt.detail.outcome, 'FAILED');
  assert.equal(attempt.detail.profitable, false);
  assert.match(attempt.detail.reason, /^refused \(payee\): the contract owner could not be read/);
  assert.equal(attempt.detail.route, `${USER}:${WETH}:${CBETH}`.toLowerCase(), 'the row carries the route');
  assert.equal(attempt.detail.size_usd, '30000000000000', 'the row carries the size in 8-decimal USD');
  assert.equal(attempt.detail.net_usd, '0', 'a refused send has no realised net');
  assert.equal(attempt.detail.floor_usd, '0', 'm321: the row carries the zero floor');
  const ts = Date.parse(attempt.ts);
  assert.ok(ts >= beforeRun && ts <= afterRun, 'the refusal row time lies inside the run window');
  assert.equal(feeTable.size, 1, 'the refusal row is in the local fake table');
  assert.ok(
    errorLines.some((line) => line.includes('send REFUSED (payee)')),
    `an error line must name the payee refusal; got: ${errorLines.join(' | ')}`,
  );
  const refused = auditEvents().find((event) => event.event === 'refused' && event.rule === 'payee');
  assert.ok(refused !== undefined, 'the contract owner refusal must be in the audit chain');
});

test('an operator balance below the gas reserve refuses the send loudly and writes one refusal attempt row', async () => {
  const options: ScenarioOptions = { receipt: 'success', operatorBalanceWei: 1_000_000_000_000_000n };
  resetScenario(options);
  const scenario = scriptedClient(options, { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH });
  await runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true });
  await waitFor(
    () => relayEvents.some((row) => row.event === 'balance_problem' && String(row.text).includes('operator balance')),
    'the balanceShort phone event',
  );

  assert.equal(scenario.writes.length, 0, 'no transaction is signed below the gas reserve');
  assert.equal(feeWrites.length, 1, 'the refusal writes one attempt row');
  const rows = feeWrites.flatMap((write) => write.rows);
  assert.equal(rows.length, 1);
  const attempt = rows[0] as AttemptFeeLedgerRow;
  assert.equal(attempt.kind, 'other');
  assert.equal(attempt.chain, 'ethereum');
  assert.equal(attempt.detail.outcome, 'FAILED');
  assert.equal(attempt.detail.profitable, false);
  assert.match(attempt.detail.reason, /^refused \((feeBudget|balanceShort|balance)\): .*operator balance/);
  assert.equal(attempt.detail.route, `${USER}:${WETH}:${CBETH}`.toLowerCase());
  assert.equal(attempt.detail.size_usd, '30000000000000');
  assert.ok(
    errorLines.some((line) => line.includes('send REFUSED (balanceShort)')),
    `an error line must name the balance short refusal; got: ${errorLines.join(' | ')}`,
  );
  const refused = auditEvents().find((event) => event.event === 'refused' && event.rule === 'balanceShort');
  assert.ok(refused !== undefined, 'the balance short refusal must be in the audit chain');
  assert.match(String(refused.reason), /operator balance .* reserve/);
});

test('an unreadable operator balance refuses the send loudly and writes one refusal attempt row', async () => {
  const options: ScenarioOptions = { receipt: 'success', balanceReadFails: true };
  resetScenario(options);
  const scenario = scriptedClient(options, { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH });
  await runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true });
  await waitFor(
    () => relayEvents.some((row) => row.event === 'balance_problem' && String(row.text).includes('operator balance')),
    'the operator balance read failure phone event',
  );

  assert.equal(scenario.writes.length, 0, 'no transaction is signed without a balance read');
  assert.equal(feeWrites.length, 1, 'the refusal writes one attempt row');
  const rows = feeWrites.flatMap((write) => write.rows);
  assert.equal(rows.length, 1);
  const attempt = rows[0] as AttemptFeeLedgerRow;
  assert.equal(attempt.kind, 'other');
  assert.equal(attempt.chain, 'ethereum');
  assert.equal(attempt.detail.outcome, 'FAILED');
  assert.equal(attempt.detail.profitable, false);
  assert.match(attempt.detail.reason, /^refused \(balance\): operator balance could not be read: balance rpc down/);
  assert.equal(attempt.detail.route, `${USER}:${WETH}:${CBETH}`.toLowerCase());
  assert.equal(attempt.detail.size_usd, '30000000000000');
  assert.equal(attempt.detail.net_usd, '0');
  assert.ok(
    errorLines.some((line) => line.includes('operator balance could not be read')),
    `an error line must name the failed balance read; got: ${errorLines.join(' | ')}`,
  );
  const refused = auditEvents().find((event) => event.event === 'refused' && event.rule === 'balance');
  assert.ok(refused !== undefined, 'the operator balance read refusal must be in the audit chain');
});

test('a failing attempt ledger writer does not stop or change the send decision', async () => {
  const options: ScenarioOptions = { receipt: 'revert', feeWriteFails: true };
  resetScenario(options);
  const scenario = scriptedClient(options, { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH });
  await runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true });
  await waitFor(
    () => errorLines.some((line) => line.includes(`attempt fee ledger write FAILED for ${TX_HASH}`)),
    'the loud attempt-ledger failure',
  );

  assert.equal(scenario.writes.length, 1, 'the send decision is unchanged: the transaction was still sent');
  assert.equal(feeWrites.length, 0, 'the refused ledger write inserted no row');
  assert.equal(feeTable.size, 0);
  const trade = auditEvents().find((event) => event.event === 'trade');
  assert.ok(trade !== undefined && trade.status === 'revert', 'the keeper still recorded what it decided');
  assert.ok(
    errorLines.some(
      (line) =>
        line.includes(`attempt fee ledger write FAILED for ${TX_HASH}`) &&
        line.includes('fee_ledger insert failed (0/1, http 500): fee ledger refused by fake'),
    ),
    `an error line must name the hash and the write error; got: ${errorLines.join(' | ')}`,
  );
  const alert = alerts.find((entry) => entry.message === 'attempt fee ledger write failed');
  assert.ok(alert !== undefined, `an alert must say the attempt ledger write failed; got: ${JSON.stringify(alerts)}`);
  assert.equal(alert.level, 'error');
  assert.equal(alert.meta?.id, TX_HASH);
});

test('a failing attempt ledger writer keeps a refused send refused and logs at error level', async () => {
  const options: ScenarioOptions = { receipt: 'success', ownerReadFails: true, feeWriteFails: true };
  resetScenario(options);
  const scenario = scriptedClient(options, { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH });
  await runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true });
  await waitFor(
    () => errorLines.some((line) => line.includes('attempt fee ledger write FAILED for refused:payee:')),
    'the loud refusal-ledger failure',
  );

  assert.equal(scenario.writes.length, 0, 'the refusal decision is unchanged: nothing was sent');
  assert.equal(feeWrites.length, 0);
  assert.equal(feeTable.size, 0);
  assert.ok(
    errorLines.some(
      (line) =>
        line.includes('attempt fee ledger write FAILED for refused:payee:') &&
        line.includes('fee ledger refused by fake'),
    ),
    `an error line must name the refusal id and the write error; got: ${errorLines.join(' | ')}`,
  );
  assert.ok(
    alerts.some((entry) => entry.message === 'attempt fee ledger write failed' && entry.level === 'error'),
    `an error alert must say the attempt ledger write failed; got: ${JSON.stringify(alerts)}`,
  );
  const refused = auditEvents().find((event) => event.event === 'refused' && event.rule === 'payee');
  assert.ok(refused !== undefined, 'the refusal is still in the audit chain');
});

test('an empty hot list still writes the watch report', async () => {
  const options: ScenarioOptions = { receipt: 'success' };
  resetScenario(options);
  const controller = new AbortController();
  const scenario = scriptedClient(options, {
    payoutProfit: 0n,
    ownerBalance: 0n,
    liquidated: true,
    txHash: TX_HASH,
  });
  const watchFile = join(workDir, 'state/watch-check.json');
  const running = runKeeper({ ...baseCfg, dryRun: true, pollMs: 5 }, scenario.client, undefined, {
    once: false,
    signal: controller.signal,
  });
  try {
    await waitFor(() => {
      try {
        const report = JSON.parse(readFileSync(watchFile, 'utf8')) as {
          readiness?: { value?: { checked?: number } };
        };
        return report.readiness?.value?.checked === 0;
      } catch {
        // strict: the report may not exist yet while the first pass runs
        return false;
      }
    }, 'the empty hot list watch report');
  } finally {
    controller.abort();
    await running;
  }
  const report = JSON.parse(readFileSync(watchFile, 'utf8')) as {
    health: { value: Record<string, number>; readAt: string };
    debt: { value: Record<string, number>; readAt: string };
    readiness: { value: { status: string; checked: number; liquidatable: number }; readAt: string };
  };
  assert.equal(report.readiness.value.checked, 0);
  assert.equal(report.readiness.value.status, 'ok');
  assert.deepEqual(report.health.value, {});
  assert.deepEqual(report.debt.value, {});
  assert.match(report.health.readAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
});

test('an all-reads-failed hot pass writes a FAILED watch report', async () => {
  let failReads = false;
  const options: ScenarioOptions = { receipt: 'success', failAccountReads: () => failReads };
  resetScenario(options);
  const controller = new AbortController();
  const scenario = scriptedClient(options, {
    payoutProfit: 0n,
    ownerBalance: 0n,
    liquidated: false,
    txHash: TX_HASH,
  });
  const watchFile = join(workDir, 'state/watch-check.json');
  const running = runKeeper({ ...baseCfg, dryRun: true, pollMs: 5, sweepMs: 600_000, refreshMs: 600_000 }, scenario.client, undefined, {
    once: false,
    signal: controller.signal,
  });
  try {
    await waitFor(() => existsSync(watchFile), 'the sweep watch report');
    failReads = true;
    await waitFor(() => {
      try {
        const report = JSON.parse(readFileSync(watchFile, 'utf8')) as {
          readiness?: { value?: { status?: string } };
        };
        return report.readiness?.value?.status === 'FAILED';
      } catch {
        // strict: the report may be between rewrites while the loop runs
        return false;
      }
    }, 'the FAILED watch report');
  } finally {
    controller.abort();
    await running;
  }
  const report = JSON.parse(readFileSync(watchFile, 'utf8')) as {
    health: { value: Record<string, number> };
    debt: { value: Record<string, number> };
    readiness: { value: { status: string; checked: number; liquidatable: number } };
  };
  assert.equal(report.readiness.value.status, 'FAILED');
  assert.equal(report.readiness.value.checked, 1);
  assert.deepEqual(report.health.value, {});
  assert.deepEqual(report.debt.value, {});
});

test('a push-lane-served pass rewrites the watch report', async () => {
  const options: ScenarioOptions = { receipt: 'success' };
  resetScenario(options);
  const controller = new AbortController();
  const scenario = scriptedClient(options, {
    payoutProfit: 0n,
    ownerBalance: 0n,
    liquidated: false,
    txHash: TX_HASH,
  });
  const watchFile = join(workDir, 'state/watch-check.json');
  const poke = new Poke();
  const reports = new Set<string>();
  const poll = setInterval(() => {
    try {
      const report = JSON.parse(readFileSync(watchFile, 'utf8')) as { checkedAt?: string };
      if (typeof report.checkedAt === 'string') reports.add(report.checkedAt);
    } catch {
      // strict: the report may not exist yet while the first pass runs
    }
  }, 1);
  const wake = setInterval(() => poke.wake('timer'), 5);
  let running: Promise<void> | undefined;
  try {
    running = runKeeper(
      { ...baseCfg, dryRun: true, pollMs: 5, sweepMs: 600_000, refreshMs: 600_000 },
      scenario.client,
      undefined,
      {
        once: false,
        signal: controller.signal,
        poke,
        push: {
          live: () => true,
          blind: () => undefined,
          head: () => 100,
          prices: () => [],
        },
      },
    );
    await waitFor(() => reports.size >= 3, 'the push-served watch report');
  } finally {
    controller.abort();
    clearInterval(wake);
    clearInterval(poll);
    await running?.catch(() => undefined);
  }
  assert.ok(reports.size >= 3, `the push-served pass must rewrite the report; saw ${reports.size} distinct report times`);
});

test('a retry of the same transaction hash does not duplicate a fee-ledger row', async () => {
  const options: ScenarioOptions = { receipt: 'success', txHash: TX_HASH };
  resetScenario(options);
  const scenario = scriptedClient(options, { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH });
  await runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true });
  await waitFor(() => feeWrites.length === 1, 'the first fee-ledger write');

  const secondState = { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH };
  const second = scriptedClient(options, secondState);
  await runKeeper(baseCfg, second.client, second.wallet, { once: true });
  await waitFor(() => feeWrites.length === 2, 'the retry fee-ledger write');
  assert.equal(second.writes.length, 1, 'the retry sent the same transaction hash again');

  assert.equal(feeWrites.length, 2, 'the retry attempted the same fee-ledger write');
  assert.equal(feeTable.size, 2, 'the unique (tx_hash, kind) key leaves one gas row and one flash-loan-fee row');
  const kinds = [...feeTable.values()].map((row) => `${row.tx_hash}:${row.kind}`).sort();
  assert.deepEqual(kinds, [`${TX_HASH}:flash_loan_fee`, `${TX_HASH}:gas`]);
});


function payoutRows() {
  return readPayoutRows(join(workDir, 'state/payout-ledger.jsonl'));
}

test('a verified flash receipt writes a PROVEN payout ledger row', async () => {
  const options: ScenarioOptions = { receipt: 'success' };
  resetScenario(options);
  const state: ScriptedState = { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH };
  const scenario = scriptedClient(options, state);
  await runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true });
  await waitFor(() => payoutRows().length === 1, 'the payout ledger row');

  const rows = payoutRows();
  assert.equal(rows.length, 1, 'one flash receipt writes one payout row');
  const row = rows[0];
  assert.ok(row !== undefined);
  assert.equal(row.proof, 'PROVEN');
  assert.equal(row.ownerWallet, OWNER);
  assert.equal(row.txHash, TX_HASH);
  assert.equal(row.asset, state.params?.debtAsset);
  assert.equal(row.provenProfit, state.payoutProfit.toString());
  assert.ok(state.payoutProfit > 0n, 'the fixture profit must be positive');
  assert.equal(row.balanceBefore, '0');
  assert.equal(row.balanceAfter, state.payoutProfit.toString());
  assert.equal(row.reason, undefined);
});

test('an owner mismatch writes a FAILED payout row with no counted profit', async () => {
  const wrongOwner = '0x00000000000000000000000000000000000000ee' as Address;
  const options: ScenarioOptions = { receipt: 'success', contractOwner: wrongOwner };
  resetScenario(options);
  const state: ScriptedState = { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH };
  const scenario = scriptedClient(options, state);
  await runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true });
  await waitFor(() => payoutRows().length === 1, 'the failed payout ledger row');

  const rows = payoutRows();
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.ok(row !== undefined);
  assert.equal(row.proof, 'FAILED');
  assert.equal(row.provenProfit, null);
  assert.equal(row.ownerWallet, wrongOwner);
  assert.match(row.reason ?? '', /ownerIsExpected/);
  const payout = auditEvents().find((event) => event.event === 'payout');
  assert.ok(payout !== undefined, 'the payout audit line is written');
  assert.equal(payout.verified, false);
  assert.equal(payout.bookedProfit, '0');
});

test('a balance shortfall writes a FAILED payout row with no counted profit', async () => {
  const options: ScenarioOptions = { receipt: 'success', ownerDelta: () => 0n };
  resetScenario(options);
  const state: ScriptedState = { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH };
  const scenario = scriptedClient(options, state);
  await runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true });
  await waitFor(() => payoutRows().length === 1, 'the failed payout ledger row');

  const rows = payoutRows();
  assert.equal(rows.length, 1);
  const row = rows[0];
  assert.ok(row !== undefined);
  assert.equal(row.proof, 'FAILED');
  assert.equal(row.provenProfit, null);
  assert.equal(row.ownerWallet, OWNER);
  assert.match(row.reason ?? '', /paidToOwner/);
  assert.equal(row.balanceBefore, '0');
  assert.equal(row.balanceAfter, '0');
  const payout = auditEvents().find((event) => event.event === 'payout');
  assert.ok(payout !== undefined, 'the payout audit line is written');
  assert.equal(payout.verified, false);
  assert.equal(payout.bookedProfit, '0');
});

test('the pre-send payout snapshot pins the owner balance read to the snapshot block', async () => {
  const readCalls: { functionName: string; blockNumber?: bigint; args?: readonly unknown[] }[] = [];
  const options: ScenarioOptions = { receipt: 'success', readCalls };
  resetScenario(options);
  const state: ScriptedState = { payoutProfit: 0n, ownerBalance: 0n, liquidated: false, txHash: TX_HASH };
  const scenario = scriptedClient(options, state);
  await runKeeper(baseCfg, scenario.client, scenario.wallet, { once: true });
  await waitFor(() => payoutRows().length === 1, 'the payout row after the send');

  const ownerReads = readCalls.filter(
    (call) =>
      call.functionName === 'balanceOf' &&
      String(call.args?.[0] ?? '').toLowerCase() === OWNER.toLowerCase(),
  );
  assert.ok(ownerReads.length >= 1, 'the keeper reads the owner balance for the payout snapshot');
  assert.equal(ownerReads[0]?.blockNumber, 100n, 'the pre-send owner balance read is pinned to snapshotBlock');
});

test('a failed payout snapshot block read refuses the send with no zero or stale-head fallback', () => {
  const keeper = readFileSync(join(REPO, 'src/keeper.ts'), 'utf8');
  const start = keeper.indexOf('// The snapshot block and the before-balance read must name one block');
  const end = keeper.indexOf('if (balanceBefore === undefined) return emitted;', start);
  assert.ok(start > 0 && end > start, 'the payout snapshot block section is found');
  const snapshot = keeper.slice(start, end);
  assert.ok(
    snapshot.includes('cannot read the block for the payout snapshot, refusing to send'),
    'a failed snapshot block read refuses the send loudly',
  );
  assert.ok(!snapshot.includes('reader.headBlockNumber'), 'the snapshot must not fall back to a stale head');
  assert.ok(!snapshot.includes('return 0n;'), 'the snapshot must not fall back to block zero');
  assert.ok(snapshot.includes('blockNumber: snapshotBlock'), 'the before balance read is pinned to the snapshot block');
});
