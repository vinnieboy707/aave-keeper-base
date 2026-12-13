# Incidents and the guards that prevent them

Each entry records what broke, the exact cause, the fix, and the machinery added
so the same class cannot ship again. Guards are enforced by `npm run verify`, so
a regression fails the build rather than being noticed later by a human.

---

## INC-001 — "0 ETH" reported for a wallet holding funds

**Symptom.** `npm run balance 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0`
printed `0 ETH, empty, never used` for a wallet that (per the user's own wallet
screen) held ETH, bridged USDC and bridged WETH. It looked like the balance read
was wrong.

**What was actually wrong — two separate defects.**

1. **Native-only report.** `scripts/balance.ts` read `eth_getBalance` and
   nothing else. Every ERC-20 balance was invisible, so a wallet holding only
   tokens rendered as empty. The address really did hold
   `0.000629757944051221 WETH`, which the old command could not show.
2. **A silently undefined config field.** Both new scripts read `cfg.pool`,
   but `Config` declares `poolAddress`. TypeScript did not object because the
   value was cast (`cfg.pool as Address`), and the cast made the type `Address`
   regardless. At runtime the read went to `undefined`, and the RPC answered
   `EVM error: OpcodeNotFound` — a call to an address with no code.

**Verified readout** (reproducible, read-only, no key needed):

```console
$ npm run balance -- 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0
base head 66241874
pool reserves 15
0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0             0 ETH  nonce   0  empty, never used
  WETH       0.000629757944051221
```

The native balance is genuinely `0` at head `66,241,874`; the only value on Base
at this address is `0.000629757944051221` WETH. The `0.968` bridged USDC and the
`0.00309` ETH on the wallet screen are not held here — they sit at a different
address, or inside the custodial app's own books, which is why they cannot be
spent by a key for this address.

**Record correction.** An earlier note about this incident carried the address
truncated to 39 hex characters (`0xB2B3…13A0` had lost one). That made the
report unreproducible: the wrong input could not be checked, and the fixed
`scripts/balance.ts` now rejects it with `39 hex chars, expected 40` and exit
`1` instead of printing a readable-looking `0 ETH`. Every address in this file
is now written in full, so any claim here can be re-run against the chain.

**Evidence.** `cfg.pool` printed `undefined`; `grep -n "pool" src/config.ts`
showed `poolAddress`. A raw `eth_call` of `getReservesList()` against
`0xA238…d1c5` on two independent Base RPCs returned 15 reserves, proving the
endpoint and the selector were fine and the address was the problem.

**Fix.** `scripts/balance.ts` now walks `Pool.getReservesList()` and prints every
non-zero reserve balance alongside native ETH; both scripts read
`cfg.poolAddress`. Typecheck clean; the command now prints `pool reserves 15`.

**Guards, so it cannot recur.**

| Guard | Where | Catches |
| --- | --- | --- |
| `npm run check:config` | `scripts/config-keys-check.mjs`, wired into `verify` | Any `cfg.<field>` read whose field is absent from `interface Config`. Prints `file:line`. |
| Balance report contract | `scripts/balance.ts` | A "funded" answer now includes ERC-20 reserves; native-only output no longer exists. |
| `MIN_SIGNER_ETH` floor | `src/config.ts`, `scripts/preflight.ts` | "Funded" means at least the floor (default `0.005`), not `> 0`. Preflight reports the shortfall in ETH. |
| Deploy funding gate | `scripts/deploy.ts` | Deploy requires the larger of `2 × estimated cost` and `MIN_SIGNER_ETH`, and refuses with the exact shortfall and the address to fund. |
| `bufferedCost` / `requiredBalance` / `assessFunding` | `src/funding.ts` + `tests/funding.test.ts` | Arithmetic drift: the floor cannot be satisfied by money already spent on gas. |

**Deliberate limit.** These guards cannot tell whether the address you funded is
the address you intended to fund. That is the one thing only you can confirm:
`preflight` prints the signer address it derived from `PRIVATE_KEY`, and you
compare it with the wallet you sent to. If they differ, the report is right and
the payment went elsewhere — check which chain and which address the transfer
used before sending again.

---

## INC-002 — a valid MetaMask key was refused as malformed

**Symptom.** With the keeper key set from MetaMask, every command that loads
config died before doing any work:

```console
$ npm run ready
> tsx scripts/keys-check.ts
Error: PRIVATE_KEY must be a 32-byte hex string (0x + 64 hex chars)
```

The value was a correct 32-byte key — 64 hex characters, exactly what
MetaMask's "Show private key" gives you. It was not malformed; the loader was.

