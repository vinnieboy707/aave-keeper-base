[← docs map](INDEX.md)

# Ethereum mainnet deploy

Preparation only. This page states exactly how a mainnet `FlashLiquidator` would
be deployed, what it would cost today, what it leaves behind, and how it would be
undone. **No mainnet deploy has happened, and no key was read, used or written to
prepare this page.**

Two addresses, two jobs, no overlap:

| Role | Address | Signs | Pays gas | Owns the contract | Receives profit |
| --- | --- | --- | --- | --- | --- |
| Deployer | `0xc873fEcbd354f5A56E00E710B90EF4201db2448d` | The deploy, once | Yes | No | No |
| Owner (cold) | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | `setOperator`, pause, rescue | No | Yes, immutable | Yes |
| Operator (hot keeper) | `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` | Liquidations only | Its own budget | No | Never |

The contract takes its owner as the constructor's fourth argument, so the wallet
that pays gas owns nothing. Before that, `owner = msg.sender` forced the cold
owner to hold gas and sign from a networked host.

## What is ready, and what is not

| Item | State |
| --- | --- |
| Chain entry for chain 1 (`src/chains.ts`) | Ready; every address read on chain |
| Deploy script chain-aware, deployer/owner split | Ready; five guards, each with a test |
| Mainnet fork liquidation | Ready; a real borrower liquidated on a fork |
| Deployer key and funding | **Ready**: `1.793440925` ETH on mainnet against a `0.01` ETH floor |
| Owner key | Not on this host, and not needed for the deploy |
| Keeper on chain 1 | **Not ready**: data provider, oracle and Uniswap factory are absent from the chain entry, so `loadConfig` refuses a keeper on chain 1 |
| Source verification on mainnet | **Not ready**: `npm run verify:contract` targets Basescan |
| Contract review | **Needs a re-read**: the owner is now a constructor argument, so this is new bytecode |

A deploy is prepared. Running a keeper on mainnet is a separate change: it needs
the three runtime addresses above read on chain and added to `src/chains.ts`, and
the fee and scan settings re-measured for 12-second blocks.

## The addresses, and the read that identified each

Read on 2026-12-13 with `npm run verify:chains`, against
`https://ethereum-rpc.publicnode.com` (chain id answered `1`).

| Role | Address | Read that identified it |
| --- | --- | --- |
| Aave V3 Pool | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` | `getReserveData(USDC).aToken = 0x98C23E9d8f34FEFb1B7BD6a91B7FF122F4e16F5c` |
| Balancer V2 Vault | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` | `getProtocolFeesCollector() = 0xce88686553686DA562CE7Cea497CE749DA109f9F` |
| Uniswap V3 SwapRouter02 | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` | `WETH9() = 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` |
| WETH | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | `name() = Wrapped Ether`, `decimals() = 18` |
| USDC | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` | `symbol() = USDC`, `decimals() = 6` |

Re-run the check with `npm run verify:chains -- ethereum`; a wrong address
throws instead of passing.

## The exact command

The keystore the command expects is the **deployer** keystore, not the owner's:
`/absolute/path/to/deployer-keystore.json`, with its password in
`/absolute/path/to/deployer-password.txt`. The decrypted address must be
`DEPLOYER_ADDRESS` (`0xc873…448d`), or the deploy refuses. Both files live on the
host that runs the deploy, mode 600, and are deleted afterwards.

Preflight only — reads, estimates, signs nothing:

```
CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com DEPLOY_KEYSTORE_FILE=/absolute/path/to/deployer-keystore.json DEPLOY_KEYSTORE_PASSWORD_FILE=/absolute/path/to/deployer-password.txt DEPLOYER_ADDRESS=0xc873fEcbd354f5A56E00E710B90EF4201db2448d OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a OPERATOR_ADDRESS=0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 npm run deploy:contract
```

The deploy itself — the same line with `-- --confirm`:

```
CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com DEPLOY_KEYSTORE_FILE=/absolute/path/to/deployer-keystore.json DEPLOY_KEYSTORE_PASSWORD_FILE=/absolute/path/to/deployer-password.txt DEPLOYER_ADDRESS=0xc873fEcbd354f5A56E00E710B90EF4201db2448d OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a OPERATOR_ADDRESS=0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 npm run deploy:contract -- --confirm
```

`RPC_URL` may be any mainnet endpoint; the script reads its chain id first and
refuses if it is not 1. The raw `DEPLOY_KEY` fallback replaces the two keystore
variables, and must be deleted after the deploy.

## What the deploy refuses

| Guard | Refusal |
| --- | --- |
| RPC chain id | The endpoint must answer as chain 1 |
| Deployer | The signing key must resolve to `DEPLOYER_ADDRESS` |
| Zero address | No constructor address may be zero, including the owner |
| Constructor arguments | Vault, pool and router must be the chain-1 entry's own, and the fourth argument must be `OWNER_ADDRESS` |
| Gas floor | The **signing** wallet must hold `0.01` ETH, or twice this deploy's cost if larger |

