import { loadConfig } from './config.js';
import { createClient, createWallet } from './chain.js';
import { fundingMode } from './execute.js';
import { runKeeper } from './keeper.js';
import { log, setDebug } from './logger.js';

const USAGE = `Aave V3 liquidation keeper — Base mainnet

Usage:
  npm run once            one pass, then exit (dry run by default)
  npm run dev             keep polling
  npm run dev -- --live   sign and send real liquidations

Funding:
  With FLASH_LIQUIDATOR set, each liquidation borrows its debt asset from
  Balancer inside the same transaction and repays it from the seized collateral.
  Without it, the wallet must already hold the debt asset (direct mode).

Flags:
  --once       run a single pass and exit
  --live       override DRY_RUN=false (requires PRIVATE_KEY)
  --verbose    log every scanned borrower
  --help       show this text

Configuration lives in .env (see .env.example).`;

async function main(): Promise<void> {
  const argv = new Set(process.argv.slice(2));

  if (argv.has('--help') || argv.has('-h')) {
    console.log(USAGE);
    return;
  }

  const cfg = loadConfig();
  if (argv.has('--live')) cfg.dryRun = false;
  setDebug(cfg.debug || argv.has('--verbose'));

  if (!cfg.dryRun && cfg.privateKey === undefined) {
    throw new Error('live mode needs PRIVATE_KEY — set it in .env, or run without --live');
  }

  const client = createClient(cfg);

  // Fail loudly rather than trade on the wrong chain: one typo in RPC_URL must
  // never turn into a signed transaction on a testnet or a fork.
  const chainId = await client.getChainId();
  if (chainId !== 8453) {
    throw new Error(`refusing to run: RPC is chain ${chainId}, expected 8453 (Base mainnet)`);
  }

  const wallet = cfg.dryRun ? (cfg.privateKey === undefined ? undefined : createWallet(cfg)) : createWallet(cfg);

  if (!cfg.dryRun && wallet !== undefined) {
    log.warn(
      `live signer is ${wallet.account.address}, loaded from PRIVATE_KEY in the environment — ` +
        'a development-grade key holder. Before this handles meaningful capital, move signing to a KMS/HSM or hardware wallet.',
    );
    if (fundingMode(cfg) === 'direct') {
      log.warn(
        'direct funding: the wallet must already hold each debt asset. Fund it, or set FLASH_LIQUIDATOR to trade without capital.',
      );
    }
  }

  const controller = new AbortController();
  const stop = (signal: string) => {
    if (controller.signal.aborted) process.exit(1);
    log.warn(`${signal} received — finishing this pass, then stopping`);
    controller.abort();
  };
  process.on('SIGINT', () => stop('SIGINT'));
  process.on('SIGTERM', () => stop('SIGTERM'));

  await runKeeper(cfg, client, wallet, { once: argv.has('--once'), signal: controller.signal });
}

main().catch((err: unknown) => {
  log.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
