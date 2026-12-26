# Keeper website and live telemetry

One read-only website for `aave-keeper-base` with connected pages and a live
telemetry page. It builds from repository files, reads live data fresh on each
request and never signs, sends or stores a key.

## What the website is

The site is one static build written to `dist/site` by `scripts/site-build.ts`
from `src/site-pages.ts` and `src/site-telemetry.ts`. Every page uses the same
left menu, breadcrumb trail and previous/next links. The terminal-style look
works on phone and desktop and has dark and light themes. Every heading, table
header and value label is a full phrase of at least four words.

## Pages and shared navigation

- Home at `/`: what the keeper is, the live chain and contract record from
  `data/mainnet-deployment.json`, and the last read time in California time.
- Live telemetry at `/live/`: every bot and job while it works, refreshed by the
  page every 20 seconds with the last update time in California time.
- Dashboard at `/dashboard/`: the terminal-style read-only dashboard fed by
  `buildOverview` from the repository dashboard data files, with gaps and crash
  records first.
- Reports at `/reports/`: one page for every Markdown file under `reports/`,
  grouped with the newest daily audit, profit scan, daily operations,
  reconciliation, weekly and monthly report first.
- Docs at `/docs/`: one page for every Markdown file under `docs/` plus
  `README.md` and `AGENTS.md`.

Original report and documentation headings render as plain paragraphs, and
original table headers render as body cells, so the full-phrase heading rule
covers the site chrome, telemetry and dashboard only. Private hosts and
secret-like values in imported documents are redacted.

## Live telemetry data sources

One source of truth, no second copy:

- Freebuff chats, last message, gate exit codes and changed files come from
  `handoff/log/*.md`, `OPEN-WORK.json` and git history read at request time.
- Queue rows, trade intents, fee ledger and error log come from the Supabase
  public schema when `SUPABASE_URL` and a service key are set on the server.
- Wallet balances, mainnet watch, profit scan, scheduled jobs, missing report
  guard, error count, rate budget and backup status come from repository files
  under `data/`, `jobs/`, `reports/`, `logs/`, `state/` and
  `config/ops-schedule.json`.
- Every table row and value card shows its source path and California read
  time. A missing or failed read shows `FAILED` in red, never zero or blank.

The telemetry page fetches `/api/telemetry`; that endpoint runs the collector
and renders the fragment fresh on each call. No telemetry snapshot is stored.

## Local build and checks

```bash
npm run site:build
```

```bash
npm run site:check
```

`site:check` checks the existing `dist/site` without rebuilding. It fails with
exit 1 when a required page is missing, a report or documentation page is
absent, a report or documentation page is stale against its source file, an
internal link does not resolve, a heading is shorter than four words, or a
secret-like value, insecure `http` link or private host appears in built HTML.
Rebuild after changing a report, document or page source.

## Local preview with private access

```bash
DASH_TOKEN=$(openssl rand -hex 32) DASH_PORT=3002 npm run site:serve
```

With `DASH_TOKEN` set, the server requires a device token session through the
login page or the secret link `/s/<token>`. Bind stays on `127.0.0.1` by default
and a public bind needs `DASH_ALLOW_PUBLIC=true`. Without `DASH_TOKEN` the
server is a loopback-only local preview. The server is read-only and serves no
write route.

## Guard red and green proof

The automated tests in `tests/site.test.ts` prove each guard failure on a
scratch copy: missing page, broken link, stale report page, short heading and
private URL redaction. Each proof fails red with a named failure and passes
green after a rebuild. Run them with:

```bash
node --import tsx --test tests/site.test.ts
```

## Private Cloudflare hosting steps

The site needs the read-only server alive because it reads repository files,
git history and jobs files at request time. Free private hosting uses a
Cloudflare Tunnel to the host that has this repository, plus Cloudflare Access
or the site's own `DASH_TOKEN` login and secret link. No public GitHub Pages
site is used.

1. On the host, run `npm run site:build` and `npm run site:check`.
2. Start the server with a long random `DASH_TOKEN` and bind `127.0.0.1:3002`.
3. With Chenzo's Cloudflare login on the `chronos707` account, run
   `cloudflared tunnel login`, then create a named tunnel `keeper-site` and
   route a hostname in that account to it.
4. Point the tunnel at `http://127.0.0.1:3002`, or use a `trycloudflare.com`
   quick tunnel when no custom zone is attached to the account.
5. In Cloudflare Zero Trust Access, add a self-hosted application for the
   hostname with an allow policy for Chenzo's email. The site login page and
   secret link stay as a second gate.

The deployment piece needs Chenzo's Cloudflare login or API token and a
hostname in the `chronos707` account; nothing was deployed without them.

## What still needs Chenzo

- Cloudflare login or API token for tunnel creation, DNS routing and Access.
- Supabase URL and service key secrets on the server host for live queue rows,
  trade intents, fee ledger and error log reads. Until then those rows show
  `FAILED` in red.
- Phone keeper heartbeat and lock files on the server host for live phone
  keeper state. Until then those rows show `FAILED` in red.
- An opened profit ledger and rate-budget record if Chenzo wants those values
  shown as real numbers instead of `FAILED`.