**Cause.** `loadConfig` validated `/^0x[0-9a-fA-F]{64}$/`, so the prefix was
mandatory, while the wallet that produced the key never writes one. `viem`'s
`privateKeyToAccount` does need the prefix, so the key had to be *normalized*,
not rejected. `scripts/keys-check.ts` also read `process.env.PRIVATE_KEY`
directly in two places, which bypassed the loader entirely and would have thrown
the same way even after the loader was fixed.

**Fix.** `privateKeyFromEnv()` in `src/config.ts` accepts 64 hex chars with or
without `0x`/`0X`, trims copy-paste whitespace, lowercases the body, and returns
the single canonical `0x…` form stored in `cfg.privateKey`. `keys-check` now
derives from `cfg.privateKey`, so one rule decides the format for every caller.
Anything that is not 32 bytes (63 or 65 hex chars, non-hex, a bare `0x`) is
still refused with a message that names the 64-character rule.

**Verified readout** (head `66,250,999`, key never printed):

```console
$ npm run ready
OK    RPC_URL[0]        https://base-rpc.publicnode.com chain 8453 in 80ms
OK    RPC_URL[1]        https://mainnet.base.org chain 8453 in 35ms
FAIL  PRIVATE_KEY       signer 0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0, balance 0 ETH (cannot pay gas)
```

The key now loads and derives a signer. The remaining `FAIL` is a funding fact,
not a format problem — see INC-001 for that address.

**Guards, so it cannot recur.**

| Guard | Where | Catches |
| --- | --- | --- |
| `privateKeyFromEnv` | `src/config.ts` | One normalization rule; no caller sees the raw variable. |
| `tests/config-private-key.test.ts` (26 tests) | `npm test`, wired into `verify` | Re-introducing a mandatory prefix, accepting 63/65 hex chars, non-hex bodies, or skipping the `DRY_RUN=false` key requirement. |
| `keys:check` reads `cfg.privateKey` | `scripts/keys-check.ts` | A second, divergent format check. |
| `check:config` | `scripts/config-keys-check.mjs` | New `cfg.<field>` reads that `interface Config` does not declare. |

**Deliberate limit.** Normalization proves the key is well formed, not that it is
the same wallet you funded. `npm run ready` prints the derived signer address
and its native balance; compare both with the wallet you sent to before
funding anything else.

---

## INC-003 — the logger could throw on send-path metadata

**Symptom.** None observed in production: the bug was found by a test written for
the criticality ledger. `emit()` called `JSON.stringify(meta)` unguarded, so any
metadata containing a **bigint** (viem returns bigints for every on-chain
number) or a circular reference threw a `TypeError` *inside the log call*.

**Why that matters.** `keeper.ts` logs before and after a broadcast, and the
pre-signed path logs the fee fields it is about to send. A throw there turns a
race loss into an unhandled rejection at exactly the moment the keeper is
supposed to be reporting what happened — the trade is lost either way, but the
record of why disappears.

**Fix.** `metaSuffix()` serializes with a bigint replacer (`123n`), catches any
remaining failure and degrades to `{"meta":"unserializable"}`. Logging can no
longer throw, which is also what the module's own doc comment always claimed.

**Verified readout:** `tests/logger.test.ts` — ten tests: the shape and routing
ones, a circular value, a bigint, and the debug gate. Before the fix, `never throws on a value
JSON cannot serialize` failed with `Converting circular structure to JSON`.

**Guards, so it cannot recur.**

| Guard | Where | Catches |
| --- | --- | --- |
| Never-throwing serialization | `src/logger.ts` | Bigint and circular metadata on any log call. |
| `tests/logger.test.ts` | `npm test` | The throw returning, a changed line shape, a broken debug gate. |
| Tier 1 classification | `criticality.json` | The logger sits on the send path, so it is held to the money-code floor: a test must import it or `verify` fails. |

---

## INC-004 — the key file was readable by every user on the host

**Symptom.** The new `npm run check:security` gate failed on its first run:

```text
- .env is mode 644; another user on this host can read the key. Run: chmod 600 .env
```

Nothing had exploited it. The exposure was real: `.env` held the keeper key at
mode `0644`, so any local account could read a key that can start liquidations.

**Cause.** The env bootstrap (`scripts/bootstrap-env.mjs`, now
`scripts/secrets.ts`) created the file with `copyFileSync`, which
inherits the process umask (`022` on most hosts) and therefore produces `0644`.
Nothing ever checked the mode afterwards, and `preflight` had no concept of a
secret file at all.

**Fix.** Three layers, because one is not a control:

1. `env:init` (`scripts/secrets.ts`) now creates `.env` with an explicit `chmod 600`, and
   tightens an existing file instead of leaving it loose (it still refuses to
   overwrite the contents).
2. `insecureSecretFiles()` in `src/config.ts` reports any secret file whose mode
   allows group or world access; it is pure filesystem inspection.
3. `preflight` fails `secret file permissions` and `check:security` (in `verify`)
   fails the same condition, so neither a deploy nor a commit can happen quietly.

