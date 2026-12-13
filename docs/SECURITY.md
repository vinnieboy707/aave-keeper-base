# Security controls

This is the control matrix for a system that can lose real money. Every row
names a threat, the control that answers it, where that control lives, and the
evidence that it works. A row without evidence is a claim, so rows carry a test,
a check, or a named command — and the "Not covered" section at the bottom says
what this design does **not** do.

Run the whole gate with `npm run verify` (code, contract, chain evidence) and
`npm run ready` (deployment readiness).

## The repositories are public (12 December 2026)

Both repositories are public: this keeper and `chronos-console`. GitHub secret
scanning and push protection are on for both.

What that changes:

- A key that reaches a commit is public the moment it is pushed. Rotating the key is
  the only remedy; deleting the commit is not.
- Push protection refuses a push that carries a recognised secret. When it refuses,
  take the value out and rotate it. A bypass flag is not a fix.
- No document in this tree carries a key value. `check:secrets` and `check:security`
  scan every tracked file for one, `.env` stays git-ignored, and no key is passed on
  a command line.
- The threat that grows is reachability, not a new code path. The control matrix
  below is unchanged, and every row still names its evidence.

## The structural change: the hot key is no longer the owner

Before this change, the key that signs liquidations was also the contract
`owner`. One stolen key meant an attacker could deploy again, drain anything the
contract held, and keep every future profit. The contract now separates duties:

| Role | Who | Can | Cannot |
| --- | --- | --- | --- |
| `owner` (immutable) | Cold key / multisig | Receive 100% of profit, set/revoke the operator, pause/unpause, rescue dust | Be changed by anyone, including the operator |
| `operator` (revocable) | Hot keeper key | Start a liquidation | Receive profit, move funds, pause, change roles, rescue |
| anyone | — | Nothing | Call `liquidate`, `setOperator`, `setPaused`, `rescueToken` |

A compromised operator can waste its own gas and start liquidations that pay the
owner. It cannot redirect a cent, and the owner revokes it with one transaction.
`setPaused(true)` stops every liquidation, including the owner's. The contract
still holds no funds between transactions, and every failure reverts the whole
liquidation rather than leaving a partial state.

Evidence: the forge suite that `npm run test:contract` runs — `contracts/test`
plus the adversarial `tests-audit`, 123 test functions — including
`testOperatorLiquidatesAndProfitGoesToOwner`, `testOwnerCanRevokeOperator`,
`testPauseBlocksEveryCaller`, `testRoleChangesAreOwnerOnly`,
`testRescueTokenIsOwnerOnly`, plus repayment, minOut, third-party-callback,
adversarial-route, capped-cover, dust and zero-price cases. The fork-named cases
in the same suites (for example `testForkAavePremiumIsPulledAndNotApprovedAfterwards`)
need an archive-capable RPC and print SKIPPED without one.

## Control matrix

