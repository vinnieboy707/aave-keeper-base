## One deployable contract

The only deployable contract is `contracts/FlashLiquidator.sol` (Tier 0). Everything under `contracts/test/` and `incomplete-contract-pieces/` is reference only; `contracts/UniversalExecutor.sol` is the older one-call executor, compiled for its tests and not deployed. (Source: `docs/INDEX.md`, `docs/UNIVERSAL-CONTRACT.md`, read 2026-12-29 01:40 UTC.)

The universal contract merged the old route executor into one source:

- `FlashLiquidator` is the front door: constructor, `configureUniversal`, three entry points, admin setters, pause, rescue, reentrancy lock, gas cap and caps. Size is 22,702 B against the 24,576 B EIP-170 limit; initcode is 48,886 B (measured with `forge build --sizes`, solc 0.8.26, optimizer 200 runs).
- `UniversalCallbacks` is a delegatecall module deployed by the constructor. It holds the 18-way loan dispatcher, 17 provider callbacks and the V4 unlock callback. It is 24,403 B, leaving 173 B of margin. It is not a second deployable contract.
- `UniversalLiquidatorBase` is abstract and has no own runtime.

(Source: `docs/UNIVERSAL-CONTRACT.md`, read 2026-12-29 01:40 UTC.)

## Live addresses

| What | Address | Source and read time |
| --- | --- | --- |
| Mainnet FlashLiquidator | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | `AGENTS.md`; deployed 2026-12-13 at block 26,624,213 from commit `d50f872`; live state read 2026-12-25 11:54 PST at block 26,709,586 |
| Cold owner | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | `AGENTS.md`, read 2026-12-25 22:06 PST |
| Operator | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | `AGENTS.md`, read 2026-12-25 22:06 PST |
| Base v4 contract (superseded) | `0xb157626af1AFC4438222895540Fad665D97C807d` | `AGENTS.md`, read 2026-12-25 22:06 PST |

The m355 live read found: 7,678 bytes, unpaused, `minProfitBps` 1, owner the cold owner, operator as above. Read 2026-12-25 11:54 PST at block 26,709,586. (Source: `AGENTS.md`, read 2026-12-25 22:06 PST.)

Before any send, read `eth_getCode` and `operator()` at the configured address and refuse on a mismatch. (Source: `AGENTS.md`, read 2026-12-25 22:06 PST.)

## Roles and powers

- The owner can pause, set the operator, change settings and rescue tokens. The owner key does not need to live on the keeper device.
- The operator can start a liquidation and pay gas. It cannot redirect profit.
- All profit goes only to the immutable cold owner.

(Source: `README.md`, `docs/UNIVERSAL-CONTRACT.md`, read 2026-12-25 22:06 PST.)

## Commands

| Command | What it does | Source |
| --- | --- | --- |
| `npm run compile:contract` | Compiles the contract with solcjs | `package.json`, read 2026-12-25 22:06 PST |
| `npm run check:contracts` | Contract source gate | `package.json`, read 2026-12-25 22:06 PST |
| `npm run test:contract` | Contract test suite | `package.json`, read 2026-12-25 22:06 PST |
| `npm run deploy:contract` | Dry run by default; signs nothing | `README.md`, read 2026-12-25 22:06 PST |
| `npm run deploy:universal` | Prepare-only universal deploy plan | `docs/UNIVERSAL-DEPLOY-PLAN.md`, read 2026-12-25 22:06 PST |
| `npm run verify:contract` | Source verification helper | `package.json`, read 2026-12-25 22:06 PST |
| `npm run set:min-profit-bps` | Owner-only floor script; checks sender, chain and checksum | `AGENTS.md`, read 2026-12-25 22:06 PST |
| `npm run set:operator` | Operator rotation script | `docs/OPERATOR-ROTATION.md`, read 2026-12-25 22:06 PST |

No deploy or owner send is made by these docs. (Source: `AGENTS.md`, read 2026-12-25 22:06 PST.)
