# Daily reconciliation

- Report date: 2026-12-29 (Pacific)
- Generated: 2026-12-29 06:05 AM PST (2026-12-29T14:05:06Z)
- Result: NOT MATCHED (gaps found; no money moved)
- Mode: read-only. Nothing was signed, sent, swapped or moved. No key value was read or printed.

## Command result

| Command | Exit code | Result | Detail | Source | Read time (PST) |
| --- | --- | --- | --- | --- | --- |
| `npm run reconcile` | 1 | FAILED | `reconcile failed: HTTP request failed.` The configured `BASE_RPC_URL` is a WebSocket URL and `scripts/reconcile.ts` sends it through an HTTP transport, so the `eth_chainId` request failed with `fetch failed`. No balance was printed by this command. | `scripts/reconcile.ts`; terminal run | 2026-12-29 06:02:51 PST (2026-12-29T14:02:51Z) |
| `npm run daily:reconcile -- --date 2026-12-29` | 1 | FAIL (wrote the standard daily report) | `ledger` PASS (`state/ledger.jsonl` is absent; not opened yet). `reconcile ethereum` FAIL: 1 discrepancy, ETH `missing-from-books` (operator ETH 0.004471263505090375 at block 26736446). `reconcile base` FAIL: 1 discrepancy, ETH `missing-from-books` (operator ETH 0.004947156663854734 at block 76813230). Arbitrum skipped: zero placeholder address. | `scripts/daily-ops.ts` `reconcileChain` | 2026-12-29 06:03:40 PST (2026-12-29T14:03:40.544Z) |

## Books, audit chain and Supabase fee ledger

| Source | Reading | Result | Detail | Read time (PST) |
| --- | --- | --- | --- | --- |
| Local books `state/ledger.jsonl` | Ledger file | ABSENT | File is absent; `npm run ledger:verify` says `state/ledger.jsonl does not exist yet, so there is nothing to verify.` Expected balance for every wallet and every currency is therefore 0 (no posted opening or outcome lines). | 2026-12-29 06:04 PST |
| Audit chain `logs/audit.jsonl` | 102 lines | PASS, hash-linked | `npm run audit:verify` -> `audit chain OK: logs/audit.jsonl, 102 line(s), hash-linked`. Event counts: `refusal=102`; no `attempt`, `sent` or `executed` line. First timestamp 2026-12-25T20:00:28.052Z (2026-12-25 12:00:28 PST), last timestamp 2026-12-29T11:29:38.319Z (2026-12-29 03:29:38 PST). No movement is recorded, so expected balance change from the audit chain is 0. | 2026-12-29 06:04 PST |
| Supabase `public.fee_ledger` (project `cgahfflzotplqsanetbb`) | Row count | PASS: 0 rows | First read: HTTP 200, `content-range: */0`, body `[]` at 2026-12-29 06:03:40 PST. Second read (different query `select=id&limit=1`, `Prefer: count=exact`): HTTP 200, `content-range: */0`, body `[]` at 2026-12-29 06:05:06 PST. Expected fees and fee-related token movements: 0 rows. Read-only GET, key name `SUPABASE_SERVICE_PRIVATE` (no key value printed). | 2026-12-29 06:03:40 PST and 06:05:06 PST |
| Supabase `public.chain_trade_intents` (project `cgahfflzotplqsanetbb`) | Row count | 1 row, state `proposed` | HTTP 200, `content-range: 0-0/1`: route `cbBTC>cbZEC`, amount_usd `45.00`, state `proposed`, chain `base`, proposal_id `5`, trade_hash `f6c91cfecdbd6182b095d2b41043dde595c0895f649f3c13140ae6ae9bbc0a0f`, written_at `2026-12-12T11:41:23.853094+00:00`. A proposed intent is not a fill and not a recorded balance; expected moved amount is 0. | 2026-12-29 06:03:40 PST |

## Wallets checked and live readings

Wallet addresses (owner from live FlashLiquidator `owner()` on Ethereum and Base at 06:03 PST; operator from live `operator()` at 06:03 PST and `src/finish-plan.mjs` / prior report):
- Owner (profit wallet): `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`
- Operator (gas wallet): `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`