The fifth guard reads the deployer's balance, not the owner's. The owner's
balance is printed and never judged: a funded owner must not make an empty
deployer look ready. Each guard is a pure function in `src/chains.ts` with its
own test in `tests/chains.test.ts`, and `npm run test:mutation` deletes each one
and requires that test to fail.

## Gas estimate

Measured 2026-12-13 with `eth_estimateGas` against mainnet at block 26,623,557,
with the four constructor arguments above and the same compiler settings as the
tests:

| Quantity | Value |
| --- | --- |
| Deploy gas (measured) | 1,175,672 |
| Base fee at that block | 0.062656722 gwei |
| Gas price at that block | 0.062663737 gwei |
| Cost at that gas price | 0.0000736720 ETH ≈ 0.11 USD |
| Cost with a 1 gwei tip (1.0627 gwei) | 0.00124934 ETH ≈ 1.84 USD |
| Cost with a 2 gwei tip (2.0627 gwei) | 0.00242500 ETH ≈ 3.57 USD |
| Buffered requirement (twice the cost) | 0.0025 ETH at a 1 gwei tip |
| Chain floor enforced by the deploy | 0.01 ETH |

USD uses the Aave oracle WETH price, 1,474.38 USD, read the same day. The floor
survives a fee spike to roughly 8 gwei.

For comparison, the mainnet fork test liquidated a real position in 1,961,768
gas.

## What the deploy leaves behind

One transaction, from the deployer. The script prints and verifies:

| Item | Value |
| --- | --- |
| Contract address | printed as `FLASH_LIQUIDATOR=<address>` |
| `owner()` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, immutable, read back from chain |
| `operator()` | the same cold owner, until the owner authorises the keeper |
| `paused()` | `false` |
| `vault()`, `pool()`, `router()` | the three chain-1 addresses above, read back from chain |
| Profit destination | the owner, inside the same transaction as each liquidation |

The deployer is not the owner, so it cannot call `setOperator`. The owner does
that, on the owner's device, in one transaction:

```
cast send <contract> "setOperator(address)" 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 --rpc-url <mainnet RPC> --keystore <owner-keystore> --password <owner-password-file>
```

Then run `npm run keys:check` and `npm run preflight` with `FLASH_LIQUIDATOR` set:
the on-chain owner and operator must match `OWNER_ADDRESS` and
`OPERATOR_ADDRESS`.

## Ownership plan

1. The cold owner is the constructor argument, so it owns the contract from its
   first block. The owner is immutable: there is no transfer function.
2. The hot keeper is authorised by the owner afterwards. It may liquidate; it
   can never receive or redirect a wei.
3. Profit from every liquidation is transferred to the owner inside the same
   transaction. The contract holds nothing between transactions.
4. The owner alone can pause, revoke the operator, or rescue dust sent by
   mistake. The pause blocks the owner too, by design.
5. After the operator is set, verify: `owner` is the cold address, `operator` is
   the keeper, `paused` is false, and `vault`, `pool` and `router` are the three
   addresses above.

## Rollback

The contract is not a proxy and has no upgrade path. There is nothing to roll
back to, so rollback means stopping it and abandoning the address:

| Step | Command (signed on the owner device) | Effect |
| --- | --- | --- |
| 1. Pause | `cast send <contract> "setPaused(bool)" true --rpc-url <mainnet RPC> --keystore <owner-keystore> --password <owner-password-file>` | Every liquidation reverts, for the owner and the operator |
| 2. Revoke the keeper | `cast send <contract> "setOperator(address)" 0x0000000000000000000000000000000000000000 --keystore <owner-keystore> --password <owner-password-file>` | The hot key can no longer call `liquidate` |
| 3. Recover dust | `cast send <contract> "rescueToken(address,address,uint256)" <token> <owner> <amount> --keystore <owner-keystore> --password <owner-password-file>` | Only for tokens sent to the contract by mistake |
| 4. Record | Write the transactions and the reason into the run log | The pause cannot be forgotten |

Pause first, then revoke: a pause is reversible, a revoked operator needs a new
`setOperator`. If the owner key is lost the contract cannot be paused or revoked,
and the operator key must never be used again — which is why the owner is cold
and the operator is not. Nothing is lost by abandoning the address: it holds no
balance between transactions.

## Before the command is run

```bash
npm run verify                 # types, unit tests, contract tests, every gate
npm run verify:chains          # every address of every chain, read on chain
npm run test:fork              # real mainnet liquidation on a fork
npm run ready                  # config, keys, policy, sanctions, funding, roles, audit chain
```

`npm run verify:chains` must print `VERIFIED ethereum` and `VERIFIED base`.
`npm run test:fork` must print `PASS: … liquidated a real mainnet borrower`. A
suite that cannot run reports FAILED with the reason; a skip is not a pass.

## Never

- Put a key, a keystore password or a seed phrase in this file, a command line, a
  commit or a chat message.
- Sign the deploy with the cold owner key, or keep the owner keystore on the host
  that runs the keeper.
- Leave `DEPLOY_KEY` or the deployer keystore in the environment after the
  deploy.
- Run a mainnet keeper before its data provider, oracle and Uniswap factory are
  read on chain and added to `src/chains.ts`.
