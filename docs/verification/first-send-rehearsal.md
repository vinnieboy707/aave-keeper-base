# First-send rehearsal — 2026-12-19

This is the result of `npm run rehearse:first-send`
(`scripts/rehearse-first-send.ts`) on the first-send rehearsal branch, and the
plan for running it against a real local mainnet fork.

## Result

- **Read time.** 2026-12-19 11:58:37 UTC (03:58:37 PST) to 11:58:38 UTC
  (03:58:38 PST). Source: local UTC and America/Los_Angeles clocks around the
  command and its captured output on the host.
- **Fork configuration.** `MAINNET_FORK_RPC_URL` was **unset** at
  11:58:37 UTC (03:58:37 PST), checked in the shell environment. No fork RPC is
  configured.
- **Command.** `npm run rehearse:first-send` with `PRIVATE_KEY`, `OWNER_KEY`,
  `DEPLOY_KEY`, `KEYSTORE_FILE`, `KEYSTORE_PASSWORD` and
  `KEYSTORE_PASSWORD_FILE` unset. Source: local shell command on the branch
  whose base is `c6c2486` (`docs: audit Cloud Brain money and key guards`).
- **Exit code.** `1` (recorded at 11:58:38 UTC / 03:58:38 PST).
- **Output:**

```text
================================================================
FIRST-SEND REHEARSAL — LOCAL MAINNET FORK ONLY
THIS SCRIPT SENDS NOTHING ON MAINNET. It signs nothing and broadcasts nothing on mainnet.
One simulated liquidation runs on a local anvil fork of Ethereum mainnet.
================================================================
REFUSED: FORK_RPC_UNSET — MAINNET_FORK_RPC_URL is not set. The first-send rehearsal needs a mainnet fork RPC; this is a refusal, not a pass. Set MAINNET_FORK_RPC_URL=https://ethereum-rpc.publicnode.com and run again.
```

**Outcome: REFUSED, not a pass.** No anvil fork started, no liquidation was
simulated, no transaction was sent on mainnet or on a fork, no key was read,
and no database row was written. The rehearsal refuses until a fork RPC is
configured.

## Offline proof

The focused test suite was run at 2026-12-19 12:01:34 UTC (04:01:34 PST) to
12:01:37 UTC (04:01:37 PST):

```bash
node --import tsx --test tests/first-send-rehearsal.test.ts
```

Result: 4 tests, 4 pass, 0 fail, duration 2394 ms, exit 0. Source:
`tests/first-send-rehearsal.test.ts` output on the branch. The suite covers:

- the live contract `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, chain 1, owner
  `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` and operator
  `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`;
- the pass path: the no-mainnet-send banner, gas cost, bonus, floor
  (gas (zero line)) and net;
- every refusal path, each proved by copying a valid input to a scratch file,
  breaking one field, and requiring exit 1, the named refusal code, no
  `REHEARSAL PASSED`, and no later stage:
  `FORK_RPC_UNSET`, `FORK_RPC_INVALID`, `FORK_BLOCK_INVALID`,
  `FORK_START_FAILED`, `FORK_NOT_LOCAL`, `READINESS_REFUSED`,
  `FORK_READ_FAILED`, `FORK_CHAIN_REFUSED`, `CONTRACT_MISSING`,
  `CONTRACT_STATE_REFUSED`, `NO_LIQUIDATABLE_ACCOUNT`, `NO_SWAP_PATH`,
  `PATH_NOT_ALLOWED`, `SIMULATION_REVERTED`, `LIQUIDATION_REVERTED`,
  `NO_LIQUIDATED_EVENT`, `OWNER_NOT_PAID`, `CONTRACT_BALANCE_NOT_EMPTY`,
  `PROFIT_NOT_POSITIVE`, `BONUS_NOT_POSITIVE`, `FLOOR_POLICY_REFUSED` and
  `NET_BELOW_FLOOR`;
- a subprocess run of `scripts/rehearse-first-send.ts` with
  `MAINNET_FORK_RPC_URL` deleted: banner, `REFUSED: FORK_RPC_UNSET`, exit 1,
  no pass.

## Verification run

`npm run verify` exited `0` from 2026-12-19 12:04:35 UTC (04:04:35 PST) to
12:10:52 UTC (04:10:52 PST). Source: captured `npm run verify` output on the
branch. Results: unit 1833 pass, 0 fail; relay 15 pass, 0 fail; balance 16
pass, 0 fail; Forge contract 66 pass, 0 failed; audit 80 pass, 0 failed;
strict OK with 0 problems and 201 reviewed degradations; fleet PASS 8 of 8.
An earlier verify run ended at 12:04:07 UTC (04:04:07 PST) with exit 1, failing
only on a stale `data/api-map.json`; `npm run integrity:sync` refreshed the map
and the rerun passed.

## Fork test plan

### Preconditions

1. `anvil` is installed (the script checks `~/.foundry/bin/anvil`, then `PATH`).
2. `MAINNET_FORK_RPC_URL` is an `https://` Ethereum mainnet RPC URL. Optional:
   `MAINNET_FORK_BLOCK` (positive whole block; default is the upstream head) and
   `MAINNET_FORK_PORT` (default `8548`).
