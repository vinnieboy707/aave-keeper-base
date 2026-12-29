# Daily profit scan

- Report date: 2026-12-29 (Pacific)
- Generated: 2026-12-29 03:04 AM PST (2026-12-29T11:04:22Z)
- Result: PASS (all required reads succeeded; one confirmation RPC road FAILED and two other roads agreed)

## Checks

| Check | Result | Detail | Source | Read time (PST) |
| --- | --- | --- | --- | --- |
| `npm run profit:report` | PASS, exit 0 | source `state/profit-track.jsonl` (no ledger file yet); attempts 0, wins 0, losses 0, net USD 0.000000; break-even: no attempts recorded yet | `scripts/profit-report.ts` | 2026-12-29 03:02:42 PST |
| `npm run profit:report -- --json` | PASS, exit 0 | same summary: attempts 0, wins 0, losses 0, netUsd 0, breakEvenUsd 0, breakEven false | `scripts/profit-report.ts` | 2026-12-29 03:02:43 PST |
| `npm run check:profit-track` | PASS, exit 0 | 0 attempt row(s), 0 profit row(s), 0 incomplete, every failed attempt has an audit line | `scripts/profit-track-check.ts` | 2026-12-29 03:02:43 PST |
| `public.fee_ledger` row count and row state | PASS | 0 rows; no row state exists to list. Confirmed twice: HTTP 200 `select=*` -> `[]` at 03:04:34 PST, and HTTP 200 `select=id&limit=1` with `Prefer: count=exact` -> `content-range: */0`, `[]` at 03:03 PST | Supabase project `cgahfflzotplqsanetbb`, REST API, read-only GET, key name `SUPABASE_SERVICE_PRIVATE` (no key value printed) | 2026-12-29 03:03-03:04 PST (2026-12-29T11:04:34Z) |
| `public.chain_trade_intents` row count, route, amount_usd, state | PASS | 1 row: route `cbBTC>cbZEC`, amount_usd `45.00`, state `proposed` (chain `base`, proposal_id `5`, trade_hash `f6c91cfecdbd6182b095d2b41043dde595c0895f649f3c13140ae6ae9bbc0a0f`, written_at `2026-12-12T11:41:23.853094+00:00`). Confirmed twice with the same values at 03:03 PST and 03:04:34 PST | Supabase project `cgahfflzotplqsanetbb`, REST API, read-only GET | 2026-12-29 03:03-03:04 PST (2026-12-29T11:04:34Z) |
| Mainnet owner/operator native and USDC balances | PASS | chain 1, primary block 26735550 via `ethereum-rpc.publicnode.com`; confirmed by `eth.drpc.org` (block 26735553) and `mainnet.gateway.tenderly.co` (block 26735553) with the same values. One confirmation road `rpc.flashbots.net` FAILED: "The method eth_call does not exist / is not available" | chain reads `eth_getBalance` and USDC `balanceOf`, tokens from `src/chains.ts` | 2026-12-29 03:03:17 PST primary; 03:03:50-03:03:51 PST confirmations; failed road 03:03:18 PST |
| Base owner/operator native and USDC balances | PASS | chain 8453, primary block 76759116 via `base-rpc.publicnode.com`; confirmed by `base.drpc.org` at block 76759118 with the same values | chain reads `eth_getBalance` and USDC `balanceOf`, tokens from `src/chains.ts` | 2026-12-29 03:03:18 PST primary; 03:03:19 PST confirmation |
| Arbitrum owner/operator native and USDC balances | PASS | chain 42161, primary block 537725545 via `arb1.arbitrum.io`; confirmed by `arbitrum-one-rpc.publicnode.com` at block 537725547 with the same values | chain reads `eth_getBalance` and USDC `balanceOf`, tokens from `src/chains.ts` | 2026-12-29 03:03:19 PST primary and confirmation |

## Profit since consolidation

