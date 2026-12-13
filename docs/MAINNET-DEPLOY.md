# Ethereum mainnet deploy

[← docs map](INDEX.md)

Preparation only. This page states exactly how a mainnet `FlashLiquidator` would
be deployed, what it would cost today, what it leaves behind, and how it would be
undone. **No mainnet deploy has happened, and no key was read, used or written to
prepare this page.**

Two addresses, two jobs, no overlap:

| Role | Address | Signs | Pays gas | Owns the contract | Receives profit |
| --- | --- | --- | --- | --- | --- |
| Deployer | `0xc873fEcbd354f5A56E00E710B90EF4201db2448d` | The deploy, once | Yes | No | No |
| Owner (cold) | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | Pause, roles, rescue | No | Yes, immutable | Yes |
| Operator (hot keeper) | `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` | Liquidations only | Its own budget | No | Never |

Both roles are constructor arguments, so the wallet that pays gas holds neither.
The owner's key never has to exist on the deploy host, and the owner needs no ETH
on any chain.

## What is ready, and what is not

| Item | State |
| --- | --- |
| Chain entry for chain 1 (`src/chains.ts`) | Ready; every address read on chain |
| Chain-aware deploy with five guards | Ready; each guard has a test and a mutation |
| Mainnet fork liquidation | **Not run on this tree**: the fork suite covers Base; the chain entry above is what a mainnet fork test would use |
| Deployer key and funding | **Ready**: `1.793440925` ETH against a `0.01` ETH floor |
| Owner key | Not on this host, and not needed for the deploy |
| Keeper on chain 1 | **Not ready**: `src/config.ts` is still Base-only, so the keeper refuses nothing and runs nothing on chain 1 |
| Source verification on mainnet | **Not ready**: `npm run verify:contract` targets Basescan |

A deploy is prepared. Running the keeper on mainnet is a separate change: it needs
a chain-aware config, the fee and scan settings re-measured for 12-second blocks,
and a mainnet fork test of the liquidation path.

## The addresses, and the read that identified each

Read on 2026-12-13 with `npm run verify:chains -- ethereum`, against
`https://ethereum-rpc.publicnode.com` (the endpoint answered chain id `1`).

| Role | Address | Read that identified it |
| --- | --- | --- |
| Aave V3 Pool | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` | `getReservesList()` includes USDC `0xA0b86991…b48` |
| AaveOracle | `0x54586bE62E3c3580375aE3723C145253060Ca0C2` | `ADDRESSES_PROVIDER() = 0x2f39d218…E9e`, whose `getPriceOracle()` is this address and `getPool()` is the pool above |
| Balancer V2 Vault | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` | `getProtocolFeesCollector() = 0xce886865…f9F` |
| Uniswap V3 SwapRouter02 | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` | `WETH9() = 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` |
| WETH | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | `symbol() = WETH`, `decimals() = 18` |
| USDC | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` | `symbol() = USDC`, `decimals() = 6` |

A wrong address throws instead of passing. Re-run the check with
`npm run verify:chains -- ethereum`.

## The exact command

The keystore the command expects is the **deployer** keystore:
`/absolute/path/to/deployer-keystore.json`, with its password in
`/absolute/path/to/deployer-password.txt`. The decrypted address must be
`DEPLOYER_ADDRESS` (`0xc873…448d`), or the deploy refuses. Both files live on the
deploy host, mode 600, and are deleted afterwards.

Preflight only — reads, estimates, signs nothing:

```bash
CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com DEPLOY_KEYSTORE_FILE=/absolute/path/to/deployer-keystore.json DEPLOY_KEYSTORE_PASSWORD_FILE=/absolute/path/to/deployer-password.txt DEPLOYER_ADDRESS=0xc873fEcbd354f5A56E00E710B90EF4201db2448d OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a OPERATOR_ADDRESS=0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 npm run deploy:contract
```

The deploy itself — the same line with `-- --confirm`:

```bash
CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com DEPLOY_KEYSTORE_FILE=/absolute/path/to/deployer-keystore.json DEPLOY_KEYSTORE_PASSWORD_FILE=/absolute/path/to/deployer-password.txt DEPLOYER_ADDRESS=0xc873fEcbd354f5A56E00E710B90EF4201db2448d OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a OPERATOR_ADDRESS=0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 npm run deploy:contract -- --confirm
```

`CHAIN_ID` defaults to 8453 (Base). `RPC_URL` may be any mainnet endpoint; the
script reads its chain id first and refuses if it is not 1. The raw `DEPLOY_KEY`
fallback replaces the two keystore variables, and must be deleted after the
deploy.

## What the deploy refuses

