/**
 * Reconciles the books against Base.
 *
 *   npm run reconcile
 *
 * Reads what the keeper address actually holds — native ETH plus every non-zero
 * pool reserve — and compares it with what `state/ledger.jsonl` says it holds.
 * A difference beyond the stated tolerance exits non-zero: the command exists to
 * catch a divergence, so passing quietly is the one thing it must not do.
 *
 * Tolerance: 0.1% of the on-chain balance, with a floor of one millionth of a
 * unit (1 base unit for a 6-decimal token, 10^12 wei for ETH). Both halves are
 * in `src/reconcile.ts` and pinned by `tests/reconcile.test.ts`.
 *
 * A token whose `symbol()` cannot be read is reported under its address label and
 * will not match a posting; that is a real difference, not a formatting nuisance.
 */
import { createPublicClient, formatEther, formatUnits, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';
import { loadConfig } from '../src/config.js';
import { readReserveHoldings } from '../src/holdings.js';
import { CUSTODY_ACCOUNT, LEDGER_PATH, ledgerBalances } from '../src/ledger.js';
import { compareBooks, DEFAULT_TOLERANCE, type BalanceLine } from '../src/reconcile.js';
import { attachKeeperSigner } from '../src/signer.js';

async function main(): Promise<void> {
  const cfg = loadConfig();
  attachKeeperSigner(cfg);
  if (cfg.privateKey === undefined) {
    throw new Error('no keeper key: set PRIVATE_KEY or KEYSTORE_FILE so the address to reconcile is known');
  }
  const address = privateKeyToAccount(cfg.privateKey).address;

  const client = createPublicClient({ chain: base, transport: http(cfg.rpcUrls[0], { retryCount: 2, timeout: 30_000 }) });
  const chainId = await client.getChainId();
  if (chainId !== 8453) throw new Error(`refusing to read: RPC is chain ${chainId}, expected 8453`);

  const [head, ethBalance, holdings] = await Promise.all([
    client.getBlockNumber(),
    client.getBalance({ address }),
    readReserveHoldings(client, cfg.poolAddress, address),
  ]);

  const decimals = new Map<string, number>([['ETH', 18]]);
  const chain: BalanceLine[] = [{ currency: 'ETH', amount: ethBalance, decimals: 18 }];
  for (const token of holdings.tokens) {
    decimals.set(token.symbol, token.decimals);
    chain.push({ currency: token.symbol, amount: token.amount, decimals: token.decimals });
  }

  const books: BalanceLine[] = [];
  for (const [key, amount] of ledgerBalances()) {
    const [account, currency] = key.split('|');
    if (account === undefined || currency === undefined) continue;
    if (account !== CUSTODY_ACCOUNT && !account.startsWith(`${CUSTODY_ACCOUNT}:`)) continue;
    books.push({ currency, amount, decimals: decimals.get(currency) ?? 18 });
  }

  console.log(`reconciling ${LEDGER_PATH} against ${address} at block ${head}`);
  console.log(`tolerance: ${DEFAULT_TOLERANCE.bps} bps of the chain balance, floor one millionth of a unit`);

  const result = compareBooks(books, chain, DEFAULT_TOLERANCE);

  const rows = [...new Set([...books.map((line) => line.currency), ...chain.map((line) => line.currency)])].sort();
  const show = (currency: string): string => {
    const figure = currency === 'ETH' ? formatEther : (value: bigint): string => formatUnits(value, decimals.get(currency) ?? 18);
    const fromChain = chain.find((line) => line.currency === currency)?.amount ?? 0n;
    const fromBooks = books.find((line) => line.currency === currency)?.amount ?? 0n;
    return `  ${currency.padEnd(8)} chain ${figure(fromChain).padStart(20)}   books ${figure(fromBooks).padStart(20)}`;
  };
  for (const currency of rows) console.log(show(currency));

  if (result.ok) {
    console.log(`reconciled: ${result.checked} currenc${result.checked === 1 ? 'y' : 'ies'} agree within tolerance`);
    return;
  }

  console.error(`\n${result.discrepancies.length} discrepancy(ies) beyond tolerance:`);
  for (const discrepancy of result.discrepancies) {
    console.error(`- ${discrepancy.currency} (${discrepancy.kind}): ${discrepancy.reason}`);
  }
  console.error(
    '\nThe books and the chain disagree. Do not edit the ledger to close the gap: ' +
      'find the movement that was not recorded (or the record that never happened) and add the entry it is missing, ' +
      'then record the incident in docs/INCIDENTS.md.',
  );
  process.exitCode = 1;
}

main().catch((err: unknown) => {
  console.error('reconcile failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
