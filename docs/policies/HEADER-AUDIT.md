# Source header and name audit

Read date: 2026-12-21 PT. Scope: every `.ts` file in `src/` and
`cloud-brain/src/` (145 files). The guard is `tests/header-claims.test.ts`.

## Guard added

- A new source file must start with a header comment. The 16 files below had no
  header at audit time; they are pinned in `HEADERLESS_BASELINE` so the guard
  fails if a new headerless file appears, and fails if a pinned file gets a
  header but stays on the list.
- Every repo path cited in a header (`src/`, `scripts/`, `contracts/`,
  `cloud-brain/`, `docs/`, `spec/`, `db/`, `data/`) must exist. A header that
  cites a missing file fails the guard.
- `src/` and `cloud-brain/src/` file names with a single job (`accountability`,
  `outcome-logs`, `api-clients`) are backed by tests in `tests/`.

## Files with no header (fix: add the header, then remove from the baseline)

`src/abi.ts`, `src/borrowers.ts`, `src/chain.ts`, `src/config.ts`,
`src/decisions.ts`, `src/execute.ts`, `src/fatal.ts`, `src/flash.ts`,
`src/hot-list.ts`, `src/index.ts`, `src/keeper.ts`, `src/logger.ts`,
`src/market.ts`, `src/oracle-feed.ts`, `src/outcomes.ts`, `src/policy.ts`.

## Claims that overstate or need narrowing (with the fix)

| File | Claim in header or name | Finding | Fix |
| --- | --- | --- | --- |
| `cloud-brain/src/memory.ts` | "Only this table may be written. Money tables are refused in code" | Code refuses named money tables; this is not a database-level grant. A direct call with another credential is outside the module. | Wording fix: say "this module writes only `brain_memory` and refuses the named money tables"; keep test evidence |
| `src/bundle.ts` | Header cited `docs/FRONTRUN.md` | The file does not exist; the real doc is `docs/FRONT-RUNNING.md` | Fixed in this pass: header now points to `docs/FRONT-RUNNING.md`; the guard passes |
| `docs/NAMES.md` | Generated layout names | Inventory marks it FAILING at audit time | Run `npm run layout:sync` after any added file or doc; `check:layout` guards it |
| `AGENTS.md` | Records Base v4 contract in `data/executor-deployment.json` while the mainnet path uses chain 1 contract | Two records exist by design; a reader can mistake the Base address for the live mainnet one | Kept as a known mismatch; `src/chains.ts` and `check:spec` are the guard; cite chain 1 first in any new text |
| `src/accountability.ts` | New this pass: "No mute and no dedupe suppression" | True for the merge, VP report and reopen rules; live Supabase table is NOT BUILT until the SQL runs | SQL is add-only; live status is in `docs/LOG-ACCOUNTABILITY.md` |

No header was found to cite a missing file. New headers added this pass
(`src/accountability.ts`, `src/outcome-logs.ts`, `tests/header-claims.test.ts`)
cite only existing paths and list their strict rules in the header and tests.
