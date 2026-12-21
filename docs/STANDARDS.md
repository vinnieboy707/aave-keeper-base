# Standards conformance

[← docs map](INDEX.md)

Nine external sources were read on **6 Dec 2026**. This file records what each
one requires, where this tree meets it, and where it does not. It is a normative
claim about this repository: every "met" row names the file and the gate or test
that prove it, so a row that stops being true is a reviewable diff, not a
silent one.

The sources were ingested as **requirements**, not mirrored. Provider endpoint
shapes are exercised by the RPC probes in `npm run status` and the fork suite
rather than kept as a copied corpus; these nine are standards, vendor material
and commentary, and are cited instead of copied.

## The sources, and the weight each one carries

| Source | What it is | Weight here |
| --- | --- | --- |
| [BSSC Smart Contract Security Standard v2](https://specs.blockchainssc.org/scs/) | Five requirement domains: development, testing, deployment, operations, governance | **The only normative standard.** The matrix below follows its domains |
| [ethereum.org — anatomy of smart contracts](https://ethereum.org/developers/docs/smart-contracts/anatomy/) | Contract anatomy: state, functions, visibility, events, constructor | Guidance; used as a checklist |
| [Stellar — Solidity and Rust advanced concepts](https://developers.stellar.org/docs/learn/migrate/evm/solidity-and-rust-advanced-concepts) | EVM-to-Soroban mapping: storage, visibility, authorization | Guidance; mostly not applicable to Base |
| [Ethereum Stack Exchange 71807](https://ethereum.stackexchange.com/questions/71807/documenting-smart-contracts-and-dapps-community-standards-and-tools) | Community answer: NatSpec is the documentation standard | Guidance |
| [awesome advanced smart-contract testing and verification](https://github.com/GianfrancoBazzani/awesome-advanced-smart-contracts-testing-and-verification) | Tool index: fuzzing, invariants, symbolic execution, mutation, branching-tree tests | Guidance |
| [Fireblocks — interact with smart contracts](https://developers.fireblocks.com/docs/interact-with-smart-contracts) | Custody vendor: contract calls, approve caps, `networkRecords` reconciliation | Guidance; this keeper does not use Fireblocks |
| [Coinfabrik — 10 ways to win crypto](https://www.coinfabrik.com/blog/10-ways-to-win-crypto-with-smart-contracts/) | Income taxonomy | Commentary; no requirements |
| [BlackRock — smart contract blockchains](https://www.blackrock.com/us/individual/literature/whitepaper/smart-contract-blockchains.pdf) | Market research on L1/L2 adoption | Commentary; no requirements |
| [Antier — earn passive income](https://www.antier.com/blogs/earn-passive-income-with-smart-contracts-a-comprehensive-guide/) | Vendor blog on yield mechanisms | Commentary; no requirements |

Seven of the nine are not standards. Reading them as if they were is how a
marketing claim becomes a control, so they are separated deliberately.

## BSSC Smart Contract Security Standard v2

### 1. Development

| Requirement | Verdict | Anchor and evidence |
| --- | --- | --- |
| Document the decision to write custom code instead of using a library | Met | `contracts/FlashLiquidator.sol` header: minimal interfaces, "no external dependencies, so this compiles standalone"; the four external protocols are reached through hand-written interfaces |
| Use the chain's standard signature mechanism, and document any other | Met | No on-chain signature verification exists to get wrong: authorization is `msg.sender` against `owner` / `operator`. The keeper signs ordinary EIP-1559 transactions |
| Maintain version control and a verifiable source tag | Partial | Git history exists; **no release tag and no deployed source to tag**. Closed by the deploy step below |
| Document the public API in a standard format | Met | NatSpec on the contract, callback, roles, pause and rescue, plus `@dev` notes on the stack-limit helpers |
| Document cryptographic dependencies | Partial | [KEYS.md](KEYS.md) names the keystore KDF (`scrypt` or `pbkdf2-hmac-sha256`), cipher (`aes-128-ctr`), MAC and bounded parameters; there is no single algorithm inventory in the [SECURITY.md](SECURITY.md) matrix |
| Allow cryptographic upgradability | Not applicable | No crypto scheme inside the contract beyond the chain's own secp256k1 and keccak |
| Signature verification: EIP-712 / EIP-1271 / EIP-2612, replay protection | Not applicable as written | There is no meta-transaction or permit surface. The nearest analogue, a pre-signed liquidation, is bound by chain nonce, a short TTL and `armedStillValid` (SECURITY control 11) |

### 2. Testing

| Requirement | Verdict | Anchor and evidence |
| --- | --- | --- |
| Use a testing standard; SCSVS-CODE-3 coverage | Partial | The unit suite (`npm test` prints its count; no number is copied here) and the Forge suites at this commit; **coverage is not measured** — no coverage tool runs in `npm run verify` |
| Complete a code security audit of anything put into production | Gap | None has been done. [SECURITY.md](SECURITY.md) states this is the largest remaining risk; nothing is deployed |
| Re-audit material changes | Partial | [INCIDENTS.md](INCIDENTS.md) and the tiered gate require a test per change, but there is no audit baseline to re-audit against |

### 3. Deployment and upgrades

| Requirement | Verdict | Anchor and evidence |
| --- | --- | --- |
| Document per-network differences | Met | Two chains: 8453 (Base, default) and 1 (Ethereum mainnet). `CHAIN_ID` is enforced in the CLI, `loadConfig`, the deploy, `preflight` and `verify:chains`; any other id refuses. A `FLASH_LIQUIDATOR` naming the other chain's contract is refused, and on chain 1 the signing key must equal the contract's `operator()` (SECURITY control 10) |
| Deterministic compilation, no compiler issues | Met, with a caveat | The build uses the pinned `solc` 0.8.26 dev dependency; the pragma is `^0.8.24`, so the source compiles over a range while the artifact comes from one binary |
| Provide compilation metadata to verify deployed bytecode | Partial | `contracts/build` artifacts are produced and `preflight` compares the ABI with the source; nothing is deployed, so no published metadata exists to match |
| Publish verification of the deployed source | Partial | `scripts/verify-contract.ts` and `npm run verify:contract` exist and are gated on a Basescan key plus an address. The activation step that runs it was broken until this pass (see below) |

### 4. Operations

| Requirement | Verdict | Anchor and evidence |
| --- | --- | --- |
| Public documentation of the overall system | Met | [README](../README.md) and [INDEX.md](INDEX.md) |
| Address book of contracts in use | Met | [REFERENCE.md](REFERENCE.md); `preflight` prints vault, pool, router, owner and operator. The liquidator address is pending deployment |
| Transaction screening | Met (stronger than the requirement) | OFAC list, fail-closed, digest on every run (control P-17); [COMPLIANCE.md](COMPLIANCE.md) |
| Integrate security updates | Gap | Lockfile integrity and `npm ci` are enforced, but there is **no Dependabot or Renovate config** in `.github/`; dependency updates are manual |
| Vulnerability disclosure programme | Gap | **No channel and no policy are documented.** `docs/SECURITY.md` is a control matrix, not a disclosure policy |
| Incident response plan, tested at least annually | Partial | [RUNBOOK.md](RUNBOOK.md) and [INCIDENTS.md](INCIDENTS.md) hold the procedures; no test cadence is recorded |

### 5. Governance

| Requirement | Verdict | Anchor and evidence |
| --- | --- | --- |
| Document how decisions are made, by whom, and how users exit | Met | Owner/operator duties in [SECURITY.md](SECURITY.md) and [KEYS.md](KEYS.md); change control and the deferral triggers in [COMPLIANCE.md](COMPLIANCE.md) |
| Limit privileged roles to what the system needs | Met on chain | The operator may only start a liquidation; there is no setter for any money limit; the owner is immutable and the policy digest is printed by every gate |
| Entities with privileged roles meet appropriate security standards | Gap at deployment | The owner is a single EOA. [SECURITY.md](SECURITY.md) says bank grade needs a multisig or HSM, and that is a deployment decision this repo cannot make |
| Disclose upgradability and safeguards | Not applicable | No proxy and no upgrade path; stated in the contract header |

## The guidance sources

| Source | Requirement or transferable point | Verdict | Anchor |
| --- | --- | --- | --- |
| ethereum.org anatomy | Constructor initializes state; visibility explicit; events for state changes | Met | `owner` set once in the constructor; every role and pause change emits an event (`OperatorChanged`, `PausedChanged`, `Rescued`, `Liquidated`) |
| ethereum.org anatomy | `view` functions must not write, emit, create or selfdestruct | Not applicable | The contract exposes no `view` helpers; reads are done by the keeper against Aave and ERC-20s |
| Stellar Solidity→Rust | Authorization must be explicit and replay-resistant | Not applicable | No Soroban code in the tree; the EVM analogue is the `msg.sender` role check plus nonce and TTL on pre-signed sends |
| Ethereum SE 71807 | NatSpec is the community documentation standard | Met | See the BSSC documentation row |
| awesome testing list | Mutation testing to judge the suite | Partial | `npm run test:mutation` mutates the suite's own checks; contract-level mutants (Gambit, Vertigo) are not run |
| awesome testing list | Property-based fuzzing and invariants (Echidna, Medusa) | Gap | The Forge suite is example-based; no invariant campaign exists |
| awesome testing list | Symbolic execution or formal verification (Halmos, Certora, Kontrol) | Gap | None; [SECURITY.md](SECURITY.md) states it plainly |
| awesome testing list | Branching Tree Technique specs (Bulloak) | Gap | Tests are organised by module, not by BTT specification |
| Fireblocks | Cap `approve` rather than granting unlimited allowance | Met | The contract approves the exact `debtToCover` to the pool and the exact seized amount to the router; there is no `type(uint256).max` anywhere |
| Fireblocks | A contract call's top-level amount can be zero; reconcile real asset movement | Met | `verifyPayout` requires the `Liquidated` event **and** the owner's balance delta (control 14); an unverified payout is a fault |

## Gaps, and what closes each

| Gap | Why it is still open | Closed by |
| --- | --- | --- |
| No independent code security audit | Costs money and needs a counterparty | A third-party review of `FlashLiquidator.sol` before live capital; the rest of this file is not a substitute |
| No invariant fuzzing or formal verification | Not attempted | An Echidna/Medusa property suite for repayment, min-out and role invariants; Halmos or Certora for the payout arithmetic |
| No vulnerability disclosure channel | Needs an owner decision on a contact | A published security contact and a disclosure policy, referenced from the README |
| Coverage is unmeasured | No tool in the gate | A coverage run with a recorded floor, added to `verify` once the number is known |
| No release tag or deployed commit hash | Nothing is deployed | Tag the deploy commit and record it next to the address in [READINESS.md](READINESS.md) items 3–4 |
| Dependency updates are manual | No automation config | Dependabot or Renovate, with `npm ci` and the lockfile integrity check unchanged |
| Owner is a single EOA | A deployment decision, not code | Multisig or HSM-backed owner before the owner receives real profit |
| Finality depth is undocumented | The keeper waits for a receipt at inclusion and treats it as settlement; Base is an L2 whose sequencing and settlement are separate (`src/keeper.ts`, `src/execute.ts`) | A documented confirmation policy per the rollup's finality model; until then a reorg after a recorded payout is an unmodelled risk |

## Measured evidence: live Base mainnet scan, 6 Dec 2026

Read-only, no signing: `npm run analyze:live -- --blocks 200000 --history 20000`.
It indexes `Borrow` events, reads live health factors, then prices the closest
positions through `MarketReader` — the keeper's own module, so the close factor,
the seize cap, every debt/collateral pair and the configured gas limit and
slippage are the ones the policy decides on.

| Measured | Value |
| --- | --- |
| Window | blocks 66504353..66704353 (200,000 blocks, ~111 h) |
| Distinct borrowers indexed | 350 (340 with debt) |
| Lowest health factor | 1.0216 |
| Liquidatable now (HF < 1) | **0** — 4 below 1.05, 15 below 1.10 |
| Total debt in the sample | $40,351,208 |
| `LiquidationCall` events in the last 20,000 blocks | 0 |
| Median liquidation bonus | 7.50% across 13 of 15 reserves (AAVE 10.0%, LBTC 8.5%, weETH 7.5%…) |
| Gas at the configured 2,500,000 limit | $0.0210 (ETH $1,398, 0.0060 gwei) |
| Priced by the keeper's module | 5 of the 5 closest, all clearing the $5 floor |
| Net at the $2,500 policy cap | $179.98 on a 7.5% collateral, $142.48 on a 6% one |
| Break-even debt covered | $0.28 |

The cap matters: Aave allowed these five positions to be liquidated at
$1.66M, $755k, $260k, $198k and $3.7k of debt, but the policy caps a single
repayment at $2,500, which is the size the net figures above use. Reporting the
module's own net would have shown $119,541 on the largest position — an
opportunity the keeper is configured to refuse.

Services, checked the same day: both RPC endpoints answered chain 8453 (126 ms
and 32 ms), `BASESCAN_API_KEY` was accepted by `api.etherscan.io` for chain
8453, the alert channel was unset, and no cold deploy key was present.

What it does **not** prove: this is a borrower sample from one 111-hour window,
not the whole pool; no position was liquidatable, so no execution path was
exercised; the bonus and prices are protocol oracle values at that window, not
realised proceeds; the swap depth shown for WETH/USDC is a reference pair, not
the swap a given liquidation would take. It is a scan of the opportunity, not a
profit claim.

## Claims deliberately not imported

The commentary sources quote returns — 3–15% APY on stablecoin lending, "over
30% APY" in 2020–21, "$1,000 from trading fees by summer". None of those appear
in this repository as an expectation, a target or a control. This project holds
itself to one rule: a number is either measured here, with the command that
measured it, or it is not stated. The live scan above is the only performance
evidence in this file, and it covers one 11-hour window.

## Resolved in this pass

**The activation `source` step passed a literal placeholder.** `src/activation.ts`
declared `--address ${FLASH_LIQUIDATOR}`, and `scripts/activate.ts` runs steps
with `spawnSync` and no shell, so nothing ever expanded it: the step would have
run `verify:contract` with the seven-character text `${FLASH_LIQUIDATOR}` as an
address and failed with a message naming the wrong thing. BSSC's published-source
requirement could not have been met through the ramp.

Fixed by keeping the plan pure and substituting at execution:
`substituteArgv()` fills `${NAME}` from the environment and refuses a missing or
blank value, and the runner turns that refusal into a failed step — so the rest
of the ramp still runs and the failure names `FLASH_LIQUIDATOR`. Pinned by a test
in `tests/activation.test.ts`.

**The live scanner over-reported size and under-reported cost.** Three defects in
`scripts/live-analysis.ts`, found by reviewing it against the modules it was
supposed to mirror:

1. A hardcoded 1,200,000 gas estimate while the keeper signs with the 2,500,000
   policy ceiling (measured medians 1,140,000 and 823,671 gas, cited in
   `docs/PROFIT-AUDIT-REAL.md:117` and `data/base-gas-tips-2026-12-21.json`).
   Gas was understated; it now reads `cfg.gasLimit`.
2. "Median" bonus was computed by sorting descending and taking the middle
   element, over only the first 12 reserves. That is the upper-middle of a
   sample, not a median. It now sorts ascending over every reserve that pays a
   bonus and reports the sample, which moved the figure from 6.00% to 7.50%.
3. The size ladder was arithmetic local to the script, ignoring the close factor,
   the seize cap and pair selection. Net figures now come from `MarketReader`,
   and are reported at the policy cap rather than at Aave's uncapped size.

**The borrower index truncated at 500.** `MAX_BORROWERS=500` with
`SCAN_BLOCKS=432000` indexed roughly 760 borrowers' worth of Borrow events and
stopped adding partway through, while `refresh()` still advanced its cursor past
the unread blocks. The measured rate is 350 distinct borrowers in 200,000 blocks
(~9.3 days), so the default is now 5,000 in `src/config.ts` and `.env.example`.
The index still never prunes repaid borrowers, so it has a ceiling; a restart
rebuilds it from the last day, and pruning is the next change if the cap is ever
reached again.
