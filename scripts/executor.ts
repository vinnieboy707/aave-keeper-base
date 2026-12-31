// PURPOSE: Operator script that runs executor for aave-keeper-base.
/**
 * The executor, dry-run only: one command that builds a transaction, proves it
 * against Base through the RPC pool, and writes a plan. It has no key, no wallet
 * client and no broadcast path. Nothing here sends a transaction.
 *
 *   npm run executor                      45.00 USD of USDC to the allowlisted operator
 *   npm run executor -- --amount 12.00    a different decimal string
 *   npm run executor -- --to 0x...        a different recipient (it must be on the allowlist)
 *
 * The document it reads is `data/executor-deployment.json`: the code hash and
 * the one allowlisted destination. The plan it writes is `out/executor-plan.json`.
 * Every read goes through `src/rpc-pool.ts`: one request at a time, a host order,
 * and the host that answered printed with the result.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { toFunctionSelector } from 'viem';
import {
  USD_SCALE,
  checkAddress,
  planExecution,
  type DeploymentRecord,
  type ExecutorRpc,
  type ExecutionRequest,
} from '../src/executor.js';
import { appendAudit } from '../src/policy.js';
import { RpcPool, RpcRevertError } from '../src/rpc-pool.js';

const RECORD_PATH = 'data/executor-deployment.json';
const PLAN_PATH = 'out/executor-plan.json';
const USDC: `0x${string}` = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
/** `src/config.ts` DEFAULTS.oracle: the Aave oracle on Base, 8-decimal USD prices. */
const AAVE_ORACLE: `0x${string}` = '0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156';
const WETH: `0x${string}` = '0x4200000000000000000000000000000000000006';
const GAS_LIMIT = 65_000n;
const GAS_HEADROOM = 2n;
const MAX_TRADE_USD = 2_500n * USD_SCALE;

function argument(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  return index === -1 ? undefined : process.argv[index + 1];
}

const pool = new RpcPool();

/** Read-only chain access. There is no account and no signing method here. */
const chain: ExecutorRpc = {
  chainId: async () => BigInt((await pool.request<string>('eth_chainId', [])).value),
  code: async (address) => (await pool.request<string>('eth_getCode', [address, 'latest'])).value,
  balance: async (address) =>
    BigInt((await pool.request<string>('eth_getBalance', [address, 'latest'])).value),
  gasPrice: async () => BigInt((await pool.request<string>('eth_gasPrice', [])).value),
  call: async (transaction) => {
    try {
      const answer = await pool.request<string>('eth_call', [transaction, 'latest']);
      return { ok: true, data: answer.value };
    } catch (err) {
      if (err instanceof RpcRevertError) return { ok: false, error: err.message };
      throw err;
    }
  },
  answeredBy: () => pool.lastHost ?? 'no host',
  hosts: () => pool.answeredHosts,
};

async function ethCall(to: `0x${string}`, data: `0x${string}`): Promise<string> {
  const answer = await pool.request<string>('eth_call', [{ to, data }, 'latest']);
  return answer.value;
}

function deploymentRecord(): DeploymentRecord {
  const raw = JSON.parse(readFileSync(RECORD_PATH, 'utf8')) as Partial<DeploymentRecord>;
  if (
    raw.chainId === undefined ||
    raw.contract === undefined ||
    raw.codeHash === undefined ||
    raw.codeBytes === undefined ||
    raw.allowedDestinations === undefined ||
    raw.recordedAt === undefined ||
    raw.note === undefined
  ) {
    throw new Error(`${RECORD_PATH} is missing a field`);
  }
  return {
    chainId: raw.chainId,
    contract: raw.contract,
    codeHash: raw.codeHash,
    codeBytes: raw.codeBytes,
    allowedDestinations: raw.allowedDestinations,
    recordedAt: raw.recordedAt,
    note: raw.note,
  };
}

