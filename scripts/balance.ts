// PURPOSE: Operator script that runs balance for aave-keeper-base.
/**
 * Balance check without Etherscan.
 *
 *   npm run balance                       keeper (from PRIVATE_KEY) or the known wallet
 *   npm run balance -- 0xAddr1,0xAddr2    any number of addresses
 *
 * Etherscan's `account/balance`, `balancemulti` and `balancehistory` all answer
 * "Free API access is not supported for this chain" on Base; `eth_getBalance`
 * over RPC answers the same question with no key and no per-call plan limit,
 * which is also what the keeper itself uses.
 *
 * Two rules this command must never break, both from INC-001:
 *   - an address it cannot parse is an input error, not an empty wallet, and the
 *     run fails instead of printing a balance-shaped `0 ETH`;
 *   - a wallet holding tokens but no native ETH says "tokens only (cannot pay
 *     gas)", because tokens cannot send a transaction.
 * Both are pinned by `tests/balance-report.test.ts` and `npm run test:balance`.
 *
 * Third rule, added after a real misreport: a Base zero is always followed by the
 * native balance on the other chains that could be holding the money. "0 ETH"
 * on Base is true and useless on its own.
 */
import { createPublicClient, http } from 'viem';
import { privateKeyToAccount } from 'viem/accounts';
import { base } from 'viem/chains';
import { describeBalance, formatSummaryLine, formatTokenLine, parseTargets } from '../src/balance-report.js';
import { loadConfig } from '../src/config.js';
import { readReserveHoldings } from '../src/holdings.js';
import { attachKeeperSigner } from '../src/signer.js';
import { crossChainNote, formatChainBalances, readNativeBalances } from '../src/multichain.js';

async function main(): Promise<void> {
  const cfg = loadConfig();
  // A keystore is the keeper's key too: without this, `balance` would report a
  // keystore-only setup as "no signer" and hide the address that needs funding.
  attachKeeperSigner(cfg);

  const fromArgs = process.argv
    .slice(2)
    .filter((value) => !value.startsWith('--'))
    .join(',')
    .split(',')
    .map((value) => value.trim())
    .filter((value) => value !== '');

  const targets =
    fromArgs.length > 0
      ? fromArgs
      : [cfg.privateKey === undefined ? '' : privateKeyToAccount(cfg.privateKey).address].filter(Boolean);
  if (targets.length === 0) {
    throw new Error('no address: pass one or more addresses, or set PRIVATE_KEY (or OPERATER_OF_KEEPER_PRIVATE_KEY) so the keeper address can be derived');
  }

  // Validate before any network call: a malformed address must fail fast and
  // must not produce a balance line at all. The old version printed "not an
  // address", exited 0, and read nothing — the same output shape as a real 0.
  const { valid, invalid } = parseTargets(targets);
  if (invalid.length > 0) {
    console.error('invalid address(es); nothing was read for them:');
    for (const line of invalid) console.error(`  ${line}`);
    process.exitCode = 1;
  }
  if (valid.length === 0) {
    console.error('no readable address: nothing to report, not "empty"');
    return;
  }

  const client = createPublicClient({ chain: base, transport: http(cfg.rpcUrls[0], { retryCount: 2, timeout: 30_000 }) });

  const chainId = await client.getChainId();
  if (chainId !== 8453) throw new Error(`refusing to read: RPC is chain ${chainId}, expected 8453`);

  const head = await client.getBlockNumber();
  console.log(`base head ${head}`);

  for (const [index, address] of valid.entries()) {
    const [balance, nonce] = await Promise.all([
      client.getBalance({ address }),
      client.getTransactionCount({ address }),
    ]);

    // Native ETH alone reads as "empty" to anyone holding tokens, which is
    // exactly the confusion this command exists to avoid. The reserves are read
    // first so the summary line can say "tokens only" instead of "empty".
    // Same reader as `npm run preflight`, so the two cannot disagree.
    const { reserveCount, tokens } = await readReserveHoldings(client, cfg.poolAddress, address);
    if (index === 0) console.log(`pool reserves ${reserveCount}`);

    const status = describeBalance({ balanceWei: balance, nonce, tokenCount: tokens.length });
    console.log(formatSummaryLine({ address, balanceWei: balance, nonce, status }));
    for (const token of tokens) console.log(formatTokenLine(token));

    // A Base-only answer hides money on other chains. Report every chain the
    // operator might have funded, then state plainly whether any of it is
    // spendable here. The scan is skipped only when Base already covers it.
    const chains = await readNativeBalances(address);
    console.log(`\n  native across chains (${address}):`);
    for (const line of formatChainBalances(chains)) console.log(line);
    const note = crossChainNote(chains);
    if (note !== undefined) console.log(`\n  ! ${note}`);
    console.log('');
  }
}

main().catch((err: unknown) => {
  console.error('balance check failed:', err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