The live file was fixed with `chmod 600 .env`; the gate now reports
`security hygiene OK`.

**Second finding, same run.** `preflight` also reported `audit chain intact`
FAILED at line 1: the 26 existing audit lines predate the hash chain. Deleting
them would have destroyed evidence to make a check pass, so `npm run audit:seal`
was added instead — it renames the old file, writes its SHA-256 as the first line
of a new chain, and continues. The 26 lines are preserved byte-for-byte at
`logs/audit.jsonl.legacy-2026-12-05T03-34-22-700Z`, digest
`14ba6ddd91423b4458396047f82fda98b85441bf8c781454d4d60f07913c07a3`, and the new
chain verifies.

**Guards, so it cannot recur.**

| Guard | Where | Catches |
| --- | --- | --- |
| `chmod 600` on create | `scripts/secrets.ts` | A new `.env` or user secrets file inheriting the umask. |
| `insecureSecretFiles` | `src/config.ts`, tested | A loose mode returning after any edit or copy. |
| `secret file permissions` | `scripts/preflight.ts` | Deploying with a key any local user can read. |
| `check:security` | `scripts/security-check.mjs`, wired into `verify` | The same condition before it can be committed. |
| Audit chain + seal | `src/policy.ts`, `scripts/audit-verify.ts`, `scripts/audit-seal.ts` | Silent edits, deletions and reordering; legacy logs are anchored, never deleted. |

---

## INC-005 — "0 ETH" reported for wallets holding funds on other chains

**Symptom.** The owner `0xbdf5cC5F73e81E5BE2d495f04BAc1A864372407a` and the
keeper `0xB2B33E9464c060aF8e6B95eaF77FE3954e7E13A0` were both reported as holding
`0 ETH`. One message went further and said "no ETH and no reserve tokens:
nothing has ever arrived at this address". The operator knew both wallets were
funded, and was right.

**Cause.** Two defects, one reporting bug and one scope bug.

1. **Single-chain read presented as a total.** Every funding message was written
   against Base alone, and the wording said "no ETH at all" rather than "no ETH
   **on Base**". A truthful number, reported as an answer to a different question.
2. **The keeper's floor applied to an address that never sends.** `deploy.ts`
   required `max(2 × cost, MIN_SIGNER_ETH)` from the deployer. `MIN_SIGNER_ETH`
   exists so the *running keeper* can pay for sends; a separated cold owner only
   deploys, so that requirement asked the owner for 20× the gas the deploy uses.

**Verified readout** (independent public RPCs, `npm run balance` now prints this):

| Chain | Owner | Keeper |
| --- | --- | --- |
| base | 0 ETH | 0 ETH (+ 0.000629757944051221 WETH) |
| ethereum | 0.000280073072091641 ETH | 0.000357754849609657 ETH |
| arbitrum | 0.0007305725370848 ETH | 0.003097699384286154 ETH |
| optimism / polygon / bnb | 0 | 0 |

Ethereum mainnet history confirms both wallets are in active use: the keeper has
9 outgoing transactions there, the owner 2, and the two have sent funds to each
other.

**Fix.** `src/multichain.ts` reads native balances across Base, Ethereum,
Arbitrum, Optimism, Polygon and BNB, marks which chain is spendable, and turns an
empty Base into a plain sentence: *"2 other chain(s) hold native funds
(ethereum …, arbitrum …); none of it can pay Base gas until it is sent to a Base
address"*. `npm run balance` prints the table for every address it is given, and
`preflight` appends the same note to a funding failure. `deployRequirement()`
now applies the keeper floor only when the deployer is also the keeper.

**Record correction.** INC-001 concluded "the funds are not at this address —
they sit at a different address, or inside the custodial app's own books". That
was true **on Base** and wrong as a general statement: the same wallets hold
funds on Ethereum and Arbitrum. The lesson is the same one INC-001 taught, one
layer up: a report is only as honest as the scope it states.

**Guards, so it cannot recur.**

| Guard | Where | Catches |
| --- | --- | --- |
| Cross-chain reader | `src/multichain.ts` | A Base zero reported without the other chains. |
| Balance table | `scripts/balance.ts` | Per-address single-chain answers; every chain is printed. |
| Preflight note | `scripts/preflight.ts` | "No ETH at all" when value sits elsewhere. |
| `deployRequirement` | `src/funding.ts` + tests | The keeper floor applied to a separated owner. |
| 8 tests | `tests/multichain.test.ts` | Unavailable-vs-zero, spendable marking, note wording, failed-read handling. |

---

## INC-006 — `npm run build` turned `npm run verify` red

