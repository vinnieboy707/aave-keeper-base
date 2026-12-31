#!/usr/bin/env node
// PURPOSE: Operator script that runs phone live for aave-keeper-base.
/**
 * PHONE line 3: check secrets by name, print the operator ETH balance, refuse
 * loudly below 0.005 ETH, stop any old keeper, start LIVE on mainnet and prove
 * keeper:alive. No key value is printed. --offline-rehearsal proves refusal and
 * the dry start with no network and no send.
 */
import { spawnSync } from 'node:child_process';
import { formatEther } from 'viem';
import { createPublicClient, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { mainnet } from 'viem/chains';

export const LIVE_ENV_NAMES = ['RPC_URL', 'OWNER_ADDRESS', 'OPERATOR_ADDRESS', 'OPERATOR_PRIVATE_KEY', 'KEEPER_WEBHOOK_TOKEN', 'SUPABASE_URL', 'SUPABASE_SERVICE_KEY'] as const;
export const OPERATOR_FLOOR_WEI = 5_000_000_000_000_000n;
export const OPERATOR_FLOOR_ETH = '0.005';

export function firstMissingLive(env: NodeJS.ProcessEnv): string | undefined {
  return LIVE_ENV_NAMES.find((name) => (env[name] ?? '').trim() === '');
}

export function operatorBalanceLine(address: string, wei: bigint): string {
  return `operator ETH balance: ${formatEther(wei)} ETH (${wei} wei) at ${address}`;
}

export function balanceRefusal(address: string, wei: bigint): string | undefined {
  if (wei >= OPERATOR_FLOOR_WEI) return undefined;
  return `FAILED REFUSED: operator ETH balance ${formatEther(wei)} ETH (${wei} wei) at ${address} is below ${OPERATOR_FLOOR_ETH} ETH. Nothing was sent. Fund the operator before live start.`;
}

export function parseKeyAddress(raw: string): string | undefined {
  try {
    return privateKeyToAccount(raw as `0x${string}`).address;
  } catch {
    // strict: the undefined return is refused by the caller as an invalid key and printed
    return undefined;
  }
}

export async function readOperatorBalance(rpcUrl: string, address: string): Promise<bigint> {
  const client = createPublicClient({ chain: mainnet, transport: http(rpcUrl, { timeout: 10000, retryCount: 0 }) });
  const chainId = await client.getChainId();
  if (chainId !== 1) throw new Error(`RPC chain id is ${chainId}, expected 1`);
  return client.getBalance({ address: address as `0x${string}` });
}

async function main(): Promise<void> {
  const offline = process.argv.includes('--offline-rehearsal');
  const dry = process.argv.includes('--dry-run');
  const missIndex = process.argv.indexOf('--offline-balance-wei');
  const fakeBalance = missIndex >= 0 ? BigInt(process.argv[missIndex + 1] ?? '6000000000000000') : 6_000_000_000_000_000n;
  const missing = firstMissingLive(process.env);
  if (missing !== undefined) {
    console.error(`FAILED phone live: missing ${missing}`);
    process.exit(1);
  }
  if (offline && process.env.DRY_RUN !== '1') {
    console.error('FAILED phone live: offline rehearsal needs DRY_RUN=1');
    process.exit(1);
  }
  const key = process.env.OPERATOR_PRIVATE_KEY!.trim();
  const address = parseKeyAddress(key);
  if (address === undefined) {
    console.error('FAILED phone live: OPERATOR_PRIVATE_KEY is not a valid private key');
    process.exit(1);
  }
  if (address.toLowerCase() !== process.env.OPERATOR_ADDRESS!.trim().toLowerCase()) {
    console.error(`FAILED phone live: OPERATOR_PRIVATE_KEY controls ${address}, not OPERATOR_ADDRESS`);
    process.exit(1);
  }
  let wei: bigint;
  if (offline) {
    wei = fakeBalance;
  } else {
    try {
      wei = await readOperatorBalance(process.env.RPC_URL!.trim(), address);
    } catch (error) {
      console.error(`FAILED phone live: balance read failed: ${error instanceof Error ? error.message.split(/\r?\n/)[0] : String(error)}`);
      process.exit(1);
    }
  }
  console.log(operatorBalanceLine(address, wei));
  const refusal = balanceRefusal(address, wei);
  if (refusal !== undefined) {
    console.error(refusal);
    console.error('FAILED STOP: operator below 0.005 ETH. No keeper was started and nothing was sent.');
    process.exit(1);
  }
  if (offline) {
    console.log('DRY RUN START OK: secrets present by name, balance at or above 0.005 ETH, mode DRY_RUN, no network, no send; live start line is ready.');
    process.exit(0);
  }
  if (dry) {
    console.log('DRY RUN: balance gate passed; would stop old keeper, run finish-mainnet.sh in DRY_RUN=1 and check keeper:alive. Nothing was sent.');
    process.exit(0);
  }
  const stop = spawnSync(process.execPath, ['scripts/stop-old-keeper.mjs'], { stdio: 'inherit', env: process.env });
  if (stop.status !== 0) {
    console.error(`FAILED phone live: old keeper stop exited with status ${stop.status ?? 'null'}; live start stopped.`);
    process.exit(1);
  }
  const env = { ...process.env, LIVE: '1', DRY_RUN: 'false', RPC_URL: process.env.RPC_URL!.trim() };
  const finish = spawnSync('bash', ['deploy/termux/finish-mainnet.sh'], { stdio: 'inherit', env });
  if (finish.status !== 0) {
    console.error(`FAILED phone live: finish-mainnet exited with status ${finish.status ?? 'null'}; keeper:alive not run.`);
    process.exit(1);
  }
  const alive = spawnSync('npm', ['run', '-s', 'keeper:alive'], { stdio: 'inherit', env });
  if (alive.status !== 0) {
    console.error(`FAILED phone live: keeper:alive exited with status ${alive.status ?? 'null'}.`);
    process.exit(1);
  }
  console.log('LIVE OK: operator funded, live keeper started and keeper:alive passed.');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((error: unknown) => {
    console.error(`FAILED phone live: ${error instanceof Error ? error.message.split(/\r?\n/)[0] : String(error)}`);
    process.exit(1);
  });
}
