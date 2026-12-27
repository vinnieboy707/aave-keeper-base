# Daily profit scan

- Report date: 2026-12-27 (Pacific)
- Generated: 2026-12-27 03:05 AM PST (2026-12-27T11:05:23Z)
- Result: FAIL (Supabase reads FAILED; primary Base RPC FAILED; fallback balances read OK)

Attempts: 0; wins: 0; losses: 0; net USD: 0.000000; break-even: no attempts recorded yet (not reached).

## Checks

| Check | Result | Detail | Source | Read time (PST) |
| --- | --- | --- | --- | --- |
| `npm run profit:report -- --json` | PASS | exit 0; source `state/profit-track.jsonl` (no ledger file yet); attempts 0, wins 0, losses 0, net USD 0, break-even false | `scripts/profit-report.ts` | 2026-12-27 03:01 AM PST (03:01 AM PST printed by the report) |
| `npm run check:profit-track` | PASS | exit 0; 0 attempt row(s), 0 profit row(s), 0 incomplete, every failed attempt has an audit line (0 failed attempts) | `scripts/profit-track-check.ts` | 2026-12-27 03:01 AM PST |
| `public.fee_ledger` count and state | FAILED | HTTP 401 "No API key found in request"; count FAILED (not 0), state FAILED | Supabase project `cgahfflzotplqsanetbb`, unauthenticated HEAD; no `SUPABASE_URL` or Supabase key in environment, `.env` (absent) or `~/.config/aave-keeper/secrets.env` (absent) | 2026-12-27 03:03 AM PST (2026-12-27T11:03:56Z) |
| `public.chain_trade_intents` count and state | FAILED | HTTP 401 "No API key found in request"; count FAILED (not 0), state FAILED | Supabase project `cgahfflzotplqsanetbb`, unauthenticated HEAD; same missing env names | 2026-12-27 03:03 AM PST (2026-12-27T11:03:56Z) |
| Mainnet wallet balances | PASS | chain 1, block 26721243, host `ethereum-rpc.publicnode.com` | `ETHEREUM_RPC_URL` unset; publicnode default from `scripts/daily-ops.ts` | 2026-12-27 03:03 AM PST (2026-12-27T11:03:25Z) |
| Base wallet balances | PASS | chain 8453, block 75895303, host `base-rpc.publicnode.com`; primary `BASE_RPC_URL` host `lb.drpc.live` FAILED "HTTP request failed." at 03:03 AM PST (11:03:25Z); fallback used | `BASE_RPC_URL` read FAILED; publicnode fallback read PASS | 2026-12-27 03:03 AM PST (2026-12-27T11:03:56Z) |
| Arbitrum wallet balances | PASS | chain 42161, block 537127645, host `arb1.arbitrum.io`; FlashLiquidator is the zero placeholder, no deployment recorded | `ARBITRUM_RPC_URL` unset; arbitrum default from `scripts/daily-ops.ts` | 2026-12-27 03:03 AM PST (2026-12-27T11:03:25Z) |

## Profit since consolidation

- Profit report source: `state/profit-track.jsonl` (file absent; no consolidation marker exists). `state/attempts.jsonl` is also absent. Read at 2026-12-27 03:01 AM PST with `npm run profit:report -- --json`.
- Attempts: 0; wins: 0; losses: 0; net USD: 0.000000; break-even: `false`; break-even USD needed: 0 (no attempts recorded yet, not a break-even claim). Source: `npm run profit:report -- --json`, read 2026-12-27 03:01 AM PST.
- Profit-track check: exit 0; 0 attempt rows, 0 profit rows, 0 incomplete, 0 failed attempts needing an audit line. Source: `npm run check:profit-track`, read 2026-12-27 03:01 AM PST.
- Fees paid: 0.000000 USD in the local ledger because there are 0 fills and 0 fee rows. The Supabase `public.fee_ledger` count is FAILED, so external fee rows are not verified. Source: local profit report and `public.fee_ledger` read, 2026-12-27 03:01-03:03 AM PST.
- Break-even including token swap cost: not computable yet. There are 0 fills, so 0 swap fee rows exist; no token swap cost has been paid or recorded. The first fill must record `swapFeeUsd` before break-even can include it. Source: `src/profit-track.ts` rule and local report, 2026-12-27 03:01 AM PST.
- Local audit log: `logs/audit.jsonl` has 19 lines, all `refusal` (19), first timestamp 2026-12-25T20:00:28.052Z, last timestamp 2026-12-27T05:40:29.228Z; no attempt or execution event. Source: `logs/audit.jsonl`, read 2026-12-27 03:03 AM PST.

## Supabase counts and state