async function oraclePrice(asset: `0x${string}`): Promise<bigint> {
  const selector = toFunctionSelector('function getAssetPrice(address) view returns (uint256)');
  const data = `${selector}${asset.slice(2).padStart(64, '0')}` as `0x${string}`;
  return BigInt(await ethCall(AAVE_ORACLE, data));
}

async function main(): Promise<void> {
  const deployment = deploymentRecord();
  console.log('executor: dry run only; no key, no signature, no broadcast');
  console.log(`executor: RPC order ${pool.hosts.map((host) => host.name).join(' -> ')}`);
  console.log(`executor: contract ${deployment.contract} from ${RECORD_PATH}`);

  const tokenCheck = checkAddress(USDC, 'token');
  if (!tokenCheck.ok) throw new Error(tokenCheck.message);

  const decimalsSelector = toFunctionSelector('function decimals() view returns (uint8)');
  const decimals = Number(BigInt(await ethCall(USDC, decimalsSelector)));
  const [usdPerToken8, ethUsd8] = await Promise.all([oraclePrice(USDC), oraclePrice(WETH)]);

  const recipient = argument('to') ?? deployment.allowedDestinations[0] ?? '';
  const amount = argument('amount') ?? '45.00';

  const request: ExecutionRequest = {
    deployment,
    token: { address: USDC, symbol: 'USDC', decimals },
    amount,
    usdPerToken8,
    maxTradeUsd: MAX_TRADE_USD,
    ethUsd8,
    recipient,
    gasLimit: GAS_LIMIT,
    gasHeadroom: GAS_HEADROOM,
  };

  const result = await planExecution(request, chain);

  if (!result.ok) {
    console.log(`REFUSED ${result.code}: ${result.message}`);
    for (const [key, value] of Object.entries(result.detail)) {
      console.log(`  ${key}: ${typeof value === 'string' ? value : JSON.stringify(value)}`);
    }
    console.log(`host that answered: ${pool.lastHost ?? 'no host'}`);
    appendAudit({ event: 'refusal', script: 'scripts/executor.ts', error: `${result.code}: ${result.message}` });
    process.exitCode = 1;
    return;
  }

  mkdirSync('out', { recursive: true });
  writeFileSync(PLAN_PATH, `${JSON.stringify(result.plan, null, 2)}\n`);
  const plan = result.plan;

  console.log(`chain: 8453`);
  console.log(`contract: ${plan.contract.address} · ${plan.contract.codeBytes} bytes · ${plan.contract.codeHash}`);
  console.log(`sender: ${plan.sender}`);
  console.log(`recipient: ${plan.recipient} (on the allowlist)`);
  console.log(
    `token: ${plan.token.symbol} ${plan.token.address} · ${plan.token.decimals} decimals · price ${(Number(usdPerToken8) / 1e8).toFixed(8)} USD`,
  );
  console.log(`amount: ${plan.amount.text} -> ${plan.amount.units} base units = ${plan.amount.usd} USD (cap 2500 USD)`);
  console.log(
    `gas: price ${plan.gas.priceWei} wei · limit ${plan.gas.limit} · headroom ${plan.gas.headroom}x · worst case ${plan.gas.worstCaseWei} wei (${plan.gas.worstCaseUsd} USD)`,
  );
  console.log(`balance: ${plan.balance.wei} wei (${plan.balance.usd} USD)`);
  console.log(`simulated: ok · returns ${plan.simulation.data}`);
  console.log(`simulated from: ${plan.sender}`);
  console.log(`host that answered: ${plan.rpc.answeredBy} (hosts used: ${plan.rpc.hosts.join(', ')})`);
  console.log(`plan: ${PLAN_PATH}`);
  console.log(`plan sha256: ${plan.sha256}`);
}

main().catch((err: unknown) => {
  const message = err instanceof Error ? err.message.split('\n')[0] : String(err);
  console.error(`executor: stopped at ${pool.lastHost ?? 'no host'}: ${message}`);
  appendAudit({ event: 'refusal', script: 'scripts/executor.ts', error: message });
  process.exitCode = 1;
});