- Profit report source: `state/profit-track.jsonl` (file absent; no consolidation marker exists). `state/attempts.jsonl` is also absent. Read at 2026-12-29 03:02 AM PST with `npm run profit:report` (exit 0) and `npm run profit:report -- --json` (exit 0).
- Attempts: 0; wins: 0; losses: 0; net USD: 0.000000; break-even: `false`; break-even USD needed: 0 (no attempts recorded yet; this is not a break-even claim). Source: `npm run profit:report -- --json`, read 2026-12-29 03:02:43 PST.
- Profit-track check: exit 0; 0 attempt rows, 0 profit rows, 0 incomplete, 0 failed attempts needing an audit line. Source: `npm run check:profit-track`, read 2026-12-29 03:02:43 PST.
- Fees paid: 0.000000 USD in the local ledger because there are 0 fills and 0 fee rows. Supabase `public.fee_ledger` has 0 rows, confirmed twice. Source: local profit report at 03:02:43 PST and `public.fee_ledger` read at 03:03-03:04 PST.
- Token-swap cost: 0.000000 USD paid, because there are 0 fills and 0 swap fee rows. Break-even including the token-swap cost is not computable yet: there is no fill, no entry amount, no exit amount and no `swapFeeUsd` row. The first fill must record `swapFeeUsd` before break-even can include it. Source: `src/profit-track.ts` fields and local report, read 2026-12-29 03:02:43 PST.
- Local audit log: `logs/audit.jsonl` has 97 lines, all `refusal` (97); first timestamp 2026-12-25T20:00:28.052Z, last timestamp 2026-12-29T09:33:23.491Z; no `attempt`, `sent` or `executed` event. Source: `logs/audit.jsonl`, read 2026-12-29 03:04:22 PST.

## Supabase counts and state

Project: `cgahfflzotplqsanetbb` (URL `https://cgahfflzotplqsanetbb.supabase.co`). Read-only GET queries. No key value was read or printed.

| Table | Count | Rows and state | HTTP status | Read time (PST) |
| --- | --- | --- | --- | --- |
| `public.fee_ledger` | 0 | 0 rows; no row state exists | 200 (`content-range: */0`) | 2026-12-29 03:03 PST and 03:04:34 PST |
| `public.chain_trade_intents` | 1 | route `cbBTC>cbZEC`; amount_usd `45.00`; state `proposed`; chain `base`; proposal_id `5` | 200 (`content-range: 0-0/1`) | 2026-12-29 03:03 PST and 03:04:34 PST |

## Wallet balances

Wallets: owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`; operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`.

Mainnet (chain 1), primary block 26735550 via `ethereum-rpc.publicnode.com`, read 2026-12-29 03:03:17 PST; confirmed at block 26735553 via `eth.drpc.org` (03:03:50 PST) and `mainnet.gateway.tenderly.co` (03:03:51 PST), all three reads equal. USDC token `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` (decimals 6). `rpc.flashbots.net` FAILED for `eth_call` at 03:03:18 PST, so it was replaced by the two confirming hosts.

| Wallet | Native ETH | USDC |
| --- | --- | --- |
| owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | 0.000022705295921603 | 0 |
| operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | 0.004471263505090375 | 0 |

