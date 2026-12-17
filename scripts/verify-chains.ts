/**
 * Proves every address in every chain entry by reading the contract that should
 * be there. Reads only: no key, no signature, no transaction.
 *
 *   npm run verify:chains                 every chain
 *   npm run verify:chains -- ethereum     one chain, by name
 *
 * A wrong address throws instead of passing: a pool that does not list USDC, a
 * router wired to another WETH, or an oracle whose provider names another pool
 * are all refusals, not warnings.
 */
import { createPublicClient, http } from 'viem';
import { chainEntries, verifyChainEntry, type ChainEntry } from '../src/chains.js';

function wanted(): ChainEntry[] {
  const name = process.argv[2];
  const all = chainEntries();
  if (name === undefined) return [...all];
  const found = all.filter((entry) => entry.name === name || String(entry.chainId) === name);
  if (found.length === 0) {
    throw new Error(`no chain entry named ${name}: known chains: ${all.map((entry) => entry.name).join(', ')}`);
  }
  return found;
}

async function main(): Promise<void> {
  let failed = 0;
  for (const entry of wanted()) {
    // The entry lists its fallbacks in order; the first that answers is used, so
    // one dead public endpoint does not read as a wrong address.
    const urls = entry.rpcUrl.split(',').map((url) => url.trim()).filter((url) => url !== '');
    let lastError: unknown;
    let proven = false;
    for (const url of urls) {
      const client = createPublicClient({ chain: entry.viemChain, transport: http(url, { retryCount: 1, timeout: 20_000 }) });
      try {
        const checks = await verifyChainEntry(client, entry);
        console.log(`VERIFIED ${entry.name} (chain ${entry.chainId}) via ${url}`);
        for (const check of checks) console.log(`  ${check.name.padEnd(13)} ${check.address}  ${check.read}`);
        proven = true;
        break;
      } catch (err) {
        // strict: the error is kept in lastError and printed if every endpoint fails
        lastError = err;
      }
    }
    if (!proven) {
      failed += 1;
      console.error(`FAILED   ${entry.name}: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
    }
  }
  if (failed > 0) {
    console.error(`\n${failed} chain entry(ies) failed. A failed read is FAILED, never "unverified but fine".`);
    process.exitCode = 1;
    return;
  }
  console.log('\nevery chain entry proven by a read on chain');
}

main().catch((err: unknown) => {
  console.error('verify:chains failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
