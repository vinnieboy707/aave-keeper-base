# Red-then-green proof

Date: 2026-12-21 PT. Each proof ran in a scratch copy of the repo
(`/tmp/redproof-d`, excluding `.git`, `node_modules`, `handoff`, `logs` and
`state`) with the real `node_modules` symlinked. The live tree was not changed.

| Rule broken in the scratch copy | Red output | Restore | Green output |
| --- | --- | --- | --- |
| `policy.json` `maxDebtToCoverUsd` changed to `9999999` | `tests 3 / pass 2 / fail 1`; `AssertionError: maxDebtToCoverUsd value in REGISTER.md must match policy.json` | Copied the live `policy.json` back | `tests 3 / pass 3 / fail 0` |
| `maxDebtToCoverUsd` row removed from `docs/policies/REGISTER.md` | `tests 3 / pass 1 / fail 2`; `AssertionError: policy parameter maxDebtToCoverUsd is missing from docs/policies/REGISTER.md` | Copied the live `REGISTER.md` back | `tests 3 / pass 3 / fail 0` |
| Vocabulary `keeper` plain meaning replaced with `WRONG` in `REGISTER.md` | `tests 41 / pass 40 / fail 1`; `AssertionError: plain meaning must match the inventory` | Copied the live `REGISTER.md` back | `tests 41 / pass 41 / fail 0` |
| New headerless file `src/zz-new.ts` added | `tests 3 / pass 2 / fail 1`; actual list includes `src/zz-new.ts` | Removed `src/zz-new.ts` | `tests 3 / pass 3 / fail 0` |

The policy parameter tests themselves (`tests/policy.test.ts`,
`tests/profit-floor.test.ts`) already refuse a violated rule, for example a
trade with net below gas (zero line), a bonus below `minBonusBps`, gas above
`maxGasUsd`, and a tip share above its cap. This proof covers the new register
guards that fail when a policy value, policy row, vocabulary meaning or source
header drifts.