Mainnet contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` at block 26735553: code 7678 bytes, owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, paused false, minProfitBps 1. Read 2026-12-29 03:03:50-03:03:51 PST.

Base (chain 8453), primary block 76759116 via `base-rpc.publicnode.com`, read 2026-12-29 03:03:18 PST; confirmed at block 76759118 via `base.drpc.org` (03:03:19 PST), both reads equal. USDC token `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` (decimals 6).

| Wallet | Native ETH | USDC |
| --- | --- | --- |
| owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | 0.001361236485031348 | 0 |
| operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | 0.004947156663854734 | 0 |

Base contract `0xb157626af1AFC4438222895540Fad665D97C807d` at block 76759279: code 7678 bytes, owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, paused false, minProfitBps 10. Read 2026-12-29 03:03:50 PST.

Arbitrum (chain 42161), primary block 537725545 via `arb1.arbitrum.io`, read 2026-12-29 03:03:19 PST; confirmed at block 537725547 via `arbitrum-one-rpc.publicnode.com` (03:03:19 PST), both reads equal. USDC token `0xaf88d065e77c8cC2239327C5EDb3A432268e5831` (decimals 6). FlashLiquidator is the zero placeholder in `src/chains.ts`; no deployment recorded, no contract state read.

| Wallet | Native ETH | USDC |
| --- | --- | --- |
| owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | 0.00010445966329617 | 1.673847 |
| operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | 0.006591062895006516 | 1 |

## Money moved

No. This scan made read-only calls only. It signed nothing, sent nothing, swapped nothing and transferred nothing. Supabase `public.fee_ledger` has 0 rows. The one `public.chain_trade_intents` row is `proposed`, not `sent`, and has no fee row. The local audit log has 97 lines and all are `refusal`.

## Open positions

- No keeper positions or fills: 0 attempts, no `state/profit-track.jsonl`, no `state/attempts.jsonl`, no `state/ledger.jsonl`. Read 2026-12-29 03:02:58 PST.
- Supabase `public.chain_trade_intents` has 1 row: `cbBTC>cbZEC`, amount_usd `45.00`, state `proposed`, chain `base`, proposal_id `5`, written_at `2026-12-12T11:41:23.853094+00:00`. A proposed intent is not a trade and not an open position; only a `sent` intent with a fee row counts. Read 2026-12-29 03:04:34 PST.
- Arbitrum has no deployed FlashLiquidator (zero placeholder). The Arbitrum USDC balances above are wallet holdings, not a keeper position.
- Mainnet and Base wallet balances above are wallet holdings reported by chain reads; no local book exists to classify them as open positions.
- No token swap position is open: 0 fills and 0 swap fee rows. Read 2026-12-29 03:02:43 PST.

## Next money step

No money moves from this scan. The next money step needs Chenzo.

1. Fund the mainnet operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. It holds 0.004471263505090375 ETH at block 26735550 (read 2026-12-29 03:03:17 PST), which is below the 0.005 ETH `MIN_SIGNER_ETH` target by 0.000528736494909625 ETH, and below the 0.125 ETH worst-case send in `READINESS.md` R-MAIN-1 by 0.12052873649490963 ETH. Needs Chenzo money.
2. Approve and fund the live sender path and the held mainnet universal deploy. Needs Chenzo's deploy key and decision.
3. Base `minProfitBps` is 10 at block 76759279; the target is 1 bps. A Base owner call needs Chenzo's signature.
4. Decide whether to leave or close the old proposed Base intent `cbBTC>cbZEC` (proposal_id 5, amount_usd 45.00, state `proposed`). Needs Chenzo's decision.
5. Deploy a real FlashLiquidator on Arbitrum if that chain should trade. The chain entry still holds the zero placeholder. Needs Chenzo's key, money and decision.

## Remaining items

| Remaining item | What it needs |
| --- | --- |
| Fund mainnet operator by at least 0.000528736494909625 ETH to reach the 0.005 ETH floor, or 0.12052873649490963 ETH to reach the 0.125 ETH worst-case send | Chenzo money |
| Approve and fund the live sender path and the held mainnet universal deploy | Chenzo key and decision |
| Call Base `setMinProfitBps(1)` from the owner (current on-chain value 10) | Chenzo signature |
| Decide the state of the proposed Base intent `cbBTC>cbZEC` (proposal_id 5) | Chenzo decision |
| Deploy a real FlashLiquidator on Arbitrum (zero placeholder today) | Chenzo key, money and decision |
| Record a real fill with entry, exit and `swapFeeUsd` to compute break-even including token-swap cost | Live fact outside reach (no fill exists) |
| Confirm profit or loss since consolidation from real fills | Live fact outside reach (0 attempts and 0 fee rows) |

Read-only: nothing was signed, sent or moved.
