# m342: modern banking-style read-only dashboard with end-to-end browser tests (24 December 2026)

[← docs map](../INDEX.md)

The read-only keeper dashboard (`npm run serve`) is now a modern banking-style
front end, with every view tested in a real browser through the preview proxy.
The dashboard stays read-only: no write route, no signing, no chain call, no key
read, no external URL and no camera, microphone, location, clipboard or file
API. No money moved and `minProfitBps` was not touched.

## 1. What changed

- **`src/overview.ts` + `GET /api/overview`.** One new read-only endpoint returns
  a snapshot built only from local records: `policy.json` limits (14 numeric
  keys), public accounts from `data/accounts.json`, the mainnet deployment
  record, the profit summary from `state/profit-track.jsonl` (or
  `state/attempts.jsonl`, or `source: "none"`), policy state from
  `state/policy-state.json`, the read-only watch snapshot from
  `state/watch-near/last.json`, and swap-route counts from
  `spec/keeper.spec.json`. A missing optional record is `null` or an honest empty
  state; a missing required record, a malformed policy or an unreadable or
  incomplete ledger row throws so the server answers HTTP 500 and the page shows
  a failed read, never a guessed zero. The module has no write, fetch or key
  reference and is pinned by tests.
- **Banking UI in `src/dashboard.ts`.** Still one self-contained document with
  inline CSS and script, only same-origin fetch. Deep green, ivory and brass
  palette with a light and dark theme (stored per browser). Desktop sidebar and
  mobile bottom tab bar. Four views:
  - **Home:** profit since consolidation hero balance with win rate, attempts
    and losses; daily repay spend room with progress bar, gas left and bundle
    threshold; quick actions; vault account; market watch; head-start
    measurement; recent activity.
  - **Activity:** merged journal and profit trades, kind chips (All,
    Liquidations, Sweeps, Observations, Clock, Trades), search, live-updates
    toggle, detail sheet, shortcuts `r`, `/` and `Esc`.
  - **Vault:** public contract, owner and operator addresses, operator floor,
    swap routes (16 of 17 enabled, 1 pending), profit ledger and recent settled
    trades with detail sheet.
  - **Limits:** read-only view of every policy limit, the depth-capped slices
    and the bundle threshold.
  - **Login, account sheet and error states:** banking login page; account sheet
    with read-only rules and sign-out; refresh failure banner with Retry while
    old data stays visible; empty states for missing records.
- **Server fix found by the browser test.** The server sent
  `Referrer-Policy: no-referrer`, so Chrome sent `Origin: null` on the
  same-origin login form POST and the CSRF check refused it. The header is now
  `same-origin`, the form-post check accepts `Host` and `X-Forwarded-Host`, and
  a new optional `DASH_PUBLIC_ORIGIN` (comma-separated origins) allows a reverse
  proxy or preview host that rewrites `Host`. A bad value refuses to start, and
  cross-site and null origins still get HTTP 403. The variable is documented in
  `.env.example`, `docs/SERVER.md` and `data/env-canon.json`.
- **Tests and docs.** New `tests/m342-banking-ui.test.ts` (14 tests) pins the
  page markers, script parse, overview snapshots, honest empty states, profit
  and attempts ledgers, policy state, watchlist, allowlist, fail-closed policy
  and ledger errors,   and the origin guard. `tests/m325-reference-route-audit.test.ts`
  now checks `/api/overview` dispatch, auth and response. `strictness.json`
  moves `reviewedDegradations` 279 to 280 for the new origin-catch marker.
  `docs/SERVER.md`,
  `docs/INDEX.md`, `docs/CHANGELOG.md`, `criticality.json`, `data/stats.json`
  and the generated docs were updated.

## 2. Browser end-to-end test

Environment: local server on the reserved preview port, bound to `0.0.0.0` in
the VM only, reached through the chat preview hostname in a real Chromium tab.
The test sign-in token was a temporary local-only value and is not in the repo.
Two datasets were used:

1. **Real workspace data**: no journal, profit ledger, policy state or
   head-start checkpoint. Home shows `$0.00` with "No settled trades yet",
   Limits shows the real policy values, Vault shows `16 of 17 routes enabled`
   with the weETH/WETH 0.05% route pending, and Activity shows the empty state.
2. **Scratch fixture at `/tmp/m342-fixture` (not tracked, test only)**: policy,
   accounts, deployment and spec copied from the repo plus a 6-line journal,
   a 3-row profit ledger, policy state at 70% of the daily repay cap, and a
   head-start checkpoint with `logs/headstart.lock` absent. This exercised every
   non-empty path and the error banner.

