# Solana read-only claims and sources

This page records every hard number the Solana read-only stage uses, with its
source URL and read time in California time. A fact that could not be read is
marked NOT READ and is never filled in from memory.

Read times are America/Los_Angeles (PST) on 2026-12-22, and the matching UTC
time is on 2026-12-22.

## Solana JSON-RPC

| Fact | Value | Source URL | Read time (California) |
| --- | --- | --- | --- |
| Mainnet public RPC endpoint | `https://api.mainnet.solana.com` | <https://solana.com/docs/references/clusters.md> | 2026-12-22 02:30 PST |
| Public endpoint limit per IP | 100 requests per 10 seconds | <https://solana.com/docs/references/clusters.md> | 2026-12-22 02:30 PST |
| Single RPC limit per IP | 40 requests per 10 seconds | <https://solana.com/docs/references/clusters.md> | 2026-12-22 02:30 PST |
| Concurrent connections per IP | 40 | <https://solana.com/docs/references/clusters.md> | 2026-12-22 02:30 PST |
| Connection rate per IP | 40 per 10 seconds | <https://solana.com/docs/references/clusters.md> | 2026-12-22 02:30 PST |
| Data per 30 seconds | 100 MB | <https://solana.com/docs/references/clusters.md> | 2026-12-22 02:30 PST |
| Commitment timing | `confirmed` and `finalized` return the same data, roughly 150 ms after a block is produced on mainnet | <https://solana.com/docs/rpc> | 2026-12-22 02:30 PST |
| Default commitment | `finalized` when a method accepts commitment and omission is allowed | <https://solana.com/docs/rpc> | 2026-12-22 02:30 PST |
| `getHealth` healthy result | `"ok"` | <https://solana.com/docs/rpc/http/gethealth.md> | 2026-12-22 02:31 PST |
| `getHealth` unhealthy shape | JSON-RPC error, example code `-32005`, message `Node is behind by 42 slots`; payload marked UNSTABLE | <https://solana.com/docs/rpc/http/gethealth.md> | 2026-12-22 02:31 PST |
| `getSlot` result | highest `u64` slot at the requested commitment | <https://solana.com/docs/rpc/http/getslot.md> | 2026-12-22 02:31 PST |
| SOL native unit | 1 SOL = 1,000,000,000 lamports (9 decimals) | <https://solana.com/docs/core/accounts.md> | 2026-12-22 02:34 PST |
| Base fee per signature | 5,000 lamports | <https://solana.com/developers/docs/core/fees/fee-structure.md> and <https://solana.com/docs/core/constants-reference.md> | 2026-12-22 02:32 PST and 02:34 PST |
| Priority fee formula | `ceil(compute_unit_price * compute_unit_limit / 1,000,000)` lamports | <https://solana.com/developers/docs/core/fees/fee-structure.md> | 2026-12-22 02:32 PST |
| Default CU limit per instruction | 200,000 CUs | <https://solana.com/docs/core/constants-reference.md> | 2026-12-22 02:34 PST |
| Max CU limit per transaction | 1,400,000 CUs | <https://solana.com/docs/core/constants-reference.md> | 2026-12-22 02:34 PST |
| Max transaction size | 1,232 bytes (4,096 bytes for v1) | <https://solana.com/docs/core/transactions.md> | 2026-12-22 02:34 PST |
| Blockhash expiry | 150 slots | <https://solana.com/docs/core/transactions.md> | 2026-12-22 02:34 PST |
| Max signatures per packet | 12 | <https://solana.com/docs/core/transactions.md> | 2026-12-22 02:34 PST |

### Live RPC read, no key

Read at 2026-12-22 02:31:21 PST (10:31:21Z) against
`https://api.mainnet.solana.com` with read-only JSON-RPC methods only:

| Method | Result |
| --- | --- |
| `getHealth` | `"ok"` |
| `getGenesisHash` | `5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d` |
| `getSlot` | `484567503` |
| `getVersion` | `solana-core` `4.5.1`, `feature-set` `1114245175` |
| `getRecentPrioritizationFees` for the SOL mint | returned a non-empty sample list with both `0` and `7143` micro-lamports per CU |

The genesis hash is the chain-id style identifier in `src/chains.ts` and
`config/solana/chain.json`. The repo's shared skill page
`docs/skills/CLOUD-RESOURCES.md` names `https://api.mainnet-beta.solana.com`;
the official Solana docs read on 2026-12-22 name `https://api.mainnet.solana.com`.
The shared skill page is byte-identical across six repos and was not edited.

## Jupiter Swap API