Token addresses (`src/chains.ts` read 2026-12-29 06:04 PST): mainnet USDC `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48`, WETH `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2`; Base USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`, WETH `0x4200000000000000000000000000000000000006`; Arbitrum USDC `0xaf88d065e77c8cC2239327C5EDb3A432268e5831`, WETH `0x82aF49447D8a07e3bd95BD0d56f35241523fBab1`. The ledger records no token, but USDC and WETH were read on every wallet so a token holding is not hidden.

Every reading below was made twice on two different RPC hosts and both hosts returned the same value.

### Ethereum mainnet (chain 1)

- Primary host `eth.drpc.org` at block 26736449, read 2026-12-29 06:04:23 PST.
- Confirming host `ethereum-rpc.publicnode.com` at block 26736450, read 2026-12-29 06:04:24 PST.
- Source method: `eth_getBalance` and `eth_call balanceOf` on the token addresses above.
- Contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`: 7,678 bytes of code, `owner()` = `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` at both hosts.

| Wallet | Asset | Actual value (both hosts) | Confirmed |
| --- | --- | --- | --- |
| owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | ETH | 0.000022705295921603 | yes, exact match |
| owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | USDC | 0 | yes, exact match |
| owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | WETH | 0 | yes, exact match |
| operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | ETH | 0.004471263505090375 | yes, exact match |
| operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | USDC | 0 | yes, exact match |
| operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | WETH | 0 | yes, exact match |

### Base (chain 8453)

- Primary host `base.drpc.org` at block 76813450, read 2026-12-29 06:04:25 PST.
- Confirming host `base-rpc.publicnode.com` at block 76813455, read 2026-12-29 06:04:26 PST.
- Source method: `eth_getBalance` and `eth_call balanceOf` on the token addresses above.
- Contract `0xb157626af1AFC4438222895540Fad665D97C807d`: 7,678 bytes of code, `owner()` = `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` at both hosts.

| Wallet | Asset | Actual value (both hosts) | Confirmed |
| --- | --- | --- | --- |
| owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | ETH | 0.001361236485031348 | yes, exact match |
| owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | USDC | 0 | yes, exact match |
| owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | WETH | 0 | yes, exact match |
| operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | ETH | 0.004947156663854734 | yes, exact match |
| operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | USDC | 0 | yes, exact match |
| operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | WETH | 0 | yes, exact match |

### Arbitrum One (chain 42161)

- Primary host `arb1.arbitrum.io` at block 537764675, read 2026-12-29 06:04:27 PST.
- Confirming host `arbitrum-one-rpc.publicnode.com` at block 537764681, read 2026-12-29 06:04:27 PST.
- Source method: `eth_getBalance` and `eth_call balanceOf` on the token addresses above.
- Arbitrum FlashLiquidator is the zero placeholder in `src/chains.ts`; no contract state exists and the wallets are read at the named owner and operator addresses.

| Wallet | Asset | Actual value (both hosts) | Confirmed |
| --- | --- | --- | --- |
| owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | ETH | 0.00010445966329617 | yes, exact match |
| owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | USDC | 1.673847 | yes, exact match |
| owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | WETH | 0.000004023597770382 | yes, exact match |
| operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | ETH | 0.006591062895006516 | yes, exact match |
| operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | USDC | 1 | yes, exact match |
| operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | WETH | 0 | yes, exact match |

Count: 6 wallet-chain wallets checked (2 wallets on each of 3 chains), 18 asset readings, each confirmed by two hosts (36 chain reads).

## Gaps

Expected value is 0 for every wallet and currency because `state/ledger.jsonl` is absent at 2026-12-29 06:04 PST; the audit chain holds 102 refusals and no movement, and `public.fee_ledger` has 0 rows (read 06:03:40 and 06:05:06 PST). Gap size = actual value minus expected value = actual value. Tolerance is `src/reconcile.ts` `DEFAULT_TOLERANCE` 10 bps of the chain balance with a dust floor of one millionth of a unit (10^12 wei for ETH/WETH, 1 base unit for USDC).

