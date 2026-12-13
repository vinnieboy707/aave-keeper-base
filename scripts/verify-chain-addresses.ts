/**
 * Reads every address of every chain entry on chain and prints the read that
 * identified it.
 *
 *   npm run verify:chains              every chain (base, ethereum)
 *   npm run verify:chains -- ethereum  one chain
 *
 * Read-only: it signs nothing and sends nothing. Exits 1 on the first answer
 * that does not identify the contract, so a wrong address cannot pass silently.
 */
import { createPublicClient, http } from 'viem';
import { chainEntries, verifyChainEntry } from '../src/chains.js';

async function main(): Promise<void> {
  const wanted = process.argv.slice(2).filter((arg) => !arg.startsWith('-'));
  const entries =
    wanted.length === 0
      ? chainEntries()
      : wanted.map((name) => {
          const found = chainEntries().find((entry) => entry.name === name);
          if (found === undefined) {
            throw new Error(`unknown chain "${name}"; known chains: ${chainEntries().map((e) => e.name).join(', ')}`);
          }
          return found;
        });

  for (const entry of entries) {
    // First endpoint only: this is an identity check, not a failover test, and a
    // host that cannot answer must be named rather than hidden by a second one.
    const url = entry.rpcUrl.split(',')[0] ?? entry.rpcUrl;
    const client = createPublicClient({
      chain: entry.viemChain,
      transport: http(url, { retryCount: 1, timeout: 20_000 }),
    });

    console.log(`--- ${entry.name} (chain ${entry.chainId}) via ${url} ---`);
    const chainId = await client.getChainId();
    console.log(`  chainId()     -> ${chainId} (expected ${entry.chainId})`);
    const checks = await verifyChainEntry(client, entry);
    for (const check of checks) {
      console.log(`  ${check.name.padEnd(14)} ${check.address}  ${check.read}`);
    }
    console.log(`  VERIFIED ${entry.name}: every address answered as the contract it names\n`);
  }
}

main().catch((err: unknown) => {
  console.error('verify:chains FAILED:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