| # | Threat | Control | Where | Evidence |
| --- | --- | --- | --- | --- |
| 1 | Stolen keeper key moves funds | Operator role can only liquidate; profit goes to the immutable owner; revocation and pause are owner-only | `contracts/FlashLiquidator.sol` | `forge test`: operator/revoke/pause/rescue cases; fork suite |
| 2 | Keeper's own key is the owner, so theft is total | `preflight` fails `owner separated from keeper` and prints the exact deploy fix | `scripts/preflight.ts` | `npm run preflight` exits non-zero when `owner == signer` |
| 3 | A paused or mis-roled contract is used anyway | `keys:check` and `preflight` read `owner`, `operator`, `paused` on chain before any run | `scripts/keys-check.ts`, `scripts/preflight.ts` | Live reads; `FAIL … is paused by its owner` |
| 4 | Operator quietly widens its own limits | All money limits live in `policy.json` and are enforced in `src/policy.ts`; there is no runtime override path and no setter on the contract | `src/policy.ts`, `policy.json` | 30+ policy tests; digest printed every run |
| 5 | Someone edits the audit trail to hide a loss | Every line carries `seq`, `prev`, `hash`; the verifier names the first broken line | `src/policy.ts`, `scripts/audit-verify.ts` | `tests/audit-chain.test.ts`: edit, delete, reorder all detected |
| 6 | A pre-chain audit log is silently rewritten | Legacy logs are sealed: renamed, SHA-256 anchored as the first line of the new chain, never edited | `sealLegacyAudit`, `scripts/audit-seal.ts` | 2 seal tests; the 26 real legacy lines were sealed and the digest printed |
| 7 | Another local user reads the key | The project `.env` and `~/.config/aave-keeper/secrets.env` must be owner-only; creation is mode 600 and the gate repairs/rejects anything looser | `scripts/secrets.ts`, `insecureSecretFiles`, `scripts/security-check.mjs`, `scripts/secrets-check.ts` | Found a real 0644 `.env` on this host and fixed it; `preflight` and `check:secrets` now fail on it |
| 8 | A key is committed or pasted into source | `.env` git-ignored, tracked-file scan for key-shaped assignments, no key on any command line | `scripts/security-check.mjs` | Runs in `verify`; scans every tracked text file |
| 9 | A dependency is swapped for a malicious tarball | Lockfile v3 with an integrity hash for every direct dependency; CI installs with `npm ci` | `package-lock.json`, `.github/workflows/verify.yml` | `check:security` fails on a missing entry or hash |
| 10 | Money is sent on the wrong chain | Chain id must be 8453 in the CLI, deploy, preflight and keys check | `src/index.ts`, `scripts/*` | `keys:check` reports the chain per endpoint |
| 11 | A stale pre-signed transaction is replayed after the position recovers | Short TTL, `armedStillValid` re-checks health factor and debt against the deciding read, and the profit floor is owner-set contract state that the calldata cannot lower | `src/prepared.ts`, `contracts/FlashLiquidator.sol` | 16 prepared tests: TTL, recovery, debt shrink, interest tolerance |
| 12 | Gas is overpaid below the profit floor | The worst case — the whole gas limit at `maxFeePerGas` — must still clear `minNetProfitUsd`; the tip is capped by policy | `src/gas-bid.ts` | 20 bid tests including the measured Base tip range |
| 13 | A thin swap or a sandwich turns a win into a loss | `amountOutMinimum` is the loan plus the flash fee, so the swap may never return less than what is owed; the floor is then checked as **net profit measured after the swap** — `profit >= minProfitBps × covered / 10000` on the v2 contract (`0x931aD295eB52c2FBA8d54119849B07A2BC01E083`, superseded by v3 `0xe6d017c30898077a86fd299ed09e27a48070e2ee`), where v1 priced it from the seized collateral at 500 bps. A shortfall reverts the entire liquidation, and the swap carries a signed `deadline` the router enforces through `multicall` | `contracts/FlashLiquidator.sol` (v1 in this tree), v2 deployed from the audit tree | `testMinOutRevertRollsBackEverything`, `testAdversarialRouteCannotSkimTheBonus`, `testExpiredDeadlineIsRefused`, `testDeadlineReachesTheRouter`; `tests/market.test.ts` for the keeper-side skip |
| 14 | A profit is reported that never arrived | `verifyPayout` checks the `Liquidated` event **and** the balance delta on the contract's own `owner()`; a structural anomaly is a fault, a shortfall alerts without halting | `src/payout.ts`, `src/keeper.ts` | `tests/payout.test.ts`, `tests/payout-outcome.test.ts` |
| 15 | Runaway spending | Per-trade cap, daily repayment budget, cooldown, gas ceiling, consecutive-failure breaker, file kill switch | `src/policy.ts` | 30+ policy tests; state survives restarts |
| 16 | A liquidatable position is missed | Full sweep plus a hot watchlist, oracle fast path, pre-armed signature | `src/keeper.ts`, `src/oracle-feed.ts` | `oracle-feed`, `prepared`, `execute` suites |
| 17 | A losing liquidation looks profitable | Every debt/collateral pair is priced; the seize cap is checked against real collateral; a reserve read failure cannot look healthy | `src/market.ts` | 34 market tests incl. seize cap and all-reserves-fail |
| 18 | Liquidating for a sanctioned address | OFAC list, fail-closed if missing or empty, digest printed | `src/sanctions.ts` | 8 sanctions tests |
| 19 | Dust sent to the contract is lost forever | Owner-only `rescueToken` | `contracts/FlashLiquidator.sol` | `testRescueTokenIsOwnerOnly` |
| 20 | Silent failure | Alerts (validated channels), halt after N consecutive faults, every decision and outcome written to the chained audit log | `src/alerts.ts`, `src/policy.ts` | Alert tests; `audit:verify` |
| 21 | A third party drives the flash-loan callback with its own parameters | Balancer's `flashLoan` is permissionless, so `receiveFlashLoan` requires a one-shot hash set by `liquidate` and re-checks `paused` after clearing it | `contracts/FlashLiquidator.sol` | `testCallbackRejectsThirdPartyFlashLoan`, `testCallbackRejectsThirdPartyWhilePaused`, `testCallbackRechecksPausedMidFlight` |
| 22 | A critical file is edited without its test | Tiered criticality ledger: Tier 0/1 modules must be pinned by a test that imports them; dependency law forbids money code resting on runtime plumbing | `criticality.json`, `scripts/criticality-check.mjs` | `npm run check:criticality` fails on an untiered file, a stale entry, a pin that does not import its module, an illegal import and a stale generated block |

## Operating rules (these are controls, not suggestions)

1. **Deploy from the cold owner key.** Set `OPERATOR_ADDRESS` to the hot keeper
   before deploying. If `owner == keeper`, `preflight` fails that line and says
   what to change.
2. **Keep the secret files at mode 600.** `npm run env:init` repairs the project
   `.env` and `~/.config/aave-keeper/secrets.env`; `verify` fails if either stays
   readable by another local user.
3. **Verify the chain after every run that mattered:** `npm run audit:verify -- --require`.
   If it reports BROKEN or MISSING, everything from that line on is unproven — do
   not delete the file to make the check pass; seal it and investigate.
4. **Pause before touching the keeper on a live position:** owner sends
   `setPaused(true)`, do the work, then `setPaused(false)`.
