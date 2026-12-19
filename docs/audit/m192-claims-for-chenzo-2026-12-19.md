# m192 one-line commands for the three Chenzo claims and the weETH dust rule (2026-12-19)

[← docs map](../INDEX.md)

The m187 report
([m187-unproven-claims-2026-12-19.md](m187-unproven-claims-2026-12-19.md))
left three claims for Chenzo (M176-12, M177-13 and M177-15 at lines 89-91).
This report gives one copy-paste command for each claim, the exact output line
that settles it, and what a different output means. It also states the dust
rule behind the m177 "16 weETH-only" count.

No secret, token or key was read or printed. No transaction was sent and no
database row was written. No code, test, contract or policy file was changed.
All California times are America/Los_Angeles (PST, UTC-8 on this date).

## Read context

| Read | Source | Time (PST) | Time (UTC) |
| --- | --- | --- | --- |
| The three open claims and their old steps | `docs/audit/m187-unproven-claims-2026-12-19.md:89-91` | 2026-12-19 13:32 PST | 2026-12-19 21:32 UTC |
| Commit contents and summary lines | `git show --stat --oneline 4d13ab6` and `ba9ab09`, and `git show --name-only` for both | 2026-12-19 13:35 PST | 2026-12-19 21:35 UTC |
| `keeper status` output format and source checks | `scripts/keeper-command.ts:245-294,695-698`, `src/terminal-style.ts:73-81`, `src/readiness.ts:739-750`, `scripts/preflight.ts:612-635`, `src/gate-100-core.mjs:136-143` | 2026-12-19 13:33 PST | 2026-12-19 21:33 UTC |
| Current policy digest `a9214d25a13e` | `loadPolicy()` and `policyDigest()` over `policy.json` | 2026-12-19 13:35 PST | 2026-12-19 21:35 UTC |
| Dust balances and USD values at block 26,665,951 | `docs/audit/evidence/m187-chain-reads.json:3184-3185,3203-3216`; original archive read recorded in m187 at 11:58:26 PST | 2026-12-19 13:33 PST | 2026-12-19 21:33 UTC |

## 1. M176-12: m176 verifier process assertion

Claim in m187 line 89: the m176 verifier did not read or print a secret, send a
transaction or write a database row. The repository cannot observe what a past
process read; it can show what the commit changed. The m187 fallback was
`git show --stat 4d13ab6` plus the report statement.

Command for Chenzo:

```bash
cd "$HOME/aave-keeper-base" && git show --stat --oneline 4d13ab6 | tail -n 1
```

Exact output line that settles the repository-observable part:

```text
 3 files changed, 226 insertions(+), 45 deletions(-)
```

What this proves: commit `4d13ab6` changed only `OPEN-WORK.json`,
`docs/audit/m176-swap-fee-verify-2026-12-19.md` and
`handoff/log/20261219T172856560Z-freebuff-freebuff-cloud-ed0ea8.md` (source
`git show --name-only 4d13ab6`, read 13:35 PST). The statement "no secret read,
no send, no DB write" is tracked in the handoff log at line 7 and in
`docs/audit/m176-swap-fee-verify-2026-12-19.md:3-5`. If Chenzo accepts those
statements as the fallback evidence m187 allowed, the claim settles. If direct
proof is required, check the m176 verifier session log or ask the verifier to
attest; no verifier session log is tracked in this repository.

If the output differs:

| Output | What it means |
| --- | --- |
| ` 3 files changed, 226 insertions(+), 45 deletions(-)` | Expected commit contents. Settled only with Chenzo's acceptance of the tracked statement above. |
| A different file or line count | Commit `4d13ab6` in this clone does not have the expected contents or changed other files. Run `git show --stat 4d13ab6` to see the files. Do not settle the claim from this check. |
| `fatal: bad object 4d13ab6` or empty output | Wrong folder, or a shallow clone missing the commit. Run the command in a full clone of `vinnieboy707/aave-keeper-base`. |

## 2. M177-13: keeper signer is the live operator

Claim in m187 line 90: the keeper signer is not the live operator. The
on-chain `operator()` is `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`
(`docs/audit/evidence/m187-chain-reads.json:663`, archive read 2026-12-19
11:53:41 PST; also `src/finish-plan.mjs:11`).

The old m187 step used `CHAIN_ID=1 npm run gate:100`. That command runs the full
verify suite and writes build and test artifacts. Its `signer check` line only
compares the public `SIGNER_ADDRESS` and `OPERATOR_ADDRESS` env values
(`src/gate-100-core.mjs:136-143`); it can print `NOT LOADED` while a keystore
key is loaded.

`keeper status` is shorter and proves the loaded signer. The phone command loads
the secret layers (`scripts/keeper-command.ts:695`), runs `scripts/preflight.ts`
with the keeper env (`scripts/keeper-command.ts:252-271`), and prints the
readiness line and any failed row. Preflight resolves the loaded key and
enforces `signer is the contract operator` (`src/readiness.ts:739-750`) through
`enforceCriticalReadiness` (`scripts/preflight.ts:612-635`). It signs nothing,
sends nothing and prints no key.

Command for Chenzo on the phone:

```bash
cd "$HOME/aave-keeper-base" && keeper status
```

Exact output line that settles M177-13:

```text
readiness         : PASS 40/40 (policy a9214d25a13e)
```

The `40/40` proves all guarded rows pass, including `signer key`, `signer is
the contract operator`, `keeper authorised` and `keeper funded`. The policy
digest `a9214d25a13e` was read at 13:35 PST on 2026-12-19. If only the suffix
in parentheses changes after a policy change and the line still says
`PASS 40/40`, the signer match is still settled; re-read the policy digest
source if that suffix matters.

