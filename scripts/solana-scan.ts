// PURPOSE: Operator script that runs solana scan for aave-keeper-base.
/**
 * Read-only Solana SOL/USDC scan.
 *
 *   npm run sol:scan
 *   npm run sol:scan -- --size-sol 1 --slippage-bps 30 --json
 *
 * Reads SOL_RPC (exact name; missing refuses loudly) and a keyless Jupiter
 * Swap V2 quote, then prints the route legs, fees, the Solana network fee, the
 * net and CLEARS or DOES NOT CLEAR. It never signs, never sends and never
 * prints the SOL_RPC value: only the RPC host is shown.
 */
import { loadEnvLayers } from '../src/secrets.js';
import { SOLANA_CHAIN } from '../src/chains.js';
import {
  JUPITER_MIN_INTERVAL_MS,
  SolanaError,
  scanSolanaQuote,
  type SolanaScanResult,
} from '../src/solana.js';

function firstLine(error: unknown): string {
  return error instanceof Error ? (error.message.split('\n')[0] ?? error.name) : String(error);
}

function argValue(argv: readonly string[], flag: string): string | undefined {
  const index = argv.indexOf(flag);
  return index >= 0 ? argv[index + 1] : undefined;
}

function num(value: string | undefined, fallback: number, name: string): number {
  if (value === undefined) return fallback;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) throw new Error(`${name} must be a positive number, got ${value}`);
  return parsed;
}

function hostOf(url: string): string {
  try {
    return new URL(url).host;
  } catch {
    // strict: a malformed URL is shown as invalid-url; solanaRpcConfig rejects it before the scan
    return 'invalid-url';
  }
}

function printText(scan: SolanaScanResult): void {
  console.log(
    `\n=== solana SOL/USDC · read ${scan.readAtLosAngeles} (${scan.readAtUtc}) · read-only ===`,
  );
  if (scan.rpc !== null) {
    console.log(
      `RPC host ${scan.rpc.source.split(' ')[0] ?? 'unknown'} · genesis ${scan.rpc.genesisHash} · slot ${scan.rpc.slot} · ${scan.rpc.source}`,
    );
  }
  console.log(
    `chain ${scan.chain} · genesis ${scan.chainId} · native ${SOLANA_CHAIN.nativeToken.symbol} (${SOLANA_CHAIN.nativeToken.decimals} decimals) · SOL_RPC required`,
  );
  console.log(
    `size ${scan.sizeLamports} lamports · slippage ${scan.slippageBps} bps (operator setting) · Jupiter host ${SOLANA_CHAIN.jupiterQuoteHost} keyless, ${JUPITER_MIN_INTERVAL_MS} ms between calls`,
  );
  for (const [index, quote] of scan.quotes.entries()) {
    if (!quote.ok) {
      console.log(`leg ${index + 1} FAILED: ${quote.reason}`);
      continue;
    }
    console.log(
      `leg ${index + 1} ${quote.inputMint}->${quote.outputMint}: ${quote.inAmount} -> ${quote.outAmount} · router ${quote.router} · fee ${quote.feeBps} bps (already deducted from outAmount) · price impact ${quote.priceImpactPct} · ${quote.source} · read ${quote.readAtLosAngeles} (${quote.readAtUtc})`,
    );
    if (quote.legs.length === 0) {
      console.log('  route legs: no routePlan in the quote body; router only');
    } else {
      for (const leg of quote.legs) {
        console.log(
          `  route leg ${leg.label} (${leg.ammKey}) ${leg.inputMint}->${leg.outputMint}: ${leg.inAmount} -> ${leg.outAmount} · share ${leg.percentBps} bps`,
        );
      }
    }
  }
  if (scan.solUsd !== undefined) console.log(`SOL USD price from leg 1: ${scan.solUsd}`);
  if (scan.networkFee !== undefined) {
    console.log(
      `network fee: ${scan.networkFee.baseFeeLamports} base + ${scan.networkFee.priorityFeeLamports} priority = ${scan.networkFee.totalLamports} lamports (${scan.networkFeeUsd ?? 'n/a'} USD) · samples ${scan.networkFee.samples} · slots ${scan.networkFee.slots} · max ${scan.networkFee.maxMicroLamportsPerCu} micro-lamports/CU · ${scan.networkFee.bound} · ${scan.networkFee.source}`,
    );
  }
  if (scan.net !== undefined) {
    console.log(
      `gap ${scan.net.gapUsd.toFixed(8)} USD - network fee ${scan.net.networkFeeUsd.toFixed(8)} - slippage ${scan.net.slippageUsd.toFixed(8)} = net ${scan.net.netUsd.toFixed(8)} USD`,
    );
  }
  if (scan.floorUsd !== undefined) {
    console.log(`floor ${scan.floorUsd.toFixed(8)} USD (zero line: net above zero after network fee and slippage): ${scan.floorCleared ? 'CLEARS' : 'DOES NOT CLEAR'}`);
  }
  if (scan.status === 'FAILED') console.log(`verdict: FAILED: ${scan.reason ?? 'unknown'} (DOES NOT CLEAR)`);
  else console.log(`verdict: ${scan.verdict}: net ${(scan.net?.netUsd ?? 0).toFixed(8)} USD vs floor ${(scan.floorUsd ?? 0).toFixed(8)} USD`);
  console.log('solana scan read-only: nothing signed, nothing sent. No key value was printed.');
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const json = argv.includes('--json');
  if (argv.includes('--send') || argv.includes('--live')) {
    console.error('solana scan: refused: this read-only build has no send path; nothing was signed or sent');
    process.exitCode = 1;
    return;
  }
  const sizeSol = num(argValue(argv, '--size-sol'), 1, '--size-sol');
  const slippageBps = num(argValue(argv, '--slippage-bps'), 30, '--slippage-bps');
  const amountInLamports = BigInt(Math.max(1, Math.round(sizeSol * 1e9)));
  loadEnvLayers();
  const scan = await scanSolanaQuote({
    env: process.env,
    amountInLamports,
    slippageBps,
  });
  if (json) {
    const redacted = {
      ...scan,
      rpc: scan.rpc === null ? null : { ...scan.rpc, source: scan.rpc.source, host: hostOf(process.env.SOL_RPC ?? '') },
    };
    console.log(JSON.stringify(redacted, null, 2));
  } else {
    printText(scan);
  }
  if (scan.status === 'FAILED') process.exitCode = 1;
}

main().catch((error: unknown) => {
  if (error instanceof SolanaError) {
    if (error.code === 'missing_rpc') console.error(`solana scan FAILED (missing_rpc): ${error.message}`);
    else if (error.code === 'bad_input') console.error(`solana scan FAILED (bad_input): ${error.message}`);
    else if (error.code === 'rpc_error') console.error(`solana scan FAILED (rpc_error): ${error.message}`);
    else console.error(`solana scan FAILED: ${firstLine(error)}`);
  } else {
    console.error(`solana scan FAILED: ${firstLine(error)}`);
  }
  process.exitCode = 1;
});