| Fact | Value | Source URL | Read time (California) |
| --- | --- | --- | --- |
| Current Swap API base | `https://api.jup.ag/swap/v2` | <https://developers.jup.ag/docs/swap> | 2026-12-22 02:30 PST |
| Quote-only call | `GET /order` with `inputMint`, `outputMint`, `amount`; no `taker` returns a quote and `transaction` is null | <https://developers.jup.ag/docs/swap> and <https://developers.jup.ag/docs/swap/order-and-execute.md> | 2026-12-22 02:30 PST |
| Keyless quote | works without an API key | <https://developers.jup.ag/docs/swap> | 2026-12-22 02:30 PST |
| Keyless rate limit | 0.5 requests per second, 30 requests per minute, no API key | <https://developers.jup.ag/docs/portal/rate-limits.md> | 2026-12-22 02:30 PST |
| Free key rate limit | 1 request per second, 60 requests per minute, key required | <https://developers.jup.ag/docs/portal/rate-limits.md> | 2026-12-22 02:30 PST |
| Developer / Launch / Pro limits | 10 / 50 / 150 requests per second | <https://developers.jup.ag/docs/portal/rate-limits.md> | 2026-12-22 02:30 PST |
| Rate limit window | 60 seconds, sliding | <https://developers.jup.ag/docs/portal/rate-limits.md> | 2026-12-22 02:30 PST |
| Meta-Aggregator platform fee | SOL-stable 2 bps; LST-stable 5 bps; everything else 10 bps; new tokens under 24 hours 50 bps; pegged assets 0 bps | <https://developers.jup.ag/docs/swap> and <https://developers.jup.ag/docs/swap/order-and-execute.md> | 2026-12-22 02:30 PST |
| Quote amount meaning | `outAmount` is after AMM fees and platform fees; it does not account for slippage | <https://developers.jup.ag/docs/swap/v1/get-quote> | 2026-12-22 02:30 PST |
| SOL wrapped mint | `So11111111111111111111111111111111111111112` | <https://developers.jup.ag/docs/swap/v1/get-quote> | 2026-12-22 02:30 PST |
| USDC mint | `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v` | <https://developers.jup.ag/docs/swap/v1/get-quote> | 2026-12-22 02:30 PST |
| Swap API V1 status | Metis `/swap/v1/quote` is no longer actively maintained and is superseded by Swap V2 | <https://developers.jup.ag/docs/swap/v1/get-quote> | 2026-12-22 02:30 PST |

Live keyless read at 2026-12-22 02:31:21 PST:
`GET https://api.jup.ag/swap/v2/order?inputMint=So11111111111111111111111111111111111111112&outputMint=EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v&amount=1000000000`
returned HTTP 200 JSON with `outAmount` `57478367`, `router` `metis`,
`feeBps` `2`, one `routePlan` leg labeled `GoonFi V2`, and `transaction` null.
That is one snapshot, not a fill and not an edge.

The existing `jupiterQuote` helper in `src/api-clients.ts` stays on the older
`https://lite-api.jup.ag/swap/v1/quote` endpoint that the shared skill page
names. The new `src/solana.ts` uses the official Swap V2 quote URL and records
the V1 deprecation above.

## Aave on Solana

| Fact | Value | Source URL | Read time (California) |
| --- | --- | --- | --- |
| Aave Protocol deployment list | Ethereum, Polygon, Avalanche C-Chain, Arbitrum, Optimism, Base, BNB Chain, Scroll, Metis, Gnosis, ZKsync Era, Linea, Sonic, Celo, Soneium, Plasma, Fantom, Harmony. Solana is not listed. | <https://www.aave.com/help/aave-101/accessing-aave> | 2026-12-22 02:30 PST |
| Aave App Solana deposit support | Announced 3 December 2026: users can deposit USDC and USDT from Solana into an Aave App balance. The post does not announce an Aave lending market on Solana. | <https://aave.com/blog/aave-app-solana> | 2026-12-22 02:33 PST |
| Aave Solana market | No Aave V3 Pool address, oracle or data provider on Solana is recorded here. None was invented. | Not deployed per the list above | 2026-12-22 02:30 PST |

## NOT READ

| URL | Status | Reason | Substitute used |
| --- | --- | --- | --- |
| <https://aave.com/docs/resources/deployed-contracts> | NOT READ | HTTP 404 at 2026-12-22 02:30 PST | <https://www.aave.com/help/aave-101/accessing-aave> and <https://aave.com/blog/aave-app-solana> |
| <https://solana.com/docs/rpc> | READ (overview) | 200; a later fetch of the same host returned HTTP 429 at 02:30 PST | Cached page text from the 02:30 PST read and the `.md` method pages |
| `https://solana.com/docs/developers/docs/core/constants-reference` | NOT READ at that path | HTTP 429 at 2026-12-22 02:30 PST | <https://solana.com/docs/core/constants-reference.md>, read 02:34 PST |

No key was requested or read for any value on this page.
