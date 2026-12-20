# m236 `check:spec` fix and example-address guard (2026-12-20)

[← docs map](../INDEX.md)

Reviewer: Freebuff for Chenzo (m236). This is read-only on money, docs and
check work. No transaction was signed or sent, no key or secret was read, and
no live Supabase write was made. All California times are America/Los_Angeles
(PST, UTC-8 on this date).

## 1. Failure on a clean worktree of current main

Command, in a detached worktree of `origin/main` at
`e6987bd` (`docs: complete m232 queue floor fix for q31 and env-layer check load`),
with only `node_modules` linked and after `npm run compile:contract` produced
`contracts/build` (that compile exited `0`):

```text
cd /tmp/m236-clean && npm run check:spec
```

Read time: 2026-12-20 09:47:42 PST (17:47:42 UTC). Exit code: `1`.

Full failure text:

```text
> aave-keeper-base@0.3.0 check:spec
> tsx scripts/spec-check.ts


1 spec drift problem(s):
- docs/READINESS-BLOCKERS.md:58 names 0x000000000000000000000000000000000000dEaD, which is not in spec/keeper.spec.json — add it there or fix the doc
```

The first attempt at 09:47:14 PST on the same clean worktree exited `1` before
the ABI comparison because the new worktree had no `contracts/build` artifact:
`spec-check: contracts/build/contracts_FlashLiquidator_sol_FlashLiquidator.abi is missing: run \`npm run compile:contract\` first.`
That was the missing build artifact, not the drift. After the compile, the
single drift above is the failure. It is the only `check:spec` problem on main.

## 2. What line 58 claims and what the sentence is for

`docs/READINESS-BLOCKERS.md` is the read-only map of the 5 failing rows in the
40-row readiness gate. Its introduction says where the output came from:

```text
Read-only map of the 5 failing rows in the readiness gate. The gate sits at
35 of 40, and these 5 rows block the first real liquidation. No key, secret,
phone command or transaction was used for this read.

Source of the live values: `scripts/preflight.ts` from the workspace at commit
`2d47523`, run with `CHAIN_ID=1`, `RPC_URL=https://ethereum-rpc.publicnode.com`,
`DRY_RUN=true`, the baked mainnet owner, operator and alert settings from
`mainnetPreflightEnv` in `src/finish-plan.mjs`, and all secret variables unset
with `env -i`. Read window: 2026-12-20 03:24:29 to 03:24:31 PST
(11:24:29 to 11:24:31 UTC). Exit code: `1`.
```

Line 58 is one line of the real readiness output in the `text` block under
`## Real readiness output`:

```text
PASS  owner can pay for a pause                   0.000182879385719561 ETH at 0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a
PASS  operator can pay for gas                    0.00688166998509984 ETH at 0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f
PASS  liquidate estimateGas from the operator     revert from the protocol step (execution reverted), not an authorisation refusal — the operator reaches liquidate
PASS  a stranger is refused by liquidate          NotOperator for 0x000000000000000000000000000000000000dEaD
PASS  cold deploy key removed                     DEPLOY_KEY is absent — no cold key in the keeper environment
PASS  contract wiring                             vault 0xBA12222222228d8Ba445958a75a0704d566BF2C8, pool 0x87870Bca3F3fD6335C3F4ce8392D69350B4fA4E2, router 0x68b3465833fb72A70ecDF485E0e4C7bD8665Fc45
```

Full sentence meaning: readiness row 36 (`a stranger is refused by liquidate`)
passes because a read-only `eth_call` to `liquidate` from
`0x000000000000000000000000000000000000dEaD` reverted with `NotOperator`. It is
not a keeper key, owner, operator, contract or dependency. `scripts/preflight.ts`
defines that address as `STRANGER` at line 84 with the comment
`An address with no role, to prove liquidate refuses everybody else.`, calls
`eth_call` with `{ from: STRANGER, to: contract, data }` at line 583 and passes
the revert to `strangerRefusalRow` (`src/readiness.ts:242`) at line 584. No key
is read and nothing is signed or sent.

## 3. The honest fix chosen, and why