**Symptom.** `npm run verify` passed, and then failed on the same commit after
`npm run build`: `unexpected top-level entry "dist" — put it in a directory and
add it to TOP_LEVEL if it is permanent`. The keeper writing its default state
file would have done the same with `state` the first time it ran. The gate was
reporting what else had happened on the machine, not what the repository holds.

**Cause.** `scripts/layout-check.mjs` allowlists the root so a stray directory
is noticed. It named two generated entries — `node_modules` and `logs` — but not
the other two this project creates itself: `dist/`, the `tsc` outDir that
`npm start` reads, and `state/`, the default `POLICY_STATE_FILE` in
`src/policy.ts`. `.gitignore` knew about both; the checker did not. A build
artifact was therefore reported as an organization defect, which is how a gate
stops being trusted.

**Fix.** Both entries are in `TOP_LEVEL`, each with a comment saying it is
generated. Nothing else was loosened: the allowlist still rejects every
directory it does not name.

**Guards, so it cannot recur.**

| Guard | Where | Catches |
| --- | --- | --- |
| Generated entries allowlisted | `scripts/layout-check.mjs` | Build output and runtime state counted as source |
| `verify` run on a built tree | the proof below | A gate that only holds before you build |

**Proof.** With `dist/` present, `npm run check:layout` prints `layout OK` and
the full `npm run verify` exits 0. A deliberately created `zzz-stray/` still
fails with `unexpected top-level entry "zzz-stray"` (exit 1), and passes again
once it is removed.

---

## INC-007 — the deploy script stopped parsing, and `verify` could not see it

**Symptom.** `npm run deploy:contract` died before any RPC call with an esbuild
`TransformError: The symbol "separated" has already been declared`. The full
`npm run verify` was green on the same commit.

**Cause.** Two defects, and the second is the serious one.

1. A refactor added the funding `separated` flag near the top of `main()` and
   left the existing role flag with the same name further down, in one block
   scope.
2. `tsconfig.json` includes only `src/**/*.ts`, so `tsc` never read a file in
   `scripts/`. The deploy path — the one script that spends money and fixes the
   owner forever — was outside the typecheck, and no test imported it.

**Fix.** The role flag is now `rolesSeparated`. `tsconfig.scripts.json` typechecks
`src/` and `scripts/` together, `npm run typecheck` runs both projects, and the
errors that surfaced in `deploy.ts` and the shared reserve reader were fixed at
the source: the deploy receipt's `contractAddress` is narrowed once (it is
absent on a failed receipt), and `readReserveHoldings` asks for the one method
it uses (`ContractReader`) instead of the bare `PublicClient` type, which a
chain-specific client cannot satisfy.

**Guards, so it cannot recur.**

| Guard | Where | Catches |
| --- | --- | --- |
| Scripts are typechecked | `tsconfig.scripts.json`, `npm run typecheck` | A script that no longer parses or type-checks |
| Deploy runs from a bare environment | the CI-shaped proof below, and the deploy workflow | A script that only works with a local `.env` |

**Proof.** `tsc -p tsconfig.scripts.json` exits 0. With `.env` moved aside and no
keys, `deploy:contract` refuses with "no deploy key"; with a throwaway key it
refuses with "the signer … is not the configured owner". The `.env` file was
restored byte-identical (sha256 compared) after both runs.

---

## INC-008 — unreadable gas price was treated as free gas

**Symptom.** A strict-mode pass over every `catch` found that
`keeper.actOn()` read the gas price with
`.catch(() => ({ priceWei: 0n, gasUsd: 0, gwei: 0 }))`. If that read failed, the
policy was evaluated against **zero** gas: `maxGasPriceGwei` passes at 0,
`maxGasUsd` passes at $0, and net profit is inflated by the whole gas estimate.
A tick that could not see the fee could therefore emit a candidate it should
have refused, and nothing in the log or the audit chain said so.

**Cause.** A convenience fallback written when the value was only displayed. It
sat on the decision path, where the value is a limit.

**Fix.** The read failure no longer invents a number. The tick acts on nothing,
writes `{event: "gas_unavailable", opportunities}` to the audit chain, logs a
warning and alerts. The same fail-closed rule the rest of the money path already
used now covers the fee read.

**Guards, so it cannot recur.**

| Guard | Where | Catches |
| --- | --- | --- |
| Fatal path | `src/fatal.ts`, `tests/fatal.test.ts` | A crash that would otherwise stop the keeper with no audit, halt or alert |
| Strict-mode checker | `scripts/strict-check.mjs`, `strictness.json` | A new catch that records nothing, a suppression, a TODO, an untyped escape, a `process.exit` outside the entry point |
| Reviewed-degradation count | `strictness.json` | A new silent fallback arriving under cover of the reviewed ones |

The live proof: a rejected promise in a real process wrote
`{"event":"fatal","kind":"unhandledRejection",…}` to the audit chain, set
`halted: true` in the state file, emitted the alert and exited 1.