5. **Rotate a keeper key with `setOperator`, not a redeploy.** The owner is
   immutable; only the operator address changes.
6. **Treat `policy.json` as a change-controlled document.** It is Tier 1: a
   widened limit is a money rule disabled. Review the diff and its digest.
7. **Run `npm run test:fork` with an archive-capable RPC before a live change to
   the contract or wiring.** It prints SKIPPED, never PASS, when no RPC is set.

## Not covered — read this before calling it bank grade

Honest limits, because the alternative is a false sense of safety:

- **Custody of the owner key.** This system cannot make a single EOA key safe. If
  the owner key is a plain wallet on a laptop, the separation above limits the
  damage from a *keeper* compromise, not from an *owner* compromise. Bank grade
  requires the owner to be a multisig or an HSM-backed signer, and that is a
  deployment decision outside this repo.
- **No independent audit and no formal verification.** The contract has a mock
  suite, 11 property-style tests and a live fork test; it has not been reviewed
  by a third party. That is the single largest remaining risk in a real-money
  deployment and no amount of internal testing substitutes for it.
- **No RPC quorum.** One endpoint answers each read, with a second as failover,
  not as a cross-check. A lying RPC could cause a wasted transaction or a missed
  position; it cannot redirect funds, because the contract pays the owner and the
  swap enforces `amountOutMinimum`.
- **Tamper *evidence*, not tamper *prevention*.** The audit chain detects edits
  and deletions inside the file; an attacker with write access can delete the
  whole file. Ship the sealed copies and the daily digests off-host.
- **Single process, single host.** No leader election, no HA. Two keepers racing
  each other is a cost problem, not a loss problem, but it is not prevented.
- **Oracle risk.** Prices come from Aave's oracle, the same source the protocol
  uses. A manipulated oracle affects both the keeper and Aave identically; the
  keeper does not add an independent price check.
- **The fork suite is a snapshot.** It proves wiring and a real flash loan at one
  Base block, not a full liquidation against a live unhealthy position.

## Dependency advisories

`npm audit` is reviewed, not obeyed. It is not part of the blocking gate,
because a transitive advisory inside a compiler cannot be fixed without changing
what is compiled.

Current state, 13 Dec 2026. `npm audit` reports `found 0 vulnerabilities`.

| Advisory | Path | Decision |
| --- | --- | --- |
| `ws` memory-exhaustion DoS ([GHSA-37g9-w4hg-h9qr](https://github.com/advisories/GHSA-37g9-w4hg-h9qr)), `ws` 8.0.0–8.22.2 | `viem` → `ws` | **Fixed** by a lockfile-only bump: `viem` 2.58.10 resolves `ws` 8.23.1 and no range in `package.json` changed. The keeper opens a socket only when `BASE_WS_RPC_URL` is set; HTTP failover is unaffected |
| `tmp` symlink write via the `dir` option ([GHSA-52f5-9888-hmc6](https://github.com/advisories/GHSA-52f5-9888-hmc6)), `tmp` ≤ 0.2.3 | `solc` 0.8.26 → `tmp` | **Fixed** by the override below: `tmp` 0.0.33 → 0.2.7 |
| `tmp` path traversal via `prefix` and `postfix` ([GHSA-ph9p-34f9-6g65](https://github.com/advisories/GHSA-ph9p-34f9-6g65)), `tmp` < 0.2.6 | `solc` 0.8.26 → `tmp` | **Fixed** by the override below: `tmp` 0.0.33 → 0.2.7 |
| `tmp` type-confusion bypass of `_assertPath` ([GHSA-7c78-jf6q-g5cm](https://github.com/advisories/GHSA-7c78-jf6q-g5cm)), `tmp` 0.2.6 only | `solc` 0.8.26 → `tmp` | **Fixed** by the override below: the pin is 0.2.7, not 0.2.6 |

The fix is one entry in `package.json`: `"overrides": { "tmp": "0.2.7" }`. It is
safe because the compiler does not change. `solc` stays pinned at 0.8.26, so the
deploy bytecode is byte-identical: `contracts_FlashLiquidator_sol_FlashLiquidator.bin`
keeps sha256 `c6db6423f2d2292699314ca32e8f8a41e02cead294bb223951028be49b07b2b7` and
`contracts_FlashLiquidator_sol_RouteExecutor.bin` keeps
`71b24be9c3748494c6f4091eb3b933ad4d25f738ea74afdc39d19c50ed4cd7e2`. Neither the
keeper nor the contract reaches `tmp`: the keeper's runtime dependencies are `viem`
and `pg`, and inside `solc` only `smtsolver.js` requires `tmp`, a path `solcjs` does
not take when it compiles `contracts/FlashLiquidator.sol`.

Never run `npm audit fix --force`: it would install a newer `solc` to satisfy a
dev-tool advisory, changing the contract compiler and the deploy bytecode as a side
effect. An `overrides` entry reaches the one package and leaves the compiler alone.

`npm install` on npm 11 may print an `install-scripts` prompt for `esbuild`
(tsx's binary fetch). That script is expected for this toolchain; do not
blanket-approve other packages without reading what their scripts do.