If the output differs:

| Output | What it means |
| --- | --- |
| `readiness         : FAIL 35/40 ...` with `failed: signer key` and `no signing source` | No signer was loaded. Load the operator key on the phone with Step 1 of `docs/PHONE-COMPLETE-STEPS.md` and rerun. |
| `readiness         : FAIL 39/40 ...` with `failed: signer is the contract operator` | A signer is loaded, but it is not `0x7e0E77002DDb8482707086F9e3d97c8F9cd1350f`. Load the key for that operator (Step 1) and rerun. |
| `readiness         : FAIL 39/40 ...` with only `failed: keeper funded` and no signer-match failure | The loaded signer matches the operator. The separate funding row failed because the balance is below the 0.005 ETH floor. The signer-match claim is settled; fix funding separately. |
| `live mode         : READY` line present with `readiness PASS 40/40` | Same result as the settling line. The signer matches the operator. |
| `keeper: command not found` | The phone `keeper` command is not installed. Run `cd "$HOME/aave-keeper-base" && bash deploy/termux/install.sh` once, then rerun the status command. |
| `readiness         : FAILED` or no readiness line | The check could not run or could not read the chain. Read the error line; do not treat this as a pass. |

## 3. M177-15: m177 verifier process assertion

Claim in m187 line 91: the m177 verifier read no key for signing, sent no
transaction and wrote no database row. As with M176-12, the repository cannot
observe what the past process did; it can show what the commit changed. The
m187 fallback was `git show --stat ba9ab09` plus the report statement.

Command for Chenzo:

```bash
cd "$HOME/aave-keeper-base" && git show --stat --oneline ba9ab09 | tail -n 1
```

Exact output line that settles the repository-observable part:

```text
 1 file changed, 329 insertions(+)
```

What this proves: commit `ba9ab09` changed only
`docs/profit/weeth-005-pool-case-2026-12-19.md` (source
`git show --name-only ba9ab09`, read 13:35 PST). The statement "No key was read
for signing, no transaction was sent, no database row was written" is at
`docs/profit/weeth-005-pool-case-2026-12-19.md:12-14`. If Chenzo accepts that
tracked statement as the fallback evidence m187 allowed, the claim settles. If
direct proof is required, check the m177 verifier session log or ask the
verifier to attest; no verifier session log is tracked in this repository.

If the output differs:

| Output | What it means |
| --- | --- |
| ` 1 file changed, 329 insertions(+)` | Expected commit contents. Settled only with Chenzo's acceptance of the tracked statement above. |
| A different file or line count | Commit `ba9ab09` changed other files or different content. Run `git show --stat ba9ab09` to see the files. Do not settle the claim from this check. |
| `fatal: bad object ba9ab09` or empty output | Wrong folder, or a shallow clone missing the commit. Run the command in a full clone of `vinnieboy707/aave-keeper-base`. |

## 4. Dust rule for the m177 weETH-only count

At block 26,665,951, the rule used for the m187 count is: an account with a
weETH balance above zero is **weETH-only** when its wstETH balance is worth
under **$0.01 USD** at the block's Aave oracle price. A wstETH value under that
$0.01 threshold is dust and is ignored for the count only. This is a count
convention from `docs/audit/evidence/m187-chain-reads.json:3184`; it changes no
balance and no send rule.

The two dust balances found at block 26,665,951 (source
`docs/audit/evidence/m187-chain-reads.json:3203-3216`, original archive read
2026-12-19 11:58:26 PST, file read 13:33 PST):

| Account | wstETH (wei) | wstETH (units) | USD value at block 26,665,951 | Threshold |
| --- | ---: | ---: | ---: | --- |
| `0xe264b8fc58aede758399adb3859418bc598cf8ee` | `80773747318` | `0.000000080773747318` | `$0.0001551990564547692` | Under $0.01, so dust |
| `0x525fa73b7ae1d048aeeb339fab32f5e6f79e47f2` | `1882224975968` | `0.000001882224975968` | `$0.003616515885486681` | Under $0.01, so dust |

Result under this rule: 19 hot accounts hold weETH, and **16 are weETH-only**
after the two dust wstETH balances are ignored. A strict reading of any wstETH
wei above zero gives **14** weETH-only accounts. The three meaningful dual
holders are `0xaaf5feaa9e5694b2b293e67558e2da8ea4b1fb13`,
`0x2de2ee9153e603a5ca98d6fbfde23e00a44a4a12` and
`0xca686974913389d42f3c5f61010503daccdb487a`.

## 5. Checks run

| Command | Result | Time (PST) |
| --- | --- | --- |
| `npm run check:docs` | exit 0, `docs OK: 71 documents` | 2026-12-19 13:37:02 to 13:37:07 PST |
| `npm run check:index` | exit 0, `docs index OK: 95 entry(ies) resolve, 23 audit/profit doc(s) listed` | 2026-12-19 13:37:02 to 13:37:07 PST |
| `node --import tsx --test tests/doc-constants.test.ts` | exit 0, 27 tests, 27 pass, 0 fail | 2026-12-19 13:37:02 to 13:37:07 PST |

## Limits

- The m176 and m177 process assertions cannot be proven by the repository. The
  two `git show` commands prove only the commit file lists. Settling them by the
  m187 fallback needs Chenzo's acceptance of the tracked statements; direct
  proof needs a verifier log or attestation that is not in this tree.
- The M177-13 command must run on the phone where the operator key is stored.
  This report did not run `keeper status` and did not read any key. The exact
  output line is derived from the source at the read times above; the policy
  digest can change if `policy.json` changes.
- The dust rule is a count convention only. It uses the oracle USD value at
  block 26,665,951 and the $0.01 threshold found in the m187 evidence.
