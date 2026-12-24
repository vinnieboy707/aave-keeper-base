# Chainlink data feeds and heartbeats canon

Fetched for task m332 on 2026-12-23 between 15:35:56 and 15:36:28 PST (America/Los_Angeles). Rendered substitute reads were made at 15:42:47 PST. Raw vendor HTML is not committed; the SHA-256 is of the raw response body. Every failed page is marked FAILED with its reason; see [not-fetched.md](not-fetched.md) and the consolidated [claims.md](claims.md).

## C01 — https://docs.chain.link/data-feeds

- Requested URL: <https://docs.chain.link/data-feeds>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:56 PST (America/Los_Angeles)
- Raw response: 346182 bytes, SHA-256 `0e6458534f4b73c58ff15b15cce0c3e701ee7930d10437caca027c2faa45afdf`
- Claims:
  - `C01-1` (STATED): Data Feeds overview lists live prices, heartbeats and deviations on data.chain.link; changelog notes feeds added Dec 6, 2026; no numeric rate or fee limit on this page

## C02 — https://docs.chain.link/data-feeds/price-feeds

- Requested URL: <https://docs.chain.link/data-feeds/price-feeds>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:56 PST (America/Los_Angeles)
- Raw response: 344918 bytes, SHA-256 `0d925bb441a310a10514d7af6e83dc9fdd699bc3905d0c5b8e8ae29054759c99`
- Claims:
  - `C02-1` (STATED): Chainlink standard decimals for new feeds: Crypto / USD 8; Crypto / ETH 18; Forex 8; precious metals 8; commodities / energy 8; all others feed-specific; always read decimals() because individual feeds can differ
  - `C02-2` (STATED): Answer conversion divides by 10^decimals; example answer 3030914000000 with 8 decimals represents 30309.14

## C03 — https://docs.chain.link/data-feeds/historical-data

- Requested URL: <https://docs.chain.link/data-feeds/historical-data>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 390253 bytes, SHA-256 `a53122cb8c9ac8e903f32904970ea47ce697e3b182934927ea1ce2da67ba0d1d`
- Claims:
  - `C03-1` (STATED): Two update triggers: Deviation Threshold (off-chain value deviates beyond the defined interval) and Heartbeat Threshold (update every X minutes or hours if values stay within deviation)
  - `C03-2` (STATED): Heartbeat and deviation values are per feed and shown on data.chain.link; proxy roundId packs phaseId and aggregatorRoundId with the phase shifted 64 bits

## C04 — https://docs.chain.link/architecture-overview/architecture-decentralized-model?parent=dataFeeds

- Requested URL: <https://docs.chain.link/architecture-overview/architecture-decentralized-model?parent=dataFeeds>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:56 PST (America/Los_Angeles)
- Raw response: 571769 bytes, SHA-256 `c225762b5dbbfce0e49fb86ae39532f36fc98fbb27a820caee1bbc3b7f8ebb3f`
- Claims:
  - `C04-1` (STATED): Aggregators receive updates only when Deviation Threshold or Heartbeat Threshold triggers an aggregation round; the first condition met triggers the update
  - `C04-2` (STATED): Consumers read a feed through its proxy using AggregatorV3Interface; the proxy abstracts the underlying aggregator implementation

## C05 — https://docs.chain.link/data-feeds/api-reference

- Requested URL: <https://docs.chain.link/data-feeds/api-reference>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:56 PST (America/Los_Angeles)
- Raw response: 403286 bytes, SHA-256 `2ac0f3a371d57a040157d96ee9076aafffc9e654a1ecf9e7bcc1a5de0a5c14bd`
- Claims:
  - `C05-1` (STATED): AggregatorV3Interface exposes decimals(), description(), version(), latestRoundData() returning (roundId, answer, startedAt, updatedAt, answeredInRound), and getRoundData(roundId); answeredInRound is deprecated

## C06 — https://docs.chain.link/data-feeds/price-feeds/addresses

- Requested URL: <https://docs.chain.link/data-feeds/price-feeds/addresses>
- Status: OK (HTTP 200)
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 17955542 bytes, SHA-256 `936e08cba0f7921fedd51624bad20872013217712229b4409e5b09394fae26ef`
- Claims:
  - `C06-1` (STATED): Addresses page embeds 4,702 heartbeat values; most common are 86,400 s (3,705 entries), 3,600 s (337), 300 s (53); heartbeat is per feed and network, not one global value
  - `C06-2` (STATED): Embedded JSON has 113 ETH / USD entries across networks; one full ETH / USD row (feedType Crypto, category low) reports deviation threshold 0.1 and heartbeat 300 s (decimals 18); the Ethereum mainnet ETH/USD proxy row reports threshold 0.5 with heartbeat unset; treat the live ETH/USD heartbeat as feed-specific because the direct feed card (C07) failed

## C07 — https://data.chain.link/ethereum/mainnet/crypto-usd/eth-usd

- Requested URL: <https://data.chain.link/ethereum/mainnet/crypto-usd/eth-usd>
- Status: FAILED — HTTP 429 on both plain-fetch attempts; rendered read_url returned the generic data.chain.link landing page with no ETH/USD feed row
- Read at: 2026-12-23 15:35:57 PST (America/Los_Angeles)
- Raw response: 0 bytes, SHA-256 `not captured`
- Rendered read note: read_url at 15:42:47 PST returned the generic data.chain.link landing page and not the ETH/USD feed card; no heartbeat value is taken from it.
- Claims:
  - `C07-1` (FAILED): FAILED — HTTP 429 on both plain-fetch attempts; rendered read_url returned the generic data.chain.link landing page with no ETH/USD feed row

## C07B — https://data.chain.link/feeds/ethereum/mainnet/eth-usd

- Requested URL: <https://data.chain.link/feeds/ethereum/mainnet/eth-usd>
- Status: FAILED — HTTP 429 on both plain-fetch attempts
- Read at: 2026-12-23 15:36:27 PST (America/Los_Angeles)
- Raw response: 0 bytes, SHA-256 `not captured`
- Claims:
  - `C07B-1` (FAILED): FAILED — HTTP 429 on both plain-fetch attempts
