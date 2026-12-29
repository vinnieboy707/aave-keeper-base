# Ethereum mainnet deploy

[← docs map](INDEX.md)

Preparation only. This page states exactly how a mainnet `FlashLiquidator` would
be deployed, what it would cost today, what it leaves behind, and how it would be
undone. **No mainnet deploy has happened, and no key was read, used or written to
prepare this page.**

Two addresses, two jobs, no overlap:

| Role | Address | Signs | Pays gas | Owns the contract | Receives profit |
| --- | --- | --- | --- | --- | --- |
| Deployer | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | The deploy, once | Yes | No | No |
| Owner (cold) | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` | Pause, roles, rescue | No | Yes, immutable | Yes |
| Operator (hot keeper) | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` | Liquidations only | Its own budget | No | Never |

At deploy, the deployer (`0x7e0E…350f`) was also the operator constructor
argument. On 2026-12-16 the owner rotated `operator()` to `0x7e0E…350f` in tx
`0xd7aa7d01ef7e26aa02c3c3743e1a1138f58191420f513fda3865ddfc1b1dc2c5`; the
pre-rotation operator was `0xB2B3…13A0`. The hot key must match `operator()`.
The owner is a separate cold wallet. The key that pays gas owns nothing, and the
owner's key never has to exist on the deploy host.

`0xc873fEcbd354f5A56E00E710B90EF4201db2448d` is **not** a deployer: it is the
Camelot V2 router on Arbitrum (14,739 bytes of code there), it has no code and no
nonce on chain 1, and the 1.79 ETH it holds on chain 1 is a wrong-chain deposit
that nobody can sign for. An earlier draft of this page named it. It is named
here only to say that.

## What is ready, and what is not

| Item | State |
| --- | --- |
| Chain entry for chain 1 (`src/chains.ts`) | Ready; every address read on chain |
| Chain-aware deploy with six guards | Ready; each guard has a test and a mutation |
| Mainnet fork liquidation | **Run and passed** on the universal contract: `contracts/test/UniversalLiquidation.fork.t.sol` 1 test (real Balancer V2 loan, real SwapRouter02 V3 swap, profit to owner) and `contracts/test/LenderConformanceMainnet.fork.t.sol` 19 tests, host `ethereum-rpc.publicnode.com`, read 2026-12-28 05:19 PST. The live 7,678-byte contract is not replaced until the deploy runs |
| Deployer key and funding | **Ready**: `0.00688166998509984` ETH against a `0.005` ETH floor (chain read 2026-12-27 05:07 PST; the owner approved the floor on 2026-12-13) |
| Owner key | Not on this host, and not needed for the deploy |
| Keeper on chain 1 | **Dry run verified on 2026-12-16** (231 passes before the Supply/price fixes; 18 passes at 13:12Z on the fixed code, no sends); live not yet run; preflight is `FAIL 39/40` with only `keeper funded` failing |
| Source verification on mainnet | **Ready to submit**: two packs in [docs/verification/ETHERSCAN.md](verification/ETHERSCAN.md) — the live 7,678-byte contract (old args, `minProfitBps` 10) and the new universal build (`flash-liquidator-universal.standard-input.json`, args with `minProfitBps` 1, keyless `check-universal-source.mjs`, exact curl and forge steps). Nothing has been submitted and no key was used |