| Flow | What was checked in the browser | Result |
| --- | --- | --- |
| Login | Wrong token shows the alert and does not echo the token; correct token reaches Home | Pass |
| Home | `$14.75` balance, 3 attempts, 2 wins, 1 loss, 66.7% win rate; repay left `$7,500,000.00` at 70% with the warn bar; gas left `$180.00`; bundle `$1,000.00`; `4h 59m` window, 123 sweeps, `7 (3 small)`, 420 ms median lead; recent list 5 rows; real watch `2,593 of 2,593`, 1,254 alerts | Pass |
| Tabs and deep links | Home, Activity, Vault, Limits switch by click and by URL hash; titles and active tab update; no console or page errors | Pass |
| Activity filters | All 9; Trades 3; Liquidations 2; Sweeps 1; Observations 1; Clock 1; search `WETH` gives 4; no-match search gives 0 and the empty state | Pass |
| Detail sheet | Trade, journal and profit detail fields shown; close button, scrim click and `Esc` all close it; focus moves to the close button and returns on close | Pass |
| Escaping | Injected `<img src=x onerror="window.__xss=1">` in a journal verdict renders as literal text in the list and detail sheet; zero `<img>` elements; `window.__xss` stays undefined | Pass |
| Live updates | With auto on, one 5 s interval issued 3 fetches; toggling off shows `aria-pressed="false"`, `Live updates off` and issued 0 fetches in 5.6 s; toggling back restores on | Pass |
| Vault | Ledger net `$14.75`, 3 attempts, 2 wins, 1 loss, "Above zero", full addresses, 16 of 17 routes, pending route list, 3 recent trades; trade detail sheet opens | Pass |
| Limits | All 16 policy readouts match `policy.json`, including floor `$0.00`, WETH 4,000, weETH 2,000, default 1,000,000 units | Pass |
| Refresh and error | Simulated HTTP 500 shows the banner with the error, keeps `$14.75` visible and sets "Refresh failed"; Retry after clearing the fault hides the banner and restores "Updated just now" | Pass |
| Keyboard | `r` refreshes; `/` opens Activity and focuses search; `Esc` closes sheets | Pass |
| Theme | Dark and light toggle changes colors, label and stored value; dark survives a reload | Pass |
| Account and sign-out | Account sheet opens and closes by button, scrim and `Esc`; Sign out posts `/logout`, lands on `/login`; `/` redirects to `/login`; signing in again reaches Home | Pass |
| Mobile 390x844 | Bottom tab bar fixed, two-column quick actions, no horizontal page overflow; top bar fits in one row (brand, status, theme, Refresh, avatar) with the updated label and account text hidden; limits stack single column | Pass |
| Empty states | Real workspace data shows `$0.00`, no settled trades, no activity and no live run without errors | Pass |

The preview proxy rewrote `Host` and sent no `X-Forwarded-Host`; with
`Referrer-Policy: same-origin` and `DASH_PUBLIC_ORIGIN` set to the preview origin,
login worked. Screenshots from the browser run were kept in a scratch folder
only and are not tracked.

## 3. Automated tests and checks

`node --import tsx --test tests/dashboard.test.ts tests/m342-banking-ui.test.ts tests/m325-reference-route-audit.test.ts`
exit 0: 28 tests, 28 pass, 0 fail. The origin test starts a server with
`DASH_PUBLIC_ORIGIN` and checks 303 for the configured origin and the host
origin, 403 for a cross-site origin and for `Origin: null`, and exit 1 for a
path-bearing origin at boot. `npm run typecheck` exit 0.

Final gate results (PT, 2026-12-24):

| Check | Exit | Result |
| --- | ---: | --- |
| `npm run lint` | 0 | eslint, typecheck, check:config, check:strict (280 reviewed degradations), check:docs (114 documents) |
| `npm run verify` | 0 | 12:06:53-12:17:20, full chain including `npm test`: 2,790 tests, 324 suites, 2,790 pass, 0 fail, 0 skipped, 470,177.21 ms, 249 unit files |
| `npm run check:stats` | 0 | 2,790 == 2,790 unit tests, 249 == 249 files, 5 rules 0 failed |
| `npm run check:docs` | 0 | 114 documents consistent |
| `npm run check:vocabulary` | 0 | 467 terms, 1,590 files scanned, 3 skipped, 420,649 occurrence lines, 0 orphans |
| `npm run check:env-canon` | 0 | 208 entries (9 required, 199 optional), 141 documented, 331 source files scanned, `DASH_PUBLIC_ORIGIN` known, 0 unknown |
| `npm run check:criticality` | 0 | 743 entries, 279 src edges, overview, dashboard and test entries pinned |
| `npm run check:controls` | 0 | 70 controls, 28/28 policy keys automated, 141 env vars referenced, 20 strictness keys, doc fresh |
| `npm run check:layout` | 0 | root allowlisted, docs linked, README and names fresh |
| `npm run check:spec`, `check:canon`, `check:index`, `check:known-errors`, `check:runbook-lock`, `check:swallowed-errors`, `check:strict-standard`, `check:profit-track`, `integrity` | 0 | all green; integrity 253 modules, 943 functions, 0 dead exports, 0 drift |
| `node .agents/handoff.mjs wrapup --agent freebuff` | 0 | `ALL CHECKS PASS` |

## 4. Limits

- The preview fixture is test data only; no fake trade, balance or journal line
  is in the workspace or the repo, and the dashboard shows empty states for
  absent records.
- The dashboard reads local files only. It made no chain call, no write, no sign
  and no key read; the mainnet allowlist, policy values and `minProfitBps` are
  unchanged.
- `DASH_PUBLIC_ORIGIN` is optional and empty by default, keeping the strict
  `Host`/`Origin` check; listing origins is only for a proxy that rewrites
  `Host` without forwarding it.
- Screenshots are not tracked; the browser checks above are the evidence.