Chosen: **a doc fix plus an explicit example-address marker in the gate.** The
doc line is true: it quotes real readiness output. The address is a deliberate
stranger probe, not one of ours, so it does not belong in
`spec/keeper.spec.json`. Adding it to the spec would widen the source of truth
with an address the keeper never uses, which the task forbids.

The fix does two things and leaves the spec untouched:

1. `docs/READINESS-BLOCKERS.md` keeps line 58 verbatim and adds one paragraph
   right after the output block:

   ```text
   The stranger address `0x000000000000000000000000000000000000dEaD` in the line `a stranger is refused by liquidate` is an example address, not ours. The
   readiness check calls `liquidate` from it with no key to prove the contract
   refuses a stranger with `NotOperator`. It is not a keeper key, contract or
   dependency, so it is not in `spec/keeper.spec.json`.
   ```

   The doc keeps its meaning: the output quote is unchanged, and the reader now
   learns what the address is for and why it is not a keeper address. `SPEC`
   still has zero occurrences of `0x000000000000000000000000000000000000dEaD`.

2. `checkAddresses` in `src/spec.ts` (rule 3 of `check:spec`) now exempts an
   unknown address only when the same document has a line that names that
   address and marks it with `example address` or `not our address`
   (`EXAMPLE_ADDRESS_MARKER = /\b(?:example address|not our address)\b/i`). The
   marker must name the address on that line, so an unmarked unknown address in
   the same document still fails. `tests/spec-check.test.ts` adds the failing
   and passing cases.

Rejected: **changing the spec.** The real keeper addresses in
`spec/keeper.spec.json` are checkable as follows (read on 2026-12-20 at
09:50 PST, `sha256 3491e7a6b2e9dd05d675b083791b3dda126db6e789882ba50b1c9d3ac36def74`,
`specVersion` 36):

