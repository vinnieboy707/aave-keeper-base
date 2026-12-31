#!/usr/bin/env node
// PURPOSE: Operator script that runs oneinch for aave-keeper-base.
/**
 * Read-only 1inch check: one Classic Swap quote or one Spot Price read.
 *
 *   npm run oneinch:check -- quote --chain 8453 --src 0x... --dst 0x... --amount 1000000
 *   npm run oneinch:check -- spot --chain 1 --tokens 0xA0b8...,0xC02a...
 *
 * Reads ONEINCH_API through the normal env layers, calls the read-only client
 * in src/oneinch.ts (GET only, 1 request per second, Bearer header only), and
 * prints the result. A missing key or a failed read prints FAILED with its
 * named code and exits 1. It never signs, never sends, and never prints a key.
 */
import { loadEnvLayers } from '../src/secrets.js';
import {
  ONEINCH_CHAINS,
  OneInchError,
  createOneInchClient,
  oneInchConfigFromEnv,
  type OneInchErrorCode,
} from '../src/oneinch.js';

const CODE_TEXT: Record<OneInchErrorCode, string> = {
  missing_key: 'No 1inch key: set ONEINCH_API under the exact name in the project secrets or ~/.config/aave-keeper/secrets.env',
  unsupported_chain: `Chain not supported by this client: use one of ${ONEINCH_CHAINS.join(', ')}`,
  bad_input: 'Bad input: check the chain, token addresses and amount',
  http_status: 'The 1inch API answered with an error status',
  bad_body: 'The 1inch API answer was not the expected JSON shape',
  network: 'The 1inch API could not be reached',
};

function usage(): void {
  console.error('usage: npm run oneinch:check -- quote --chain <id> --src <address> --dst <address> --amount <integer>');
  console.error('       npm run oneinch:check -- spot --chain <id> --tokens <address,address,...>');
}

function flags(args: readonly string[]): Map<string, string> {
  const out = new Map<string, string>();
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index] ?? '';
    if (!arg.startsWith('--')) throw new Error(`unexpected argument: ${arg}`);
    const name = arg.slice(2);
    const value = args[index + 1];
    if (value === undefined || value.startsWith('--')) throw new Error(`missing value for --${name}`);
    out.set(name, value);
    index += 1;
  }
  return out;
}

function required(parsed: Map<string, string>, name: string): string {
  const value = parsed.get(name);
  if (value === undefined || value === '') throw new Error(`missing --${name}`);
  return value;
}

function chainId(parsed: Map<string, string>): number {
  const raw = required(parsed, 'chain');
  if (!/^\d+$/.test(raw)) throw new Error(`--chain must be a number, got ${raw}`);
  return Number(raw);
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  if (command !== 'quote' && command !== 'spot') {
    usage();
    process.exitCode = 2;
    return;
  }

  loadEnvLayers();
  const parsed = flags(rest);
  const client = createOneInchClient(oneInchConfigFromEnv());

  if (command === 'quote') {
    const result = await client.quote({
      chainId: chainId(parsed),
      src: required(parsed, 'src'),
      dst: required(parsed, 'dst'),
      amount: required(parsed, 'amount'),
    });
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  const tokens = required(parsed, 'tokens')
    .split(',')
    .map((token) => token.trim())
    .filter((token) => token !== '');
  const result = await client.spotPrices({ chainId: chainId(parsed), tokens });
  console.log(JSON.stringify(result, null, 2));
}

try {
  await main();
} catch (error) {
  if (error instanceof OneInchError) {
    console.error(`1inch check FAILED (${error.code}): ${CODE_TEXT[error.code]}: ${error.message}`);
    process.exitCode = 1;
  } else {
    console.error(`1inch check FAILED: ${error instanceof Error ? error.message : String(error)}`);
    usage();
    process.exitCode = 2;
  }
}
