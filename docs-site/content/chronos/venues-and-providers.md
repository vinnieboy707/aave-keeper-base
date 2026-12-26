## The 12 venues

Every venue is checked on-chain at engine start. The factory, router and quoter must agree. One that fails is not used. (Source: `ingest/chronos-console/docs/ARCHITECTURE.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)

| Venue id | Kind | Can your contract trade it? |
| --- | --- | --- |
| `uniswap_v4` | v4 | Quote only |
| `uniswap_v3` | v3 | Yes |
| `pancake_v3` | v3 | Yes |
| `sushi_v3` | v3 | Yes |
| `sushi_v2` | v2 | Yes |
| `camelot_v2` | v2 | Yes |
| `algebra_v1` | algebra | Quote only |
| `dromos_v3` | dromos | Yes |
| `ramses_v3` | ramses | Quote only |
| `uniswap_v2` | v2 | Yes |
| `pancake_v2` | v2 | Yes |
| `curve_stable` | curve | Yes through contract v2.3+; each pool allowlisted |

(Source: `ingest/chronos-console/docs/ARCHITECTURE.md`, read 2026-12-25 22:06 PST.)

Router and factory addresses for each venue are in `venues.json` and the generated Venues table in `docs/ARCHITECTURE.md` (read 2026-12-25 22:06 PST).

## Finance and fees

The contract supports flash loans from Aave V3 and Balancer V2 and swaps through the venues above. `chronos caps` prints what the contract supports against what the console can do with it: sources, DEX kinds, legs, encoder and gaps. (Source: `ingest/chronos-console/docs/COMMANDS.md`, `CONTRACTS.md`, read 2026-12-25 22:06 PST.)

## Nodes and providers

`chronos nodes` (alias `providers`) lists every node and websocket, its provider, its plan limits from the provider's docs, and its turn in the scans. `chronos latency` measures round trips from this device to your nodes, Arbitrum's public RPC and the sequencer endpoint. (Source: `ingest/chronos-console/docs/COMMANDS.md`, `PROVIDERS.md`, read 2026-12-25 22:06 PST.)

Primary RPC is Alchemy. Etherscan V2 reads receipts on Arbitrum One; Blockscout is the independent witness and fallback. Other node providers are known and can fail over when keys are set. (Source: `README.md`, `ingest/chronos-console/docs/PROVIDERS.md`, read 2026-12-25 22:06 PST.)

## Not yet enabled

Several services have code paths but no key on this device. The README marks them **not yet enabled**: bykaranteli liquidation feed, Infura, Chainstack, GetBlock, dRPC, Ankr, SwiftNodes, Google Cloud KMS for the executor, Google Drive, Gemini, OpenRouter and Anthropic. (Source: `README.md`, read 2026-12-25 22:06 PST.)

## Commands

| Command | What it reads | Source |
| --- | --- | --- |
| `chronos nodes` | Every node and websocket and its scan turn | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos latency` | Round trips to nodes, RPC and sequencer feed | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos caps` | What the contract supports against the console | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos frontier` | Pools priced outside Aave's universe from their own contracts | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos watch-allow` | Contract allowlist against what executable venues need | `COMMANDS.md`, read 2026-12-25 22:06 PST |