- `deployments.mainnet.address`: `0xeD36Fb8eb38804bf3E9685aeEc9190E36BDeC0Fa`
  (live on chain 1), owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a`,
  operator `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`.
- `deployments.v4.address`: `0xb157626af1AFC4438222895540Fad665D97C807d`
  (Base, not live).
- `deployments.v3`: the superseded v3 contract (shortened `0xe6d017c3…0e2ee`;
  its full address is not repeated here because the `check:contract-address`
  guard forbids it outside allowed history files), operator
  `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`.
- `deployments.v2.address`: `0x931aD295eB52c2FBA8d54119849B07A2BC01E083`
  (superseded).
- `deployments.v1.address`: `0x1d8030e69E9f356e1c747D00C70371989D835f12`
  (superseded).
- `chain.contracts` (Base): Aave V3 Pool
  `0xA238Dd80C259a72e81d7e4664a9801593F98d1c5`, AaveProtocolDataProvider
  `0x2d8A3C5677189723C4cB8873CfC9C8976FDF38Ac`, AaveOracle
  `0x2Cc0Fc26eD4563A5ce5e8bdcfe1A2878676Ae156`, Uniswap SwapRouter02
  `0x2626664c2603336E57B271c5C0b26F421741e481`, Uniswap V3 factory
  `0x33128a8fC17869897dcE68Ed026d694621f6FDfD`, Balancer V2 Vault
  `0xBA12222222228d8Ba445958a75a0704d566BF2C8`, WETH
  `0x4200000000000000000000000000000000000006`, USDC
  `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913`.
- `docAddresses` holds the external, measured and historical addresses the docs
  may quote (zero address, Arbitrum and mainnet Aave/Uniswap entries, the
  measured liquidators, pool and provider addresses). The stranger address is
  not one of them and is not in the spec.

## 4. Fix proof: before failure and after pass

Bad state on the same clean worktree at 09:51:08 PST, with the new gate and the
original doc line:

- `npm run check:spec` exit `1`:
  `docs/READINESS-BLOCKERS.md:58 names 0x000000000000000000000000000000000000dEaD, which is not in spec/keeper.spec.json — add it there or fix the doc, or mark it as an example address, not ours`.

Good state at 09:51:08 PST, with the fixed doc and the new gate:

- `npm run check:spec` exit `0`:
  `spec OK: ABI matches the artifact (46 entries), 19 functions and 19 errors documented, 5 deployments, 12 doc claims, 11 providers (7 on Base, 4 not), 35 executor errors, 3 recorded claims, changelog at spec-version 36`.

The spec file is unchanged from main: `spec/keeper.spec.json` still has no
occurrence of `0x000000000000000000000000000000000000dEaD`.

## 5. Red then green proof of the example-address guard

All runs used the detached `/tmp/m236-clean` worktree of `origin/main` with the
three changed files copied in. No live service was called.

### 5.1 Deliberately broken copy: marker removed

- Break the copy at 09:51:08 PST: replace `is an example address, not ours` in
  the new note with filler text, leaving the address present but unmarked.
- `npm run check:spec` exit `1`, two problems:
  `docs/READINESS-BLOCKERS.md:58 names 0x000000000000000000000000000000000000dEaD, which is not in spec/keeper.spec.json ...`
  and the same for line 69 (the note line).
- Restore the real doc: `npm run check:spec` exit `0` (green at 09:51:08 PST).

### 5.2 Deliberately broken copy: unmarked unknown address added

- Break the copy at 09:51:08 PST: append
  `Unmarked probe 0x1111111111111111111111111111111111111111 here.` to the
  READINESS-BLOCKERS copy.
- `npm run check:spec` exit `1`:
  `docs/READINESS-BLOCKERS.md:288 names 0x1111111111111111111111111111111111111111, which is not in spec/keeper.spec.json ...`
- Restore the real doc: `npm run check:spec` exit `0` (green at 09:51:08 PST).

### 5.3 Red then green for the new tests

- Replace `src/spec.ts` in the copy with the main version (no marker support),
  keeping the new doc and tests:
  - `npm run check:spec` exit `1` with the line 58 and line 69 problems (old
    message has no marker hint).
  - `node --import tsx --test tests/spec-check.test.ts` exit `1`: 26 pass,
    3 fail. The failures are `passes every rule`,
    `accepts an unknown address the doc marks as an example address or not our address`
    and `still notices an unmarked unknown address in a doc that also marks an example`.
- Restore the new `src/spec.ts`:
  - `node --import tsx --test tests/spec-check.test.ts` exit `0`: 29 tests,
    29 pass, 0 fail.
  - `npm run check:spec` exit `0`.

The real tree is green: `npm run check:spec` exit `0` and the spec-check test
file exit `0` with 29 pass.

## 6. Whole check set on a clean worktree

Clean detached worktree `/tmp/m236-final` at the m236 tree before the final
note amend, `origin/main` plus m236, with only `node_modules` symlinked. `npm run compile:contract` exited `0`. Run window: 2026-12-20
09:56:27 to 09:57:11 PST. No sibling folder was present.

Related tests on the clean worktree, 16 files including `tests/spec-check.test.ts`
and the 15 m233 files:

- `node --import tsx --test tests/spec-check.test.ts tests/keeper-send-ledger.test.ts tests/fee-ledger.test.ts tests/attempt.test.ts tests/execute.test.ts tests/roll.test.ts tests/profit-floor.test.ts tests/debt-keeper.test.ts tests/keeper-webhook-wiring.test.ts tests/ledger.test.ts tests/keeper-command.test.ts tests/keeper-alive.test.ts tests/keeper-help.test.ts tests/keeper-repair.test.ts tests/hidden-prompt-refusal.test.ts tests/rollback-lines.test.ts`
  exit `0`: 232 tests, 232 pass, 0 fail, 24 suites. That is m233's 203 tests
  plus the 29 tests in `tests/spec-check.test.ts`.
- `node --import tsx --test tests/spec-check.test.ts` exit `0`: 29 tests,
  29 pass, 0 fail.

Each check below ran as `npm run <name>` in `/tmp/m236-final`. Exit codes:

| Check | Exit | Output note |
| --- | --- | --- |
| `typecheck` | 0 | types for src, scripts and tests |
| `check:spec` | 0 | `spec OK: ABI matches the artifact (46 entries), 19 functions and 19 errors documented, 5 deployments, 12 doc claims, 11 providers (7 on Base, 4 not), 35 executor errors, 3 recorded claims, changelog at spec-version 36` |
| `check:docs` | 0 | 77 documents |
| `check:index` | 0 | 127 entries, 49 audit/profit docs |
| `check:strict` | 0 | 215 files plus 158 test files, 205 reviewed degradations |
| `check:criticality` | 0 | 466 entries, 218 src edges, doc fresh |
| `check:layout` | 0 | root allowlisted, scripts reachable, README map and names index fresh |
| `check:commands` | 0 | 169 command blocks in 146 documents |
| `check:constants` | 0 | 16 claims in 4 documents |
| `check:status` | 0 | status check |
| `integrity` | 0 | 0 contradictions, 0 dead exports, 0 drift, 0 untested, live catalog not run |
| `check:agent-rules` | 0 | 5 rule files, 3 money folders |
| `check:rule-tests` | 0 | rule-test check |
| `check:loops` | 0 | loops check |
| `check:config` | 0 | config check |
| `check:controls` | 0 | controls check |
| `check:caps` | 0 | caps check |
| `check:security` | 0 | security hygiene OK with the 7 existing `package.json` caret-range warnings |
| `check:secrets` | 0 | secret check |
| `ledger:verify` | 0 | ledger check |
| `audit:verify` | 0 | audit chain check |
| `check:liquidation` | 0 | liquidation check |
| `check:workflows` | 0 | workflow check |
| `check:fleet` | 0 | fleet check |
| `check:contracts` | 0 | canonical contract check |
| `check:contract-address` | 0 | live v4 address only |
| `timeline -- --check` | 0 | timeline check |

This matches m233's clean-worktree check set, with one change: `check:spec` is
now exit `0` instead of exit `1`. `check:queue-floor` is a live-only read of
`public.queue_rows`; on the clean worktree it exited `1` with
`FAILED: missing SUPABASE_URL or NEXT_PUBLIC_SUPABASE_URL and a Supabase key ...`,
which is the intended keyless refusal, not a failure of this change.

Workspace-only failures from the untracked sibling folders in
`/workspace/chats/20542283addc5115a412e2dc` (`buffy-workspace/`,
`chronos-console/`, `honeycomb-mcp-server/`, `repo/`), not from tracked files:

| Check | Workspace exit | Clean worktree exit | Cause |
| --- | --- | --- | --- |
| `check:layout` | 1 | 0 | 4 unexpected top-level entries: the four siblings |
| `check:agent-rules` | 1 | 0 | 25 failures in sibling `AGENTS.md` files |
| `check:security` | 1 | 0 | sibling `chronos-console/ingest/chronos-console/test/gcpguard.test.cjs` |
| `check:contracts` | 1 | 0 | sibling `repo/` contracts and `repo/tests-audit` files |

All four exit `0` on the clean worktree. `check:spec` exits `0` in the
workspace too. The sibling folders were not touched, staged or committed.

One m236 check briefly failed on the clean worktree and was fixed before the
final tree: the audit quoted the full superseded v3 address in the address
list, and `check:contract-address`, `check:agent-rules` and `check:rule-tests`
exited `1` at 09:53:50 PST. The full v3 address was removed from this audit and
replaced by a shortened reference; the three checks then exited `0` on the
clean worktree.

## 7. Files changed

- `src/spec.ts`: rule 3 `checkAddresses` accepts an explicit example-address
  marker naming the address on the same line; the failure text names the marker.
- `tests/spec-check.test.ts`: two tests for the marked-example pass and the
  unmarked-unknown fail in a doc that also marks an example.
- `docs/READINESS-BLOCKERS.md`: one paragraph after the readiness output marking
  the stranger as an example address, not ours; the output quote is unchanged.
- `docs/audit/m236-check-spec-fix-2026-12-20.md`: this audit.
- `docs/INDEX.md`: this row.
- `docs/CHANGELOG.md`: the m236 entry.
- `data/api-map.json`, `docs/MAP.md`: refreshed by `npm run integrity:sync` after
  `src/spec.ts` changed.
- `OPEN-WORK.json`: the m236 item.
