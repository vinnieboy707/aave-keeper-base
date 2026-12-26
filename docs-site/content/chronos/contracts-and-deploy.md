## The contract

The console ships `contract/ChronosFlashArb*.sol`. The audit and deployment target in this tree is `ChronosFlashArbV2.sol`: 496 lines, Solidity 0.8.24, OpenZeppelin 5.4.0, four lender callbacks, five swap callbacks and three factory lookup conventions. (Source: `README.md` at commit `9d41edd`, read 2026-12-25 22:06 PST.)

The live contract on Arbitrum One is `0x31837899aa8e17a5ef802a17e86149216545d076`, deployed 2026-11-26 from block 527701563. It is owned by the cold owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, unpaused, with 0 ETH, a WETH cap of 17.655, 6 of 9 routers allowed and one operator on chain. (Source: `README.md`, `MAINNET-STATE.md`, read 2026-12-25 22:06 PST.)

## The honest state

- The deployed bytecode is 14,020 bytes against the sealed artifact's 14,089 bytes. It is a different compilation.
- The console holds no signing key for the on-chain operator, so it cannot trade yet.
- `data/deployments.jsonl` was never written; the console holds no receipt of the deployment.
- The contract was never audited and its source is not verified on Arbiscan.
- Deploying the sealed artifact would mean a new address.

(Source: `README.md`, `MAINNET-STATE.md`, read 2026-12-25 22:06 PST.)

## Deploy and set up

`chronos deploy` deploys ChronosFlashArbV3 and sets it up: V3 and V4 legs, Morpho and the Uniswap V4 PoolManager. It asks for `YES` before each send. It shows a preflight screen first: contract version and hash, owner, operator, gas at the current base fee and every refusal. `--plan` shows costs only and sends nothing. `--v1` and `--v2` deploy older contracts only when you name them. (Source: `ingest/chronos-console/docs/COMMANDS.md`, read 2026-12-25 22:06 PST.)

| Command | What it does | Source |
| --- | --- | --- |
| `chronos deploy --plan` | Every deployment transaction and its worst-case cost, nothing sent | `README.md`, read 2026-12-25 22:06 PST |
| `chronos deploy` | Deploys and sets up, with `YES` before each send | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos payout` | Moves confirmed profit to the tax reserve and payout wallet | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos watch-allow` | Contract allowlist against executable venues; exit 1 while something is missing | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos encode` | Builds the execute call for a route; `--simulate` sends nothing, `--send` asks for `YES` | `COMMANDS.md`, read 2026-12-25 22:06 PST |
| `chronos verify-real` | Real checks including contract state, sends nothing | `COMMANDS.md`, read 2026-12-25 22:06 PST |

## Do not deploy while the grant is pending

The Arbitrum Security Program application describes the contract as pre-launch and unaudited. Deploying mid-review makes that claim false. (Source: `README.md`, read 2026-12-25 22:06 PST.)

## What this page does not claim

No deployment, setup transaction or payout was sent to write this page. `MAINNET-STATE.md` holds the current chain facts with their reads. (Source: `README.md`, `MAINNET-STATE.md`, read 2026-12-25 22:06 PST.)