| # | Chain | Wallet | Asset | Expected | Actual | Gap size (actual - expected) | Allowed tolerance | Kind | Source | PST read time |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | Ethereum mainnet | operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | ETH | 0 | 0.004471263505090375 | 0.004471263505090375 ETH | 4,471,263,505,090 wei = 0.00000447126350509 ETH | missing-from-books | both hosts, blocks 26736449 / 26736450 | 2026-12-29 06:04:23-24 PST |
| 2 | Ethereum mainnet | owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | ETH | 0 | 0.000022705295921603 | 0.000022705295921603 ETH | 1,000,000,000,000 wei = 0.000001 ETH | missing-from-books | both hosts, blocks 26736449 / 26736450 | 2026-12-29 06:04:23-24 PST |
| 3 | Base | operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | ETH | 0 | 0.004947156663854734 | 0.004947156663854734 ETH | 4,947,156,663,854 wei = 0.000004947156663854 ETH | missing-from-books | both hosts, blocks 76813450 / 76813455 | 2026-12-29 06:04:25-26 PST |
| 4 | Base | owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | ETH | 0 | 0.001361236485031348 | 0.001361236485031348 ETH | 1,361,236,485,031 wei = 0.000001361236485031 ETH | missing-from-books | both hosts, blocks 76813450 / 76813455 | 2026-12-29 06:04:25-26 PST |
| 5 | Arbitrum One | operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | ETH | 0 | 0.006591062895006516 | 0.006591062895006516 ETH | 6,591,062,895,006 wei = 0.000006591062895006 ETH | missing-from-books | both hosts, blocks 537764675 / 537764681 | 2026-12-29 06:04:27 PST |
| 6 | Arbitrum One | owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | ETH | 0 | 0.00010445966329617 | 0.00010445966329617 ETH | 1,000,000,000,000 wei = 0.000001 ETH | missing-from-books | both hosts, blocks 537764675 / 537764681 | 2026-12-29 06:04:27 PST |
| 7 | Arbitrum One | owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | USDC | 0 | 1.673847 | 1.673847 USDC | 1,673 base units = 0.001673 USDC | missing-from-books | both hosts, blocks 537764675 / 537764681 | 2026-12-29 06:04:27 PST |
| 8 | Arbitrum One | operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | USDC | 0 | 1 | 1 USDC | 1,000 base units = 0.001 USDC | missing-from-books | both hosts, blocks 537764675 / 537764681 | 2026-12-29 06:04:27 PST |
| 9 | Arbitrum One | owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | WETH | 0 | 0.000004023597770382 | 0.000004023597770382 WETH | 1,000,000,000,000 wei = 0.000001 WETH | missing-from-books | both hosts, blocks 537764675 / 537764681 | 2026-12-29 06:04:27 PST |

Zero readings that match the books (expected 0, actual 0, no gap): mainnet owner USDC and WETH; mainnet operator USDC and WETH; Base owner USDC and WETH; Base operator USDC and WETH; Arbitrum operator WETH. That is 9 matching readings and 9 gap readings out of 18.

Scope notes:
- `npm run daily:reconcile` flags only ETH at the operator (gas) wallet on Ethereum mainnet and Base: gaps 1 and 3. That is the command's custody rule: it reads ETH at the gas wallet and Aave reserve token holdings at the owner wallet; it does not compare owner ETH, and it skips Arbitrum because the FlashLiquidator address is the zero placeholder.
- This report adds gaps 2, 4-9 because it read every keeper wallet for ETH, USDC and WETH on all three chains as asked. They are also missing-from-books against the absent ledger.
- No on-chain transfer, send, signature or balance change happened during this reconciliation. The wallets are not required to hold zero; the gap means the books do not yet record what the wallets hold.

## Remaining items

| Remaining item | What it needs |
| --- | --- |
| Open `state/ledger.jsonl` and record the opening custody balances so the 9 missing-from-books gaps close | Chenzo's decision (a bookkeeping write; this task is read-only and did not open or edit the books) |
| Make `npm run reconcile` run with the current environment: change `BASE_RPC_URL` to an HTTP(S) URL or let the command pick an HTTP Base RPC | Chenzo's decision on environment or code change; the HTTP fallback in `daily:reconcile` already read Base successfully |
| Fund the mainnet operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` (0.004471263505090375 ETH read 06:04:23 PST) to the 0.005 ETH `MIN_SIGNER_ETH` floor (short 0.000528736494909625 ETH) or the 0.125 ETH READINESS worst-case send (short 0.12052873649490963 ETH) | Chenzo money |
| Call `setMinProfitBps(1)` on Base `0xb157626af1AFC4438222895540Fad665D97C807d` (current on-chain value 10 per READINESS/tracked config; not re-read in this reconcile) | Chenzo signature |
| Deploy a real FlashLiquidator on Arbitrum (zero placeholder today) | Chenzo key, money and decision |
| Decide the proposed Base intent `cbBTC>cbZEC` (proposal_id 5, amount_usd 45.00, state `proposed`) | Chenzo decision |
| Confirm any real fill, fee row or token-swap cost; `public.fee_ledger` has 0 rows and the audit chain has no `attempt`, `sent` or `executed` line | Live fact outside reach (no fill exists) |

Read-only: nothing was signed, sent or moved.