Project: `cgahfflzotplqsanetbb` (URL `https://cgahfflzotplqsanetbb.supabase.co`, from `cloud-brain/wrangler.toml`). No key value was read or printed.

| Table | Count | State | HTTP status | Read time (PST) |
| --- | --- | --- | --- | --- |
| `public.fee_ledger` | FAILED | FAILED | 401 "No API key found in request" | 2026-12-27 03:03 AM PST (2026-12-27T11:03:56Z) |
| `public.chain_trade_intents` | FAILED | FAILED | 401 "No API key found in request" | 2026-12-27 03:03 AM PST (2026-12-27T11:03:56Z) |

Why: `SUPABASE_URL` and a Supabase key (`SUPABASE_SECRET_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SUPABASE_SERVICE_KEY` or `SUPABASE_KEY`) are not set in this workspace; `.env` and `~/.config/aave-keeper/secrets.env` are absent. Source: presence check of env names and file paths, 2026-12-27 03:03 AM PST; unauthenticated HEAD to each table returned HTTP 401.

## Wallet balances

Wallets: owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`; operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` (read from mainnet `owner()` and `operator()` and from Base contract `owner()` and `operator()`). Source: `src/chains.ts` and on-chain `balanceOf` / `eth_getBalance`.

Mainnet (chain 1), block 26721243, host `ethereum-rpc.publicnode.com`, read 2026-12-27 03:03 AM PST (wallet read 2026-12-27T11:03:25.359Z):

| Wallet | ETH | WETH | USDC |
| --- | --- | --- | --- |
| owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | 0.000176715260154035 | 0 | 0 |
| operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | 0.00688166998509984 | 0 | 0 |

Mainnet contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` at block 26721243: code 7678 bytes, owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, paused false, minProfitBps 1. Read 2026-12-27 03:03 AM PST. Tokens read: WETH `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2`, USDC `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48`.

Base (chain 8453), block 75895303, host `base-rpc.publicnode.com`, read 2026-12-27 03:03 AM PST (wallet read 2026-12-27T11:03:56.203Z). Primary `BASE_RPC_URL` host `lb.drpc.live` FAILED "HTTP request failed." at 2026-12-27 03:03 AM PST (2026-12-27T11:03:25.514Z).

| Wallet | ETH | WETH | USDC |
| --- | --- | --- | --- |
| owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | 0.001361236485031348 | 0 | 0 |
| operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | 0.005009860812694344 | 0 | 0 |

Base contract `0xb157626af1AFC4438222895540Fad665D97C807d` at block 75895303: code 7678 bytes, owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`, paused false, minProfitBps 10. Read 2026-12-27 03:03 AM PST. Tokens read: WETH `0x4200000000000000000000000000000000000006`, USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`.

Arbitrum (chain 42161), block 537127645, host `arb1.arbitrum.io`, read 2026-12-27 03:03 AM PST (wallet read 2026-12-27T11:03:25.665Z). FlashLiquidator is the zero placeholder `0x0000000000000000000000000000000000000000`; no deployment recorded, no contract state read.

| Wallet | ETH | WETH | USDC |
| --- | --- | --- | --- |
| owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | 0.00010445966329617 | 0.000004023597770382 | 1.673847 |
| operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | 0.0048 | 0 | 1 |

Arbitrum tokens read: WETH `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1`, USDC `0xaf88d065e77c8cC2239327C5EDb3A432268e5831`.

## Money moved

No. This scan made read-only calls only. It signed nothing, sent nothing, swapped nothing and transferred nothing. Audit log has only refusal events.

## Open positions

- No keeper positions or fills: 0 attempts, no `state/profit-track.jsonl`, no `state/attempts.jsonl`, no `state/ledger.jsonl`.
- Open trade intents in Supabase `public.chain_trade_intents`: FAILED (not 0), so intent state cannot be confirmed.
- Arbitrum has no deployed FlashLiquidator (zero placeholder); the Arbitrum balances above are wallet holdings, not a keeper position.
- Mainnet and Base wallet balances above are holdings reported by chain reads; no local book exists to classify them as open positions.

## Next money step

No money moves from this scan. The next money step needs Chenzo: add `SUPABASE_URL` and a Supabase key as project secrets so `public.fee_ledger` and `public.chain_trade_intents` can be read, and approve and fund the live sender path. The mainnet operator holds 0.00688166998509984 ETH at block 26721243; `READINESS.md` R-MAIN-1 asks for 0.125 ETH worst-case send, so it is short by 0.11811833001490016 ETH. Until the live sender exists and is approved, the keeper stays in dry run and moves no money.

Read-only: nothing was signed, sent or moved.
