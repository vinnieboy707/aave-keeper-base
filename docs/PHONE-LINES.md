# Phone lines for live start and UniversalExecutor

Read date: 2026-12-21 PT. No key is printed. Commands are refused when a secret name is missing.

## One line: stop old keeper and start LIVE

```bash
cd "$HOME/aave-keeper-base" && LIVE=1 RPC_URL=https://ethereum-rpc.publicnode.com npm run live:start
```

`npm run live:start` stops the old keeper from `state/keeper.pid`, runs
`deploy/termux/finish-mainnet.sh` in LIVE mode on Ethereum mainnet RPC and then
runs `npm run keeper:alive`. Dry run: `npm run live:start -- --dry-run`.

## One line per chain: deploy, verify and owner setup

```bash
cd "$HOME/aave-keeper-base" && CHAIN_ID=1 npm run deploy:universal -- --confirm && CHAIN_ID=1 npm run verify:universal -- --address "$UNIVERSAL_EXECUTOR_ADDRESS" && CHAIN_ID=1 npm run owner:universal
```

Use the same line with `CHAIN_ID=8453` for Base and `CHAIN_ID=42161` for Arbitrum One.
`npm run owner:universal` runs `scripts/universal-owner-setup.mjs` and needs the
owner variables named below. Add `-- --confirm` to send the owner calls.

- `setLender(provider, lender, feeBps)`
- `setAllowedCall(target, selector, true)`
- `setMaxLoan(asset, cap)`
- `setPathAllowed`: NOT on UniversalExecutor. `setAllowedCall` gates the target
  and selector; the old path allowlist belongs to FlashLiquidator (`npm run allow:paths`).
- Ownership to cold wallet: UniversalExecutor has an immutable `owner` set in
  the constructor. Deploy with the cold wallet as owner; `transferOwnership` is
  NOT built. Do not send an ownership call that does not exist.

## Dry-run refusal proof

With no key or missing owner variables, these commands print `REFUSED` and exit
1. The tests in `tests/phone-lines.test.ts` prove the refusal and the old-keeper
stop.