The deploy is done and the keeper has run a dry pass on chain 1: 231 passes on
2026-12-16, no sends, and 18 more at 13:12Z on the fixed code with a clean
SIGTERM stop. **No live pass or send has happened on chain 1.** Two things are
still missing for a live keeper: the operator wallet is below the `0.005` ETH
floor, and the fork suite covers Base only. The alert channel is confirmed on the
phone: ntfy delivered the channel checks and the `keeper started in dry run`
alert on 2026-12-16. The [running section](#running-the-keeper-on-mainnet) below
has the exact commands, and the readiness command signs nothing.

## The addresses, and the read that identified each

Read on 2026-12-13 with `npm run verify:chains -- ethereum`, against
`https://ethereum-rpc.publicnode.com` (the endpoint answered chain id `1`).

| Role | Address | Read that identified it |
| --- | --- | --- |
| Aave V3 Pool | `0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2` | `getReservesList()` includes USDC `0xA0b86991…b48` |
| Aave PoolAddressesProvider | `0x2f39d218133AFaB8F2B819B1066c7E434Ad94E9e` | `getPool()` is the pool above, `getPriceOracle()` is the oracle above, and `getPoolDataProvider()` is the data provider below |
| AaveProtocolDataProvider (`DATA_PROVIDER`) | `0x0a16f2FCC0D44FaE41cc54e079281D84A363bECD` | `getPoolDataProvider()` on the provider above is this address; it answers `getUserReserveData` and `getReserveConfigurationData` for the keeper (read 2026-12-16) |
| AaveOracle | `0x54586bE62E3c3580375aE3723C145253060Ca0C2` | `ADDRESSES_PROVIDER()` is the provider above, `getPool()` is the pool, and `getAssetPrice(USDC) = 99996907` (0.99996907 USD at 8 decimals) |
| Balancer V2 Vault | `0xBA12222222228d8Ba445958a75a0704d566BF2C8` | `getProtocolFeesCollector() = 0xce886865…f9F` |
| Uniswap V3 SwapRouter02 | `0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45` | `WETH9() = 0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` |
| Uniswap V3 Factory (`SWAP_FACTORY`) | `0x1F98431c8aD98523631AE4a59f267346ea31F984` | `feeAmountTickSpacing(500) = 10`, so the 0.05% tier the keeper routes through is enabled |
| FlashLiquidator (`FLASH_LIQUIDATOR`) | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | `owner() = 0xbdf5…407a`, `operator() = 0x7e0E…350f` after the 2026-12-16 rotation (tx `0xd7aa7d01…c2c5`), and its `pool()`, `router()`, `vault()` and `oracle()` are the addresses above |
| WETH | `0xC02aaA39b223FE8D0A0e5C4F27eAD9083C756Cc2` | `symbol() = WETH`, `decimals() = 18` |
| USDC | `0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48` | `symbol() = USDC`, `decimals() = 6` |

A wrong address throws instead of passing. Re-run the check with
`npm run verify:chains -- ethereum`.

The three wallets, read on chain 1 at block 26,623,887:

| Wallet | Code on chain 1 | ETH | Nonce |
| --- | --- | --- | --- |
| Deployer / operator `0x7e0E…350f` | none | 0.00672103 | 0 |
| Owner `0xbdf5…407a` | none | 0.000280073 | 2 |
| `0xc873…448d` (the router) | none | 1.793440925 | 0 |

## The exact command

The one deploy process starts with `npm run deploy:gate`, which starts five agents and requires all five passes: `npm run verify` exit 0, a fresh read-only real-state proof, a fresh `public.completed_stages` row (write its JSON to `state/deploy-gate-stage.json` with SQL `SELECT row_to_json(s) FROM public.completed_stages s WHERE id = <id>;` or set `DEPLOY_GATE_STAGE_JSON`) verified by id in `public.completed_stages` and no more than 30 minutes old, exact rollback lines in `docs/ROLLBACK.md`, and one deploy process wiring. The gate makes one read-only Supabase GET using `SUPABASE_URL` and a Supabase key, reads no deploy key, signs nothing and sends nothing; a missing file, unreadable JSON, unknown row id, stale proof or failed read exits non-zero with the exact next step. `npm run deploy:contract -- --confirm` runs the same gate before it reads the deploy key.

The keystore the command expects is the **deployer** keystore:
`/absolute/path/to/deployer-keystore.json`, with its password in
`/absolute/path/to/deployer-password.txt`. The decrypted address must be
`DEPLOYER_ADDRESS` (`0x7e0E…350f`), or the deploy refuses. Both files live on the
deploy host, mode 600, and are deleted afterwards.

Preflight only — reads, estimates, signs nothing:

```bash
CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com DEPLOY_KEYSTORE_FILE=/absolute/path/to/deployer-keystore.json DEPLOY_KEYSTORE_PASSWORD_FILE=/absolute/path/to/deployer-password.txt DEPLOYER_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a OPERATOR_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f npm run deploy:contract
```

The deploy itself — the same line with `-- --confirm`:

```bash
CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com DEPLOY_KEYSTORE_FILE=/absolute/path/to/deployer-keystore.json DEPLOY_KEYSTORE_PASSWORD_FILE=/absolute/path/to/deployer-password.txt DEPLOYER_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a OPERATOR_ADDRESS=0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f npm run deploy:contract -- --confirm
```

## Universal contract deploy

The multi-venue `RouteExecutor` is retired: the 18 flash-loan families and the
liquidation path now live in the same `FlashLiquidator` source, deployed with the
same seven constructor arguments by `npm run deploy:contract`. Per-chain settings
are owner setup calls after deploy. The ordered plan (constructor arguments,
`configureUniversal`, caps, swap targets, pools, the 16 built paths, operator,
explorer verification and the readiness re-run) is in
[UNIVERSAL-DEPLOY-PLAN.md](UNIVERSAL-DEPLOY-PLAN.md), and
`npm run deploy:universal -- --chain <ethereum|base|arbitrum>` prints it offline;
that plan tool reads no key and sends nothing.

## Explorers and verification

| What | Link |
| --- | --- |
| Mainnet FlashLiquidator on Etherscan | https://etherscan.io/address/0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa |
| Mainnet verification form | https://etherscan.io/verifyContract |
| Etherscan API key page | https://etherscan.io/myapikey |
| Base FlashLiquidator on Basescan | https://basescan.org/address/0xb157626af1AFC4438222895540Fad665D97C807d |
| Base verification form | https://basescan.org/verifyContract |
| Base Blockscout verify form | https://base.blockscout.com/contract-verification |
| Sourcify free verification UI | https://verify.sourcify.dev/ |

Etherscan V2 includes Ethereum mainnet (chain 1) on its free tier; Base (chain
8453) requires a paid Etherscan plan. The free workaround for Base is the
Basescan website form or Sourcify, both keyless. Blockscout's API is free on most
chains but Base API access is paid. `npm run verify:contract` uses the Base
Etherscan API and currently targets `FlashLiquidator`; mainnet verification uses
the Etherscan form or Sourcify after the deploy.

For this local command `CHAIN_ID` defaults to 8453 (Base). The CI deploy workflow
`.github/workflows/deploy.yml` defaults to `1` and to
`https://ethereum-rpc.publicnode.com`, the first host of the phone mainnet path;
`tests/keeper-command.test.ts` fails if those two defaults disagree. `RPC_URL`
may be any mainnet endpoint; the script reads its chain id first and refuses if
it is not 1. The raw `DEPLOY_KEY` fallback replaces the two keystore variables,
and must be deleted after the deploy.

## What the deploy refuses

| Guard | Refusal |
| --- | --- |
| RPC chain id | The endpoint must answer as `CHAIN_ID` |
| Deployer | The signing key must resolve to `DEPLOYER_ADDRESS`, checked before any estimate |
| Contract signer | The signing address must have no code on this chain: a contract address has no private key and can never sign |
| Zero address | No constructor address may be zero, including owner and operator |
| Constructor arguments | Owner, operator, vault, pool, router, oracle and `minProfitBps` must be the values this chain and this config name |
| Gas floor | The **signing** wallet must hold twice the deploy cost or `0.005` ETH, whichever is larger; the deploy cost is gas times the pinned `maxFeePerGas` from `estimateFeesPerGas`, and a failed fee estimate or balance read refuses loudly |

The gas guard reads the deployer's balance, not the owner's. The owner's balance
is printed and never judged: a funded owner must not make an empty deployer look
ready. The deploy send carries the pinned `maxFeePerGas` and
`maxPriorityFeePerGas` that the check used, so a fee rise cannot change what
was signed. Every guard is a pure function in `src/chains.ts`, tested in
`tests/chains.test.ts`, and `npm run test:mutation` deletes each one and requires
that test to fail.

## Gas estimate

### Current universal bytecode (next deploy)

Measured 2026-12-27 with `eth_estimateGas` against mainnet at block 26,721,856,
with the seven constructor arguments from `config/chains/ethereum.json`
(`minProfitBps` 1) and the then-current 48,886-byte artifact (now 48,674 B after the 2026-12-29 rule copy; the old estimate is a conservative bound and the deploy gate still takes a fresh read):

| Quantity | Value |
| --- | --- |
| Deploy gas (current universal bytecode, measured 2026-12-27) | 10,503,750 |
| Gas price used for the estimate | 53,983,232 wei (0.0540 gwei) |
| Expected cost at that gas price | 0.00056702637312 ETH ≈ $0.9016 |
| Send cap used in the 2026-12-27 preflight | `maxFeePerGas` 59,000,000 wei, gas limit 10,600,000, maximum 0.0006254 ETH ≈ $0.9945 |
| Chain floor enforced by the deploy | 0.005 ETH |
| Deployer balance | 0.00688166998509984 ETH, which clears the floor |
| 2026-12-28 17:22 PST preflight | max fee 0.0996–0.1229 gwei, cost 0.0010–0.0013 ETH ≈ $1.63–$2.02 |

USD uses the 2026-12-27 Aave oracle WETH price, $1,590.13, read the same day.
The initcode with the seven constructor arguments is 48,898 bytes (EIP-3860
limit 49,152 B, 254 B margin).

### Legacy 7,678-byte build (historical, 2026-12-13)

Measured 2026-12-13 with `eth_estimateGas` against mainnet at block 26,623,749,
with the seven constructor arguments of the older 7,678-byte build:

| Quantity | Value |
| --- | --- |
| Deploy gas (legacy 7,678-byte build, measured 2026-12-13) | 1,176,570 |
| Gas price used for the estimate | 0.0778 gwei |
| Cost at that gas price | 0.000091537146 ETH ≈ 0.13 USD |
| Twice the cost (the buffer) | 0.000183074292 ETH |
| Chain floor enforced by the deploy | 0.005 ETH |
| Deployer balance | 0.00672103 ETH, which cleared the floor |

USD used the Aave oracle WETH price, 1,474.38 USD, read that day. The floor
covered a fee spike of about 55x (at least 50x) at that older gas amount.

## The gas floor decision

The chain-1 floor was `0.01` ETH. It is `0.005` ETH, and **the owner approved
that cut on 2026-12-13**. The original decision used the legacy 7,678-byte
measurement:

| Fact | Value |
| --- | --- |
| Legacy deploy cost | 0.000091537146 ETH at 0.0778 gwei |
| Twice the legacy cost, the buffer the guard also requires | 0.000183074292 ETH |
| The floor now | 0.005 ETH, about 55 times (at least 50x) the legacy measured cost |
| The floor before | 0.01 ETH, about 109 times the legacy measured cost |
| The phone holds | 0.00688166998509984 ETH (2026-12-27 read), so it clears the floor |

No floor change was made in this task. For the current universal bytecode
(10,503,750 gas) the expected cost on 2026-12-27 was 0.000567 ETH, so the same
0.005 ETH floor is about 8.8x that expected cost, and about 4.0x the 0.00126 ETH
cost at the 0.12 gwei end of the 2026-12-28 preflight. The deploy guard still
refuses unless the signing wallet holds twice the current deploy cost or 0.005
ETH, whichever is larger. A different buffer is the owner's decision.

The deploy refuses the wallet below twice the deploy cost even when that is more
than the floor, so a fee spike is still caught. Top up if the balance falls under
the required floor; do not lower the floor without a new owner decision.

`tests/chains.test.ts` pins the value at 0.005 ETH and asserts that it covers at
least 50 times the legacy measured deploy cost. A later edit to the number fails
that test, so the change has to be taken as a new decision by the owner.

## What the deploy leaves behind

One transaction, from the deployer. The script prints and verifies:

| Item | Value |
| --- | --- |
| Contract address | printed as `FLASH_LIQUIDATOR=<address>` |
| `owner()` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, immutable, read back from chain |
| `operator()` | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` at deploy and after the 2026-12-16 owner rotation (tx `0xd7aa7d01ef7e26aa02c3c3743e1a1138f58191420f513fda3865ddfc1b1dc2c5`); the chain read `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` before the rotation on 2026-12-16 |
| `paused()` | `false` |
| `vault()`, `pool()`, `router()`, `oracle()` | the four addresses above, read back from chain |
| `minProfitBps()` | `1` (m355 live read 2026-12-25 11:54 PST at block 26,709,586; was 10) |
| Profit destination | the owner, inside the same transaction as each liquidation |

There is no second transaction: both roles arrive with the constructor, and no
`setOperator` call is needed. The deploy key holds the operator role and never the
owner role, and the script prints which role it holds.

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
| 3. Recover dust | `CHAIN_ID=1 npm run rescue:tokens -- --confirm` (dry run first: `--dry-run`; see [RESCUE.md](RESCUE.md)) | Only for tokens sent to the contract by mistake; recipient locked to the cold owner |
| 4. Record | Write the transactions and the reason into the run log | The pause cannot be forgotten |

Pause first, then revoke: a pause is reversible, a revoked operator needs a new
`setOperator`. If the owner key is lost the contract cannot be paused or revoked,
and the operator key must never be used again — which is why the owner is cold
and the operator is not. Nothing is lost by abandoning the address: it holds no
balance between transactions.

## Running the keeper on mainnet

Read on chain 1 on 2026-12-16 at block 26,641,587, with the read-only preflight
and allowlist checks:

| Item | Value |
| --- | --- |
| `FLASH_LIQUIDATOR` | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, 7,678 bytes, unpaused, `minProfitBps` 1 (m355 live read 2026-12-25 11:54 PST) |
| `owner()` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` |
| `operator()` | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` |
| Swap paths | 15 allowed, 0 pending; `USDbC → WETH, 0.05%` is Base only |
| Owner ETH | 0.000215287069389524 |
| Operator ETH | 0.000357754849609657, short 0.004642245150390343 of the 0.005 ETH floor |
| Preflight | `READINESS: FAIL 39/40`, only `keeper funded` fails |

That table is the 2026-12-16 read. m185 adds the mainnet-only
`weETH → WETH, 0.05%` label to `SWAP_PATHS` behind the off-by-default
`WEETH_DEEPER_POOL` flag; it is not allowed on chain 1 yet, so it is pending
until the owner allows it.

The dry run has run on chain 1: 231 passes on 2026-12-16, no sends, and 18 more
at 13:12Z on the fixed code. No live pass has run. Before a live start, fund the
operator to the `0.005` ETH floor. The ntfy alert channel is confirmed on the
phone, so a crash or a halt reaches it.

The key in the phone's secret store must be the key for `operator()`:
`0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. Any other key is refused at
start. Never put a key on a command line or in a file in this tree.

Install the phone command once with this line before any `keeper` command below
(see [TERMUX.md](TERMUX.md) and the tracked phone guide
[PHONE-COMPLETE-STEPS.md](PHONE-COMPLETE-STEPS.md)):

```bash
cd "$HOME/aave-keeper-base" && bash deploy/termux/install.sh
```

It bakes the measured mainnet env into `keeper start` and `keeper live`, so no
long env line is pasted again:

```bash
keeper status
keeper start
keeper logs
keeper stop
keeper live
```

`keeper status` is the read-only check: keeper process, chain and block, commit,
operator now vs expected, readiness and why live mode is blocked. `keeper start`
always runs the dry loop with `DRY_RUN=true` and writes `logs/keeper-dry.log`.
`keeper stop` sends SIGTERM and waits up to 2 minutes for the pass to finish,
the WebSocket RPC socket to close, and `state/keeper.lock` to be released; it
does not force-kill. `keeper live` runs the readiness check first (one ntfy
channel check) and refuses unless there is no `FAIL` row and the line is exactly
`READINESS: PASS 40/40 (policy <12 lowercase hex>)` and the operator is at or
above the `MIN_SIGNER_ETH` floor (default 0.005 ETH); only
then it starts `DRY_RUN=false` and writes `logs/keeper-live.log`. `keeper logs`
prints the last 30 lines of the newest log, or name `dry` / `live`.

`~/aave-keeper-base` is where the repo lives on the phone. `keeper` runs from
that checkout, so no `cd` is needed. The key is in none of these commands: the
phone holds it in its own secret file or keystore. The baked endpoints are the
measured mainnet ones; they override any Base list left in an older `.env`.
Public endpoints work for a read and can rate-limit `eth_getLogs` and WebSocket
under load. The command creates `logs/` before it starts the log.

What the keeper reads before its first pass:

| Check | Read | Refusal |
| --- | --- | --- |
| Chain | `eth_chainId` | Must answer `1`, or the start stops |
| Contract | `FLASH_LIQUIDATOR`, which defaults to this entry's `0xeD36…C0Fa` | A value from the other chain is refused, and both chains are named |
| Operator | `operator()` on the contract | The signing key must equal it; `OPERATOR_ADDRESS` is not trusted for this decision |

The operator check is the one that matters on a new chain. After the 2026-12-16
rotation the contract names `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`; a key
for any other address is refused before a pass, with both addresses printed.

Mainnet seals a block every 12 seconds. The baked phone env sets `POLL_MS=12000`
and `ORACLE_POLL_MS=12000`, so the timer path never polls faster than a block;
the head trigger still wakes a pass when a block arrives. `SWEEP_MS` stays at
60000. If an older clone's `.env` still has an active `RPC_URL=` Base list,
comment that line out: the explicit `RPC_URL` on these lines wins, and the kept
`.env` must not point chain 1 at Base. `SCAN_BLOCKS` defaults to 5,000 on chain
1, about 17 hours of Borrow logs. A live pass is still the first live test on
chain 1.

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
- Name an address as a signer without reading its code on the chain you will
  deploy to. A router, a pool or any other contract has no private key.
- Leave `DEPLOY_KEY` or the deployer keystore in the environment after the
  deploy.
- Run a mainnet keeper with a key that is not the contract's `operator()`, or with
  a `FLASH_LIQUIDATOR` copied from the other chain.

## Deploy attempt, 2026-12-28 (blocked before any transaction was built)

Read time: 2026-12-28 05:25 PST, chain 1 block 26,729,121 on
`ethereum-rpc.publicnode.com` and `mainnet.gateway.tenderly.co`.

| Gate / item | Fresh read | Result |
| --- | --- | --- |
| Env signing key | The key in `PRIVATE_KEY` derives `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` (address read only, 2026-12-28 05:10 PST) | **BLOCKED**: it is not the operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` |
| Deploy signer env | `DEPLOY_KEY`, `DEPLOYER_ADDRESS`, `OWNER_ADDRESS`, `OPERATOR_ADDRESS` are unset | **BLOCKED**: `scripts/deploy.ts` and `scripts/deploy-universal.ts` use the deploy signer (`DEPLOY_KEY`) and refuse the hot keeper key; the owner and operator constructor values come from config |
| Operator balance | `0.00688166998509984` ETH at block 26,729,121 on both hosts | Below a deploy: the measured deploy gas 10,503,750 (current universal bytecode) at the fresh 101.87 gwei gas price costs about `1.070` ETH (about `$1,700` at the 2026-12-27 Aave oracle WETH price of `$1,590.13`), above the `$1` ceiling and above the operator balance |
| Gas price | `101,868,905` wei (101.87 gwei) on both hosts | Above the policy 50 gwei ceiling; the deploy cost is over `$1` |
| Owner and operator constructor values | `config/chains/ethereum.json`: owner `0xbdf5…407a`, operator `0x7e0E…350f` | Match the task; the deploy key cannot sign for the operator |
| Transactions | None | No transaction was built, signed or sent; the `$150` stays untouched |

The deploy is blocked at that time by two env items: the env key was the old
operator `0xB2B3…13A0`, not the operator `0x7e0E…350f`, and the deploy signer
variables were not set. Both are Chenzo's key and secrets decision. After they
were set, the 2026-12-28 evening attempt below reached the gate; the deploy
guard still requires the wallet balance floor and a fresh cost read under the
chosen `DEPLOY_MAX_USD` ceiling. Nothing was worked around.

## Deploy attempt, 2026-12-28 17:22 PST — held before send

Chain 1 preflight with the then-current 48,886-byte artifact (now 48,674 B) and the seven mainnet
constructor arguments (`minProfitBps` 1). The deploy gate passed 5/5 with the
project secrets and the recorded completed-stage row.

| Gate / item | Fresh read | Result |
| --- | --- | --- |
| Deploy gas | `eth_estimateGas`: `10,503,750` for the 48,886-byte creation code plus 224 argument bytes (49,110 B initcode) | Expected cost 0.0010–0.0013 ETH ≈ $1.63–$2.02 at max fee 0.0996–0.1229 gwei |
| Wallet floor | Operator `0x7e0E…350f` balance `0.00688166998509984` ETH; required 0.005 ETH | Clears the floor |
| Cost guard | High end `$2.0211` against the recorded `DEPLOY_MAX_USD=2` | Refused once on cost; the owner had approved a ceiling up to `$2.10` |
| Owner order | Chenzo stopped the turn to complete the contract before deploying | **HELD** before send |
| Transaction | None built, signed or sent | No transaction was built, signed or sent from this task; no contract address, no tx hash and no new completed_stages row |

The held command (ready, do not run until the contract work is complete and the
owner gives the go):

```bash
SUPABASE_SERVICE_KEY="$SUPABASE_SERVICE_PRIVATE" CHAIN_ID=1 RPC_URL=https://ethereum-rpc.publicnode.com DEPLOY_MAX_USD=2.10 npm run deploy:contract -- --confirm
```
