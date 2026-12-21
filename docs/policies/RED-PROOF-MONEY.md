# Red-then-green proof: money policies

Date: 2026-12-21 PT. Scratch copy: `/tmp/redproof-m` (repo copy without `.git`,
`node_modules`, `handoff`, `logs`, `state`; real `node_modules` symlinked).

| Rule broken in the scratch copy | Red output | Restore | Green output |
| --- | --- | --- | --- |
| M1: `checkProfitFloor` comparison changed from `net < gas + floor` to `net < gas` | `tests 11 / pass 10 / fail 1`; `✖ M1 profit floor refuses negative, unknown, or below gas plus floor net` | Copied live `src/money-policies.ts` back | `tests 11 / pass 11 / fail 0` |
| M10: S6 gate in `countProfit` disabled with `if (false)` | `tests 11 / pass 10 / fail 1`; `✖ M10 profit counts only after S6 passes with an owner balance delta` | Copied live `src/money-policies.ts` back | `tests 11 / pass 11 / fail 0` |
