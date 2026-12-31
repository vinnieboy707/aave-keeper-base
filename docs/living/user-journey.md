<!-- living-doc: doc=user-journey edition=6a3562673d25 commit=78bf7e67 date=2026-12-31 -->
# User journey — owner, operator, buyer and developer paths end to end

Purpose: Show the owner, operator, buyer and developer paths end to end with the real files and commands that carry each step.

Edition: commit 78bf7e67 | date 2026-12-31 | edition 6a3562673d25

## Owner path (cold wallet)

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Step | What the owner does | Code / command |
| --- | --- | --- |
| 1 | Holds the cold owner key and receives all profit; owner is separate from the operator. | `contracts/FlashLiquidator.sol`, `policy.json` (`requireOperatorSeparation`) |
| 2 | Deploys the contract (dry run first). | `npm run deploy:contract`, then `npm run deploy:contract -- --confirm` |
| 3 | Can pause/unpause, change the operator, rescue tokens, set the minimum profit floor. | `docs/RUNBOOK.md`, `scripts/set-operator.ts`, `scripts/rescue-tokens.ts`, `scripts/set-min-profit-bps.ts` |
| 4 | Reads readiness and status. | `npm run ready`, `npm run status` |

## Operator path (hot wallet on the phone)

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Step | What the operator does | Code / command |
| --- | --- | --- |
| 1 | Installs on Termux and stores the operator key in the private secrets file. | `docs/TERMUX.md`, `docs/START-HERE.md`, `src/secrets.ts` |
| 2 | Runs the readiness check and funds the operator wallet for gas. | `npm run ready`, `npm run keys:check` |
| 3 | Runs one dry pass before live. | `DRY_RUN=true npm run once` |
| 4 | Starts dry or live with the phone command wrapper. | `keeper start`, `keeper live` (`src/phone-command.ts`), `docs/TERMUX.md` |
| 5 | Reads phone alerts and repair steps when a refusal or fault fires. | `docs/living/webhooks.md`, `docs/living/known-faults.md`, `docs/RUNBOOK.md` |

## Buyer / borrower view

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Step | What happens to a borrower | Code / command |
| --- | --- | --- |
| 1 | Borrower deposits collateral and borrows on Aave V3. | Aave pool (external) |
| 2 | Keeper reads health factor at head; when it drops below the safe line the account enters the candidate list. | `src/triggers.ts`, `src/health-exact.ts`, `src/borrowers.ts` |
| 3 | Policy checks size, profit floor, gas, daily caps, sanctions and operator separation. A refusal is logged and alerted, never hidden. | `src/policy.ts`, `policy.json`, `src/webhook.ts` |
| 4 | Allowed liquidation repays part of the debt, takes the bonus collateral, pays the flash loan and sends profit to the owner. | `contracts/FlashLiquidator.sol`, `src/execute.ts`, `src/payout.ts` |
| 5 | Result is recorded in the audit chain and mirrored; the buyer can see the transaction on chain. | `logs/audit.jsonl`, `scripts/db-sync.ts`, `src/records.ts` |

## Developer path

**What this means:** This section records facts read from this build so a reader can check them without opening code.

| Step | What the developer does | Code / command |
| --- | --- | --- |
| 1 | Installs dependencies from the lockfile. | `npm ci` |
| 2 | Runs the unit suite and the full gate. | `npm test`, `npm run verify` |
| 3 | Regenerates and checks the living docs after any code or config change. | `npm run living:gen`, `npm run living:check` |
| 4 | Reads policies, API routes, schema and known faults before changing a money path. | `docs/living/policies.md`, `docs/living/api-routes.md`, `docs/living/schema.md`, `docs/living/known-faults.md` |
| 5 | Uses the canonical vocabulary and glossary in new docs and code. | `docs/living/glossary.md`, `docs/GLOSSARY.md` |
