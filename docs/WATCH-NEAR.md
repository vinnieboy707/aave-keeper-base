# Near-Line Watch

Read-only crossing watch for the near-line Aave V3 Ethereum account set. It holds no key, signs nothing and sends nothing. It does not change `data/liquidation-scout/watchlist.json` or Supabase.

## Input

`data/liquidation-scout/watch-near.json` is built from the committed [targets-below-1 audit](audit/targets-below-1-2026-12-20.md): every Table 2 partly liquidated survivor (`164` accounts) and every Table 3 never-liquidated account at or below HF 1.05 not on the watchlist (`2,429` accounts). Each account carries its address, full-precision health factor, exact debt USD, source block and source read time. Total: `2,593` unique accounts.

## Run

```bash
npm run watch:near
```

The script reads every account's health and debt with Multicall3 at one pinned head block in batches of `400` calls, with at most `2` requests in flight. A host limit answer triggers a backoff and a named switch to the next host. It writes `state/watch-near/last.json` on a clean pass and exits non-zero if any read fails.

It prints every account now strictly below `1.00` with debt of at least `$10,000`, with address, full-precision health, debt and nominal `5%` bonus. A failed read is printed as `FAILED` with its host and error; it is never shown as a zero and no clean output is written.

## Source and time

The current watch state is in `state/watch-near/last.json` (gitignored), with the pinned block, block hash, UTC read time and `America/Los_Angeles` read time. The input file keeps the source block `26674736` and source read time `2026-12-20 16:07:17 PST` from the full-history discovery JSON in commit `c3f8894`.

## Tests

`tests/watch-near.test.ts` keeps the committed account set, duplicate refusal, exact alert threshold and failed-read handling pinned.
