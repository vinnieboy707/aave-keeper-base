/**
 * Reconciles the books against Base.
 *
 *   npm run reconcile
 *
 * The books hold two kinds of custody, and they are not in the same wallet:
 *
 *   - **profit** is paid by `FlashLiquidator` to its immutable `owner`;
 *   - **gas** is spent from the keeper's signing address.
 *
 * With `policy.requireOperatorSeparation` on, those are different addresses, so
 * reconciling only the signer reports every earned profit as missing from the
 * chain, and reconciling only the owner loses the gas wallet. The split is
 * `custodyAddresses()` in `src/reconcile.ts`; this command reads ETH at the gas
 * wallet and pool reserves at the profit wallet, and says which is which.
 *
 * Use a dedicated owner address, because a token that arrives in that wallet for
 * another reason is, by this definition, an unrecorded keeper movement.
 *
 * Tolerance: 0.1% of the on-chain balance, with a floor of one millionth of a
 * unit (1 base unit for a 6-decimal token, 10^12 wei for ETH). Both halves are
 * in `src/reconcile.ts` and pinned by `tests/reconcile.test.ts`.
 */
import { createPublicClient, formatEther, formatUnits, http, type Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';
import { flashLiquidatorAbi } from '../src/abi.js';
import { loadConfig } from '../src/config.js';
import { readReserveHoldings } from '../src/holdings.js';
import { CUSTODY_ACCOUNT, LEDGER_PATH, ledgerBalances } from '../src/ledger.js';
import { compareBooks, custodyAddresses, DEFAULT_TOLERANCE, httpRpcUrl, type BalanceLine } from '../src/reconcile.js';
import { attachKeeperSigner } from '../src/signer.js';

async function main(): Promise<void> {
  const cfg = loadConfig();
  attachKeeperSigner(cfg);
  if (cfg.privateKey === undefined) {
    throw new Error('no keeper key: set PRIVATE_KEY (or OPERATER_OF_KEEPER_PRIVATE_KEY) or KEYSTORE_FILE so the gas wallet is known');
  }
  const signer = privateKeyToAccount(cfg.privateKey).address;

  const rpcName = cfg.rpcSource === undefined || cfg.rpcSource === 'default' ? 'BASE_RPC_URL' : cfg.rpcSource;
  const rpcUrl = httpRpcUrl(cfg.rpcUrls[0], rpcName);
  const client = createPublicClient({ chain: base, transport: http(rpcUrl, { retryCount: 2, timeout: 30_000 }) });
  const chainId = await client.getChainId();
  if (chainId !== 8453) throw new Error(`refusing to read: RPC is chain ${chainId}, expected 8453`);

  // The payee is read from the contract, not configured a second time: a value
  // that can disagree with the chain is a value that will.
  const owner =
    cfg.flashLiquidator === undefined
      ? undefined
      : ((await client.readContract({
          address: cfg.flashLiquidator,
          abi: flashLiquidatorAbi,
          functionName: 'owner',
        })) as Address);

  const addresses = custodyAddresses({ owner, signer });
  if (addresses === undefined) throw new Error('no signer address to reconcile');

  const [head, ethBalance, profitHoldings] = await Promise.all([
    client.getBlockNumber(),
    client.getBalance({ address: addresses.gasAt }),
    readReserveHoldings(client, cfg.poolAddress, addresses.profitAt),
  ]);

  // A single-key setup reads its own tokens once; two addresses are summed per
  // currency, because both wallets are the keeper's custody as far as the books
  // are concerned.
  const tokens = [...profitHoldings.tokens];
  if (!addresses.same) {
    const gasHoldings = await readReserveHoldings(client, cfg.poolAddress, addresses.gasAt);
    for (const token of gasHoldings.tokens) {
      const existing = tokens.find((line) => line.symbol === token.symbol);
      if (existing === undefined) tokens.push(token);
      else existing.amount += token.amount;
    }
  }

  const decimals = new Map<string, number>([['ETH', 18]]);
  const chain: BalanceLine[] = [{ currency: 'ETH', amount: ethBalance, decimals: 18 }];
  for (const token of tokens) {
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

  console.log(`reconciling ${LEDGER_PATH} against Base at block ${head}`);
  console.log(`  profit wallet (contract owner): ${addresses.profitAt}${addresses.same ? ' (same as the gas wallet)' : ''}`);
  console.log(`  gas wallet (keeper signer):      ${addresses.gasAt}`);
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