| Guard | Refusal |
| --- | --- |
| RPC chain id | The endpoint must answer as `CHAIN_ID` |
| Deployer | The signing key must resolve to `DEPLOYER_ADDRESS`, checked before any estimate |
| Zero address | No constructor address may be zero, including owner and operator |
| Constructor arguments | Owner, operator, vault, pool, router, oracle and `minProfitBps` must be the values this chain and this config name |
| Gas floor | The **signing** wallet must hold twice the deploy cost or `0.01` ETH, whichever is larger |

The fifth guard reads the deployer's balance, not the owner's. The owner's
balance is printed and never judged: a funded owner must not make an empty
deployer look ready. Every guard is a pure function in `src/chains.ts`, tested in
`tests/chains.test.ts`, and `npm run test:mutation` deletes each one and requires
that test to fail.

## Gas estimate

Measured 2026-12-13 with `eth_estimateGas` against mainnet at block 26,623,749,
with the seven constructor arguments above and this tree's compiled bytecode:

| Quantity | Value |
| --- | --- |
| Deploy gas (measured) | 1,176,570 |
| Base fee at that block | 0.06124679 gwei |
| Gas price at that block | 0.061253805 gwei |
| Cost at that gas price | 0.0000720694 ETH ≈ 0.11 USD |
| Cost with a 1 gwei tip (1.0612 gwei) | 0.00124863 ETH ≈ 1.84 USD |
| Cost with a 2 gwei tip (2.0612 gwei) | 0.00242520 ETH ≈ 3.57 USD |
| Chain floor enforced by the deploy | 0.01 ETH |

USD uses the Aave oracle WETH price, 1,474.38 USD, read the same day. The floor
survives a fee spike to roughly 8 gwei.

## What the deploy leaves behind

One transaction, from the deployer. The script prints and verifies:

| Item | Value |
| --- | --- |
| Contract address | printed as `FLASH_LIQUIDATOR=<address>` |
| `owner()` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, immutable, read back from chain |
| `operator()` | `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`, read back from chain |
| `paused()` | `false` |
| `vault()`, `pool()`, `router()`, `oracle()` | the four addresses above, read back from chain |
| `minProfitBps()` | `10` |
| Profit destination | the owner, inside the same transaction as each liquidation |

There is no second transaction: both roles arrive with the constructor, and no
`setOperator` call is needed. The deploy key holds neither role, and the script
prints which role it holds so that can never be assumed.

## Ownership plan

1. The cold owner owns the contract from its first block. There is no transfer
   function.
2. The hot keeper may liquidate; it can never receive or redirect a wei.
3. Profit is transferred to the owner inside each liquidation. The contract holds
   nothing between transactions.
4. The owner alone can pause, rotate the operator, or rescue dust sent by
   mistake. The pause blocks the owner too, by design.
5. After the deploy, verify: `owner` is the cold address, `operator` is the
   keeper, `paused` is false, and the four wiring getters match the table above.

## Rollback

The contract is not a proxy and has no upgrade path. There is nothing to roll
back to, so rollback means stopping it and abandoning the address:

| Step | Command (signed on the owner device) | Effect |
| --- | --- | --- |
| 1. Pause | `cast send <contract> "setPaused(bool)" true --rpc-url <mainnet RPC> --keystore <owner-keystore> --password <owner-password-file>` | Every liquidation reverts, for the owner and the operator |
| 2. Revoke the keeper | `cast send <contract> "setOperator(address)" <the zero address> --keystore <owner-keystore> --password <owner-password-file>` | The hot key can no longer call `liquidate` |
| 3. Recover dust | `cast send <contract> "rescueToken(address,address,uint256)" <token> <owner> <amount> --keystore <owner-keystore> --password <owner-password-file>` | Only for tokens sent to the contract by mistake |
| 4. Record | Write the transactions and the reason into the run log | The pause cannot be forgotten |

Pause first, then revoke: a pause is reversible, a revoked operator needs a new
`setOperator`. If the owner key is lost the contract cannot be paused or revoked,
and the operator key must never be used again — which is why the owner is cold
and the operator is not. Nothing is lost by abandoning the address: it holds no
balance between transactions.

## Before the command is run

```bash
npm run verify                 # types, tests, every gate
npm run verify:chains          # every address of every chain, read on chain
npm run preflight              # config, keys, policy, sanctions, funding, roles, audit chain
```

`npm run verify:chains` must print `VERIFIED ethereum` and `VERIFIED base`. A
suite that cannot run reports FAILED with the reason; a skip is not a pass.

## Never

- Put a key, a keystore password or a seed phrase in this file, a command line, a
  commit or a chat message.
- Sign the deploy with the cold owner key, or keep the owner keystore on the host
  that runs the keeper.
- Leave `DEPLOY_KEY` or the deployer keystore in the environment after the
  deploy.
- Run a mainnet keeper before `src/config.ts` is chain-aware.
