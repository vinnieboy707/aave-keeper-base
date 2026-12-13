[← docs map](INDEX.md)

# Ethereum mainnet deploy

Preparation only. This page states exactly how a mainnet `FlashLiquidator` would
be deployed, what it would cost today, and how it would be undone. **No mainnet
deploy has happened, and no key was read, used or written to prepare this page.**

The reason it exists: until now the config carried one set of addresses under the
comment "Base mainnet", and a deploy against a mainnet RPC would have named Base
protocol addresses on chain 1 — a legal transaction, an immutable contract that
can never liquidate, and gas spent for nothing. That case is now a refusal, not a
runbook note.

## What is ready, and what is not

| Item | State |
| --- | --- |
| Chain entry for chain 1 (`src/chains.ts`) | Ready; every address read on chain |
| Deploy script chain-aware | Ready; four guards, each with a test |
| Mainnet fork liquidation | Ready; a real borrower liquidated on a fork |
| Owner key | Not present, and not needed to prepare this |
| Deployer funding | **Blocked**: the owner holds `0.000280073` ETH on mainnet, the chain floor is `0.01` ETH |
| Keeper on chain 1 | **Not ready**: data provider, oracle and Uniswap factory are absent from the chain entry, so `loadConfig` refuses a keeper on chain 1 |
| Source verification on mainnet | **Not ready**: `npm run verify:contract` targets Basescan |
| Contract audit | Unchanged: the previous review applies to the same source |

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

The pool address also reported 2,400 bytes of code at that block. Re-run the
check with `npm run verify:chains -- ethereum`; a wrong address throws instead of
passing.

## The exact command

Preflight only — reads, estimates, signs nothing:

```bash
CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com DEPLOY_KEYSTORE_FILE=<owner-keystore> DEPLOY_KEYSTORE_PASSWORD_FILE=<owner-password-file> OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a OPERATOR_ADDRESS=0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 npm run deploy:contract
```

The deploy itself — the same line with `-- --confirm`:

```bash
CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com DEPLOY_KEYSTORE_FILE=<owner-keystore> DEPLOY_KEYSTORE_PASSWORD_FILE=<owner-password-file> OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a OPERATOR_ADDRESS=0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 npm run deploy:contract -- --confirm
```

`RPC_URL` may be any mainnet endpoint; the script reads its chain id first and
refuses if it is not 1. Both keystore paths are on the owner's device; the raw
`DEPLOY_KEY` fallback works in place of the two keystore variables, and must be
deleted after the deploy.

## What the deploy refuses

| Guard | Refusal |
| --- | --- |
| RPC chain id | The endpoint must answer as chain 1 |
| Zero address | No constructor address may be zero |
| Constructor arguments | Vault, pool and router must be the chain-1 entry's own addresses |
| Gas floor | The deployer must hold `0.01` ETH on mainnet, or twice this deploy's cost if larger |

Each guard is a pure function in `src/chains.ts` with its own test in
`tests/chains.test.ts`, and `npm run test:mutation` deletes each one and requires
that test to fail.

## Gas estimate

Measured 2026-12-13 with `eth_estimateGas` against mainnet at block 26,623,504,
with the constructor arguments above and the same compiler settings as the tests:

| Quantity | Value |
| --- | --- |
| Deploy gas (measured) | 1,174,576 |
| Base fee at that block | 0.0619 gwei |
| Gas price at that block | 0.061913145 gwei |
| Cost at that gas price | 0.0000727 ETH ≈ 0.11 USD |
| Cost with a 1 gwei tip (1.062 gwei) | 0.0012473 ETH ≈ 1.84 USD |
| Cost with a 2 gwei tip (2.062 gwei) | 0.0024219 ETH ≈ 3.57 USD |
| Buffered requirement (twice the cost) | 0.0025 ETH at a 1 gwei tip |
| Chain floor enforced by the deploy | 0.01 ETH |

USD uses the Aave oracle WETH price at that block, 1,474.38 USD. The floor is
four times the 1 gwei cost: it survives a fee spike to roughly 8 gwei, which is
where mainnet sat during its busiest hours this year.

For comparison, the mainnet fork test liquidated a real position in 1,961,768
gas.

## Deployer address and funding

The deployer becomes the immutable owner, so the deployer key must be the cold
owner:

| Role | Address | Mainnet balance on 2026-12-13 |
| --- | --- | --- |
| Owner (deployer) | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | `0.000280073` ETH |
| Operator (hot keeper) | `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` | `0.000357755` ETH |

The owner balance is below the `0.01` ETH floor, so **the deploy is refused
today** with the guard-4 message. Send at least `0.0097` ETH to the owner address
on mainnet; the exact shortfall is printed by the refusal.

## Ownership plan

1. The cold owner key signs the deploy, so `owner` is the cold address from the
   first block. The owner is immutable: there is no transfer function.
2. In the same run the script calls `setOperator(OPERATOR_ADDRESS)` and reads it
   back. The hot keeper may liquidate; it can never receive or redirect a wei.
3. Profit from every liquidation is transferred to `owner` inside the same
   transaction. The contract holds nothing between transactions.
4. The owner alone can pause, revoke the operator, or rescue dust sent by
   mistake. The pause blocks the owner too, by design.
5. Verify after the deploy: `owner` equals the owner address, `operator` equals
   the keeper, `paused` is false, and `vault`, `pool` and `router` equal the three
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

Do the steps in that order: pause first, then revoke. A pause is reversible; a
revoked operator needs a new `setOperator`. If the owner key itself is lost, the
contract cannot be paused or revoked, and the operator key must be rotated out by
never using it again — which is why the owner is cold and the operator is not.

Nothing is lost by abandoning the address: it holds no balance between
transactions and has no funds of its own.

## Before the command is run

```bash
npm run verify                 # types, unit tests, contract tests, every gate
npm run verify:chains          # every address of every chain, read on chain
npm run test:fork              # real mainnet liquid liquidation on a fork
npm run ready                  # config, keys, policy, sanctions, funding, roles, audit chain
```

`npm run verify:chains` must print `VERIFIED ethereum` and
`VERIFIED base`. `npm run test:fork` must print
`PASS: … liquidated a real mainnet borrower`. A suite that cannot run reports
FAILED with the reason; a skip is not a pass.

## Never

- Put a key, a keystore password or a seed phrase in this file, a command line, a
  commit or a chat message.
- Deploy from a hot key. The deployer is the owner forever.
- Leave `DEPLOY_KEY` or the owner keystore in the environment the keeper runs in.
- Run a mainnet keeper before its data provider, oracle and Uniswap factory are
  read on chain and added to `src/chains.ts`.