3. The phone signer is present for `scripts/preflight.ts`: the same
   `KEYSTORE_FILE` + password (preferred) or `PRIVATE_KEY` the phone uses, plus
   the alert settings `mainnetPreflightEnv` supplies. The script never prints a
   key; it only runs preflight and reads the readiness result.
4. `policy.json` sets `minProfitOverGasUsd` to `0` (loaded through
   `loadPolicy()`); net after gas must be above zero (m321 removed the positive
   floor).

### Run

```bash
MAINNET_FORK_RPC_URL=https://ethereum-rpc.publicnode.com npm run rehearse:first-send
```

The script prints the banner first, then works through these stages. Any
failure prints `REFUSED: <CODE> — <reason>` and exits 1.

1. **Fork start.** Start `anvil --fork-url $MAINNET_FORK_RPC_URL --chain-id 1`
   on `127.0.0.1:$MAINNET_FORK_PORT`. Refuse on invalid or missing URL
   (`FORK_RPC_UNSET`, `FORK_RPC_INVALID`), invalid block
   (`FORK_BLOCK_INVALID`), failed start or wrong local chain id
   (`FORK_START_FAILED`). Refuse any send target that is not local
   (`FORK_NOT_LOCAL`).
2. **Readiness.** Run `scripts/preflight.ts` against the local fork with
   `mainnetPreflightEnv` and the phone signer variables. Pass only on exit 0
   and `READINESS: PASS 40/40` with 0 skipped from `parseReadiness`; print
   every FAIL/WARN line; refuse (`READINESS_REFUSED`) on any failed check.
3. **Fork identity.** Read chain id, block, code at
   `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`, `owner()`, `operator()` and
   `paused()`. Refuse wrong chain (`FORK_CHAIN_REFUSED`), missing code
   (`CONTRACT_MISSING`), paused contract or wrong owner/operator
   (`CONTRACT_STATE_REFUSED`), or a failed read (`FORK_READ_FAILED`).
4. **Prepare one liquidation.** Read `data/liquidation-scout/watchlist.json`
   accounts through Aave `getUserAccountData`; prefer an account already below
   health factor 1.00, otherwise the largest-debt account over $1,000,000;
   accrue interest one day at a time for up to 120 days with
   `evm_setNextBlockTimestamp` + `evm_mine` until health factor is below 1.00.
   Read reserves, pick the largest collateral and debt reserves, build the
   allowed Uniswap path with `planChainPaths`, confirm `allowedPath` on the
   contract, take the 50% close factor and encode `liquidate`. Refuse no
   liquidatable account or zero debt (`NO_LIQUIDATABLE_ACCOUNT`), no path
   (`NO_SWAP_PATH`), a path the contract does not allow (`PATH_NOT_ALLOWED`) or
   a read failure (`FORK_READ_FAILED`).
5. **Simulate.** `eth_call` the encoded `liquidate` from the contract operator
   on the local fork. Refuse on revert (`SIMULATION_REVERTED`); nothing is sent
   yet.
6. **Execute on the local fork only.** Impersonate the operator on the local
   anvil node, fund it on the local fork, send the same calldata with
   `eth_sendTransaction` to `127.0.0.1`, wait for the receipt. Refuse a
   reverted or failed transaction (`LIQUIDATION_REVERTED`), a missing
   `Liquidated` event (`NO_LIQUIDATED_EVENT`), owner token delta not equal to
   the event profit (`OWNER_NOT_PAID`), a non-zero contract balance
   (`CONTRACT_BALANCE_NOT_EMPTY`), or a non-positive profit or bonus
   (`PROFIT_NOT_POSITIVE`, `BONUS_NOT_POSITIVE`).
7. **Gas, bonus, floor and net.** Read Aave oracle prices for the collateral,
   debt and WETH. In exact 8-decimal USD integers (no floats): bonus =
   collateral seized value - debt covered value; gas cost USD =
   `gasUsed * effectiveGasPrice * ETH price / 1e18`; profit USD = event profit
   at the debt price; floor = gas cost USD + policy margin (0 USD since m321;
   net after gas must be above zero); net = profit - gas. Print
   gas cost, bonus, floor and net with the local fork block as source and the
   read time in UTC and PST. Refuse a policy or price read failure
   (`FLOOR_POLICY_REFUSED`) and any net below the floor (`NET_BELOW_FLOOR`).
8. **Pass.** Print `REHEARSAL PASSED` only when every stage above passed, stop
   the local anvil process, and exit 0. The script sends nothing on mainnet at
   any stage.

### What is not proved yet

A real fork run was not executed because `MAINNET_FORK_RPC_URL` is unset (and
the phone signer is not loaded on this host). The full fork path, including
the real preflight `READINESS: PASS 40/40`, the reserve reads, the interest
accrual, the simulated liquidation and the receipt decode, is wired in
`scripts/rehearse-first-send.ts` and exercised with injected fakes in
`tests/first-send-rehearsal.test.ts`, but it has not yet run against a real
anvil fork.
