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
| Operator (hot keeper) | `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` | Liquidations only | Its own budget | No | Never |

At deploy, the deployer (`0x7e0E…350f`) was also the operator constructor
argument. On 2026-12-16 the contract's `operator()` reads `0xB2B3…13A0`, so the
hot key must match that address. The owner is a separate cold wallet. The key
that pays gas owns nothing, and the owner's key never has to exist on the deploy
host.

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
| Mainnet fork liquidation | **Not run on this tree**: the fork suite covers Base; the chain entry above is what a mainnet fork test would use |
| Deployer key and funding | **Ready**: `0.00672103` ETH against a `0.005` ETH floor, approved by the owner on 2026-12-13 |
| Owner key | Not on this host, and not needed for the deploy |
| Keeper on chain 1 | **Dry run verified on 2026-12-16** (231 passes before the Supply/price fixes; 18 passes at 13:12Z on the fixed code, no sends); live not yet run; preflight is `FAIL 39/40` with only `keeper funded` failing |
| Source verification on mainnet | **Not ready**: `npm run verify:contract` targets Basescan |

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
| FlashLiquidator (`FLASH_LIQUIDATOR`) | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa` | `owner() = 0xbdf5…407a`, `operator() = 0xB2B3…13A0` (read 2026-12-16), and its `pool()`, `router()`, `vault()` and `oracle()` are the addresses above |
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

`CHAIN_ID` defaults to 8453 (Base). `RPC_URL` may be any mainnet endpoint; the
script reads its chain id first and refuses if it is not 1. The raw `DEPLOY_KEY`
fallback replaces the two keystore variables, and must be deleted after the
deploy.

## What the deploy refuses

| Guard | Refusal |
| --- | --- |
| RPC chain id | The endpoint must answer as `CHAIN_ID` |
| Deployer | The signing key must resolve to `DEPLOYER_ADDRESS`, checked before any estimate |
| Contract signer | The signing address must have no code on this chain: a contract address has no private key and can never sign |
| Zero address | No constructor address may be zero, including owner and operator |
| Constructor arguments | Owner, operator, vault, pool, router, oracle and `minProfitBps` must be the values this chain and this config name |
| Gas floor | The **signing** wallet must hold twice the deploy cost or `0.005` ETH, whichever is larger |

The gas guard reads the deployer's balance, not the owner's. The owner's balance
is printed and never judged: a funded owner must not make an empty deployer look
ready. Every guard is a pure function in `src/chains.ts`, tested in
`tests/chains.test.ts`, and `npm run test:mutation` deletes each one and requires
that test to fail.

## Gas estimate

Measured 2026-12-13 with `eth_estimateGas` against mainnet at block 26,623,749,
with the seven constructor arguments above and this tree's compiled bytecode:

| Quantity | Value |
| --- | --- |
| Deploy gas (measured) | 1,176,570 |
| Gas price used for the estimate | 0.0778 gwei |
| Cost at that gas price | 0.000091537146 ETH ≈ 0.13 USD |
| Twice the cost (the buffer) | 0.000183074292 ETH |
| Chain floor enforced by the deploy | 0.005 ETH |
| Deployer balance | 0.00672103 ETH, which clears the floor |

USD uses the Aave oracle WETH price, 1,474.38 USD, read the same day. The floor
covers a fee spike of about 50x at this gas amount.

## The gas floor decision

The chain-1 floor was `0.01` ETH. It is `0.005` ETH, and **the owner approved
that cut on 2026-12-13**. The measurement above is the whole argument:

| Fact | Value |
| --- | --- |
| The deploy costs | 0.000091537146 ETH at 0.0778 gwei |
| Twice the cost, the buffer the guard also requires | 0.000183074292 ETH |
| The floor now | 0.005 ETH, about 55 times the measured cost |
| The floor before | 0.01 ETH, about 109 times the measured cost |
| The phone holds | 0.00672103 ETH, so it clears the floor |
| Gas price at which twice the cost reaches 0.005 ETH | about 2.1 gwei |
| Gas price at which twice the cost reaches the phone's balance | about 2.8 gwei |

The floor answers one question: can this wallet pay for the deploy, with room for
a fee spike. It is a gas budget, not a safety line. At 0.005 ETH the answer is
yes, with about 50 times the measured cost in reserve. At 0.01 ETH it refused a
wallet that can pay today, and the top up that would fix it is another mainnet
transaction with its own fee and its own key handling.

The deploy refuses the wallet below twice the deploy cost even when that is more
than the floor, so a fee spike is still caught: above about 2.1 gwei the cost
rule takes over, and above about 2.8 gwei the phone no longer has enough.
Top up then; do not lower the floor.

`tests/chains.test.ts` pins the value at 0.005 ETH and asserts that it covers at
least 50 times the measured deploy cost. A later edit to the number fails that
test, so the change has to be taken as a new decision by the owner.

## What the deploy leaves behind

One transaction, from the deployer. The script prints and verifies:

| Item | Value |
| --- | --- |
| Contract address | printed as `FLASH_LIQUIDATOR=<address>` |
| `owner()` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`, immutable, read back from chain |
| `operator()` | `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f` at deploy; the chain read `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` on 2026-12-16 |
| `paused()` | `false` |
| `vault()`, `pool()`, `router()`, `oracle()` | the four addresses above, read back from chain |
| `minProfitBps()` | `10` |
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
| 3. Recover dust | `cast send <contract> "rescueToken(address,address,uint256)" <token> <owner> <amount> --keystore <owner-keystore> --password <owner-password-file>` | Only for tokens sent to the contract by mistake |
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
| `FLASH_LIQUIDATOR` | `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, 7,678 bytes, unpaused, `minProfitBps` 10 |
| `owner()` | `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` |
| `operator()` | `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` |
| Swap paths | 15 allowed, 0 pending; `USDbC → WETH, 0.05%` is Base only |
| Owner ETH | 0.000215287069389524 |
| Operator ETH | 0.000357754849609657, short 0.004642245150390343 of the 0.005 ETH floor |
| Preflight | `READINESS: FAIL 39/40`, only `keeper funded` fails |

The dry run has run on chain 1: 231 passes on 2026-12-16, no sends, and 18 more
at 13:12Z on the fixed code. No live pass has run. Before a live start, fund the
operator to the `0.005` ETH floor. The ntfy alert channel is confirmed on the
phone, so a crash or a halt reaches it.

The key in the phone's secret store must be the key for `operator()`:
`0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`. Any other key is refused at
start. Never put a key on a command line or in a file in this tree.

Read-only readiness check. It signs nothing, and `keys:check` sends one test
message on the alert channel:

```bash
cd "$HOME/aave-keeper-base" && CHAIN_ID=1 DRY_RUN=true RPC_URL=https://eth.drpc.org,https://rpc.flashbots.net,https://ethereum-rpc.publicnode.com WS_RPC_URL=wss://ethereum-rpc.publicnode.com OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a OPERATOR_ADDRESS=0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 ALERT_NTFY_URL=https://ntfy.sh ALERT_NTFY_TOPIC=chenzo-keeper-7f3a91bd npm run -s ready 2>&1 | tail -50
```

The last line must say `READINESS: PASS 40/40`. Do not start live before it does.

Dry run with the price hook and the poll values tested on 2026-12-16:

```bash
cd "$HOME/aave-keeper-base" && mkdir -p logs && CHAIN_ID=1 DRY_RUN=true RPC_URL=https://eth.drpc.org,https://rpc.flashbots.net,https://ethereum-rpc.publicnode.com WS_RPC_URL=wss://ethereum-rpc.publicnode.com POLL_MS=1000 ORACLE_POLL_MS=2000 SWEEP_MS=60000 OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a OPERATOR_ADDRESS=0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 ALERT_NTFY_URL=https://ntfy.sh ALERT_NTFY_TOPIC=chenzo-keeper-7f3a91bd nohup npm run dev > logs/keeper-dry.log 2>&1 &
```

Live loop, only after `READINESS: PASS 40/40`:

```bash
cd "$HOME/aave-keeper-base" && mkdir -p logs && CHAIN_ID=1 DRY_RUN=false RPC_URL=https://eth.drpc.org,https://rpc.flashbots.net,https://ethereum-rpc.publicnode.com WS_RPC_URL=wss://ethereum-rpc.publicnode.com POLL_MS=1000 ORACLE_POLL_MS=2000 SWEEP_MS=60000 OWNER_ADDRESS=0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a OPERATOR_ADDRESS=0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0 ALERT_NTFY_URL=https://ntfy.sh ALERT_NTFY_TOPIC=chenzo-keeper-7f3a91bd nohup npm run dev > logs/keeper-live.log 2>&1 &
```

Stop it with `pkill -f "src/index.ts"`. The keeper finishes the pass, closes its
WebSocket RPC socket, releases `state/keeper.lock`, and exits; wait until
`pgrep -af "src/index.ts"` prints nothing before starting it again. If a stop
cannot wait, `pkill -9 -f "src/index.ts"` is safe in dry run and the next start
takes over the dead pid's lock.

`~/aave-keeper-base` is where the repo lives on the phone; the `cd` stays in the
same line, for the reason in [TERMUX.md](TERMUX.md). The key is in none of these
lines: the phone holds it in its own secret file or keystore. The `RPC_URL` and
`WS_RPC_URL` values are the measured mainnet endpoints; they override any Base
list left in an older `.env`. Public endpoints work for a read and can
rate-limit `eth_getLogs` and WebSocket under load. The `mkdir -p logs` part
makes the log folder before the redirect, because git does not keep an empty
folder.

What the keeper reads before its first pass:

| Check | Read | Refusal |
| --- | --- | --- |
| Chain | `eth_chainId` | Must answer `1`, or the start stops |
| Contract | `FLASH_LIQUIDATOR`, which defaults to this entry's `0xeD36…C0Fa` | A value from the other chain is refused, and both chains are named |
| Operator | `operator()` on the contract | The signing key must equal it; `OPERATOR_ADDRESS` is not trusted for this decision |

The operator check is the one that matters on a new chain. On 2026-12-16 the
contract names `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`; a key for any other
address is refused before a pass, with both addresses printed.

Mainnet seals a block every 12 seconds, and the defaults for `POLL_MS`,
`ORACLE_POLL_MS` and `SWEEP_MS` are tuned for Base's 200 ms blocks, so the lines
above set them explicitly. If an older clone's `.env` still has an active
`RPC_URL=` Base list, comment that line out: the explicit `RPC_URL` on these
lines wins, and the kept `.env` must not point chain 1 at Base. `SCAN_BLOCKS` defaults to 5,000 on chain 1, about 17
hours of Borrow logs. A live pass is still the first live test on chain 1.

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
