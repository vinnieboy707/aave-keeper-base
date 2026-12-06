[← docs map](INDEX.md)

# Standards conformance

Nine external sources were read on **6 Dec 2026**. This file records what each
one requires, where this tree meets it, and where it does not. It is a normative
claim about this repository: every "met" row names the file and the gate or test
that prove it, so a row that stops being true is a reviewable diff, not a
silent one.

The sources were ingested as **requirements**, not mirrored. The provider
documentation under [`api/`](api/README.md) and [`etherscan/`](etherscan/INDEX.md)
is republished because endpoint shapes and error text must be readable offline;
these nine are standards, vendor material and commentary, and are cited instead
of copied.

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
| Use a testing standard; SCSVS-CODE-3 coverage | Partial | 350 unit tests and 11 Forge tests at this commit; **coverage is not measured** — no coverage tool runs in `npm run verify` |
| Complete a code security audit of anything put into production | Gap | None has been done. [SECURITY.md](SECURITY.md) states this is the largest remaining risk; nothing is deployed |
| Re-audit material changes | Partial | [INCIDENTS.md](INCIDENTS.md) and the tiered gate require a test per change, but there is no audit baseline to re-audit against |

### 3. Deployment and upgrades

| Requirement | Verdict | Anchor and evidence |
| --- | --- | --- |
| Document per-network differences | Met | Base-only by construction: chain id 8453 is enforced in the CLI, the deploy, `preflight` and `keys:check` (SECURITY control 10) |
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

Read-only, no signing: `npm run analyze:live -- --blocks 20000 --history 8000`.
It indexes `Borrow` events, reads live health factors, prices every pair from the
Aave oracle, and quotes Uniswap V3 depth from `slot0` and `liquidity`.

| Measured | Value |
| --- | --- |
| Window | blocks 66681011..66701011 (~11.1 h) |
| Distinct borrowers indexed | 38 (36 with debt) |
| Lowest health factor | 1.0234 |
| Liquidatable now (HF < 1) | **0** |
| `LiquidationCall` events in the last 8,000 blocks | 0 |
| Median liquidation bonus across reserves | 6.00% |
| Gas at the 1.2M limit | $0.0100 (ETH $1,389, 0.0060 gwei) |
| Net at the $2,500 policy cap | $149.99 after ~$0.01 gas, at 0.000% measured swap impact |
| Break-even debt covered | $0.17 |

What it does **not** prove: this is a 20,000-block borrower sample, not the
keeper's full 400,000-block default; no position was liquidatable, so no
execution path was exercised; the bonus and prices are protocol oracle values at
that window, not realised proceeds. It is a scan of the opportunity, not a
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
