/**
 * Opens the books: records what the keeper actually holds, with a counterparty.
 *
 *   npm run ledger:open
 *
 * A ledger that starts at zero against a wallet holding ETH can never reconcile.
 * The opening entry is the bridge, and it is still double entry: every balance is
 * a debit to `keeper:<currency>` and a credit to `equity:opening`, so the file
 * passes the same balance check as every later movement.
 *
 * It runs once. A second opening would restate history, which is the one thing an
 * append-only book must not do; corrections are new entries, not edits.
 */
import { createPublicClient, formatEther, formatUnits, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';
import {
  EQUITY_ACCOUNT,
  appendLedger,
  custodyAccount,
  doubleEntry,
  ledgerEntries,
  type Posting,
} from '../src/ledger.js';
import { loadConfig } from '../src/config.js';
import { readReserveHoldings } from '../src/holdings.js';
import { attachKeeperSigner } from '../src/signer.js';

async function main(): Promise<void> {
  const cfg = loadConfig();
  attachKeeperSigner(cfg);
  if (cfg.privateKey === undefined) {
    throw new Error('no keeper key: set PRIVATE_KEY or KEYSTORE_FILE so the address to open the books for is known');
  }
  const address = privateKeyToAccount(cfg.privateKey).address;

  const already = ledgerEntries().filter((entry) => entry.kind === 'opening');
  if (already.length > 0) {
    throw new Error(
      `the books are already open (${already.length} opening entr${already.length === 1 ? 'y' : 'ies'}); ` +
        'an opening balance restates history, so this command will not write a second one. Use `npm run reconcile`.',
    );
  }

  const client = createPublicClient({ chain: base, transport: http(cfg.rpcUrls[0], { retryCount: 2, timeout: 30_000 }) });
  const chainId = await client.getChainId();
  if (chainId !== 8453) throw new Error(`refusing to read: RPC is chain ${chainId}, expected 8453`);

  const [head, ethBalance, holdings] = await Promise.all([
    client.getBlockNumber(),
    client.getBalance({ address }),
    readReserveHoldings(client, cfg.poolAddress, address),
  ]);

  const postings: Posting[] = [];
  if (ethBalance > 0n) {
    postings.push(
      ...doubleEntry({ debit: custodyAccount('ETH'), credit: EQUITY_ACCOUNT, currency: 'ETH', amount: ethBalance }),
    );
  }
  for (const token of holdings.tokens) {
    postings.push(
      ...doubleEntry({
        debit: custodyAccount(token.symbol),
        credit: EQUITY_ACCOUNT,
        currency: token.symbol,
        amount: token.amount,
      }),
    );
  }

  if (postings.length === 0) {
    throw new Error(
      `nothing to open: ${address} holds no ETH and no pool reserves at block ${head}. ` +
        'An opening entry of zero would be a single-entry book pretending to be a balance.',
    );
  }

  const entry = appendLedger({
    kind: 'opening',
    id: `opening:${head.toString()}`,
    action: 'opening',
    postings,
    ref: { address, block: Number(head), pool: cfg.poolAddress },
  });

  console.log(`opened the books at block ${head} for ${address}`);
  console.log(`  ETH  ${formatEther(ethBalance)}`);
  for (const token of holdings.tokens) console.log(`  ${token.symbol}  ${formatUnits(token.amount, token.decimals)}`);
  console.log(`  entry ${entry.seq}: ${postings.length} postings, every currency balanced against ${EQUITY_ACCOUNT}`);
  console.log('  prove it against the chain with `npm run reconcile`');
}

main().catch((err: unknown) => {
  console.error('opening the books failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
