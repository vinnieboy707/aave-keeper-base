// PURPOSE: Operator script that runs ledger open for aave-keeper-base.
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
import { createPublicClient, formatEther, formatUnits, http, zeroAddress, type Address } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { flashLiquidatorAbi } from '../src/abi.js';
import { chainEntry } from '../src/chains.js';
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
import { custodyAddresses } from '../src/reconcile.js';
import { attachKeeperSigner } from '../src/signer.js';

async function main(): Promise<void> {
  const cfg = loadConfig();
  attachKeeperSigner(cfg);
  if (cfg.privateKey === undefined) {
    throw new Error('no keeper key: set PRIVATE_KEY or KEYSTORE_FILE so the address to open the books for is known');
  }
  const signer = privateKeyToAccount(cfg.privateKey).address;
  const chain = chainEntry(cfg.chainId);
  const recorded = chain.flashLiquidator;
  const contract = cfg.flashLiquidator ?? recorded;
  if (recorded === zeroAddress) {
    throw new Error(
      `refusing to open the books on ${chain.name} (chain ${chain.chainId}): src/chains.ts records no FlashLiquidator for this chain. ` +
        `Set FLASH_LIQUIDATOR only after a deployment is recorded for ${chain.name} in src/chains.ts.`,
    );
  }
  if (contract.toLowerCase() !== recorded.toLowerCase()) {
    throw new Error(
      `refusing to open the books on ${chain.name} (chain ${chain.chainId}): FLASH_LIQUIDATOR is ${contract}, ` +
        `but the FlashLiquidator recorded for ${chain.name} in src/chains.ts is ${recorded}. ` +
        `Set FLASH_LIQUIDATOR=${recorded} on ${chain.name}, or remove FLASH_LIQUIDATOR and run with CHAIN_ID=${chain.chainId}.`,
    );
  }

  const already = ledgerEntries().filter((entry) => entry.kind === 'opening');
  if (already.length > 0) {
    throw new Error(
      `the books are already open (${already.length} opening entr${already.length === 1 ? 'y' : 'ies'}); ` +
        'an opening balance restates history, so this command will not write a second one. Use `npm run reconcile`.',
    );
  }

  const client = createPublicClient({ chain: chain.viemChain, transport: http(cfg.rpcUrls[0], { retryCount: 2, timeout: 30_000 }) });
  const chainId = await client.getChainId();
  if (chainId !== cfg.chainId) {
    throw new Error(`refusing to read: RPC is chain ${chainId}, expected ${cfg.chainId} (${chain.name})`);
  }

  // The books cover two wallets: profit is paid by the contract to its owner,
  // gas is spent by the signer. Open both, or the first profit is an immediate
  // reconcile discrepancy. See `custodyAddresses()`.
  const owner = (await client.readContract({
    address: contract,
    abi: flashLiquidatorAbi,
    functionName: 'owner',
  })) as Address;
  const addresses = custodyAddresses({ owner, signer });
  if (addresses === undefined) throw new Error('no signer address to open the books for');

  const [head, ethBalance, profitHoldings] = await Promise.all([
    client.getBlockNumber(),
    client.getBalance({ address: addresses.gasAt }),
    readReserveHoldings(client, cfg.poolAddress, addresses.profitAt),
  ]);
  const holdings = { ...profitHoldings };
  if (!addresses.same) {
    const gasHoldings = await readReserveHoldings(client, cfg.poolAddress, addresses.gasAt);
    holdings.tokens = [...profitHoldings.tokens];
    for (const token of gasHoldings.tokens) {
      const existing = holdings.tokens.find((line) => line.symbol === token.symbol);
      if (existing === undefined) holdings.tokens.push(token);
      else existing.amount += token.amount;
    }
  }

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
      `nothing to open: ${addresses.gasAt} holds no ETH and ${addresses.profitAt} holds no pool reserves at block ${head}. ` +
        'An opening entry of zero would be a single-entry book pretending to be a balance.',
    );
  }

  const entry = appendLedger({
    kind: 'opening',
    id: `opening:${head.toString()}`,
    action: 'opening',
    postings,
    ref: { address: addresses.profitAt, gasAddress: addresses.gasAt, block: Number(head), pool: cfg.poolAddress },
  });

  console.log(`opened the books at block ${head}`);
  console.log(`  profit wallet (contract owner): ${addresses.profitAt}`);
  console.log(`  gas wallet (keeper signer):      ${addresses.gasAt}`);
  console.log(`  ETH  ${formatEther(ethBalance)}`);
  for (const token of holdings.tokens) console.log(`  ${token.symbol}  ${formatUnits(token.amount, token.decimals)}`);
  console.log(`  entry ${entry.seq}: ${postings.length} postings, every currency balanced against ${EQUITY_ACCOUNT}`);
  console.log('  prove it against the chain with `npm run reconcile`');
}

main().catch((err: unknown) => {
  console.error('opening the books failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
